'use strict';

/**
 * Troca do número do gerente. Uma tabela falsa que aplica os filtros fica sob
 * as duas pontas reais: a rota que a tela chama e a mensagem do dono.
 */

const mockLogs = [];
const mockLog = (...args) => { mockLogs.push(args); };
jest.mock('../_lib/secure-logger', () => ({
  createSecureLogger: () => ({ info: mockLog, warn: mockLog, error: mockLog, debug: mockLog }),
}));
jest.mock('../_lib/auth', () => ({ verifyJWT: jest.fn() }));
jest.mock('../_lib/rate-limit', () => ({ checkRateLimit: jest.fn() }));

const mockDb = { rows: [], writeError: null, beforeWrite: null };
jest.mock('../_lib/supabase', () => ({
  supabaseAdmin: { schema: () => ({ from: () => {
    const filters = [];
    let values = null;
    const run = () => {
      if (values && mockDb.beforeWrite) mockDb.beforeWrite();
      if (values && mockDb.writeError) return { data: null, error: mockDb.writeError };
      const found = mockDb.rows.filter(row => filters.every(matches => matches(row)));
      if (values) found.forEach(row => Object.assign(row, values));
      return { data: found.map(row => ({ ...row })), error: null };
    };
    const chain = {
      select: () => chain,
      update: next => { values = next; return chain; },
      eq: (k, v) => { filters.push(row => row[k] === v); return chain; },
      neq: (k, v) => { filters.push(row => row[k] !== v); return chain; },
      in: (k, list) => { filters.push(row => list.includes(row[k])); return chain; },
      like: (k, v) => { filters.push(row => String(row[k] ?? '').startsWith(v.slice(0, -1))); return chain; },
      limit: () => chain,
      single: async () => { const { data, error } = run(); return { data: data?.[0] ?? null, error }; },
      then: (resolve, reject) => Promise.resolve().then(run).then(resolve, reject),
    };
    return chain;
  } }) },
}));

const { verifyJWT } = require('../_lib/auth');
const { checkRateLimit } = require('../_lib/rate-limit');
const handler = require('../manager-whatsapp-verify');
const { confirmManagerPhoneOnReply } = require('../_lib/manager-phone-proof');

const OLD = '+34600002963';
const NEW = '+5511987654321';
const row = (id = 'rest-1') => mockDb.rows.find(r => r.id === id);

async function call(body, method = 'POST') {
  const res = {
    statusCode: 200, headers: {},
    status(code) { this.statusCode = code; return this; },
    json(value) { this.body = value; return this; },
    setHeader(k, v) { this.headers[k] = v; },
  };
  await handler({ method, headers: { authorization: 'Bearer tok' }, body }, res);
  return res;
}
const start = async (phone = NEW) => (await call({ action: 'start', phone })).body.pending.code;

beforeEach(() => {
  mockLogs.length = 0;
  verifyJWT.mockReset().mockReturnValue({ restaurant_id: 'rest-1' });
  checkRateLimit.mockReset().mockResolvedValue({ allowed: true, limit: 3, remaining: 2, resetSeconds: 900 });
  const empty = { manager_whatsapp_code: null, manager_whatsapp_code_expires_at: null, agent_language: 'pt-BR' };
  Object.assign(mockDb, { writeError: null, beforeWrite: null, rows: [
    { ...empty, id: 'rest-1', restaurant_name: 'Cantina', manager_phone: OLD, manager_whatsapp_verified: true },
    { ...empty, id: 'rest-2', restaurant_name: 'Outro', manager_phone: null, manager_whatsapp_verified: false },
  ] });
});

describe('the screen', () => {
  test('shows the current number masked, never whole', async () => {
    const { body } = await call({ action: 'status' });
    expect(body).toEqual({ phone_masked: '+34 •••• 2963', verified: true, pending: null });
  });

  test('a restaurant without a number', async () => {
    verifyJWT.mockReturnValue({ restaurant_id: 'rest-2' });
    expect((await call({ action: 'status' })).body).toEqual({ phone_masked: null, verified: false, pending: null });
  });

  test('asking for a change keeps the current number active', async () => {
    const { body } = await call({ action: 'start', phone: NEW });
    expect(body).toMatchObject({ phone_masked: '+34 •••• 2963', verified: true,
      pending: { code: expect.stringMatching(/^[4-9]\d{5}$/), phone_masked: '+55 •••• 4321' } });
    expect(row()).toMatchObject({ manager_phone: OLD, manager_whatsapp_verified: true });
    expect((await call({ action: 'status' })).body).toEqual(body);
  });

  test('giving up leaves everything as it was, and the code dies', async () => {
    const code = await start();
    expect((await call({ action: 'cancel' })).body.pending).toBeNull();
    expect(await confirmManagerPhoneOnReply(NEW, code)).toBeNull();
    expect(row()).toMatchObject({ manager_phone: OLD, manager_whatsapp_verified: true });
  });

  test.each([undefined, '555-1234', '+55 11 98765-4321', { a: 1 }])('refuses the phone %p', async phone => {
    expect((await call({ action: 'start', phone })).statusCode).toBe(400);
    expect(row().manager_whatsapp_code).toBeNull();
  });

  test('a number verified by another restaurant is refused, with or without the ninth digit', async () => {
    Object.assign(row('rest-2'), { manager_phone: '+551187654321', manager_whatsapp_verified: true });
    const res = await call({ action: 'start', phone: NEW });
    expect(res.statusCode).toBe(409);
    expect(res.body.code).toBe('manager_phone_taken');
    expect(row().manager_whatsapp_code).toBeNull();
  });

  test('limits, methods, login and unknown actions', async () => {
    expect((await call({}, 'GET')).statusCode).toBe(405);
    expect((await call({ action: 'send', phone: NEW })).statusCode).toBe(400);
    checkRateLimit.mockResolvedValue({ allowed: false, limit: 3, remaining: 0, resetSeconds: 60 });
    const limited = await call({ action: 'start', phone: NEW });
    expect(limited.statusCode).toBe(429);
    expect(limited.headers['Retry-After']).toBe(60);
    verifyJWT.mockReturnValue(null);
    expect((await call({ action: 'status' })).statusCode).toBe(401);
  });
});

describe("the owner's message", () => {
  test('the code from the new number swaps it, once', async () => {
    const code = await start();
    expect(await confirmManagerPhoneOnReply('5511987654321', `${code.slice(0, 3)} ${code.slice(3)}`))
      .toEqual({ language: 'pt-BR', restaurantName: 'Cantina' });
    expect(row()).toMatchObject({ manager_phone: NEW, manager_whatsapp_verified: true, manager_whatsapp_code: null });
    expect(await confirmManagerPhoneOnReply('5511987654321', code)).toBeNull();
  });

  test('Meta may report a Brazilian mobile without the ninth digit', async () => {
    expect(await confirmManagerPhoneOnReply('551187654321', await start())).not.toBeNull();
    expect(row().manager_phone).toBe(NEW);
  });

  test('the right code from another phone changes nothing', async () => {
    expect(await confirmManagerPhoneOnReply('5511900000000', await start())).toBeNull();
    expect(row()).toMatchObject({ manager_phone: OLD, manager_whatsapp_verified: true });
  });

  test('an expired code changes nothing and leaves the screen', async () => {
    const code = await start();
    row().manager_whatsapp_code_expires_at = new Date(Date.now() - 1000).toISOString();
    expect(await confirmManagerPhoneOnReply(NEW, code)).toBeNull();
    expect((await call({ action: 'status' })).body.pending).toBeNull();
  });

  test('a code replaced while the message was read changes nothing', async () => {
    const code = await start();
    mockDb.beforeWrite = () => { row().manager_whatsapp_code = `400000:${OLD}`; };
    expect(await confirmManagerPhoneOnReply(NEW, code)).toBeNull();
    expect(row().manager_phone).toBe(OLD);
  });

  test('another restaurant took the number meanwhile: seen before the write or by the index', async () => {
    const code = await start();
    mockDb.writeError = { code: '23505', message: 'duplicate key' };
    expect(await confirmManagerPhoneOnReply(NEW, code)).toBeNull();
    mockDb.writeError = null;
    Object.assign(row('rest-2'), { manager_phone: NEW, manager_whatsapp_verified: true });
    expect(await confirmManagerPhoneOnReply(NEW, code)).toBeNull();
    expect(row().manager_phone).toBe(OLD);
  });

  test('an ordinary message costs no read, and no log has the code or the phone', async () => {
    const from = jest.spyOn(require('../_lib/supabase').supabaseAdmin, 'schema');
    for (const text of ['oi', '19:30', '123456', '4821', null]) expect(await confirmManagerPhoneOnReply(NEW, text)).toBeNull();
    expect(from).not.toHaveBeenCalled();
    from.mockRestore();
    const code = await start();
    mockDb.writeError = { code: 'XX000', message: `row ${code} ${NEW}` };
    await confirmManagerPhoneOnReply(NEW, code);
    await call({ action: 'cancel' });
    const logged = JSON.stringify(mockLogs);
    expect(logged).not.toContain(code);
    expect(logged).not.toContain('987654321');
  });
});
