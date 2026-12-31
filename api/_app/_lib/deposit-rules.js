/**
 * Rules that apply only where a restaurant takes a deposit on the booking page.
 *
 * Decided by the owner on 29/12/2026, from the audit of 28/12
 * (tasks/audit-2026-12-28.md):
 *  - The page books only as far ahead as a card hold lasts.
 *  - Voice and WhatsApp do not book there: they give the page's address,
 *    because the deposit is taken on the page.
 */
const { utcToLocalDate } = require('./timezone');

/**
 * Days ahead the page books at a deposit restaurant.
 *
 * A card hold lasts 7 days from the moment the guest books (Stripe, online
 * card payment started by the customer; `capture_before` on the charge is the
 * real limit). The hold must outlive the meal AND leave the owner time to
 * charge a no-show: with 5 days there is always more than a day left after
 * the booked evening, with 6 there can be only hours.
 */
const DEPOSIT_ADVANCE_DAYS = 5;
const DEFAULT_ADVANCE_DAYS = 30;
const PUBLIC_URL = 'https://seatable.one';

function depositOn(config) {
  return config?.deposit_config?.enabled === true;
}

/** Days ahead the booking page offers for this restaurant. */
function pageAdvanceDays(config) {
  const own = Number(config?.reservation_settings?.advance_booking_days) || DEFAULT_ADVANCE_DAYS;
  return depositOn(config) ? Math.min(own, DEPOSIT_ADVANCE_DAYS) : own;
}

function localToday(timezone, now) {
  try { return utcToLocalDate(now, timezone || 'UTC'); } catch { return utcToLocalDate(now, 'UTC'); }
}

/** True when `date` (YYYY-MM-DD) is further ahead than a hold at this restaurant lasts. */
function beyondDepositWindow(config, date, now = new Date()) {
  if (!depositOn(config)) return false;
  const [y, m, d] = localToday(config.timezone, now).split('-').map(Number);
  const last = new Date(Date.UTC(y, m - 1, d + pageAdvanceDays(config))).toISOString().slice(0, 10);
  return String(date) > last;
}

function tooFarMessage(config) {
  return `Reservations can only be made up to ${pageAdvanceDays(config)} days in advance.`;
}

function bookingPageUrl(slug) {
  return slug ? `${PUBLIC_URL}/book/${encodeURIComponent(slug)}` : null;
}

/**
 * For the voice and WhatsApp agents: the answer to give in place of an
 * availability check or a booking where the restaurant takes a deposit, or
 * null where it takes none.
 *
 * Read at the moment of the call, not from the session: a WhatsApp session
 * keeps its restaurant for the whole conversation, and the owner may have
 * turned the deposit on meanwhile.
 *
 * A failed read lets the booking go on. The other choice stops voice and
 * WhatsApp bookings at every restaurant during a database hiccup, to protect
 * a deposit that one restaurant asks for.
 *
 * @param {string} restaurantId
 * @param {'voice'|'whatsapp'} channel
 */
async function depositBookingPage(restaurantId, channel) {
  let config;
  try {
    const { supabaseAdmin } = require('./db/clients');
    const { data, error } = await supabaseAdmin.schema('restaurant').from('restaurant_config')
      .select('deposit_config, slug').eq('id', restaurantId).maybeSingle();
    if (error) throw new Error(error.message);
    config = data;
  } catch (error) {
    require('./secure-logger').createSecureLogger('DepositRules')
      .warn('deposit policy could not be read; booking goes on', { restaurantId, error: error.message });
    return null;
  }
  if (!depositOn(config)) return null;

  const url = bookingPageUrl(config.slug);
  const where = url ? `on its booking page: ${url}` : 'on its booking page';
  // The agent must never promise a message that nobody sent. On a call no
  // link goes out: a WhatsApp to a caller needs an approved template, and
  // there is none for this.
  const how = channel === 'whatsapp'
    ? (url ? 'Give the guest this link in your reply.' : 'Ask the guest to contact the restaurant for the link.')
    : (url ? 'Say the address to the caller. No message was sent to them, so do not say a link is on its way.'
      : 'Ask the caller to contact the restaurant for the address. No message was sent to them.');
  return {
    success: false,
    available: false,
    error: 'DEPOSIT_BOOKING_PAGE',
    booking_url: url,
    link_sent: false,
    message: `This restaurant takes a deposit with every booking, so a booking is made only ${where} `
      + `Do not check times or book here, and do not say the booking is made. ${how}`,
  };
}

/**
 * For a guest who moves an existing booking: the refusal to give when the new
 * date is further ahead than a card hold lasts, or null when the move may go on.
 *
 * A change of date releases the old hold and asks for a new one
 * (queue_changed_reservation_deposit_release), so the limit counts from today,
 * like a new booking on the page.
 *
 * A failed read lets the move go to the shared rule, for the same reason as
 * depositBookingPage: one restaurant's deposit must not stop changes everywhere.
 *
 * @param {string} restaurantId
 * @param {string} date YYYY-MM-DD, the date the guest asks for
 * @returns {Promise<string|null>}
 */
async function depositWindowRefusal(restaurantId, date) {
  try {
    const { supabaseAdmin } = require('./db/clients');
    const { data, error } = await supabaseAdmin.schema('restaurant').from('restaurant_config')
      .select('deposit_config, timezone, reservation_settings').eq('id', restaurantId).maybeSingle();
    if (error) throw new Error(error.message);
    return beyondDepositWindow(data, date) ? tooFarMessage(data) : null;
  } catch (error) {
    require('./secure-logger').createSecureLogger('DepositRules')
      .warn('deposit policy could not be read; the change goes on', { restaurantId, error: error.message });
    return null;
  }
}

module.exports = { depositBookingPage, depositWindowRefusal, DEPOSIT_ADVANCE_DAYS, depositOn, pageAdvanceDays, beyondDepositWindow, tooFarMessage, bookingPageUrl };
