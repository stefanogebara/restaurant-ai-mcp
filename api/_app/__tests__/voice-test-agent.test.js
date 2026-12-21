'use strict';

/**
 * Agente de teste compartilhado: autenticação por segredo próprio e
 * resolução do restaurante só pelo token de um restaurante de TESTE.
 */

const mockQuery = { eq: [], gt: [], row: null, error: null };
jest.mock('../_lib/supabase', () => ({
  supabaseAdmin: {
    schema: () => ({
      from: () => {
        const chain = {
          select: () => chain,
          eq: (col, val) => { mockQuery.eq.push([col, val]); return chain; },
          gt: (col, val) => { mockQuery.gt.push([col, val]); return chain; },
          maybeSingle: async () => {
            const row = mockQuery.row;
            const eqOk = mockQuery.eq.every(([col, val]) => row && row[col] === val);
            const gtOk = mockQuery.gt.every(([col, val]) => row && row[col] != null && row[col] > val);
            return { data: eqOk && gtOk ? { id: row.id } : null, error: mockQuery.error };
          },
        };
        return chain;
      },
    }),
  },
}));
const mockGetRestaurantById = jest.fn();
jest.mock('../_lib/restaurant-loader', () => ({ getRestaurantById: (...a) => mockGetRestaurantById(...a) }));

const { isTestAgentAuth, resolveTestRestaurant } = require('../_lib/voice-test-agent');

const SECRET = 't'.repeat(40);
const FUTURO = new Date(Date.now() + 86400000).toISOString();
const PASSADO = new Date(Date.now() - 86400000).toISOString();
const reqWith = (headers) => ({ headers });

beforeEach(() => {
  for (const k of ['ELEVENLABS_TEST_TOOL_SECRET', 'CRON_SECRET', 'ELEVENLABS_WEBHOOK_SECRET', 'ELEVENLABS_SHARED_TOOL_SECRET']) delete process.env[k];
  mockQuery.eq = []; mockQuery.gt = []; mockQuery.error = null;
  mockQuery.row = { id: 'demo-1', is_demo: true, demo_token: 'aaaaaaaa-1111-4111-8111-111111111111', demo_expires_at: FUTURO };
  mockGetRestaurantById.mockReset().mockImplementation(async id => ({ id, is_demo: true, restaurant_name: 'Cantina' }));
});

describe('isTestAgentAuth', () => {
  test('no secret configured → never authenticates', () => {
    expect(isTestAgentAuth(reqWith({ authorization: 'Bearer ' }))).toBe(false);
    expect(isTestAgentAuth(reqWith({ authorization: 'Bearer undefined' }))).toBe(false);
    expect(isTestAgentAuth(reqWith({}))).toBe(false);
  });

  test('a secret shorter than 32 characters never authenticates', () => {
    process.env.ELEVENLABS_TEST_TOOL_SECRET = 'curto';
    expect(isTestAgentAuth(reqWith({ authorization: 'Bearer curto' }))).toBe(false);
  });

  test('a secret equal to another configured secret → never authenticates', () => {
    for (const other of ['CRON_SECRET', 'ELEVENLABS_WEBHOOK_SECRET', 'ELEVENLABS_SHARED_TOOL_SECRET']) {
      process.env.ELEVENLABS_TEST_TOOL_SECRET = SECRET;
      process.env[other] = SECRET;
      expect(isTestAgentAuth(reqWith({ authorization: `Bearer ${SECRET}` }))).toBe(false);
      delete process.env[other];
    }
  });

  test('a secret pasted with a trailing line break still authenticates with the trimmed value', () => {
    process.env.ELEVENLABS_TEST_TOOL_SECRET = `${SECRET}\n`;
    expect(isTestAgentAuth(reqWith({ authorization: `Bearer ${SECRET}` }))).toBe(true);
  });

  test('the right Bearer authenticates; a wrong one does not', () => {
    process.env.ELEVENLABS_TEST_TOOL_SECRET = SECRET;
    expect(isTestAgentAuth(reqWith({ authorization: `Bearer ${SECRET}` }))).toBe(true);
    expect(isTestAgentAuth(reqWith({ authorization: `Bearer ${'x'.repeat(40)}` }))).toBe(false);
    expect(isTestAgentAuth(reqWith({ authorization: SECRET }))).toBe(false);
  });
});

describe('resolveTestRestaurant', () => {
  test('valid secret + token of a test restaurant → resolves that restaurant', async () => {
    const r = await resolveTestRestaurant(reqWith({ 'x-test-token': 'aaaaaaaa-1111-4111-8111-111111111111' }));
    expect(r.id).toBe('demo-1');
    expect(mockQuery.eq).toEqual(expect.arrayContaining([['demo_token', 'aaaaaaaa-1111-4111-8111-111111111111'], ['is_demo', true]]));
    expect(mockQuery.gt[0][0]).toBe('demo_expires_at');
  });

  test('token of a REAL restaurant (is_demo false) → throws', async () => {
    mockQuery.row = { id: 'real-1', is_demo: false, demo_token: 'aaaaaaaa-1111-4111-8111-111111111111', demo_expires_at: FUTURO };
    await expect(resolveTestRestaurant(reqWith({ 'x-test-token': 'aaaaaaaa-1111-4111-8111-111111111111' }))).rejects.toThrow('Test restaurant not found');
    expect(mockGetRestaurantById).not.toHaveBeenCalled();
  });

  test('a loaded row that is not a demo → throws', async () => {
    mockGetRestaurantById.mockResolvedValue({ id: 'demo-1', is_demo: false });
    await expect(resolveTestRestaurant(reqWith({ 'x-test-token': 'aaaaaaaa-1111-4111-8111-111111111111' }))).rejects.toThrow('Test restaurant not found');
  });

  test('expired or null-expiry test restaurant → throws', async () => {
    mockQuery.row.demo_expires_at = PASSADO;
    await expect(resolveTestRestaurant(reqWith({ 'x-test-token': 'aaaaaaaa-1111-4111-8111-111111111111' }))).rejects.toThrow('Test restaurant not found');
    mockQuery.row.demo_expires_at = null;
    await expect(resolveTestRestaurant(reqWith({ 'x-test-token': 'aaaaaaaa-1111-4111-8111-111111111111' }))).rejects.toThrow('Test restaurant not found');
  });

  test('missing, non-string, oversized or unknown token → throws', async () => {
    await expect(resolveTestRestaurant(reqWith({}))).rejects.toThrow('Test restaurant not found');
    await expect(resolveTestRestaurant(reqWith({ 'x-test-token': ['aaaaaaaa-1111-4111-8111-111111111111'] }))).rejects.toThrow('Test restaurant not found');
    await expect(resolveTestRestaurant(reqWith({ 'x-test-token': 'x'.repeat(201) }))).rejects.toThrow('Test restaurant not found');
    await expect(resolveTestRestaurant(reqWith({ 'x-test-token': 'bbbbbbbb-2222-4222-8222-222222222222' }))).rejects.toThrow('Test restaurant not found');
  });

  test('a database error is not turned into "not found"', async () => {
    mockQuery.error = new Error('db down');
    await expect(resolveTestRestaurant(reqWith({ 'x-test-token': 'aaaaaaaa-1111-4111-8111-111111111111' }))).rejects.toThrow('db down');
  });
});
