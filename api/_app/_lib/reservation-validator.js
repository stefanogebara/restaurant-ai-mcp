/**
 * Reservation Validator
 *
 * Validates reservation requests against restaurant configuration:
 * - Business hours
 * - Holidays
 * - Party size limits
 * - Advance booking limits
 */

// Shared input shape only. Availability must not acquire create-only booking
// windows or business-hours policy by calling the full validator. The
// restaurant's own limits are shared on purpose: restaurantBookingLimits().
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
 * The SQL rule: the local date may be at most `days` calendar days after
 * today in the restaurant's zone. No limit when `days` is null.
 */
function isBeyondBookingWindow(date, days, timezone, now = new Date()) {
  if (days === null || days === undefined) return false;
  const { utcToLocalDate } = require('./timezone');
  const last = new Date(`${utcToLocalDate(now, timezone)}T00:00:00Z`);
  last.setUTCDate(last.getUTCDate() + days);
  return date > last.toISOString().slice(0, 10);
}

/**
 * Validate a reservation request against restaurant configuration
 * @param {object} params - Reservation parameters
 * @param {object} restaurant - Restaurant configuration from registry
 * @returns {object} Validation result with success/error
 */
function validateReservation(params, restaurant) {
  const { date, time } = params;
  const input = validateReservationInput(params);
  if (!input.valid) return input;
  const { partySize } = input;
  const errors = [];

  // Get restaurant config with defaults. Since 20/12/2026 the only caller is
  // the host's reservations API (reservations.js), which passes the stored
  // limits as max_party_size / max_advance_days. Guest channels ask the
  // booking rule instead (guest_slot_status).
  const limits = restaurantBookingLimits(restaurant);
  const config = {
    business_hours: restaurant.business_hours || getDefaultBusinessHours(),
    holidays: restaurant.holidays || [],
    timezone: restaurant.timezone || 'America/Sao_Paulo',
    // max_party_size is only enforced when explicitly set by the restaurant.
    // Physical capacity limits are enforced by canAccommodateParty() using real table data.
    max_party_size: restaurant.max_party_size || limits.maxPartySize || null,
    // The host's reservations API keeps one hour of notice.
    min_advance_hours: restaurant.min_advance_hours ?? 1,
    // No window when the restaurant set none, as in the booking rule (it
    // was 90 days here until 20/12/2026).
    max_advance_days: restaurant.max_advance_days || limits.advanceBookingDays
  };

  // The slot is a wall-clock time in the restaurant's zone. Parsing it with
  // new Date(`${date}T${time}`) read it in the server's zone (UTC in
  // production): at 17:00 in São Paulo, 19:00 tonight was "in the past".
  const { localSlotToInstant, restaurantTodayHint } = require('./timezone');
  const requestedDateTime = localSlotToInstant(date, time, config.timezone);
  if (!requestedDateTime) {
    return {
      valid: false,
      errors: [{ code: 'INVALID_TIME', message: 'Please provide a valid time in HH:MM format for that date.' }],
      message: 'Please provide a valid time in HH:MM format for that date.'
    };
  }
  const now = new Date();

  // 1. Check if date is in the past
  if (requestedDateTime < now) {
    errors.push({
      code: 'PAST_DATE',
      message: `The requested date and time is in the past. ${restaurantTodayHint(config.timezone, now)}`
    });
  }

  // 2. Check minimum advance booking time
  const hoursUntilReservation = (requestedDateTime - now) / (1000 * 60 * 60);
  if (hoursUntilReservation < config.min_advance_hours && hoursUntilReservation > 0) {
    errors.push({
      code: 'TOO_SOON',
      message: `Reservations must be made at least ${config.min_advance_hours} hour(s) in advance.`
    });
  }

  // 3. Check maximum advance booking days, by calendar day in the restaurant's
  // zone, as book_guest_reservation counts them.
  if (isBeyondBookingWindow(date, config.max_advance_days, config.timezone, now)) {
    errors.push({
      code: 'TOO_FAR',
      message: `Reservations can only be made up to ${config.max_advance_days} days in advance. ${restaurantTodayHint(config.timezone, now)}`
    });
  }

  // 4. Check party size — only enforce if restaurant has set an explicit cap.
  // Physical table capacity is checked separately via canAccommodateParty().
  if (config.max_party_size && partySize > config.max_party_size) {
    errors.push({
      code: 'PARTY_TOO_LARGE',
      message: `We can accommodate parties up to ${config.max_party_size} guests. For larger groups, please call us directly.`
    });
  }

  // 5. Check if restaurant is open on this day
  const dayOfWeek = requestedDateTime.toLocaleDateString('en-US', {
    weekday: 'long',
    timeZone: config.timezone
  }).toLowerCase();

  // business_hours can be an array of {day, is_open, ...} or an object keyed by day name
  const dayHours = Array.isArray(config.business_hours)
    ? config.business_hours.find(d => d.day && d.day.toLowerCase() === dayOfWeek)
    : config.business_hours[dayOfWeek];

  if (!dayHours || dayHours.is_open === false) {
    errors.push({
      code: 'CLOSED_DAY',
      message: `Sorry, the restaurant is closed on ${dayOfWeek}s.`
    });
  } else {
    // 6. Check if time is within business hours
    const requestedTime = time;
    const openTime = dayHours.open || dayHours.open_time || (dayHours.periods?.[0]?.open) || '11:00';
    const closeTime = dayHours.close || dayHours.close_time || (dayHours.periods?.[dayHours.periods.length - 1]?.close) || '22:00';

    if (requestedTime < openTime) {
      errors.push({
        code: 'BEFORE_OPEN',
        message: `The restaurant opens at ${formatTime(openTime)} on ${dayOfWeek}s. Please choose a later time.`
      });
    }

    // Allow reservations up to 1.5 hours before closing
    const lastReservationTime = subtractTime(closeTime, 90);
    if (requestedTime > lastReservationTime) {
      errors.push({
        code: 'TOO_LATE',
        message: `Last reservations are accepted at ${formatTime(lastReservationTime)} on ${dayOfWeek}s (we close at ${formatTime(closeTime)}).`
      });
    }
  }

  // 7. Check for holidays
  const dateStr = date; // Already in YYYY-MM-DD format
  const holiday = config.holidays.find(h => h.date === dateStr);

  if (holiday) {
    errors.push({
      code: 'HOLIDAY',
      message: `Sorry, the restaurant is closed on ${holiday.name} (${formatDate(date)}).`
    });
  }

  // Return validation result
  if (errors.length > 0) {
    return {
      valid: false,
      errors,
      message: errors[0].message // Primary error message for the user
    };
  }

  return {
    valid: true,
    config,
    message: null
  };
}

/**
 * Get default business hours
 */
function getDefaultBusinessHours() {
  return {
    monday: { open: '11:00', close: '22:00', is_open: true },
    tuesday: { open: '11:00', close: '22:00', is_open: true },
    wednesday: { open: '11:00', close: '22:00', is_open: true },
    thursday: { open: '11:00', close: '22:00', is_open: true },
    friday: { open: '11:00', close: '23:00', is_open: true },
    saturday: { open: '11:00', close: '23:00', is_open: true },
    sunday: { open: '12:00', close: '21:00', is_open: true }
  };
}

/**
 * Subtract minutes from a time string
 */
function subtractTime(timeStr, minutes) {
  let [hours, mins] = timeStr.split(':').map(Number);
  // Treat 00:00 as 24:00 (midnight closing = end of day, not start)
  if (hours === 0 && mins === 0) hours = 24;
  const totalMins = hours * 60 + mins - minutes;
  const newHours = Math.floor(totalMins / 60);
  const newMins = totalMins % 60;
  return `${String(newHours).padStart(2, '0')}:${String(newMins).padStart(2, '0')}`;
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
  isBeyondBookingWindow,
  validateReservation,
  buildConfirmationMessage,
  buildVoiceConfirmation,
  formatTime,
  formatDate,
  getDefaultBusinessHours
};
