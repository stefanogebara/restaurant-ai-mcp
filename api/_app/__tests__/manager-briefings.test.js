// mockSupabaseAdmin must be declared with var so it is hoisted above jest.mock() calls
// (jest.mock factories run before const/let declarations are initialized)
var mockSchemaFrom = jest.fn();
// Default from() mock returns a dedup chain resolving {data: null} so sendBriefing is reached
function mockFromChain(data = null, count = 5) {
  const c = {
    select: jest.fn(), eq: jest.fn(), order: jest.fn(),
    limit: jest.fn(), gte: jest.fn(),
  };
  // Chain methods return 'c', but also make 'c' a thenable so that
  // `await supabaseAdmin.from('reservations').select(...).eq(...)` resolves to { count, data, error: null }
  c.then = (resolve) => resolve({ data, count, error: null });
  c.select.mockReturnValue(c);
  c.eq.mockReturnValue(c);
  c.order.mockReturnValue(c);
  c.limit.mockReturnValue(c);
  c.gte.mockReturnValue(c);
  c.maybeSingle = jest.fn().mockResolvedValue({ data, error: null });
  return c;
}
var mockSupabaseAdmin = {
  from: jest.fn().mockImplementation(() => mockFromChain()),
  schema: jest.fn().mockReturnValue({ from: mockSchemaFrom }),
};
var mockSendBriefing = jest.fn().mockResolvedValue({ success: true, emailed: false });
var mockGetVIPsForToday = jest.fn().mockResolvedValue([]);

const briefings = require('../_crons/manager-briefings');

jest.mock('../_lib/briefing-sender', () => ({
  sendBriefing: (...a) => mockSendBriefing(...a),
  tryLogBriefingSent: jest.fn().mockResolvedValue(true),
}));
jest.mock('../_lib/manager-agent', () => ({
  runManagerAgent: jest.fn().mockResolvedValue('End of day: 24 covers served.'),
}));
jest.mock('../_lib/supabase', () => ({ supabaseAdmin: mockSupabaseAdmin }));
jest.mock('../_lib/secure-logger', () => ({
  createSecureLogger: () => ({ error: jest.fn(), info: jest.fn(), warn: jest.fn() }),
}));
jest.mock('../_services/restaurantSnapshot', () => ({
  getVIPsForToday: (...a) => mockGetVIPsForToday(...a),
}));
jest.mock('../_lib/cron-tracker', () => ({
  logCronRun: jest.fn().mockResolvedValue(undefined),
}));

function mockChain(data) {
  const c = { select: jest.fn(), eq: jest.fn(), not: jest.fn() };
  c.select.mockReturnValue(c);
  c.eq.mockReturnValue(c);
  c.not.mockResolvedValue({ data, error: null });
  return c;
}

function mockRes() {
  const r = {};
  r.status = jest.fn().mockReturnValue(r);
  r.json = jest.fn().mockReturnValue(r);
  return r;
}

beforeAll(() => { process.env.CRON_SECRET = 'test-cron-secret'; });
afterAll(() => { delete process.env.CRON_SECRET; });
beforeEach(() => {
  jest.clearAllMocks();
  mockGetVIPsForToday.mockResolvedValue([]);
});

it('sends end-of-day briefing to opted-in restaurants via sendBriefing', async () => {
  mockSchemaFrom.mockReturnValue(mockChain([
    { id: 'rest-1', manager_phone: '+15551234567', manager_whatsapp_verified: true, notification_preferences: { end_of_day_briefing: true, briefing_channel: 'text' } },
  ]));

  const req = { method: 'POST', headers: { authorization: 'Bearer test-cron-secret' }, query: { type: 'end_of_day' } };
  const res = mockRes();

  await briefings(req, res);

  expect(mockSendBriefing).toHaveBeenCalledWith('+15551234567', expect.any(String), 'text', 'rest-1', 'end_of_day');
  expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ sent: 1 }));
});

it('uses voice_note channel when briefing_channel is voice_note', async () => {
  mockSchemaFrom.mockReturnValue(mockChain([
    { id: 'rest-1', manager_phone: '+15551234567', manager_whatsapp_verified: true, notification_preferences: { end_of_day_briefing: true, briefing_channel: 'voice_note' } },
  ]));

  const req = { method: 'POST', headers: { authorization: 'Bearer test-cron-secret' }, query: { type: 'end_of_day' } };
  const res = mockRes();
  await briefings(req, res);

  expect(mockSendBriefing).toHaveBeenCalledWith('+15551234567', expect.any(String), 'voice_note', 'rest-1', 'end_of_day');
});

it('defaults to text channel when briefing_channel is not set', async () => {
  mockSchemaFrom.mockReturnValue(mockChain([
    { id: 'rest-1', manager_phone: '+15551234567', manager_whatsapp_verified: true, notification_preferences: { end_of_day_briefing: true } },
  ]));

  const req = { method: 'POST', headers: { authorization: 'Bearer test-cron-secret' }, query: { type: 'end_of_day' } };
  const res = mockRes();
  await briefings(req, res);

  expect(mockSendBriefing).toHaveBeenCalledWith('+15551234567', expect.any(String), 'text', 'rest-1', 'end_of_day');
});

it('skips restaurants without end_of_day_briefing preference', async () => {
  mockSchemaFrom.mockReturnValue(mockChain([
    { id: 'rest-2', manager_phone: '+15559999999', notification_preferences: { end_of_day_briefing: false } },
  ]));

  const req = { method: 'POST', headers: { authorization: 'Bearer test-cron-secret' }, query: { type: 'end_of_day' } };
  const res = mockRes();
  await briefings(req, res);

  expect(mockSendBriefing).not.toHaveBeenCalled();
});

it('returns 401 for wrong CRON_SECRET', async () => {
  process.env.CRON_SECRET = 'real-secret';
  const req = { method: 'POST', headers: { authorization: 'Bearer wrong' }, query: {} };
  const res = mockRes();
  await briefings(req, res);
  expect(res.status).toHaveBeenCalledWith(401);
  process.env.CRON_SECRET = 'test-cron-secret';
});

it('sends morning briefing to opted-in restaurants', async () => {
  mockSchemaFrom.mockReturnValue(mockChain([
    { id: 'rest-1', manager_phone: '+15551234567', manager_whatsapp_verified: true, notification_preferences: { morning_briefing: true, briefing_channel: 'phone_call' } },
  ]));

  const req = { method: 'POST', headers: { authorization: 'Bearer test-cron-secret' }, query: { type: 'morning' } };
  const res = mockRes();

  await briefings(req, res);

  const { runManagerAgent } = require('../_lib/manager-agent');
  // Prompt is in the restaurant's language (agent_language not set → pt-BR default)
  // M16: cron-driven briefings pass { skipQuota: true } as the 4th arg so they
  // don't burn through the restaurant's monthly manager_ai_call quota.
  expect(runManagerAgent).toHaveBeenCalledWith(
    'rest-1', expect.any(String), 'whatsapp', expect.objectContaining({ skipQuota: true })
  );
  expect(mockSendBriefing).toHaveBeenCalledWith('+15551234567', expect.any(String), 'phone_call', 'rest-1', 'morning');
  expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ sent: 1 }));
});

it('injects [VIP GUESTS TODAY] block in morning prompt when VIPs exist', async () => {
  mockGetVIPsForToday.mockResolvedValue([
    { customer_name: 'Maria Sanchez', customer_tier: 'vip', total_visits: 22 },
    { customer_name: "John O'Brien", customer_tier: 'regular', total_visits: 8 },
  ]);
  mockSchemaFrom.mockReturnValue(mockChain([
    { id: 'rest-1', manager_phone: '+15551234567', manager_whatsapp_verified: true, notification_preferences: { morning_briefing: true, briefing_channel: 'text' } },
  ]));

  const req = { method: 'POST', headers: { authorization: 'Bearer test-cron-secret' }, query: { type: 'morning' } };
  const res = mockRes();
  await briefings(req, res);

  const { runManagerAgent } = require('../_lib/manager-agent');
  const [[, promptArg]] = runManagerAgent.mock.calls;
  expect(promptArg).toContain('[VIP GUESTS TODAY]');
  expect(promptArg).toContain('Maria Sanchez');
});

it('uses base morning prompt when no VIPs today', async () => {
  mockGetVIPsForToday.mockResolvedValue([]);
  mockSchemaFrom.mockReturnValue(mockChain([
    { id: 'rest-1', manager_phone: '+15551234567', manager_whatsapp_verified: true, notification_preferences: { morning_briefing: true, briefing_channel: 'text' } },
  ]));

  const req = { method: 'POST', headers: { authorization: 'Bearer test-cron-secret' }, query: { type: 'morning' } };
  const res = mockRes();
  await briefings(req, res);

  const { runManagerAgent } = require('../_lib/manager-agent');
  const [[, promptArg]] = runManagerAgent.mock.calls;
  expect(promptArg).not.toContain('[VIP GUESTS TODAY]');
});

it('does not count a briefing that reached the manager on no channel', async () => {
  mockSendBriefing.mockResolvedValueOnce({ success: false, emailed: false });
  mockSchemaFrom.mockReturnValue(mockChain([
    { id: 'rest-1', manager_phone: '+15551234567', manager_whatsapp_verified: true, notification_preferences: { end_of_day_briefing: true } },
  ]));
  const res = mockRes();
  await briefings({ method: 'GET', headers: { authorization: `Bearer ${process.env.CRON_SECRET}` }, query: { type: 'end_of_day' } }, res);
  expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ sent: 0, total: 1 }));
});
