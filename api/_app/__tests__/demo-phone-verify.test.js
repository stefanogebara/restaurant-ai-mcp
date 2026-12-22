'use strict';

let mockResult;
let mockUpdateResult;
const mockCalls = [];
const mockWarn = jest.fn();

jest.mock('../_lib/supabase', () => ({
  supabaseAdmin: {
    schema: () => ({
      from: () => ({
        select: () => {
          const chain = { eq: () => chain, maybeSingle: async () => mockResult };
          return chain;
        },
        update: (values) => {
          const call = { values, filters: [] };
          mockCalls.push(call);
          const chain = {
            eq: (k, v) => { call.filters.push(['eq', k, v]); return chain; },
            is: (k, v) => { call.filters.push(['is', k, v]); return chain; },
            select: async () => mockUpdateResult,
          };
          return chain;
        },
      }),
    }),
  },
}));
jest.mock('../_lib/secure-logger', () => ({
  createSecureLogger: () => ({ warn: mockWarn, info: jest.fn(), error: jest.fn() }),
}));

const { verifyTestPhoneOnReply, _resetCache } = require('../_lib/test-mode');

const demo = (phone, verifiedAt = null, code = '4821') => ({
  data: { is_demo: true, demo_test_phone: phone, demo_test_phone_verified_at: verifiedAt, demo_test_code: code },
  error: null,
});
const PHONE = '5511999002121';
const reply = (text, sender = PHONE, id = 'demo-1') => verifyTestPhoneOnReply(id, sender, text);

beforeEach(() => {
  _resetCache();
  mockCalls.length = 0;
  mockWarn.mockClear();
  mockResult = demo(PHONE);
  mockUpdateResult = { data: [{ id: 'demo-1' }], error: null };
});

test('" 48 21 " from the stored phone verifies once, clearing the code', async () => {
  expect(await reply(' 48 21 ', '+55 11 99900-2121')).toBe('verified');
  expect(mockCalls).toHaveLength(1);
  expect(mockCalls[0].values).toEqual({ demo_test_phone_verified_at: expect.any(String), demo_test_code: null });
  expect(mockCalls[0].filters).toEqual([
    ['eq', 'id', 'demo-1'],
    ['eq', 'is_demo', true],
    ['eq', 'demo_test_phone', PHONE],
    ['eq', 'demo_test_code', '4821'],
    ['is', 'demo_test_phone_verified_at', null],
  ]);
});

test('the same number without the ninth digit verifies', async () => {
  expect(await reply('4821', '551199002121')).toBe('verified');
});

test.each(['quem é?', 'minha reserva é 4821', '4821.', '48210', '482', '', undefined, null])(
  'a reply that is not the code does not verify: %p', async (text) => {
    expect(await reply(text)).toBe('not_a_code');
    expect(mockCalls).toHaveLength(0);
  });

test('another four digits do not verify', async () => {
  expect(await reply('1111')).toBe('not_a_code');
  expect(mockCalls).toHaveLength(0);
});

test('the code from another phone does not verify', async () => {
  expect(await reply('4821', '5511888001111')).toBe('not_a_code');
  expect(mockCalls).toHaveLength(0);
});

test('a phone verified before this change stays verified and writes nothing', async () => {
  mockResult = demo(PHONE, '2026-12-20T10:00:00Z', null);
  expect(await reply('4821')).toBe('not_a_code');
  expect(mockCalls).toHaveLength(0);
});

test.each([[null], [PHONE]])('nothing to match (stored phone %p, no code): no write', async (phone) => {
  mockResult = demo(phone, null, null);
  expect(await reply('4821')).toBe('not_a_code');
  expect(mockCalls).toHaveLength(0);
});

test('a real restaurant is untouched', async () => {
  mockResult = { ...demo(PHONE), data: { ...demo(PHONE).data, is_demo: false } };
  expect(await reply('4821', PHONE, 'real-1')).toBe('not_a_code');
  expect(mockCalls).toHaveLength(0);
});

test('the row changed in between: the conditional update matches no row', async () => {
  mockUpdateResult = { data: [], error: null };
  expect(await reply('4821')).toBe('not_a_code');
});

test('a database failure is swallowed with one warning, no phone and no code', async () => {
  mockUpdateResult = { data: null, error: { message: 'boom' } };
  expect(await reply('4821')).toBe('not_a_code');
  expect(mockWarn).toHaveBeenCalledTimes(1);
  expect(JSON.stringify(mockWarn.mock.calls)).not.toMatch(/5511999002121|4821/);
});

test.each([[undefined, PHONE], ['demo-1', ''], ['demo-1', undefined]])(
  'missing input (%p, %p) does nothing', async (id, sender) => {
    expect(await verifyTestPhoneOnReply(id, sender, '4821')).toBe('not_a_code');
    expect(mockCalls).toHaveLength(0);
  });
