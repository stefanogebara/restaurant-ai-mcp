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
 */

const { supabaseAdmin } = require('./supabase');
const { createSecureLogger } = require('./secure-logger');
const { samePhone } = require('./test-mode');

const logger = createSecureLogger('PreviewOwner');

const COLUMNS = ['scraped_data', 'email', 'demo_contact_email', 'demo_test_phone', 'demo_test_phone_verified_at'];
// Set by prospect-demo.criarPreviaDemo. attach-contact can overwrite both
// e-mails, so the lead id in scraped_data is a mark of its own.
const PREVIEW_EMAIL = /^previa\+[^@]*@seatable\.one$/i;

const refused = (reason = 'lead_phone_required') => ({ allowed: false, reason });

async function canKeep(row) {
  if (!row || COLUMNS.some((column) => row[column] === undefined)) return refused();

  const leadId = row.scraped_data?.prospect_lead_id;
  const emailMark = [row.email, row.demo_contact_email]
    .some((email) => PREVIEW_EMAIL.test(String(email || '').trim()));
  if (!leadId && !emailMark) return { allowed: true };
  // Marked by e-mail only: there is no lead to compare a phone with.
  if (!leadId) return refused('lead_without_mobile');

  try {
    // Only whatsapp_phone: prospect_leads.phone can be a landline.
    const { data: lead, error } = await supabaseAdmin
      .from('prospect_leads')
      .select('whatsapp_phone')
      .eq('id', leadId)
      .maybeSingle();
    if (error) throw new Error('read failed');
    if (!lead?.whatsapp_phone) return refused('lead_without_mobile');
    const verified = row.demo_test_phone_verified_at ? row.demo_test_phone : null;
    return samePhone(verified, lead.whatsapp_phone) ? { allowed: true } : refused();
  } catch (err) {
    logger.warn('preview owner could not be checked: refused');
    return refused();
  }
}

module.exports = { canKeep };
