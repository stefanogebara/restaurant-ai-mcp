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

module.exports = { DEPOSIT_ADVANCE_DAYS, depositOn, pageAdvanceDays, beyondDepositWindow, tooFarMessage, bookingPageUrl };
