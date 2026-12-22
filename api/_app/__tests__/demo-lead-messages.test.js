'use strict';

/**
 * A code of the demo page, from the WhatsApp message to the database. The message
 * processor, the sessions, the registry, the reserved send, test-mode, the
 * keywords and the keep proof are real, over a fake database that applies filters
 * and unique keys. Fakes: the AI, the provider and what runs after the codes.
 */

const mockLogs = [];
const mockLog = (...args) => { mockLogs.push(args); };
jest.mock('../_lib/secure-logger', () => ({
  createSecureLogger: () => ({ info: mockLog, warn: mockLog, error: mockLog, debug: mockLog }),
}));

const mockDb = {};
const mockQueries = [];
const mockUnique = { whatsapp_message_dedup: 'message_id', whatsapp_inbound_replies: 'inbound_key', restaurant_registry: 'id' };
const mockTable = (name) => {
  const filters = [];
  const q = { op: 'read', columns: [] };
  const run = async () => {
    mockQueries.push({ name, op: q.op, columns: q.columns });
    if (mockDb.fail?.(name, q)) return { data: null, error: { code: 'XX000', message: 'down' } };
    const rows = mockDb[name];
    const hit = rows.filter((row) => filters.every(([, matches]) => matches(row)));
    let out = hit;
    if (q.op === 'insert' || q.op === 'upsert') {
      const key = mockUnique[name];
      if (key && rows.some((row) => row[key] === q.value[key])) {
        return q.op === 'upsert' ? { data: [q.value], error: null } : { data: null, error: { code: '23505', message: 'duplicate' } };
      }
      out = [{ id: `${name}-${rows.length + 1}`, restaurant_id: null, ...q.value }];
      rows.push(out[0]);
    } else if (q.op === 'update') out.forEach((row) => Object.assign(row, q.value));
    else if (q.op === 'delete') mockDb[name] = rows.filter((row) => !hit.includes(row));
    return { data: out.map((row) => ({ ...row })), error: null };
  };
  const one = async (strict) => {
    const { data, error } = await run();
    if (error) return { data, error };
    return data.length ? { data: data[0], error: null } : { data: null, error: strict ? { code: 'PGRST116' } : null };
  };
  const filter = (column, matches) => { filters.push([column, matches]); q.columns = filters.map(([c]) => c); return q; };
  const operation = (op) => (value) => Object.assign(q, { op, value });
  return Object.assign(q, {
    select: () => q, order: () => q, limit: () => q,
    eq: (k, v) => filter(k, (row) => v != null && row[k] === v),
    is: (k, v) => filter(k, (row) => (row[k] ?? null) === v),
    not: (k, _op, v) => filter(k, (row) => (row[k] ?? null) !== v),
    in: (k, list) => filter(k, (row) => list.includes(row[k])),
    gt: (k, v) => filter(k, (row) => row[k] > v),
    insert: operation('insert'), upsert: operation('upsert'), update: operation('update'), delete: operation('delete'),
    single: () => one(true), maybeSingle: () => one(false), then: (ok, no) => run().then(ok, no),
  });
};
jest.mock('../_lib/supabase', () => ({
  supabaseAdmin: { schema: () => ({ from: (name) => mockTable(name) }), from: (name) => mockTable(name) },
}));
jest.mock('../_lib/central-supabase', () => ({ isCentralConfigured: () => true, centralSupabase: { from: (name) => mockTable(name) } }));
jest.mock('../_lib/rate-limit', () => ({
  acquireProcessingLock: jest.fn(async () => true), releaseProcessingLock: jest.fn(async () => {}),
}));
const mockAI = jest.fn(async () => 'answer of the assistant');
jest.mock('../_services/whatsapp/conversation', () => ({ processWithAI: (...a) => mockAI(...a), cleanHistoryForStorage: (m) => m }));
jest.mock('../_services/whatsapp/rate-limiter', () => ({ isRateLimited: jest.fn(async () => false) }));
jest.mock('../_services/campaignService', () => ({ handleOptOut: jest.fn(async () => true) }));
jest.mock('../_services/pdfReportService', () => ({ sendWeeklyReportViaWhatsApp: jest.fn() }));
jest.mock('../_services/feedbackService', () => ({ findPendingFeedbackForPhone: jest.fn(async () => null), processFeedbackReply: jest.fn() }));
jest.mock('../_services/surveyReplyHandler', () => ({ handleSurveyReply: jest.fn(async () => null) }));
jest.mock('../_services/memoryExtractor', () => ({ extractMemoriesFromWhatsApp: jest.fn(async () => null) }));
jest.mock('../_lib/whatsapp-interactions', () => ({ simulateTypingDelay: jest.fn(async () => null) }));

const { processMessage } = require('../_lib/channels/message-processor');
const { inboundIdentity, resolveReceiver, demoConversationId } = require('../_lib/channels/receiver-identity');
const testMode = require('../_lib/test-mode');

const SHARED = '99999999999';
const DEDICATED = '11111111111';
const LEAD = '5511987654321';
const DEMO = 'demo-1';
const CODE = '4821';
const CONFIRMED = 'Pronto, código confirmado. A conta que mostrou este código já pode ficar com o restaurante.';
const house = (id, phoneNumberId = null) => ({ id, restaurant_name: id, is_active: true, language: 'pt', whatsapp_phone_number_id: phoneNumberId });
const preview = (extra = {}) => ({
  id: DEMO, restaurant_name: 'Demo', is_demo: true, agent_language: 'pt-BR', demo_expires_at: '2099-01-01T00:00:00Z',
  scraped_data: { prospect_lead_id: 'lead-1' }, email: 'previa+lead1@seatable.one', demo_contact_email: null,
  demo_test_phone: LEAD, demo_test_phone_verified_at: '2026-12-22T10:00:00Z', demo_test_code: null,
  demo_keep_owner: 'owner-a', demo_keep_code: CODE, demo_keep_confirmed_at: null, ...extra,
});
const session = (restaurantId, { live = true, phone = LEAD, demo = true } = {}) => {
  const route = resolveReceiver(inboundIdentity('meta', SHARED, phone), mockDb.restaurant_registry);
  return {
    id: 'session-1', sender_phone: `+${phone}`, inbound_provider: 'meta', inbound_receiver: SHARED,
    restaurant_id: restaurantId, conversation_id: demo ? demoConversationId(restaurantId, route) : 'meta-1', conversation_history: [],
    created_at: '2026-12-22', expires_at: new Date(Date.now() + (live ? 60000 : -60000)).toISOString(),
  };
};
const adapter = (send = async () => ({ success: true }), providerName = 'meta') => ({
  providerName, markAsRead: async () => null, sendMessage: jest.fn(send),
  sendInteractiveList: jest.fn(async () => ({ success: true })), addReaction: async () => null, removeReaction: async () => null,
});
const message = (text, extra = {}) => ({ from: LEAD, phoneNumberId: SHARED, messageId: 'wamid.1', text, ...extra });
const answers = (channel) => channel.sendMessage.mock.calls.map((args) => args[1]);
const demoRow = () => mockDb.restaurant_config.find((row) => row.id === DEMO);
const codeReads = () => mockQueries.filter(({ columns }) => columns.includes('demo_keep_code'));
const env = { ...process.env };

beforeEach(() => {
  jest.clearAllMocks();
  mockLogs.length = 0;
  mockQueries.length = 0;
  testMode._resetCache();
  process.env.WHATSAPP_PHONE_NUMBER_ID = SHARED;
  delete process.env.META_RESTAURANT_ID;
  Object.assign(mockDb, {
    fail: null, restaurant_config: [preview(), ...['house-a', 'house-b', 'house-c'].map((id) => ({ id, is_demo: false }))],
    prospect_leads: [{ id: 'lead-1', whatsapp_phone: `+${LEAD}` }],
    restaurant_registry: [house('house-a'), house('house-b'), house('house-c', DEDICATED)],
    whatsapp_sessions: [], whatsapp_message_dedup: [], whatsapp_inbound_replies: [],
  });
});
afterAll(() => { process.env = env; });

describe('the code that confirms an account counts by the phone, whatever conversation is open', () => {
  test.each([
    ['no session', () => []],
    ['an expired one', () => [session(DEMO, { live: false })]],
    ['one bound to this demo', () => [session(DEMO)]],
    ['one bound to another demo', () => [session('demo-2')]],
    ['one bound to a real restaurant', () => [session('house-a', { demo: false })]],
  ])('%s: confirmed, one answer, and the session stays as it was', async (_name, sessions) => {
    mockDb.whatsapp_sessions = sessions();
    const before = structuredClone(mockDb.whatsapp_sessions);
    const channel = adapter();
    expect(await processMessage(channel, message(CODE))).toMatchObject({ handled: true, skipped: 'keep_confirmed' });
    expect(answers(channel)).toEqual([CONFIRMED]);
    expect(demoRow()).toMatchObject({ demo_keep_owner: 'owner-a', demo_keep_code: null, demo_keep_confirmed_at: expect.any(String) });
    expect(mockDb.whatsapp_sessions).toEqual(before);
    expect(channel.sendInteractiveList).not.toHaveBeenCalled();
    expect(mockAI).not.toHaveBeenCalled();
  });

  test('an expired preview, and a message to the own number of a real restaurant', async () => {
    demoRow().demo_expires_at = '2026-01-01T00:00:00Z';
    const channel = adapter();
    await processMessage(channel, message(CODE, { phoneNumberId: DEDICATED }));
    expect(answers(channel)).toEqual([CONFIRMED]);
  });

  test.each([
    ['es-ES', 'Listo, código confirmado. La cuenta que mostró este código ya puede quedarse con el restaurante.'],
    ['en', 'Done, code confirmed. The account that showed this code can now keep the restaurant.'],
    [null, CONFIRMED],
  ])('the answer is in the language of the preview (%s)', async (language, answer) => {
    demoRow().agent_language = language;
    const channel = adapter();
    await processMessage(channel, message(CODE));
    expect(answers(channel)).toEqual([answer]);
  });
});

describe('the same message delivered again', () => {
  const again = async (channel) => processMessage(channel, message(CODE));

  test('after the answer: nothing more is sent', async () => {
    const channel = adapter();
    await again(channel);
    expect(await again(channel)).toEqual({ handled: true });
    expect(answers(channel)).toEqual([CONFIRMED]);
    expect(channel.sendInteractiveList).not.toHaveBeenCalled();
  });

  test.each([['no session', () => []], ['a session with a real restaurant', () => [session('house-a', { demo: false })]]])(
    'the provider rejected the answer (%s): the same answer goes out once, never the picker', async (_name, sessions) => {
      mockDb.whatsapp_sessions = sessions();
      const channel = adapter();
      channel.sendMessage.mockResolvedValueOnce({ success: false, definitiveFailure: true, error: 'no' });
      expect(await again(channel)).toMatchObject({ handled: false, retryable: true });
      expect(await again(channel)).toMatchObject({ handled: true, skipped: 'pending_reply_replayed' });
      expect(await again(channel)).toEqual({ handled: true });
      expect(answers(channel)).toEqual([CONFIRMED, CONFIRMED]); // the first one was refused
      expect(channel.sendInteractiveList).not.toHaveBeenCalled();
    });

  test('nobody knows whether the answer arrived: it is not repeated', async () => {
    const channel = adapter(async () => { throw new Error('timeout'); });
    expect(await again(channel)).toMatchObject({ handled: false, retryable: false });
    expect(await again(channel)).toMatchObject({ handled: false, retryable: false, skipped: 'send_uncertain' });
    expect(channel.sendMessage).toHaveBeenCalledTimes(1);
    expect(channel.sendInteractiveList).not.toHaveBeenCalled();
  });

  test('the answer could not be reserved: confirmed, no retry is asked for, so no picker', async () => {
    mockDb.fail = (name, q) => name === 'whatsapp_inbound_replies' && q.op === 'insert';
    const channel = adapter();
    expect(await again(channel)).toMatchObject({ handled: false, retryable: false, skipped: 'keep_reply_failed' });
    expect(demoRow().demo_keep_confirmed_at).toEqual(expect.any(String));
    expect(channel.sendInteractiveList).not.toHaveBeenCalled();
  });
});

describe('a normal message stays a normal message', () => {
  const normal = async (msg, channel = adapter()) => {
    mockDb.whatsapp_sessions = [session('house-a', { demo: false, phone: msg.from })];
    await processMessage(channel, msg);
    expect(answers(channel)).toEqual(['answer of the assistant']);
    expect(demoRow()).toMatchObject({ demo_keep_code: CODE, demo_keep_confirmed_at: null });
  };
  test.each(['2030', '1234'])('a guest of a real restaurant who sends %s', (text) => normal(message(text, { from: '5511955554444' })));
  test('a stranger with the right code', () => normal(message(CODE, { from: '5511955554444' })));
  test('a database error while the code is read; no code or phone in the log', async () => {
    mockDb.fail = (_name, q) => q.columns.includes('demo_keep_code');
    await normal(message(CODE));
    expect(mockLogs.some(([text]) => /keep code/.test(text))).toBe(true);
    expect(JSON.stringify(mockLogs)).not.toContain(CODE);
  });
  test('any other text costs no read of the codes; four digits cost one', async () => {
    await normal(message('mesa para 4 às 20:30'));
    expect(codeReads()).toEqual([]);
    mockDb.whatsapp_message_dedup = [];
    await normal(message('2030', { messageId: 'wamid.2' }));
    expect(codeReads()).toHaveLength(1);
  });
  test('a guest without a session who sends four digits gets the picker', async () => {
    const channel = adapter();
    await processMessage(channel, message('2030', { from: '5511955554444' }));
    expect(channel.sendInteractiveList).toHaveBeenCalledTimes(1);
    expect(channel.sendMessage).not.toHaveBeenCalled();
  });
  test('an opt-out word still opts out', async () => {
    mockDb.whatsapp_sessions = [session('house-a', { demo: false })];
    await processMessage(adapter(), message('PARAR'));
    expect(require('../_services/campaignService').handleOptOut).toHaveBeenCalled();
    expect(codeReads()).toEqual([]);
    expect(mockAI).not.toHaveBeenCalled();
  });
});
