'use strict';

/**
 * Who has asked to stop promotional WhatsApp messages (SAIR, STOP, PARAR, BAJA).
 *
 * It covers promotional sends only: campaigns, the pre-visit suggestion, the
 * satisfaction survey and the manager's proactive messages. A confirmation, a
 * reminder or a change notice of the guest's own booking is not promotional
 * and does not pass through here.
 *
 * Numbers are compared by their forms, never as written: Meta delivers a
 * sender as digits only and a booking stores the number with a plus.
 */

const { supabaseAdmin } = require('./db/clients');
const { phoneForms } = require('./normalize-phone');
const { createSecureLogger } = require('./secure-logger');

const logger = createSecureLogger('MarketingConsent');
const forms = phone => phoneForms(phone).filter(Boolean);

async function optedOutForms(restaurantId) {
  const { data, error } = await supabaseAdmin.from('customer_consent').select('customer_phone')
    .eq('restaurant_id', restaurantId).eq('consent_type', 'marketing').eq('opted_in', false);
  if (error) throw new Error(error.message);
  return new Set((data || []).flatMap(row => forms(row.customer_phone)));
}

/**
 * Of these phones, the ones that opted out, as the caller wrote them.
 * Throws when the list cannot be read: the caller must not send.
 * @param {string} restaurantId
 * @param {string[]} phones
 * @returns {Promise<Set<string>>}
 */
async function optedOutAmong(restaurantId, phones) {
  const out = await optedOutForms(restaurantId);
  return new Set((phones || []).filter(phone => forms(phone).some(form => out.has(form))));
}

/**
 * May this guest get a promotional message? Fails closed: when the list cannot
 * be read, nothing promotional is sent.
 * @returns {Promise<{allowed: boolean, reason?: 'opted_out'|'unknown'}>}
 */
async function marketingSendAllowed(restaurantId, phone) {
  if (!restaurantId || !forms(phone).length) return { allowed: false, reason: 'unknown' };
  try {
    return (await optedOutAmong(restaurantId, [phone])).size ? { allowed: false, reason: 'opted_out' } : { allowed: true };
  } catch (error) {
    logger.warn('promotional send blocked: the opt-out list could not be read', { restaurantId, error: error.message });
    return { allowed: false, reason: 'unknown' };
  }
}

/**
 * Save a guest's opt-out. Returns false when it was not saved.
 * @returns {Promise<boolean>}
 */
async function recordMarketingOptOut(restaurantId, phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (!restaurantId || !digits) return false;
  const { error } = await supabaseAdmin.from('customer_consent').upsert({
    restaurant_id: restaurantId, customer_phone: `+${digits}`, consent_type: 'marketing',
    opted_in: false, opted_out_at: new Date().toISOString(),
  }, { onConflict: 'restaurant_id,customer_phone,consent_type' });
  if (error) {
    logger.error('Failed to record opt-out', { error: error.message });
    return false;
  }
  // Campaign sends already queued for this guest, whatever form the number has there.
  const every = forms(phone).flatMap(form => [form, `+${form}`]);
  const { error: queueError } = await supabaseAdmin.from('campaign_recipients').update({ status: 'opted_out' })
    .eq('restaurant_id', restaurantId).eq('status', 'pending').in('customer_phone', every);
  if (queueError) logger.warn('Opt-out saved; queued campaign sends were not closed', { error: queueError.message });
  return true;
}

/**
 * Undo a guest's opt-out (VOLTAR). Only a guest who opted out has anything to
 * undo: for anyone else nothing is written.
 * @returns {Promise<'restored'|'not_opted_out'|'failed'>}
 */
async function recordMarketingOptIn(restaurantId, phone) {
  const mine = forms(phone);
  if (!restaurantId || !mine.length) return 'not_opted_out';
  try {
    const { data, error } = await supabaseAdmin.from('customer_consent').select('customer_phone')
      .eq('restaurant_id', restaurantId).eq('consent_type', 'marketing').eq('opted_in', false);
    if (error) throw new Error(error.message);
    // The rows as they are stored, in whatever form the number was saved.
    const stored = [...new Set((data || []).map(row => row.customer_phone)
      .filter(saved => forms(saved).some(form => mine.includes(form))))];
    if (!stored.length) return 'not_opted_out';
    const { error: writeError } = await supabaseAdmin.from('customer_consent')
      .update({ opted_in: true, opted_in_at: new Date().toISOString() })
      .eq('restaurant_id', restaurantId).eq('consent_type', 'marketing').in('customer_phone', stored);
    if (writeError) throw new Error(writeError.message);
    return 'restored';
  } catch (error) {
    logger.error('Failed to record opt-in', { error: error.message });
    return 'failed';
  }
}

/**
 * For a job that walks many guests: one read, then has(phone) for each.
 * When the list cannot be read, every guest counts as opted out.
 * @returns {Promise<{has: (phone: string) => boolean}>}
 */
async function optedOutMatcher(restaurantId) {
  try {
    const out = await optedOutForms(restaurantId);
    return { has: phone => forms(phone).some(form => out.has(form)) };
  } catch (error) {
    logger.warn('promotional sends blocked: the opt-out list could not be read', { restaurantId, error: error.message });
    return { has: () => true };
  }
}

const FOOTER = {
  pt: 'Para não receber mais mensagens como esta, responda SAIR.',
  es: 'Para no recibir más mensajes como este, responde BAJA.',
  en: 'To stop messages like this one, reply STOP.',
};
/** The line that tells a guest how to stop promotional messages. */
const optOutFooter = language => FOOTER[String(language || '').slice(0, 2).toLowerCase()] || FOOTER.en;

// The buttons a guest can tap in place of typing the word. The id carries the
// word (kw_SAIR), so the title can change without breaking the tap. Titles: 20
// characters at most, the limit of a WhatsApp reply button.
const langOf = language => { const l = String(language || '').slice(0, 2).toLowerCase(); return FOOTER[l] ? l : 'en'; };
const OUT_BUTTON = {
  pt: { id: 'kw_SAIR', title: 'Sair das promoções' },
  es: { id: 'kw_BAJA', title: 'Darme de baja' },
  en: { id: 'kw_STOP', title: 'Stop promotions' },
};
const IN_BUTTON = {
  pt: { id: 'kw_VOLTAR', title: 'Voltar a receber' },
  es: { id: 'kw_ALTA', title: 'Volver a recibir' },
  en: { id: 'kw_START', title: 'Get them again' },
};
/** The button that opts a guest out of promotional messages. */
const optOutButton = language => ({ ...OUT_BUTTON[langOf(language)] });
/** The button that undoes it. */
const optInButton = language => ({ ...IN_BUTTON[langOf(language)] });

module.exports = { optOutButton, optInButton, marketingSendAllowed, optedOutAmong, optedOutMatcher, recordMarketingOptIn, recordMarketingOptOut, optOutFooter };
