'use strict';

/**
 * Contador diário por token de demo (Redis; memória sem Redis). Uma contagem
 * por `kind`: o chat web e a voz não dividem o mesmo total. A chave leva o
 * SHA-256 do token, nunca o token.
 */
const crypto = require('crypto');
const { createRedisClient } = require('./redis-client');
const { createSecureLogger } = require('./secure-logger');

const logger = createSecureLogger('DemoDailyLimit');
const DAY_SECONDS = 24 * 60 * 60;

const memory = new Map(); // chave -> { count, until }
let redis;
function client() {
  if (redis === undefined) redis = createRedisClient('DemoDailyLimit');
  return redis;
}

/** Conta uma chamada do token. true = dentro do limite. Se o Redis falhar, deixa passar (e avisa). */
async function withinDailyLimit(kind, token, max) {
  const key = `demo-${kind}:day:${crypto.createHash('sha256').update(token).digest('hex')}`;
  const r = client();
  if (r) {
    try {
      // The key is created with its expiry first (NX), so a failure after the
      // increment can never leave a counter without a TTL.
      await r.set(key, 0, { nx: true, ex: DAY_SECONDS });
      const count = await r.incr(key);
      return count <= max;
    } catch (error) {
      logger.warn('Daily counter unavailable; allowing the call', { error: error.message });
      return true;
    }
  }
  const now = Date.now();
  const hit = memory.get(key);
  const entry = hit && hit.until > now ? hit : { count: 0, until: now + DAY_SECONDS * 1000 };
  entry.count += 1;
  memory.set(key, entry);
  return entry.count <= max;
}

// Tests only.
function _reset(fakeRedis) { memory.clear(); redis = fakeRedis; }

module.exports = { withinDailyLimit, _reset };
