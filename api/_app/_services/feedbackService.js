/**
 * Feedback Service
 *
 * Manages post-visit feedback collection via WhatsApp.
 * Nothing creates or sends feedback requests any more: the post-visit message
 * goes out through the send-surveys cron (audit of 2026-12-28, F5). What is left
 * reads the table and handles a reply to a request that already exists.
 * - Process guest replies (rating + comment)
 * - Aggregate feedback stats
 */

const { supabaseAdmin } = require('../_lib/supabase');
const { createSecureLogger } = require('../_lib/secure-logger');
const { lerNota } = require('../_lib/rating-reply');

const logger = createSecureLogger('FeedbackService');

/** Depois disto, quem escreve não está mais respondendo ao pedido de feedback. */
const FEEDBACK_REPLY_WINDOW_HOURS = 48;

/**
 * Process a feedback reply from a WhatsApp message.
 * Parses rating (1-5 or star emoji count) and optional comment.
 * @returns {Object|null} Updated feedback record or null
 */
async function processFeedbackReply(restaurantId, customerPhone, messageText, inboundKey = null) {
  // Find the most recent sent feedback for this phone + restaurant
  const { data: feedback, error } = await supabaseAdmin
    .from('guest_feedback')
    .select('id')
    .eq('restaurant_id', restaurantId)
    .eq('customer_phone', customerPhone)
    .eq('status', 'sent')
    .order('sent_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) throw new Error('Feedback record lookup failed');
  if (!feedback) return null;

  // Parse rating from message
  const parsed = parseRatingFromMessage(messageText);

  // SEM NOTA, NÃO É RESPOSTA DE FEEDBACK. Antes, qualquer texto marcava o
  // registro como 'answered' e devolvia truthy — e o processador respondia
  // "Obrigado pelo seu feedback!" e encerrava. Um pedido de feedback enviado na
  // terça e ignorado engolia a reserva pedida na sexta: o cliente escrevia
  // "quero mesa pra 4 sábado" e recebia um agradecimento.
  //
  // Devolver null aqui faz a mensagem seguir para a IA, que é o certo: quem
  // quer avaliar manda a nota; quem manda outra coisa quer falar com o
  // restaurante.
  if (!parsed.rating) {
    logger.info('Mensagem sem nota — não é resposta de feedback, segue para a IA', {
      feedbackId: feedback.id,
    });
    return null;
  }

  const updates = {
    status: 'answered',
    answered_at: new Date().toISOString(),
    rating: parsed.rating,
    ...(inboundKey ? { whatsapp_inbound_key: inboundKey } : {}),
  };
  if (parsed.comment) {
    updates.comment = parsed.comment.slice(0, 1000);
  }

  const { data: updated, error: updateErr } = await supabaseAdmin
    .from('guest_feedback')
    .update(updates)
    .eq('id', feedback.id)
    .select()
    .single();

  if (updateErr) {
    logger.error('Failed to update feedback reply', { error: updateErr.message });
    throw new Error('Feedback reply could not be saved');
  }

  logger.info('Feedback reply processed', {
    feedbackId: feedback.id,
    rating: parsed.rating,
    hasComment: !!parsed.comment,
  });

  return updated;
}

/**
 * Parse rating (1-5) and optional comment from message text.
 * Supports: "5", "5 Great food!", "⭐⭐⭐⭐⭐", "4 - loved the ambiance"
 */
function parseRatingFromMessage(text) {
  const trimmed = (text || '').trim();

  // A leitura vive em _lib/rating-reply, compartilhada com a pesquisa
  // pós-visita. Antes daqui saía `rating: 4` para "4 pessoas amanhã 20h",
  // porque a regex era /^([1-5])\s*(.*)/ e o resto virava "comentário".
  const { nota, comentario } = lerNota(trimmed);
  if (nota !== null) return { rating: nota, comment: comentario };

  // Sem nota: o texto inteiro é comentário. Quem decide se isso basta para
  // dar a resposta como respondida é processFeedbackReply — e não basta.
  return { rating: null, comment: trimmed || null };
}

/**
 * Check if an incoming WhatsApp message is a feedback reply.
 *
 * @param {string} customerPhone
 * @param {string} [restaurantId] Restaurante da conversa, quando já resolvido.
 *   ESCOPO (bug #66): sem ele a busca é só por telefone, via supabaseAdmin, que
 *   ignora RLS — e um cliente com feedback pendente no restaurante A que
 *   escrevesse para o B tinha a nota gravada em A. Continua opcional para não
 *   quebrar chamadores que legitimamente não sabem o restaurante, mas quem
 *   sabe DEVE passar.
 * @returns {Object|null} { feedbackId, restaurantId } or null
 */
async function findPendingFeedbackForPhone(customerPhone, restaurantId) {
  // JANELA: sem ela, um pedido de feedback ignorado ficava 'sent' para sempre e
  // seguia disputando toda mensagem futura daquele número — meses depois. 48h é
  // a mesma janela da pesquisa pós-visita (surveyReplyHandler), pela mesma
  // razão: passado esse prazo, quem escreve não está mais respondendo àquilo.
  const corte = new Date(Date.now() - FEEDBACK_REPLY_WINDOW_HOURS * 3600_000).toISOString();

  let q = supabaseAdmin
    .from('guest_feedback')
    .select('id, restaurant_id')
    .eq('customer_phone', customerPhone)
    .eq('status', 'sent');

  if (restaurantId) q = q.eq('restaurant_id', restaurantId);

  const { data, error } = await q
    .gte('sent_at', corte)
    .order('sent_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) throw new Error('Pending feedback lookup failed');
  if (!data) return null;
  return { feedbackId: data.id, restaurantId: data.restaurant_id };
}

/**
 * Get feedback stats for a restaurant.
 * @param {string} restaurantId
 * @param {number} days - Number of days to look back (default 7)
 */
async function getFeedbackStats(restaurantId, days = 7) {
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();

  const { data, error } = await supabaseAdmin
    .from('guest_feedback')
    .select('id, rating, status, comment, customer_name, answered_at, created_at')
    .eq('restaurant_id', restaurantId)
    .gte('created_at', since)
    .order('created_at', { ascending: false });

  if (error) {
    logger.error('Failed to get feedback stats', { error: error.message });
    return { avg_rating: null, response_rate: 0, total: 0, by_rating: {}, recent: [] };
  }

  const all = data || [];
  const answered = all.filter(f => f.status === 'answered');
  const withRating = answered.filter(f => f.rating != null);
  const sentOrAnswered = all.filter(f => f.status === 'sent' || f.status === 'answered' || f.status === 'expired');

  const avgRating = withRating.length > 0
    ? Math.round((withRating.reduce((sum, f) => sum + f.rating, 0) / withRating.length) * 10) / 10
    : null;

  const byRating = {};
  for (const f of withRating) {
    byRating[f.rating] = (byRating[f.rating] || 0) + 1;
  }

  return {
    avg_rating: avgRating,
    response_rate: sentOrAnswered.length > 0
      ? Math.round((answered.length / sentOrAnswered.length) * 100)
      : 0,
    total: all.length,
    answered_count: answered.length,
    by_rating: byRating,
    recent: answered.slice(0, 10).map(f => ({
      id: f.id,
      rating: f.rating,
      comment: f.comment,
      customer_name: f.customer_name,
      answered_at: f.answered_at,
    })),
  };
}

module.exports = {
  processFeedbackReply,
  findPendingFeedbackForPhone,
  getFeedbackStats,
  parseRatingFromMessage,
};
