'use strict';

const mockWarn = jest.fn();
jest.mock('../_lib/secure-logger', () => ({
  createSecureLogger: () => ({ info: jest.fn(), warn: (...a) => mockWarn(...a), error: jest.fn() }),
}));
jest.mock('../_lib/redis-client', () => ({ createRedisClient: jest.fn().mockReturnValue(null) }));

const { withinDailyLimit, _reset } = require('../_lib/demo-daily-limit');

beforeEach(() => { _reset(null); mockWarn.mockClear(); });

test('counts per token up to the maximum, in memory', async () => {
  for (let i = 0; i < 3; i++) expect(await withinDailyLimit('voice', 'tok', 3)).toBe(true);
  expect(await withinDailyLimit('voice', 'tok', 3)).toBe(false);
  expect(await withinDailyLimit('voice', 'outro', 3)).toBe(true);
});

test('two kinds never share a count', async () => {
  for (let i = 0; i < 3; i++) await withinDailyLimit('voice', 'tok', 3);
  expect(await withinDailyLimit('voice', 'tok', 3)).toBe(false);
  expect(await withinDailyLimit('web-chat', 'tok', 3)).toBe(true);
});

test('Redis: key = kind + SHA-256 of the token, TTL set first, never the token itself', async () => {
  const fake = { set: jest.fn().mockResolvedValue('OK'), incr: jest.fn().mockResolvedValue(1) };
  _reset(fake);
  expect(await withinDailyLimit('voice', 'tok', 10)).toBe(true);
  const key = fake.incr.mock.calls[0][0];
  expect(key).toMatch(/^demo-voice:day:[0-9a-f]{64}$/);
  expect(key).not.toContain('tok');
  expect(fake.set).toHaveBeenCalledWith(key, 0, { nx: true, ex: 86400 });
  fake.incr.mockResolvedValue(11);
  expect(await withinDailyLimit('voice', 'tok', 10)).toBe(false);
});

test('a Redis error lets the call pass with one warning', async () => {
  const fake = { set: jest.fn().mockResolvedValue('OK'), incr: jest.fn().mockRejectedValue(new Error('down')) };
  _reset(fake);
  expect(await withinDailyLimit('voice', 'tok', 10)).toBe(true);
  expect(mockWarn).toHaveBeenCalledTimes(1);
});
