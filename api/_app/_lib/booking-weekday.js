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

// ── What the guest reads ────────────────────────────────────────────────
const DAY_WORDS = {
  pt: ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'],
  es: ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'],
  en: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
};
const MONTH_WORDS = {
  pt: ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'],
  es: ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'],
  en: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
};
// "sexta-feira, dia 25 de dezembro de 2026" | "Sábado, 28/12" | "Friday, December 25th".
// Only a date right after the weekday counts, so "sexta e sábado, 26" is safe.
const SPOKEN_DATES = Object.keys(DAY_WORDS).map(lang => {
  const month = `(?<month>${MONTH_WORDS[lang].join('|')})`;
  const day = '(?<day>\\d{1,2})(?:º|st|nd|rd|th)?';
  const date = lang === 'en' ? `(?:${month}\\s+${day}(?!\\d)|(?<day2>\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(?<month2>${MONTH_WORDS.en.join('|')}))`
    : `${day}(?:\\s+de\\s+${month}|\\/(?<number>\\d{1,2})(?!\\d))`;
  return { lang, regex: new RegExp(`(?<![\\p{L}])(?<word>${DAY_WORDS[lang].join('|')})(?<feira>-feira)?(?<gap>[\\s,(*_]{1,6}(?:(?:dia|día|the)\\s+)?)(?<rest>${date}(?:,?\\s+(?:de\\s+)?(?<year>20\\d{2}))?)`, 'giu') };
});

/** The date a guest would understand: with no year, the one nearest to the coming months. */
function spokenDate(lang, g, today) {
  const month = g.number ? Number(g.number) : MONTH_WORDS[lang].findIndex(m => m.toLowerCase() === (g.month || g.month2).toLowerCase()) + 1;
  const iso = year => `${year}-${String(month).padStart(2, '0')}-${String(g.day || g.day2).padStart(2, '0')}`;
  if (g.year) return parseDay(iso(g.year));
  const year = today.getUTCFullYear();
  const days = [year - 1, year, year + 1].map(y => parseDay(iso(y))).filter(Boolean);
  return days.find(d => d >= addDays(today, -60)) || null;
}

/** The text with every weekday that contradicts its date replaced by the true one. */
function correctWeekdays(text, today) {
  const first = parseDay(today);
  if (!first || typeof text !== 'string') return text;
  return SPOKEN_DATES.reduce((result, { lang, regex }) => result.replace(regex, (...args) => {
    const g = args.at(-1);
    const day = spokenDate(lang, g, first);
    const said = DAY_WORDS[lang].findIndex(d => d.toLowerCase() === g.word.toLowerCase());
    if (!day || day.getUTCDay() === said) return args[0];
    let right = DAY_WORDS[lang][day.getUTCDay()];
    const weekend = said === 0 || said === 6;
    if (lang === 'pt' && day.getUTCDay() % 6 !== 0 && (g.feira || weekend)) right += '-feira';
    if (/^\p{Lu}/u.test(g.word)) right = right[0].toUpperCase() + right.slice(1);
    return `${right}${g.gap}${g.rest}`;
  }), text);
}

module.exports = { correctWeekdays, WEEKDAYS, weekdayName, upcomingDaysPrompt, weekdayMismatch };
