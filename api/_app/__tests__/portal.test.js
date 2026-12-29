/**
 * Tests for api/portal.js
 * Public booking portal API (no auth required)
 */

// --- Mock dependencies ---
const mockSelect = jest.fn();
const mockEq = jest.fn();
const mockIn = jest.fn();
const mockSingle = jest.fn();
const mockInsert = jest.fn();
const mockBookGuestReservation = jest.fn();
const mockFrom = jest.fn();
const mockSchema = jest.fn();

// Controls the resolved value when a chain is awaited directly (e.g. .in().then)
const mockChainResolve = jest.fn();

// Availability calculator mocks
// The booking rule (check_guest_slots): the answer for each start asked.
const mockRpc = jest.fn();
let mockStatusAt;

function mockCreateChainableMock() {
  const chain = new Proxy({}, {
    get(target, prop) {
      if (prop === 'select') return (...args) => { mockSelect(...args); return chain; };
      if (prop === 'eq') return (...args) => { mockEq(...args); return chain; };
      if (prop === 'in') return (...args) => { mockIn(...args); return chain; };
      if (prop === 'single') return () => mockSingle();
      if (prop === 'insert') return (...args) => { mockInsert(...args); return chain; };
      // Allow `await chain` to resolve (used after .in(), .eq() chains without .single())
      if (prop === 'then') return (resolve, reject) => { Promise.resolve(mockChainResolve()).then(resolve, reject); };
      return () => chain;
    },
  });
  return chain;
}

jest.mock('../_lib/supabase', () => ({
  bookGuestReservation: (...args) => mockBookGuestReservation(...args),
  supabaseAdmin: {
    rpc: (...args) => mockRpc(...args),
    from: (...args) => { mockFrom(...args); return mockCreateChainableMock(); },
    schema: (...args) => {
      mockSchema(...args);
      return {
        from: (...fromArgs) => { mockFrom(...fromArgs); return mockCreateChainableMock(); },
      };
    },
  },
}));

// Failure counter is mockable per-test: tests that want to assert the
// 429 budget kicks in override peekFailureCount.mockResolvedValueOnce(50).
const mockPeekFailureCount = jest.fn().mockResolvedValue(0);
const mockBumpFailureCount = jest.fn().mockResolvedValue(0);

jest.mock('../_lib/rate-limit', () => ({
  checkAndApplyRateLimit: jest.fn().mockResolvedValue(false),
  peekFailureCount: (...args) => mockPeekFailureCount(...args),
  bumpFailureCount: (...args) => mockBumpFailureCount(...args),
}));

jest.mock('../_lib/secure-id', () => ({
  generateSecureReservationId: jest.fn().mockReturnValue('RES-TEST-123'),
}));

jest.mock('../_lib/usage-tracking', () => ({
  trackUsage: jest.fn(),
}));

// portal.js now delegates email to _lib/email.js
const mockSendReservationConfirmationEmail = jest.fn().mockResolvedValue(undefined);
const mockSendNewBookingAlertEmail = jest.fn().mockResolvedValue(undefined);

jest.mock('../_lib/email', () => ({
  sendReservationConfirmationEmail: (...args) => mockSendReservationConfirmationEmail(...args),
  sendNewBookingAlertEmail: (...args) => mockSendNewBookingAlertEmail(...args),
  wrapEmailHtml: jest.fn(html => html),
}));

// portal.js uses whatsapp-sender for restaurant owner WhatsApp alerts + customer confirmation
const mockSendNewBookingAlertWhatsApp = jest.fn().mockResolvedValue({ success: true });
const mockSendReservationConfirmation = jest.fn().mockResolvedValue({ success: true });
let mockIsWhatsAppConfigured = true;

jest.mock('../_lib/whatsapp-sender', () => ({
  sendNewBookingAlertWhatsApp: (...args) => mockSendNewBookingAlertWhatsApp(...args),
  sendReservationConfirmation: (...args) => mockSendReservationConfirmation(...args),
  isWhatsAppConfigured: () => mockIsWhatsAppConfigured,
}));

// Test mode itself: test-mode.test.js. Here the guard is a switch: every guest
// send is allowed unless a test sets mockGuestAllowed to false.
var mockGuestAllowed = true;
jest.mock('../_lib/test-mode', () => ({
  guestSendAllowed: async () => (mockGuestAllowed === true ? { allowed: true } : { allowed: false, reason: mockGuestAllowed === 'unknown' ? 'unknown' : 'test_mode' }),
  guestEmailAllowed: async () => mockGuestAllowed === true,
  guestEmailDecision: async () => (mockGuestAllowed === true ? { allowed: true } : { allowed: false, reason: mockGuestAllowed === 'unknown' ? 'unknown' : 'test_mode' }),
}));

var mockLogWarn = jest.fn();
var mockLogInfo = jest.fn();

jest.mock('../_lib/secure-logger', () => ({
  createSecureLogger: () => ({
    info: (...a) => mockLogInfo(...a),
    warn: (...a) => mockLogWarn(...a),
    error: jest.fn(),
  }),
}));


const handler = require('../portal');

// Helper
function createMockReqRes(overrides = {}) {
  const req = {
    method: overrides.method || 'GET',
    query: overrides.query || {},
    body: overrides.body || {},
    headers: overrides.headers || {},
    ...overrides,
  };
  const res = {
    status: jest.fn().mockReturnThis(),
    json: jest.fn().mockReturnThis(),
    end: jest.fn(),
    setHeader: jest.fn(),
  };
  return { req, res };
}

beforeEach(() => {
  jest.clearAllMocks();
  // Default: awaiting a chain resolves with empty data
  // Drop values queued with mockResolvedValueOnce by an earlier test.
  mockChainResolve.mockReset().mockReturnValue({ data: [], error: null });
  mockSingle.mockReset();
  mockStatusAt = () => ({ status: 'outside_hours' });
  mockRpc.mockReset().mockImplementation(async (fn, args) => (fn === 'check_guest_slots'
    ? { data: { status: 'ok', slots: args.p_starts.map(start => ({ date: start.slice(0, 10), time: start.slice(11), ...mockStatusAt(start) })) }, error: null }
    : { data: null, error: { message: `unexpected rpc ${fn}` } }));
  mockSendReservationConfirmationEmail.mockResolvedValue(undefined);
  mockSendNewBookingAlertEmail.mockResolvedValue(undefined);
  mockSendNewBookingAlertWhatsApp.mockResolvedValue({ success: true });
  mockIsWhatsAppConfigured = true;
});

// ============================================================
// CORS & OPTIONS
// ============================================================
describe('Portal: CORS and OPTIONS', () => {
  test('sets CORS headers', async () => {
    const { req, res } = createMockReqRes({ method: 'OPTIONS' });
    await handler(req, res);
    expect(res.setHeader).toHaveBeenCalledWith('Access-Control-Allow-Origin', expect.any(String));
    expect(res.status).toHaveBeenCalledWith(200);
  });
});

// ============================================================
// Invalid action
// ============================================================
describe('Portal: Invalid action', () => {
  test('returns 400 for unknown action', async () => {
    const { req, res } = createMockReqRes({ query: { action: 'invalid' } });
    await handler(req, res);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      success: false,
    }));
  });
});

// ============================================================
// action=restaurant
// ============================================================
describe('Portal: restaurant action', () => {
  test('returns 400 without slug', async () => {
    const { req, res } = createMockReqRes({ query: { action: 'restaurant' } });
    await handler(req, res);
    expect(res.status).toHaveBeenCalledWith(400);
  });

  test('returns 404 when restaurant not found', async () => {
    mockSingle.mockResolvedValueOnce({ data: null, error: { message: 'Not found' } });
    const { req, res } = createMockReqRes({ query: { action: 'restaurant', slug: 'nonexistent' } });
    await handler(req, res);
    expect(res.status).toHaveBeenCalledWith(404);
  });

  // Slug validation — locks the regex guard added during the security
  // audit. Without it, junk slugs (path traversal, SQL fragments, quotes)
  // reached Supabase's query logs even though RLS rejected them. Now
  // they 400 cheaply at the edge.
  test('returns 400 for slug with uppercase characters', async () => {
    const { req, res } = createMockReqRes({ query: { action: 'restaurant', slug: 'My-Restaurant' } });
    await handler(req, res);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ message: 'Invalid slug format' }));
  });

  test('returns 400 for slug with spaces', async () => {
    const { req, res } = createMockReqRes({ query: { action: 'restaurant', slug: 'my restaurant' } });
    await handler(req, res);
    expect(res.status).toHaveBeenCalledWith(400);
  });

  test('returns 400 for slug with SQL-injection-flavoured payload', async () => {
    const { req, res } = createMockReqRes({ query: { action: 'restaurant', slug: "x'; DROP TABLE--" } });
    await handler(req, res);
    expect(res.status).toHaveBeenCalledWith(400);
  });

  test('returns 400 for slug with path traversal', async () => {
    const { req, res } = createMockReqRes({ query: { action: 'restaurant', slug: '../etc/passwd' } });
    await handler(req, res);
    expect(res.status).toHaveBeenCalledWith(400);
  });

  test('returns 400 for slug longer than 100 chars', async () => {
    const { req, res } = createMockReqRes({ query: { action: 'restaurant', slug: 'a'.repeat(101) } });
    await handler(req, res);
    expect(res.status).toHaveBeenCalledWith(400);
  });

  // Per-IP failure budget — the actual defense against slug enumeration.
  // attackers vary the slug every request, so a per-slug counter is
  // useless. Per-IP-per-failure counter, scoped to the slug-lookup
  // namespace, is what catches the scan.
  test('returns 429 when IP has burned through slug-lookup failure budget', async () => {
    mockPeekFailureCount.mockResolvedValueOnce(50); // == SLUG_LOOKUP_FAIL_LIMIT
    const { req, res } = createMockReqRes({ query: { action: 'restaurant', slug: 'valid-slug' } });
    await handler(req, res);
    expect(res.status).toHaveBeenCalledWith(429);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      success: false,
      message: expect.stringMatching(/too many/i),
    }));
  });

  test('bumps the slug-lookup failure counter on 404', async () => {
    mockBumpFailureCount.mockClear();
    mockSingle.mockResolvedValueOnce({ data: null, error: { message: 'Not found' } });
    const { req, res } = createMockReqRes({ query: { action: 'restaurant', slug: 'no-such-place' } });
    await handler(req, res);
    expect(res.status).toHaveBeenCalledWith(404);
    expect(mockBumpFailureCount).toHaveBeenCalledTimes(1);
    expect(mockBumpFailureCount).toHaveBeenCalledWith(expect.anything(), 'slug-lookup-fail', 3600);
  });

  test('does NOT bump the failure counter on successful lookup', async () => {
    mockBumpFailureCount.mockClear();
    mockSingle.mockResolvedValueOnce({
      data: {
        id: 'rest-1', restaurant_name: 'Test', restaurant_type: 'Italian',
        city: 'X', country: 'BR', phone: '+55', email: 't@t.com', website: '',
        slug: 'test-restaurant', business_hours: {}, reservation_settings: {},
        average_dining_duration_minutes: 90,
      },
      error: null,
    });
    const { req, res } = createMockReqRes({ query: { action: 'restaurant', slug: 'test-restaurant' } });
    await handler(req, res);
    expect(res.status).toHaveBeenCalledWith(200);
    expect(mockBumpFailureCount).not.toHaveBeenCalled();
  });

  test('accepts valid lowercase + digits + hyphens slug', async () => {
    mockSingle.mockResolvedValueOnce({ data: null, error: { message: 'Not found' } });
    const { req, res } = createMockReqRes({ query: { action: 'restaurant', slug: 'pizzeria-da-romano-42' } });
    await handler(req, res);
    // Must NOT 400 — slug pattern OK, downstream 404 is allowed here.
    expect(res.status).not.toHaveBeenCalledWith(400);
  });

  test('a deposit restaurant offers only the days a card hold lasts', async () => {
    const row = {
      id: 'rest-1', restaurant_name: 'Test', restaurant_type: 'Italian', city: 'X', country: 'BR',
      phone: '+55', email: 't@t.com', website: '', slug: 'test-restaurant', business_hours: {},
      reservation_settings: { advance_booking_days: 30 }, average_dining_duration_minutes: 90,
    };
    mockSingle.mockResolvedValueOnce({ data: { ...row, deposit_config: { enabled: true, type: 'flat', amount: 20 } }, error: null });
    let { req, res } = createMockReqRes({ query: { action: 'restaurant', slug: 'test-restaurant' } });
    await handler(req, res);
    expect(res.json.mock.calls[0][0].data.advance_booking_days).toBe(5);

    mockSingle.mockResolvedValueOnce({ data: { ...row, deposit_config: { enabled: false } }, error: null });
    ({ req, res } = createMockReqRes({ query: { action: 'restaurant', slug: 'test-restaurant' } }));
    await handler(req, res);
    expect(res.json.mock.calls[0][0].data.advance_booking_days).toBe(30);
  });

  test('returns restaurant data for valid slug', async () => {
    mockSingle.mockResolvedValueOnce({
      data: {
        id: 'rest-1',
        restaurant_name: 'Test Restaurant',
        restaurant_type: 'Italian',
        city: 'São Paulo',
        country: 'Brazil',
        phone: '+5511999999999',
        email: 'test@rest.com',
        website: 'https://test.com',
        slug: 'test-restaurant',
        business_hours: { monday: { is_open: true, open_time: '12:00', close_time: '22:00' } },
        reservation_settings: { max_party_size: 10 },
        average_dining_duration_minutes: 90,
      },
      error: null,
    });

    const { req, res } = createMockReqRes({ query: { action: 'restaurant', slug: 'test-restaurant' } });
    await handler(req, res);
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      success: true,
      data: expect.objectContaining({
        name: 'Test Restaurant',
        slug: 'test-restaurant',
        max_party_size: 10,
      }),
    }));
  });
});

// ============================================================
// action=availability
// ============================================================
describe('Portal: availability action', () => {
  test('returns 400 without required params', async () => {
    const { req, res } = createMockReqRes({ query: { action: 'availability' } });
    await handler(req, res);
    expect(res.status).toHaveBeenCalledWith(400);
  });

  test('returns 400 for invalid party_size', async () => {
    const { req, res } = createMockReqRes({
      query: { action: 'availability', restaurant_id: 'r1', date: '2026-03-01', party_size: '0' },
    });
    await handler(req, res);
    expect(res.status).toHaveBeenCalledWith(400);
  });

  test('returns 400 for invalid date format', async () => {
    const { req, res } = createMockReqRes({
      query: { action: 'availability', restaurant_id: 'r1', date: '01-03-2026', party_size: '4' },
    });
    await handler(req, res);
    expect(res.status).toHaveBeenCalledWith(400);
  });

  test('returns 404 when restaurant not found', async () => {
    mockSingle.mockResolvedValueOnce({ data: null, error: { message: 'Not found' } });
    const { req, res } = createMockReqRes({
      query: { action: 'availability', restaurant_id: 'r1', date: '2026-03-01', party_size: '4' },
    });
    await handler(req, res);
    expect(res.status).toHaveBeenCalledWith(404);
  });
});

// ============================================================
// action=reserve
// ============================================================
describe('Portal: reserve action', () => {
  test('returns 405 for GET method', async () => {
    const { req, res } = createMockReqRes({
      method: 'GET',
      query: { action: 'reserve' },
    });
    await handler(req, res);
    expect(res.status).toHaveBeenCalledWith(405);
  });

  test('returns 400 for missing required fields', async () => {
    const { req, res } = createMockReqRes({
      method: 'POST',
      query: {},
      body: { action: 'reserve', restaurant_id: 'r1' },
    });
    await handler(req, res);
    expect(res.status).toHaveBeenCalledWith(400);
  });

  test('returns 400 for invalid party_size', async () => {
    const { req, res } = createMockReqRes({
      method: 'POST',
      body: {
        action: 'reserve',
        restaurant_id: 'r1',
        customer_name: 'Test',
        customer_phone: '+5511999999999',
        party_size: 25,
        date: '2026-03-01',
        time: '19:00',
      },
    });
    await handler(req, res);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      message: expect.stringContaining('party_size'),
    }));
  });

  test('returns 400 for invalid date format', async () => {
    const { req, res } = createMockReqRes({
      method: 'POST',
      body: {
        action: 'reserve',
        restaurant_id: 'r1',
        customer_name: 'Test',
        customer_phone: '+5511999999999',
        party_size: 4,
        date: '01-03-2026',
        time: '19:00',
      },
    });
    await handler(req, res);
    expect(res.status).toHaveBeenCalledWith(400);
  });

  test('returns 400 for invalid time format', async () => {
    const { req, res } = createMockReqRes({
      method: 'POST',
      body: {
        action: 'reserve',
        restaurant_id: 'r1',
        customer_name: 'Test',
        customer_phone: '+5511999999999',
        party_size: 4,
        date: '2026-03-01',
        time: '7pm',
      },
    });
    await handler(req, res);
    expect(res.status).toHaveBeenCalledWith(400);
  });

  test('returns 400 for past date', async () => {
    const { req, res } = createMockReqRes({
      method: 'POST',
      body: {
        action: 'reserve',
        restaurant_id: 'r1',
        customer_name: 'Test',
        customer_phone: '+5511999999999',
        party_size: 4,
        date: '2020-01-01',
        time: '19:00',
      },
    });
    await handler(req, res);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      message: expect.stringContaining('past'),
    }));
  });

  test('returns 404 when restaurant not found during reserve', async () => {
    mockSingle.mockResolvedValueOnce({ data: null, error: { message: 'Not found' } });

    const { req, res } = createMockReqRes({
      method: 'POST',
      body: {
        action: 'reserve',
        restaurant_id: 'nonexistent',
        customer_name: 'Test User',
        customer_phone: '+5511999999999',
        party_size: 2,
        date: '2027-04-01',
        time: '19:00',
      },
    });
    await handler(req, res);
    expect(res.status).toHaveBeenCalledWith(404);
  });

  test('creates reservation and returns 201', async () => {
    // Restaurant found
    mockSingle.mockResolvedValueOnce({
      data: {
        id: 'r1',
        restaurant_name: 'Test Restaurant',
        reservation_settings: { max_party_size: 10 },
        business_hours: {},
        average_dining_duration_minutes: 90,
      },
      error: null,
    });
    // Created reservation
    mockBookGuestReservation.mockResolvedValueOnce({
      success: true,
      status: 'created',
      data: {
        id: 'db-uuid-1',
        reservation_id: 'RES-TEST-123',
        customer_name: 'Test User',
        party_size: 2,
        date: '2027-04-01',
        time: '19:00',
        reservation_status: 'confirmed',
      },
    });

    const { req, res } = createMockReqRes({
      method: 'POST',
      body: {
        action: 'reserve',
        restaurant_id: 'r1',
        customer_name: 'Test User',
        customer_phone: '+5511999999999',
        party_size: 2,
        date: '2027-04-01',
        time: '19:00',
      },
    });
    await handler(req, res);
    expect(res.status).toHaveBeenCalledWith(201);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      success: true,
      reservation: expect.objectContaining({
        id: 'RES-TEST-123',
        name: 'Test User',
      }),
    }));
  });
});

// ============================================================
// action=availability (slot generation)
// ============================================================
describe('Portal: availability from the booking rule', () => {
  // The list is the rule's answer (check_guest_slots) for every half hour of
  // the date. The rule itself is tested against Postgres in
  // scripts/auditoria-reservas (r10-pagina-horarios).
  const DAY = '2027-04-05';
  const RESTAURANT = { id: 'r1', restaurant_name: 'Test Restaurant', business_hours: {}, reservation_settings: { advance_booking_days: 10 } };
  async function list(query = {}) {
    mockSingle.mockResolvedValueOnce({ data: RESTAURANT, error: null });
    const { req, res } = createMockReqRes({
      query: { action: 'availability', restaurant_id: 'r1', date: DAY, party_size: '2', ...query },
    });
    await handler(req, res);
    return { status: res.status.mock.calls[0][0], body: res.json.mock.calls[0][0] };
  }
  const answerAt = byTime => start => byTime[start.slice(11)] || { status: 'outside_hours' };

  test('a deposit restaurant lists no times past the days a card hold lasts', async () => {
    mockSingle.mockResolvedValueOnce({
      data: { ...RESTAURANT, timezone: 'UTC', reservation_settings: { advance_booking_days: 400 }, deposit_config: { enabled: true, type: 'flat', amount: 20 } },
      error: null,
    });
    const far = new Date(Date.now() + 12 * 86400000).toISOString().slice(0, 10);
    const { req, res } = createMockReqRes({ query: { action: 'availability', restaurant_id: 'r1', date: far, party_size: '2' } });
    await handler(req, res);
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json.mock.calls[0][0]).toMatchObject({
      success: true, available: false, slots: [], message: 'Reservations can only be made up to 5 days in advance.',
    });
    expect(mockRpc).not.toHaveBeenCalled();
  });

  test('asks the rule for every half hour of the date, with the party as a number', async () => {
    await list({ party_size: '4' });
    expect(mockRpc).toHaveBeenCalledTimes(1);
    const [fn, args] = mockRpc.mock.calls[0];
    expect(fn).toBe('check_guest_slots');
    expect(args).toMatchObject({ p_restaurant_id: 'r1', p_party_size: 4 });
    expect(args.p_starts).toHaveLength(48);
    expect(args.p_starts[0]).toBe(`${DAY}T00:00`);
    expect(args.p_starts[39]).toBe(`${DAY}T19:30`);
    expect(args.p_starts[47]).toBe(`${DAY}T23:30`);
  });

  test('ok is available with its seats, unavailable and party_too_large are shown taken, the rest is left out', async () => {
    mockStatusAt = answerAt({
      '12:00': { status: 'past_slot' },
      '18:30': { status: 'too_soon' },
      '19:00': { status: 'ok', seats_available: 6 },
      '19:30': { status: 'unavailable', seats_available: 1 },
      '20:00': { status: 'party_too_large' },
      '20:30': { status: 'too_late' },
    });
    const { status, body } = await list();
    expect(status).toBe(200);
    expect(body).toMatchObject({ success: true, restaurant_name: 'Test Restaurant', date: DAY, party_size: 2 });
    expect(body.slots).toEqual([
      { time: '19:00', available: true, available_seats: 6 },
      { time: '19:30', available: false, available_seats: 1 },
      { time: '20:00', available: false, available_seats: 0 },
    ]);
    expect(body.operating_hours).toEqual({ open: '19:00', close: '20:00' });
  });

  test.each([
    ['a closed day', { '12:00': { status: 'outside_hours' } }, /closed on this day/],
    ['a day whose times have all passed', { '12:00': { status: 'past_slot' } }, /No times left on this day/],
    ['a day whose last times are less than an hour away', { '12:00': { status: 'too_soon' } }, /No times left on this day/],
    ['a date past the booking window', { '12:00': { status: 'too_far' } }, /up to 10 days in advance/],
  ])('%s is an empty list with a message', async (_, byTime, message) => {
    mockStatusAt = answerAt(byTime);
    const { status, body } = await list();
    expect(status).toBe(200);
    expect(body).toMatchObject({ success: true, available: false, slots: [] });
    expect(body.message).toMatch(message);
  });

  test('a well-formed but impossible date, refused by the rule as invalid_input, is a 400', async () => {
    mockStatusAt = () => ({ status: 'invalid_input' });
    const { status } = await list({ date: '2027-02-30' });
    expect(status).toBe(400);
  });

  test('a restaurant the rule does not find is a 404, and a failed rule check is a 500 with no list', async () => {
    mockRpc.mockResolvedValueOnce({ data: { status: 'restaurant_unavailable' }, error: null });
    expect((await list()).status).toBe(404);

    mockRpc.mockResolvedValueOnce({ data: null, error: { message: 'down' } });
    const failed = await list();
    expect(failed.status).toBe(500);
    expect(failed.body.slots).toBeUndefined();
  });
});

// ============================================================
// Top-level catch block (lines 55-57)
// ============================================================
describe('Portal: top-level catch block', () => {
  test('returns 500 on unhandled exception in sub-handler (lines 55-57)', async () => {
    // Throw synchronously from single() so the async handleGetRestaurant rejects,
    // propagating to the top-level try-catch in the main handler.
    mockSingle.mockImplementationOnce(() => { throw new Error('Unexpected DB crash'); });

    const { req, res } = createMockReqRes({
      query: { action: 'restaurant', slug: 'test-slug' },
    });
    await handler(req, res);

    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      success: false,
      message: 'Something went wrong. Please try again.',
    }));
  });
});

// ============================================================
// Party size limit (line 352)
// ============================================================
describe('Portal: reserve - party size limit', () => {
  test('a party over max_party_size is refused by the booking rule, with the stored limit', async () => {
    mockBookGuestReservation.mockResolvedValueOnce({ success: false, status: 'party_too_large', data: { status: 'party_too_large' } });
    mockSingle.mockResolvedValueOnce({
      data: {
        id: 'r1',
        restaurant_name: 'Test Restaurant',
        reservation_settings: { max_party_size: 5 },
        business_hours: {},
        average_dining_duration_minutes: 90,
      },
      error: null,
    });

    const { req, res } = createMockReqRes({
      method: 'POST',
      body: {
        action: 'reserve',
        restaurant_id: 'r1',
        customer_name: 'Big Group',
        customer_phone: '+5511999999999',
        party_size: 10,
        date: '2027-04-01',
        time: '19:00',
      },
    });
    await handler(req, res);

    expect(mockBookGuestReservation).toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      message: expect.stringContaining('Maximum party size is 5'),
    }));
  });

  // Until 20/12/2026 the page refused parties over 12 when the restaurant set
  // no limit, while the time list, voice and WhatsApp (the booking rule) took them.
  test('with no party limit set, a party of 14 reaches the booking rule', async () => {
    mockBookGuestReservation.mockResolvedValueOnce({ success: false, status: 'unavailable', data: { status: 'unavailable', seats_available: 4 } });
    mockSingle.mockResolvedValueOnce({
      data: { id: 'r1', restaurant_name: 'Test Restaurant', reservation_settings: {}, business_hours: {}, average_dining_duration_minutes: 90 },
      error: null,
    });
    const { req, res } = createMockReqRes({
      method: 'POST',
      body: { action: 'reserve', restaurant_id: 'r1', customer_name: 'Big Group', customer_phone: '+5511999999999', party_size: 14, date: '2027-04-01', time: '19:00' },
    });
    await handler(req, res);
    expect(mockBookGuestReservation).toHaveBeenCalledWith('r1', expect.objectContaining({ party_size: 14 }), expect.anything());
    expect(res.status).toHaveBeenCalledWith(409);
  });
});

// ============================================================
// DB insert error (lines 411-412)
// ============================================================
describe('Portal: reserve - DB insert error', () => {
  test('returns 500 when reservation insert fails (lines 411-412)', async () => {
    mockSingle.mockResolvedValueOnce({
      data: {
        id: 'r1',
        restaurant_name: 'Test Restaurant',
        reservation_settings: { max_party_size: 10 },
        business_hours: {},
        average_dining_duration_minutes: 90,
      },
      error: null,
    });
    // The booking function returns an error
    mockBookGuestReservation.mockResolvedValueOnce({ success: false, status: 'error', error: { message: 'insert constraint violation' } });

    const { req, res } = createMockReqRes({
      method: 'POST',
      body: {
        action: 'reserve',
        restaurant_id: 'r1',
        customer_name: 'Test User',
        customer_phone: '+5511999999999',
        party_size: 2,
        date: '2027-04-01',
        time: '19:00',
      },
    });
    await handler(req, res);

    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      message: 'Could not create reservation. Please try again.',
    }));
  });
});

// ============================================================
// Locked booking (book_guest_reservation): the final, binding check
// ============================================================
describe('Portal: reserve - locked booking function', () => {
  const BODY = {
    action: 'reserve',
    restaurant_id: 'r1',
    customer_name: 'Lock User',
    customer_phone: ' +5511977777777 ',
    customer_email: ' lock@example.com ',
    party_size: 4,
    date: '2027-04-01',
    time: '19:00',
    deposit_payment_intent_id: 'pi_123',
    deposit_amount: 80,
  };
  function setupPreChecksPass() {
    mockSingle.mockResolvedValueOnce({
      data: {
        id: 'r1',
        restaurant_name: 'Test Restaurant',
        reservation_settings: { max_party_size: 10, advance_booking_days: 60 },
        business_hours: {},
        average_dining_duration_minutes: 90,
      },
      error: null,
    });
  }

  test('books through the portal function without forwarding browser-supplied payment data', async () => {
    setupPreChecksPass();
    mockBookGuestReservation.mockResolvedValueOnce({
      success: true, status: 'created',
      data: { id: 'db-1', reservation_id: 'RES-LOCK-1', customer_name: 'Lock User', party_size: 4,
        date: '2027-04-01', time: '19:00', reservation_status: 'confirmed' },
    });
    const { req, res } = createMockReqRes({ method: 'POST', body: BODY });
    await handler(req, res);

    expect(res.status).toHaveBeenCalledWith(201);
    expect(mockBookGuestReservation).toHaveBeenCalledTimes(1);
    const [restaurantId, fields, options] = mockBookGuestReservation.mock.calls[0];
    expect(restaurantId).toBe('r1');
    expect(options.deposit).toBeUndefined();
    expect(fields).toEqual(expect.objectContaining({
      source: 'online_portal', customer_name: 'Lock User', customer_phone: '+5511977777777',
      customer_email: 'lock@example.com', party_size: 4, date: '2027-04-01', time: '19:00',
    }));
    expect(fields.reservation_id).toEqual(expect.any(String));
    expect(fields).not.toHaveProperty('deposit_payment_intent_id');
    expect(fields).not.toHaveProperty('deposit_amount');
    expect(mockInsert).not.toHaveBeenCalled();
  });

  // Auditoria de 28/12/2026, F3: a página repetia o pedido quando a resposta se
  // perdia e nasciam duas reservas. Agora ela manda uma chave por envio.
  describe('retry key from the page', () => {
    const KEY = '3f2b8c1e-6a4d-4e2b-9c7a-1d5e8f0a2b4c';
    const created = { success: true, status: 'created',
      data: { id: 'db-1', reservation_id: 'RES-LOCK-1', customer_name: 'Lock User', party_size: 4,
        date: '2027-04-01', time: '19:00', reservation_status: 'confirmed' } };
    async function send(body) {
      setupPreChecksPass();
      const { req, res } = createMockReqRes({ method: 'POST', body });
      await handler(req, res);
      return res;
    }

    test('the same key and details give the same database key; other details give another', async () => {
      mockBookGuestReservation.mockResolvedValue(created);
      await send({ ...BODY, request_key: KEY });
      await send({ ...BODY, request_key: KEY, customer_phone: '+55 (11) 97777-7777' });
      await send({ ...BODY, request_key: KEY, time: '20:00' });
      const keys = mockBookGuestReservation.mock.calls.slice(-3).map(c => c[2].requestKey);
      mockBookGuestReservation.mockReset();

      expect(keys[0]).toMatch(/^page:v1:[0-9a-f]{64}$/);
      expect(keys[1]).toBe(keys[0]);
      expect(keys[2]).toMatch(/^page:v1:[0-9a-f]{64}$/);
      expect(keys[2]).not.toBe(keys[0]);
      expect(keys[0]).not.toContain(KEY);
    });

    test('a request without a key books as before, with no key', async () => {
      mockBookGuestReservation.mockResolvedValueOnce(created);
      const res = await send(BODY);
      expect(res.status).toHaveBeenCalledWith(201);
      expect(mockBookGuestReservation.mock.calls.at(-1)[2].requestKey).toBeUndefined();
    });

    test.each(['abc', 42, 'page:v1:' + 'a'.repeat(64), ''])('a malformed key (%p) is refused before booking', async (bad) => {
      mockBookGuestReservation.mockClear();
      const res = await send({ ...BODY, request_key: bad });
      mockSingle.mockReset();
      expect(res.status).toHaveBeenCalledWith(400);
      expect(mockBookGuestReservation).not.toHaveBeenCalled();
    });

    test('a repeated request answers 200 with the first booking and sends nothing again', async () => {
      mockBookGuestReservation.mockResolvedValueOnce({ success: false, status: 'existing',
        data: { ...created.data, status: 'existing' } });
      const res = await send({ ...BODY, request_key: KEY });
      expect(res.status).toHaveBeenCalledWith(200);
      const body = res.json.mock.calls[0][0];
      expect(body.success).toBe(true);
      expect(body.reservation).toEqual(expect.objectContaining({ id: 'RES-LOCK-1', status: 'confirmed', party_size: 4 }));
    });

    test('a repeat of a booking the guest already cancelled is refused with a clear code', async () => {
      mockBookGuestReservation.mockResolvedValueOnce({ success: false, status: 'cancelled_intent', data: { status: 'cancelled_intent' } });
      const res = await send({ ...BODY, request_key: KEY });
      expect(res.status).toHaveBeenCalledWith(409);
      expect(res.json.mock.calls[0][0]).toEqual(expect.objectContaining({ success: false, code: 'booking_cancelled' }));
    });
  });

  test('a booking that lost the race for the last seats gets 409 with the seats left', async () => {
    setupPreChecksPass();
    mockBookGuestReservation.mockResolvedValueOnce({ success: false, status: 'unavailable', data: { status: 'unavailable', seats_available: 2 } });
    const { req, res } = createMockReqRes({ method: 'POST', body: BODY });
    await handler(req, res);

    expect(res.status).toHaveBeenCalledWith(409);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ success: false, available_seats: 2 }));
    expect(mockSendNewBookingAlertEmail).not.toHaveBeenCalled();
  });

  test.each([
    ['too_late', /after the last seating/],
    ['too_soon', /at least 1 hour in advance/],
    ['outside_hours', /does not take bookings at that time/],
    ['past_slot', /already passed/],
    ['too_far', /up to 60 days/],
    ['party_too_large', /Maximum party size is 10/],
    ['invalid_input', /Invalid reservation details/],
  ])('a %s refusal from the function is a 400 with a clear message', async (status, message) => {
    setupPreChecksPass();
    mockBookGuestReservation.mockResolvedValueOnce({ success: false, status, data: { status } });
    const { req, res } = createMockReqRes({ method: 'POST', body: BODY });
    await handler(req, res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ success: false, message: expect.stringMatching(message) }));
  });

  // r14: the JavaScript copy refused every time of a service closing after midnight.
  test('hours, notice, window and limits are left to the booking rule, the only rule', async () => {
    setupPreChecksPass();
    mockBookGuestReservation.mockResolvedValueOnce({ success: false, status: 'too_soon', data: { status: 'too_soon' } });
    const { req, res } = createMockReqRes({ method: 'POST', body: BODY });
    await handler(req, res);
    expect(mockBookGuestReservation).toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(400);
  });

  test('a restaurant that went inactive meanwhile is a 404', async () => {
    setupPreChecksPass();
    mockBookGuestReservation.mockResolvedValueOnce({ success: false, status: 'restaurant_unavailable', data: {} });
    const { req, res } = createMockReqRes({ method: 'POST', body: BODY });
    await handler(req, res);
    expect(res.status).toHaveBeenCalledWith(404);
  });

  // Found live on 20/12/2026 after the JavaScript copy left: these passed the
  // shape checks and the database cast turned them into a 500.
  test.each([
    ['an impossible month', { date: '2026-13-01' }, /Invalid date/],
    ['an impossible day', { date: '2026-02-30' }, /Invalid date/],
    ['an impossible clock time', { time: '25:99' }, /Invalid time/],
  ])('%s is a 400 before any booking', async (_, change, message) => {
    const { req, res } = createMockReqRes({ method: 'POST', body: { ...BODY, ...change } });
    await handler(req, res);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringMatching(message) }));
    expect(mockBookGuestReservation).not.toHaveBeenCalled();
  });

  test('special requests over 1000 characters are refused before any booking', async () => {
    const { req, res } = createMockReqRes({ method: 'POST', body: { ...BODY, special_requests: 'x'.repeat(1001) } });
    await handler(req, res);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(mockBookGuestReservation).not.toHaveBeenCalled();
  });
});

// ============================================================
// Email confirmation (portal uses _lib/email.js)
// ============================================================
describe('Portal: reserve - email confirmation', () => {
  function setupSuccessfulReserve(restaurantData = {}) {
    mockSingle.mockResolvedValueOnce({
      data: {
        id: 'r1',
        restaurant_name: 'Test Restaurant',
        email: 'owner@restaurant.com',
        reservation_settings: { max_party_size: 10, cancellation_policy: 'Free cancellation 2h before' },
        business_hours: {},
        average_dining_duration_minutes: 90,
        ...restaurantData,
      },
      error: null,
    });
    mockBookGuestReservation.mockResolvedValueOnce({
      success: true,
      status: 'created',
      data: {
        id: 'db-uuid-1',
        reservation_id: 'RES-TEST-123',
        customer_name: 'Email User',
        party_size: 2,
        date: '2027-04-01',
        time: '19:00',
        reservation_status: 'confirmed',
      },
    });
  }

  test('calls sendReservationConfirmationEmail when customer_email is provided', async () => {
    setupSuccessfulReserve();

    const { req, res } = createMockReqRes({
      method: 'POST',
      body: {
        action: 'reserve',
        restaurant_id: 'r1',
        customer_name: 'Email User',
        customer_phone: '+5511999999999',
        customer_email: 'user@example.com',
        party_size: 2,
        date: '2027-04-01',
        time: '19:00',
      },
    });
    await handler(req, res);
    await new Promise(resolve => setTimeout(resolve, 20));

    expect(res.status).toHaveBeenCalledWith(201);
    expect(mockSendReservationConfirmationEmail).toHaveBeenCalledWith(expect.objectContaining({
      customerEmail: 'user@example.com',
      customerName: 'Email User',
      restaurantName: 'Test Restaurant',
      reservationId: 'RES-TEST-123',
      partySize: 2,
    }));
  });

  test('test mode: a test restaurant guest gets no e-mail and no WhatsApp, the owner gets no alert, the booking succeeds', async () => {
    setupSuccessfulReserve({ whatsapp_enabled: true, whatsapp_phone_number: '+5511900000000' });
    mockGuestAllowed = false;
    try {
      const { req, res } = createMockReqRes({
        method: 'POST',
        body: {
          action: 'reserve',
          restaurant_id: 'r1',
          customer_name: 'Email User',
          customer_phone: '+5511999999999',
          customer_email: 'estranho@example.com',
          party_size: 2,
          date: '2027-04-01',
          time: '19:00',
        },
      });
      await handler(req, res);
      await new Promise(resolve => setTimeout(resolve, 20));

      expect(res.status).toHaveBeenCalledWith(201);
      expect(mockSendReservationConfirmationEmail).not.toHaveBeenCalled();
      expect(mockSendReservationConfirmation).not.toHaveBeenCalled();
      // The owner contact of a test restaurant was typed by the visitor: no alert either.
      expect(mockSendNewBookingAlertEmail).not.toHaveBeenCalled();
      expect(mockSendNewBookingAlertWhatsApp).not.toHaveBeenCalled();
    } finally {
      mockGuestAllowed = true;
    }
  });

  test('a failed test-mode check sends nothing and is logged as a failed check, not as test mode', async () => {
    setupSuccessfulReserve({ whatsapp_enabled: true, whatsapp_phone_number: '+5511900000000' });
    mockGuestAllowed = 'unknown';
    mockLogWarn.mockClear(); mockLogInfo.mockClear();
    try {
      const { req, res } = createMockReqRes({
        method: 'POST',
        body: {
          action: 'reserve', restaurant_id: 'r1', customer_name: 'Email User', customer_phone: '+5511999999999',
          customer_email: 'estranho@example.com', party_size: 2, date: '2027-04-01', time: '19:00',
        },
      });
      await handler(req, res);
      await new Promise(resolve => setTimeout(resolve, 20));
      expect(res.status).toHaveBeenCalledWith(201);
      expect(mockSendReservationConfirmationEmail).not.toHaveBeenCalled();
      expect(mockSendReservationConfirmation).not.toHaveBeenCalled();
      expect(mockSendNewBookingAlertEmail).not.toHaveBeenCalled();
      expect(mockSendNewBookingAlertWhatsApp).not.toHaveBeenCalled();
      // four blocked channels, one warning line each; none is labelled test mode
      expect(mockLogWarn.mock.calls.filter(c => c[0] === 'Send skipped: test-mode check failed')).toHaveLength(4);
      expect(mockLogInfo).not.toHaveBeenCalledWith('Test mode: guest send suppressed');
    } finally {
      mockGuestAllowed = true;
    }
  });

  test('a real restaurant guest still gets the e-mail and the WhatsApp confirmation', async () => {
    setupSuccessfulReserve({ whatsapp_enabled: true, whatsapp_phone_number: '+5511900000000' });
    const { req, res } = createMockReqRes({
      method: 'POST',
      body: {
        action: 'reserve',
        restaurant_id: 'r1',
        customer_name: 'Email User',
        customer_phone: '+5511999999999',
        customer_email: 'user@example.com',
        party_size: 2,
        date: '2027-04-01',
        time: '19:00',
      },
    });
    await handler(req, res);
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(mockSendReservationConfirmationEmail).toHaveBeenCalledTimes(1);
    expect(mockSendReservationConfirmation).toHaveBeenCalledWith('+5511999999999', expect.any(Object));
    expect(mockSendNewBookingAlertEmail).toHaveBeenCalledTimes(1);
    expect(mockSendNewBookingAlertWhatsApp).toHaveBeenCalledTimes(1);
  });

  test('calls sendNewBookingAlertEmail to notify restaurant owner', async () => {
    setupSuccessfulReserve();

    const { req, res } = createMockReqRes({
      method: 'POST',
      body: {
        action: 'reserve',
        restaurant_id: 'r1',
        customer_name: 'Email User',
        customer_phone: '+5511999999999',
        customer_email: 'user@example.com',
        party_size: 2,
        date: '2027-04-01',
        time: '19:00',
      },
    });
    await handler(req, res);
    await new Promise(resolve => setTimeout(resolve, 20));

    expect(mockSendNewBookingAlertEmail).toHaveBeenCalledWith(expect.objectContaining({
      ownerEmail: 'owner@restaurant.com',
      customerName: 'Email User',
      reservationId: 'RES-TEST-123',
    }));
  });

  test('does not call confirmation email when customer_email is absent', async () => {
    setupSuccessfulReserve();

    const { req, res } = createMockReqRes({
      method: 'POST',
      body: {
        action: 'reserve',
        restaurant_id: 'r1',
        customer_name: 'No Email User',
        customer_phone: '+5511999999999',
        party_size: 2,
        date: '2027-04-01',
        time: '19:00',
      },
    });
    await handler(req, res);
    await new Promise(resolve => setTimeout(resolve, 20));

    expect(mockSendReservationConfirmationEmail).not.toHaveBeenCalled();
  });

  test('does not call owner alert when restaurant has no email', async () => {
    setupSuccessfulReserve({ email: null });

    const { req, res } = createMockReqRes({
      method: 'POST',
      body: {
        action: 'reserve',
        restaurant_id: 'r1',
        customer_name: 'Test User',
        customer_phone: '+5511999999999',
        customer_email: 'user@example.com',
        party_size: 2,
        date: '2027-04-01',
        time: '19:00',
      },
    });
    await handler(req, res);
    await new Promise(resolve => setTimeout(resolve, 20));

    expect(mockSendNewBookingAlertEmail).not.toHaveBeenCalled();
  });

  test('response is 201 even when confirmation email rejects (fire-and-forget)', async () => {
    setupSuccessfulReserve();
    mockSendReservationConfirmationEmail.mockRejectedValueOnce(new Error('Email service down'));

    const { req, res } = createMockReqRes({
      method: 'POST',
      body: {
        action: 'reserve',
        restaurant_id: 'r1',
        customer_name: 'Email User',
        customer_phone: '+5511999999999',
        customer_email: 'user@example.com',
        party_size: 2,
        date: '2027-04-01',
        time: '19:00',
      },
    });
    await handler(req, res);
    await new Promise(resolve => setTimeout(resolve, 20));

    expect(res.status).toHaveBeenCalledWith(201);
  });
});

// ============================================================
// action=reservation (lookup by confirmation ID)
// ============================================================
describe('Portal: reservation action (lookup by ID)', () => {
  test('returns 400 without id param', async () => {
    const { req, res } = createMockReqRes({ query: { action: 'reservation' } });
    await handler(req, res);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ success: false }));
  });

  test('returns 400 for oversized id', async () => {
    const { req, res } = createMockReqRes({
      query: { action: 'reservation', id: 'A'.repeat(61) },
    });
    await handler(req, res);
    expect(res.status).toHaveBeenCalledWith(400);
  });

  test('returns 404 when reservation not found', async () => {
    mockSingle.mockResolvedValueOnce({ data: null, error: { message: 'Not found' } });

    const { req, res } = createMockReqRes({
      query: { action: 'reservation', id: 'RES-NONEXISTENT-123' },
    });
    await handler(req, res);
    expect(res.status).toHaveBeenCalledWith(404);
  });

  test('returns reservation data when found', async () => {
    // First single(): reservation lookup
    mockSingle.mockResolvedValueOnce({
      data: {
        id: 'db-uuid-1',
        reservation_id: 'RES-TEST-123',
        restaurant_id: 'r1',
        customer_name: 'John Doe',
        party_size: 4,
        date: '2027-04-01',
        time: '19:00',
        status: 'confirmed',
      },
      error: null,
    });
    // Second single(): restaurant name lookup
    mockSingle.mockResolvedValueOnce({
      data: { restaurant_name: 'Test Restaurant' },
      error: null,
    });

    const { req, res } = createMockReqRes({
      query: { action: 'reservation', id: 'RES-TEST-123' },
    });
    await handler(req, res);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      success: true,
      reservation: expect.objectContaining({
        id: 'RES-TEST-123',
        name: 'John Doe',
        party_size: 4,
        date: '2027-04-01',
        time: '19:00',
        status: 'confirmed',
        restaurant_name: 'Test Restaurant',
      }),
    }));
  });

  test('falls back to "Restaurant" when restaurant_config lookup fails', async () => {
    mockSingle.mockResolvedValueOnce({
      data: {
        id: 'db-uuid-1',
        reservation_id: 'RES-TEST-123',
        restaurant_id: 'r1',
        customer_name: 'Jane Doe',
        party_size: 2,
        date: '2027-04-01',
        time: '20:00',
        status: 'confirmed',
      },
      error: null,
    });
    // Restaurant name lookup fails
    mockSingle.mockResolvedValueOnce({ data: null, error: { message: 'Not found' } });

    const { req, res } = createMockReqRes({
      query: { action: 'reservation', id: 'RES-TEST-123' },
    });
    await handler(req, res);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      reservation: expect.objectContaining({
        restaurant_name: 'Restaurant',
      }),
    }));
  });
});

// ============================================================
// WhatsApp alert on new booking
// ============================================================
describe('Portal: reserve - WhatsApp owner alert', () => {
  function setupSuccessfulReserveWhatsApp(restaurantData = {}) {
    mockSingle.mockResolvedValueOnce({
      data: {
        id: 'r1',
        restaurant_name: 'Test Restaurant',
        email: 'owner@restaurant.com',
        whatsapp_enabled: true,
        whatsapp_phone_number: '+5511999999999',
        reservation_settings: { max_party_size: 10 },
        business_hours: {},
        average_dining_duration_minutes: 90,
        ...restaurantData,
      },
      error: null,
    });
    mockBookGuestReservation.mockResolvedValueOnce({
      success: true,
      status: 'created',
      data: {
        id: 'db-uuid-1',
        reservation_id: 'RES-TEST-123',
        customer_name: 'WA User',
        party_size: 3,
        date: '2027-04-01',
        time: '20:00',
        reservation_status: 'confirmed',
      },
    });
  }

  const BASE_BODY = {
    action: 'reserve',
    restaurant_id: 'r1',
    customer_name: 'WA User',
    customer_phone: '+5511888888888',
    party_size: 3,
    date: '2027-04-01',
    time: '20:00',
  };

  test('sends WhatsApp alert when whatsapp_enabled=true and configured', async () => {
    setupSuccessfulReserveWhatsApp();
    mockIsWhatsAppConfigured = true;

    const { req, res } = createMockReqRes({ method: 'POST', body: BASE_BODY });
    await handler(req, res);
    await new Promise(resolve => setTimeout(resolve, 20));

    expect(res.status).toHaveBeenCalledWith(201);
    expect(mockSendNewBookingAlertWhatsApp).toHaveBeenCalledWith(
      '+5511999999999',
      expect.objectContaining({
        reservationId: 'RES-TEST-123',
        customerName: 'WA User',
        customerPhone: '+5511888888888',
        partySize: 3,
        date: '2027-04-01',
        time: '20:00',
      })
    );
  });

  test('does not send WhatsApp alert when whatsapp_enabled=false', async () => {
    setupSuccessfulReserveWhatsApp({ whatsapp_enabled: false });
    mockIsWhatsAppConfigured = true;

    const { req, res } = createMockReqRes({ method: 'POST', body: BASE_BODY });
    await handler(req, res);
    await new Promise(resolve => setTimeout(resolve, 20));

    expect(mockSendNewBookingAlertWhatsApp).not.toHaveBeenCalled();
  });

  test('does not send WhatsApp alert when whatsapp_phone_number is null', async () => {
    setupSuccessfulReserveWhatsApp({ whatsapp_enabled: true, whatsapp_phone_number: null });
    mockIsWhatsAppConfigured = true;

    const { req, res } = createMockReqRes({ method: 'POST', body: BASE_BODY });
    await handler(req, res);
    await new Promise(resolve => setTimeout(resolve, 20));

    expect(mockSendNewBookingAlertWhatsApp).not.toHaveBeenCalled();
  });

  test('does not send WhatsApp alert when WhatsApp is not configured (no env vars)', async () => {
    setupSuccessfulReserveWhatsApp();
    mockIsWhatsAppConfigured = false;

    const { req, res } = createMockReqRes({ method: 'POST', body: BASE_BODY });
    await handler(req, res);
    await new Promise(resolve => setTimeout(resolve, 20));

    expect(mockSendNewBookingAlertWhatsApp).not.toHaveBeenCalled();
  });

  test('response is 201 even when WhatsApp alert fails (fire-and-forget)', async () => {
    setupSuccessfulReserveWhatsApp();
    mockIsWhatsAppConfigured = true;
    mockSendNewBookingAlertWhatsApp.mockRejectedValueOnce(new Error('WhatsApp API down'));

    const { req, res } = createMockReqRes({ method: 'POST', body: BASE_BODY });
    await handler(req, res);
    await new Promise(resolve => setTimeout(resolve, 20));

    expect(res.status).toHaveBeenCalledWith(201);
  });
});
