'use strict';

/**
 * Who may keep a test restaurant.
 *
 * A self-made one: whoever holds its link. A preview ("prévia", made by us for a
 * prospecting lead): only the lead, proven by the verified test phone being the
 * lead's WhatsApp number. A forwarded link must not hand the restaurant to a
 * stranger. It fails closed.
 *
 * `row` is the restaurant_config row as read from the database, never anything
 * the browser sent, and must carry these columns: scraped_data, email,
 * demo_contact_email, demo_test_phone, demo_test_phone_verified_at.
 *
 * For a preview this is half of the answer: which account asks is in keep-proof.js.
 */

const { supabaseAdmin } = require('./supabase');
const { createSecureLogger } = require('./secure-logger');
const { samePhone } = require('./test-mode');

const logger = createSecureLogger('PreviewOwner');

const COLUMNS = ['scraped_data', 'email', 'demo_contact_email', 'demo_test_phone', 'demo_test_phone_verified_at'];
// Set by prospect-demo.criarPreviaDemo. attach-contact can overwrite both
// e-mails, so the lead id in scraped_data is a mark of its own.
const PREVIEW_EMAIL = /^\s*previa\+[^@]*@seatable\.one\s*$/i;

const refused = (reason = 'lead_phone_required') => ({ allowed: false, reason });

const isPreviewEmail = (email) => PREVIEW_EMAIL.test(String(email || ''));

// A Brazilian mobile: 55 + DDD + 9 and eight digits, or the old form, eight
// digits starting with 6 to 9.
const BR_MOBILE = /^55[1-9]\d(9\d{8}|[6-9]\d{7})$/;
const isMobile = (phone) => BR_MOBILE.test(String(phone || '').replace(/\D/g, ''));

const isPlainObject = (value) => Object.prototype.toString.call(value) === '[object Object]';

// Made by us for a prospecting lead. Either mark is enough. The same rule is in SQL,
// in public.promote_test_restaurant: change both. scripts/_lib/preview-examples.json
// holds the rows that both are tested with.
function isPreview(row) {
  return (row.scraped_data?.prospect_lead_id ?? '') !== '' || [row.email, row.demo_contact_email].some(isPreviewEmail);
}

async function canKeep(row) {
  if (!row || COLUMNS.some((column) => row[column] === undefined)) return refused();
  // The lead mark lives in it: a shape that cannot be read is not "no mark".
  if (row.scraped_data !== null && !isPlainObject(row.scraped_data)) return refused();

  if (!isPreview(row)) return { allowed: true };
  const leadId = row.scraped_data?.prospect_lead_id;
  // Marked by e-mail only: there is no lead to compare a phone with.
  if (!leadId) return refused('lead_without_mobile');

  try {
    // whatsapp_phone, never phone. Discovery stores landlines in both.
    const { data: lead, error } = await supabaseAdmin
      .from('prospect_leads')
      .select('whatsapp_phone')
      .eq('id', leadId)
      .maybeSingle();
    if (error) throw new Error('read failed');
    // Before any comparison: samePhone ignores the ninth digit, so a landline
    // would equal the mobile that only adds a 9 to it.
    if (!isMobile(lead?.whatsapp_phone)) return refused('lead_without_mobile');
    const verified = row.demo_test_phone_verified_at ? row.demo_test_phone : null;
    // Same rule for the typed number. Accepted: Meta's sender id of an old mobile can look like a landline, which verifyTestPhoneOnReply cannot tell apart.
    return isMobile(verified) && samePhone(verified, lead.whatsapp_phone) ? { allowed: true } : refused();
  } catch (err) {
    logger.warn('preview owner could not be checked: refused');
    return refused();
  }
}

module.exports = { canKeep, isPreview, isPreviewEmail, isPlainObject };
