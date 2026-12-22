'use strict';

/**
 * A preview is kept only by the account whose code the lead sent. One fake table
 * that applies the filters stands under the three real pieces: the keep-code
 * route, the lead's WhatsApp answer and the promotion. The fake SQL function has
 * the rule of promote_test_restaurant, which scripts/prova-promocao.cjs proves.
 */

const mockLogs = [];
const mockLog = (...args) => { mockLogs.push(args); };
jest.mock('../_lib/secure-logger', () => ({
  createSecureLogger: () => ({ info: mockLog, warn: mockLog, error: mockLog, debug: mockLog }),
}));
jest.mock('../_lib/rate-limit', () => ({
  checkAndApplyRateLimit: jest.fn().mockResolvedValue(false), checkRateLimit: jest.fn(),
}));
jest.mock('../_lib/auth', () => ({ verifyAuth: jest.fn() }));
jest.mock('../_services/onboardingRecovery', () => ({ findOwnerRestaurant: jest.fn(), runSetupStep: jest.fn() }));

const mockDb = {};
jest.mock('../_lib/supabase', () => {
  const table = (name) => {
    const filters = [];
    let values = null;
    let columns = [];
    const run = () => {
      if (mockDb.error?.(name, values)) return { data: null, error: { code: 'XX000', message: `row (${JSON.stringify(mockDb.rows)})` } };
      const found = mockDb[name].filter((row) => filters.every((matches) => matches(row)));
      if (!values) return { data: found.map((row) => Object.fromEntries(columns.map((c) => [c, row[c]]))), error: null };
      mockDb.writes.push(values);
      found.forEach((row) => Object.assign(row, values));
      return { data: found.map(({ id }) => ({ id })), error: null };
    };
    const chain = {
      select: (list) => { columns = list.split(',').map((c) => c.trim()); return chain; },
      update: (next) => { values = next; return chain; },
      eq: (k, v) => { filters.push((row) => v != null && row[k] === v); return chain; },
      is: (k, v) => { filters.push((row) => row[k] === v); return chain; },
      not: (k, _op, v) => { filters.push((row) => row[k] !== v); return chain; },
      limit: async () => ({ data: [], error: null }), // the slug search of the promotion
      maybeSingle: async () => {
        const { data, error } = run();
        const hook = mockDb.afterRead;
        if (name === 'rows' && hook) { mockDb.afterRead = null; await hook(); }
        return { data: data?.[0] ?? null, error };
      },
      then: (resolve, reject) => Promise.resolve().then(async () => {
        const result = run();
        const hook = mockDb.afterRead;
        if (!values && hook) { mockDb.afterRead = null; await hook(); }
        return result;
      }).then(resolve, reject),
    };
    return chain;
  };
  return { supabaseAdmin: {
    schema: () => ({ from: () => table('rows') }),
    from: () => table('leads'),
    rpc: async (_name, args) => {
      const { isPreview } = require('../_lib/preview-owner');
      const row = mockDb.rows.find((r) => r.is_demo && r.demo_token === args.p_token);
      if (!row) return { data: { status: 'not_found' }, error: null };
      if (isPreview(row) && !(row.demo_keep_owner === args.p_owner && row.demo_keep_confirmed_at)) {
        return { data: { status: 'lead_code_required' }, error: null };
      }
      Object.assign(row, { is_demo: false, user_id: args.p_owner, demo_token: null, demo_test_phone: null,
        demo_test_phone_verified_at: null, demo_keep_owner: null, demo_keep_code: null, demo_keep_confirmed_at: null });
      return { data: { status: 'promoted' }, error: null };
    },
  } };
});

const crypto = require('crypto');
const { verifyAuth } = require('../_lib/auth');
const { checkRateLimit } = require('../_lib/rate-limit');
const { findOwnerRestaurant, runSetupStep } = require('../_services/onboardingRecovery');
const keepCode = require('../demo-keep-code');
const promote = require('../demo-promote');
const { confirmKeepOnReply } = require('../_lib/keep-proof');
const { resolve } = require('../router');

const TOKEN = 'aaaaaaaa-1111-4111-8111-111111111111';
const ID = 'bbbbbbbb-1111-4111-8111-111111111111';
const A = 'a0000000-1111-4111-8111-111111111111';
const B = 'b0000000-1111-4111-8111-111111111111';
const LEAD = '5511987654321';
const EXISTING = { id: 'cccccccc-1111-4111-8111-111111111111', slug: 'cantina-velha' };

const preview = (extra = {}) => ({
  id: ID, demo_token: TOKEN, is_demo: true, demo_expires_at: '2026-01-01T00:00:00Z',
  restaurant_type: 'italian', city: 'São Paulo', country: 'BR', timezone: 'America/Sao_Paulo', agent_language: 'pt',
  ai_config: {}, restaurant_profile: null, metric_profile: null,
  scraped_data: { prospect_lead_id: 'lead-1' }, email: 'previa+lead1@seatable.one', demo_contact_email: null,
  demo_test_phone: LEAD, demo_test_phone_verified_at: '2026-12-22T10:00:00Z', demo_test_code: null,
  demo_keep_owner: null, demo_keep_code: null, demo_keep_confirmed_at: null, ...extra,
});
const selfMade = (extra = {}) => preview({ scraped_data: null, email: 'demo-1@demo.seatable.one', ...extra });

async function call(handler, owner, body, method = 'POST') {
  verifyAuth.mockResolvedValue({ user: { sub: owner, email: 'conta@login.com' } });
  const res = {
    statusCode: 200, body: undefined, headers: {},
    status(code) { this.statusCode = code; return this; },
    json(value) { this.body = value; return this; },
    setHeader(k, v) { this.headers[k] = v; }, end() { return this; },
  };
  await handler({ method, headers: {}, body: { demo_token: TOKEN, ...body } }, res);
  return res;
}
const ask = (owner, body) => call(keepCode, owner, body);
const check = async (owner) => (await ask(owner, { check: true })).body;
const keep = (owner) => call(promote, owner, {
  restaurant_name: 'Cantina', phone_number: '+5511999990000', email: 'oi@cantina.com', city: 'São Paulo', country: 'Brazil',
});
const leadSends = async (code, phone = LEAD) => ((await confirmKeepOnReply(phone, code)) ? 'confirmed' : 'not_a_code');
const row = () => mockDb.rows[0];

beforeEach(() => {
  jest.restoreAllMocks();
  mockLogs.length = 0;
  Object.assign(mockDb, { rows: [preview()], leads: [{ id: 'lead-1', whatsapp_phone: `+${LEAD}` }], writes: [], error: null, afterRead: null });
  checkRateLimit.mockReset().mockResolvedValue({ allowed: true, limit: 10, remaining: 9, resetSeconds: 60 });
  findOwnerRestaurant.mockReset().mockResolvedValue(null);
  runSetupStep.mockReset().mockResolvedValue({ status: 'ok' });
});

test('the address reaches this handler', () => {
  expect(resolve('/api/demo/keep-code')).toEqual({ key: 'demo-keep-code', extra: {} });
});

describe('only the account the lead confirmed can keep a preview', () => {
  const refused = async (owner) => {
    const res = await keep(owner);
    expect([res.statusCode, res.body.code]).toEqual([403, 'lead_code_required']);
    expect(row().is_demo).toBe(true);
  };

  test('a stranger with the link after the lead verified: refused, also after asking for a code', async () => {
    await refused(B);
    await ask(B);
    await refused(B);
  });

  test('the owner asks, the lead sends the code: this owner keeps it, nobody else', async () => {
    const { statusCode, body } = await ask(A);
    expect([statusCode, body]).toEqual([200, { code: expect.stringMatching(/^[4-9]\d{5}$/), confirmed: false }]);
    expect(await leadSends(body.code)).toBe('confirmed');
    expect(row()).toMatchObject({ demo_keep_owner: A, demo_keep_code: null, demo_keep_confirmed_at: expect.any(String) });
    expect((await ask(A)).body).toEqual({ confirmed: true });
    await refused(B);
    expect((await keep(A)).statusCode).toBe(200);
    expect(row()).toMatchObject({ is_demo: false, user_id: A });
  });

  test('A asks, then B asks: the code of A confirms nothing, the code of B confirms only B', async () => {
    const a = (await ask(A)).body.code;
    const b = (await ask(B)).body.code;
    expect(b).not.toBe(a);
    expect(await leadSends(a)).toBe('not_a_code');
    await refused(A);
    await refused(B);
    expect(await leadSends(b)).toBe('confirmed');
    await refused(A);
    expect((await keep(B)).statusCode).toBe(200);
  });

  test('another account asks after the confirmation: neither can keep it until the lead answers again', async () => {
    await leadSends((await ask(A)).body.code);
    await ask(B);
    await refused(A);
    await refused(B);
  });

  test('the phone no longer is the lead\'s: canKeep refuses, confirmed or not', async () => {
    await leadSends((await ask(A)).body.code);
    mockDb.leads[0].whatsapp_phone = '+5511911112222';
    expect((await keep(A)).body.code).toBe('lead_phone_required');
  });
});

describe('the answer of the lead', () => {
  let code;
  beforeEach(async () => { code = (await ask(A)).body.code; mockDb.writes.length = 0; });
  const nothing = async (promise) => {
    expect(await promise).toBe('not_a_code');
    expect(mockDb.writes).toEqual([]);
  };

  test('spaces around and between the digits, and a sender without the ninth digit, still count', async () => {
    expect(await leadSends(` ${code.slice(0, 3)} ${code.slice(3)} `, '551187654321')).toBe('confirmed');
  });
  test.each(['quem é?', 'STOP', 'PARAR', '', undefined, null, '12345', '20:30', '1234567', '399999', '000000'])('not a code (%p): no database read', async (text) => {
    mockDb.error = () => { throw new Error('read'); };
    await nothing(leadSends(text));
    expect(mockLogs).toEqual([]);
  });
  test('from another phone', () => nothing(leadSends(code, '5511911112222')));
  test('no sender', () => nothing(leadSends(code, null)));
  test('the language of the restaurant comes back for the answer', async () => {
    row().agent_language = 'es-ES';
    expect(await confirmKeepOnReply(LEAD, code)).toEqual({ language: 'es-ES' });
  });
  test('six other digits', () => nothing(leadSends(code === '400001' ? '400002' : '400001')));
  // A time, a year, a date: what a lead may answer to the assistant.
  test.each(['2000', '1930', '2512', '251226', '2026'])('%s never confirms, even if the row holds it, and costs no read', async (text) => {
    row().demo_keep_code = text;
    mockDb.error = () => { throw new Error('read'); };
    await nothing(leadSends(text));
    expect(mockLogs).toEqual([]);
  });
  test.each(['482913', '482 913', '400000', '999999'])('%s confirms when it is the code', async (text) => {
    row().demo_keep_code = text.replace(' ', '');
    expect(await leadSends(text)).toBe('confirmed');
  });
  test('the same code twice: the second time does nothing', async () => {
    expect(await leadSends(code)).toBe('confirmed');
    mockDb.writes.length = 0;
    await nothing(leadSends(code));
  });
  test('after the promotion', async () => {
    Object.assign(row(), { is_demo: false });
    await nothing(leadSends(code));
  });
  test('the phone is not verified, or is not the lead\'s any more', async () => {
    row().demo_test_phone_verified_at = null;
    await nothing(leadSends(code));
    row().demo_test_phone_verified_at = '2026-12-22T10:00:00Z';
    mockDb.leads[0].whatsapp_phone = '+5511911112222';
    await nothing(leadSends(code));
  });
  test.each([
    ['another owner took the code', { demo_keep_owner: B }], ['another code', { demo_keep_code: 'x' }],
    ['it became real', { is_demo: false }], ['the phone changed', { demo_test_phone: '5511911112222' }],
    ['the phone lost its verification', { demo_test_phone_verified_at: null }], ['already confirmed', { demo_keep_confirmed_at: 'before' }],
  ])('changed between the read and the write (%s): nothing', async (_name, change) => {
    mockDb.afterRead = () => Object.assign(row(), change);
    expect(await leadSends(code)).toBe('not_a_code');
    expect(row()).toMatchObject({ demo_keep_confirmed_at: change.demo_keep_confirmed_at ?? null });
  });
  test('two previews with the same code and different phones: only the one of the sender', async () => {
    const other = preview({ id: EXISTING.id, demo_token: 'x', demo_keep_owner: B, demo_keep_code: code, demo_test_phone: '5511911112222' });
    mockDb.rows.unshift(other);
    expect(await leadSends(code)).toBe('confirmed');
    expect(other).toMatchObject({ demo_keep_code: code, demo_keep_confirmed_at: null });
    expect(mockDb.rows[1].demo_keep_confirmed_at).toEqual(expect.any(String));
  });
  test('two previews with the same code and the same phone: nobody knows which, so nothing', async () => {
    mockDb.rows.push(preview({ id: EXISTING.id, demo_token: 'x', demo_keep_owner: B, demo_keep_code: code, demo_test_phone: '551187654321' }));
    await nothing(leadSends(code));
  });
  test('a database error, in the read or in the write: nothing, and no code in the log', async () => {
    mockDb.error = (name) => name === 'rows';
    expect(await leadSends(code)).toBe('not_a_code');
    mockDb.error = (_name, values) => Boolean(values);
    expect(await leadSends(code)).toBe('not_a_code');
    expect(row().demo_keep_confirmed_at).toBeNull();
    expect(mockLogs).toHaveLength(2);
    expect(JSON.stringify(mockLogs)).not.toContain(code);
  });
});

describe('asking for the code', () => {
  test('the same account gets the same code, and nothing is written again', async () => {
    const first = (await ask(A)).body;
    expect((await ask(A)).body).toEqual(first);
    expect(mockDb.writes).toHaveLength(1);
  });

  test('the write changes owner, code and confirmation together', async () => {
    const { code } = (await ask(A)).body;
    expect(mockDb.writes).toEqual([{ demo_keep_owner: A, demo_keep_code: code, demo_keep_confirmed_at: null }]);
  });

  test.each([['lowest', (min) => min, '400000'], ['highest', (_min, max) => max - 1, '999999']])(
    'the %s draw is a code that the lead can send', async (_name, edge, code) => {
      jest.spyOn(crypto, 'randomInt').mockImplementation(edge);
      expect((await ask(A)).body.code).toBe(code);
      expect(await leadSends(code)).toBe('confirmed');
    });

  test('never the code it replaces', async () => {
    Object.assign(row(), { demo_keep_owner: B, demo_keep_code: '482913' });
    const draw = jest.spyOn(crypto, 'randomInt').mockReturnValueOnce(482913).mockReturnValueOnce(700000);
    expect((await ask(A)).body.code).toBe('700000');
    expect(draw).toHaveBeenCalledTimes(2);
  });

  test.each([false, 'true', 1, null, {}])('check: %p is not a check and draws no code: 400', async (value) => {
    const res = await ask(A, { check: value });
    expect([res.statusCode, res.body.code]).toEqual([400, 'invalid_request']);
    expect(mockDb.writes).toEqual([]);
  });

  test('a double click: both answers show the code that is stored', async () => {
    let second;
    mockDb.afterRead = async () => { second = await ask(A); };
    const first = await ask(A);
    expect(first.body).toEqual(second.body);
    expect(first.body.code).toBe(row().demo_keep_code);
  });

  test('it was promoted between the read and the write: no code', async () => {
    mockDb.afterRead = () => Object.assign(row(), { is_demo: false });
    expect((await ask(A)).statusCode).toBe(404);
    expect(row().demo_keep_code).toBeNull();
  });

  test('check writes nothing and says nothing about another account', async () => {
    const before = await check(A);
    await ask(B);
    const asked = await check(A);
    await leadSends(row().demo_keep_code);
    mockDb.writes.length = 0;
    expect([before, asked, await check(A)]).toEqual([{ confirmed: false }, { confirmed: false }, { confirmed: false }]);
    expect(await check(B)).toEqual({ confirmed: true });
    expect(mockDb.writes).toEqual([]);
  });

  test('a self-made test needs no code: 400 here, and it is promoted without one', async () => {
    mockDb.rows = [selfMade()];
    for (const body of [{}, { check: true }]) {
      const res = await ask(A, body);
      expect([res.statusCode, res.body.code]).toEqual([400, 'not_needed']);
    }
    expect(mockDb.writes).toEqual([]);
    expect((await keep(A)).statusCode).toBe(200);
  });

  test('404 for a malformed or unknown token and for a real restaurant', async () => {
    for (const demo_token of [undefined, 'x', { a: 1 }, EXISTING.id]) {
      const res = await ask(A, { demo_token });
      expect([res.statusCode, res.body.code]).toEqual([404, 'demo_not_found']);
    }
    row().is_demo = false;
    expect((await ask(A)).body.code).toBe('demo_not_found');
  });

  test('the account already has a restaurant: 409 with it, also when the token is gone', async () => {
    findOwnerRestaurant.mockResolvedValue(EXISTING);
    const expected = [409, { error: 'restaurant_already_exists', message: expect.any(String), restaurant: { restaurant_id: EXISTING.id, slug: EXISTING.slug } }];
    let res = await ask(A);
    expect([res.statusCode, res.body]).toEqual(expected);
    mockDb.rows = [];
    res = await ask(A, { check: true });
    expect([res.statusCode, res.body]).toEqual(expected);
    expect(mockDb.writes).toEqual([]);
  });

  test('canKeep refuses: 403 with its reason, nothing written', async () => {
    row().demo_test_phone_verified_at = null;
    for (const body of [{}, { check: true }]) {
      const res = await ask(A, body);
      expect([res.statusCode, res.body.code]).toEqual([403, 'lead_phone_required']);
    }
    mockDb.leads = [];
    expect((await ask(A)).body.code).toBe('lead_without_mobile');
    expect(mockDb.writes).toEqual([]);
  });

  test('405 and 401 come first; the owner comes from the login, never from the body', async () => {
    expect((await call(keepCode, A, {}, 'GET')).statusCode).toBe(405);
    expect((await ask(undefined)).statusCode).toBe(401);
    expect(checkRateLimit).not.toHaveBeenCalled();
    await ask(A, { user_id: B, owner: B });
    expect(row().demo_keep_owner).toBe(A);
  });

  test('the limits count by account, and check has its own', async () => {
    await ask(A);
    await ask(A, { check: true });
    expect(checkRateLimit.mock.calls).toEqual([[A, 'demo_keep_code'], [A, 'demo_keep_code_check']]);
    checkRateLimit.mockResolvedValue({ allowed: false, limit: 10, remaining: 0, resetSeconds: 99, message: 'wait' });
    const res = await ask(B);
    expect([res.statusCode, res.headers['Retry-After']]).toEqual([429, 99]);
    expect(row().demo_keep_owner).toBe(A);
  });

  test('a database error: 500 without details, and no code', async () => {
    for (const error of [() => true, (_name, values) => Boolean(values)]) {
      mockDb.error = error;
      const res = await ask(A);
      expect([res.statusCode, Object.keys(res.body)]).toEqual([500, ['error']]);
    }
    expect(row().demo_keep_owner).toBeNull();
  });
});

test('no code, phone, token or e-mail reaches a log', async () => {
  const { code } = (await ask(A)).body;
  mockDb.error = (_name, values) => Boolean(values);
  await ask(B);
  await leadSends(code);
  mockDb.error = null;
  await leadSends(code);
  await keep(A);
  const text = JSON.stringify(mockLogs.map((args) => args.map((a) => (a instanceof Error ? a.message : a))));
  expect(mockLogs.length).toBeGreaterThan(0);
  for (const secret of [code, LEAD, TOKEN, 'login.com', 'cantina.com', 'previa+']) expect(text).not.toContain(secret);
});
