'use strict';

/**
 * "Test on my WhatsApp" while the owner confirms "Ficar com ela". Whatever the
 * moment, the restaurant that became real must end with an ACTIVE registry row
 * and without a demo session. The database is a small fake that applies the
 * filters it gets; the registry, session, test-mode and link modules are real.
 */

const mockDb = {};
const mockLog = { info: jest.fn(), warn: jest.fn(), error: jest.fn() };
jest.mock('../_lib/secure-logger', () => ({ createSecureLogger: () => mockLog }));

const mockTable = (name) => {
  const filters = [];
  const q = { op: 'read' };
  const run = async () => {
    const failed = await mockDb.before(name, q.op, q.value);
    if (failed) return { data: null, error: { message: 'down' } };
    const rows = mockDb[name];
    const hit = () => rows.filter((row) => filters.every((f) => f(row)));
    let out = [];
    if (q.op === 'upsert') {
      const old = rows.find((row) => row.id === q.value.id);
      if (!old) { rows.push({ ...q.value }); out = [q.value]; }
      else if (!q.options.ignoreDuplicates) { Object.assign(old, q.value); out = [old]; }
    } else if (q.op === 'insert') { const row = { id: `s${rows.length + 1}`, restaurant_id: null, ...q.value }; rows.push(row); out = [row]; }
    else if (q.op === 'update') { out = hit(); out.forEach((row) => Object.assign(row, q.value)); }
    else if (q.op === 'delete') { out = hit(); mockDb[name] = rows.filter((row) => !out.includes(row)); }
    else out = hit();
    await mockDb.after(name, q.op, q.value);
    return { data: out.map((row) => ({ ...row })), error: null };
  };
  const one = async (strict) => {
    const { data, error } = await run();
    if (error) return { data, error };
    return data.length ? { data: data[0], error: null } : { data: null, error: strict ? { code: 'PGRST116', message: 'no rows' } : null };
  };
  Object.assign(q, {
    select: () => q, order: () => q, limit: () => q, or: () => q,
    eq: (k, v) => { filters.push((row) => row[k] === v); return q; },
    is: (k, v) => { filters.push((row) => (row[k] ?? null) === v); return q; },
    in: (k, list) => { filters.push((row) => list.includes(row[k])); return q; },
    gt: (k, v) => { filters.push((row) => row[k] > v); return q; },
    upsert: (value, options = {}) => Object.assign(q, { op: 'upsert', value, options }),
    insert: (value) => Object.assign(q, { op: 'insert', value }),
    update: (value) => Object.assign(q, { op: 'update', value }),
    delete: () => Object.assign(q, { op: 'delete' }),
    single: () => one(true), maybeSingle: () => one(false),
    then: (ok, no) => run().then(ok, no),
  });
  return q;
};
// apply_onboarding_database_step: refuses a test, and never replaces a row.
const mockSetupStep = () => {
  const config = mockDb.restaurant_config[0];
  if (config.is_demo) return { data: null, error: { code: 'P0002', message: 'query returned no rows' } };
  if (!mockDb.restaurant_registry.some((row) => row.id === config.id)) {
    mockDb.restaurant_registry.push({ id: config.id, restaurant_name: config.restaurant_name, is_active: true });
  }
  return { data: { status: 'ok' }, error: null };
};
jest.mock('../_lib/supabase', () => ({
  supabaseAdmin: {
    schema: () => ({ from: (name) => mockTable(name) }), from: (name) => mockTable(name),
    rpc: async (name, args) => ((await mockDb.before('rpc', name, args)) ? { data: null, error: { message: 'down' } } : mockSetupStep()),
  },
}));
jest.mock('../_lib/central-supabase', () => ({
  isCentralConfigured: () => true, centralSupabase: { from: (name) => mockTable(name) },
}));

const { vincularTelefoneAoDemo } = require('../_lib/demo-whatsapp-link');

const ID = '11111111-1111-4111-8111-111111111111';
const PHONE = '5511999998888';
const CASA = { id: 'casa', restaurant_name: 'Casa', is_active: true, whatsapp_phone_number_id: null };
const link = () => vincularTelefoneAoDemo({ telefone: PHONE, demoId: ID, nome: 'Demo', idioma: 'pt' });
const registry = () => mockDb.restaurant_registry.find((row) => row.id === ID);
const demoSessions = () => mockDb.whatsapp_sessions.filter((row) => String(row.conversation_id).startsWith(`demo-${ID}:`));

// What promote_test_restaurant commits, then the setup step of the promotion.
const promote = () => {
  mockDb.restaurant_registry = mockDb.restaurant_registry.filter((row) => row.id !== ID);
  mockDb.whatsapp_sessions = mockDb.whatsapp_sessions.filter((row) => row.restaurant_id !== ID);
  Object.assign(mockDb.restaurant_config[0], { is_demo: false, restaurant_name: 'Cantina Nova' });
};
// Runs `act` once, right before or after the n-th operation of that kind.
const once = (moment, table, op, act) => {
  mockDb[moment] = async (t, o) => { if (t === table && o === op && !mockDb.done) { mockDb.done = true; await act(); } };
};

beforeEach(() => {
  process.env.WHATSAPP_PHONE_NUMBER_ID = '123456789012345';
  delete process.env.META_RESTAURANT_ID;
  jest.clearAllMocks();
  require('../_lib/test-mode')._resetCache();
  Object.assign(mockDb, {
    done: false, before: async () => {}, after: async () => {},
    restaurant_config: [{ id: ID, restaurant_name: 'Demo', is_demo: true }, { id: 'casa' }, { id: 'casa-2' }],
    restaurant_registry: [{ ...CASA }, { ...CASA, id: 'casa-2' }], whatsapp_sessions: [],
  });
});

test('still a test: linked, with an inactive registry row', async () => {
  expect(await link()).toEqual({ vinculado: true });
  expect(registry()).toMatchObject({ is_active: false, restaurant_name: 'Demo' });
  expect(demoSessions()).toEqual([expect.objectContaining({ restaurant_id: ID })]);
  expect(mockDb.restaurant_config[0].is_demo).toBe(true);
});

test('already real when the link begins: refused, and nothing is touched', async () => {
  promote(); mockSetupStep();
  mockDb.whatsapp_sessions = [{ id: 'real', sender_phone: '5511000000000', restaurant_id: ID, conversation_id: 'c1' }];
  const before = JSON.stringify([mockDb.restaurant_registry, mockDb.whatsapp_sessions]);
  expect(await link()).toEqual({ vinculado: false, motivo: 'nao_e_mais_teste' });
  expect(JSON.stringify([mockDb.restaurant_registry, mockDb.whatsapp_sessions])).toBe(before);
});

test('the read before the write fails: refused, and nothing is written', async () => {
  let reads = 0; // the first read is the list of active restaurants
  mockDb.before = async (table) => { reads += table === 'restaurant_config' ? 1 : 0; return reads === 2; };
  expect(await link()).toEqual({ vinculado: false, motivo: 'checagem_falhou' });
  expect(registry()).toBeUndefined();
  expect(mockDb.whatsapp_sessions).toEqual([]);
});

describe.each([
  ['the setup step ran before the registry write', () => once('before', 'restaurant_registry', 'upsert', () => { promote(); mockSetupStep(); })],
  ['the setup step met the inactive row', () => once('before', 'restaurant_registry', 'upsert', promote), true],
  ['before the session is bound', () => once('after', 'whatsapp_sessions', 'insert', () => { promote(); mockSetupStep(); })],
  ['after the session is bound', () => once('after', 'whatsapp_sessions', 'update', () => { promote(); mockSetupStep(); })],
])('promoted in between: %s', (_name, arrange, setupAfterWrite) => {
  test('the real restaurant is active and has no demo session', async () => {
    arrange();
    if (setupAfterWrite) mockDb.after = async (table, op) => { if (table === 'restaurant_registry' && op === 'upsert') mockSetupStep(); };
    expect(await link()).toEqual({ vinculado: false, motivo: 'nao_e_mais_teste' });
    expect(registry()).toMatchObject({ is_active: true, restaurant_name: 'Cantina Nova' });
    expect(demoSessions()).toEqual([]);
  });
});

test('another session of the real restaurant stays as it is', async () => {
  once('after', 'whatsapp_sessions', 'update', () => {
    promote(); mockSetupStep();
    mockDb.whatsapp_sessions.push({ id: 'guest', sender_phone: '5511000000000', restaurant_id: ID, conversation_id: 'c1' });
  });
  await link();
  expect(mockDb.whatsapp_sessions.find((row) => row.id === 'guest')).toMatchObject({ restaurant_id: ID, conversation_id: 'c1' });
});

describe('the check after the write fails', () => {
  const failSecondCheck = () => { mockDb.before = async (table, op) => table === 'restaurant_config' && op === 'update'; };
  test('the restaurant became real: active, no demo session', async () => {
    failSecondCheck();
    mockDb.after = async (table, op) => { if (table === 'restaurant_registry' && op === 'upsert') { promote(); mockDb.restaurant_registry.push({ id: ID, is_active: false }); } };
    expect(await link()).toEqual({ vinculado: false, motivo: 'checagem_falhou' });
    expect(registry()).toMatchObject({ is_active: true });
    expect(demoSessions()).toEqual([]);
  });
  test('it was still a test: not linked, and not active either', async () => {
    failSecondCheck();
    expect(await link()).toEqual({ vinculado: false, motivo: 'checagem_falhou' });
    expect(registry()).toBeUndefined();
    expect(demoSessions()).toEqual([]);
    expect(mockLog.error).not.toHaveBeenCalled();
  });
});

test('a repair that fails once is repeated; one that keeps failing leaves an error in the log', async () => {
  const promoteUnderInactiveRow = (failures) => {
    let left = failures;
    mockDb.after = async (table, op) => { if (table === 'restaurant_registry' && op === 'upsert') { promote(); mockDb.restaurant_registry.push({ id: ID, is_active: false }); } };
    mockDb.before = async (table) => table === 'rpc' && left-- > 0;
  };
  promoteUnderInactiveRow(1);
  await link();
  expect(registry()).toMatchObject({ is_active: true });
  expect(mockLog.error).not.toHaveBeenCalled();

  Object.assign(mockDb.restaurant_config[0], { is_demo: true });
  mockDb.restaurant_registry = mockDb.restaurant_registry.filter((row) => row.id !== ID);
  promoteUnderInactiveRow(9);
  await link();
  expect(registry()).toBeUndefined();
  expect(mockLog.error).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ demoId: ID }));
  expect(JSON.stringify(mockLog.error.mock.calls)).not.toContain('99999');
});

test('the active row that the promotion already made is never changed, even if the repair cannot run', async () => {
  mockDb.before = async (table, op) => {
    if (table === 'restaurant_registry' && op === 'upsert') { promote(); mockSetupStep(); }
    return table === 'rpc';
  };
  await link();
  expect(registry()).toEqual({ id: ID, restaurant_name: 'Cantina Nova', is_active: true });
});

test('the check after the write can never turn a real restaurant into a test', async () => {
  once('after', 'whatsapp_sessions', 'update', promote);
  await link();
  expect(mockDb.restaurant_config[0].is_demo).toBe(false);
});
