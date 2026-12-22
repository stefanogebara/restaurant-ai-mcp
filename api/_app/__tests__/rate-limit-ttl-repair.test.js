'use strict';

/**
 * Uma chave sem validade contaria para sempre: a chave global da voz então
 * recusaria todos os visitantes. O TTL já é lido a cada pedido e conserta isso.
 */
const mockRedis = { incr: jest.fn(), expire: jest.fn(), ttl: jest.fn() };
jest.mock('../_lib/redis-client', () => ({ createRedisClient: () => mockRedis }));
jest.mock('../_lib/secure-logger', () => ({ createSecureLogger: () => ({ info() {}, warn() {}, error() {} }) }));

const { checkRateLimit } = require('../_lib/rate-limit');
const DAY = 24 * 60 * 60;
const TYPE = 'demo_voice_test_global';

let count;
let ttl;
beforeEach(() => {
  count = 0;
  ttl = -1;
  mockRedis.incr.mockReset().mockImplementation(async () => ++count);
  mockRedis.expire.mockReset().mockImplementation(async (_key, seconds) => { ttl = seconds; return 1; });
  mockRedis.ttl.mockReset().mockImplementation(async () => ttl);
});

test('EXPIRE fails on the first request and a later request sets the expiry', async () => {
  mockRedis.expire.mockRejectedValueOnce(new Error('timeout'));
  await checkRateLimit('voz', TYPE);
  expect(ttl).toBe(-1);

  const second = await checkRateLimit('voz', TYPE);
  expect(mockRedis.expire).toHaveBeenLastCalledWith(`rl:voz:${TYPE}`, DAY);
  expect(ttl).toBe(DAY);
  expect(second).toMatchObject({ allowed: true, remaining: 98, resetSeconds: DAY });
});

test('a key with an expiry costs no additional command', async () => {
  for (let i = 0; i < 3; i++) await checkRateLimit('voz', TYPE);
  expect(mockRedis.incr).toHaveBeenCalledTimes(3);
  expect(mockRedis.ttl).toHaveBeenCalledTimes(3);
  expect(mockRedis.expire).toHaveBeenCalledTimes(1);
});
