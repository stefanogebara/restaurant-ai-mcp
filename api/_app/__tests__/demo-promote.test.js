'use strict';

/**
 * POST /api/demo/promote. The database, the login and the setup steps are fakes;
 * the validation, the patch and the preview rule are the real ones. The SQL
 * function itself is proven by scripts/prova-promocao.cjs.
 */

const mockLogs = [];
const mockLog = (...args) => { mockLogs.push(args); };
jest.mock('../_lib/secure-logger', () => ({
  createSecureLogger: () => ({ info: mockLog, warn: mockLog, error: mockLog, debug: mockLog }),
}));
jest.mock('../_lib/rate-limit', () => ({ checkAndApplyRateLimit: jest.fn().mockResolvedValue(false) }));
jest.mock('../_lib/auth', () => ({ verifyAuth: jest.fn() }));
jest.mock('../_services/onboardingRecovery', () => ({ findOwnerRestaurant: jest.fn(), runSetupStep: jest.fn() }));

const mockState = {};
jest.mock('../_lib/supabase', () => ({
  supabaseAdmin: {
    rpc: (...args) => mockState.rpc(...args),
    schema: () => ({ from: () => {
      const filters = {};
      const chain = {
        select: (columns) => { if (columns !== 'id') mockState.columns = columns; return chain; },
        eq: (column, value) => { filters[column] = value; return chain; },
        gt: (column) => { mockState.gt.push(column); return chain; },
        limit: async () => ({ data: mockState.slugs.includes(filters.slug) ? [{ id: 'x' }] : [], error: null }),
        maybeSingle: async () => {
          if (mockState.rowError) return { data: null, error: mockState.rowError };
          const found = mockState.row && mockState.row.demo_token === filters.demo_token && mockState.row.is_demo === filters.is_demo;
          return { data: found ? mockState.row : null, error: null };
        },
      };
      return chain;
    } }),
    from: () => {
      const chain = { select: () => chain, eq: () => chain, maybeSingle: async () => ({ data: mockState.lead, error: null }) };
      return chain;
    },
  },
}));

const { verifyAuth } = require('../_lib/auth');
const { checkAndApplyRateLimit } = require('../_lib/rate-limit');
const { findOwnerRestaurant, runSetupStep } = require('../_services/onboardingRecovery');
const testMode = require('../_lib/test-mode');
const handler = require('../demo-promote');
const { resolve } = require('../router');

const TOKEN = 'aaaaaaaa-1111-4111-8111-111111111111';
const ID = 'bbbbbbbb-1111-4111-8111-111111111111';
const PHONE = '+5511999990000';
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const demoRow = (extra = {}) => ({
  id: ID, demo_token: TOKEN, is_demo: true, demo_expires_at: '2026-01-01T00:00:00Z',
  restaurant_type: 'italian', city: 'São Paulo', country: 'BR', timezone: 'America/Sao_Paulo', agent_language: 'pt',
  ai_config: {}, restaurant_profile: null, metric_profile: null, scraped_data: { cuisine_type: 'Italian' },
  email: 'demo-aaaaaaaa@demo.seatable.one', demo_contact_email: null, demo_test_phone: null, demo_test_phone_verified_at: null, ...extra,
});
const BODY = {
  demo_token: TOKEN, customer_email: 'outra@pessoa.com', restaurant_name: 'Cantina Nova', phone_number: PHONE,
  email: 'contato@cantina.com', city: 'São Paulo', country: 'Brazil',
  business_hours: DAYS.map((day) => ({ day, is_open: true, open_time: '12:00', close_time: '23:00' })),
  areas: [{ name: 'Salão', tables: [{ capacity: 4, count: 3 }] }],
};
const EXISTING = { id: 'cccccccc-1111-4111-8111-111111111111', slug: 'cantina-velha' };

async function call(body = {}, { method = 'POST', headers = {} } = {}) {
  const res = {
    statusCode: 200, body: undefined, frames: [],
    status(code) { this.statusCode = code; return this; },
    json(value) { this.body = value; return this; },
    setHeader() {}, writeHead(code) { this.statusCode = code; },
    write(frame) { this.frames.push(JSON.parse(frame.slice(6))); }, end() { return this; },
  };
  await handler({ method, headers: { authorization: 'Bearer t', ...headers }, body: { ...BODY, ...body } }, res);
  return res;
}
const rpcCalls = () => mockState.rpc.mock.calls;

beforeEach(() => {
  jest.clearAllMocks();
  mockLogs.length = 0;
  testMode._resetCache();
  Object.assign(mockState, {
    row: demoRow(), rowError: null, slugs: [], lead: null, gt: [], columns: '',
    rpc: jest.fn(async () => ({ data: { status: 'promoted', restaurant_id: ID }, error: null })),
  });
  verifyAuth.mockResolvedValue({ user: { sub: 'owner-1', email: 'dono@login.com' } });
  findOwnerRestaurant.mockResolvedValue(null);
  runSetupStep.mockImplementation(async (_config, step) => (
    step === 'voice_agent' ? { status: 'ok', agent_id: 'agent-1' }
      : step === 'subscription' ? { status: 'ok', plan: 'free' } : { status: 'ok' }));
});

test('the address reaches this handler', () => {
  expect(resolve('/api/demo/promote')).toEqual({ key: 'demo-promote', extra: {} });
});

test('promotes the same row for the signed-in owner and answers as sign-up does', async () => {
  const res = await call({ user_id: 'thief', p_owner: 'thief' });
  expect(res.statusCode).toBe(200);
  expect(res.body).toEqual({
    success: true,
    restaurant: {
      restaurant_id: ID, restaurant_name: 'Cantina Nova', slug: 'cantina-nova', booking_url: '/book/cantina-nova', record_id: ID,
      tables_created: 3, ai_config_saved: true, trial_active: true, trial_end: null, voice_agent_id: 'agent-1',
    },
    setup: { restaurant: 'ok', whatsapp_registry: 'ok', voice_agent: 'ok', knowledge_base: 'ok', subscription: 'ok' },
  });
  const [[name, args]] = rpcCalls();
  expect(name).toBe('promote_test_restaurant');
  expect(args).toMatchObject({ p_token: TOKEN, p_owner: 'owner-1', p_customer_email: 'dono@login.com' });
  expect(args.p_patch).toMatchObject({ slug: 'cantina-nova', email: 'contato@cantina.com', phone: PHONE, country: 'BR' });
  expect(args.p_tables).toHaveLength(3);
});

test('405, rate limit and 401 come before any database read', async () => {
  expect((await call({}, { method: 'GET' })).statusCode).toBe(405);
  checkAndApplyRateLimit.mockResolvedValueOnce(true);
  await call();
  expect(checkAndApplyRateLimit.mock.calls[0][2]).toBe('demo_promote');
  verifyAuth.mockResolvedValue({ error: 'Unauthorized', status: 401 });
  expect((await call()).statusCode).toBe(401);
  verifyAuth.mockResolvedValue({ user: {} });
  expect((await call()).statusCode).toBe(401);
  expect(findOwnerRestaurant).not.toHaveBeenCalled();
  expect(rpcCalls()).toHaveLength(0);
});

test('404 for a malformed or unknown token and for a real restaurant', async () => {
  for (const token of [undefined, 'not-a-uuid', { a: 1 }, 'dddddddd-1111-4111-8111-111111111111']) {
    const res = await call({ demo_token: token });
    expect([res.statusCode, res.body.code]).toEqual([404, 'demo_not_found']);
  }
  mockState.row = demoRow({ is_demo: false });
  expect((await call()).body.code).toBe('demo_not_found');
  expect(rpcCalls()).toHaveLength(0);
});

test('an expired demo is promoted', async () => {
  expect((await call()).statusCode).toBe(200);
  expect(mockState.gt).toEqual([]);
});

test('409 with the existing restaurant when the owner already has one', async () => {
  findOwnerRestaurant.mockResolvedValue(EXISTING);
  mockState.rpc.mockResolvedValue({ data: { status: 'owner_has_restaurant' }, error: null });
  const res = await call();
  expect(res.statusCode).toBe(409);
  expect(res.body).toMatchObject({ error: 'restaurant_already_exists', restaurant: { restaurant_id: EXISTING.id, slug: EXISTING.slug } });
  expect(runSetupStep).not.toHaveBeenCalled();
});

test('a repeated request after the promotion (token gone) leads to the restaurant, not to 404', async () => {
  mockState.row = null;
  findOwnerRestaurant.mockResolvedValue({ id: ID, slug: 'cantina-nova' });
  const res = await call();
  expect([res.statusCode, res.body.restaurant.restaurant_id]).toEqual([409, ID]);
});

test.each(['owner_has_restaurant', 'not_found'])('a double click that loses the race inside SQL (%s): 409 with the restaurant', async (status) => {
  findOwnerRestaurant.mockResolvedValue({ id: ID, slug: 'cantina-nova' });
  mockState.rpc.mockResolvedValue({ data: { status }, error: null });
  const res = await call();
  expect([res.statusCode, res.body.restaurant.restaurant_id]).toEqual([409, ID]);
  expect(runSetupStep).not.toHaveBeenCalled();
});

test('another owner took it in the meantime: 404', async () => {
  mockState.rpc.mockResolvedValue({ data: { status: 'not_found' }, error: null });
  expect((await call()).body.code).toBe('demo_not_found');
});

describe('previews', () => {
  const preview = (extra = {}) => demoRow({ scraped_data: { prospect_lead_id: 'lead-1' }, ...extra });
  test('canKeep refuses: 403 with its reason', async () => {
    mockState.row = preview();
    mockState.lead = { whatsapp_phone: '+5511987654321' };
    expect((await call()).body.code).toBe('lead_phone_required');
    mockState.lead = { whatsapp_phone: null };
    const res = await call();
    expect([res.statusCode, res.body.code]).toEqual([403, 'lead_without_mobile']);
    expect(rpcCalls()).toHaveLength(0);
  });
  test('canKeep allows, the lead did not confirm this account: the SQL function refuses, 403 lead_code_required', async () => {
    mockState.row = preview({ demo_test_phone: '+5511987654321', demo_test_phone_verified_at: '2026-12-22T10:00:00Z' });
    mockState.lead = { whatsapp_phone: '+5511987654321' };
    mockState.rpc.mockResolvedValue({ data: { status: 'lead_code_required' }, error: null });
    const res = await call({}, { headers: { accept: 'text/event-stream' } });
    expect([res.statusCode, res.body.code]).toEqual([403, 'lead_code_required']);
    expect(rpcCalls()[0][1].p_owner).toBe('owner-1');
    expect(runSetupStep).not.toHaveBeenCalled();
    expect(res.frames).toEqual([]);
  });
  test('the read asks for every column canKeep needs', async () => {
    await call();
    for (const column of ['scraped_data', 'email', 'demo_contact_email', 'demo_test_phone', 'demo_test_phone_verified_at']) {
      expect(mockState.columns.split(/,\s*/)).toContain(column);
    }
  });
});

test.each([
  ['restaurant_name', { restaurant_name: ' ' }],
  ['email', { email: 'demo-aaaaaaaa@demo.seatable.one' }],
  ['email', { email: 'josé@cantina.com' }],
  ['phone_number', { phone_number: 'N/A' }],
  ['phone_number', { phone_number: '+55 00 12345-6789' }],
  ['phone_number', { phone_number: '5500123456789' }],
  ['selected_voice_id', { selected_voice_id: '../agents' }],
  ['selected_voice_id', { selected_voice_id: { a: 1 } }],
  ['business_hours', { business_hours: 'always' }],
  ['business_hours', { business_hours: BODY.business_hours.map((d) => ({ ...d, is_open: false })) }],
  ['business_hours', { business_hours: BODY.business_hours.map((d, i) => (i ? d : { ...d, open_time: '9am' })) }],
  ['business_hours', { business_hours: BODY.business_hours.map((d, i) => (i ? d : { ...d, close_time: '25:00' })) }],
  ['business_hours', { business_hours: BODY.business_hours.map((d, i) => (i ? d : { ...d, open_time: undefined })) }],
  ['areas', { areas: [{ tables: [{ capacity: 4, count: 1 }] }] }],
  ['areas', { areas: [{ name: ' ', tables: [{ capacity: 4, count: 1 }] }] }],
  ['areas', { areas: [{ name: 'x'.repeat(101), tables: [{ capacity: 4, count: 1 }] }] }],
  ['areas', { areas: [{ name: 'Salão', tables: [{ capacity: 4, count: 1, shape: 'triangle' }] }] }],
  ['areas', { areas: [{ name: 'Salão', tables: [{ capacity: 4, count: 1, is_fixed: 'yes' }] }] }],
  ['country', { country: 'Atlantis' }],
  ['city', { city: 'x'.repeat(101) }],
  ['business_hours', { business_hours: [null] }],
  ['business_hours', { business_hours: BODY.business_hours.slice(0, 3) }],
  ['areas', { areas: 'Salão' }],
  ['areas', { areas: [null] }],
  ['areas', { areas: [{ name: 'Salão', tables: 4 }] }],
  ['areas', { areas: [{ name: 'Salão', tables: [{ capacity: 'four', count: 1 }] }] }],
  ['areas', { areas: [{ name: 'Salão', tables: [{ capacity: 4, count: 1e9 }] }] }],
])('400 naming %s, before any write', async (field, body) => {
  const res = await call(body);
  expect(res.statusCode).toBe(400);
  expect(res.body).toMatchObject({ field, reason: expect.any(String), details: expect.any(Array) });
  expect(rpcCalls()).toHaveLength(0);
});

// The sheet starts with every count at 0, and the SQL function refuses an empty list.
test.each([
  ['without areas', undefined], ['with an empty list', []], ['with every count at 0', [{ name: 'Salão', tables: [{ capacity: 4, count: 0 }] }]],
])('%s, the default tables of sign-up are created', async (_name, areas) => {
  expect((await call({ areas })).statusCode).toBe(200);
  const { p_tables: tables, p_patch: patch } = rpcCalls()[0][1];
  expect(tables).toHaveLength(4);
  expect(patch.table_configuration).toEqual([{ area_name: 'Main', tables: expect.any(Array) }]);
});

test('a closed day needs no times', async () => {
  const hours = BODY.business_hours.map((d, i) => (i ? d : { day: d.day, is_open: false, open_time: null, close_time: null }));
  expect((await call({ business_hours: hours })).statusCode).toBe(200);
  expect(rpcCalls()[0][1].p_patch.business_hours.monday.is_open).toBe(false);
});

test('hours the sheet does not send stay as they are on the row', async () => {
  await call({ business_hours: undefined });
  expect(rpcCalls()[0][1].p_patch).not.toHaveProperty('business_hours');
});

test('a name with no letters for an address still gets a slug', async () => {
  await call({ restaurant_name: '寿司' });
  expect(rpcCalls()[0][1].p_patch.slug).toBe('restaurante');
});

describe('retries', () => {
  const fail = (code, message = 'x', details = '') => ({ data: null, error: { code, message, details } });
  const ok = { data: { status: 'promoted', restaurant_id: ID }, error: null };
  const slugTaken = fail('23505', 'duplicate key value violates unique constraint "restaurant_config_slug_key"', 'Key (slug)=(cantina-nova) already exists.');

  test('a deadlock: once more, and only once', async () => {
    mockState.rpc.mockResolvedValueOnce(fail('40P01')).mockResolvedValueOnce(ok);
    expect((await call()).statusCode).toBe(200);
    mockState.rpc.mockReset().mockResolvedValue(fail('40P01'));
    expect((await call()).statusCode).toBe(500);
    expect(rpcCalls()).toHaveLength(2);
  });

  test('a taken slug: once more, with another slug, also in the answer', async () => {
    const sent = [];
    const answers = [slugTaken, ok];
    mockState.rpc.mockImplementation(async (_name, args) => { sent.push(args.p_patch.slug); return answers.shift(); });
    const res = await call();
    expect(sent[0]).toBe('cantina-nova');
    expect(sent[1]).toMatch(/^cantina-nova-\w+$/);
    expect(res.body.restaurant.slug).toBe(sent[1]);
    mockState.rpc.mockReset().mockResolvedValue(slugTaken);
    expect((await call()).statusCode).toBe(500);
    expect(rpcCalls()).toHaveLength(2);
  });

  test.each([
    ['another unique violation', fail('23505', 'restaurant_config_real_owner', 'Key (user_id)=(x)')],
    ['a value the database refuses', fail('23514')],
    ['a lost connection', fail('')],
    ['an unknown status', { data: { status: 'later' }, error: null }],
  ])('%s: no retry, 500 without details, no setup step', async (_name, answer) => {
    mockState.rpc.mockResolvedValue(answer);
    const res = await call({}, { headers: { accept: 'text/event-stream' } });
    expect(res.statusCode).toBe(500);
    expect(Object.keys(res.body)).toEqual(['error']);
    expect(rpcCalls()).toHaveLength(1);
    expect(runSetupStep).not.toHaveBeenCalled();
    expect(res.frames).toEqual([]);
  });

  test('a failed read of the row: 500, nothing written', async () => {
    mockState.rowError = { message: 'down' };
    expect((await call()).statusCode).toBe(500);
    expect(rpcCalls()).toHaveLength(0);
  });
});

test('setup steps run with the SAME id and the progress events match sign-up', async () => {
  const res = await call({}, { headers: { accept: 'text/event-stream' } });
  expect(runSetupStep.mock.calls.map(([config, step]) => [config.id, config.user_id, step])).toEqual([
    [ID, 'owner-1', 'whatsapp_registry'], [ID, 'owner-1', 'subscription'], [ID, 'owner-1', 'voice_agent'], [ID, 'owner-1', 'knowledge_base'],
  ]);
  expect(res.frames.map((f) => f.key ?? f.type)).toEqual(['restaurant', 'whatsapp_registry', 'voice_agent', 'knowledge_base', 'subscription', 'done']);
  expect(res.frames[0]).toEqual({ type: 'step', key: 'restaurant', status: 'ok', restaurant_id: ID, booking_url: '/book/cantina-nova', tables: 3, seats: 12 });
  expect(res.frames[2]).toMatchObject({ language: 'pt', agent_id: 'agent-1' });
  expect(res.frames[5]).toMatchObject({ success: true, restaurant: { restaurant_id: ID } });
});

test('a failed voice step still answers success, with the step marked as failed', async () => {
  runSetupStep.mockImplementation(async (_config, step) => ({ status: step === 'voice_agent' ? 'failed' : 'ok' }));
  const res = await call();
  expect(res.statusCode).toBe(200);
  expect(res.body).toMatchObject({ success: true, setup: { voice_agent: 'failed' }, restaurant: { voice_agent_id: null } });
});

describe('a setup step throws after the promotion', () => {
  const throws = (broken) => runSetupStep.mockImplementation(async (_config, step) => {
    if (step === broken) throw new Error('down');
    return step === 'voice_agent' ? { status: 'ok', agent_id: 'agent-1' } : { status: 'ok' };
  });
  test.each(['whatsapp_registry', 'voice_agent', 'knowledge_base', 'subscription'])('%s, JSON: 200, only that step failed', async (step) => {
    throws(step);
    const res = await call();
    expect(res.statusCode).toBe(200);
    expect(res.body).toMatchObject({ success: true, restaurant: { restaurant_id: ID } });
    expect(Object.entries(res.body.setup).filter(([, status]) => status !== 'ok')).toEqual([[step, 'failed']]);
  });
  test('live progress: a failed event for that step, then done', async () => {
    throws('voice_agent');
    const { frames } = await call({}, { headers: { accept: 'text/event-stream' } });
    expect(frames.find((f) => f.key === 'voice_agent')).toMatchObject({ status: 'failed', agent_id: null });
    expect(frames[frames.length - 1]).toMatchObject({ type: 'done', success: true, setup: { voice_agent: 'failed', subscription: 'ok' } });
    expect(frames.some((f) => f.type === 'error')).toBe(false);
  });
});

test('this instance forgets that the restaurant was a test', async () => {
  testMode.noteTestRestaurant(ID);
  await call();
  expect(testMode.peekTestRestaurant(ID)).toBeUndefined();
});

test('no token, phone or e-mail reaches a log, on success or on error', async () => {
  await call();
  mockState.rpc.mockResolvedValue({ data: null, error: { code: '23514', message: `bad ${PHONE}`, details: `Failing row contains (${TOKEN}, contato@cantina.com)` } });
  await call();
  runSetupStep.mockRejectedValue(new Error(`setup ${PHONE}`));
  mockState.rpc.mockResolvedValue({ data: { status: 'promoted', restaurant_id: ID }, error: null });
  await call();
  runSetupStep.mockResolvedValue({ status: 'ok' });
  for (const body of [
    { email: 'contato@cantina.com x' }, { email: 'josé@cantina.com' }, { phone_number: `${PHONE}abc` }, { country: PHONE },
    { restaurant_type: PHONE }, { business_hours: [PHONE] }, { areas: PHONE }, { demo_token: `${TOKEN}x` },
  ]) await call(body);
  const text = mockLogs.map((args) => args.map((a) => (a instanceof Error ? a.message : JSON.stringify(a))).join(' ')).join('\n');
  expect(mockLogs.length).toBeGreaterThan(0);
  for (const secret of [TOKEN, '99999', 'cantina.com', 'login.com', 'pessoa.com']) expect(text).not.toContain(secret);
});
