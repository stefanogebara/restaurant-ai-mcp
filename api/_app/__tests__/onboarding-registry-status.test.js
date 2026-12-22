'use strict';

/** The WhatsApp step is ok only with an ACTIVE registry row, and the step repairs what a test left behind. */

const mockDb = {};
const mockTable = (name) => {
  const filters = [];
  let op = 'read';
  const run = () => {
    if (mockDb.fail === `${name}:${op}`) return { data: null, error: { message: 'down' } };
    if (op === 'delete') mockDb.beforeDelete?.();
    const hit = mockDb[name].filter((row) => filters.every((f) => f(row)));
    if (op === 'delete') mockDb[name] = mockDb[name].filter((row) => !hit.includes(row));
    return { data: hit, error: null };
  };
  const q = {
    select: () => q, order: () => q, limit: () => q, delete: () => { op = 'delete'; return q; },
    eq: (k, v) => { filters.push((row) => row[k] === v); return q; },
    is: (k, v) => { filters.push((row) => (row[k] ?? null) === v); return q; },
    maybeSingle: async () => { const r = run(); return { ...r, data: r.data?.[0] ?? null }; },
    then: (ok, no) => Promise.resolve(run()).then(ok, no),
  };
  return q;
};
// apply_onboarding_database_step: ON CONFLICT DO NOTHING, and the journal says ok either way.
const mockRpc = jest.fn(async (_name, { p_restaurant_id: id, p_step: step }) => {
  if (step === 'whatsapp_registry' && !mockDb.restaurant_registry.some((row) => row.id === id)) {
    mockDb.restaurant_registry.push({ id, is_active: true, customer_email: 'casa@example.test' });
  }
  mockDb.onboarding_setup_steps.find((row) => row.step === step).state = 'ok';
  return { data: { status: 'ok' }, error: null };
});
jest.mock('../_lib/supabase', () => ({ supabaseAdmin: { from: (name) => mockTable(name), rpc: (...a) => mockRpc(...a) } }));
jest.mock('../_lib/secure-logger', () => ({ createSecureLogger: () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn() }) }));
jest.mock('../_services/elevenlabsAgentService', () => ({ createAgent: jest.fn() }));
jest.mock('../_lib/elevenlabs-knowledge-base', () => ({}));

const { getSetupStatus, runSetupStep } = require('../_services/onboardingRecovery');
const config = { id: 'casa', restaurant_name: 'Casa', is_active: true, is_demo: false, voice_engine: 'openai_realtime' };
const step = async () => (await getSetupStatus(config)).steps.whatsapp_registry;
const LEFTOVER = { id: 'casa', restaurant_name: 'Demo', is_active: false, whatsapp_phone_number_id: null };

beforeEach(() => {
  mockRpc.mockClear();
  Object.assign(mockDb, {
    fail: null, beforeDelete: null, tables: [], subscriptions: [{ id: 's', restaurant_id: 'casa', price_id: 'free' }], restaurant_registry: [],
    onboarding_setup_steps: ['whatsapp_registry', 'voice_agent', 'knowledge_base', 'subscription'].map((name) => ({ restaurant_id: 'casa', step: name, state: 'ok' })),
  });
});

test('an active row: ok', async () => {
  mockDb.restaurant_registry = [{ ...LEFTOVER, is_active: true }];
  expect(await step()).toEqual({ status: 'ok', retry: false });
});

test.each([['inactive', [LEFTOVER]], ['missing', []]])('row %s, with a journal that says ok: failed, needs recovery, and the step repairs it', async (_name, rows) => {
  mockDb.restaurant_registry = rows;
  expect(await step()).toEqual({ status: 'failed', retry: true });
  expect((await getSetupStatus(config)).needs_recovery).toBe(true);
  expect(await runSetupStep(config, 'whatsapp_registry')).toEqual({ status: 'ok' });
  expect(mockDb.restaurant_registry).toEqual([{ id: 'casa', is_active: true, customer_email: 'casa@example.test' }]);
  expect(await step()).toEqual({ status: 'ok', retry: false });
});

test('a step that is still pending keeps its own state', async () => {
  mockDb.onboarding_setup_steps[0].state = 'pending';
  expect(await step()).toEqual({ status: 'pending', retry: true });
});

// The database step always writes a plan; the WhatsApp test never does.
test('an inactive row with a plan was turned off by support: not deleted, and the step says failed', async () => {
  const off = { ...LEFTOVER, plan_name: 'growth' };
  mockDb.restaurant_registry = [off];
  expect(await runSetupStep(config, 'whatsapp_registry')).toEqual({ status: 'failed' });
  expect(mockDb.restaurant_registry).toEqual([off]);
  expect(mockRpc).not.toHaveBeenCalled();
});

test('the row gets a plan between the read and the delete: the delete does not match it', async () => {
  mockDb.restaurant_registry = [{ ...LEFTOVER }];
  mockDb.beforeDelete = () => { mockDb.restaurant_registry[0].plan_name = 'growth'; };
  await runSetupStep(config, 'whatsapp_registry');
  expect(mockDb.restaurant_registry).toEqual([{ ...LEFTOVER, plan_name: 'growth' }]);
});

test('an active row, and one with its own WhatsApp number, are never deleted', async () => {
  mockDb.restaurant_registry = [{ ...LEFTOVER, is_active: true }];
  expect(await runSetupStep(config, 'whatsapp_registry')).toEqual({ status: 'ok' });
  expect(mockDb.restaurant_registry[0].restaurant_name).toBe('Demo');
  mockDb.restaurant_registry = [{ ...LEFTOVER, whatsapp_phone_number_id: '111' }];
  expect(await runSetupStep(config, 'whatsapp_registry')).toEqual({ status: 'failed' });
  expect(mockDb.restaurant_registry).toEqual([{ ...LEFTOVER, whatsapp_phone_number_id: '111' }]);
});

test.each(['restaurant_registry:read', 'restaurant_registry:delete'])('%s fails: the step says failed, not ok', async (fail) => {
  mockDb.restaurant_registry = [LEFTOVER];
  mockDb.fail = fail;
  expect(await runSetupStep(config, 'whatsapp_registry')).toEqual({ status: 'failed' });
});

test('the subscription step does not touch the registry', async () => {
  mockDb.restaurant_registry = [LEFTOVER];
  await runSetupStep(config, 'subscription');
  expect(mockDb.restaurant_registry).toEqual([LEFTOVER]);
});
