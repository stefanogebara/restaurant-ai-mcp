/**
 * POST /api/demo/web-chat   { token, message, message_id }
 *
 * O chat da página do demo, rodando no MOTOR REAL do WhatsApp (processWithAI):
 * a reserva feita aqui é gravada de verdade (o banco a marca como is_test).
 *
 * Segurança: o visitante nunca escolhe o telefone do remetente. Ele é o
 * telefone de teste JÁ verificado do restaurante ou, sem um, um telefone fictício
 * derivado do token. Este endpoint não verifica telefone (isso só acontece quando
 * o visitante responde pelo WhatsApp) e não passa pelo message-processor.
 *
 * Idempotência: message_id (UUID do cliente) entra na chave externa da reserva
 * (bookingExternalId). Um segundo pedido com o mesmo message_id não chama o motor.
 *
 * Nunca registra o token, o texto da mensagem nem telefone.
 */
const { supabaseAdmin } = require('./_lib/supabase');
const { checkAndApplyRateLimit } = require('./_lib/rate-limit');
const { setInternalCors, handlePreflight } = require('./_lib/cors');
const { createSecureLogger } = require('./_lib/secure-logger');
const dailyLimit = require('./_lib/demo-daily-limit');
const { getOrCreateSession, updateSessionConversationHistory } = require('./_lib/whatsapp-sessions');
const { inboundIdentity } = require('./_lib/channels/receiver-identity');
const { verifiedTestPhone, placeholderPhone, noteTestRestaurant } = require('./_lib/test-mode');
const { processWithAI, cleanHistoryForStorage } = require('./_services/whatsapp/conversation');
const { bookingExternalId } = require('./_services/whatsapp/booking-intent');

const logger = createSecureLogger('DemoWebChat');

const DAILY_LIMIT = 150;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const NOTICE = {
  pt: 'Em produção, a confirmação iria para o WhatsApp do cliente.',
  en: 'In production, the confirmation would go to the guest\'s WhatsApp.',
  es: 'En producción, la confirmación iría al WhatsApp del cliente.',
};
const ALREADY = {
  pt: 'Já registrei esse pedido. Se quiser fazer outra reserva, é só me dizer.',
  en: 'I already registered that request. If you want to make another booking, just tell me.',
  es: 'Ya registré ese pedido. Si quieres hacer otra reserva, solo dímelo.',
};

// Tests only.
function _reset(fakeRedis) { dailyLimit._reset(fakeRedis); }

const twoLetterLanguage = (config) =>
  ['pt', 'en', 'es'].find(l => l === String(config.agent_language || config.language || 'pt').toLowerCase().split(/[-_]/)[0]) || 'pt';

async function findBooking(restaurantId, externalId) {
  const { data, error } = await supabaseAdmin
    .from('reservations')
    .select('reservation_id, date, time, party_size, customer_name')
    .eq('restaurant_id', restaurantId)
    .eq('external_id', externalId)
    .maybeSingle();
  if (error) throw new Error('booking lookup failed');
  if (!data) return null;
  return {
    reservation_id: data.reservation_id,
    date: data.date,
    time: data.time,
    party_size: data.party_size,
    customer_name: data.customer_name,
  };
}

async function handler(req, res) {
  setInternalCors(req, res);
  if (handlePreflight(req, res)) return;
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  if (await checkAndApplyRateLimit(req, res, 'demo-web-chat')) return;

  const { token, message, message_id: messageId } = req.body || {};
  // demo_token is a uuid column: any other shape cannot match a row, and the
  // database answers it with an error (a 500 in production on 20/12/2026).
  if (typeof token !== 'string' || !UUID_RE.test(token)) {
    return res.status(404).json({ error: 'Demo not found' });
  }
  const text = typeof message === 'string' ? message.trim() : '';
  if (!text || text.length > 500) return res.status(400).json({ error: 'Invalid message' });
  if (typeof messageId !== 'string' || !UUID_RE.test(messageId)) {
    return res.status(400).json({ error: 'Invalid message_id' });
  }

  let config;
  try {
    const { data, error } = await supabaseAdmin
      .schema('restaurant')
      .from('restaurant_config')
      .select('*')
      .eq('demo_token', token)
      .eq('is_demo', true)
      .gt('demo_expires_at', new Date().toISOString())
      .maybeSingle();
    if (error) throw error;
    config = data;
  } catch (err) {
    logger.error('Demo lookup failed', { error: err?.message || String(err) });
    return res.status(500).json({ error: 'Internal error' });
  }
  if (!config) return res.status(404).json({ error: 'Demo not found' });

  if (config.is_demo === true) noteTestRestaurant(config.id);

  if (!(await dailyLimit.withinDailyLimit('web-chat', token, DAILY_LIMIT))) {
    return res.status(429).json({ error: 'Daily message limit reached for this demo.' });
  }

  const restaurantId = config.id;
  const language = twoLetterLanguage(config);

  try {
    const verified = await verifiedTestPhone(restaurantId);
    let senderPhone = verified || placeholderPhone(token);
    const receiver = `web:${restaurantId}`;
    let identity = inboundIdentity('web', receiver, senderPhone);
    if (!identity) { // telefone verificado em formato inutilizável: volta ao fictício
      senderPhone = placeholderPhone(token);
      identity = inboundIdentity('web', receiver, senderPhone);
    }
    if (!identity) return res.status(500).json({ error: 'Internal error' });

    const inboundContext = {
      providerName: 'web',
      receiver,
      messageId,
      timezone: config.timezone,
      language,
      reservationSettings: config.reservation_settings,
      averageDiningDurationMinutes: config.average_dining_duration_minutes,
    };
    const externalId = bookingExternalId(inboundContext, restaurantId);
    // The notices are ours, not the AI's: they follow the language of the page
    // the visitor is reading. The AI itself answers in the language it is written to.
    const pageLanguage = ['pt', 'en', 'es'].find(l => l === String(req.body?.lang || '').toLowerCase().split(/[-_]/)[0]) || language;
    const notice = (booking) => (booking ? NOTICE[pageLanguage] : null);

    // Mesmo message_id de novo: o motor não roda outra vez.
    const earlier = await findBooking(restaurantId, externalId).catch(() => null);
    if (earlier) {
      return res.json({ reply: ALREADY[pageLanguage], booking: earlier, test_mode_notice: notice(earlier) });
    }

    let session = await getOrCreateSession(identity.senderPhone, `web:${restaurantId}`, identity);
    if (!session) return res.status(503).json({ error: 'Session unavailable' });
    // Unreachable while the receiver carries the restaurant; if a session of
    // another restaurant ever shows up, its history is never used.
    const foreignSession = Boolean(session.restaurant_id) && session.restaurant_id !== restaurantId;
    // The session row is NOT bound with setSessionRestaurant: its restaurant_id
    // has a foreign key to restaurant_registry, where a test restaurant is not
    // registered, so the write failed on every message in production
    // (20/12/2026, two retries and an error log each time). The receiver
    // `web:<restaurant id>` already ties the row to this restaurant, and the
    // restaurant used below always comes from the token, never from the row.
    session = {
      ...session,
      restaurant_id: restaurantId,
      restaurant: {
        id: restaurantId,
        restaurant_name: config.restaurant_name,
        language: config.language || language,
        agent_language: config.agent_language,
        timezone: config.timezone,
        reservation_settings: config.reservation_settings,
        average_dining_duration_minutes: config.average_dining_duration_minutes,
      },
      inbound_provider: 'web',
      inbound_receiver: receiver,
    };

    const history = !foreignSession && Array.isArray(session.conversation_history) ? session.conversation_history : [];
    const reply = await processWithAI(text, session, history, inboundContext);

    const newPair = cleanHistoryForStorage([
      { role: 'user', content: text },
      { role: 'assistant', content: reply },
    ]);
    try {
      await updateSessionConversationHistory(
        session.id,
        cleanHistoryForStorage([...history, ...newPair]),
        foreignSession ? {} : { appendMessages: newPair },
      );
    } catch (err) {
      logger.warn('History not saved (non-fatal)', { error: err?.message });
    }

    const booking = await findBooking(restaurantId, externalId).catch((err) => {
      logger.warn('Booking lookup after the engine failed', { error: err?.message });
      return null;
    });
    return res.json({ reply, booking, test_mode_notice: notice(booking) });
  } catch (err) {
    logger.error('Web chat failed', { error: err?.message || String(err) });
    return res.status(500).json({ error: 'Internal error' });
  }
}

module.exports = handler;
module.exports._reset = _reset;
