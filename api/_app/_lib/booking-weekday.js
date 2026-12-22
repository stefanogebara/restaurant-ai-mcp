'use strict';
/**
 * Weekdays for the chat AI. A language model that only knows today's date works
 * out the calendar itself and gets it wrong: on 2026-12-22 it offered and booked
 * "sexta-feira, 27 de dezembro", which is a Sunday. So the prompt lists the next
 * days, and the booking tools refuse a weekday that does not match the date.
 * All dates are calendar days (YYYY-MM-DD); UTC here only avoids zone shifts.
 */
const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const DAYS_LISTED = 14;
const LOCALES = { pt: 'pt-BR', es: 'es-ES', en: 'en-US' };

/** The date at midnight UTC, or null when the text is not a real day. */
function parseDay(date) {
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const day = new Date(`${date}T00:00:00Z`);
  return Number.isFinite(day.getTime()) && isoDay(day) === date ? day : null;
}
const isoDay = day => day.toISOString().slice(0, 10);
const addDays = (day, count) => new Date(day.getTime() + count * 86400000);

/** The weekday of a date in the guest's language, or null. */
function weekdayName(date, language = 'pt') {
  const locale = LOCALES[String(language).toLowerCase().split(/[-_]/)[0]] || LOCALES.en;
  return parseDay(date)?.toLocaleDateString(locale, { weekday: 'long', timeZone: 'UTC' }) ?? null;
}

/** The prompt block with the next days, starting with today at the restaurant. */
function upcomingDaysPrompt(today, language) {
  const first = parseDay(today);
  if (!first) return '';
  const labels = [' (today)', ' (tomorrow)'];
  const lines = Array.from({ length: DAYS_LISTED }, (_, i) => {
    const date = isoDay(addDays(first, i));
    return `- ${weekdayName(date, language)} = ${date}${labels[i] || ''}`;
  });
  return `CALENDAR. Take every weekday and date from this list. Never work them out yourself:\n${lines.join('\n')}\n`
    + 'For a later day, ask the guest for the date, and say its weekday only when a tool gives it.\n';
}

/** A refusal for the model when the weekday does not belong to the date, else null. */
function weekdayMismatch(date, weekday) {
  const day = parseDay(date);
  const said = WEEKDAYS.indexOf(String(weekday || '').toLowerCase());
  if (!day || said === -1 || day.getUTCDay() === said) return null;
  const offset = (said - day.getUTCDay() + 7) % 7;
  return `${date} is a ${WEEKDAYS[day.getUTCDay()]}, not a ${WEEKDAYS[said]}. The ${WEEKDAYS[said]}s next to it are `
    + `${isoDay(addDays(day, offset - 7))} and ${isoDay(addDays(day, offset))}. Nothing was checked, booked or changed. `
    + 'If the guest was told a wrong day, say the correct weekday and date and ask for a new yes before you book or change anything.';
}

module.exports = { WEEKDAYS, weekdayName, upcomingDaysPrompt, weekdayMismatch };
