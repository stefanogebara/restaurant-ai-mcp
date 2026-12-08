/**
 * Read-back built by the server for the Fly voice server's create_reservation.
 *
 * 27/11/2026, real Twilio call: the caller said "onze, nove nove nove zero zero,
 * dois um dois um". The AI read back "11-9990-2121", the caller said yes, and the
 * booking saved +5511999902121, another valid mobile. The WhatsApp confirmation
 * went to a stranger. The AI's read-back is not the value that gets saved, so the
 * read-back now comes from the saved values, and the booking waits for a yes to it.
 * Guard: __tests__/voice-phone-readback.test.js.
 */

const WORDS = {
  pt: { digits: ['zero', 'um', 'dois', 'três', 'quatro', 'cinco', 'seis', 'sete', 'oito', 'nove'], plus: 'mais' },
  es: { digits: ['cero', 'uno', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve'], plus: 'más' },
  en: { digits: ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'], plus: 'plus' },
};
const PT_TEENS = ['dez', 'onze', 'doze', 'treze', 'quatorze', 'quinze', 'dezesseis', 'dezessete', 'dezoito', 'dezenove'];
const PT_TENS = ['', '', 'vinte', 'trinta', 'quarenta', 'cinquenta', 'sessenta', 'setenta', 'oitenta', 'noventa'];
// ITU zones with three-digit country codes (+351, +507, +598 …); +1 and +7 have one digit.
const THREE_DIGIT_CC = /^(21|22|23|24|25|26|29|35|37|38|42|50|59|67|68|69|85|88|96|97|99)/;

function lang(language) {
  const l = String(language || 'pt').toLowerCase().slice(0, 2);
  return WORDS[l] ? l : 'en';
}

function digitWords(digits, l) { return [...digits].map((d) => WORDS[l].digits[Number(d)]).join(', '); }

// Brazilians say the DDD as a number ("onze", "vinte e um").
function dddWords(ddd, l) {
  if (l !== 'pt') return digitWords(ddd, l);
  const n = Number(ddd);
  if (n < 20) return PT_TEENS[n - 10];
  return n % 10 === 0 ? PT_TENS[n / 10] : `${PT_TENS[Math.floor(n / 10)]} e ${WORDS.pt.digits[n % 10]}`;
}

function groups(digits) {
  if (digits.length <= 4) return [digits];
  if (digits.length === 10) return [digits.slice(0, 3), digits.slice(3, 6), digits.slice(6)];
  const out = [];
  let rest = digits;
  while (rest.length > 4) { out.push(rest.slice(0, 3)); rest = rest.slice(3); }
  out.push(rest);
  return out;
}

/** Null when fine; else why a +55 number cannot be right. Foreign numbers are not judged. */
function brazilianPhoneProblem(e164) {
  const digits = String(e164 || '').replace(/\D/g, '');
  if (!String(e164 || '').startsWith('+55')) return null;
  const local = digits.slice(2);
  if (local[1] === '0') return 'DDD cannot end in 0';
  if (local.length === 11 && local[2] === '9') return null; // mobile: DDD + 9 + 8 digits
  if (local.length === 10 && /[2-5]/.test(local[2])) return null; // landline: DDD + 8 digits
  return 'a Brazilian number is DDD + 9 digits (mobile) or DDD + 8 digits (landline)';
}

/** The phone the server will save, spoken digit by digit in groups ("…" = short pause). */
function spellPhone(e164, language) {
  const l = lang(language);
  const digits = String(e164 || '').replace(/\D/g, '');
  if (digits.startsWith('55') && !brazilianPhoneProblem(`+${digits}`)) {
    const local = digits.slice(2);
    const number = local.slice(2);
    const cut = number.length === 9 ? 5 : 4;
    return [dddWords(local.slice(0, 2), l), digitWords(number.slice(0, cut), l), digitWords(number.slice(cut), l)].join('… ');
  }
  const ccLength = /^[17]/.test(digits) ? 1 : THREE_DIGIT_CC.test(digits) ? 3 : 2;
  const cc = `${WORDS[l].plus} ${[...digits.slice(0, ccLength)].map((d) => WORDS[l].digits[Number(d)]).join(' ')}`;
  return [cc, ...groups(digits.slice(ccLength)).map((g) => digitWords(g, l))].join('… ');
}

function spokenDate(date, language) {
  try {
    return new Intl.DateTimeFormat(String(language || 'pt-BR').replace(/_/g, '-'), {
      weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC',
    }).format(new Date(`${date}T12:00:00Z`));
  } catch { return date; }
}

const READ_BACK = {
  pt: (d) => `${d.name}, ${d.party} ${d.party === 1 ? 'pessoa' : 'pessoas'}, ${d.date}, às ${d.time}. Telefone: ${d.phone}.`,
  es: (d) => `${d.name}, ${d.party} ${d.party === 1 ? 'persona' : 'personas'}, ${d.date}, a las ${d.time}. Teléfono: ${d.phone}.`,
  en: (d) => `${d.name}, ${d.party} ${d.party === 1 ? 'person' : 'people'}, ${d.date}, at ${d.time}. Phone: ${d.phone}.`,
};

const signature = (b) => [String(b.customer_name || '').trim().toLowerCase(), b.customer_phone, b.date,
  String(b.time || '').slice(0, 5), Number(b.party_size)].join('|');

function invalidPhoneResult(problem) {
  return {
    success: false, error: 'invalid_phone',
    message: `Not booked. The phone number is not valid: ${problem}. Ask the caller to say the full number again, with the DDD, slowly.`,
  };
}

function readBackResult(booking, language) {
  const readBack = READ_BACK[lang(language)]({
    name: String(booking.customer_name || '').trim(), party: Number(booking.party_size),
    date: spokenDate(booking.date, language), time: String(booking.time || '').slice(0, 5),
    phone: spellPhone(booking.customer_phone, language),
  });
  return {
    success: false, needs_confirmation: true, read_back: readBack,
    message: 'Not booked yet. Read read_back to the caller exactly as written, with the phone digit by digit, '
      + 'then ask if everything is right and stop talking. If the caller says yes, call create_reservation '
      + 'again with the same details and confirmed: true. If the caller corrects anything, call '
      + 'create_reservation again with the corrected details and without confirmed.',
  };
}

/**
 * Fly voice server: decide whether create_reservation may book now, keeping the
 * pending read-back on the call session. Returns null to book, or the tool result
 * to send the AI instead. `booking` holds the values that will be saved.
 */
function gateReservation(session, booking, confirmed, language) {
  const problem = brazilianPhoneProblem(booking.customer_phone);
  if (problem) return invalidPhoneResult(problem);
  const sig = signature(booking);
  if (confirmed === true && session.pendingReadBack === sig) {
    session.pendingReadBack = null;
    return null;
  }
  session.pendingReadBack = sig;
  return readBackResult(booking, language);
}

/**
 * ElevenLabs webhook: each tool call is its own HTTP request, and a
 * restaurant's own agent sends no conversation ID. The read-back given is kept
 * in a store (readback-store.js) under the restaurant + the exact details, so
 * confirmed: true books only details that were read back in the last minutes.
 */
async function gateReservationStored(store, restaurantId, booking, confirmed, language) {
  const problem = brazilianPhoneProblem(booking.customer_phone);
  if (problem) return invalidPhoneResult(problem);
  const sig = `${restaurantId}|${signature(booking)}`;
  if (confirmed === true && await store.take(sig)) return null;
  await store.remember(sig);
  return readBackResult(booking, language);
}

module.exports = { spellPhone, brazilianPhoneProblem, gateReservation, gateReservationStored };
