'use strict';
/**
 * Entrega do briefing do gestor: registro e plano B por e-mail.
 *
 * O WhatsApp responde 200 e só depois, pelo webhook, avisa que não entregou
 * (131047 fora da janela de 24h). Por isso o texto é guardado ANTES do envio,
 * e o id da linha viaja na mensagem (biz_opaque_callback_data): o aviso pode
 * chegar antes de o messageId estar gravado.
 */
const { supabaseAdmin } = require('../_lib/supabase');
const { sendBriefingEmail } = require('../_lib/email');
const { createSecureLogger } = require('../_lib/secure-logger');

const logger = createSecureLogger('BriefingDelivery');
const CALLBACK = /^briefing:([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/i;
// Só uma linha ainda sem resultado pode mudar para "failed": é o que impede
// dois avisos iguais de mandarem dois e-mails.
const EM_ABERTO = ['sending', 'accepted'];

/** Guarda o texto na linha criada por tryLogBriefingSent. null = sem registro; o envio segue. */
async function beginBriefingDelivery(restaurantId, briefingType, text) {
  if (!restaurantId || !briefingType) return null;
  try {
    const { data, error } = await supabaseAdmin
      .from('briefings_log')
      .update({ body: text, delivery_status: 'sending' })
      .eq('restaurant_id', restaurantId)
      .eq('briefing_type', briefingType)
      .eq('sent_date', new Date().toISOString().slice(0, 10))
      .select('id')
      .maybeSingle();
    if (error) throw new Error(error.message);
    return data ? { id: data.id, callbackData: `briefing:${data.id}` } : null;
  } catch (err) {
    logger.warn('Briefing sai sem registro de entrega', { restaurantId, error: err.message });
    return null;
  }
}

async function markBriefingAccepted(delivery, messageId) {
  if (!delivery) return;
  // Sem messageId (ligação telefônica) não há recibo: não há por que guardar o texto.
  const patch = { delivery_status: 'accepted', message_id: messageId || null };
  if (!messageId) patch.body = null;
  const { error } = await supabaseAdmin
    .from('briefings_log')
    .update(patch)
    .eq('id', delivery.id)
    .eq('delivery_status', 'sending');
  if (error) logger.warn('Falha ao gravar o aceite do briefing', { error: error.message });
}

async function emailBriefing({ restaurantId, briefingType, text }) {
  const { data: config, error } = await supabaseAdmin
    .schema('restaurant')
    .from('restaurant_config')
    .select('restaurant_name, email, agent_language, notification_preferences')
    .eq('id', restaurantId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  const to = config?.notification_preferences?.briefing_email || config?.email;
  if (!to) {
    logger.error('Briefing não entregue e restaurante sem e-mail', { restaurantId });
    return false;
  }
  const result = await sendBriefingEmail({
    to, text, briefingType, restaurantName: config.restaurant_name, language: config.agent_language,
  });
  return result?.sent === true;
}

/** Falha avisada pelo webhook ou percebida no envio. true = o e-mail saiu. */
async function failBriefingDelivery(id, { code = null, message = null } = {}) {
  const { data: row, error } = await supabaseAdmin
    .from('briefings_log')
    .update({ delivery_status: 'failed', delivery_error_code: code, delivery_error: message })
    .eq('id', id)
    .in('delivery_status', EM_ABERTO)
    .select('id, restaurant_id, briefing_type, body')
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!row?.body) return false;

  logger.warn('Briefing não entregue pelo WhatsApp, indo por e-mail', { restaurantId: row.restaurant_id, code, message });
  let emailed = false;
  try {
    emailed = await emailBriefing({ restaurantId: row.restaurant_id, briefingType: row.briefing_type, text: row.body });
  } catch (err) {
    logger.error('E-mail do briefing falhou', { restaurantId: row.restaurant_id, error: err.message });
  }
  if (!emailed) return false;
  const { error: markError } = await supabaseAdmin
    .from('briefings_log')
    .update({ emailed_at: new Date().toISOString(), body: null })
    .eq('id', id);
  if (markError) logger.warn('E-mail do briefing saiu, mas não foi registrado', { error: markError.message });
  return true;
}

/** Recibo do webhook da Meta. Lança em erro de banco, para a Meta reenviar. */
async function applyBriefingReceipt(statusUpdate) {
  const id = CALLBACK.exec(String(statusUpdate?.biz_opaque_callback_data || ''))?.[1];
  if (!id) return;
  if (statusUpdate.status === 'failed') {
    const e = statusUpdate.errors?.[0];
    await failBriefingDelivery(id, { code: e?.code ?? null, message: e?.title || e?.message || null });
  } else if (statusUpdate.status === 'delivered' || statusUpdate.status === 'read') {
    const { error } = await supabaseAdmin
      .from('briefings_log')
      .update({ delivery_status: statusUpdate.status, body: null })
      .eq('id', id);
    if (error) throw new Error(error.message);
  }
}

module.exports = { beginBriefingDelivery, markBriefingAccepted, failBriefingDelivery, applyBriefingReceipt };
