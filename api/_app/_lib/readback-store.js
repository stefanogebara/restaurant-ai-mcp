'use strict';

/**
 * Remembers, for a few minutes, that a booking read-back was given to a caller
 * (ElevenLabs webhook, see phone-readback.js gateReservationStored).
 *
 * Upstash Redis when configured (every Vercel instance sees it), else memory.
 * Keys hold only a SHA-256 of restaurant + details, never the phone itself.
 *
 * If Redis fails during a call, take() answers true (fail open) and logs a
 * warning: failing closed would block every phone booking while Redis is down,
 * because the AI would read back forever.
 */

const crypto = require('crypto');
const { createRedisClient } = require('./redis-client');
const { createSecureLogger } = require('./secure-logger');

const logger = createSecureLogger('ReadBackStore');
const TTL_SECONDS = 15 * 60;
const memory = new Map();
let redis;

const keyOf = (sig) => `readback:${crypto.createHash('sha256').update(sig).digest('hex')}`;
function client() {
  if (redis === undefined) redis = createRedisClient('ReadBackStore');
  return redis;
}

async function remember(sig) {
  const key = keyOf(sig);
  const r = client();
  if (r) {
    try { await r.set(key, '1', { ex: TTL_SECONDS }); return; } catch (error) {
      logger.warn('Read-back store write failed', { error: error.message });
    }
  }
  memory.set(key, Date.now() + TTL_SECONDS * 1000);
}

/** True once, if this read-back was given in the last 15 minutes. */
async function take(sig) {
  const key = keyOf(sig);
  const r = client();
  if (r) {
    try { return (await r.del(key)) === 1; } catch (error) {
      logger.warn('Read-back store read failed; booking without the check', { error: error.message });
      return true;
    }
  }
  const until = memory.get(key);
  memory.delete(key);
  return Boolean(until && until > Date.now());
}

// Tests only.
function _reset(client) { memory.clear(); redis = client; }

module.exports = { remember, take, TTL_SECONDS, _reset };
