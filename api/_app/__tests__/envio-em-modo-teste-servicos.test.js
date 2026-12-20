'use strict';

/**
 * Test mode on the services that send to a guest without a booking handler
 * around them: the post-visit feedback, the retention campaigns, the automated
 * campaigns, the dashboard cancellation, the event booking mail and the
 * WhatsApp assistant's booking tool.
 *
 * Each case: a test restaurant's guest gets nothing, and a real restaurant's
 * guest still does. The guard is a switch here (its own tests: test-mode.test.js).
 */

let mockAllowed = true;
const mockSuppressedLog = jest.fn();
const mockWarnLog = jest.fn();

jest.mock('../_lib/test-mode', () => ({
  guestSendAllowed: async () => (mockAllowed === true ? { allowed: true } : { allowed: false, reason: mockAllowed === 'unknown' ? 'unknown' : 'test_mode' }),
  guestEmailAllowed: async () => mockAllowed === true,
  guestEmailDecision: async () => (mockAllowed === true ? { allowed: true } : { allowed: false, reason: mockAllowed === 'unknown' ? 'unknown' : 'test_mode' }),
}));
jest.mock('../_lib/secure-logger', () => ({
  createSecureLogger: () => ({
    info: (...a) => mockSuppressedLog(...a), warn: (...a) => mockWarnLog(...a), error: jest.fn(), debug: jest.fn(),
  }),
}));

beforeEach(() => { mockAllowed = true; mockSuppressedLog.mockClear(); mockWarnLog.mockClear(); });


// A failed check is one warning that says so, never the test-mode info line.
function expectCheckFailedLog() {
  expect(mockWarnLog).toHaveBeenCalledTimes(1);
  expect(mockWarnLog).toHaveBeenCalledWith('Send skipped: test-mode check failed');
  expect(mockSuppressedLog).not.toHaveBeenCalledWith('Test mode: guest send suppressed');
}

// A chainable, awaitable query that resolves to `result` and records updates.
function query(result, onUpdate) {
  const q = {};
  for (const name of ['select', 'eq', 'in', 'order', 'limit', 'gte', 'lte', 'not', 'is', 'upsert', 'insert']) {
    q[name] = () => q;
  }
  q.update = (values) => { if (onUpdate) onUpdate(values); return q; };
  q.schema = () => q;
  q.from = () => q;
  q.single = async () => result;
  q.maybeSingle = async () => result;
  q.then = (resolve, reject) => Promise.resolve(result).then(resolve, reject);
  return q;
}

// ---------------------------------------------------------------------------
describe('feedbackService.sendPendingFeedback', () => {
  const mockSendWhatsAppMessage = jest.fn(async () => ({ success: true, messageId: 'wamid' }));
  const updates = [];
  let sendPendingFeedback;

  beforeEach(() => {
    jest.resetModules();
    mockSendWhatsAppMessage.mockClear();
    updates.length = 0;
    jest.doMock('../_lib/whatsapp-sender', () => ({ sendWhatsAppMessage: (...a) => mockSendWhatsAppMessage(...a) }));
    jest.doMock('../_lib/supabase', () => ({
      supabaseAdmin: {
        from: () => query({
          data: [{ id: 'fb-1', restaurant_id: 'r1', customer_phone: '+5511999001234', customer_name: 'Ana', created_at: '2020-01-01T00:00:00Z' }],
          error: null,
        }, (values) => updates.push(values)),
        schema: () => query({ data: [{ id: 'r1', restaurant_name: 'Casa', feedback_config: { enabled: true, delay_minutes: 1 } }], error: null }),
      },
    }));
    ({ sendPendingFeedback } = require('../_services/feedbackService'));
  });

  test('a test restaurant guest gets no feedback request, and the row is closed so it cannot starve the batch', async () => {
    mockAllowed = false;
    expect(await sendPendingFeedback()).toBe(0);
    expect(mockSendWhatsAppMessage).not.toHaveBeenCalled();
    expect(updates).toEqual([{ status: 'expired' }]);
    expect(mockSuppressedLog).toHaveBeenCalledWith('Test mode: guest send suppressed');
  });

  test('a failed test-mode check sends nothing and leaves the row pending (not expired)', async () => {
    mockAllowed = 'unknown';
    expect(await sendPendingFeedback()).toBe(0);
    expect(mockSendWhatsAppMessage).not.toHaveBeenCalled();
    expect(updates).toEqual([]);
  });

  test('a real restaurant guest still gets the feedback request', async () => {
    expect(await sendPendingFeedback()).toBe(1);
    expect(mockSendWhatsAppMessage).toHaveBeenCalledTimes(1);
  });
});

// ---------------------------------------------------------------------------
describe('campaignService.sendCampaignBatch', () => {
  const mockSendWhatsAppMessage = jest.fn(async () => ({ success: true, messageId: 'wamid' }));
  const mockSendTemplateMessage = jest.fn(async () => ({ success: true, messageId: 'wamid' }));
  const recipientUpdates = [];
  let sendCampaignBatch;

  beforeEach(() => {
    jest.resetModules();
    mockSendWhatsAppMessage.mockClear();
    mockSendTemplateMessage.mockClear();
    recipientUpdates.length = 0;
    jest.doMock('../_lib/whatsapp-sender', () => ({
      sendWhatsAppMessage: (...a) => mockSendWhatsAppMessage(...a),
      sendTemplateMessage: (...a) => mockSendTemplateMessage(...a),
    }));
    jest.doMock('../_lib/supabase', () => ({
      supabaseAdmin: {
        schema: () => ({
          from: (table) => query(table === 'retention_campaigns'
            ? { data: { id: 'c1', restaurant_id: 'r1', status: 'active', channel: 'whatsapp', message: 'Oi {name}', sent_count: 0 }, error: null }
            : { data: { restaurant_name: 'Casa' }, error: null }),
        }),
        from: (table) => query(
          table === 'campaign_recipients'
            ? { data: [{ id: 'rec-1', customer_phone: '+5511999001234', customer_name: 'Ana' }], error: null }
            : { data: null, error: null },
          (values) => recipientUpdates.push(values),
        ),
      },
    }));
    ({ sendCampaignBatch } = require('../_services/campaignService'));
  });

  test('a test restaurant guest gets no campaign message, and the recipient is closed as failed', async () => {
    mockAllowed = false;
    expect(await sendCampaignBatch('c1', 10, 'r1')).toBe(0);
    expect(mockSendWhatsAppMessage).not.toHaveBeenCalled();
    expect(mockSendTemplateMessage).not.toHaveBeenCalled();
    expect(recipientUpdates[0]).toEqual({ status: 'failed', error: 'Not sent: test mode' });
  });

  test('a failed test-mode check sends nothing and leaves the recipient pending (not failed)', async () => {
    mockAllowed = 'unknown';
    expect(await sendCampaignBatch('c1', 10, 'r1')).toBe(0);
    expect(mockSendWhatsAppMessage).not.toHaveBeenCalled();
    expect(recipientUpdates).toEqual([]);
  });

  test('a real restaurant guest still gets the campaign message', async () => {
    await sendCampaignBatch('c1', 10, 'r1');
    expect(mockSendWhatsAppMessage).toHaveBeenCalledTimes(1);
  });
});

// ---------------------------------------------------------------------------
describe('automatedCampaignService.sendAutomatedMessage', () => {
  const mockSendCampaignEmail = jest.fn(async () => ({ sent: true }));
  let sendAutomatedMessage;

  beforeEach(() => {
    jest.resetModules();
    mockSendCampaignEmail.mockClear();
    jest.doMock('../_services/campaignEmailTemplates', () => ({ sendCampaignEmail: (...a) => mockSendCampaignEmail(...a) }));
    jest.doMock('../_lib/supabase', () => ({
      supabaseAdmin: { schema: () => query({ data: null, error: null, count: 0 }), from: () => query({ data: [], error: null }) },
    }));
    ({ sendAutomatedMessage } = require('../_services/automatedCampaignService'));
  });

  const args = {
    restaurantId: 'r1', customerId: 'c1', customerEmail: 'ana@example.com', customerName: 'Ana',
    triggerType: 'post_visit_thank_you', period: '2026-12-20', channel: 'email', templateData: {},
  };

  test('a test restaurant guest gets no automated e-mail', async () => {
    mockAllowed = false;
    expect(await sendAutomatedMessage(args)).toBe(false);
    expect(mockSendCampaignEmail).not.toHaveBeenCalled();
  });

  test('a failed test-mode check sends nothing and is logged as a failed check, not test mode', async () => {
    mockAllowed = 'unknown';
    expect(await sendAutomatedMessage(args)).toBe(false);
    expect(mockSendCampaignEmail).not.toHaveBeenCalled();
    expectCheckFailedLog();
  });

  test('a real restaurant guest still gets the automated e-mail', async () => {
    expect(await sendAutomatedMessage(args)).toBe(true);
    expect(mockSendCampaignEmail).toHaveBeenCalledTimes(1);
  });
});

// ---------------------------------------------------------------------------
describe('dashboard handleCancelReservation', () => {
  const mockSendCancellationEmail = jest.fn(async () => undefined);
  let handleCancelReservation;

  beforeEach(() => {
    jest.resetModules();
    mockSendCancellationEmail.mockClear();
    jest.doMock('../_lib/email', () => ({ sendReservationCancellationEmail: (...a) => mockSendCancellationEmail(...a) }));
    jest.doMock('../_ml/data-logger', () => ({ logCustomerCancelled: async () => undefined }));
    jest.doMock('../_lib/usage-tracking', () => ({ trackUsage: jest.fn() }));
    jest.doMock('../_lib/supabase', () => ({
      findReservation: async () => ({
        success: true,
        reservation: { record_id: 'rec-1', customer_email: 'ana@example.com', customer_name: 'Ana', party_size: 2, date: '2027-01-10', time: '19:00' },
      }),
      updateReservation: async () => ({ success: true }),
      query: { schema: () => query({ data: { restaurant_name: 'Casa' }, error: null }) },
    }));
    ({ handleCancelReservation } = require('../_services/dashboard/reservation-actions'));
  });

  const run = async () => {
    const res = { status: jest.fn().mockReturnThis(), json: jest.fn().mockReturnThis() };
    await handleCancelReservation({ user: { restaurant_id: 'r1' }, body: { reservation_id: 'RES-1' } }, res);
    return res;
  };

  test('a test restaurant guest gets no cancellation e-mail, and the cancellation still succeeds', async () => {
    mockAllowed = false;
    const res = await run();
    expect(mockSendCancellationEmail).not.toHaveBeenCalled();
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ success: true, notification_sent: false }));
  });

  test('a failed test-mode check sends no cancellation e-mail and is logged as a failed check', async () => {
    mockAllowed = 'unknown';
    const res = await run();
    expect(mockSendCancellationEmail).not.toHaveBeenCalled();
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ success: true, notification_sent: false }));
    expectCheckFailedLog();
  });

  test('a real restaurant guest still gets the cancellation e-mail', async () => {
    const res = await run();
    expect(mockSendCancellationEmail).toHaveBeenCalledTimes(1);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ success: true, notification_sent: true }));
  });
});

// ---------------------------------------------------------------------------
describe('WhatsApp assistant tool create_reservation', () => {
  const mockButton = jest.fn(async () => ({ success: true }));
  const mockEmail = jest.fn(async () => undefined);
  let executeTool;

  beforeEach(() => {
    jest.resetModules();
    mockButton.mockClear();
    mockEmail.mockClear();
    jest.doMock('../_services/whatsapp/message-sender', () => ({
      sendTemplateMessage: jest.fn(), sendInteractiveButtonMessage: (...a) => mockButton(...a),
    }));
    jest.doMock('../_lib/email', () => ({ sendReservationConfirmationEmail: (...a) => mockEmail(...a) }));
    jest.doMock('../_lib/usage-tracking', () => ({ trackUsage: jest.fn(async () => undefined) }));
    jest.doMock('../_lib/restaurant-registry', () => ({ getRestaurantByName: jest.fn(), getAllActiveRestaurants: jest.fn() }));
    jest.doMock('../_lib/whatsapp-sessions', () => ({ setSessionRestaurant: jest.fn(), invalidateCachedSession: jest.fn() }));
    jest.doMock('../_services/whatsapp/waitlist-handler', () => ({ addCustomerToQueue: jest.fn(), checkQueuePosition: jest.fn() }));
    jest.doMock('../_lib/supabase', () => {
      const admin = {
        rpc: async () => ({ data: { status: 'created', reservation_id: 'RES-WA-1' }, error: null }),
        schema: () => query({ data: { city: 'Sao Paulo' }, error: null }),
        from: () => query({ data: null, error: null }),
      };
      return { supabaseAdmin: admin, canAccommodateParty: jest.fn() };
    });
    ({ executeTool } = require('../_services/whatsapp/reservation-tools'));
  });

  const session = { restaurant_id: 'r1', sender_phone: '+5511999001234', restaurant: { id: 'r1', restaurant_name: 'Casa', language: 'pt-BR' } };
  const input = { date: '2027-01-10', time: '19:00', party_size: 2, customer_name: 'Ana', customer_email: 'ana@example.com' };
  const inbound = { providerName: 'meta', receiver: '123456789012345', messageId: 'wamid.1' };

  test('a test restaurant guest gets no e-mail and no button message; the tool result says test_mode', async () => {
    mockAllowed = false;
    const result = await executeTool('create_reservation', input, session, inbound);
    expect(result.success).toBe(true);
    expect(result.test_mode).toBe(true);
    expect(mockEmail).not.toHaveBeenCalled();
    expect(mockButton).not.toHaveBeenCalled();
  });

  test('a failed test-mode check sends nothing and the result does not say test_mode', async () => {
    mockAllowed = 'unknown';
    const result = await executeTool('create_reservation', input, session, inbound);
    expect(result.success).toBe(true);
    expect(result.test_mode).toBeUndefined();
    expect(mockEmail).not.toHaveBeenCalled();
    expect(mockButton).not.toHaveBeenCalled();
  });

  test('a real restaurant guest still gets the e-mail and the button message', async () => {
    const result = await executeTool('create_reservation', input, session, inbound);
    expect(result.success).toBe(true);
    expect(result.test_mode).toBeUndefined();
    expect(mockEmail).toHaveBeenCalledTimes(1);
    expect(mockButton).toHaveBeenCalledTimes(1);
  });
});

// ---------------------------------------------------------------------------
describe('event-booking-confirm', () => {
  const mockResendSend = jest.fn(async () => ({}));
  let handler;

  beforeEach(() => {
    jest.resetModules();
    mockResendSend.mockClear();
    process.env.RESEND_API_KEY = 'test-key';
    jest.doMock('resend', () => ({ Resend: jest.fn(() => ({ emails: { send: (...a) => mockResendSend(...a) } })) }));
    jest.doMock('../_lib/rate-limit', () => ({ checkAndApplyRateLimit: jest.fn().mockResolvedValue(false) }));
    jest.doMock('../_lib/cors', () => ({ setInternalCors: jest.fn() }));
    jest.doMock('../_lib/supabase', () => ({
      supabaseAdmin: {
        rpc: async () => ({ data: true, error: null }),
        schema: () => ({
          from: (table) => query(table === 'event_bookings'
            ? {
              data: {
                id: 'booking-0001', event_id: 'e1', restaurant_id: 'r1', customer_name: 'Ana', customer_email: 'ana@example.com',
                party_size: 2, total_amount: 100, payment_status: 'pending', special_requests: null,
              },
              error: null,
            }
            : { data: { title: 'Jantar', event_date: '2027-01-10', event_time: '19:00:00', restaurant_name: 'Casa' }, error: null }),
        }),
      },
    }));
    handler = require('../event-booking-confirm');
  });
  afterEach(() => { delete process.env.RESEND_API_KEY; });

  const run = async () => {
    const res = { setHeader: jest.fn(), status: jest.fn().mockReturnThis(), json: jest.fn().mockReturnThis(), end: jest.fn() };
    await handler({ method: 'POST', query: {}, headers: {}, body: { booking_id: 'booking-0001', payment_intent_id: 'pi_1' } }, res);
    await new Promise(resolve => setTimeout(resolve, 20));
    return res;
  };

  test('a test restaurant guest gets no event confirmation e-mail, and the booking is still confirmed', async () => {
    mockAllowed = false;
    const res = await run();
    expect(res.status).toHaveBeenCalledWith(200);
    expect(mockResendSend).not.toHaveBeenCalled();
  });

  test('a failed test-mode check sends no e-mail and is logged as a failed check', async () => {
    mockAllowed = 'unknown';
    const res = await run();
    expect(res.status).toHaveBeenCalledWith(200);
    expect(mockResendSend).not.toHaveBeenCalled();
    expectCheckFailedLog();
  });

  test('a real restaurant guest still gets the event confirmation e-mail', async () => {
    const res = await run();
    expect(res.status).toHaveBeenCalledWith(200);
    expect(mockResendSend).toHaveBeenCalledTimes(1);
  });
});
