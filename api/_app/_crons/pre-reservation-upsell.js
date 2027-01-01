/**
 * Cron Job: Pre-Reservation WhatsApp Upsell (V2)
 *
 * Sends AI-personalized dish recommendations via WhatsApp to customers
 * with confirmed reservations for tomorrow.
 *
 * Flow:
 *   1. Find restaurants with pre_reservation_upsell enabled
 *   2. Fetch tomorrow's confirmed reservations (with phone numbers)
 *   3. Dedup via upsell_messages_log (skip already-sent)
 *   4. Skip without a taught menu, or when the guest has an allergy or diet on file
 *   5. Generate AI-personalized message (Claude Haiku) with template fallback
 *   6. Send via WhatsApp + log to upsell_messages_log
 *
 * Runs daily at 11 AM via Vercel Cron Jobs.
 * Max 10 reservations per restaurant per run (Vercel 60s timeout, 45s time budget).
 */

const { supabaseAdmin } = require('../_lib/supabase');
const { sendWhatsAppMessage, isWhatsAppConfigured } = require('../_lib/whatsapp-sender');
const { generateUpsellMessage, buildFallbackMessage } = require('../_lib/upsell-generator');
const { createSecureLogger } = require('../_lib/secure-logger');
const { guestSendAllowed } = require('../_lib/test-mode');
const { marketingSendAllowed, optOutFooter, optOutButton } = require('../_lib/marketing-consent');
const { initSentry } = require('../_lib/sentry');
const { logCronRun } = require('../_lib/cron-tracker');
const { isCronEnabled } = require('../_lib/cron-config');
const { getLocalDate } = require('../_lib/timezone');
const { bearerEquals } = require('../_lib/secure-compare');
const { phoneForms } = require('../_lib/normalize-phone');

initSentry();
const logger = createSecureLogger('CronPreReservationUpsell');

const MAX_PER_RESTAURANT = 10;
const SEND_DELAY_MS = 500;
const TIME_BUDGET_MS = 45000; // 45s budget, leaving 15s buffer for Vercel 60s limit

/**
 * Detect language from phone number country code.
 */
function detectLangFromPhone(phone) {
  if (!phone) return 'en';
  if (phone.startsWith('+55')) return 'pt-BR';
  if (phone.startsWith('+54') || phone.startsWith('+56') || phone.startsWith('+57') || phone.startsWith('+52')) return 'es';
  return 'en';
}

/**
 * Delay helper for rate limiting between sends.
 */
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

module.exports = async (req, res) => {
  // ---- Auth ----
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret) {
    return res.status(500).json({ success: false, error: 'Cron not configured' });
  }
  const authHeader = req.headers.authorization;
  if (!bearerEquals(authHeader, cronSecret)) {
    return res.status(401).json({ error: 'Authentication required' });
  }

  // Phase U.3 kill switch — ops can disable via cron_config table.
  if (!(await isCronEnabled('pre-reservation-upsell'))) {
    logger.warn('pre-reservation-upsell cron disabled by ops, skipping run');
    return res.status(200).json({ success: true, skipped: 'disabled_by_ops' });
  }

  if (!supabaseAdmin) {
    return res.status(500).json({ success: false, error: 'Database not configured' });
  }

  if (!isWhatsAppConfigured()) {
    logger.warn('WhatsApp not configured — skipping upsell sends');
    await logCronRun('pre-reservation-upsell', true, { skipped: true, reason: 'WhatsApp not configured' });
    return res.status(200).json({ success: true, skipped: true, reason: 'WhatsApp not configured' });
  }

  try {
    const startTime = Date.now();
    logger.info('Starting pre-reservation upsell job (V2)...');

    // ---- 1. Find eligible restaurants (opt-in) ----
    const { data: restaurants, error: restError } = await supabaseAdmin
      .schema('restaurant')
      .from('restaurant_config')
      .select('id, restaurant_name, notification_preferences, timezone')
      .not('notification_preferences', 'is', null);

    if (restError) {
      logger.error('Error fetching restaurants:', restError);
      await logCronRun('pre-reservation-upsell', false, { error: restError.message });
      return res.status(500).json({ success: false, error: restError.message });
    }

    // Filter for restaurants with upsell enabled
    const eligibleRestaurants = (restaurants || []).filter(
      (r) => r.notification_preferences?.pre_reservation_upsell === true
    );

    if (!eligibleRestaurants.length) {
      logger.info('No restaurants with pre_reservation_upsell enabled');
      await logCronRun('pre-reservation-upsell', true, { sent: 0, reason: 'No opted-in restaurants' });
      return res.status(200).json({ success: true, sent: 0, reason: 'No opted-in restaurants' });
    }

    logger.info(`Found ${eligibleRestaurants.length} eligible restaurants`);

    const results = { sent: 0, skipped: 0, failed: 0, aiGenerated: 0, templateFallback: 0 };

    // ---- 2. Process each restaurant ----
    for (const restaurant of eligibleRestaurants) {
      // Time-budget guard at restaurant level too
      if (Date.now() - startTime > TIME_BUDGET_MS) {
        logger.warn(`Time budget exceeded (${TIME_BUDGET_MS}ms), stopping restaurant loop`);
        break;
      }

      const restaurantId = restaurant.id;
      const restaurantName = restaurant.restaurant_name || 'our restaurant';
      const signatureDishes = [];
      const tz = restaurant.timezone || 'UTC';

      // Get tomorrow in the restaurant's local timezone
      const todayLocal = getLocalDate(tz);
      const tomorrowDate = new Date(todayLocal + 'T12:00:00Z'); // noon avoids DST edge
      tomorrowDate.setDate(tomorrowDate.getDate() + 1);
      const tomorrowStr = tomorrowDate.toISOString().split('T')[0];

      // 2a. Fetch tomorrow's confirmed reservations with phone numbers
      const { data: reservations, error: resError } = await supabaseAdmin
        .from('reservations')
        .select('id, reservation_id, customer_name, customer_phone, date, time, party_size')
        .eq('is_test', false)
        .eq('restaurant_id', restaurantId)
        .eq('date', tomorrowStr)
        .eq('status', 'confirmed')
        .not('customer_phone', 'is', null)
        .limit(MAX_PER_RESTAURANT);

      if (resError) {
        logger.error(`Error fetching reservations for ${restaurantId}:`, resError);
        continue;
      }

      if (!reservations?.length) continue;

      // 3b. Dedup — check which reservations already got an upsell
      const reservationIds = reservations.map((r) => r.reservation_id);
      const { data: alreadySent } = await supabaseAdmin
        .from('upsell_messages_log')
        .select('reservation_id')
        .in('reservation_id', reservationIds)
        .eq('message_type', 'pre_reservation_upsell');

      const sentSet = new Set((alreadySent || []).map((r) => r.reservation_id));
      const newReservations = reservations.filter((r) => !sentSet.has(r.reservation_id));

      if (!newReservations.length) {
        results.skipped += reservations.length;
        continue;
      }

      // 3c. O cardápio que o gerente ensinou. Só 'fact': 'insight' é interno.
      // Sem ele a IA inventaria pratos, então não há o que sugerir.
      const { data: menuMemories, error: menuError } = await supabaseAdmin
        .from('manager_memory')
        .select('content')
        .eq('restaurant_id', restaurantId)
        .eq('type', 'fact')
        .eq('category', 'menu')
        .order('importance', { ascending: false })
        .limit(10);

      if (menuError || !menuMemories?.length) {
        if (menuError) logger.error(`Error fetching menu for ${restaurantId}:`, menuError);
        results.skipped += newReservations.length;
        continue;
      }

      // 3d. O histórico do cliente, com e sem o nono dígito e o "+".
      const formsOf = (phone) => phoneForms(phone).flatMap((digits) => [digits, `+${digits}`]);
      const { data: profiles, error: profileError } = await supabaseAdmin
        .schema('restaurant')
        .from('customer_ltv')
        .select('customer_phone, customer_tier, total_visits, allergies, dietary_restrictions, dietary_preferences')
        .eq('restaurant_id', restaurantId)
        .in('customer_phone', [...new Set(newReservations.flatMap((r) => formsOf(r.customer_phone)))]);

      if (profileError) {
        // Sem saber das alergias, não se sugere prato.
        logger.error(`Error fetching guest profiles for ${restaurantId}:`, profileError);
        results.skipped += newReservations.length;
        continue;
      }

      // 3e. Generate + send for each reservation
      for (const reservation of newReservations) {
        // Time-budget guard: break if we've used most of the allowed runtime
        if (Date.now() - startTime > TIME_BUDGET_MS) {
          logger.warn(`Time budget exceeded (${TIME_BUDGET_MS}ms), stopping upsell sends`);
          break;
        }

        const { reservation_id, customer_name, customer_phone, party_size, time } = reservation;
        // A test restaurant upsells only its visitor's verified phone. Asked
        // before the AI call so a suppressed guest costs no model tokens.
        const gate = await guestSendAllowed(restaurantId, customer_phone);
        if (!gate.allowed) {
          if (gate.reason === 'test_mode') {
            logger.info('Test mode: guest send suppressed');
            results.skipped++;
            await logToUpsellMessages(restaurantId, reservation_id, customer_phone, null, null, 'skipped');
          } else {
            // Could not tell: no row, so a later run retries.
            logger.warn('Guest send skipped: test mode could not be checked');
            results.skipped++;
          }
          continue;
        }

        // A guest who answered SAIR gets no suggestion. Asked before the AI call too.
        const consent = await marketingSendAllowed(restaurantId, customer_phone);
        if (!consent.allowed) {
          results.skipped++;
          // Opted out: a row, so no later run asks again. Could not tell: no row, a later run retries.
          if (consent.reason === 'opted_out') {
            await logToUpsellMessages(restaurantId, reservation_id, customer_phone, null, null, 'skipped');
          }
          continue;
        }

        const lang = detectLangFromPhone(customer_phone);
        const forms = formsOf(customer_phone);
        const guest = (profiles || []).filter((p) => forms.includes(p.customer_phone));
        // O cardápio não diz os alérgenos: com alergia ou dieta anotada, nenhuma sugestão.
        if (guest.some((p) => p.allergies?.length || p.dietary_restrictions?.length || p.dietary_preferences?.length)) {
          results.skipped++;
          await logToUpsellMessages(restaurantId, reservation_id, customer_phone, null, null, 'skipped');
          continue;
        }

        let message = null;
        let usedAI = false;

        // Try AI generation first
        try {
          message = await generateUpsellMessage({
            customerName: customer_name,
            partySize: party_size,
            time,
            visitCount: Math.max(0, ...guest.map((p) => p.total_visits || 0)),
            customerTier: guest[0]?.customer_tier,
            signatureDishes,
            menuMemories,
            restaurantName,
            lang,
          });
          usedAI = true;
        } catch (aiErr) {
          logger.warn(`AI generation failed for ${reservation_id}: ${aiErr.message}, using fallback`);
        }

        // Fallback to template
        if (!message) {
          message = buildFallbackMessage({
            customerName: customer_name,
            restaurantName,
            signatureDishes,
            partySize: party_size,
            lang,
          });
        }

        // Skip if no dishes available at all
        if (!message) {
          results.skipped++;
          await logToUpsellMessages(restaurantId, reservation_id, customer_phone, null, null, 'skipped');
          continue;
        }

        // Send via WhatsApp
        // A button to stop these messages; where a button cannot go, the line that names the word.
        const sendResult = await sendWhatsAppMessage(customer_phone, message,
          { buttons: [optOutButton(lang)], fallbackFooter: optOutFooter(lang) });

        if (sendResult.success) {
          results.sent++;
          if (usedAI) results.aiGenerated++;
          else results.templateFallback++;
          await logToUpsellMessages(restaurantId, reservation_id, customer_phone, message, sendResult.messageId, 'sent');
          logger.info(`Upsell sent for ${reservation_id}`);
        } else {
          results.failed++;
          await logToUpsellMessages(restaurantId, reservation_id, customer_phone, message, null, 'failed');
          logger.warn(`Upsell failed for ${reservation_id}: ${sendResult.error}`);
        }

        // Rate limit between sends
        if (newReservations.indexOf(reservation) < newReservations.length - 1) {
          await delay(SEND_DELAY_MS);
        }
      }
    }

    logger.info(
      `Upsell job complete: ${results.sent} sent (${results.aiGenerated} AI, ${results.templateFallback} template), ${results.skipped} skipped, ${results.failed} failed`
    );
    await logCronRun('pre-reservation-upsell', true, results);

    return res.status(200).json({ success: true, ...results });
  } catch (err) {
    logger.error('Upsell job error:', err);
    await logCronRun('pre-reservation-upsell', false, { error: err.message });
    return res.status(500).json({ success: false, error: err.message });
  }
};

/**
 * Log a send attempt to upsell_messages_log for dedup + analytics.
 */
async function logToUpsellMessages(restaurantId, reservationId, customerPhone, messageContent, whatsappMessageId, status) {
  try {
    await supabaseAdmin.from('upsell_messages_log').upsert(
      {
        restaurant_id: restaurantId,
        reservation_id: reservationId,
        customer_phone: customerPhone,
        message_content: messageContent,
        whatsapp_message_id: whatsappMessageId,
        status,
      },
      { onConflict: 'reservation_id,message_type' }
    );
  } catch (err) {
    logger.error(`Failed to log upsell message for ${reservationId}:`, err);
  }
}
