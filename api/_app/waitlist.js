const {
  getWaitlistEntries,
  addToWaitlist,
  updateWaitlistEntry,
  removeFromWaitlist,
} = require('./_lib/supabase');
const twilio = require('twilio');
const { Resend } = require('resend');
const { createSecureLogger } = require('./_lib/secure-logger');
const { guestSendAllowed } = require('./_lib/test-mode');
const { verifyAuth } = require('./_lib/auth');
const { setInternalCors, handlePreflight } = require('./_lib/cors');
const { checkAndApplyRateLimit } = require('./_lib/rate-limit');
const { validateWaitlistEntry, sanitizeInput } = require('./_lib/validation');
const { trackUsage } = require('./_lib/usage-tracking');
const { sendWhatsAppMessage, isWhatsAppConfigured } = require('./_lib/whatsapp-sender');
const { checkSubscriptionByRestaurantId, hasFeature } = require('./_lib/subscription-middleware');
const { initSentry, captureException } = require('./_lib/sentry');
initSentry();

const logger = createSecureLogger('Waitlist');

/**
 * Waitlist Management API (Supabase)
 *
 * GET    /api/waitlist         - Get waitlist entries
 * POST   /api/waitlist         - Add to waitlist
 * PATCH  /api/waitlist?id=X    - Update entry
 * DELETE /api/waitlist?id=X    - Remove from waitlist
 */

module.exports = async (req, res) => {
  setInternalCors(req, res);
  if (handlePreflight(req, res)) return;

  const rateLimited = await checkAndApplyRateLimit(req, res, 'api');
  if (rateLimited) return;

  const auth = await verifyAuth(req);
  if (auth.error) {
    return res.status(auth.status).json({ success: false, error: auth.error });
  }
  req.user = auth.user;
  const restaurantId = auth.user.restaurant_id;

  if (!restaurantId) {
    return res.status(400).json({ success: false, error: 'No restaurant associated with this account' });
  }

  // Subscription + feature check (single DB call). For GET we degrade
  // gracefully to an empty list instead of 403 — the dashboard pre-fetches
  // this on every load for the "LISTA DE ESPERA" KPI, and a 403 splash in
  // devtools on every page view for fresh/Starter accounts is unhelpful
  // noise. Mutations still hard-reject.
  const subResult = await checkSubscriptionByRestaurantId(restaurantId);
  const plan = subResult.plan?.toLowerCase();
  const gated = !subResult.active || !hasFeature(plan, 'waitlist_management');
  if (gated) {
    if (req.method === 'GET') {
      return res.status(200).json({ success: true, items: [], plan_gated: true, feature: 'waitlist_management' });
    }
    return res.status(403).json({
      success: false,
      error: subResult.active
        ? 'Your plan does not include waitlist management. Upgrade to unlock.'
        : 'No active subscription found. Please subscribe to access this feature.',
      feature: 'waitlist_management',
      status: subResult.status,
      upgrade_url: `${process.env.CLIENT_URL || 'https://seatable.one'}/precos`,
    });
  }
  if (subResult.warning === 'past_due') {
    res.setHeader('X-Subscription-Warning', 'past_due');
  }

  const { id } = req.query;

  try {
    switch (req.method) {
      case 'GET':
        return await handleGetWaitlist(req, res, restaurantId);
      case 'POST':
        return await handleAddToWaitlist(req, res, restaurantId);
      case 'PATCH':
        if (!id) return res.status(400).json({ success: false, error: 'Waitlist entry ID required' });
        return await handleUpdateWaitlist(req, res, id, restaurantId);
      case 'DELETE':
        if (!id) return res.status(400).json({ success: false, error: 'Waitlist entry ID required' });
        return await handleRemoveFromWaitlist(req, res, id, restaurantId);
      default:
        return res.status(405).json({ success: false, error: 'Method not allowed' });
    }
  } catch (error) {
    logger.error('Waitlist API error:', error);
    captureException(error, { method: req.method, url: req.url });
    return res.status(500).json({ success: false, error: 'Internal server error' });
  }
};

async function handleGetWaitlist(req, res, restaurantId) {
  const { status, active, limit } = req.query;

  const result = await getWaitlistEntries(restaurantId, {
    status,
    active: active === 'true',
    limit: parseInt(limit) || 100,
  });

  if (!result.success) {
    return res.status(500).json({ success: false, error: 'Failed to fetch waitlist' });
  }

  return res.status(200).json({
    success: true,
    count: result.entries.length,
    waitlist: result.entries,
  });
}

async function handleAddToWaitlist(req, res, restaurantId) {
  const { customer_name, customer_phone, customer_email, party_size, special_requests, estimated_wait } = req.body;

  const validation = validateWaitlistEntry({ customer_name, customer_phone, customer_email, party_size });
  if (!validation.valid) {
    return res.status(400).json({ success: false, error: 'Validation failed', details: validation.errors });
  }

  const result = await addToWaitlist(restaurantId, {
    customer_name: sanitizeInput(customer_name),
    customer_phone: sanitizeInput(customer_phone),
    party_size: parseInt(party_size),
    notes: special_requests ? sanitizeInput(special_requests) : null,
    estimated_wait_minutes: estimated_wait || calculateEstimatedWait(parseInt(party_size)),
  });

  if (!result.success) {
    return res.status(500).json({ success: false, error: 'Failed to add to waitlist' });
  }

  return res.status(201).json({
    success: true,
    message: 'Customer added to waitlist',
    waitlist_entry: result.entry,
  });
}

async function handleUpdateWaitlist(req, res, entryId, restaurantId) {
  const { status, estimated_wait, notes } = req.body;

  if (!status && estimated_wait === undefined && notes === undefined) {
    return res.status(400).json({ success: false, error: 'At least one field required for update' });
  }

  if (status) {
    const validStatuses = ['waiting', 'notified', 'seated', 'cancelled', 'no_show'];
    if (!validStatuses.includes(status)) {
      return res.status(400).json({ success: false, error: `Invalid status. Must be one of: ${validStatuses.join(', ')}` });
    }
  }

  const updates = {};
  if (status) updates.status = status;
  if (estimated_wait !== undefined) updates.estimated_wait_minutes = estimated_wait;
  if (notes !== undefined) updates.notes = notes;
  if (status === 'notified') updates.notified_at = new Date().toISOString();

  const result = await updateWaitlistEntry(entryId, restaurantId, updates);

  if (!result.success) {
    return res.status(result.message?.includes('not found') ? 404 : 500).json({
      success: false,
      error: result.message || 'Failed to update waitlist entry',
    });
  }

  // Send notifications if status changed to 'notified'
  if (status === 'notified' && result.entry) {
    const entry = result.entry;
    // A test restaurant notifies only its visitor's verified phone.
    const whatsappGate = entry.customer_whatsapp
      ? await guestSendAllowed(restaurantId, entry.customer_whatsapp) : { allowed: false };
    const smsGate = entry.customer_phone
      ? await guestSendAllowed(restaurantId, entry.customer_phone) : { allowed: false };
    const whatsappOk = whatsappGate.allowed;
    const smsOk = smsGate.allowed;
    const blocked = [
      entry.customer_whatsapp && whatsappGate,
      entry.customer_phone && smsGate,
    ].filter(g => g && !g.allowed);
    if (blocked.some(g => g.reason === 'test_mode')) logger.info('Test mode: guest send suppressed');
    if (blocked.some(g => g.reason === 'unknown')) logger.warn('Send skipped: test-mode check failed');
    // WhatsApp notification (preferred for WhatsApp-sourced entries)
    if (whatsappOk && isWhatsAppConfigured()) {
      const waMessage = 'Sua mesa está pronta! Por favor, dirija-se à recepção. / Your table is ready! Please come to the host stand.';
      sendWhatsAppMessage(entry.customer_whatsapp, waMessage)
        .catch(err => logger.error('WhatsApp table-ready notification failed:', err));
    }
    // SMS fallback
    if (smsOk) {
      sendSMSNotification(entry.customer_name, entry.customer_phone, entry.party_size)
        .catch(err => logger.error('SMS notification failed:', err));
    }
  }

  return res.status(200).json({
    success: true,
    message: 'Waitlist entry updated',
    waitlist_entry: result.entry,
  });
}

async function handleRemoveFromWaitlist(req, res, entryId, restaurantId) {
  const result = await removeFromWaitlist(entryId, restaurantId);

  if (!result.success) {
    return res.status(500).json({ success: false, error: 'Failed to remove from waitlist' });
  }

  return res.status(200).json({
    success: true,
    message: 'Customer removed from waitlist',
    deleted_id: entryId,
  });
}

function calculateEstimatedWait(partySize) {
  let wait = 15;
  if (partySize >= 6) wait = 25;
  else if (partySize >= 4) wait = 20;
  return Math.ceil(wait / 5) * 5;
}

async function sendSMSNotification(customerName, customerPhone, partySize) {
  if (!process.env.TWILIO_ACCOUNT_SID || !process.env.TWILIO_AUTH_TOKEN || !process.env.TWILIO_PHONE_NUMBER) {
    return false;
  }
  try {
    const twilioClient = twilio(process.env.TWILIO_ACCOUNT_SID, process.env.TWILIO_AUTH_TOKEN);
    await twilioClient.messages.create({
      body: `Hi ${customerName}! Your table for ${partySize} ${partySize === 1 ? 'person' : 'people'} is ready! Please come to the host stand.`,
      from: process.env.TWILIO_PHONE_NUMBER,
      to: customerPhone,
    });
    logger.info('SMS sent', { phone: customerPhone });
    return true;
  } catch (error) {
    logger.error('Failed to send SMS:', error);
    return false;
  }
}
