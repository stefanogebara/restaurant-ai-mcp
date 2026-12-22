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
 * clears the three when the test phone changes.
 *
 * The code has six digits, 400000 to 999999. Another account can ask again and
 * again until it gets a code it likes, and the lead talks to a booking assistant
 * on the same phone. So no code may read like a time, a date, a year or a party size.
 *
 * Never logs a code or a phone.
 */

const crypto = require('crypto');
const { supabaseAdmin } = require('./supabase');
const { createSecureLogger } = require('./secure-logger');
const { canKeep } = require('./preview-owner');
const { samePhone } = require('./test-mode');

const logger = createSecureLogger('KeepProof');

const KEEP_COLUMNS = 'id, agent_language, scraped_data, email, demo_contact_email, demo_test_phone, demo_test_phone_verified_at, demo_keep_owner, demo_keep_code, demo_keep_confirmed_at';
const configTable = () => supabaseAdmin.schema('restaurant').from('restaurant_config');

// `column` is 'demo_token' or 'id'. Only a test restaurant is found. Throws on a database error.
async function readKeepRow(column, value) {
  const { data, error } = await configTable().select(KEEP_COLUMNS).eq(column, value).eq('is_demo', true).maybeSingle();
  if (error) throw new Error('keep row read failed');
  return data;
}

const CODE = /^[4-9]\d{5}$/;

// Never the code it replaces: the lead may still send that one, and it was another account's.
function newCode({ demo_keep_code: replaced }) {
  for (;;) {
    const code = String(crypto.randomInt(400000, 1000000));
    if (code !== replaced) return code;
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
 * The lead's message, found by its sender and never by the open conversation: the
 * proof is the number a real provider reports, plus the code. Returns the language
 * of the restaurant once, when the code confirms an account. Null for anything
 * else, an error too: that is a normal message.
 */
async function confirmKeepOnReply(sender, text) {
  const code = typeof text === 'string' ? text.replace(/\s/g, '') : '';
  if (!CODE.test(code) || !sender) return null;
  try {
    const { data: rows, error: readError } = await configTable().select(KEEP_COLUMNS)
      .eq('is_demo', true).eq('demo_keep_code', code).is('demo_keep_confirmed_at', null);
    if (readError) throw new Error('keep code read failed');
    const mine = (rows || []).filter((row) => samePhone(row.demo_test_phone, sender));
    // Two previews of one phone with the same code: the message does not say which.
    if (mine.length !== 1) return null;
    const [row] = mine;
    // canKeep: the stored phone, which is the sender's, is verified and is the lead's.
    if (!row.demo_keep_owner || !(await canKeep(row)).allowed) return null;
    const { data, error } = await updateAsRead(row, {
      demo_keep_confirmed_at: new Date().toISOString(), demo_keep_code: null,
    }).is('demo_keep_confirmed_at', null).select('id');
    if (error) throw new Error('keep confirmation write failed');
    return data?.length ? { language: row.agent_language || null } : null;
  } catch (err) {
    logger.warn('keep code could not be checked on reply');
    return null;
  }
}

module.exports = { readKeepRow, isConfirmed, codeFor, confirmKeepOnReply };
