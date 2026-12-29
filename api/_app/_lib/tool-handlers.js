/**
 * Shared Tool Handlers - Reusable business logic for voice/chat pipelines
 *
 * These functions extract the core business logic from the ElevenLabs webhook
 * handler into standalone, stateless functions. They can be called by:
 * - ElevenLabs webhook (existing)
 * - OpenAI Realtime voice pipeline (new)
 * - Any future pipeline that needs reservation tool functionality
 *
 * Each function accepts plain JS parameters (not req/res) and returns
 * a result object { success, ...data } or { success: false, error, message }.
 *
 * Conversation logging and usage tracking remain in the caller (pipeline handler),
 * NOT in these shared functions.
 */

const { createSecureLogger } = require('./secure-logger');
const { guestSendAllowed } = require('./test-mode');
const { writeInTest, TEST_ENDED } = require('./booking-guard');
const logger = createSecureLogger('ToolHandlers');

// ============================================================================
// WHATSAPP CONFIRMATION AFTER VOICE RESERVATION
// ============================================================================

/**
 * Send a WhatsApp reservation confirmation in the restaurant's language.
 * Outbound messages require an approved Meta template. A missing translation
 * may be retried with another variant of the SAME language, never a different
 * language. Network ambiguity or any other rejection must not be retried.
 */
async function sendVoiceReservationWhatsApp({ phone, restaurantName, restaurantId, reservationRecordId, reservationId, partySize, date, time, language = 'pt-BR' }) {
  const { sendTemplateMessage } = require('./whatsapp-sender');
  const { getTemplateLanguageCandidates, isTemplateTranslationMissing } = require('./whatsapp-meta-templates');

  const candidates = String(language).toLowerCase() === 'pt'
    ? ['pt_BR', 'pt'] // Existing voice confirmation template is approved in Brazilian Portuguese.
    : getTemplateLanguageCandidates(language);
  if (candidates.length === 0) return { success: false, error: 'Restaurant language is missing' };

  let formattedDate = date;
  try {
    formattedDate = new Intl.DateTimeFormat(String(language).replace(/_/g, '-'), {
      day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC',
    }).format(new Date(`${date}T12:00:00Z`));
  } catch {
    // Preserve the unambiguous ISO date if the configured locale is invalid.
  }

  const { beginConfirmation, finishConfirmation } = require('../_services/reservationWhatsAppDelivery');
  const tracking = await beginConfirmation({ restaurantId, reservationRecordId, phone });
  if (!tracking) return { success: false, error: 'Confirmation tracking unavailable; send not attempted' };
  const options = { callbackData: `reservation:${tracking.id}` };
  const bodyParameters = [restaurantName, formattedDate, time.substring(0, 5), String(partySize), reservationId];
  for (const candidate of candidates) {
    const result = await sendTemplateMessage(phone, 'reservation_confirmed', candidate, bodyParameters, options);
    if (result.success || result.ambiguo || !isTemplateTranslationMissing(result)) {
      await finishConfirmation(tracking, result);
      return result;
    }
  }
  const result = { success: false, error: 'No approved reservation template in the restaurant language' };
  await finishConfirmation(tracking, result);
  return result;
}

// ============================================================================
// GET CURRENT DATETIME
// ============================================================================

/**
 * Get current date/time information for a given timezone.
 * @param {string} timezone - IANA timezone string (e.g. 'Europe/Madrid'), defaults to 'UTC'
 * @returns {object} Date/time info with relative dates
 */
function getDateTime(timezone = 'UTC') {
  const now = new Date();

  const formatDate = (date) => {
    return date.toLocaleDateString('en-CA', { timeZone: timezone });
  };

  const formatTime = (date) => {
    return date.toLocaleTimeString('en-GB', {
      timeZone: timezone,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    });
  };

  const getDayOfWeek = (date) => {
    return date.toLocaleDateString('en-US', {
      timeZone: timezone,
      weekday: 'long'
    });
  };

  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);

  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);

  const nextWeek = new Date(now);
  nextWeek.setDate(nextWeek.getDate() + 7);

  return {
    success: true,
    timestamp: now.toISOString(),
    date: formatDate(now),
    time: formatTime(now),
    datetime: `${formatDate(now)} ${formatTime(now)}`,
    day_of_week: getDayOfWeek(now),
    timezone: timezone,
    relative_dates: {
      today: formatDate(now),
      tomorrow: formatDate(tomorrow),
      yesterday: formatDate(yesterday),
      next_week: formatDate(nextWeek)
    },
    unix_timestamp: Math.floor(now.getTime() / 1000)
  };
}

// ============================================================================
// CHECK AVAILABILITY
// ============================================================================

/**
 * Check table availability for a given date, time, and party size.
 *
 * The answer comes from the booking rule itself: public.check_guest_slots
 * (api/_lib/guest-slots.js) runs the slot checks of book_guest_reservation for
 * the requested start and the starts around it, so a time offered here is a
 * time the booking accepts. Until 15/11/2026 this had its own rule (weekday in
 * UTC, 17:00-22:00 when a day had no hours, tables occupied *now* removed from
 * every future date, pending bookings not counted, first-open/last-close
 * alternatives): in scripts/auditoria-reservas/r9-disponibilidade-voz-whatsapp.cjs
 * the booking refused 30 of its 44 "available" answers and all 18 alternatives.
 * @param {string} restaurantId - Restaurant UUID
 * @param {object} restaurant - Restaurant config object (with timezone, reservation_settings, name, etc.)
 * @param {object} params - { date, time, party_size }
 * @returns {object} Availability result
 */
async function checkAvailability(restaurantId, restaurant, { date, time, party_size }) {
  const { canAccommodateParty } = require('./supabase');
  const { checkGuestSlots, slotRefusal } = require('./guest-slots');

  if (!date || !time || !party_size) {
    return {
      success: false,
      error: true,
      message: 'Missing required parameters: date, time, and party_size are required'
    };
  }

  try {
    // Where a deposit is taken, the page books: say so before the caller gives
    // a name and hears the booking read back.
    const page = await require('./deposit-rules').depositBookingPage(restaurantId, 'voice');
    if (page) return page;

    const { validateReservationInput, restaurantBookingLimits } = require('./reservation-validator');
    const validation = validateReservationInput({ date, party_size });
    if (!validation.valid) {
      return { success: false, available: false, error: validation.errors[0].code, message: validation.message };
    }
    if (typeof time !== 'string' || time.length !== 5 || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) {
      return { success: false, available: false, error: 'INVALID_TIME', message: 'Please provide a valid time in HH:MM format.' };
    }
    const { partySize } = validation;
    const timezone = restaurant.timezone || 'America/Sao_Paulo';

    logger.info(`AVAILABILITY CHECK for ${restaurant.name}`, {
      language: restaurant.agent_language || restaurant.language,
      voice_id: restaurant.voice_id
    });

    // The requested start first, then up to two hours either side on the same
    // day, every 30 minutes: one call answers the time and the alternatives.
    const requested = Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
    const around = [];
    for (let offset = -120; offset <= 120; offset += 30) {
      const minutes = requested + offset;
      if (offset !== 0 && minutes >= 0 && minutes < 24 * 60) around.push(minutes);
    }
    const clock = minutes => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
    const starts = [time, ...around.map(clock)].map(t => `${date}T${t}`);
    const answer = await checkGuestSlots(restaurantId, partySize, starts);
    if (!answer.ok) {
      logger.error('check_availability: booking rule unavailable', { status: answer.status });
      return {
        success: false,
        error: true,
        message: 'Unable to check availability at this time. Please call us directly.'
      };
    }

    const [slot, ...others] = answer.slots;
    const alternative_times = others
      .filter(other => other.status === 'ok')
      .sort((x, y) => Math.abs(requested - Number(x.time.slice(0, 2)) * 60 - Number(x.time.slice(3, 5)))
        - Math.abs(requested - Number(y.time.slice(0, 2)) * 60 - Number(y.time.slice(3, 5))))
      .slice(0, 3)
      .map(other => ({ time: other.time, message: `${other.time} is available` }));

    if (slot.status !== 'ok') {
      const refusal = slotRefusal(slot.status, { timezone, limits: restaurantBookingLimits(restaurant), partySize, time });
      // Date and limit refusals keep their long-standing shape (success: false)
      // so the agent restates them; hours and seats are an ordinary "no".
      const dateOrLimit = ['PAST_DATE', 'TOO_FAR', 'PARTY_TOO_LARGE'].includes(refusal.code);
      const result = {
        success: !dateOrLimit,
        available: false,
        error: refusal.code,
        message: refusal.message,
        details: { requested_time: time, party_size: partySize, seats_available: slot.seats_available ?? null },
        alternative_times
      };
      logger.info('check_availability response:', result);
      return result;
    }

    // Seats are free for the whole sitting; the tables must also combine for
    // this party (the booking rule counts seats, not table combinations).
    const durationMinutes = Math.max(30, Math.min(
      Number(restaurant.average_dining_duration_minutes || restaurant.avg_dining_duration_minutes) || 90, 360));
    const accommodationCheck = await canAccommodateParty(restaurantId, partySize, { date, time, durationMinutes });

    if (accommodationCheck.can_accommodate) {
      const result = {
        success: true,
        available: true,
        message: `Yes, we have space for ${partySize} guests on ${date} at ${time}. Would you like to make a reservation?`,
        details: {
          estimated_duration: `${durationMinutes} minutes`,
          can_accommodate: true
        }
      };
      logger.info('check_availability response:', result);
      return result;
    }

    const maxCap = accommodationCheck.max_capacity;
    const result = {
      success: true,
      available: false,
      message: maxCap
        ? `Sorry, the largest party we can seat is ${maxCap} guests. We cannot accommodate a party of ${partySize}.`
        : `Sorry, we cannot accommodate a party of ${partySize} at the moment.`,
      details: {
        requested_time: time,
        party_size: partySize
      },
      alternative_times
    };
    logger.info('check_availability response:', result);
    return result;
  } catch (error) {
    logger.error('check_availability error:', error);
    return {
      success: false,
      error: true,
      message: 'Unable to check availability at this time. Please call us directly.'
    };
  }
}

// ============================================================================
// CREATE RESERVATION
// ============================================================================

// The booking rule's refusals (guest_slot_status inside book_guest_reservation).
// They use the same words as check_availability (slotRefusal), so the agent
// hears one reason per slot whichever tool asked.
const RULE_REFUSALS = new Set(['past_slot', 'too_soon', 'too_far', 'outside_hours', 'too_late', 'party_too_large', 'timezone_unavailable']);

/**
 * Create a new reservation. The tables are chosen here; the booking itself is
 * admitted by public.book_guest_reservation, which locks the restaurant and
 * re-checks seats and the chosen tables in the same transaction as the insert.
 * @param {string} restaurantId - Restaurant UUID
 * @param {object} restaurant - Restaurant config object
 * @param {object} params - { date, time, party_size, customer_name, customer_phone, customer_email, special_requests }
 * @returns {object} Reservation result
 */
async function createReservation(restaurantId, restaurant, params, trustedContext = {}) {
  const { validateReservationInput, restaurantBookingLimits, buildVoiceConfirmation } = require('./reservation-validator');
  const { slotRefusal } = require('./guest-slots');
  const {
    canAccommodateParty,
    bookGuestReservation,
    generateReservationId
  } = require('./supabase');

  const { date, time, party_size, customer_name, customer_phone, customer_email, special_requests } = params;
  const restaurantName = restaurant.restaurant_name || restaurant.name || 'the restaurant';

  logger.info(`CreateReservation: Processing for ${restaurantName}:`, { date, time, party_size, customer_name });

  // Where a deposit is taken, the page books (owner's rule of 29/12/2026).
  const page = await require('./deposit-rules').depositBookingPage(restaurantId, 'voice');
  if (page) return page;

  // Validate required fields
  if (!date || !time || !party_size || !customer_name || !customer_phone) {
    return {
      success: false,
      error: 'missing_fields',
      message: `I need a few more details to complete your reservation at ${restaurantName}. Please provide the date, time, party size, your name, and phone number.`
    };
  }

  try {
    // Repeated confirmation must reuse the first booking, even if it filled
    // the last table. The unique external-ID index also protects insert races.
    const { voiceBookingKey, getVoiceBooking, replayVoiceBooking } = require('./voice-booking-idempotency');
    const bookingKey = trustedContext.conversationId === undefined ? null : voiceBookingKey(trustedContext.conversationId);
    const replayCommittedBooking = async () => {
      if (!bookingKey) return null;
      const existing = await getVoiceBooking(restaurantId, bookingKey, customer_phone);
      return existing ? replayVoiceBooking(existing, params, restaurant) : null;
    };
    const replay = await replayCommittedBooking();
    if (replay) return replay;
    // Only the form of the input is checked here. Hours, notice, window and
    // party limit belong to the booking rule below. Until 20/12/2026 a
    // JavaScript copy ran first: it read a close after midnight (00:30) as
    // closing before opening and refused every time check_availability had
    // offered, and it set a 90-day window where the restaurant set none
    // (scripts/auditoria-reservas/r14-copia-do-validador.cjs).
    const input = validateReservationInput({ date, party_size });
    // HH:MM, or HH:MM:00 as the old check accepted (timezone.localSlotToInstant).
    const badTime = typeof time !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d(?::00)?$/.test(time);
    if (!input.valid || badTime) {
      const committed = await replayCommittedBooking();
      if (committed) return committed;
      const error = input.valid ? 'INVALID_TIME' : input.errors[0].code;
      logger.info('CreateReservation: invalid input:', { error });
      return {
        success: false,
        error,
        message: input.valid ? 'Please provide a valid time in HH:MM format.' : input.message,
        restaurant_name: restaurantName
      };
    }
    // A date before today in the restaurant's zone is past in the rule too
    // (past_slot), so it is refused here without a table check or a booking
    // call, as the booking page does. A missing or unreadable zone is left to
    // the rule, so this can never refuse what the rule accepts.
    let localToday = null;
    try { localToday = restaurant.timezone ? require('./timezone').getLocalDate(restaurant.timezone) : null; } catch (_) { localToday = null; }
    if (localToday && date < localToday) {
      const committed = await replayCommittedBooking();
      if (committed) return committed;
      const refusal = slotRefusal('past_slot', { timezone: restaurant.timezone });
      return { success: false, error: refusal.code, message: refusal.message, restaurant_name: restaurantName };
    }

    const durationMinutes = restaurant.average_dining_duration_minutes || restaurant.avg_dining_duration_minutes || 90;
    const reservationId = generateReservationId();
    const fields = {
      reservation_id: reservationId,
      date: date,
      time: time,
      party_size: parseInt(party_size),
      customer_name: customer_name,
      customer_phone: customer_phone,
      customer_email: customer_email || null,
      special_requests: special_requests || '',
      source: 'voice_ai',
      notes: 'Created via AI Voice System'
    };

    // Choose tables, then book under the restaurant lock. 'table_taken' means a
    // booking committed in between took a chosen table: choose again with
    // fresh data (bounded; each retry sees at least one more committed booking).
    let booked;
    for (let attempt = 0; attempt < 3; attempt++) {
      const accommodationCheck = await canAccommodateParty(
        restaurantId,
        parseInt(party_size),
        { date, time, durationMinutes }
      );
      if (!accommodationCheck.can_accommodate) {
        const committed = await replayCommittedBooking();
        if (committed) return committed;
        const maxCap = accommodationCheck.max_capacity;
        const capacityMsg = maxCap
          ? `The largest party we can seat is ${maxCap} guests.`
          : `We cannot accommodate a party of ${party_size}.`;
        return {
          success: false,
          error: 'no_availability',
          message: `Sorry, ${restaurantName} cannot accommodate a party of ${party_size}. ${capacityMsg} Would you like to book for a smaller group, or would you prefer to call us directly?`,
          restaurant_name: restaurantName
        };
      }
      const book = () => bookGuestReservation(
        restaurantId,
        // Link the specific tables that will be used — enables real-time floor plan sync
        { ...fields, table_ids: accommodationCheck.table_ids || [] },
        bookingKey ? { externalId: bookingKey } : {}
      );
      // The voice test of a demo: its restaurant can become real during the call.
      booked = restaurant.is_demo === true
        ? await writeInTest(restaurantId, 'reservations', async () => {
          const answer = await book();
          return { ...answer, inserted: answer.status === 'created' ? ['id', answer.data.id] : null };
        })
        : await book();
      if (!booked) return { success: false, error: 'test_ended', message: TEST_ENDED, restaurant_name: restaurantName };
      if (booked.status !== 'table_taken') break;
    }

    if (booked.status !== 'created') {
      // Same conversation already booked (a retry raced this one), or the
      // last seats went to another booking: the committed booking wins.
      if (['existing', 'cancelled_intent', 'unavailable', 'table_taken'].includes(booked.status)) {
        const committed = await replayCommittedBooking();
        if (committed) return committed;
      }
      if (booked.status === 'unavailable' || booked.status === 'table_taken') {
        // The check above passed; another booking took the room meanwhile.
        return {
          success: false,
          error: 'no_availability',
          message: `Sorry, ${restaurantName} has just filled up for ${party_size} at ${time} on ${date}. Would you like to try another time?`,
          restaurant_name: restaurantName
        };
      }
      if (RULE_REFUSALS.has(booked.status)) {
        const committed = await replayCommittedBooking();
        if (committed) return committed;
        // A date refusal names today, so the agent can correct a guessed year.
        const refusal = slotRefusal(booked.status, {
          timezone: restaurant.timezone || 'America/Sao_Paulo',
          limits: restaurantBookingLimits(restaurant),
          partySize: parseInt(party_size),
          time,
        });
        logger.info('CreateReservation: refused by the booking rule:', { status: booked.status });
        return { success: false, error: refusal.code, message: refusal.message, restaurant_name: restaurantName };
      }
      logger.error('CreateReservation: booking failed:', { status: booked.status, error: booked.error });
      return {
        success: false,
        error: true,
        message: 'I apologize, but something went wrong. Please try again or call us directly.',
        restaurant_name: restaurantName
      };
    }

    // AGUARDADO com teto de 3s. Era fire-and-forget, mas o chamador
    // (elevenlabs-webhook) responde logo depois desta linha e a lambda congela:
    // a confirmação morria calada e o cliente desligava sem NADA — porque
    // buildVoiceConfirmation abaixo omite o código de propósito, contando que o
    // WhatsApp chegue. Sem ele não há código, nem botões Confirmar/Cancelar (que
    // alimentam a detecção de no-show), e a resposta ainda diz success: true.
    // Teto menor que os 5s usados no resto do projeto porque aqui é chamada de
    // voz ao vivo — teto estourado vira silêncio na linha com o cliente.
    // Honor an explicit owner opt-out before tracking or contacting WhatsApp.
    // Older internal callers without this flag retain their existing behavior.
    let whatsappResult;
    let testModeSuppressed = false;
    let sendSkipped = false;
    const whatsappOn = restaurant.whatsapp_enabled !== false;
    const normalizedPhone = customer_phone.startsWith('+') ? customer_phone : `+${customer_phone}`;
    if (whatsappOn) {
      // A test restaurant sends only to its visitor's verified phone.
      const gate = await guestSendAllowed(restaurantId, normalizedPhone);
      if (!gate.allowed) {
        sendSkipped = true;
        if (gate.reason === 'test_mode') {
          logger.info('Test mode: guest send suppressed');
          testModeSuppressed = true;
        } else {
          // Could not tell: no send, and nothing is reported as test mode.
          logger.warn('Guest send skipped: test mode could not be checked');
        }
      }
    }
    if (whatsappOn && !sendSkipped) {
      let confirmationTimeout;
      whatsappResult = await Promise.race([
        sendVoiceReservationWhatsApp({
          phone: normalizedPhone,
          restaurantName,
          restaurantId,
          reservationId,
          reservationRecordId: booked.data.id,
          customerName: customer_name,
          partySize: party_size,
          date,
          time,
          language: restaurant.agent_language || restaurant.language || 'pt-BR'
        }).catch(err => {
          logger.warn('WhatsApp confirmation failed (non-fatal):', err.message);
          return { success: false };
        }),
        new Promise((resolve) => { confirmationTimeout = setTimeout(() => resolve({ success: false, timeout: true }), 3000); }),
      ]);
      clearTimeout(confirmationTimeout);
      if (!whatsappResult?.success) {
        logger.warn('WhatsApp confirmation was not accepted before the voice response');
      }
    }

    // Tell the caller what we actually know about the WhatsApp request.
    const confirmationMessage = buildVoiceConfirmation(
      { customer_name, party_size, date, time, special_requests },
      restaurant,
      reservationId,
      { whatsappAccepted: whatsappResult?.success === true }
    );

    return {
      success: true,
      reservation_id: reservationId,
      restaurant_name: restaurantName,
      message: confirmationMessage,
      ...(testModeSuppressed ? { test_mode: true } : {})
    };
  } catch (error) {
    logger.error('CreateReservation Error:', error);
    return {
      success: false,
      error: true,
      message: 'I apologize, but something went wrong. Please try again or call us directly.'
    };
  }
}

// ============================================================================
// LOOKUP RESERVATION
// ============================================================================

/**
 * Look up an existing reservation by phone, name, or reservation ID.
 * @param {string} restaurantId - Restaurant UUID
 * @param {object} params - { phone, name, reservation_id }
 * @returns {object} Lookup result with reservation details
 */
// Guest proof for phone channels (audit 2026-11-11, F4). These handlers serve
// each restaurant's own ElevenLabs agent and the OpenAI voice server. The
// caller is whoever is speaking; every argument is model-authored from speech.
// Before this, a name alone returned another guest's phone, e-mail and code,
// and a code alone cancelled or rescheduled the booking.
// - Lookup needs the COMPLETE receipt code AND the booking's phone, verified by
//   mutate_guest_reservation('verify'); the answer omits phone and e-mail.
// - Changes and cancellations are refused by phone, exactly like the shared
//   line (api/_lib/shared-voice-guest.js): no trusted readback consent exists.
const PHONE_CHANGE_POLICY = 'Reservation changes and cancellations are currently unavailable by phone. Please use the customer portal or contact the restaurant.';
const LOOKUP_PROOF_REQUIRED = 'To look up a reservation, please give the complete confirmation code from your receipt and the phone number used for the booking.';

function phoneChangeRefusal() {
  return { success: false, changed: false, action_unavailable: true, requires_secure_confirmation: true,
    error: { code: 'action_unavailable', message: PHONE_CHANGE_POLICY }, message: PHONE_CHANGE_POLICY };
}

async function lookupReservation(restaurantId, { phone, reservation_id } = {}) {
  const code = typeof reservation_id === 'string' ? reservation_id.trim() : '';
  const spoken = typeof phone === 'string' ? phone.trim() : '';
  if (!restaurantId || !code || !spoken) {
    return { success: true, found: false, verification_required: true, message: LOOKUP_PROOF_REQUIRED };
  }
  const { verifyGuestReservation } = require('./reservation-mutations');
  const attempt = customerPhone => verifyGuestReservation({ restaurantId, reservationId: code, customerPhone });
  let result = await attempt(spoken);
  // A Brazilian caller often says the number without the country code.
  const digits = spoken.replace(/\D/g, '');
  if (!result.success && result.error?.code === 'verification_failed' && !spoken.startsWith('+') &&
      (digits.length === 10 || digits.length === 11)) {
    result = await attempt(`+55${digits}`);
  }
  if (!result.success) {
    if (result.error?.code === 'verification_failed') {
      return { success: true, found: false, verification_required: true,
        message: 'No reservation matches that confirmation code and phone number.' };
    }
    return { success: false, error: true, message: 'Unable to look up the reservation right now. Please call the restaurant directly.' };
  }
  const r = result.reservation;
  return {
    success: true, found: true, count: 1,
    reservations: [{ reservation_id: r.reservation_id, customer_name: r.customer_name, party_size: r.party_size,
      date: r.date, time: r.time, status: r.status }],
  };
}

// ============================================================================
// MODIFY / CANCEL RESERVATION — refused by phone (see the policy above)
// ============================================================================

async function modifyReservation() {
  return phoneChangeRefusal();
}

async function cancelReservation() {
  return phoneChangeRefusal();
}

// ============================================================================
// GET WAIT TIME
// ============================================================================

/**
 * Get current estimated wait time for a restaurant.
 * @param {string} restaurantId - Restaurant UUID
 * @returns {object} Wait time estimate
 */
async function getWaitTime(restaurantId) {
  const { getReservations, getRestaurantInfo } = require('./supabase');

  try {
    // Get restaurant info for capacity
    const restaurantResult = await getRestaurantInfo(restaurantId);
    if (!restaurantResult.success) {
      return {
        success: false,
        error: true,
        message: 'Unable to calculate wait time at this time. Please call us directly.'
      };
    }

    const restaurant = restaurantResult.data.records[0];
    if (!restaurant) {
      return {
        success: false,
        error: true,
        message: 'Restaurant configuration not found'
      };
    }

    const capacity = restaurant.capacity || restaurant.fields?.Capacity || 60;

    // Get today's reservations
    const today = new Date().toISOString().split('T')[0];
    const reservationsResult = await getReservations(restaurantId, { date: today });

    if (!reservationsResult.success) {
      return {
        success: false,
        error: true,
        message: 'Unable to calculate wait time at this time. Please call us directly.'
      };
    }

    // Calculate current occupancy
    const now = new Date();
    const currentHour = now.getHours();
    const currentMinute = now.getMinutes();
    const nowTime = currentHour * 60 + currentMinute;

    let upcomingReservations = 0;
    reservationsResult.data.records.forEach(record => {
      const timeStr = record.time || record.fields?.Time || '';
      if (!timeStr) return;

      const [hour, minute] = timeStr.split(':').map(Number);
      if (isNaN(hour) || isNaN(minute)) return;

      const resTime = hour * 60 + minute;
      const timeDiff = resTime - nowTime;

      // Count reservations within next 2 hours
      if (timeDiff >= 0 && timeDiff <= 120) {
        upcomingReservations++;
      }
    });

    // Calculate occupancy and wait time
    const occupancy = upcomingReservations / capacity;
    let waitMinutes = 10;

    if (occupancy > 0.8) {
      waitMinutes = 30 + Math.floor(Math.random() * 15);
    } else if (occupancy > 0.6) {
      waitMinutes = 20 + Math.floor(Math.random() * 10);
    } else if (occupancy > 0.4) {
      waitMinutes = 15 + Math.floor(Math.random() * 5);
    }

    // Add extra time during peak hours (6 PM - 8 PM)
    const isPeakHour = (currentHour >= 18 && currentHour <= 20);
    if (isPeakHour) {
      waitMinutes += 10;
    }

    return {
      success: true,
      estimated_wait_minutes: waitMinutes,
      message: `Current estimated wait time is ${waitMinutes} minutes`,
      is_peak_hour: isPeakHour,
      occupancy_percentage: Math.round(occupancy * 100)
    };
  } catch (error) {
    logger.error('get_wait_time error:', error);
    return {
      success: false,
      error: true,
      message: 'Unable to calculate wait time at this time. Please call us directly.'
    };
  }
}

// ============================================================================
// IDENTIFY RESTAURANT
// ============================================================================

/**
 * Identify which restaurant the customer wants to book at (multi-tenant mode).
 * @param {string} restaurant_name - Name the customer provided
 * @param {string} sender_phone - Customer's phone number
 * @param {string} conversation_id - Current conversation ID
 * @returns {object} Restaurant identification result
 */
async function identifyRestaurant(restaurant_name, sender_phone, conversation_id) {
  const { getRestaurantByName, getAllActiveRestaurants } = require('./restaurant-registry');
  const { getOrCreateSession, setSessionRestaurant, getSessionByPhone } = require('./whatsapp-sessions');

  const MULTI_TENANT_MODE = process.env.MULTI_TENANT_MODE === 'true';

  logger.info('identify_restaurant called:', { restaurant_name, sender_phone, conversation_id });

  if (!MULTI_TENANT_MODE) {
    return {
      success: false,
      error: 'Multi-tenant mode not enabled',
      message: 'Restaurant identification is not available in single-tenant mode.'
    };
  }

  try {
    // Get or create session for this sender
    const session = await getOrCreateSession(sender_phone, conversation_id);

    if (!session) {
      return {
        success: false,
        error: 'Session error',
        message: 'Unable to create conversation session. Please try again.'
      };
    }

    // If session already has a confirmed restaurant, return it
    if (session.restaurant_confirmed && session.restaurant) {
      logger.info(`Session already has restaurant: ${session.restaurant.restaurant_name}`);
      return {
        success: true,
        restaurant_identified: true,
        restaurant_name: session.restaurant.restaurant_name,
        restaurant_id: session.restaurant.id,
        message: `Continuing with ${session.restaurant.restaurant_name}. How can I help you with your reservation?`
      };
    }

    // If no restaurant name provided, ask for it
    if (!restaurant_name) {
      const allRestaurants = await getAllActiveRestaurants();
      const restaurantList = allRestaurants.map(r => r.restaurant_name).join(', ');

      return {
        success: false,
        restaurant_identified: false,
        needs_restaurant_name: true,
        message: `Which restaurant would you like to make a reservation at? Available restaurants: ${restaurantList || 'Please contact support to configure restaurants.'}`,
        available_restaurants: allRestaurants.map(r => r.restaurant_name)
      };
    }

    // Try to match the restaurant name
    const matchResult = await getRestaurantByName(restaurant_name);

    // High confidence match
    if (matchResult.match && matchResult.confidence >= 0.8) {
      const updatedSession = await setSessionRestaurant(session.id, matchResult.match.id);

      logger.info(`Restaurant identified: ${matchResult.match.restaurant_name} (confidence: ${matchResult.confidence})`);

      return {
        success: true,
        restaurant_identified: true,
        restaurant_name: matchResult.match.restaurant_name,
        restaurant_id: matchResult.match.id,
        confidence: matchResult.confidence,
        message: `Great! I'll help you with your reservation at ${matchResult.match.restaurant_name}. What date and time would you like to book?`
      };
    }

    // Medium confidence - confirm with user
    if (matchResult.match && matchResult.confidence >= 0.5) {
      return {
        success: false,
        restaurant_identified: false,
        needs_confirmation: true,
        suggested_restaurant: matchResult.match.restaurant_name,
        confidence: matchResult.confidence,
        message: `Did you mean ${matchResult.match.restaurant_name}? Please confirm or tell me the correct restaurant name.`
      };
    }

    // Multiple possible matches
    if (matchResult.needsDisambiguation && matchResult.matches) {
      const options = matchResult.matches.map(m => m.restaurant_name).slice(0, 5);

      return {
        success: false,
        restaurant_identified: false,
        needs_clarification: true,
        possible_matches: options,
        message: `I found several restaurants matching "${restaurant_name}": ${options.join(', ')}. Which one did you mean?`
      };
    }

    // No match found
    const allRestaurants = await getAllActiveRestaurants();
    const restaurantList = allRestaurants.map(r => r.restaurant_name).slice(0, 10).join(', ');

    return {
      success: false,
      restaurant_identified: false,
      not_found: true,
      message: `I couldn't find a restaurant called "${restaurant_name}". Available restaurants: ${restaurantList || 'No restaurants configured.'}`,
      available_restaurants: allRestaurants.map(r => r.restaurant_name)
    };
  } catch (error) {
    logger.error('identify_restaurant error:', error);
    return {
      success: false,
      error: true,
      message: 'Unable to identify restaurant at this time. Please try again or call us directly.'
    };
  }
}

module.exports = {
  getDateTime,
  checkAvailability,
  createReservation,
  lookupReservation,
  modifyReservation,
  cancelReservation,
  getWaitTime,
  identifyRestaurant
};
