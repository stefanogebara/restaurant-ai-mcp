'use strict';

/**
 * The lead's word on WHO may keep a preview. canKeep proves that the lead's phone
 * verified the demo, not who is asking. So the signed-in account asks for a code
 * (POST /api/demo/keep-code), and the lead sends it from the verified phone.
 *
 * demo_keep_owner         the account that asked last
 * demo_keep_code          its code, until the lead sends it
 * demo_keep_confirmed_at  set by the lead's message, and only by it
 *
 * promote_test_restaurant reads the first and the last. demo-send-whatsapp.js
 * clears the three when the test phone changes. So demo_test_code exists only
 * while the phone is not verified, and demo_keep_code only while it is.
 *
 * Never logs a code or a phone.
 */

const crypto = require('crypto');
const { supabaseAdmin } = require('./supabase');
const { createSecureLogger } = require('./secure-logger');
const { canKeep } = require('./preview-owner');
const { samePhone } = require('./test-mode');

const logger = createSecureLogger('KeepProof');

const KEEP_COLUMNS = 'id, scraped_data, email, demo_contact_email, demo_test_phone, demo_test_phone_verified_at, demo_test_code, demo_keep_owner, demo_keep_code, demo_keep_confirmed_at';
const configTable = () => supabaseAdmin.schema('restaurant').from('restaurant_config');

// `column` is 'demo_token' or 'id'. Only a test restaurant is found. Throws on a database error.
async function readKeepRow(column, value) {
  const { data, error } = await configTable().select(KEEP_COLUMNS).eq(column, value).eq('is_demo', true).maybeSingle();
  if (error) throw new Error('keep row read failed');
  return data;
}

// Never the other code of the row, nor the one it replaces: the lead may still
// send that one, and it was another account's.
function newCode({ demo_test_code: testCode, demo_keep_code: replaced }) {
  for (;;) {
    const code = String(crypto.randomInt(10000)).padStart(4, '0');
    if (code !== testCode && code !== replaced) return code;
  }
}

// The write holds only if the row is still a test, with the same verified phone,
// owner and code as the row that was read.
function updateAsRead(row, values) {
  const query = configTable().update(values)
    .eq('id', row.id)
    .eq('is_demo', true)
    .eq('demo_test_phone', row.demo_test_phone)
    .not('demo_test_phone_verified_at', 'is', null);
  return ['demo_keep_owner', 'demo_keep_code'].reduce((q, column) => (
    row[column] === null ? q.is(column, null) : q.eq(column, row[column])), query);
}

const isConfirmed = (row, owner) => row.demo_keep_owner === owner && Boolean(row.demo_keep_confirmed_at);

/**
 * The code of this account for a row that canKeep allowed. Null when the row
 * changed since the read: read it again. Throws on a database error.
 */
async function codeFor(row, owner) {
  if (isConfirmed(row, owner)) return { confirmed: true };
  if (row.demo_keep_owner === owner && row.demo_keep_code) return { code: row.demo_keep_code, confirmed: false };
  const code = newCode(row);
  const { data, error } = await updateAsRead(row, {
    demo_keep_owner: owner, demo_keep_code: code, demo_keep_confirmed_at: null,
  }).select('id');
  if (error) throw new Error('keep code write failed');
  return data?.length ? { code, confirmed: false } : null;
}

/**
 * The lead's message, in a session the message processor bound to THIS demo.
 * 'confirmed' once; anything else, an error too, is a normal message.
 */
async function confirmKeepOnReply(restaurantId, sender, text) {
  const code = typeof text === 'string' ? text.replace(/\s/g, '') : '';
  if (!/^\d{4}$/.test(code) || !restaurantId || !sender) return 'not_a_code';
  try {
    const row = await readKeepRow('id', restaurantId);
    if (!row?.demo_keep_owner || row.demo_keep_code !== code || row.demo_keep_confirmed_at) return 'not_a_code';
    // canKeep: the stored phone is verified and is the lead's. The sender must be that phone.
    if (!samePhone(row.demo_test_phone, sender) || !(await canKeep(row)).allowed) return 'not_a_code';
    const { data, error } = await updateAsRead(row, {
      demo_keep_confirmed_at: new Date().toISOString(), demo_keep_code: null,
    }).is('demo_keep_confirmed_at', null).select('id');
    if (error) throw new Error('keep confirmation write failed');
    return data?.length ? 'confirmed' : 'not_a_code';
  } catch (err) {
    logger.warn('keep code could not be checked on reply');
    return 'not_a_code';
  }
}

module.exports = { readKeepRow, isConfirmed, codeFor, confirmKeepOnReply };
