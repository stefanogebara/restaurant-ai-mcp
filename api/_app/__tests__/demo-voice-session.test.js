'use strict';

/**
 * Sessão de voz do agente de teste compartilhado.
 * Prende: inerte sem env (503), 404 para token desconhecido/vencido/de
 * restaurante real, e que a resposta nunca vaza o id do restaurante nem o
 * segredo das ferramentas.
 */

const mockError = jest.fn();
jest.mock('../_lib/secure-logger', () => ({
  createSecureLogger: () => ({ info: jest.fn(), warn: jest.fn(), error: (...args) => mockError(...args) }),
}));
// The real rate-limit module is loaded below: keep it on its in-memory store.
jest.mock('../_lib/redis-client', () => ({ createRedisClient: () => null }));
jest.mock('../_lib/cors', () => ({
  setInternalCors: jest.fn(),
  handlePreflight: jest.fn().mockReturnValue(false),
}));
jest.mock('../_lib/rate-limit', () => ({
  checkAndApplyRateLimit: jest.fn().mockResolvedValue(false),
  checkRateLimit: jest.fn().mockResolvedValue({ allowed: true }),
  getClientId: jest.fn().mockReturnValue('203.0.113.7'),
}));

const mockQuery = { eqCalls: [], gtCalls: [] };
jest.mock('../_lib/supabase', () => ({
  supabaseAdmin: {
    schema: () => ({
      from: () => {
        const chain = {
          select: () => chain,
          eq: (col, val) => { mockQuery.eqCalls.push([col, val]); return chain; },
          // O filtro de validade fica na consulta: a linha só volta se o banco a aprovar.
          gt: (col, val) => { mockQuery.gtCalls.push([col, val]); return chain; },
          maybeSingle: async () => {
            const linha = global.__linha;
            const aprovada = mockQuery.gtCalls.every(([col, val]) => linha && linha[col] != null && linha[col] > val);
            return { data: aprovada ? linha : null, error: null };
          },
        };
        return chain;
      },
    }),
  },
}));

const { checkAndApplyRateLimit, checkRateLimit } = require('../_lib/rate-limit');
const rateLimitReal = jest.requireActual('../_lib/rate-limit');
const dailyLimit = require('../_lib/demo-daily-limit');
const handler = require('../demo-voice-session');

const SECRET = 'segredo-das-ferramentas';
const FUTURO = new Date(Date.now() + 86400000).toISOString();
const PASSADO = new Date(Date.now() - 86400000).toISOString();

function chamar(query = { token: 'aaaaaaaa-1111-4111-8111-111111111111' }, method = 'GET') {
  const res = {
    statusCode: 200,
    body: undefined,
    status(c) { this.statusCode = c; return this; },
    json(b) { this.body = b; return this; },
    setHeader: jest.fn(),
  };
  return handler({ method, query, headers: {} }, res).then(() => res);
}

// Só o limite com esse nome recusa; os outros deixam passar.
function recusar(tipo, resultado) {
  checkRateLimit.mockImplementation(async (_id, t) => (t === tipo ? { allowed: false, ...resultado } : { allowed: true }));
}

beforeEach(() => {
  dailyLimit._reset(null);
  checkRateLimit.mockReset().mockResolvedValue({ allowed: true });
  process.env.ELEVENLABS_TEST_AGENT_ID = 'agent-teste';
  process.env.ELEVENLABS_TEST_TOOL_SECRET = SECRET;
  process.env.ELEVENLABS_API_KEY = 'xi-key';
  global.__linha = {
    id: 'd1', is_demo: true, demo_token: 'aaaaaaaa-1111-4111-8111-111111111111', demo_expires_at: FUTURO,
    restaurant_name: 'Cantina', agent_language: 'pt-BR',
  };
  mockQuery.eqCalls = [];
  mockQuery.gtCalls = [];
  global.fetch = jest.fn().mockResolvedValue({
    ok: true,
    json: async () => ({ signed_url: 'wss://signed' }),
  });
});

afterEach(() => {
  delete process.env.ELEVENLABS_TEST_AGENT_ID;
  delete process.env.ELEVENLABS_TEST_TOOL_SECRET;
  delete process.env.ELEVENLABS_API_KEY;
  delete global.fetch;
});

test('503 when the test agent is not configured', async () => {
  for (const nome of ['ELEVENLABS_TEST_AGENT_ID', 'ELEVENLABS_TEST_TOOL_SECRET']) {
    const guardado = process.env[nome];
    delete process.env[nome];
    const res = await chamar();
    expect(res.statusCode).toBe(503);
    expect(res.body).toEqual({ error: 'Voice test agent not configured', code: 'UNAVAILABLE' });
    expect(global.fetch).not.toHaveBeenCalled();
    process.env[nome] = guardado;
  }
});

test('404 for an unknown, expired or real-restaurant token', async () => {
  // Desconhecido ou restaurante real: a consulta (is_demo = true) não acha linha.
  global.__linha = null;
  const desconhecido = await chamar();
  expect(desconhecido.statusCode).toBe(404);
  expect(desconhecido.body).toEqual({ error: 'Demo not found', code: 'DEMO_NOT_FOUND' });
  expect(mockQuery.eqCalls).toEqual(expect.arrayContaining([['demo_token', 'aaaaaaaa-1111-4111-8111-111111111111'], ['is_demo', true]]));

  // Vencido.
  global.__linha = { id: 'd1', is_demo: true, demo_token: 'aaaaaaaa-1111-4111-8111-111111111111', demo_expires_at: PASSADO, restaurant_name: 'Cantina' };
  expect((await chamar()).statusCode).toBe(404);

  // Sem validade (null): não passa, porque o filtro está na consulta.
  global.__linha = { id: 'd1', is_demo: true, demo_token: 'aaaaaaaa-1111-4111-8111-111111111111', demo_expires_at: null, restaurant_name: 'Cantina' };
  expect((await chamar()).statusCode).toBe(404);
  expect(mockQuery.gtCalls.some(([col]) => col === 'demo_expires_at')).toBe(true);

  // Sem token.
  const semToken = await chamar({});
  expect(semToken.statusCode).toBe(404);
  expect(semToken.body.code).toBe('DEMO_NOT_FOUND');

  expect(global.fetch).not.toHaveBeenCalled();
});

test('returns signed url, prompt override and the secret token variable', async () => {
  const res = await chamar();
  expect(res.statusCode).toBe(200);
  expect(res.body.signed_url).toBe('wss://signed');
  expect(res.body.overrides.agent.prompt.prompt).toContain('Cantina');
  expect(res.body.overrides.agent.language).toBe('pt');
  expect(res.body.overrides.agent.firstMessage).toEqual(expect.any(String));
  expect(res.body.dynamic_variables).toEqual({ secret__test_token: 'aaaaaaaa-1111-4111-8111-111111111111' });
  // Documented spelling; include_conversation_id makes the signature single-use.
  expect(global.fetch.mock.calls[0][0]).toBe(
    'https://api.elevenlabs.io/v1/convai/conversation/get-signed-url?agent_id=agent-teste&include_conversation_id=true');
  expect(global.fetch.mock.calls[0][1].headers['xi-api-key']).toBe('xi-key');
});

test('never returns the restaurant id or the tool secret', async () => {
  const res = await chamar();
  const texto = JSON.stringify(res.body);
  expect(texto).not.toContain('d1"');
  expect(texto).not.toContain(SECRET);
  expect(res.body).not.toHaveProperty('restaurant_id');
});

test('uses the demo-voice rate limit and rejects other methods', async () => {
  await chamar();
  expect(checkAndApplyRateLimit).toHaveBeenCalledWith(expect.anything(), expect.anything(), 'demo-voice', { code: 'RATE_LIMIT' });
  expect((await chamar({ token: 'aaaaaaaa-1111-4111-8111-111111111111' }, 'POST')).statusCode).toBe(405);
});

test('11th call in a day for one token: 429 and no ElevenLabs fetch', async () => {
  for (let i = 0; i < 10; i++) expect((await chamar()).statusCode).toBe(200);
  expect(global.fetch).toHaveBeenCalledTimes(10);
  const res = await chamar();
  expect(res.statusCode).toBe(429);
  expect(res.body).toEqual({ error: 'Too Many Requests', message: expect.any(String), code: 'DEMO_LIMIT' });
  expect(global.fetch).toHaveBeenCalledTimes(10);
});

test('an unknown token does not consume the counter', async () => {
  global.__linha = null;
  for (let i = 0; i < 15; i++) expect((await chamar()).statusCode).toBe(404);
  global.__linha = { id: 'd1', is_demo: true, demo_token: 'aaaaaaaa-1111-4111-8111-111111111111', demo_expires_at: FUTURO, restaurant_name: 'Cantina', agent_language: 'pt-BR' };
  for (let i = 0; i < 10; i++) expect((await chamar()).statusCode).toBe(200);
});

test('another token has its own count', async () => {
  for (let i = 0; i < 10; i++) await chamar();
  expect((await chamar()).statusCode).toBe(429);
  expect((await chamar({ token: 'bbbbbbbb-2222-4222-8222-222222222222' })).statusCode).toBe(200);
});

test('the greeting names the restaurant in its language, not the seeded English line', async () => {
  global.__linha = { ...global.__linha, ai_config: { greeting_message: 'Thank you for calling! How may I assist you today?' } };
  const res = await chamar();
  expect(res.body.overrides.agent.firstMessage).toContain('Cantina');
  expect(res.body.overrides.agent.firstMessage).not.toMatch(/Thank you/);
});

test('a greeting the owner wrote still wins', async () => {
  global.__linha = { ...global.__linha, agent_greeting: 'Oi, aqui é a Cantina!' };
  const res = await chamar();
  expect(res.body.overrides.agent.firstMessage).toBe('Oi, aqui é a Cantina!');
});

test('a tool secret with a trailing line break still counts as configured', async () => {
  process.env.ELEVENLABS_TEST_TOOL_SECRET = `${SECRET}\n`;
  expect((await chamar()).statusCode).toBe(200);
});

test('the per-minute limit answers 429 RATE_LIMIT with the same body as before', async () => {
  checkAndApplyRateLimit.mockImplementation(rateLimitReal.checkAndApplyRateLimit);
  try {
    for (let i = 0; i < 3; i++) expect((await chamar()).statusCode).toBe(200);
    const res = await chamar();
    expect(res.statusCode).toBe(429);
    expect(res.body).toEqual({
      error: 'Too Many Requests', message: expect.any(String), retryAfter: expect.any(Number), code: 'RATE_LIMIT',
    });
  } finally {
    checkAndApplyRateLimit.mockReset().mockResolvedValue(false);
  }
});

test('the total daily cap is 100 calls in 24 hours', () => {
  expect(rateLimitReal.RATE_LIMITS.demo_voice_test_global).toEqual({
    windowMs: 24 * 60 * 60 * 1000, maxRequests: 100, message: expect.any(String),
  });
});

test('the total daily cap answers 503 GLOBAL_LIMIT and never calls ElevenLabs', async () => {
  checkRateLimit.mockClear();
  mockError.mockClear();
  recusar('demo_voice_test_global', { limit: 100, message: 'teto atingido' });
  const res = await chamar();
  expect(res.statusCode).toBe(503);
  expect(res.body).toEqual({ error: 'teto atingido', code: 'GLOBAL_LIMIT' });
  expect(checkRateLimit).toHaveBeenCalledWith('voice-test-global', 'demo_voice_test_global');
  expect(mockError).toHaveBeenCalledWith(expect.any(String), { limite: 100 });
  expect(global.fetch).not.toHaveBeenCalled();
});

test('the per-demo cap answers 429 DEMO_LIMIT and does not use up the total cap', async () => {
  for (let i = 0; i < 10; i++) await chamar();
  checkRateLimit.mockClear();
  const res = await chamar();
  expect(res.statusCode).toBe(429);
  expect(res.body.code).toBe('DEMO_LIMIT');
  expect(checkRateLimit).not.toHaveBeenCalledWith(expect.anything(), 'demo_voice_test_global');
});

test('the daily limit per IP is 10 calls in 24 hours', () => {
  expect(rateLimitReal.RATE_LIMITS.demo_voice_test_ip).toEqual({
    windowMs: 24 * 60 * 60 * 1000, maxRequests: 10, message: expect.any(String),
  });
});

test('an IP over its limit answers 429 IP_LIMIT and uses up neither the demo cap nor the total cap', async () => {
  checkRateLimit.mockClear();
  recusar('demo_voice_test_ip', { limit: 10, message: 'limite do ip' });
  for (let i = 0; i < 12; i++) {
    const res = await chamar();
    expect(res.statusCode).toBe(429);
    expect(res.body).toEqual({ error: 'Too Many Requests', message: 'limite do ip', code: 'IP_LIMIT' });
  }
  expect(checkRateLimit).toHaveBeenCalledWith('203.0.113.7', 'demo_voice_test_ip');
  expect(checkRateLimit).not.toHaveBeenCalledWith(expect.anything(), 'demo_voice_test_global');
  expect(global.fetch).not.toHaveBeenCalled();

  checkRateLimit.mockReset().mockResolvedValue({ allowed: true });
  for (let i = 0; i < 10; i++) expect((await chamar()).statusCode).toBe(200);
});

test('an unknown token does not use up the limit of the IP', async () => {
  checkRateLimit.mockClear();
  global.__linha = null;
  expect((await chamar()).statusCode).toBe(404);
  expect(checkRateLimit).not.toHaveBeenCalled();
});

test('an agent id with a trailing line break is trimmed', async () => {
  process.env.ELEVENLABS_TEST_AGENT_ID = ' agent-teste\n';
  expect((await chamar()).statusCode).toBe(200);
  expect(global.fetch.mock.calls[0][0]).toContain('agent_id=agent-teste&');
});

test('an ElevenLabs refusal answers 502 UNAVAILABLE', async () => {
  global.fetch = jest.fn().mockResolvedValue({ ok: false, status: 500 });
  const res = await chamar();
  expect(res.statusCode).toBe(502);
  expect(res.body).toEqual({ error: 'Failed to get signed URL from ElevenLabs', code: 'UNAVAILABLE' });
});
