const {
  createReservation,
  generateReservationId,
  findReservation,
  updateReservation,
  cancelReservation: airtableCancelReservation,
  getReservations,
  supabaseAdmin
} = require('./_lib/supabase');

// Authentication
const { verifyAuth } = require('./_lib/auth');

// Use heuristic model for restaurant-specific predictions (more accurate than hotel-trained Lambda)
const { calculateRiskScore, getRecommendedIntervention } = require('./_services/mlRiskScoring');
const { logReservationCreated, logCustomerCancelled } = require('./_ml/data-logger');

// Twilio for SMS confirmations
const twilio = require('twilio');

// CORS utility for secure cross-origin requests
const { setWebhookCors, handlePreflight } = require('./_lib/cors');

// Subscription middleware for reservation limits
const { checkSubscription, checkReservationLimits } = require('./_lib/subscription-middleware');

// Rate limiting
const { checkAndApplyRateLimit, rejectOversizedBody } = require('./_lib/rate-limit');

// Usage tracking (fire-and-forget)
const { trackUsage } = require('./_lib/usage-tracking');

// Timezone conversions
const { getLocalDate } = require('./_lib/timezone');

// Secure structured logging
const { createSecureLogger } = require('./_lib/secure-logger');
const { guestSendAllowed, guestEmailDecision } = require('./_lib/test-mode');
const { initSentry, captureException } = require('./_lib/sentry');
initSentry();
const logger = createSecureLogger('Reservations');

// A blocked guest send: test mode is an info line, a failed check is a warning.
function logSkippedSend(gate) {
  if (gate.allowed) return;
  if (gate.reason === 'test_mode') logger.info('Test mode: guest send suppressed');
  else logger.warn('Send skipped: test-mode check failed');
}

// Guest memory (fire-and-forget memory creation from booking requests)
const { createMemory } = require('./_services/guestMemory');

// WhatsApp confirmation for customers
const { isWhatsAppConfigured, sendReservationConfirmation } = require('./_lib/whatsapp-sender');

// Email notifications
const { sendReservationModificationEmail, sendReservationConfirmationEmail, sendReservationCancellationEmail } = require('./_lib/email');

// The booking rule (hours, notice, window, party limit), the one every guest
// channel asks, and the calendar-date check
const { validateReservationInput, restaurantBookingLimits } = require('./_lib/reservation-validator');
const { checkHostSlots, slotRefusal } = require('./_lib/guest-slots');

// Input sanitization
const { sanitizeStringXSS } = require('./_lib/validation');
const {
  getMissingReservationCreateFields,
  isValidReservationDate,
  isValidReservationTime,
  normalizeReservationCreateInput,
  normalizeReservationModifyInput,
} = require('../../shared/reservation-contract.cjs');

// ============================================================================
// SMS CONFIRMATION HELPER
// ============================================================================
async function sendReservationConfirmationSMS(customerPhone, reservationDetails) {
  const { reservationId, customerName, partySize, date, time, restaurantName } = reservationDetails;

  // Skip if Twilio not configured
  if (!process.env.TWILIO_ACCOUNT_SID || !process.env.TWILIO_AUTH_TOKEN || !process.env.TWILIO_PHONE_NUMBER) {
    logger.info('Twilio not configured, skipping SMS confirmation');
    return { success: false, reason: 'twilio_not_configured' };
  }

  // Validate phone number (basic check)
  if (!customerPhone || customerPhone.length < 10) {
    logger.info('Invalid phone number, skipping SMS', { phone: customerPhone });
    return { success: false, reason: 'invalid_phone' };
  }

  try {
    const twilioClient = twilio(
      process.env.TWILIO_ACCOUNT_SID,
      process.env.TWILIO_AUTH_TOKEN
    );

    // Format phone number (ensure it starts with +)
    let formattedPhone = customerPhone.replace(/\D/g, ''); // Remove non-digits
    if (!formattedPhone.startsWith('+')) {
      // Assume US number if no country code
      if (formattedPhone.length === 10) {
        formattedPhone = '+1' + formattedPhone;
      } else if (!formattedPhone.startsWith('1') && formattedPhone.length === 11) {
        formattedPhone = '+' + formattedPhone;
      } else {
        formattedPhone = '+' + formattedPhone;
      }
    }

    const message = await twilioClient.messages.create({
      body: `${restaurantName || 'Seatable'}: ${customerName}, ${partySize}p on ${date} at ${time}. Conf# ${reservationId}`,
      from: process.env.TWILIO_PHONE_NUMBER,
      to: formattedPhone
    });

    logger.info(`SMS confirmation sent to ${formattedPhone}`, { messageSid: message.sid });
    return { success: true, messageSid: message.sid };
  } catch (error) {
    logger.error('Error sending SMS confirmation', error);
    return { success: false, reason: error.message };
  }
}

module.exports = async (req, res) => {
  // Use webhook CORS since this is called by ElevenLabs and client
  setWebhookCors(req, res);

  if (handlePreflight(req, res)) {
    return;
  }

  // Reject oversized payloads (> 1 MB)
  if (rejectOversizedBody(req, res)) return;

  // Apply rate limiting (20 reservations per hour per IP)
  const rateLimited = await checkAndApplyRateLimit(req, res, 'reservation');
  if (rateLimited) return; // 429 response already sent

  // ============================================================================
  // AUTHENTICATION & MULTI-TENANCY
  // ============================================================================
  const auth = await verifyAuth(req);
  if (auth.error) {
    return res.status(auth.status || 401).json({ success: false, error: auth.error });
  }
  const restaurantId = auth.user.restaurant_id;
  const timezone = auth.user.timezone || 'UTC';
  if (!restaurantId) {
    return res.status(403).json({
      success: false,
      error: 'No restaurant associated with your account. Please complete onboarding first.'
    });
  }

  req.user = auth.user;

  const { action } = req.query;

  try {
    switch (action) {
      case 'create':
        return await handleCreate(req, res, restaurantId, timezone);
      case 'lookup':
        return await handleLookup(req, res, restaurantId);
      case 'list':
        return await handleList(req, res, restaurantId);
      case 'modify':
        return await handleModify(req, res, restaurantId);
      case 'cancel':
        return await handleCancel(req, res, restaurantId);
      default:
        return res.status(400).json({
          success: false,
          error: 'Invalid action requested. Please specify whether you want to create, lookup, list, modify, or cancel a reservation.'
        });
    }
  } catch (error) {
    logger.error('Reservation error', error);
    captureException(error, { method: req.method, url: req.url, action: req.query?.action });
    return res.status(500).json({
      success: false,
      error: 'I apologize, but something went wrong processing your request. Please try again or contact the restaurant directly.'
    });
  }
};

// ============================================================================
// THE BOOKING RULE, FOR THE HOST
// ============================================================================
// A real calendar day and a real clock time. The shared checks only test the
// shape (2026-13-01 and 25:99 pass), and the database casts both.
const isRealDate = date => isValidReservationDate(date) && validateReservationInput({ date, party_size: 1 }).valid;
const isRealTime = time => isValidReservationTime(time) && /^([01]\d|2[0-3]):[0-5]\d$/.test(time);

// The restaurant's stored limits and zone, read only to word a refusal or to
// check a party change. null when they cannot be read.
async function readBookingSettings(restaurantId) {
  try {
    const { data } = await supabaseAdmin
      .schema('restaurant')
      .from('restaurant_config')
      .select('reservation_settings, timezone')
      .eq('id', restaurantId)
      .single();
    return data || null;
  } catch (_) {
    return null;
  }
}

async function refusalMessage(restaurantId, status, { timezone, partySize, time }) {
  const settings = await readBookingSettings(restaurantId);
  return slotRefusal(status, {
    timezone: settings?.timezone || timezone,
    limits: restaurantBookingLimits(settings || {}),
    partySize,
    time,
  }).message;
}

/**
 * A new start for the host, asked of the rule every guest channel asks
 * (guest_slot_rule), through check_host_slots: past, hours per service period,
 * overnight services included, the restaurant's window and party limit. The
 * guest's one-hour notice does not apply to the host (decided 21/12/2026: a
 * phone booking 30 minutes ahead, a late guest pushed by 15 minutes). Seats
 * are the rule's last check and the host is the authority on the room, so a
 * full room ('unavailable') does not refuse. When the rule cannot answer, the
 * host is not blocked.
 * @returns {Promise<string|null>} the refusal message, or null when the host may book
 */
async function hostSlotRefusal(restaurantId, { date, time, partySize, timezone }) {
  const rule = await checkHostSlots(restaurantId, partySize, [`${date}T${time}`]);
  const status = rule.ok ? rule.slots[0].status : null;
  if (!rule.ok || status === 'timezone_unavailable') {
    logger.warn('Could not check the booking rule (non-fatal):', { status: rule.ok ? status : rule.status });
    return null;
  }
  if (status === 'ok' || status === 'unavailable') return null;
  return refusalMessage(restaurantId, status, { timezone, partySize, time });
}

async function handleCreate(req, res, restaurantId, timezone) {
  const input = normalizeReservationCreateInput(req.method === 'POST' ? req.body : req.query);
  const missingFields = getMissingReservationCreateFields(input);
  const {
    date,
    time,
    party_size,
    customer_name,
    customer_phone,
    customer_email,
    special_requests,
    source
  } = input;

  if (missingFields.length > 0) {
    return res.status(400).json({
      success: false,
      error: 'I need a few more details to complete your reservation. Please provide the date, time, party size, your name, and phone number.'
    });
  }

  if (party_size < 1 || party_size > 20) {
    return res.status(400).json({
      success: false,
      error: 'Party size must be between 1 and 20 guests.'
    });
  }

  if (!isRealDate(date)) {
    return res.status(400).json({
      success: false,
      error: 'The reservation date is invalid. Please use YYYY-MM-DD.'
    });
  }

  if (!isRealTime(time)) {
    return res.status(400).json({
      success: false,
      error: 'The reservation time is invalid. Please use HH:MM.'
    });
  }

  // Validate phone number: at least 10 digits after stripping non-numeric chars
  const phoneDigits = String(customer_phone).replace(/\D/g, '');
  if (phoneDigits.length < 10) {
    return res.status(400).json({
      success: false,
      error: 'The phone number provided is invalid. Please provide a number with at least 10 digits.'
    });
  }

  // ============================================================================
  // SANITIZE CUSTOMER NAME (XSS prevention + max length)
  // ============================================================================
  const sanitizedName = sanitizeStringXSS(customer_name, { maxLength: 200 });

  // ============================================================================
  // BOOKING RULE (hours, notice, window, party limit)
  // ============================================================================
  // The host follows the rule every guest channel asks (hostSlotRefusal). Until
  // 20/12/2026 a JavaScript copy of the rule ran here. It read a close after
  // midnight as closing before opening ("Last reservations are accepted at
  // -1:00 AM") and never looked at an overnight service opened the day before
  // (scripts/auditoria-reservas/r15-anfitriao-pos-meia-noite.cjs).
  const refusal = await hostSlotRefusal(restaurantId, { date, time, partySize: party_size, timezone });
  if (refusal) {
    return res.status(400).json({ success: false, error: refusal });
  }

  // ============================================================================
  // SUBSCRIPTION LIMIT CHECK (For dashboard-created reservations)
  // ============================================================================
  // Check reservation limits if restaurant subscription email is provided
  // Webhook calls (from ElevenLabs) won't have this, so limits won't apply to AI-created reservations
  const restaurantEmail = req.headers?.['x-restaurant-email'] || req.headers?.['x-customer-email'];
  if (restaurantEmail) {
    try {
      // Check subscription status
      let subscriptionChecked = false;
      await checkSubscription(req, res, () => { subscriptionChecked = true; });
      if (!subscriptionChecked) return; // Subscription check failed, response already sent

      // Check reservation limits (Basic plan: 50/month)
      let limitsOk = false;
      await checkReservationLimits(req, res, () => { limitsOk = true; });
      if (!limitsOk) return; // Limit exceeded, response already sent
    } catch (error) {
      // Log but don't fail if subscription check errors
      logger.error('Error checking subscription limits', error);
    }
  }

  const reservationId = generateReservationId();

  const fields = {
    reservation_id: reservationId,
    date,
    time,
    party_size,
    customer_name: sanitizedName,
    customer_phone,
    customer_email: customer_email || '',
    special_requests: special_requests || '',
    status: 'confirmed',
    notes: source === 'dashboard' ? 'Created from dashboard' : 'Created via AI Phone System'
  };

  // Deliberately NOT book_guest_reservation (the locked admission every guest
  // channel uses): the host is the authority on the room and may squeeze a party
  // in past the aggregate seat count, so there is no capacity refusal here.
  // Guest bookings still count this one: its plain INSERT takes FOR KEY SHARE on
  // the restaurant row, which conflicts with the guest function's FOR UPDATE, so
  // a guest booking waits for this insert to commit and then sees it.
  const result = await createReservation(restaurantId, fields);

  if (!result.success) {
    return res.status(500).json({
      success: false,
      error: 'I apologize, but I encountered an issue creating your reservation. Please try again or call us directly at the restaurant.'
    });
  }

  // Track usage for metered billing
  trackUsage(restaurantId, 'reservation_created');

  // Track overage if reservation exceeds plan limit
  if (req.isOverage) {
    const overageMetric = req.overagePlan === 'starter'
      ? 'reservation_overage_starter'
      : 'reservation_overage_growth';
    trackUsage(restaurantId, overageMetric);
  }

  // ============================================================================
  // ML PREDICTION - NO-SHOW RISK SCORING (Heuristic Model)
  // ============================================================================
  try {
    logger.info('Starting no-show prediction with heuristic model');

    // Create reservation object for prediction
    const reservationForPrediction = {
      reservation_id: reservationId,
      date: date,
      time: time,
      party_size,
      customer_name: sanitizedName,
      customer_phone: customer_phone,
      customer_email: customer_email || '',
      special_requests: special_requests || '',
      created_at: new Date().toISOString()
    };

    // Get no-show prediction using heuristic model (restaurant-specific)
    const riskData = await calculateRiskScore(reservationForPrediction);

    // Map to expected format for compatibility
    const prediction = {
      noShowProbability: riskData.riskScore / 100, // Convert 0-100 to 0-1
      noShowRisk: riskData.riskLevel, // low, medium, high, very-high
      confidence: riskData.confidence,
      factors: riskData.factors,
      metadata: { modelVersion: riskData.modelVersion }
    };

    logger.info('ML Prediction result', {
      riskScore: riskData.riskScore,
      riskLevel: riskData.riskLevel,
      confidence: riskData.confidence,
      factors: riskData.factors.map(f => f.description)
    });

    // Update reservation with ML predictions
    if (result.data && result.data.id && prediction) {
      const mlFields = {
        ml_risk_score: riskData.riskScore,
        ml_risk_level: riskData.riskLevel,
        ml_confidence: riskData.confidence,
        ml_model_version: riskData.modelVersion
      };

      await updateReservation(restaurantId, result.data.id, mlFields);
      logger.info('Updated reservation with ML predictions');

      // Log to training dataset for future model retraining
      const reservationWithId = {
        ...reservationForPrediction,
        reservation_id: result.data.reservation_id,
        created_at: reservationForPrediction.created_at
      };
      await logReservationCreated(reservationWithId, prediction, null);
    }

    // ============================================================================
    // CREATE INTERVENTION RECORD (For ROI Tracking)
    // ============================================================================
    // Create intervention for medium, high, or very-high risk reservations
    const interventionRiskLevels = ['medium', 'high', 'very-high'];
    if (prediction && interventionRiskLevels.includes(prediction.noShowRisk)) {
      try {
        // Map medium to high for intervention type (confirmation call)
        const mappedRiskLevel = prediction.noShowRisk === 'medium' ? 'high' : prediction.noShowRisk;

        // Get intervention recommendation
        const riskScore = riskData.riskScore;
        const recommendedIntervention = await getRecommendedIntervention(mappedRiskLevel, riskScore);

        logger.info(`Intervention recommended`, { risk: prediction.noShowRisk, riskScore, intervention: recommendedIntervention?.type || 'none' });

        // Create intervention record in ml_interventions table
        if (recommendedIntervention) {
          const { data: intervention, error: interventionError } = await supabaseAdmin
            .from('ml_interventions')
            .insert({
              reservation_id: reservationId,
              ml_risk_score: riskScore,
              ml_risk_level: prediction.noShowRisk,
              intervention_type: recommendedIntervention.type,
              cost_of_intervention: recommendedIntervention.estimatedCost,
              value_saved: recommendedIntervention.estimatedValue, // Column is value_saved, not estimated_value
              action_taken: false
            })
            .select()
            .single();

          if (interventionError) {
            logger.error('Error creating intervention record', interventionError);
          } else {
            logger.info(`Created intervention for reservation`, {
              interventionId: intervention.intervention_id,
              reservationId,
              type: intervention.intervention_type,
              riskLevel: intervention.ml_risk_level,
              riskScore: intervention.ml_risk_score,
              estimatedROI: Math.round((intervention.value_saved / intervention.cost_of_intervention) * 100)
            });
          }
        }
      } catch (error) {
        logger.error('Error processing intervention', error);
      }
    }
  } catch (error) {
    // Don't fail the reservation if ML prediction fails
    logger.error('Error predicting no-show risk', error);
  }

  // ============================================================================
  // FETCH RESTAURANT CONFIG (used by both SMS and WhatsApp below)
  // ============================================================================
  let restaurantConfig = null;
  try {
    const { data: config } = await supabaseAdmin
      .schema('restaurant')
      .from('restaurant_config')
      .select('whatsapp_enabled, restaurant_name, agent_language')
      .eq('id', restaurantId)
      .single();
    restaurantConfig = config;
  } catch (error) {
    logger.warn('Error fetching restaurant config for notifications (non-fatal)', error.message);
  }

  // ============================================================================
  // SMS CONFIRMATION (Send reservation details to customer)
  // ============================================================================
  // One test-mode check per phone channel (SMS and WhatsApp share the recipient).
  const guestPhoneGate = await guestSendAllowed(restaurantId, customer_phone);
  const guestPhoneAllowed = guestPhoneGate.allowed;
  logSkippedSend(guestPhoneGate);
  try {
    const smsResult = !guestPhoneAllowed ? { success: false, reason: guestPhoneGate.reason } : await sendReservationConfirmationSMS(customer_phone, {
      reservationId,
      customerName: sanitizedName,
      partySize: party_size,
      date,
      time,
      restaurantName: restaurantConfig?.restaurant_name
    });

    if (smsResult.success) {
      logger.info(`SMS confirmation sent for ${reservationId}`);
    } else {
      logger.info(`SMS not sent for ${reservationId}`, { reason: smsResult.reason });
    }
  } catch (error) {
    // Don't fail the reservation if SMS fails
    logger.error('Error sending SMS confirmation', error);
  }

  // ============================================================================
  // WHATSAPP CONFIRMATION (fire-and-forget, non-fatal)
  // ============================================================================
  if (guestPhoneAllowed && restaurantConfig?.whatsapp_enabled && isWhatsAppConfigured()) {
    sendReservationConfirmation(customer_phone, {
      customerName: sanitizedName,
      restaurantName: restaurantConfig.restaurant_name,
      language: restaurantConfig.agent_language || 'en',
      reservationId,
      date,
      time,
      partySize: party_size
    }).catch(err => logger.warn('WhatsApp confirmation failed (non-fatal):', err.message));
  }

  // ============================================================================
  // EMAIL CONFIRMATION (fire-and-forget, non-fatal)
  // ============================================================================
  const confirmEmailGate = customer_email ? await guestEmailDecision(restaurantId) : { allowed: true };
  if (customer_email && !confirmEmailGate.allowed) {
    logSkippedSend(confirmEmailGate);
  } else if (customer_email) {
    sendReservationConfirmationEmail({
      customerEmail: customer_email,
      customerName: sanitizedName,
      restaurantName: restaurantConfig?.restaurant_name || 'Your Restaurant',
      reservationId,
      partySize: party_size,
      date,
      time,
      specialRequests: special_requests,
      language: restaurantConfig?.language || restaurantConfig?.agent_language || 'en',
    }).catch(err => logger.warn('Confirmation email failed (non-fatal):', err.message));
  }

  // ============================================================================
  // GUEST MEMORY - Store booking observations (fire-and-forget)
  // ============================================================================
  try {
    if (customer_phone && restaurantId) {
      // Always log the booking as an observation
      createMemory(restaurantId, customer_phone, {
        content: `Booked a table for ${party_size} on ${date} at ${time}`,
        memoryType: 'observation',
        importance: 4,
        sourceType: 'booking_portal',
        sourceId: reservationId
      }).catch(err => logger.warn('Memory creation failed (non-fatal):', err.message));

      // Store special requests as a preference memory
      if (special_requests) {
        createMemory(restaurantId, customer_phone, {
          content: `Booking request: ${special_requests}`,
          memoryType: 'preference',
          importance: 6,
          sourceType: 'booking_portal',
          sourceId: reservationId
        }).catch(err => logger.warn('Memory creation failed (non-fatal):', err.message));
      }
    }
  } catch (memErr) {
    logger.warn('Guest memory error (non-fatal):', memErr.message);
  }

  return res.status(200).json({
    success: true,
    message: `Perfect! Your reservation is confirmed for ${sanitizedName}, party of ${party_size}, on ${date} at ${time}. Your confirmation number is ${reservationId}. We've sent you a text message with the details. We look forward to seeing you!`,
    notification_sent: !!customer_email,
  });
}

async function handleLookup(req, res, restaurantId) {
  const {
    reservation_id,
    customer_phone,
    customer_name
  } = req.method === 'POST' ? req.body : req.query;

  if (!reservation_id && !customer_phone && !customer_name) {
    return res.status(400).json({
      success: false,
      error: 'To look up your reservation, I need either your confirmation number, phone number, or name.'
    });
  }

  const result = await findReservation(restaurantId, {
    reservation_id,
    customer_phone,
    customer_name
  });

  if (!result.success) {
    return res.status(404).json({
      success: false,
      error: 'I couldn\'t find a reservation with that information. Could you double-check the details and try again?'
    });
  }

  const r = result.reservation;
  const specialReqs = r.special_requests ? ` Special requests: ${r.special_requests}.` : '';
  return res.status(200).json({
    success: true,
    reservation: r,
    message: `I found your reservation! ${r.customer_name}, party of ${r.party_size}, scheduled for ${r.reservation_time}. Confirmation number: ${r.reservation_id}. Status: ${r.status}.${specialReqs}`,
  });
}

async function handleList(req, res, restaurantId) {
  const { limit = 5, sort = 'created_at_desc' } = req.query;
  // DD.1 — clamp + push limit down to DB instead of pulling the entire
  // reservation history and slicing in JS.
  const safeLimit = Math.min(500, Math.max(1, parseInt(limit, 10) || 5));

  try {
    const result = await getReservations(restaurantId, {
      limit: safeLimit,
      order_by: 'created_at',
      ascending: sort !== 'created_at_desc',
    });

    if (!result.success || !result.data || !result.data.records) {
      return res.status(200).json({
        success: true,
        reservations: [],
        total: 0,
      });
    }

    // DB layer already applied limit + order; just shape the response.
    const reservations = result.data.records
      .map(record => ({
        reservation_id: record.reservation_id,
        customer_name: record.customer_name,
        customer_phone: record.customer_phone,
        customer_email: record.customer_email || '',
        party_size: record.party_size,
        date: record.date,
        time: record.time,
        special_requests: record.special_requests || '',
        status: record.status || 'confirmed',
        created_at: record.created_at || `${record.date}T${record.time}:00Z`
      }));

    return res.status(200).json({
      success: true,
      reservations,
      total: result.data.records.length,
    });
  } catch (error) {
    logger.error('Error listing reservations', error);
    return res.status(500).json({
      success: false,
      error: 'Error fetching reservations',
    });
  }
}

async function handleModify(req, res, restaurantId) {
  const input = normalizeReservationModifyInput(req.method === 'POST' ? req.body : req.query);
  const {
    reservation_id,
    date,
    time,
    party_size,
    special_requests
  } = input;

  if (!reservation_id) {
    return res.status(400).json({
      success: false,
      error: 'I need your confirmation number to modify your reservation.'
    });
  }

  if (date && !isRealDate(date)) {
    return res.status(400).json({
      success: false,
      error: 'The reservation date is invalid. Please use YYYY-MM-DD.'
    });
  }

  if (time && !isRealTime(time)) {
    return res.status(400).json({
      success: false,
      error: 'The reservation time is invalid. Please use HH:MM.'
    });
  }

  if (party_size !== undefined && (party_size < 1 || party_size > 20)) {
    return res.status(400).json({
      success: false,
      error: 'Party size must be between 1 and 20 guests.'
    });
  }

  // Find existing reservation to get customer details for notification
  const findResult = await findReservation(restaurantId, { reservation_id });
  const existingReservation = findResult.success ? findResult.reservation : null;

  const timezone = req.user.timezone || 'UTC';

  // The booking rule, as for a new booking. Until 20/12/2026 only the shape of
  // the input was checked here: a booking could move to 03:00 with the
  // restaurant closed, past the window or over the party limit, and 25:99
  // reached the database (scripts/auditoria-reservas/r16-anfitriao-alteracao.cjs).
  // Values are compared with the stored booking, so a resent unchanged value
  // never asks. When the booking cannot be read, nothing is asked, as before.
  if (existingReservation) {
    const currentTime = String(existingReservation.time || '').slice(0, 5);
    const nextDate = date || existingReservation.date;
    const nextTime = time || currentTime;
    const nextParty = party_size ?? existingReservation.party_size;
    if (nextDate !== existingReservation.date || nextTime !== currentTime) {
      // A new start: the whole rule.
      const refusal = await hostSlotRefusal(restaurantId, { date: nextDate, time: nextTime, partySize: nextParty, timezone });
      if (refusal) {
        return res.status(400).json({ success: false, error: refusal });
      }
    } else if (nextParty !== existingReservation.party_size) {
      // The same start with another party: only the party limit. The start is
      // not new, so hours and notice do not apply, as in a guest's own change
      // (mutate_guest_reservation).
      const settings = await readBookingSettings(restaurantId);
      const limits = restaurantBookingLimits(settings || {});
      if (limits.maxPartySize != null && nextParty > limits.maxPartySize) {
        const refusal = slotRefusal('party_too_large', { timezone: settings?.timezone || timezone, limits, partySize: nextParty });
        return res.status(400).json({ success: false, error: refusal.message });
      }
    }
  }

  const updateFields = {
    updated_at: getLocalDate(timezone)
  };

  if (date) updateFields.date = date;
  if (time) updateFields.time = time;
  if (party_size !== undefined) updateFields.party_size = party_size;
  if (special_requests !== undefined) updateFields.special_requests = special_requests;

  const result = await updateReservation(restaurantId, reservation_id, updateFields);

  if (!result.success) {
    return res.status(500).json({
      success: false,
      error: 'I couldn\'t update your reservation. Please try again or call us directly.'
    });
  }

  const changes = [];
  if (date) changes.push(`Date changed to ${date}`);
  if (time) changes.push(`Time changed to ${time}`);
  if (party_size) changes.push(`Party size changed to ${party_size}`);
  if (special_requests !== undefined) changes.push('Special requests updated');

  // Send modification email if customer has email (never from a test restaurant)
  const modifyEmailGate = existingReservation?.customer_email ? await guestEmailDecision(restaurantId) : { allowed: false };
  const modifyEmailAllowed = modifyEmailGate.allowed;
  if (existingReservation?.customer_email) logSkippedSend(modifyEmailGate);
  if (existingReservation?.customer_email && modifyEmailAllowed) {
    let restaurantName = 'Your Restaurant';
    let restaurantLanguage = 'en';
    try {
      const { data: config } = await supabaseAdmin
        .schema('restaurant')
        .from('restaurant_config')
        .select('restaurant_name, agent_language')
        .eq('id', restaurantId)
        .single();
      if (config?.restaurant_name) restaurantName = config.restaurant_name;
      if (config?.language) restaurantLanguage = config.language;
    } catch (err) {
      logger.warn('Could not fetch restaurant config for modification email:', err.message);
    }

    sendReservationModificationEmail({
      customerEmail: existingReservation.customer_email,
      customerName: existingReservation.customer_name,
      restaurantName,
      reservationId: reservation_id,
      partySize: party_size ?? existingReservation.party_size,
      date: date || existingReservation.date,
      time: time || existingReservation.time,
      changes,
      language: restaurantLanguage,
    }).catch(err => {
      logger.warn('Modification email failed (non-fatal):', err.message);
    });
  }

  return res.status(200).json({
    success: true,
    message: 'Reservation modified successfully'
  });
}

async function handleCancel(req, res, restaurantId) {
  const { reservation_id } = req.method === 'POST' ? req.body : req.query;

  if (!reservation_id) {
    return res.status(400).json({
      success: false,
      error: 'I need your confirmation number to cancel your reservation.'
    });
  }

  // Look up reservation before cancelling (for email notification)
  const findResult = await findReservation(restaurantId, { reservation_id });
  const reservation = findResult.success ? findResult.reservation : null;

  const result = await airtableCancelReservation(restaurantId, reservation_id);

  if (!result.success) {
    return res.status(500).json({
      success: false,
      error: 'I couldn\'t cancel your reservation. Please try again or call us directly.'
    });
  }

  // Log cancellation for ML training data
  await logCustomerCancelled(reservation_id);

  // Track cancellation for metered billing — the daily Stripe reporter
  // nets these against reservation_created so we don't charge for
  // bookings that never happened. Fire-and-forget.
  trackUsage(restaurantId, 'reservation_cancelled');

  // Send cancellation email (fire-and-forget, non-fatal; never from a test restaurant)
  const cancelEmailGate = reservation?.customer_email ? await guestEmailDecision(restaurantId) : { allowed: false };
  const cancelEmailAllowed = cancelEmailGate.allowed;
  if (reservation?.customer_email) logSkippedSend(cancelEmailGate);
  if (reservation?.customer_email && cancelEmailAllowed) {
    let restaurantName = 'Your Restaurant';
    let restaurantLanguage = 'en';
    try {
      const { data: config } = await supabaseAdmin
        .schema('restaurant')
        .from('restaurant_config')
        .select('restaurant_name, agent_language')
        .eq('id', restaurantId)
        .single();
      if (config?.restaurant_name) restaurantName = config.restaurant_name;
      if (config?.language) restaurantLanguage = config.language;
    } catch (err) {
      logger.warn('Could not fetch restaurant config for cancellation email:', err.message);
    }

    sendReservationCancellationEmail({
      customerEmail: reservation.customer_email,
      customerName: reservation.customer_name,
      restaurantName,
      reservationId: reservation_id,
      partySize: reservation.party_size,
      date: reservation.date,
      time: reservation.time,
      language: restaurantLanguage,
    }).catch(err => logger.warn('Cancellation email failed (non-fatal):', err.message));
  }

  return res.status(200).json({
    success: true,
    message: 'Reservation cancelled successfully',
    notification_sent: cancelEmailAllowed,
  });
}
