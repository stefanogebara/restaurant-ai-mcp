// ---- Mocks ----
const mockSendWhatsAppMessage = jest.fn();
const mockIsWhatsAppConfigured = jest.fn();
const mockLogCronRun = jest.fn();

// Test mode itself: test-mode.test.js. Here the guard is a switch: every guest
// send is allowed unless a test sets mockGuestAllowed to false.
var mockGuestAllowed = true;
// The opt-out list itself: marketing-consent.test.js. Here it is a switch.
var mockConsent = { allowed: true };
jest.mock('../_lib/marketing-consent', () => ({
  marketingSendAllowed: async () => mockConsent,
  optOutFooter: () => 'Para não receber mais mensagens como esta, responda SAIR.',
  optOutButton: () => ({ id: 'kw_SAIR', title: 'Sair das promoções' }),
}));
jest.mock('../_lib/test-mode', () => ({
  guestSendAllowed: async () => (mockGuestAllowed === true ? { allowed: true } : { allowed: false, reason: mockGuestAllowed === 'unknown' ? 'unknown' : 'test_mode' }),
  guestEmailAllowed: async () => mockGuestAllowed === true,
  guestEmailDecision: async () => (mockGuestAllowed === true ? { allowed: true } : { allowed: false, reason: mockGuestAllowed === 'unknown' ? 'unknown' : 'test_mode' }),
}));
jest.mock('../_lib/whatsapp-sender', () => ({
  sendWhatsAppMessage: (...args) => mockSendWhatsAppMessage(...args),
  isWhatsAppConfigured: () => mockIsWhatsAppConfigured(),
}));

jest.mock('../_lib/upsell-generator', () => ({
  generateUpsellMessage: jest.fn().mockResolvedValue('AI generated message'),
  buildFallbackMessage: jest.fn().mockReturnValue('Fallback message'),
}));

jest.mock('../_lib/cron-tracker', () => ({
  logCronRun: (...args) => mockLogCronRun(...args),
}));

jest.mock('../_lib/sentry', () => ({
  initSentry: jest.fn(),
}));

jest.mock('../_lib/secure-logger', () => ({
  createSecureLogger: () => ({
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  }),
}));

// Supabase mock — everything must be self-contained inside the factory
// because jest.mock hoists and disallows out-of-scope variable references
// (except those prefixed with 'mock')
const mockFrom = jest.fn();
const mockSchema = jest.fn();

jest.mock('../_lib/supabase', () => {
  const mockAdmin = { from: mockFrom, schema: mockSchema };
  mockSchema.mockReturnValue(mockAdmin);
  return { supabaseAdmin: mockAdmin };
});

// Table-based mock routing — set up in beforeEach
const tableDataMap = {};

function setTableData(tableName, data, error = null) {
  tableDataMap[tableName] = { data, error };
}

function createQueryBuilder(resolveData, resolveError = null) {
  const result = { data: resolveData, error: resolveError };
  const self = {};
  self.select = jest.fn().mockReturnValue(self);
  self.eq = jest.fn().mockReturnValue(self);
  self.gte = jest.fn().mockReturnValue(self);
  self.lte = jest.fn().mockReturnValue(self);
  self.not = jest.fn().mockReturnValue(self);
  self.in = jest.fn().mockReturnValue(self);
  self.limit = jest.fn().mockResolvedValue(result);
  self.order = jest.fn().mockReturnValue(self);
  self.single = jest.fn().mockResolvedValue(result);
  self.upsert = jest.fn().mockResolvedValue({ data: null, error: null });
  self.then = (resolve) => resolve(result);
  // order().limit() chain
  self.order.mockReturnValue({ ...self, limit: jest.fn().mockResolvedValue(result) });
  return self;
}

// Must require AFTER all jest.mock calls
const handler = require('../_crons/pre-reservation-upsell');

// ---- Helpers ----
function mockReq(authHeader) {
  return { headers: { authorization: authHeader } };
}

function mockRes() {
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn().mockReturnThis() };
  return res;
}

// ---- Tests ----
describe('pre-reservation-upsell cron', () => {
  const OLD_ENV = process.env;

  beforeEach(() => {
    jest.clearAllMocks();
    process.env = { ...OLD_ENV, CRON_SECRET: 'test-secret', ANTHROPIC_API_KEY: 'test-key' };
    mockIsWhatsAppConfigured.mockReturnValue(true);
    mockSendWhatsAppMessage.mockResolvedValue({ success: true, messageId: 'msg-123' });

    // Wire mockFrom to use table-based routing
    mockFrom.mockImplementation((tableName) => {
      const entry = tableDataMap[tableName] || { data: [], error: null };
      return createQueryBuilder(entry.data, entry.error);
    });

    // Re-wire schema mock (cleared by clearAllMocks)
    const { supabaseAdmin } = require('../_lib/supabase');
    mockSchema.mockReturnValue(supabaseAdmin);

    // Clear table data
    Object.keys(tableDataMap).forEach((k) => delete tableDataMap[k]);
  });

  afterAll(() => {
    process.env = OLD_ENV;
  });

  it('returns 401 when auth header is missing', async () => {
    const req = mockReq(undefined);
    const res = mockRes();
    await handler(req, res);
    expect(res.status).toHaveBeenCalledWith(401);
  });

  it('returns 401 when auth header is wrong', async () => {
    const req = mockReq('Bearer wrong-secret');
    const res = mockRes();
    await handler(req, res);
    expect(res.status).toHaveBeenCalledWith(401);
  });

  it('returns 200 with skip when WhatsApp not configured', async () => {
    mockIsWhatsAppConfigured.mockReturnValue(false);
    const req = mockReq('Bearer test-secret');
    const res = mockRes();
    await handler(req, res);
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ skipped: true }));
  });

  it('returns 500 when CRON_SECRET is not set', async () => {
    delete process.env.CRON_SECRET;
    const req = mockReq('Bearer test-secret');
    const res = mockRes();
    await handler(req, res);
    expect(res.status).toHaveBeenCalledWith(500);
  });

  it('returns 200 with sent: 0 when no restaurants have upsell enabled', async () => {
    setTableData('restaurant_config', [
      { id: 'r1', restaurant_name: 'Test', restaurant_profile: {}, notification_preferences: {} },
    ]);

    const req = mockReq('Bearer test-secret');
    const res = mockRes();
    await handler(req, res);
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ sent: 0 }));
  });

  it('processes reservations for opted-in restaurants', async () => {
    setTableData('restaurant_config', [
      {
        id: 'r1',
        restaurant_name: 'Bella Italia',
        restaurant_profile: { signature_dishes: [{ name: 'Pasta', description: 'Fresh' }] },
        notification_preferences: { pre_reservation_upsell: true },
      },
    ]);
    setTableData('reservations', [
      { id: '1', reservation_id: 'res-001', customer_name: 'Alice', customer_phone: '+1555000001', date: '2026-03-15', time: '20:00', party_size: 2 },
    ]);
    setTableData('upsell_messages_log', []);
    setTableData('customer_ltv', []);
    setTableData('manager_memory', [{ content: 'Cacio e pepe' }]);

    const req = mockReq('Bearer test-secret');
    const res = mockRes();
    await handler(req, res);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(mockSendWhatsAppMessage).toHaveBeenCalledTimes(1);
    expect(mockSendWhatsAppMessage).toHaveBeenCalledWith('+1555000001', expect.any(String), expect.objectContaining({ buttons: expect.any(Array) }));
  });

  it('test mode: a test restaurant guest gets no upsell and costs no AI call', async () => {
    const { generateUpsellMessage } = require('../_lib/upsell-generator');
    setTableData('restaurant_config', [
      {
        id: 'r1',
        restaurant_name: 'Bella Italia',
        restaurant_profile: { signature_dishes: [{ name: 'Pasta', description: 'Fresh' }] },
        notification_preferences: { pre_reservation_upsell: true },
      },
    ]);
    setTableData('reservations', [
      { id: '1', reservation_id: 'res-001', customer_name: 'Alice', customer_phone: '+1555000001', date: '2026-03-15', time: '20:00', party_size: 2 },
    ]);
    setTableData('upsell_messages_log', []);
    setTableData('customer_ltv', []);
    setTableData('manager_memory', [{ content: 'Cacio e pepe' }]);

    mockGuestAllowed = false;
    try {
      const res = mockRes();
      await handler(mockReq('Bearer test-secret'), res);
      expect(res.status).toHaveBeenCalledWith(200);
      expect(mockSendWhatsAppMessage).not.toHaveBeenCalled();
      expect(generateUpsellMessage).not.toHaveBeenCalled();
    } finally {
      mockGuestAllowed = true;
    }
  });

  it('a failed test-mode check sends nothing and writes no skipped row', async () => {
    setTableData('restaurant_config', [
      {
        id: 'r1',
        restaurant_name: 'Bella Italia',
        restaurant_profile: { signature_dishes: [{ name: 'Pasta', description: 'Fresh' }] },
        notification_preferences: { pre_reservation_upsell: true },
      },
    ]);
    setTableData('reservations', [
      { id: '1', reservation_id: 'res-001', customer_name: 'Alice', customer_phone: '+1555000001', date: '2026-03-15', time: '20:00', party_size: 2 },
    ]);
    setTableData('upsell_messages_log', []);
    setTableData('customer_ltv', []);
    setTableData('manager_memory', [{ content: 'Cacio e pepe' }]);
    const upserts = [];
    const base = mockFrom.getMockImplementation();
    mockFrom.mockImplementation((table) => {
      const q = base(table);
      if (table === 'upsell_messages_log') q.upsert = jest.fn((row) => { upserts.push(row); return Promise.resolve({ data: null, error: null }); });
      return q;
    });
    mockGuestAllowed = 'unknown';
    try {
      const res = mockRes();
      await handler(mockReq('Bearer test-secret'), res);
      expect(mockSendWhatsAppMessage).not.toHaveBeenCalled();
      expect(upserts).toEqual([]);
    } finally {
      mockGuestAllowed = true;
    }
  });

  it('a guest who answered SAIR gets no suggestion, and a skipped row so no run asks again', async () => {
    setTableData('restaurant_config', [
      {
        id: 'r1',
        restaurant_name: 'Bella Italia',
        restaurant_profile: { signature_dishes: [{ name: 'Pasta', description: 'Fresh' }] },
        notification_preferences: { pre_reservation_upsell: true },
      },
    ]);
    setTableData('reservations', [
      { id: '1', reservation_id: 'res-001', customer_name: 'Alice', customer_phone: '+1555000001', date: '2026-03-15', time: '20:00', party_size: 2 },
    ]);
    setTableData('upsell_messages_log', []);
    setTableData('customer_ltv', []);
    setTableData('manager_memory', [{ content: 'Cacio e pepe' }]);
    const upserts = [];
    const base = mockFrom.getMockImplementation();
    mockFrom.mockImplementation((table) => {
      const q = base(table);
      if (table === 'upsell_messages_log') q.upsert = jest.fn((row) => { upserts.push(row); return Promise.resolve({ data: null, error: null }); });
      return q;
    });
    mockConsent = { allowed: false, reason: 'opted_out' };
    try {
      const res = mockRes();
      await handler(mockReq('Bearer test-secret'), res);
      expect(mockSendWhatsAppMessage).not.toHaveBeenCalled();
      expect(upserts).toHaveLength(1);
    } finally {
      mockConsent = { allowed: true };
    }
  });

  it('a suggestion that is sent tells the guest the word that stops them', async () => {
    setTableData('restaurant_config', [
      {
        id: 'r1',
        restaurant_name: 'Bella Italia',
        restaurant_profile: { signature_dishes: [{ name: 'Pasta', description: 'Fresh' }] },
        notification_preferences: { pre_reservation_upsell: true },
      },
    ]);
    setTableData('reservations', [
      { id: '1', reservation_id: 'res-001', customer_name: 'Alice', customer_phone: '+1555000001', date: '2026-03-15', time: '20:00', party_size: 2 },
    ]);
    setTableData('upsell_messages_log', []);
    setTableData('customer_ltv', []);
    setTableData('manager_memory', [{ content: 'Cacio e pepe' }]);
    const upserts = [];
    const base = mockFrom.getMockImplementation();
    mockFrom.mockImplementation((table) => {
      const q = base(table);
      if (table === 'upsell_messages_log') q.upsert = jest.fn((row) => { upserts.push(row); return Promise.resolve({ data: null, error: null }); });
      return q;
    });
    mockSendWhatsAppMessage.mockResolvedValue({ success: true });
    try {
      const res = mockRes();
      await handler(mockReq('Bearer test-secret'), res);
      expect(mockSendWhatsAppMessage.mock.calls[0][1]).not.toContain('responda SAIR');
      expect(mockSendWhatsAppMessage.mock.calls[0][2]).toMatchObject({
        buttons: [{ id: 'kw_SAIR', title: 'Sair das promoções' }],
        fallbackFooter: expect.stringContaining('responda SAIR'),
      });
      
    } finally {
      
    }
  });

  it('skips reservations that were already sent (dedup)', async () => {
    setTableData('restaurant_config', [
      {
        id: 'r1',
        restaurant_name: 'Test',
        restaurant_profile: { signature_dishes: [{ name: 'Dish', description: 'Good' }] },
        notification_preferences: { pre_reservation_upsell: true },
      },
    ]);
    setTableData('reservations', [
      { id: '1', reservation_id: 'res-already', customer_name: 'Bob', customer_phone: '+1555000002', date: '2026-03-15', time: '19:00', party_size: 3 },
    ]);
    setTableData('upsell_messages_log', [{ reservation_id: 'res-already' }]);

    const req = mockReq('Bearer test-secret');
    const res = mockRes();
    await handler(req, res);

    expect(mockSendWhatsAppMessage).not.toHaveBeenCalled();
  });

  describe('o que não pode chegar ao cliente', () => {
    const { generateUpsellMessage } = require('../_lib/upsell-generator');
    beforeEach(() => {
      setTableData('restaurant_config', [{ id: 'r1', restaurant_name: 'Cantina', notification_preferences: { pre_reservation_upsell: true } }]);
      setTableData('reservations', [
        { id: '1', reservation_id: 'res-1', customer_name: 'Ana', customer_phone: '+5511987654321', time: '20:00', party_size: 2 },
      ]);
      setTableData('manager_memory', [{ content: 'Cacio e pepe' }]);
    });
    const run = () => handler(mockReq('Bearer test-secret'), mockRes());

    it('sem cardápio ensinado, a IA não é chamada: ela inventaria pratos', async () => {
      setTableData('manager_memory', []);
      await run();
      expect(generateUpsellMessage).not.toHaveBeenCalled();
      expect(mockSendWhatsAppMessage).not.toHaveBeenCalled();
    });

    it.each(['allergies', 'dietary_restrictions', 'dietary_preferences'])('com %s anotada, nenhuma sugestão', async (campo) => {
      setTableData('customer_ltv', [{ customer_phone: '+551187654321', [campo]: ['camarão'] }]); // sem o nono dígito
      await run();
      expect(mockSendWhatsAppMessage).not.toHaveBeenCalled();
    });

    it('se o histórico não pôde ser lido, não arrisca', async () => {
      setTableData('customer_ltv', null, { message: 'timeout' });
      await run();
      expect(mockSendWhatsAppMessage).not.toHaveBeenCalled();
    });

    it('o histórico vem do schema restaurant e chega à IA', async () => {
      setTableData('customer_ltv', [{ customer_phone: '+5511987654321', customer_tier: 'vip', total_visits: 7, allergies: [] }]);
      const abertos = [];
      const { supabaseAdmin } = require('../_lib/supabase');
      mockSchema.mockImplementation((s) => ({ from: (t) => { abertos.push(`${s}.${t}`); return supabaseAdmin.from(t); } }));
      await run();
      expect(abertos).toContain('restaurant.customer_ltv');
      expect(generateUpsellMessage).toHaveBeenCalledWith(expect.objectContaining({ visitCount: 7, customerTier: 'vip' }));
      expect(mockSendWhatsAppMessage).toHaveBeenCalledTimes(1);
    });
  });

  it('logs to cron tracker on success', async () => {
    setTableData('restaurant_config', []);

    const req = mockReq('Bearer test-secret');
    const res = mockRes();
    await handler(req, res);

    expect(mockLogCronRun).toHaveBeenCalledWith('pre-reservation-upsell', true, expect.any(Object));
  });
});
