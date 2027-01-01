/**
 * WhatsApp Sender Library
 *
 * Shared WhatsApp messaging functions extracted from whatsapp-webhook.js.
 * Provides sendWhatsAppMessage, sendTemplateMessage, isWhatsAppConfigured,
 * and sendReservationConfirmation for use across the codebase.
 *
 * Usage:
 *   const { sendReservationConfirmation, isWhatsAppConfigured } = require('./whatsapp-sender');
 */

const { getTemplate } = require('./whatsapp-templates');
const { createSecureLogger } = require('./secure-logger');
const { whatsappBold } = require('./whatsapp-bold');

const logger = createSecureLogger('WhatsAppSender');
// A recipient's number goes to the log only under the key `phone`: the secure
// logger masks by key name and leaves the message text as written.

const WHATSAPP_API_URL = 'https://graph.facebook.com/v18.0';

/**
 * Check if WhatsApp sending is configured (env vars present).
 * @returns {boolean}
 */
function isWhatsAppConfigured() {
  return !!(process.env.WHATSAPP_PHONE_NUMBER_ID && process.env.WHATSAPP_ACCESS_TOKEN);
}

/**
 * Look up the whatsapp_provider for a restaurant from restaurant_config.
 * Returns 'meta' (default) or 'twilio'.
 *
 * @param {string} restaurantId - UUID of the restaurant
 * @returns {Promise<string>} 'meta' | 'twilio'
 */
async function getWhatsAppProvider(restaurantId) {
  if (!restaurantId) return 'meta';

  try {
    const { supabaseAdmin } = require('./supabase');
    const { data } = await supabaseAdmin
      .schema('restaurant')
      .from('restaurant_config')
      .select('whatsapp_provider')
      .eq('id', restaurantId)
      .maybeSingle();

    return data?.whatsapp_provider || 'meta';
  } catch (err) {
    logger.error('getWhatsAppProvider lookup failed, defaulting to meta:', err.message);
    return 'meta';
  }
}

/**
 * Resolve which Meta phone_number_id to send from.
 *
 * Defaults to the customer-facing reservation number (WHATSAPP_PHONE_NUMBER_ID).
 * The prospecting agent passes { phoneNumberId: PROSPECTING_PHONE_NUMBER_ID } so
 * cold outreach goes out from a SEPARATE number — isolating its Meta quality
 * rating from the number restaurants depend on. The access token + WABA are
 * shared, so only the number id changes.
 * @private
 */
function resolvePhoneNumberId(options = {}) {
  return options.phoneNumberId || process.env.WHATSAPP_PHONE_NUMBER_ID;
}

/**
 * Send a WhatsApp text message via Meta Cloud API.
 * @private
 */
async function sendViaMeta(to, message, options = {}) {
  const phoneNumberId = resolvePhoneNumberId(options);
  const accessToken = process.env.WHATSAPP_ACCESS_TOKEN;

  if (!phoneNumberId || !accessToken) {
    logger.error('Missing WHATSAPP_PHONE_NUMBER_ID or WHATSAPP_ACCESS_TOKEN');
    return { success: false, error: 'WhatsApp not configured', definitiveFailure: true };
  }

  // NOTE: NO RETRY. Meta's /messages endpoint is NOT idempotent without a
  // client-side biz_opaque_callback_data key. A fetch-level retry (network
  // hiccup after Meta already accepted the send) produces two visible
  // deliveries to the user. Observed in production 2026-04-22: every reply
  // was sent twice (generic + proper) because a withRetry wrap re-fired
  // sends. Meta's own webhook retry + our dedup table handle the inverse
  // case (incoming message delivered twice).
  try {
    const response = await fetch(`${WHATSAPP_API_URL}/${phoneNumberId}/messages`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${accessToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to,
        ...(options.buttons?.length
          ? { type: 'interactive', interactive: { type: 'button', body: { text: message },
            action: { buttons: options.buttons.slice(0, 3).map(button => ({ type: 'reply',
              reply: { id: String(button.id).slice(0, 256), title: String(button.title).slice(0, 20) } })) } } }
          : { type: 'text', text: { body: message } }),
        ...(options.callbackData ? { biz_opaque_callback_data: options.callbackData } : {})
      })
    });

    const data = await response.json();

    if (!response.ok) {
      logger.error('WhatsApp send error:', { status: response.status, data: JSON.stringify(data) });
      // `code` sobe junto porque é ele que distingue "passou das 24h" (regra
      // normal da Meta) de "token recusado" (produto fora do ar). Sem o código,
      // send-result.js teria que adivinhar pelo texto, que muda sem aviso.
      return {
        success: false,
        error: data.error?.message || 'Failed to send',
        code: data.error?.code,
        subcode: data.error?.error_subcode,
        definitiveFailure: response.status >= 400 && response.status < 500,
      };
    }

    logger.info('WhatsApp message sent', { phone: to, msgId: data.messages?.[0]?.id });
    return { success: true, messageId: data.messages?.[0]?.id };
  } catch (error) {
    logger.error('WhatsApp send exception:', error);
    return { success: false, error: error.message };
  }
}

/**
 * Send a WhatsApp text message via Twilio.
 * @private
 */
async function sendViaTwilio(to, message) {
  try {
    const twilio = require('twilio');
    const accountSid = process.env.TWILIO_ACCOUNT_SID;
    const authToken = process.env.TWILIO_AUTH_TOKEN;
    const twilioWhatsAppNumber = process.env.TWILIO_WHATSAPP_NUMBER;

    if (!accountSid || !authToken || !twilioWhatsAppNumber) {
      logger.error('Missing TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, or TWILIO_WHATSAPP_NUMBER');
      return { success: false, error: 'Twilio not configured', definitiveFailure: true };
    }

    const client = twilio(accountSid, authToken);
    const toNumber = to.startsWith('whatsapp:') ? to : `whatsapp:${to}`;
    const fromNumber = twilioWhatsAppNumber.startsWith('whatsapp:')
      ? twilioWhatsAppNumber
      : `whatsapp:${twilioWhatsAppNumber}`;

    // NO retry — Twilio's messages.create is not idempotent without an
    // Idempotency-Key header. Retry on a network glitch after Twilio
    // already queued the send produces a duplicate delivery. Same rationale
    // as sendViaMeta above.
    const result = await client.messages.create({
      body: message,
      from: fromNumber,
      to: toNumber
    });

    logger.info('Twilio WhatsApp message sent', { phone: to, sid: result.sid });
    return { success: true, messageId: result.sid };
  } catch (error) {
    logger.error('Twilio WhatsApp send exception:', error);
    return { success: false, error: error.message,
      definitiveFailure: Number(error.status) >= 400 && Number(error.status) < 500 };
  }
}

/**
 * Send a WhatsApp text message, routing to the correct provider.
 *
 * @param {string} to - Recipient phone number (e.g. +5511999999999)
 * @param {string} message - Message body text
 * @param {object} [options] - Optional configuration
 * @param {string} [options.provider] - Force a specific provider ('meta' | 'twilio')
 * @param {string} [options.phoneNumberId] - Override the Meta sender number id
 *   (e.g. the prospecting number). Defaults to WHATSAPP_PHONE_NUMBER_ID.
 * @returns {{ success: boolean, messageId?: string, error?: string }}
 */
// Meta refuses a button message whose text is longer than this.
const BUTTON_BODY_LIMIT = 1024;

async function sendWhatsAppMessage(to, message, options = {}) {
  const provider = options.provider || 'meta';

  // Here and not in each caller: the Manager AI, the briefings and the campaigns all pass through.
  const body = whatsappBold(message);
  // options.buttons: reply buttons under the text, Meta only and only while
  // the text fits a button message. Where they cannot go, options.fallbackFooter
  // (the line that names the word to type) goes under the text instead.
  const wantsButtons = Array.isArray(options.buttons) && options.buttons.length > 0;
  const withFooter = wantsButtons && options.fallbackFooter ? `${body}\n\n${options.fallbackFooter}` : body;
  if (provider === 'twilio') {
    return sendViaTwilio(to, withFooter);
  }
  if (wantsButtons && body.length <= BUTTON_BODY_LIMIT) return sendViaMeta(to, body, options);
  return sendViaMeta(to, withFooter, { ...options, buttons: undefined });
}

/**
 * Send a WhatsApp template message via Meta Cloud API.
 * Used for business-initiated messages (outside 24-hour window).
 *
 * @param {string} to - Recipient phone number
 * @param {string} templateName - Name of approved template (e.g. 'reservation_confirmed')
 * @param {string} languageCode - Template language ('en', 'es', 'pt')
 * @param {string[]} bodyParameters - Array of strings for {{1}}, {{2}}, etc. placeholders
 * @param {object} [options] - Optional configuration
 * @param {string} [options.phoneNumberId] - Override the Meta sender number id
 *   (e.g. the prospecting number). Defaults to WHATSAPP_PHONE_NUMBER_ID.
 * @param {string} [options.callbackData] - Opaque correlation echoed in Meta status callbacks.
 * @returns {{ success: boolean, messageId?: string, waId?: string, error?: string }}
 */
async function sendTemplateMessage(to, templateName, languageCode = 'en', bodyParameters = [], options = {}) {
  const phoneNumberId = resolvePhoneNumberId(options);
  const accessToken = process.env.WHATSAPP_ACCESS_TOKEN;

  if (!phoneNumberId || !accessToken) {
    logger.error('Missing WHATSAPP_PHONE_NUMBER_ID or WHATSAPP_ACCESS_TOKEN');
    return { success: false, error: 'WhatsApp not configured' };
  }

  try {
    const components = [];
    if (bodyParameters.length > 0) {
      components.push({
        type: 'body',
        parameters: bodyParameters.map(param => ({
          type: 'text',
          text: String(param)
        }))
      });
    }

    const payload = {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to,
      type: 'template',
      template: {
        name: templateName,
        language: { code: languageCode },
        components
      }
    };

    if (options.callbackData) payload.biz_opaque_callback_data = options.callbackData;

    logger.info(`Sending template '${templateName}'`);

    const response = await fetch(`${WHATSAPP_API_URL}/${phoneNumberId}/messages`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${accessToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(payload)
    });

    const data = await response.json();

    if (!response.ok) {
      logger.error('Template send error:', data);
      return { success: false, error: data.error?.message || 'Failed to send template', errorCode: data.error?.code };
    }

    logger.info(`Template '${templateName}' sent, messageId: ${String(data.messages?.[0]?.id).slice(-8)}`);
    // The id under which this person's messages arrive. A Brazilian mobile may lose its ninth digit in it.
    const waId = data.contacts?.[0]?.wa_id;
    return { success: true, messageId: data.messages?.[0]?.id, ...(waId ? { waId } : {}) };
  } catch (error) {
    // AMBÍGUO, não "falhou". Aqui a requisição partiu e a resposta não voltou
    // (timeout, rede, função morrendo). A Meta pode ter entregue a mensagem —
    // não temos como saber. Quem trata isto como fracasso e devolve o lead
    // para a fila REENVIA um template que já chegou: em 04/ago, 23 de 67 donos
    // receberam a abordagem 2x ou 3x por causa disso, sob a pressão de 60
    // envios numa invocação só. Para venda fria o erro barato é não mandar.
    logger.error('Template send exception (resultado AMBÍGUO, pode ter sido entregue):', error);
    return { success: false, ambiguo: true, error: error.message };
  }
}

/**
 * Send a reservation confirmation via WhatsApp using the local template system.
 *
 * @param {string} customerPhone - Customer phone number
 * @param {object} details - Reservation details
 * @param {string} details.reservationId
 * @param {string} details.customerName
 * @param {number} details.partySize
 * @param {string} details.date
 * @param {string} details.time
 * @param {string} details.restaurantName
 * @param {string} [details.language='en'] - Language code
 * @returns {{ success: boolean, messageId?: string, error?: string }}
 */
async function sendReservationConfirmation(customerPhone, details) {
  const { reservationId, customerName, partySize, date, time, restaurantName, language = 'en' } = details;

  if (!isWhatsAppConfigured()) {
    return { success: false, error: 'WhatsApp not configured' };
  }

  const message = getTemplate('reservation_confirmed', language, {
    name: customerName,
    restaurant: restaurantName,
    date,
    time,
    partySize,
    reservationId
  });

  if (!message) {
    return { success: false, error: 'Failed to render template' };
  }

  return sendWhatsAppMessage(customerPhone, message);
}

/**
 * Send a new booking alert to the restaurant owner via WhatsApp.
 *
 * @param {string} ownerPhone - Restaurant owner's phone number
 * @param {object} details - Booking details
 * @param {string} details.reservationId
 * @param {string} details.customerName
 * @param {string} details.customerPhone
 * @param {number} details.partySize
 * @param {string} details.date
 * @param {string} details.time
 * @param {string} [details.language='en']
 * @returns {{ success: boolean, messageId?: string, error?: string }}
 */
async function sendNewBookingAlertWhatsApp(ownerPhone, details) {
  const { reservationId, customerName, customerPhone, partySize, date, time, language = 'en' } = details;

  if (!isWhatsAppConfigured()) {
    return { success: false, error: 'WhatsApp not configured' };
  }

  const message = getTemplate('new_booking_alert', language, {
    customerName,
    partySize,
    date,
    time,
    phone: customerPhone,
    reservationId
  });

  if (!message) {
    return { success: false, error: 'Failed to render template' };
  }

  return sendWhatsAppMessage(ownerPhone, message);
}

/**
 * Send a WhatsApp audio message (voice note) via Meta Cloud API.
 *
 * @param {string} to - Recipient phone number (e.g. +5511999999999)
 * @param {string} audioUrl - Publicly accessible audio URL (e.g. Supabase signed URL)
 * @param {object} [options]
 * @param {string} [options.callbackData] - Opaque correlation echoed in Meta status callbacks.
 * @returns {{ success: boolean, messageId?: string, error?: string }}
 */
async function sendWhatsAppAudioMessage(to, audioUrl, options = {}) {
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  const accessToken = process.env.WHATSAPP_ACCESS_TOKEN;

  if (!phoneNumberId || !accessToken) {
    logger.error('Missing WHATSAPP_PHONE_NUMBER_ID or WHATSAPP_ACCESS_TOKEN');
    return { success: false, error: 'WhatsApp not configured' };
  }

  try {
    const response = await fetch(`${WHATSAPP_API_URL}/${phoneNumberId}/messages`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${accessToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to,
        type: 'audio',
        audio: { link: audioUrl },
        ...(options.callbackData ? { biz_opaque_callback_data: options.callbackData } : {})
      })
    });

    const data = await response.json();

    if (!response.ok) {
      logger.error('WhatsApp audio send error:', { status: response.status, data: JSON.stringify(data) });
      return { success: false, error: data.error?.message || 'Failed to send audio', code: data.error?.code };
    }

    logger.info('WhatsApp audio sent', { phone: to, msgId: data.messages?.[0]?.id });
    return { success: true, messageId: data.messages?.[0]?.id };
  } catch (error) {
    logger.error('WhatsApp audio send exception:', error);
    return { success: false, error: error.message };
  }
}

/**
 * Send a WhatsApp image message via Meta Cloud API.
 * @param {string} to - Recipient phone
 * @param {string} imageUrl - Public URL of the image (PNG/JPEG)
 * @param {string} [caption] - Optional caption text
 */
async function sendWhatsAppImageMessage(to, imageUrl, caption) {
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  const accessToken = process.env.WHATSAPP_ACCESS_TOKEN;

  if (!phoneNumberId || !accessToken) {
    return { success: false, error: 'WhatsApp not configured' };
  }

  try {
    const response = await fetch(`${WHATSAPP_API_URL}/${phoneNumberId}/messages`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to,
        type: 'image',
        image: {
          link: imageUrl,
          ...(caption ? { caption } : {}),
        },
      }),
    });

    const data = await response.json();
    if (data.messages?.[0]?.id) {
      logger.info('WhatsApp image sent', { phone: to, messageId: data.messages[0].id });
      return { success: true, messageId: data.messages[0].id };
    }
    logger.error('WhatsApp image send failed', { response: data });
    return { success: false, error: data.error?.message || 'Send failed' };
  } catch (error) {
    logger.error('WhatsApp image error', { error: error.message });
    return { success: false, error: error.message };
  }
}

/**
 * Send a WhatsApp document message (PDF, etc.) via Meta Cloud API.
 *
 * @param {string} to - Recipient phone number (E.164)
 * @param {string} documentUrl - Publicly accessible document URL
 * @param {string} [caption=''] - Optional caption text
 * @param {string} [filename='relatorio.pdf'] - Display filename
 * @returns {{ success: boolean, messageId?: string, error?: string }}
 */
async function sendWhatsAppDocumentMessage(to, documentUrl, caption = '', filename = 'relatorio.pdf', options = {}) {
  const phoneNumberId = resolvePhoneNumberId(options);
  const accessToken = process.env.WHATSAPP_ACCESS_TOKEN;

  if (!phoneNumberId || !accessToken) {
    logger.error('Missing WHATSAPP_PHONE_NUMBER_ID or WHATSAPP_ACCESS_TOKEN');
    return { success: false, error: 'WhatsApp not configured', definitiveFailure: true };
  }

  try {
    const response = await fetch(`${WHATSAPP_API_URL}/${phoneNumberId}/messages`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to,
        type: 'document',
        document: {
          link: documentUrl,
          filename,
          ...(caption ? { caption } : {}),
        },
        ...(options.callbackData ? { biz_opaque_callback_data: options.callbackData } : {}),
      }),
    });

    const data = await response.json();

    if (!response.ok) {
      logger.error('WhatsApp document send error:', { status: response.status, data: JSON.stringify(data) });
      return { success: false, error: data.error?.message || 'Failed to send document', code: data.error?.code,
        definitiveFailure: response.status >= 400 && response.status < 500 };
    }

    logger.info('WhatsApp document sent', { phone: to, msgId: data.messages?.[0]?.id });
    return { success: true, messageId: data.messages?.[0]?.id };
  } catch (error) {
    logger.error('WhatsApp document send exception:', error);
    return { success: false, error: error.message };
  }
}

module.exports = {
  isWhatsAppConfigured,
  getWhatsAppProvider,
  sendWhatsAppMessage,
  sendWhatsAppAudioMessage,
  sendWhatsAppImageMessage,
  sendWhatsAppDocumentMessage,
  sendTemplateMessage,
  sendReservationConfirmation,
  sendNewBookingAlertWhatsApp,
};
