/**
 * Reservation input checks, the restaurant's booking limits, and confirmation
 * texts.
 *
 * The booking rule itself (hours, notice, window, party limit, seats) lives in
 * SQL (guest_slot_status) and every channel asks it, the host included. The
 * JavaScript copy of the rule (validateReservation) was removed on 20/12/2026:
 * it read a service that closes after midnight as closing before it opens.
 */

// Input shape only: a real calendar day and a whole party size. Hours, notice,
// window and party limit are the booking rule's (guest_slot_status). The
// restaurant's own limits are read for wording refusals: restaurantBookingLimits().
function validateReservationInput({ date, party_size }) {
  const errors = [];

  // Keep legacy digit strings, but never truncate fractions or numeric prefixes.
  const partySize = typeof party_size === 'string' && party_size.length > 0 && !/\D/.test(party_size)
    ? Number(party_size) : party_size;
  if (!Number.isSafeInteger(partySize) || partySize < 1) {
    errors.push({
      code: 'INVALID_PARTY_SIZE',
      message: 'Party size must be a whole number of at least 1 person.'
    });
  }

  // JavaScript normalizes dates such as November 31. Round-trip the calendar
  // day in UTC before applying the existing timezone and booking-window rules.
  const calendarDate = typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date)
    ? new Date(`${date}T00:00:00Z`) : null;
  if (!calendarDate || !Number.isFinite(calendarDate.getTime()) || calendarDate.toISOString().slice(0, 10) !== date) {
    errors.push({
      code: 'INVALID_DATE',
      message: 'Please provide a valid calendar date in YYYY-MM-DD format.'
    });
  }
  if (errors.length > 0) {
    return { valid: false, errors, message: errors[0].message };
  }
  return { valid: true, partySize };
}

/**
 * The restaurant's own booking limits, read where book_guest_reservation reads
 * them (reservation_settings). Voice availability and voice creation both use
 * them, so the agent never offers a slot the booking then refuses. Found live
 * on 14/11/2026: the agent said "temos disponibilidade" 46 days ahead, then the
 * booking was refused (the restaurant books 30 days ahead).
 * @returns {{ advanceBookingDays: number|null, maxPartySize: number|null }}
 */
function restaurantBookingLimits(restaurant = {}) {
  const settings = (restaurant && restaurant.reservation_settings) || {};
  const whole = value => (/^\d{1,5}$/.test(String(value ?? '')) ? Number(value) : null);
  return { advanceBookingDays: whole(settings.advance_booking_days), maxPartySize: whole(settings.max_party_size) };
}

/**
 * Format time for display (24h to 12h)
 */
function formatTime(timeStr) {
  const [hours, mins] = timeStr.split(':').map(Number);
  const period = hours >= 12 ? 'PM' : 'AM';
  const displayHours = hours % 12 || 12;
  return `${displayHours}:${String(mins).padStart(2, '0')} ${period}`;
}

/**
 * Format date for display
 */
function formatDate(dateStr) {
  const date = new Date(dateStr + 'T12:00:00');
  return date.toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric'
  });
}

/**
 * Build confirmation message with restaurant details
 */
function buildConfirmationMessage(params, restaurant, reservationId) {
  const { customer_name, party_size, date, time, special_requests } = params;
  const restaurantName = restaurant.restaurant_name || 'the restaurant';

  const formattedDate = formatDate(date);
  const formattedTime = formatTime(time);

  let message = `Your reservation at ${restaurantName} is confirmed!\n\n`;
  message += `Confirmation Number: ${reservationId}\n`;
  message += `Name: ${customer_name}\n`;
  message += `Party Size: ${party_size} guests\n`;
  message += `Date: ${formattedDate}\n`;
  message += `Time: ${formattedTime}\n`;

  if (special_requests) {
    message += `Special Requests: ${special_requests}\n`;
  }

  message += `\nWe look forward to seeing you!`;

  return message;
}

/**
 * Build short confirmation for voice response
 */
function buildVoiceConfirmation(params, restaurant, reservationId, { whatsappAccepted = false } = {}) {
  const { customer_name, party_size, date, time } = params;
  const restaurantName = restaurant.restaurant_name || 'the restaurant';
  const configuredLang = restaurant.agent_language || restaurant.language || 'pt-BR';
  const languagePrefix = String(configuredLang).toLowerCase().replace(/_/g, '-').split('-')[0];
  const lang = { pt: 'pt-BR', es: 'es', it: 'it', en: 'en' }[languagePrefix] || 'pt-BR';

  const formattedDate = new Date(`${date}T12:00:00Z`).toLocaleDateString(lang, {
    weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC'
  });
  const formattedTime = lang === 'en' ? formatTime(time) : time.substring(0, 5);

  // Disabled notices never request a send, so omit channel claims entirely.
  // A Meta API acceptance is not proof of delivery; a failed or timed-out
  // request must never become a promise that the guest will receive a message.
  const whatsappNote = restaurant.whatsapp_enabled === false ? {
    'pt-BR': '', es: '', en: '', it: '',
  } : whatsappAccepted ? {
    'pt-BR': 'Solicitamos o envio dos detalhes pelo WhatsApp. Se não chegarem, sua reserva continua válida. Até logo!',
    es: 'Solicitamos el envío de los detalles por WhatsApp. Si no llegan, su reserva sigue confirmada. ¡Hasta pronto!',
    en: 'We requested your details by WhatsApp. If they do not arrive, your reservation is still confirmed. See you soon!',
    it: "Abbiamo richiesto l'invio dei dettagli su WhatsApp. Se non arrivano, la prenotazione resta confermata. A presto!",
  } : {
    'pt-BR': 'Não consegui confirmar o envio pelo WhatsApp agora. Sua reserva está confirmada; guarde o dia e horário. Até logo!',
    es: 'No pude confirmar el envío por WhatsApp. Su reserva está confirmada; guarde la fecha y la hora. ¡Hasta pronto!',
    en: 'I could not confirm the WhatsApp message was sent. Your reservation is confirmed; please keep the date and time. See you soon!',
    it: "Non posso confermare l'invio del messaggio WhatsApp. La prenotazione è confermata; conservi data e ora. A presto!",
  };
  const confirmations = {
    'pt-BR': `Perfeito! Sua reserva no ${restaurantName} está confirmada para ${customer_name}, ` +
      `${party_size} pessoa${party_size > 1 ? 's' : ''}, no dia ${formattedDate} às ${formattedTime}. ` +
      whatsappNote['pt-BR'],
    es: `¡Perfecto! Su reserva en ${restaurantName} está confirmada para ${customer_name}, ` +
      `${party_size} persona${party_size > 1 ? 's' : ''}, el ${formattedDate} a las ${formattedTime}. ` +
      whatsappNote.es,
    en: `Perfect! Your reservation at ${restaurantName} is confirmed for ${customer_name}, ` +
      `party of ${party_size}, on ${formattedDate} at ${formattedTime}. ` +
      whatsappNote.en,
    it: `Perfetto! La prenotazione da ${restaurantName} per ${customer_name}, ` +
      `${party_size} ${party_size > 1 ? 'persone' : 'persona'}, è confermata per ${formattedDate} alle ${formattedTime}. ` +
      whatsappNote.it,
  };

  return (confirmations[lang] || confirmations['pt-BR']).trimEnd();
}

module.exports = {
  validateReservationInput,
  restaurantBookingLimits,
  buildConfirmationMessage,
  buildVoiceConfirmation,
  formatTime,
  formatDate
};
