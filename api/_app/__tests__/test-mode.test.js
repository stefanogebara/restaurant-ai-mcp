'use strict';

let mockResult;
const mockSelect = jest.fn();
const mockWarn = jest.fn();

jest.mock('../_lib/supabase', () => ({
  supabaseAdmin: {
    schema: () => ({
      from: () => ({
        select: (cols) => {
          mockSelect(cols);
          const chain = { eq: () => chain, maybeSingle: async () => mockResult };
          return chain;
        },
      }),
    }),
  },
}));
jest.mock('../_lib/secure-logger', () => ({
  createSecureLogger: () => ({ warn: mockWarn, info: jest.fn(), error: jest.fn() }),
}));

const {
  isTestRestaurant, peekTestRestaurant, noteTestRestaurant, samePhone, guestSendAllowed, guestEmailAllowed, guestEmailDecision,
  placeholderPhone, forgetTestRestaurant, _resetCache,
} = require('../_lib/test-mode');

const REAL = { data: { is_demo: false }, error: null };
const row = (phone, verifiedAt) => ({
  data: { is_demo: true, demo_test_phone: phone, demo_test_phone_verified_at: verifiedAt },
  error: null,
});

beforeEach(() => { _resetCache(); mockSelect.mockClear(); mockWarn.mockClear(); });

test('real restaurant: every send is allowed', async () => {
  mockResult = REAL;
  expect(await guestSendAllowed('r1', '+5511999002121')).toEqual({ allowed: true });
});

test('unknown restaurant counts as real', async () => {
  mockResult = { data: null, error: null };
  expect(await isTestRestaurant('nope')).toBe(false);
});

test('test restaurant, no verified phone: nothing is allowed', async () => {
  mockResult = row(null, null);
  expect(await guestSendAllowed('r1', '+5511999002121')).toEqual({ allowed: false, reason: 'test_mode' });
});

test('test restaurant: only the verified phone is allowed', async () => {
  mockResult = row('+5511999002121', '2026-12-20T10:00:00Z');
  expect((await guestSendAllowed('r1', '5511999002121')).allowed).toBe(true);
  expect((await guestSendAllowed('r1', '+5511888001111')).allowed).toBe(false);
});

test('typed but unverified phone is NOT allowed', async () => {
  mockResult = row('+5511999002121', null);
  expect(await guestSendAllowed('r1', '+5511999002121')).toEqual({ allowed: false, reason: 'test_mode' });
});

test.each([
  ['+5511999002121', '5511999002121'],
  ['+55 11 99900-2121', '+551199002121'],
])('samePhone treats %s and %s as one phone', (a, b) => {
  expect(samePhone(a, b)).toBe(true);
});

test('samePhone: different, empty and non-string input are never equal', () => {
  expect(samePhone('+5511999002121', '+5511999002122')).toBe(false);
  expect(samePhone('', '')).toBe(false);
  expect(samePhone(null, null)).toBe(false);
  expect(samePhone(undefined, '+5511999002121')).toBe(false);
  expect(samePhone(5511999002121, '5511999002121')).toBe(false);
});

test('placeholderPhone is stable per token, differs between tokens, matches /^\\+5500\\d{9}$/', () => {
  const a = placeholderPhone('token-a');
  expect(a).toMatch(/^\+5500\d{9}$/);
  expect(placeholderPhone('token-a')).toBe(a);
  expect(placeholderPhone('token-b')).not.toBe(a);
});

test('guest e-mail is never allowed in test mode', async () => {
  mockResult = row(null, null);
  expect(await guestEmailAllowed('r1')).toBe(false);
  _resetCache();
  mockResult = REAL;
  expect(await guestEmailAllowed('r1')).toBe(true);
});

test('isTestRestaurant caches the answer for 60 s', async () => {
  mockResult = REAL;
  await isTestRestaurant('r1');
  await isTestRestaurant('r1');
  expect(mockSelect).toHaveBeenCalledTimes(1);
});

test.each([undefined, null, '', 42])('missing or invalid restaurant id %p fails closed', async (id) => {
  mockResult = REAL;
  expect(await guestSendAllowed(id, '+5511999002121')).toEqual({ allowed: false, reason: 'unknown' });
  expect(await guestEmailAllowed(id)).toBe(false);
  expect(await isTestRestaurant(id)).toBe(false);
  expect(mockSelect).not.toHaveBeenCalled();
});

describe('database error', () => {
  const FAIL = { data: null, error: { message: 'boom' } };

  test('isTestRestaurant throws and does not cache the failure', async () => {
    mockResult = FAIL;
    await expect(isTestRestaurant('r1')).rejects.toThrow();
    mockResult = REAL;
    expect(await isTestRestaurant('r1')).toBe(false);
  });

  test('guestSendAllowed blocks with reason unknown and logs one warning without the phone', async () => {
    mockResult = FAIL;
    expect(await guestSendAllowed('r1', '+5511999002121')).toEqual({ allowed: false, reason: 'unknown' });
    expect(mockWarn).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(mockWarn.mock.calls)).not.toMatch(/5511999002121/);
  });

  test('guestEmailAllowed blocks and logs one warning', async () => {
    mockResult = FAIL;
    expect(await guestEmailAllowed('r1')).toBe(false);
    expect(mockWarn).toHaveBeenCalledTimes(1);
  });
});

describe('peekTestRestaurant', () => {
  afterEach(() => jest.useRealTimers());

  test('cold cache and missing id return undefined', () => {
    expect(peekTestRestaurant('r1')).toBeUndefined();
    expect(peekTestRestaurant(undefined)).toBeUndefined();
    expect(peekTestRestaurant(123)).toBeUndefined();
  });

  test('after isTestRestaurant returns the cached value', async () => {
    mockResult = row('+5511999002121', null);
    await isTestRestaurant('r1');
    expect(peekTestRestaurant('r1')).toBe(true);
    mockResult = REAL;
    await isTestRestaurant('r2');
    expect(peekTestRestaurant('r2')).toBe(false);
  });

  test('after expiry returns undefined', async () => {
    jest.useFakeTimers();
    mockResult = REAL;
    await isTestRestaurant('r1');
    jest.advanceTimersByTime(61 * 1000);
    expect(peekTestRestaurant('r1')).toBeUndefined();
  });
});

test('guestEmailDecision tells a test restaurant from a failed check', async () => {
  mockResult = row(null, null);
  expect(await guestEmailDecision('r1')).toEqual({ allowed: false, reason: 'test_mode' });
  _resetCache();
  mockResult = REAL;
  expect(await guestEmailDecision('r1')).toEqual({ allowed: true });
  _resetCache();
  mockResult = { data: null, error: { message: 'down' } };
  expect(await guestEmailDecision('r1')).toEqual({ allowed: false, reason: 'unknown' });
  expect(await guestEmailDecision('')).toEqual({ allowed: false, reason: 'unknown' });
});

describe('noteTestRestaurant', () => {
  afterEach(() => jest.useRealTimers());

  test('seeds the cache as a test restaurant, with no database read', async () => {
    noteTestRestaurant('x');
    expect(peekTestRestaurant('x')).toBe(true);
    expect(await isTestRestaurant('x')).toBe(true);
    expect(mockSelect).not.toHaveBeenCalled();
  });

  test('the entry expires after the 5 s of a test answer', () => {
    jest.useFakeTimers();
    noteTestRestaurant('x');
    jest.advanceTimersByTime(4 * 1000);
    expect(peekTestRestaurant('x')).toBe(true);
    jest.advanceTimersByTime(2 * 1000);
    expect(peekTestRestaurant('x')).toBeUndefined();
  });

  test('ignores a missing or non-string id', () => {
    noteTestRestaurant(undefined);
    noteTestRestaurant(null);
    noteTestRestaurant(123);
    noteTestRestaurant('');
    expect(peekTestRestaurant('undefined')).toBeUndefined();
    expect(peekTestRestaurant('123')).toBeUndefined();
    expect(peekTestRestaurant('')).toBeUndefined();
  });
});

test('a phone verified before the codes existed still receives: verification does not depend on a code', async () => {
  mockResult = row('5511999002121', '2026-12-20T10:00:00Z'); // no demo_test_code on the row
  expect(await guestSendAllowed('r1', '+55 11 99900-2121')).toEqual({ allowed: true });
});

describe('how long an answer is trusted', () => {
  let now;
  beforeEach(() => { now = 1_000_000; jest.spyOn(Date, 'now').mockImplementation(() => now); });
  afterEach(() => jest.restoreAllMocks());

  test('a cached "is a test" answer lives 5 seconds, "is real" 60 seconds', async () => {
    for (const [data, life] of [[row(null, null), 5000], [REAL, 60000]]) {
      _resetCache();
      mockResult = data;
      const answer = await isTestRestaurant('r1');
      mockSelect.mockClear();
      now += life - 1;
      expect(await isTestRestaurant('r1')).toBe(answer);
      expect(peekTestRestaurant('r1')).toBe(answer);
      expect(mockSelect).not.toHaveBeenCalled();
      now += 1;
      expect(peekTestRestaurant('r1')).toBeUndefined();
      await isTestRestaurant('r1');
      expect(mockSelect).toHaveBeenCalledTimes(1);
    }
  });

  test('{ fresh: true } skips the cache, renews it, and throws when the database cannot answer', async () => {
    noteTestRestaurant('r1');
    mockResult = REAL;
    expect(await isTestRestaurant('r1')).toBe(true);
    expect(await isTestRestaurant('r1', { fresh: true })).toBe(false);
    expect(peekTestRestaurant('r1')).toBe(false);
    mockResult = { data: null, error: { message: 'down' } };
    await expect(isTestRestaurant('r1', { fresh: true })).rejects.toThrow();
  });

  test('forgetTestRestaurant clears one restaurant only', () => {
    noteTestRestaurant('r1');
    noteTestRestaurant('r2');
    forgetTestRestaurant('r1');
    expect(peekTestRestaurant('r1')).toBeUndefined();
    expect(peekTestRestaurant('r2')).toBe(true);
  });
});
