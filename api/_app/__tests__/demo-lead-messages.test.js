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
    select: (fields) => Object.assign(q, { fields }), order: () => q, limit: () => q,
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
  checkRateLimit: (...a) => mockLimit(...a), getClientId: () => 'ip',
}));
const mockLimit = jest.fn(async () => ({ allowed: true }));
jest.mock('../_lib/whatsapp-meta-templates', () => ({
  fetchApprovedMetaTestTemplates: async () => [{}], isTemplateTranslationMissing: () => false,
  buildMetaTemplateAttempts: () => [{ templateName: 't', language: 'pt_BR', bodyParameters: [] }],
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

const demoSend = require('../demo-send-whatsapp');
const { processMessage } = require('../_lib/channels/message-processor');
const { inboundIdentity, resolveReceiver, demoConversationId } = require('../_lib/channels/receiver-identity');
const testMode = require('../_lib/test-mode');

const SHARED = '99999999999';
const DEDICATED = '11111111111';
const LEAD = '5511987654321';
const DEMO = 'demo-1';
const CODE = '482913';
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
  test.each(['2030', '1234', '251226', '700000'])('a guest of a real restaurant who sends %s', (text) => normal(message(text, { from: '5511955554444' })));
  test('a stranger with the right code', () => normal(message(CODE, { from: '5511955554444' })));
  test('a database error while the code is read; no code or phone in the log', async () => {
    mockDb.fail = (_name, q) => q.columns.includes('demo_keep_code');
    await normal(message(CODE));
    expect(mockLogs.some(([text]) => /keep code/.test(text))).toBe(true);
    expect(JSON.stringify(mockLogs)).not.toContain(CODE);
  });
  test('any other text costs no read of the codes; six digits in the range cost one', async () => {
    for (const [i, text] of ['mesa para 4 às 20:30', '2030', '251226'].entries()) await normal(message(text, { messageId: `wamid.a${i}` }));
    expect(codeReads()).toEqual([]);
    await normal(message('700000', { messageId: 'wamid.2' }));
    expect(codeReads()).toHaveLength(1);
  });
  test('a guest without a session who sends six digits gets the picker', async () => {
    const channel = adapter();
    await processMessage(channel, message('700000', { from: '5511955554444' }));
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

describe('an expired test does not answer guests on WhatsApp', () => {
  // The read that tells whether the restaurant of a session outside the registry still exists.
  const sessionCheck = (name, q) => name === 'restaurant_config' && q.fields === 'id, is_demo, demo_expires_at, agent_language';
  const OVER = 'O teste deste restaurante terminou. Para continuar com ela, abra a página do seu teste e fique com o restaurante.';
  beforeEach(() => { Object.assign(demoRow(), { demo_expires_at: '2026-01-01T00:00:00Z', demo_keep_code: null }); });

  test.each([
    ['pt-BR', OVER],
    ['es-ES', 'La prueba de este restaurante terminó. Para seguir con ella, abre la página de tu prueba y quédate con el restaurante.'],
    ['en', 'The test of this restaurant is over. To go on with her, open the page of your test and keep the restaurant.'],
  ])('%s: one fixed answer, no AI, and the conversation leaves the demo', async (language, answer) => {
    demoRow().agent_language = language;
    mockDb.whatsapp_sessions = [session(DEMO)];
    const channel = adapter();
    expect(await processMessage(channel, message('mesa para 4 hoje'))).toMatchObject({ handled: true, skipped: 'demo_expired' });
    expect(answers(channel)).toEqual([answer]);
    expect(mockAI).not.toHaveBeenCalled();
    expect(mockDb.whatsapp_sessions[0].restaurant_id).toBeNull();
  });

  test('without an expiry date it counts as over; a live one still answers', async () => {
    demoRow().demo_expires_at = null;
    mockDb.whatsapp_sessions = [session(DEMO)];
    const channel = adapter();
    await processMessage(channel, message('oi'));
    demoRow().demo_expires_at = '2099-01-01T00:00:00Z';
    mockDb.whatsapp_sessions = [session(DEMO)];
    await processMessage(channel, message('oi', { messageId: 'wamid.2' }));
    expect(answers(channel)).toEqual([OVER, 'answer of the assistant']);
  });

  test('an opt-out still opts out', async () => {
    mockDb.whatsapp_sessions = [session(DEMO)];
    await processMessage(adapter(), message('PARAR'));
    expect(require('../_services/campaignService').handleOptOut).toHaveBeenCalled();
  });

  test('a refused answer goes out on the next delivery', async () => {
    mockDb.whatsapp_sessions = [session(DEMO)];
    const channel = adapter();
    channel.sendMessage.mockResolvedValueOnce({ success: false, definitiveFailure: true, error: 'no' });
    expect(await processMessage(channel, message('oi'))).toMatchObject({ handled: false, retryable: true });
    expect(await processMessage(channel, message('oi'))).toMatchObject({ handled: true });
    expect(answers(channel)).toEqual([OVER, OVER]);
  });

  test('the row cannot be read: no AI and no answer, and the next delivery is handled', async () => {
    mockDb.whatsapp_sessions = [session(DEMO)];
    const channel = adapter();
    mockDb.fail = sessionCheck;
    expect(await processMessage(channel, message('oi'))).toMatchObject({ handled: false, retryable: true });
    expect(mockAI).not.toHaveBeenCalled();
    expect(answers(channel)).toEqual([]);
    expect(mockDb.whatsapp_sessions[0].restaurant_id).toBe(DEMO);
    mockDb.fail = null;
    expect(await processMessage(channel, message('oi'))).toMatchObject({ handled: true, skipped: 'demo_expired' });
    expect(answers(channel)).toEqual([OVER]);
  });

  test.each(['STOP', ' parar ', 'Unsubscribe'])('the row cannot be read: %s still opts out, once, with its answer', async (word) => {
    mockDb.whatsapp_sessions = [session(DEMO)];
    mockDb.fail = sessionCheck;
    const channel = adapter();
    expect(await processMessage(channel, message(word))).toMatchObject({ handled: true });
    expect(require('../_services/campaignService').handleOptOut.mock.calls).toEqual([[DEMO, expect.stringContaining(LEAD)]]);
    expect(answers(channel)).toHaveLength(1);
    expect(mockAI).not.toHaveBeenCalled();
    expect(mockDb.whatsapp_sessions[0].restaurant_id).toBe(DEMO);
  });

  test.each([['refused', async () => false], ['thrown', async () => { throw new Error('down'); }]])(
    'the row cannot be read and the opt-out cannot be saved (%s): no false answer, the next delivery saves it', async (_name, optOut) => {
      const { handleOptOut } = require('../_services/campaignService');
      mockDb.whatsapp_sessions = [session(DEMO)];
      mockDb.fail = sessionCheck;
      handleOptOut.mockImplementationOnce(optOut);
      const channel = adapter();
      expect(await processMessage(channel, message('STOP'))).toMatchObject({ handled: false, retryable: true });
      expect(answers(channel)).toEqual([]);
      expect(await processMessage(channel, message('STOP'))).toMatchObject({ handled: true });
      expect(handleOptOut).toHaveBeenCalledTimes(2);
    });

  test.each(['HELP', 'RELATORIO', 'CANCELAR'])('the row cannot be read: the other keywords wait, as before (%s)', async (word) => {
    mockDb.whatsapp_sessions = [session(DEMO)];
    mockDb.fail = sessionCheck;
    const channel = adapter();
    expect(await processMessage(channel, message(word))).toMatchObject({ handled: false, retryable: true, skipped: 'restaurant_lookup_failed' });
    expect(answers(channel)).toEqual([]);
  });

  test('a guest of a real restaurant in the registry is answered even when that read fails', async () => {
    mockDb.whatsapp_sessions = [session('house-a', { demo: false })];
    const channel = adapter();
    mockDb.fail = sessionCheck;
    expect(await processMessage(channel, message('mesa para 4 hoje'))).toMatchObject({ handled: true });
    expect(answers(channel)).toEqual(['answer of the assistant']);
  });

  test('a real restaurant outside the registry: nothing is lost, the message waits for the next delivery', async () => {
    mockDb.restaurant_registry = mockDb.restaurant_registry.filter(({ id }) => id !== 'house-a');
    mockDb.whatsapp_sessions = [session('house-a')];
    const channel = adapter();
    mockDb.fail = sessionCheck;
    expect(await processMessage(channel, message('oi'))).toMatchObject({ handled: false, retryable: true });
    expect(mockDb.whatsapp_sessions[0].restaurant_id).toBe('house-a');
    mockDb.fail = null;
    expect(await processMessage(channel, message('oi'))).toMatchObject({ handled: true });
    expect(answers(channel)).toHaveLength(1);
  });

  test('kept by the owner: no longer a test, so the old date closes nothing', async () => {
    Object.assign(demoRow(), { is_demo: false, demo_expires_at: null });
    mockDb.whatsapp_sessions = [session(DEMO)];
    const channel = adapter();
    await processMessage(channel, message('oi'));
    expect(answers(channel)).not.toContain(OVER);
  });
});

describe('the number under which Meta delivers the messages of the visitor (wa_id)', () => {
  const TOKEN = 'aaaaaaaa-1111-4111-8111-111111111111';
  const WITH_9 = '5531987654321';
  const WITHOUT_9 = '553187654321';
  const realFetch = global.fetch;
  afterEach(() => { global.fetch = realFetch; });
  const ask = async (phone, waId) => {
    global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ messages: [{ id: 'wamid.t' }], ...(waId ? { contacts: [{ input: phone, wa_id: waId }] } : {}) }) }));
    const res = { setHeader() {}, status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; }, end() { return this; } };
    await demoSend({ method: 'POST', headers: {}, body: { phone, token: TOKEN } }, res);
    return res;
  };
  const sessionPhones = () => mockDb.whatsapp_sessions.map((row) => row.sender_phone);
  beforeEach(() => {
    process.env.WHATSAPP_ACCESS_TOKEN = 'test-token';
    Object.assign(demoRow(), {
      demo_token: TOKEN, scraped_data: {}, demo_test_phone: null, demo_test_phone_verified_at: null,
      demo_keep_owner: null, demo_keep_code: null,
    });
  });

  test.each([
    ['typed with the 9, delivered without it', WITH_9, WITHOUT_9],
    ['typed without the 9, delivered with it', WITHOUT_9, WITH_9],
    ['the same number', WITH_9, WITH_9],
  ])('%s: the code verifies the phone, which stays as typed', async (_name, typed, waId) => {
    const { code, body } = await ask(typed, waId);
    expect([code, body.data.can_reply]).toEqual([200, true]);
    expect(sessionPhones()).toEqual([`+${waId}`]);
    expect(demoRow().demo_test_phone).toBe(typed);
    const channel = adapter();
    expect(await processMessage(channel, message(body.data.code, { from: waId }))).toMatchObject({ handled: true, skipped: 'test_phone_verified' });
    expect(demoRow()).toMatchObject({ demo_test_phone: typed, demo_test_code: null, demo_test_phone_verified_at: expect.any(String) });
    expect(channel.sendInteractiveList).not.toHaveBeenCalled();
  });

  test.each([['another number', '5521999990000'], ['no wa_id', null]])('%s: the typed number is linked, as before', async (_name, waId) => {
    const { body } = await ask(WITH_9, waId);
    expect(sessionPhones()).toEqual([`+${WITH_9}`]);
    expect(await processMessage(adapter(), message(body.data.code, { from: WITH_9 }))).toMatchObject({ skipped: 'test_phone_verified' });
  });

  test('the lines of the template send carry no phone', async () => {
    await ask(WITH_9, WITHOUT_9);
    global.fetch = jest.fn(async () => { throw new Error('down'); });
    await require('../_lib/whatsapp-sender').sendTemplateMessage(WITH_9, 't');
    const lines = mockLogs.map(([text]) => String(text)).filter((text) => /template/i.test(text));
    expect(lines.length).toBeGreaterThan(2);
    for (const phone of [WITH_9, WITHOUT_9]) expect(JSON.stringify(lines)).not.toContain(phone);
  });

  test('a session of a real restaurant under the wa_id is not taken', async () => {
    mockDb.whatsapp_sessions = [session('house-a', { demo: false, phone: WITHOUT_9 })];
    const before = structuredClone(mockDb.whatsapp_sessions);
    expect((await ask(WITH_9, WITHOUT_9)).body.data.can_reply).toBe(false);
    expect(mockDb.whatsapp_sessions).toEqual(before);
  });

  test('kept by the owner during the link: the session under the wa_id is released', async () => {
    let done = false;
    mockDb.fail = (name, q) => {
      if (name === 'whatsapp_sessions' && q.op === 'update' && !done) { done = true; demoRow().is_demo = false; }
      return false;
    };
    expect((await ask(WITH_9, WITHOUT_9)).body.data.can_reply).toBe(false);
    expect(mockDb.whatsapp_sessions.filter((row) => row.restaurant_id === DEMO)).toEqual([]);
  });

  test.each([[WITH_9, WITHOUT_9], [WITHOUT_9, WITH_9]])('hourly limit: both forms share it, and either gets the code back (%s, %s)', async (typed, other) => {
    const { body } = await ask(typed, other);
    const key = mockLimit.mock.calls[0][0];
    for (const phone of [typed, other]) {
      mockLimit.mockClear();
      mockLimit.mockResolvedValueOnce({ allowed: false, message: 'wait', resetSeconds: 9 });
      const again = await ask(phone, other);
      expect(mockLimit.mock.calls[0][0]).toBe(key);
      expect([again.code, again.body.data]).toEqual([429, { code: body.data.code }]);
      expect(global.fetch).not.toHaveBeenCalled();
    }
  });

  test('hourly limit: one form still points here, the other to another restaurant: no code back', async () => {
    await ask(WITH_9, WITHOUT_9);
    mockDb.whatsapp_sessions.push({ ...session('house-a', { demo: false, phone: WITH_9 }), id: 'session-2' });
    mockLimit.mockResolvedValueOnce({ allowed: false, message: 'wait', resetSeconds: 9 });
    expect((await ask(WITH_9, WITHOUT_9)).body.data).toBeUndefined();
  });
});
