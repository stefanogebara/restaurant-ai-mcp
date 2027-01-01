var mockSchemaFrom = jest.fn();
var mockFrom = jest.fn();
var mockSupabaseAdmin = {
  from: mockFrom,
  schema: jest.fn().mockReturnValue({ from: mockSchemaFrom }),
};
var mockSendWhatsAppMessage = jest.fn();
var mockIsWhatsAppConfigured = jest.fn();

// Test mode itself: test-mode.test.js. Here the guard is a switch: every guest
// send is allowed unless a test sets mockGuestAllowed to false.
var mockGuestAllowed = true;
jest.mock('../_lib/test-mode', () => ({
  guestSendAllowed: async () => (mockGuestAllowed === true ? { allowed: true } : { allowed: false, reason: mockGuestAllowed === 'unknown' ? 'unknown' : 'test_mode' }),
  guestEmailAllowed: async () => mockGuestAllowed === true,
  guestEmailDecision: async () => (mockGuestAllowed === true ? { allowed: true } : { allowed: false, reason: mockGuestAllowed === 'unknown' ? 'unknown' : 'test_mode' }),
}));
// The opt-out list itself: marketing-consent.test.js. Here it is a switch.
var mockConsent = { allowed: true };
jest.mock('../_lib/marketing-consent', () => ({
  marketingSendAllowed: async () => mockConsent,
  optOutFooter: () => 'Para não receber mais mensagens como esta, responda SAIR.',
  optOutButton: () => ({ id: 'kw_SAIR', title: 'Sair das promoções' }),
}));
jest.mock('../_lib/supabase', () => ({ supabaseAdmin: mockSupabaseAdmin }));
jest.mock('../_lib/secure-logger', () => ({
  createSecureLogger: () => ({ error: jest.fn(), info: jest.fn(), warn: jest.fn() }),
}));
jest.mock('../_lib/whatsapp-sender', () => ({
  sendWhatsAppMessage: (...a) => mockSendWhatsAppMessage(...a),
  isWhatsAppConfigured: () => mockIsWhatsAppConfigured(),
}));
jest.mock('../_lib/cron-tracker', () => ({
  logCronRun: jest.fn().mockResolvedValue(undefined),
}));

const handler = require('../_crons/send-surveys');

function mockRes() {
  const r = {};
  r.status = jest.fn().mockReturnValue(r);
  r.json = jest.fn().mockReturnValue(r);
  return r;
}

beforeAll(() => { process.env.CRON_SECRET = 'test-cron-secret'; });
afterAll(() => { delete process.env.CRON_SECRET; });
beforeEach(() => jest.clearAllMocks());

describe('cron/send-surveys', () => {
  test('returns 401 for wrong CRON_SECRET', async () => {
    const req = { method: 'GET', headers: { authorization: 'Bearer wrong' } };
    const res = mockRes();
    await handler(req, res);
    expect(res.status).toHaveBeenCalledWith(401);
  });

  test('returns 405 for non-GET method', async () => {
    const req = { method: 'POST', headers: { authorization: 'Bearer test-cron-secret' } };
    const res = mockRes();
    await handler(req, res);
    expect(res.status).toHaveBeenCalledWith(405);
  });

  test('returns 200 with reason when WhatsApp not configured', async () => {
    mockIsWhatsAppConfigured.mockReturnValue(false);
    const req = { method: 'GET', headers: { authorization: 'Bearer test-cron-secret' } };
    const res = mockRes();
    await handler(req, res);
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ success: true, sent: 0, reason: 'whatsapp_not_configured' }));
  });

  test('returns 200 with sent=0 when no survey configs', async () => {
    mockIsWhatsAppConfigured.mockReturnValue(true);
    mockSchemaFrom.mockReturnValue({
      select: jest.fn().mockReturnValue({
        not: jest.fn().mockResolvedValue({ data: [], error: null }),
      }),
    });

    const req = { method: 'GET', headers: { authorization: 'Bearer test-cron-secret' } };
    const res = mockRes();
    await handler(req, res);
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({ success: true, sent: 0 });
  });

  test('sends surveys and returns count on happy path', async () => {
    mockIsWhatsAppConfigured.mockReturnValue(true);
    mockSchemaFrom.mockReturnValue({
      select: jest.fn().mockReturnValue({
        not: jest.fn().mockResolvedValue({
          data: [{ id: 'rest-1', survey_config: { enabled: true, delay_hours: 2 }, restaurant_name: 'Test' }],
          error: null,
        }),
      }),
    });
    mockFrom.mockReturnValue({
      select: jest.fn().mockReturnValue({
        eq: jest.fn().mockReturnValue({
          eq: jest.fn().mockReturnValue({
            not: jest.fn().mockReturnValue({
              is: jest.fn().mockReturnValue({
                lte: jest.fn().mockReturnValue({
                  order: jest.fn().mockReturnValue({
                    limit: jest.fn().mockResolvedValue({
                      data: [{ id: 'svc-1', customer_phone: '+5511999001234', customer_name: 'Ana', reservation_id: 'res-1', actual_departure: '2026-01-01T10:00:00Z' }],
                      error: null,
                    }),
                  }),
                }),
              }),
            }),
          }),
        }),
      }),
      update: jest.fn().mockReturnValue({
        eq: jest.fn().mockResolvedValue({ error: null }),
      }),
    });
    mockSendWhatsAppMessage.mockResolvedValue({ success: true });

    const req = { method: 'GET', headers: { authorization: 'Bearer test-cron-secret' } };
    const res = mockRes();
    await handler(req, res);
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({ success: true, sent: 1 });
    expect(mockSendWhatsAppMessage).toHaveBeenCalled();
  });

  describe('test mode', () => {
    afterEach(() => { mockGuestAllowed = true; });

    function arrangeOneSurvey() {
      mockIsWhatsAppConfigured.mockReturnValue(true);
      mockSchemaFrom.mockReturnValue({
        select: jest.fn().mockReturnValue({
          not: jest.fn().mockResolvedValue({
            data: [{ id: 'rest-1', survey_config: { enabled: true, delay_hours: 2 }, restaurant_name: 'Test' }],
            error: null,
          }),
        }),
      });
      const update = jest.fn().mockReturnValue({ eq: jest.fn().mockResolvedValue({ error: null }) });
      mockFrom.mockReturnValue({
        select: jest.fn().mockReturnValue({
          eq: jest.fn().mockReturnValue({
            eq: jest.fn().mockReturnValue({
              not: jest.fn().mockReturnValue({
                is: jest.fn().mockReturnValue({
                  lte: jest.fn().mockReturnValue({
                    order: jest.fn().mockReturnValue({
                      limit: jest.fn().mockResolvedValue({
                        data: [{ id: 'svc-1', customer_phone: '+5511999001234', customer_name: 'Ana', reservation_id: 'res-1', actual_departure: '2026-01-01T10:00:00Z' }],
                        error: null,
                      }),
                    }),
                  }),
                }),
              }),
            }),
          }),
        }),
        update,
      });
      mockSendWhatsAppMessage.mockResolvedValue({ success: true });
      return update;
    }
    const run = async () => {
      const res = mockRes();
      await handler({ method: 'GET', headers: { authorization: 'Bearer test-cron-secret' } }, res);
      return res;
    };

    test('a guest who answered SAIR gets no survey, and the survey tells the others the word', async () => {
      const update = arrangeOneSurvey();
      mockConsent = { allowed: false, reason: 'opted_out' };
      try {
        const res = await run();
        expect(res.json).toHaveBeenCalledWith({ success: true, sent: 0 });
        expect(mockSendWhatsAppMessage).not.toHaveBeenCalled();
        expect(update).not.toHaveBeenCalled();
      } finally { mockConsent = { allowed: true }; }
      arrangeOneSurvey();
      await run();
      expect(mockSendWhatsAppMessage.mock.calls[0][1]).not.toContain('responda SAIR');
      expect(mockSendWhatsAppMessage.mock.calls[0][2]).toMatchObject({
        buttons: [{ id: 'kw_SAIR', title: 'Sair das promoções' }],
        fallbackFooter: expect.stringContaining('responda SAIR'),
      });
    });

    test('a test restaurant guest gets no survey and the service is not marked as surveyed', async () => {
      const update = arrangeOneSurvey();
      mockGuestAllowed = false;
      const res = await run();
      expect(res.json).toHaveBeenCalledWith({ success: true, sent: 0 });
      expect(mockSendWhatsAppMessage).not.toHaveBeenCalled();
      expect(update).not.toHaveBeenCalled();
    });

    test('a real restaurant guest still gets the survey', async () => {
      arrangeOneSurvey();
      const res = await run();
      expect(res.json).toHaveBeenCalledWith({ success: true, sent: 1 });
      expect(mockSendWhatsAppMessage).toHaveBeenCalledTimes(1);
    });
  });
});
