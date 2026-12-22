'use strict';

/**
 * Vincula o telefone do dono ao restaurante de DEMO, para que a resposta dele no
 * WhatsApp seja atendida pela IA do demo dele — e não pelo roteamento normal.
 *
 * ── COMO ISTO FUNCIONA (e por que é pequeno)
 *
 * `processWithAI` resolve o restaurante por `session.restaurant?.id ||
 * session.restaurant_id` e depois lê TODA a configuração direto de
 * `restaurant.restaurant_config` — que é exatamente onde os demos vivem. Então
 * não é preciso ensinar o roteamento sobre demos: basta a SESSÃO do telefone
 * apontar para o demo, e o resto do pipeline funciona sem alteração.
 *
 * ── O QUE MOLDA O DESENHO (medido no projeto de PRODUÇÃO, ckforlwdhewexyqljsaf)
 *
 * 1. `is_active: false` é o que torna isto seguro:
 *    `getAllActiveRestaurants()` filtra por `is_active`, então o demo NUNCA
 *    aparece no seletor de restaurantes nem no auto-assign de um cliente real.
 *    Ele é alcançável apenas por vínculo explícito de sessão — este.
 *
 * 2. O upsert no registry NÃO é obrigatório, mas é deliberado: o passo 8b do
 *    message-processor re-hidrata `session.restaurant` a partir do registry, e
 *    ter a linha lá mantém o log do pipeline legível ("fora do registry ativo,
 *    mas existe no config — segue (demo)") em vez de um aviso órfão.
 *
 * ── CORREÇÃO DE UMA PREMISSA MINHA QUE ERA FALSA
 *
 * Eu havia escrito aqui que `whatsapp_sessions.restaurant_id` tem FK para
 * `restaurant_registry` com `ON DELETE SET NULL`, e que portanto a limpeza de
 * sessão órfã acontecia de graça quando o cron apagasse o demo expirado.
 *
 * Isso veio de uma consulta feita no projeto Supabase ERRADO. Sondei produção
 * (insert com restaurant_id inexistente → HTTP 201, aceito): **não existe FK**.
 * Logo não existe SET NULL, e a limpeza NÃO é automática — ela foi implementada
 * à mão no passo 8b-bis do message-processor. Sem isso, a sessão seguiria
 * apontando para um id morto e o dono conversaria com um prompt genérico
 * pensando que era a IA dele.
 */

const { createSecureLogger } = require('./secure-logger');
const { supabaseAdmin } = require('./supabase');
const { isTestRestaurant, confirmStillTest } = require('./test-mode');
const { registerTestRestaurant, removeInactiveRestaurant, getAllActiveRestaurants } = require('./restaurant-registry');
const { getOrCreateSession, getSessionByPhone, setSessionRestaurant, unbindDemoSession } = require('./whatsapp-sessions');
const { phoneForms } = require('./normalize-phone');
const { inboundIdentity, resolveReceiver, demoConversationId } = require('./channels/receiver-identity');

const logger = createSecureLogger('DemoWhatsAppLink');

/**
 * O dono pode ter confirmado "Ficar com ela" durante o vínculo. Desfaz só o que
 * este pedido gravou: a sessão que ainda leva a marca do demo e a linha INATIVA do
 * registry. Depois repete a etapa de cadastro da promoção, que olha a linha do
 * restaurante sob trava: se ele virou real, grava a linha ativa; se ainda é um
 * teste, recusa. Por isso serve também quando não se sabe qual dos dois é.
 */
async function desfazerVinculo(demoId, sessaoId, conversationId) {
  const cadastrar = async () => {
    // A sessão é desfeita antes: apagar a linha do registry solta o restaurant_id dela.
    await removeInactiveRestaurant(demoId);
    const { data, error } = await supabaseAdmin.rpc('apply_onboarding_database_step', { p_restaurant_id: demoId, p_step: 'whatsapp_registry' });
    if (error?.code === 'P0002') return; // ainda é um teste: não há o que cadastrar
    if (error || data?.status !== 'ok') throw new Error('Registry step failed');
  };
  const passos = [sessaoId && (() => unbindDemoSession(sessaoId, conversationId)), cadastrar].filter(Boolean);
  for (const passo of passos) {
    try {
      await passo().catch(passo); // os passos podem ser repetidos: uma segunda tentativa
    } catch (err) {
      logger.error('Vínculo de demo não foi desfeito por inteiro; conferir registry e sessão', { demoId, erro: err?.message });
    }
  }
}

/**
 * @param {Object} p
 * @param {string} p.telefone      E.164 sem '+', como as mensagens dele chegam (wa_id, se a Meta o deu)
 * @param {string} p.demoId        restaurant_config.id do demo
 * @param {string} p.nome          nome do restaurante (para o registry)
 * @param {string} [p.idioma]
 * @returns {Promise<{vinculado: boolean, motivo?: string}>}
 */
async function vincularTelefoneAoDemo({ telefone, demoId, nome, idioma }) {
  if (!telefone || !demoId) return { vinculado: false, motivo: 'dados_incompletos' };
  const scope = inboundIdentity('meta', process.env.WHATSAPP_PHONE_NUMBER_ID, telefone);
  if (!scope) return { vinculado: false, motivo: 'conta_whatsapp_nao_configurada' };
  let boundConversationId;

  // ── GUARDA: não roubar a conversa de um cliente real ──
  //
  // O dono de um restaurante que JÁ usa o Seatable pode pedir o teste do demo
  // com o mesmo celular. Se o vínculo sobrescrevesse a sessão dele, as próximas
  // mensagens dos CLIENTES DELE — ou dele com a operação — seriam respondidas
  // pelo restaurante de demo. Prefiro não vincular a arriscar isso.
  try {
    const ativos = await getAllActiveRestaurants({ fresh: true });
    const route = resolveReceiver(scope, ativos);
    // A dedicated Meta number belongs to its active restaurant. The next
    // inbound turn would reset the demo, so never claim that the link worked.
    if (!route || route.restaurant?.whatsapp_phone_number_id) {
      return { vinculado: false, motivo: 'conta_whatsapp_ocupada' };
    }
    boundConversationId = demoConversationId(demoId, route);
    const sessaoAtual = await getSessionByPhone(telefone, scope, { strict: true });
    const idAtual = sessaoAtual?.restaurant_id || sessaoAtual?.restaurant?.id || null;
    if (idAtual && idAtual !== demoId) {
      if (ativos.some((r) => r.id === idAtual)) {
        logger.info('Telefone já ligado a restaurante ativo — vínculo de demo recusado', {
          demoId,
        });
        return { vinculado: false, motivo: 'telefone_de_cliente_ativo' };
      }
    }
  } catch (err) {
    // Não dá para confirmar que é seguro sobrescrever → não sobrescreve.
    logger.warn('Não foi possível checar a sessão atual; vínculo de demo abortado', {
      erro: err?.message || String(err),
    });
    return { vinculado: false, motivo: 'checagem_falhou' };
  }

  // O demo foi lido antes do envio, que demora: pode já ser um restaurante real.
  try {
    if (!(await isTestRestaurant(demoId, { fresh: true }))) return { vinculado: false, motivo: 'nao_e_mais_teste' };
  } catch {
    return { vinculado: false, motivo: 'checagem_falhou' };
  }

  // Daqui em diante há escrita pelo id: a conferência final roda em qualquer desfecho.
  const { sessaoId, ...resultado } = await gravarVinculo({ telefone, demoId, nome, idioma, scope, boundConversationId });
  let motivo = null;
  try {
    if (!(await confirmStillTest(demoId))) motivo = 'nao_e_mais_teste';
  } catch {
    motivo = 'checagem_falhou';
  }
  if (motivo) {
    await desfazerVinculo(demoId, sessaoId, boundConversationId);
    return { vinculado: false, motivo };
  }
  if (resultado.vinculado) {
    logger.info('Telefone vinculado ao demo — a resposta será atendida pela IA do demo', { demoId });
  }
  return resultado;
}

async function gravarVinculo({ telefone, demoId, nome, idioma, scope, boundConversationId }) {
  // ── Manter o demo no registry é deliberado, não uma exigência de FK.
  //    INATIVO o mantém fora de todo roteamento automático. ──
  const reg = await registerTestRestaurant(demoId, {
    restaurant_name: nome || 'Demo',
    language: idioma || 'pt-BR',
  });
  if (reg.error) {
    logger.error('Falha ao registrar o demo — a resposta do dono cairia no fluxo normal', {
      demoId, erro: reg.error,
    });
    return { vinculado: false, motivo: 'registry_falhou' };
  }

  const sessao = await getOrCreateSession(telefone, boundConversationId, scope);
  if (!sessao?.id) {
    logger.error('Sessão não pôde ser criada para o vínculo de demo', { demoId });
    return { vinculado: false, motivo: 'sessao_falhou' };
  }

  const atualizada = await setSessionRestaurant(sessao.id, demoId,
    { conversationId: boundConversationId });
  if (!atualizada) {
    logger.error('Sessão criada mas não vinculada ao demo', { demoId });
    return { vinculado: false, motivo: 'vinculo_falhou', sessaoId: sessao.id };
  }

  return { vinculado: true, sessaoId: sessao.id };
}

/**
 * A resposta deste telefone chegaria HOJE a este demo? Só lê: não cria, não
 * renova e não move sessão. A validade é a de `getSessionByPhone`; a marca da
 * conversa é a mesma que o message-processor exige para atender um demo.
 * Sem envio não se sabe o wa_id: olha o número com e sem o nono dígito, e toda
 * sessão viva dele tem de ser deste demo. Qualquer dúvida (ou erro de leitura) é não.
 */
async function sessaoLigadaAoDemo(telefone, demoId) {
  try {
    const scope = inboundIdentity('meta', process.env.WHATSAPP_PHONE_NUMBER_ID, telefone);
    if (!scope || !demoId) return false;
    const route = resolveReceiver(scope, await getAllActiveRestaurants({ fresh: true }));
    if (!route || route.restaurant?.whatsapp_phone_number_id) return false;
    const sessoes = (await Promise.all(phoneForms(telefone).map((forma) =>
      getSessionByPhone(forma, scope, { strict: true })))).filter(Boolean);
    return sessoes.length > 0 && sessoes.every((sessao) => sessao.restaurant_id === demoId &&
      sessao.conversation_id === demoConversationId(demoId, route));
  } catch (err) {
    logger.warn('Não foi possível ler a sessão do demo', { erro: err?.message || String(err) });
    return false;
  }
}

module.exports = { vincularTelefoneAoDemo, sessaoLigadaAoDemo };
