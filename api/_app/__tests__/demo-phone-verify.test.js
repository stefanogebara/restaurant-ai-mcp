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

const demo = (phone, verifiedAt = null) => ({
  data: { is_demo: true, demo_test_phone: phone, demo_test_phone_verified_at: verifiedAt }, error: null,
});

beforeEach(() => {
  _resetCache();
  mockCalls.length = 0;
  mockWarn.mockClear();
  mockUpdateResult = { data: [{ id: 'demo-1' }], error: null };
});

test('a reply from the stored phone verifies it with a conditional update', async () => {
  mockResult = demo('5511999002121');
  expect(await verifyTestPhoneOnReply('demo-1', '+55 11 99900-2121')).toBe(true);
  expect(mockCalls).toHaveLength(1);
  expect(mockCalls[0].values.demo_test_phone_verified_at).toEqual(expect.any(String));
  expect(mockCalls[0].filters).toEqual([
    ['eq', 'id', 'demo-1'],
    ['eq', 'is_demo', true],
    ['eq', 'demo_test_phone', '5511999002121'],
    ['is', 'demo_test_phone_verified_at', null],
  ]);
});

test('ninth-digit tolerant: the sender without the 9 still matches', async () => {
  mockResult = demo('5511999002121');
  expect(await verifyTestPhoneOnReply('demo-1', '551199002121')).toBe(true);
});

test('a different sender does not verify anything', async () => {
  mockResult = demo('5511999002121');
  expect(await verifyTestPhoneOnReply('demo-1', '5511888001111')).toBe(false);
  expect(mockCalls).toHaveLength(0);
});

test('already verified: no second write', async () => {
  mockResult = demo('5511999002121', '2026-12-20T10:00:00Z');
  expect(await verifyTestPhoneOnReply('demo-1', '5511999002121')).toBe(false);
  expect(mockCalls).toHaveLength(0);
});

test('typed number never verifies: no stored phone, no write', async () => {
  mockResult = demo(null);
  expect(await verifyTestPhoneOnReply('demo-1', '5511999002121')).toBe(false);
  expect(mockCalls).toHaveLength(0);
});

test('a real (non-demo) restaurant never writes', async () => {
  mockResult = { data: { is_demo: false, demo_test_phone: '5511999002121', demo_test_phone_verified_at: null }, error: null };
  expect(await verifyTestPhoneOnReply('real-1', '5511999002121')).toBe(false);
  expect(mockCalls).toHaveLength(0);
});

test('the phone was replaced in between: the conditional update matches no row', async () => {
  mockResult = demo('5511999002121');
  mockUpdateResult = { data: [], error: null };
  expect(await verifyTestPhoneOnReply('demo-1', '5511999002121')).toBe(false);
});

test('a database failure is swallowed with one warning and no phone', async () => {
  mockResult = demo('5511999002121');
  mockUpdateResult = { data: null, error: { message: 'boom' } };
  expect(await verifyTestPhoneOnReply('demo-1', '5511999002121')).toBe(false);
  expect(mockWarn).toHaveBeenCalledTimes(1);
  expect(JSON.stringify(mockWarn.mock.calls)).not.toMatch(/5511999002121/);
});

test.each([[undefined, '5511999002121'], ['demo-1', ''], ['demo-1', undefined]])(
  'missing input (%p, %p) does nothing', async (id, sender) => {
    mockResult = demo('5511999002121');
    expect(await verifyTestPhoneOnReply(id, sender)).toBe(false);
    expect(mockCalls).toHaveLength(0);
  });
