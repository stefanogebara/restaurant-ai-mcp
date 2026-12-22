/**
 * Meta WhatsApp Cloud API Webhook
 *
 * Thin handler that delegates to the channel adapter pattern.
 * Provider-specific logic (signature, parsing, media) lives in MetaAdapter.
 * Shared business logic (session, AI, history) lives in MessageProcessor.
 *
 * Processing order: processMessage MUST complete before res.json() is sent.
 * Vercel terminates functions immediately after the response is sent — any
 * async work scheduled after res.json() is killed before it runs.
 * Meta retries if no 200 within 5s, but Redis dedup (24h TTL) prevents
 * double-processing on retries.
 *
 * Webhook URL: https://seatable.one/api/whatsapp-webhook
 */

'use strict';

const { createSecureLogger } = require('./_lib/secure-logger');
const { rejectOversizedBody, isMessageDuplicate } = require('./_lib/rate-limit');
const { setWebhookCors } = require('./_lib/cors');
const { updateDeliveryStatus } = require('./_services/campaignService');
const { updateWhatsAppTestMessageStatus } = require('./_services/whatsappTestMessageService');
const { applyConfirmationReceipt } = require('./_services/reservationWhatsAppDelivery');
const { applyManagerReceipt } = require('./_services/managerMessageDelivery');
const { MetaAdapter } = require('./_lib/channels/meta-adapter');
const { processMessage, keepReply } = require('./_lib/channels/message-processor');
const { confirmKeepOnReply } = require('./_lib/keep-proof');

const logger = createSecureLogger('WhatsApp');
const adapter = new MetaAdapter();

/**
 * Handle webhook verification (GET)
 */
function handleVerification(req, res) {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  // EE.1 — Meta hub.verify_token compared timing-safely so an attacker
  // probing the verify endpoint can't byte-leak the secret via response
  // time. Required at webhook-subscription time only, but cheap to harden.
  const { secureEquals } = require('./_lib/secure-compare');
  const challenge = req.query['hub.challenge'];
  const expectedToken = process.env.WHATSAPP_VERIFY_TOKEN;

  if (mode === 'subscribe' && secureEquals(token, expectedToken)) {
    logger.info('Webhook verified successfully');
    return res.status(200).send(challenge);
  }

  logger.error('Verification failed');
  return res.status(403).json({ error: 'Verification failed' });
}

/**
 * A lead may send the code that says who keeps a preview to the prospecting number,
 * the one Olímpia writes from. True when the message was that code. Any other
 * message costs no read here (confirmKeepOnReply looks at the text first) and is
 * not claimed, so the prospecting handler treats it as always.
 */
async function answerLeadCode(message, phoneNumberId) {
  if (message?.type !== 'text') return false;
  const kept = await confirmKeepOnReply(message.from, message.text?.body);
  if (!kept) return false;
  // The code confirms once. Claim the message, so that a repeated delivery is a
  // duplicate for the prospecting handler and Olímpia does not reply to the digits.
  // No retry from here on: the page already shows the confirmation.
  try {
    await isMessageDuplicate(message.id, 86400);
    const sent = await adapter.sendMessage(message.from, keepReply(kept.language),
      { provider: 'meta', receiver: String(phoneNumberId) });
    if (!sent?.success) logger.error('Keep answer was not sent through the prospecting number');
  } catch {
    logger.error('Keep answer failed on the prospecting number');
  }
  return true;
}

/**
 * Handle incoming POST webhook (messages + status updates)
 */
async function handlePost(req, res) {
  // Verify signature — 200 was already sent, so we can only log (not reject with 403)
  const sigValid = await adapter.verifySignature(req);
  if (!sigValid) {
    logger.error('Invalid Meta webhook signature — dropping request');
    return; // 200 already sent; attacker gets no useful error info
  }

  try {
    // Signed batches may include several entries/changes; no receipt may be dropped.
    for (const entry of req.body.entry || []) {
      for (const change of entry.changes || []) {
        for (const status of change.value?.statuses || []) {
          await applyConfirmationReceipt(status, change.value.metadata);
          await applyManagerReceipt(status);
        }
      }
    }

    // Number-health events (prospecting circuit breaker): quality-rating
    // changes arrive as their own change field, before any message routing.
    const change = req.body.entry?.[0]?.changes?.[0];
    if (change?.field === 'phone_number_quality_update') {
      const { applyQualityUpdate } = require('./_lib/prospecting/prospect-receipts');
      await applyQualityUpdate(change.value)
        .catch(err => logger.error('Quality update handling failed:', err.message));
      return;
    }

    // Process delivery status updates
    const value = req.body.entry?.[0]?.changes?.[0]?.value;
    if (value?.statuses) {
      // Prospecting receipts: statuses for the DEDICATED number update
      // prospect_messages (tick marks + variant funnel + failed-rate breaker).
      const { isProspectingNumber: isProspectingStatus } = require('./_lib/prospecting/routing');
      if (isProspectingStatus(value?.metadata?.phone_number_id)) {
        const { applyStatusEvents } = require('./_lib/prospecting/prospect-receipts');
        await applyStatusEvents(value)
          .catch(err => logger.error('Prospect receipt update failed:', err.message));
        if (!value.messages) return;
      }
      for (const statusUpdate of value.statuses) {
        if (statusUpdate.id && ['sent', 'delivered', 'read', 'failed'].includes(statusUpdate.status)) {
          await Promise.all([
            updateDeliveryStatus(statusUpdate.id, statusUpdate.status)
              .catch(err => logger.error('Campaign delivery status update failed:', err.message)),
            updateWhatsAppTestMessageStatus(statusUpdate.id, statusUpdate)
              .catch(err => logger.error('WhatsApp test status update failed:', err.message)),
          ]);
        }
      }
      if (!value.messages) {
        return; // status-only event, nothing more to do
      }
    }

    // Prospecting fork — cold-outreach traffic arrives on a DEDICATED number and
    // must NOT enter the restaurant pipeline (message-processor assumes every
    // sender maps to a restaurant_id; a prospect has none and would be dropped
    // into a restaurant AI conversation or the restaurant picker). Route it to
    // the isolated prospecting handler BEFORE restaurant routing.
    const { isProspectingNumber, phoneNumberIdFromBody } = require('./_lib/prospecting/routing');
    const phoneNumberId = phoneNumberIdFromBody(req.body);
    if (isProspectingNumber(phoneNumberId)) {
      if (await answerLeadCode(value?.messages?.[0], phoneNumberId)) return;
      const { handleProspectInbound } = require('./_lib/prospecting/prospect-inbound');
      await handleProspectInbound(adapter, req)
        .catch(err => logger.error('Prospect inbound error:', err.message));
      return;
    }

    // Check if we should handle this message (TwinMe forwarding, etc.)
    const routing = await adapter.shouldHandle(req);
    if (!routing.handle) {
      return; // forwarded or irrelevant
    }

    // Parse the message
    const msg = await adapter.parseIncoming(req);
    if (!msg) {
      return; // no actionable message
    }

    return await processMessage(adapter, msg, { oppositeProvider: 'twilio' });

  } catch (error) {
    logger.error('Webhook error:', error.message);
    throw error;
  }
}

/**
 * Main webhook handler
 */
module.exports = async (req, res) => {
  setWebhookCors(req, res);

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method === 'GET') {
    // Capture body for GET (verification doesn't need raw body, but keep consistent)
    return handleVerification(req, res);
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  // Capture raw body FIRST — body stream must be read before sending the response.
  // On Vercel, the request stream may become unavailable after res.json() is called,
  // causing signature verification to silently fail (no raw bytes for HMAC).
  // Body read is near-instant (<5ms) so this does NOT delay the 200 OK enough for
  // Meta to retry (Meta's timeout is 20s).
  const chunks = [];
  await new Promise((resolve, reject) => {
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', resolve);
    req.on('error', reject);
  });
  const streamBuf = Buffer.concat(chunks);
  if (streamBuf.length > 0) {
    req._rawBody = streamBuf.toString('utf8');
    if (!req.body) {
      try { req.body = JSON.parse(req._rawBody); } catch { req.body = {}; }
    }
  }

  if (rejectOversizedBody(req, res)) return;

  // Process SYNCHRONOUSLY: await the full pipeline BEFORE sending 200. Evidence
  // from live testing showed Vercel killing the Lambda mid-INSERT even though
  // maxDuration was 120s — the Supabase fetch would abort silently, session
  // creation would fail without producing [SESSION_FAIL] logs, and the bot
  // would generate a response from a cached zombie session while the new DB
  // row never landed.
  //
  // Waiting for handlePost here keeps the Lambda alive for its full processing.
  // Meta's 20s webhook-timeout retry budget is handled by Redis dedup
  // (86400s TTL) in processMessage — retries of the same messageId no-op.
  let result;
  try {
    result = await handlePost(req, res);
  } catch (err) {
    logger.error('Webhook post handler error:', err.message);
    if (!res.headersSent) return res.status(503).json({ status: 'retry' });
  }

  if (!res.headersSent) {
    res.status(result?.retryable ? 503 : 200).json({ status: result?.retryable ? 'retry' : 'ok' });
  }
};

module.exports.config = { api: { bodyParser: false } };
