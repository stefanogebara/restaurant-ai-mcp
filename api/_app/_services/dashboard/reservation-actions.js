const {
  findReservation,
  updateReservation,
  query: supabase
} = require('../../_lib/supabase');

const { logCustomerCancelled } = require('../../_ml/data-logger');
const { sendReservationCancellationEmail } = require('../../_lib/email');
const { createSecureLogger } = require('../../_lib/secure-logger');
const { guestEmailDecision } = require('../../_lib/test-mode');

const logger = createSecureLogger('HostDashboard');

/**
 * Cancel a reservation from the dashboard with optional customer notification.
 * Body: { reservation_id, reason? }
 */
async function handleCancelReservation(req, res) {
  const restaurantId = req.user.restaurant_id;
  const { reservation_id, reason } = req.body;

  if (!reservation_id) {
    return res.status(400).json({
      success: false,
      error: 'reservation_id is required'
    });
  }

  // Find the reservation first to get customer details for notification
  const findResult = await findReservation(restaurantId, { reservation_id });
  if (!findResult.success || !findResult.reservation) {
    return res.status(404).json({
      success: false,
      error: 'Reservation not found'
    });
  }

  const reservation = findResult.reservation;

  // Cancel the reservation
  const updateResult = await updateReservation(restaurantId, reservation.record_id, {
    status: 'cancelled',
    cancellation_reason: reason || null,
    updated_at: new Date().toISOString()
  });

  if (!updateResult.success) {
    return res.status(500).json({
      success: false,
      error: 'Failed to cancel reservation'
    });
  }

  // Log cancellation for ML training data
  await logCustomerCancelled(reservation_id).catch(err => {
    logger.warn('ML log failed (non-fatal):', err.message);
  });

  // Track cancellation for metered billing — the daily Stripe reporter
  // nets these against reservation_created so we don't charge the
  // restaurant for bookings that never happened. Fire-and-forget;
  // billing accuracy must never block a cancellation UX.
  try {
    const { trackUsage } = require('../../_lib/usage-tracking');
    trackUsage(restaurantId, 'reservation_cancelled');
  } catch (e) {
    logger.warn('trackUsage(reservation_cancelled) failed:', e.message);
  }

  // Fetch restaurant config for the email
  let restaurantName = 'Your Restaurant';
  let restaurantLanguage = 'en';
  try {
    const { data: config } = await supabase
      .schema('restaurant')
      .from('restaurant_config')
      .select('restaurant_name, agent_language')
      .eq('restaurant_id', restaurantId)
      .single();
    if (config?.restaurant_name) restaurantName = config.restaurant_name;
    if (config?.language) restaurantLanguage = config.language;
  } catch (err) {
    logger.warn('Could not fetch restaurant config for cancellation email:', err.message);
  }

  // Send cancellation email if customer has email
  const customerEmail = reservation.customer_email;
  const emailGate = customerEmail ? await guestEmailDecision(restaurantId) : { allowed: false };
  const emailAllowed = emailGate.allowed;
  if (customerEmail && !emailAllowed) {
    if (emailGate.reason === 'test_mode') logger.info('Test mode: guest send suppressed');
    else logger.warn('Send skipped: test-mode check failed');
  }
  if (customerEmail && emailAllowed) {
    sendReservationCancellationEmail({
      customerEmail,
      customerName: reservation.customer_name,
      restaurantName,
      reservationId: reservation_id,
      partySize: reservation.party_size,
      date: reservation.date,
      time: reservation.time,
      reason: reason || null,
      language: restaurantLanguage,
    }).catch(err => {
      logger.warn('Cancellation email failed (non-fatal):', err.message);
    });
  }

  logger.info('Reservation cancelled from dashboard', { reservation_id, reason: reason || 'none' });

  return res.status(200).json({
    success: true,
    message: 'Reservation cancelled successfully',
    notification_sent: emailAllowed
  });
}

module.exports = {
  handleCancelReservation
};
