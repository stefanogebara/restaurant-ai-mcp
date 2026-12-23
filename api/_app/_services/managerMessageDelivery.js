'use strict';

/**
 * Entrega de mensagens ao gerente: WhatsApp primeiro, e-mail quando ele falha.
 *
 * "Aceita" não é "entregue". A Meta responde 200 a texto livre e áudio fora da
 * janela de 24 h e só depois manda um status `failed` (131047) pelo webhook.
 * Por isso cada envio vira uma linha, criada ANTES de enviar, e o id dela viaja
 * no biz_opaque_callback_data: o recibo pode chegar antes de nós gravarmos o id
 * da mensagem.
 *
 * Janela fechada tem um degrau antes do e-mail: o mesmo texto dentro de um
 * template aprovado, o único formato que a Meta entrega fora das 24 h. Essa
 * linha guarda o 131047 em error_code mesmo depois de entregue.
 *
 * Com o e-mail é igual: a Resend aceita e só depois avisa que devolveu ou nem
 * tentou (endereço bloqueado). O id da linha viaja numa etiqueta do e-mail.
 */
const { supabaseAdmin } = require('../_lib/supabase');
const { createSecureLogger } = require('../_lib/secure-logger');
const { sendManagerFallbackEmail } = require('../_lib/email');
const { sendTemplateMessage } = require('../_lib/whatsapp-sender');
const {
  MANAGER_REPORT_TEMPLATE, getTemplateLanguageCandidates, toTemplateParameter, shorten,
} = require('../_lib/whatsapp-meta-templates');

const logger = createSecureLogger('manager-delivery');

const TABLE = 'manager_whatsapp_messages';
const EMAIL_FAILURES = ['email.bounced', 'email.suppressed', 'email.failed'];
const CALLBACK_PREFIX = 'manager:';
const TEMPLATE_SUFFIX = ':template';
const WINDOW_CLOSED = 131047;
const SAFE_PARAMETER = 900; // o corpo do template vai até 1024, com o texto fixo dele
const BODY_DAYS = 7; // o recibo chega em minutos; depois disso o texto só expõe clientes
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// De quais estados cada recibo pode sair. Recibos chegam fora de ordem.
const ALLOWED_FROM = {
  accepted: ['requested'],
  sent: ['requested', 'accepted'],
  delivered: ['requested', 'accepted', 'sent', 'failed'],
  read: ['requested', 'accepted', 'sent', 'delivered', 'failed'],
  failed: ['requested', 'accepted', 'sent', 'failed'],
};

async function advance(column, value, status, extra = {}) {
  const { data, error } = await supabaseAdmin
    .from(TABLE)
    .update({ ...extra, status, status_updated_at: new Date().toISOString() })
    .eq(column, value)
    .in('status', ALLOWED_FROM[status])
    .select('id, restaurant_id, kind, body, error_code');
  if (error) throw new Error(error.message);
  return data?.[0] || null;
}

/**
 * Endereço seguro para um conteúdo com nomes de clientes. Só dois valem:
 * o que o dono digitou para isto, ou um login que o Google verificou. Login por
 * senha não prova nada: uma conta nossa usa @seatable.io, que é de outra empresa.
 */
async function resolveManagerEmail(restaurantId) {
  const { data: config, error } = await supabaseAdmin
    .schema('restaurant')
    .from('restaurant_config')
    .select('user_id, restaurant_name, agent_language, notification_preferences')
    .eq('id', restaurantId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!config) return { to: null };

  const base = { restaurantName: config.restaurant_name, language: config.agent_language };
  const chosen = String(config.notification_preferences?.briefing_email || '').trim();
  if (EMAIL.test(chosen)) return { ...base, to: chosen };

  if (!config.user_id) return { ...base, to: null };
  const { data, error: userError } = await supabaseAdmin.auth.admin.getUserById(config.user_id);
  if (userError) throw new Error(userError.message);
  const google = (data?.user?.identities || []).find(i => i.provider === 'google');
  return { ...base, to: google?.identity_data?.email || null };
}

/** Manda a linha por e-mail uma vez só, mesmo com recibos repetidos. */
async function emailFallback(message) {
  const { data: claimed, error } = await supabaseAdmin
    .from(TABLE)
    .update({ email_status: 'sending' })
    .eq('id', message.id)
    .in('email_status', ['none', 'failed'])
    .select('id');
  if (error) throw new Error(error.message);
  if (!claimed?.length) return false;

  let outcome = 'failed';
  try {
    outcome = await sendByEmail(message);
  } catch (err) {
    logger.error('E-mail de reserva ao gerente falhou', { restaurantId: message.restaurant_id, kind: message.kind, error: err.message });
  }
  const { error: saveError } = await supabaseAdmin
    .from(TABLE)
    .update({ email_status: outcome, ...(outcome === 'failed' ? {} : { body: null }) })
    .eq('id', message.id)
    .eq('email_status', 'sending'); // o aviso de falha da Resend pode ter chegado antes
  if (saveError) logger.warn('Resultado do e-mail não foi gravado', { error: saveError.message });
  return outcome === 'sent';
}

async function sendByEmail({ id, restaurant_id: restaurantId, kind, body, error_code: errorCode }) {
  if (!body) {
    logger.warn('Mensagem ao gerente não entregue e o texto já foi apagado', { restaurantId, kind });
    return 'failed';
  }
  const { to, restaurantName, language } = await resolveManagerEmail(restaurantId);
  if (!to) {
    logger.warn('Mensagem ao gerente não entregue e sem e-mail seguro cadastrado', { restaurantId, kind });
    return 'no_address';
  }
  const sent = await sendManagerFallbackEmail({ to, restaurantName, language, kind, body, windowClosed: errorCode === WINDOW_CLOSED, messageId: id });
  return sent ? 'sent' : 'failed';
}

/** Apaga o texto das mensagens que nunca receberam recibo. Vale para todos os restaurantes. */
async function eraseOldBodies() {
  try {
    const limit = new Date(Date.now() - BODY_DAYS * 86400000).toISOString();
    const { error } = await supabaseAdmin.from(TABLE).update({ body: null }).lt('created_at', limit).not('body', 'is', null);
    if (error) throw new Error(error.message);
  } catch (err) {
    logger.warn('Textos antigos ao gerente não foram apagados', { error: err.message });
  }
}

/**
 * Envia pelo WhatsApp e acompanha a entrega.
 *
 * @param {object} p
 * @param {string} p.restaurantId
 * @param {string} p.kind - morning | end_of_day | analytics | nome do alerta
 * @param {string} p.body - o texto que vai por e-mail se o WhatsApp falhar
 * @param {(options: {callbackData?: string}) => Promise<{success: boolean}>} p.send
 */
async function deliverToManager({ restaurantId, kind, body, send }) {
  await eraseOldBodies();
  let id = null;
  try {
    const { data, error } = await supabaseAdmin
      .from(TABLE)
      .insert({ restaurant_id: restaurantId, kind, body })
      .select('id')
      .single();
    if (error) throw new Error(error.message);
    id = data.id;
  } catch (err) {
    // Sem rastreio ainda se envia: perder o recibo é melhor que perder a mensagem.
    logger.warn('Rastreio de entrega indisponível', { restaurantId, kind, error: err.message });
  }

  let result;
  try {
    result = await send(id ? { callbackData: `${CALLBACK_PREFIX}${id}` } : {});
  } catch (err) {
    result = { success: false, error: err.message };
  }

  try {
    if (result?.success) {
      if (id) {
        // O id da mensagem primeiro e sozinho: o recibo pode já ter avançado o estado.
        await supabaseAdmin.from(TABLE).update({ provider_message_id: result.messageId || null }).eq('id', id);
        await advance('id', id, 'accepted');
      }
      return { ...result, emailed: false };
    }

    const code = result?.code ?? null;
    logger.warn('WhatsApp recusou a mensagem ao gerente', { restaurantId, kind, code, error: result?.error });
    let emailed = false;
    if (id) {
      const failed = await advance('id', id, 'failed', { error_code: code, error_message: String(result?.error || '').slice(0, 500) });
      if (failed) emailed = await emailFallback(failed);
    } else {
      emailed = (await sendByEmail({ restaurant_id: restaurantId, kind, body, error_code: code })) === 'sent';
    }
    return { ...result, success: false, emailed };
  } catch (err) {
    logger.error('Falha ao acompanhar a mensagem ao gerente', { restaurantId, kind, error: err.message });
    return { ...result, success: !!result?.success, emailed: false };
  }
}

/**
 * A janela fechou: reserva a única tentativa por template. O error_code vazio é
 * a trava, então um recibo repetido não manda duas vezes.
 */
async function claimTemplateTry(column, value) {
  const { data, error } = await supabaseAdmin
    .from(TABLE)
    .update({ status: 'requested', error_code: WINDOW_CLOSED, status_updated_at: new Date().toISOString() })
    .eq(column, value)
    .in('status', ['requested', 'accepted', 'sent'])
    .is('error_code', null)
    .select('id, restaurant_id, kind, body');
  if (error) throw new Error(error.message);
  return data?.[0] || null;
}

async function sendAsTemplate(row, to) {
  if (!to || !row.body) return { success: false, error: 'sem destinatário ou sem texto' };
  const { data: config, error } = await supabaseAdmin
    .schema('restaurant')
    .from('restaurant_config')
    .select('agent_language')
    .eq('id', row.restaurant_id)
    .maybeSingle();
  if (error) return { success: false, error: error.message };
  const { name, language } = MANAGER_REPORT_TEMPLATE;
  if (!getTemplateLanguageCandidates(config?.agent_language || 'pt-BR').includes(language)) {
    return { success: false, error: 'sem template aprovado no idioma do restaurante' };
  }

  const options = { callbackData: `${CALLBACK_PREFIX}${row.id}${TEMPLATE_SUFFIX}` };
  const text = toTemplateParameter(row.body);
  const full = await sendTemplateMessage(to, name, language, [text], options);
  // Só repete o que a Meta recusou com certeza; sem resposta, pode ter chegado.
  if (full.success || full.ambiguo || text.length <= SAFE_PARAMETER) return full;
  return sendTemplateMessage(to, name, language, [shorten(text, SAFE_PARAMETER)], options);
}

/** @returns {Promise<boolean>} true se a Meta aceitou o template */
async function retryAsTemplate(row, to) {
  let result;
  try {
    result = await sendAsTemplate(row, to);
  } catch (err) {
    result = { success: false, error: err.message };
  }
  const where = { restaurantId: row.restaurant_id, kind: row.kind };
  if (!result.success) {
    logger.warn('Template ao gerente não saiu', { ...where, code: result.errorCode, error: result.error });
    return false;
  }
  logger.info('Mensagem ao gerente reenviada por template', where);
  const { error } = await supabaseAdmin.from(TABLE).update({ provider_message_id: result.messageId || null }).eq('id', row.id);
  if (error) logger.warn('Id do template não foi gravado', { ...where, error: error.message });
  return true;
}

/** Recibo do webhook da Meta. Ignora em silêncio o que não é mensagem de gerente. */
async function applyManagerReceipt(statusUpdate) {
  const status = statusUpdate?.status;
  if (!['sent', 'delivered', 'read', 'failed'].includes(status)) return;

  const callback = String(statusUpdate.biz_opaque_callback_data || '');
  const viaTemplate = callback.endsWith(TEMPLATE_SUFFIX);
  const ours = callback.startsWith(CALLBACK_PREFIX)
    ? callback.slice(CALLBACK_PREFIX.length, viaTemplate ? -TEMPLATE_SUFFIX.length : undefined)
    : null;
  // Outra mensagem nossa, com a etiqueta dela (reservation:…): não é daqui.
  if (callback && !(ours && UUID.test(ours))) return;
  if (!ours && !statusUpdate.id) return;

  const metaError = statusUpdate.errors?.[0];
  const extra = {};
  if (status === 'failed') {
    extra.error_code = Number(metaError?.code) || null;
    extra.error_message = String(metaError?.title || metaError?.message || '').slice(0, 500) || null;
  }
  if (status === 'delivered' || status === 'read') extra.body = null;

  let [column, value] = ours ? ['id', ours] : ['provider_message_id', statusUpdate.id];
  try {
    if (extra.error_code === WINDOW_CLOSED && !viaTemplate) {
      const claimed = await claimTemplateTry(column, value);
      if (claimed && await retryAsTemplate(claimed, statusUpdate.recipient_id)) return;
      // Recibo repetido: se o template saiu, a linha já tem o id dele e nada casa.
      // Se não saiu (o banco caiu no meio), ainda tem o id antigo e segue para o e-mail.
      if (!claimed) [column, value] = ['provider_message_id', statusUpdate.id];
    }
    const row = await advance(column, value, status, extra);
    if (row && status === 'failed') {
      logger.warn('WhatsApp não entregou a mensagem ao gerente', { restaurantId: row.restaurant_id, kind: row.kind, code: row.error_code });
      await emailFallback(row);
    }
  } catch (err) {
    // Só pede nova tentativa à Meta quando a mensagem é com certeza nossa.
    if (ours) throw err;
    logger.warn('Consulta de recibo do gerente falhou', { error: err.message });
  }
}

/**
 * Aviso da Resend de que o e-mail não chegou. O corpo do webhook não é
 * assinado: o que o autoriza é a etiqueta, um uuid aleatório que só nós e a
 * Resend conhecemos, e o pior que ela permite é marcar uma linha como falha.
 * O texto sai junto: repetir o envio ao mesmo endereço daria no mesmo.
 *
 * @returns {Promise<boolean>} true se era um e-mail ao gerente
 */
async function applyManagerEmailFailure(event) {
  const id = event?.data?.tags?.manager_message;
  if (!EMAIL_FAILURES.includes(event?.type) || !UUID.test(String(id))) return false;

  const { data, error } = await supabaseAdmin
    .from(TABLE)
    .update({ email_status: 'failed', body: null })
    .eq('id', id)
    .in('email_status', ['sending', 'sent'])
    .select('restaurant_id, kind');
  if (error) throw new Error(error.message);
  if (!data?.length) return false;
  logger.error('E-mail ao gerente não foi entregue', { restaurantId: data[0].restaurant_id, kind: data[0].kind, event: event.type });
  return true;
}

module.exports = { deliverToManager, applyManagerReceipt, applyManagerEmailFailure, EMAIL_FAILURES, resolveManagerEmail };
