/**
 * The type of the "Hoje" page, in one place (01/01/2027).
 *
 * Two families only. The display font (Coconat, `font-serif`) is for the page
 * title and the large numerals. Everything else is the body font. The mono font
 * stays for what is read digit by digit (phones, codes, the hour ruler).
 *
 * Two label styles. A section title names a block of the page. A caption
 * sits under a number or beside the title. Body text uses weights 400 and 500;
 * 600 belongs to the section title alone.
 *
 * Guard: src/test/__tests__/hojeUmaVoz.test.ts.
 */

/** Section title without a colour, for a block that sets its own (night mode). */
export const SECTION_TITLE_BASE = 'font-sans text-[12px] font-semibold uppercase tracking-[0.14em]';

/** The title of a block of the page: "Próximas reservas", "Mapa de mesas". */
export const SECTION_TITLE = `${SECTION_TITLE_BASE} text-muted-stone`;

/** The small label under a number, and the date beside the page title. */
export const CAPTION = 'font-sans text-[12px] uppercase tracking-[0.05em] text-muted-stone';
