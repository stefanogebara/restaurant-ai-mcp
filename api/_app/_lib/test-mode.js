'use strict';

/**
 * Test mode: what a test restaurant (restaurant_config.is_demo) may send.
 *
 * A guest-facing sender asks guestSendAllowed / guestEmailAllowed before it
 * sends. A test restaurant sends only to the phone its visitor typed AND
 * verified (sent the page's code from). Everything else stays silent.
 */

const crypto = require('crypto');
const { supabaseAdmin } = require('./supabase');
const { createSecureLogger } = require('./secure-logger');
const { normalizePhone } = require('./normalize-phone');

const logger = createSecureLogger('TestMode');
// "Is a test" is trusted for a short time only: the owner can keep the restaurant
// on another server instance, and an old answer would then hold back messages to
// real guests. A real restaurant never becomes a test.
const TEST_CACHE_MS = 5 * 1000;
const REAL_CACHE_MS = 60 * 1000;
const cache = new Map(); // restaurantId -> { value: boolean, at: number }

const configTable = () => supabaseAdmin.schema('restaurant').from('restaurant_config');

function samePhone(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const x = normalizePhone(a);
  const y = normalizePhone(b);
  return x !== '' && x === y;
}

// Synchronous, no database: the cached value while it is still trusted, otherwise undefined.
function peekTestRestaurant(restaurantId) {
  const hit = cache.get(restaurantId);
  return hit && Date.now() - hit.at < (hit.value ? TEST_CACHE_MS : REAL_CACHE_MS) ? hit.value : undefined;
}

// Throws on a database error: the callers decide how to fail. A failure is not cached.
// `fresh` skips the cache.
async function isTestRestaurant(restaurantId, { fresh = false } = {}) {
  if (!restaurantId || typeof restaurantId !== 'string') return false;
  const cached = fresh ? undefined : peekTestRestaurant(restaurantId);
  if (cached !== undefined) return cached;
  const { data, error } = await configTable()
    .select('is_demo')
    .eq('id', restaurantId)
    .maybeSingle();
  if (error) throw new Error('test-mode: could not read restaurant');
  const value = data?.is_demo === true;
  cache.set(restaurantId, { value, at: Date.now() });
  return value;
}

async function verifiedTestPhone(restaurantId) {
  if (!restaurantId || typeof restaurantId !== 'string') return null;
  const { data, error } = await configTable()
    .select('demo_test_phone, demo_test_phone_verified_at')
    .eq('id', restaurantId)
    .maybeSingle();
  if (error) throw new Error('test-mode: could not read test phone');
  if (!data?.demo_test_phone || !data.demo_test_phone_verified_at) return null;
  return data.demo_test_phone;
}

// The only way a phone becomes the visitor's: the four digits the demo page shows,
// sent from the phone stored in demo_test_phone, in a session the message
// processor bound to THIS test restaurant. Typing a number never verifies it, and
// neither does any other reply: the person who owns a typed number may only be
// asking who we are. The write is conditional (still a demo, same phone, same
// code, still unverified), so it happens once and cannot verify a phone that was
// replaced in the meantime. A failure never breaks message processing.
async function verifyTestPhoneOnReply(restaurantId, sender, text) {
  try {
    const code = typeof text === 'string' ? text.replace(/\s/g, '') : '';
    if (!/^\d{4}$/.test(code)) return 'not_a_code';
    if (!restaurantId || typeof restaurantId !== 'string' || !sender) return 'not_a_code';
    if (!(await isTestRestaurant(restaurantId))) return 'not_a_code';
    const { data, error } = await configTable()
      .select('is_demo, demo_test_phone, demo_test_phone_verified_at, demo_test_code')
      .eq('id', restaurantId)
      .maybeSingle();
    if (error) throw new Error('read failed');
    if (data?.is_demo !== true || !data.demo_test_phone || data.demo_test_phone_verified_at) return 'not_a_code';
    if (data.demo_test_code !== code || !samePhone(data.demo_test_phone, sender)) return 'not_a_code';
    const { data: rows, error: updateError } = await configTable()
      .update({ demo_test_phone_verified_at: new Date().toISOString(), demo_test_code: null })
      .eq('id', restaurantId)
      .eq('is_demo', true)
      .eq('demo_test_phone', data.demo_test_phone)
      .eq('demo_test_code', code)
      .is('demo_test_phone_verified_at', null)
      .select('id');
    if (updateError) throw new Error('update failed');
    return Array.isArray(rows) && rows.length > 0 ? 'verified' : 'not_a_code';
  } catch (err) {
    logger.warn('test phone could not be verified on reply');
    return 'not_a_code';
  }
}

// Fails closed: when the database cannot answer, nothing is sent.
async function guestSendAllowed(restaurantId, to) {
  if (!restaurantId || typeof restaurantId !== 'string') return { allowed: false, reason: 'unknown' };
  try {
    if (!(await isTestRestaurant(restaurantId))) return { allowed: true };
    const verified = await verifiedTestPhone(restaurantId);
    if (verified && samePhone(verified, to)) return { allowed: true };
    return { allowed: false, reason: 'test_mode' };
  } catch (err) {
    logger.warn('guest send blocked: test mode could not be checked');
    return { allowed: false, reason: 'unknown' };
  }
}

// Same fail-closed rule as guestSendAllowed, with the reason: 'test_mode' means
// the restaurant is a test restaurant, 'unknown' means we could not tell.
async function guestEmailDecision(restaurantId) {
  if (!restaurantId || typeof restaurantId !== 'string') return { allowed: false, reason: 'unknown' };
  try {
    return (await isTestRestaurant(restaurantId)) ? { allowed: false, reason: 'test_mode' } : { allowed: true };
  } catch (err) {
    logger.warn('guest e-mail blocked: test mode could not be checked');
    return { allowed: false, reason: 'unknown' };
  }
}

async function guestEmailAllowed(restaurantId) {
  return (await guestEmailDecision(restaurantId)).allowed;
}

// '+5500' + 9 digits from the SHA-256 of the token. Area code 00 does not exist.
function placeholderPhone(demoToken) {
  const hash = crypto.createHash('sha256').update(String(demoToken)).digest();
  let n = 0n;
  for (const byte of hash.subarray(0, 8)) n = (n << 8n) | BigInt(byte);
  return '+5500' + String(n % 1000000000n).padStart(9, '0');
}

// True for the stand-in number above: no real phone is on file for this guest.
function isPlaceholderPhone(phone) {
  return /^\+5500\d{9}$/.test(String(phone || ''));
}

// Seeds the cache: the caller already holds a row loaded with is_demo = true.
// Callers must check that themselves; this only keeps usage tracking (and any
// other peek) from a cold-cache lookup on a restaurant we already know.
function noteTestRestaurant(restaurantId) {
  if (!restaurantId || typeof restaurantId !== 'string') return;
  cache.set(restaurantId, { value: true, at: Date.now() });
}

// "Is it STILL a test?", for a caller that has just written by id. A plain read can
// miss a promotion that has not committed yet. This write changes nothing, and
// it waits for the promotion's lock on the row; a row that became real no longer
// matches. Throws on a database error.
async function confirmStillTest(restaurantId) {
  const { data, error } = await configTable()
    .update({ is_demo: true })
    .eq('id', restaurantId)
    .eq('is_demo', true)
    .select('id');
  if (error) throw new Error('Test mode lookup failed');
  return data.length > 0;
}

// After a promotion: this instance must not go on treating it as a test.
function forgetTestRestaurant(restaurantId) { cache.delete(restaurantId); }

function _resetCache() { cache.clear(); }

module.exports = {
  isTestRestaurant, confirmStillTest, peekTestRestaurant, noteTestRestaurant, verifiedTestPhone, verifyTestPhoneOnReply, samePhone, guestSendAllowed,
  guestEmailAllowed, guestEmailDecision, placeholderPhone, isPlaceholderPhone, forgetTestRestaurant, _resetCache,
};
