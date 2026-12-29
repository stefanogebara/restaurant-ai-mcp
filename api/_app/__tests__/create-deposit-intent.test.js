/**
 * Tests for api/create-deposit-intent.js focusing on the Stripe Connect
 * routing decision tree.
 *
 * Coverage:
 *   - No connected account → platform-only PaymentIntent (no on_behalf_of)
 *   - Status='active' + charges_enabled=true → destination charge
 *   - Status='pending' → platform-only (charges_enabled false)
 *   - Status='revoked' → platform-only
 *   - Currency mismatch with connected account → platform-only (logged)
 *   - Connect lookup throws → platform-only fallback
 *   - metadata.routed_to flag set correctly in both paths
 */

// --- Stripe SDK mock ---
const mockPaymentIntentCreate = jest.fn();
jest.mock('stripe', () => jest.fn().mockImplementation(() => ({
  paymentIntents: { create: mockPaymentIntentCreate },
})));

// --- Supabase chain mocks ---
// .schema('restaurant').from('restaurant_config').select().eq().single()
// .schema('restaurant').from('stripe_connect_accounts').select().eq().maybeSingle()
// .from('stripe_deposit_routing_events').insert(...).then(cb) — analytics
const mockConfigSingle = jest.fn();
const mockConnectMaybeSingle = jest.fn();
const mockAnalyticsInsert = jest.fn();
const mockQuoteInsert = jest.fn();

const mockConfigChain = { eq: jest.fn(), maybeSingle: mockConfigSingle };
mockConfigChain.eq.mockReturnValue(mockConfigChain);
const mockConfigSelect = jest.fn(() => mockConfigChain);
const mockConnectEq = jest.fn(() => ({ maybeSingle: mockConnectMaybeSingle }));
const mockConnectSelect = jest.fn(() => ({ eq: mockConnectEq }));

const mockRestaurantSchemaFrom = jest.fn((tableName) => {
  if (tableName === 'restaurant_config') {
    return { select: mockConfigSelect };
  }
  if (tableName === 'stripe_connect_accounts') {
    return { select: mockConnectSelect };
  }
  throw new Error(`Unexpected restaurant.from('${tableName}')`);
});

const mockPublicFrom = jest.fn((tableName) => {
  if (tableName === 'public_booking_deposits') return { insert: mockQuoteInsert };
  if (tableName === 'stripe_deposit_routing_events') {
    return { insert: mockAnalyticsInsert };
  }
  throw new Error(`Unexpected public.from('${tableName}')`);
});

jest.mock('../_lib/supabase', () => ({
  supabaseAdmin: {
    schema: jest.fn(() => ({ from: mockRestaurantSchemaFrom })),
    from: (...args) => mockPublicFrom(...args),
  },
}));

jest.mock('../_lib/secure-logger', () => ({
  createSecureLogger: () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn() }),
}));

jest.mock('../_lib/rate-limit', () => ({
  checkAndApplyRateLimit: jest.fn().mockResolvedValue(false),
}));

jest.mock('../_lib/cors', () => ({
  setInternalCors: jest.fn(),
  handlePreflight: jest.fn().mockReturnValue(false),
}));

const mockVerifyBookingToken = jest.fn();
jest.mock('../_lib/booking-token', () => ({
  verifyBookingToken: (...args) => mockVerifyBookingToken(...args),
}));

jest.mock('../_lib/currency', () => ({
  ...jest.requireActual('../_lib/currency'),
  resolveDepositCurrency: jest.fn((_country, override) => override || 'brl'),
  minChargeAmount: jest.fn(() => 1),
}));

jest.mock('../_lib/guest-slots', () => ({
  checkGuestSlots: jest.fn().mockResolvedValue({ ok: true, slots: [{ status: 'ok' }] }),
}));
process.env.STRIPE_SECRET_KEY = 'sk_test_dummy';
process.env.BOOKING_HMAC_SECRET = 'test-booking-secret';
const handler = require('../create-deposit-intent');

// --- Helpers ---
const daysAhead = n => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const IN_WINDOW = daysAhead(2);
function makeRes() {
  return {
    statusCode: 200,
    body: null,
    headers: {},
    status(c) { this.statusCode = c; return this; },
    json(b) { this.body = b; return this; },
    end() { return this; },
    setHeader(k, v) { this.headers[k] = v; },
  };
}

function makeReq(body) {
  return {
    method: 'POST',
    headers: {},
    body: {
      restaurant_id: 'rest-1',
      party_size: 2,
      booking_token: 'tok',
      date: IN_WINDOW, time: '19:00',
      customer_name: 'Test Guest', customer_phone: '+15550101100', customer_email: 'guest@example.test',
      ...body,
    },
  };
}

const DEFAULT_CONFIG = {
  deposit_config: { enabled: true, type: 'flat', amount: 50, currency: 'brl' },
  restaurant_name: 'Test Bistro',
  country: 'BR',
};

beforeEach(() => {
  jest.clearAllMocks();
  mockVerifyBookingToken.mockReturnValue(true);
  mockConfigSingle.mockResolvedValue({ data: DEFAULT_CONFIG, error: null });
  mockConnectMaybeSingle.mockResolvedValue({ data: null, error: null });
  mockPaymentIntentCreate.mockResolvedValue({
    id: 'pi_test_123',
    client_secret: 'pi_test_123_secret',
    amount: 5000,
  });
  // Analytics insert is fire-and-forget; default to success so the
  // .then() callback is a noop.
  mockQuoteInsert.mockResolvedValue({ error: null });
  mockAnalyticsInsert.mockResolvedValue({ error: null });
});

describe('booking window at a deposit restaurant', () => {
  test('a date the hold cannot reach gets no quote and no Stripe hold', async () => {
    const res = makeRes();
    await handler(makeReq({ date: daysAhead(12) }), res);
    expect(res.statusCode).toBe(409);
    expect(res.body).toMatchObject({ success: false, code: 'too_far' });
    expect(res.body.error).toMatch(/up to \d+ days in advance/);
    expect(mockPaymentIntentCreate).not.toHaveBeenCalled();
    expect(mockQuoteInsert).not.toHaveBeenCalled();
  });

  test('a date inside the window is quoted as before', async () => {
    const res = makeRes();
    await handler(makeReq({ date: daysAhead(3) }), res);
    expect(res.statusCode).toBe(200);
    expect(mockPaymentIntentCreate).toHaveBeenCalledTimes(1);
  });
});

describe('Connect routing — no connected account', () => {
  test('no row → platform-only, routed_to=platform, no on_behalf_of', async () => {
    mockConnectMaybeSingle.mockResolvedValue({ data: null, error: null });
    const res = makeRes();
    await handler(makeReq(), res);

    expect(res.statusCode).toBe(200);
    const args = mockPaymentIntentCreate.mock.calls[0][0];
    expect(args.on_behalf_of).toBeUndefined();
    expect(args.transfer_data).toBeUndefined();
    expect(args.metadata.routed_to).toBe('platform');
    expect(args.metadata.connect_account_id).toBeUndefined();
  });
});

describe('Connect routing — active + charges_enabled', () => {
  test('active + charges_enabled → on_behalf_of + transfer_data set, routed_to=connect', async () => {
    mockConnectMaybeSingle.mockResolvedValue({
      data: {
        stripe_account_id: 'acct_connect_abc',
        status: 'active',
        charges_enabled: true,
        default_currency: 'brl',
      },
      error: null,
    });
    const res = makeRes();
    await handler(makeReq(), res);

    expect(res.statusCode).toBe(200);
    const args = mockPaymentIntentCreate.mock.calls[0][0];
    expect(args.on_behalf_of).toBe('acct_connect_abc');
    expect(args.transfer_data).toEqual({ destination: 'acct_connect_abc' });
    expect(args.metadata.routed_to).toBe('connect');
    expect(args.metadata.connect_account_id).toBe('acct_connect_abc');
    // We deliberately do NOT add application_fee_amount — restaurants keep 100%.
    expect(args.application_fee_amount).toBeUndefined();
  });
});

describe('Connect routing — not eligible', () => {
  test('status=pending → platform-only', async () => {
    mockConnectMaybeSingle.mockResolvedValue({
      data: {
        stripe_account_id: 'acct_pending',
        status: 'pending',
        charges_enabled: false,
        default_currency: 'brl',
      },
      error: null,
    });
    const res = makeRes();
    await handler(makeReq(), res);

    const args = mockPaymentIntentCreate.mock.calls[0][0];
    expect(args.on_behalf_of).toBeUndefined();
    expect(args.metadata.routed_to).toBe('platform');
  });

  test('status=revoked → platform-only', async () => {
    mockConnectMaybeSingle.mockResolvedValue({
      data: {
        stripe_account_id: 'acct_gone',
        status: 'revoked',
        charges_enabled: false,
        default_currency: 'brl',
      },
      error: null,
    });
    const res = makeRes();
    await handler(makeReq(), res);

    const args = mockPaymentIntentCreate.mock.calls[0][0];
    expect(args.on_behalf_of).toBeUndefined();
    expect(args.metadata.routed_to).toBe('platform');
  });

  test('active but charges_enabled=false → platform-only', async () => {
    mockConnectMaybeSingle.mockResolvedValue({
      data: {
        stripe_account_id: 'acct_restricted',
        status: 'active',
        charges_enabled: false,
        default_currency: 'brl',
      },
      error: null,
    });
    const res = makeRes();
    await handler(makeReq(), res);

    const args = mockPaymentIntentCreate.mock.calls[0][0];
    expect(args.on_behalf_of).toBeUndefined();
    expect(args.metadata.routed_to).toBe('platform');
  });

  test('currency mismatch (eur deposit vs brl connect acct) → platform-only', async () => {
    // Override resolveDepositCurrency to return eur for this case
    const currencyModule = require('../_lib/currency');
    currencyModule.resolveDepositCurrency.mockReturnValueOnce('eur');
    mockConnectMaybeSingle.mockResolvedValue({
      data: {
        stripe_account_id: 'acct_brl_only',
        status: 'active',
        charges_enabled: true,
        default_currency: 'brl',
      },
      error: null,
    });
    const res = makeRes();
    await handler(makeReq(), res);

    const args = mockPaymentIntentCreate.mock.calls[0][0];
    expect(args.on_behalf_of).toBeUndefined();
    expect(args.metadata.routed_to).toBe('platform');
    expect(args.currency).toBe('eur');
  });

  test('Connect lookup throws → platform-only fallback (booking flow not broken)', async () => {
    mockConnectMaybeSingle.mockRejectedValue(new Error('db down'));
    const res = makeRes();
    await handler(makeReq(), res);

    expect(res.statusCode).toBe(200);
    const args = mockPaymentIntentCreate.mock.calls[0][0];
    expect(args.on_behalf_of).toBeUndefined();
    expect(args.metadata.routed_to).toBe('platform');
  });
});

describe('routing analytics — append-only adoption log', () => {
  // The .then() resolves on a microtask after the response is returned.
  // Each test awaits handler() + an extra microtask flush so the assertion
  // sees the analytics insert side effect.
  const flushMicrotasks = () => new Promise((r) => setImmediate(r));

  test('platform-only path → analytics row with connect_account_id=null', async () => {
    mockConnectMaybeSingle.mockResolvedValue({ data: null, error: null });
    await handler(makeReq(), makeRes());
    await flushMicrotasks();

    expect(mockAnalyticsInsert).toHaveBeenCalledTimes(1);
    expect(mockAnalyticsInsert).toHaveBeenCalledWith(expect.objectContaining({
      restaurant_id: 'rest-1',
      payment_intent_id: 'pi_test_123',
      routed_to: 'platform',
      connect_account_id: null,
      amount_cents: 5000,
      currency: 'brl',
      party_size: 2,
    }));
  });

  test('Connect-routed path → analytics row with connect_account_id set', async () => {
    mockConnectMaybeSingle.mockResolvedValue({
      data: {
        stripe_account_id: 'acct_connect_xyz',
        status: 'active',
        charges_enabled: true,
        default_currency: 'brl',
      },
      error: null,
    });
    await handler(makeReq(), makeRes());
    await flushMicrotasks();

    expect(mockAnalyticsInsert).toHaveBeenCalledWith(expect.objectContaining({
      routed_to: 'connect',
      connect_account_id: 'acct_connect_xyz',
    }));
  });

  test('analytics insert error 23505 (dup PI) → swallowed silently', async () => {
    mockAnalyticsInsert.mockResolvedValue({ error: { code: '23505', message: 'dup' } });
    const res = makeRes();
    await handler(makeReq(), res);
    await flushMicrotasks();
    // The booking response is unaffected.
    expect(res.statusCode).toBe(200);
    expect(res.body.success).toBe(true);
  });

  test('analytics insert throws → does NOT break the booking response', async () => {
    mockAnalyticsInsert.mockRejectedValue(new Error('analytics service down'));
    const res = makeRes();
    await handler(makeReq(), res);
    await flushMicrotasks();
    expect(res.statusCode).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.payment_intent_id).toBe('pi_test_123');
  });
});

test('persists the exact quote before responding and keeps receipt email', async () => {
  const res = makeRes();
  await handler(makeReq(), res);
  expect(res.statusCode).toBe(200);
  const payment = mockPaymentIntentCreate.mock.calls[0][0];
  expect(payment.receipt_email).toBe('guest@example.test');
  expect(payment.metadata.quote_id).toBe(res.body.quote_id);
  expect(mockQuoteInsert).toHaveBeenCalledWith(expect.objectContaining({
    id: res.body.quote_id, booking_date: IN_WINDOW, booking_time: '19:00',
    restaurant_id: 'rest-1', amount_minor: 5000, intent_id: 'pi_test_123',
  }));
});
