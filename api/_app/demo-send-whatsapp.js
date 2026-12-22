'use strict';

/**
 * POST /api/demo-send-whatsapp — "testar no MEU WhatsApp"
 *
 * NOME: não use `*-test.js` para handlers. A regra `*-test.js` do .gitignore
 * (feita para scripts de teste ad-hoc) engole o arquivo, e ele fica de fora do
 * commit sem nenhum aviso — o endpoint 404 em produção enquanto tudo passa
 * verde localmente.
 *
 * Item 7 do plano zero-toque. No demo, o dono informa o próprio celular e
 * recebe uma mensagem real da plataforma: o produto sai da tela e chega no
 * telefone dele. É a conversão mais forte do funil.
 *
 * ── ESTE ENDPOINT É UMA SUPERFÍCIE DE ABUSO. Ele envia WhatsApp para um número
 * que o VISITANTE digita, e cada envio custa dinheiro. Duas coisas podem dar
 * errado, e são diferentes:
 *
 *   1. incomodar TERCEIROS — digitar o número de outra pessoa, repetidamente;
 *   2. gerar CUSTO — um script disparando testes vira fatura, e o primeiro
 *      sinal seria o boleto.
 *
 * Por isso há três limites (número de destino, IP, e teto global diário) e o
 * envio só acontece DEPOIS de todos. Ordem deliberada: as checagens baratas
 * vêm antes da chamada paga.
 *
 * ── A RESPOSTA É ATENDIDA: depois do envio, o telefone é ligado ao demo
 * (`demo-whatsapp-link`), e a IA do demo conversa com quem responder. O vínculo
 * é recusado para número de cliente real, e aí `can_reply` vem false. O telefone
 * só vira o do visitante quando manda, de lá, o código de quatro dígitos que a
 * página mostra. Com o número em espera, o mesmo demo recebe o código de volta
 * enquanto a sessão do telefone ainda aponta para ele, sem envio e sem escrita.
 */

const crypto = require('crypto');
const { supabaseAdmin } = require('./_lib/supabase');
const { checkRateLimit, getClientId } = require('./_lib/rate-limit');
const { createSecureLogger } = require('./_lib/secure-logger');
const { setInternalCors } = require('./_lib/cors');
const {
  isWhatsAppConfigured,
  sendTemplateMessage,
} = require('./_lib/whatsapp-sender');
const {
  fetchApprovedMetaTestTemplates,
  buildMetaTemplateAttempts,
  isTemplateTranslationMissing,
} = require('./_lib/whatsapp-meta-templates');
const { vincularTelefoneAoDemo, sessaoLigadaAoDemo } = require('./_lib/demo-whatsapp-link');
const { samePhone } = require('./_lib/test-mode');
const { normalizePhone } = require('./_lib/normalize-phone');

const logger = createSecureLogger('DemoWhatsAppTest');

/**
 * E.164 sem o '+': 10 a 15 dígitos, não começando com 0.
 * Validação estrita de propósito — número malformado vira uma cobrança da Meta
 * por uma mensagem que não chega em ninguém.
 */
function normalizarTelefone(bruto) {
  const digitos = String(bruto == null ? '' : bruto).replace(/\D/g, '');
  if (digitos.length < 10 || digitos.length > 15) return null;
  if (digitos.startsWith('0')) return null;
  return digitos;
}

/** Máscara para log: o número é PII e não pode ir inteiro para o log. */
function mascarar(telefone) {
  return `${telefone.slice(0, 4)}****${telefone.slice(-2)}`;
}

/**
 * Página recarregada com o número em espera: o código volta apenas quando este é
 * o telefone, ainda não verificado, que ESTE demo já guarda, e a resposta dele
 * ainda chegaria aqui. Só lê: este caminho não manda mensagem, então não pode
 * mexer na conversa de ninguém. Fora disso devolve null, e a resposta não diz
 * se o número já foi usado em algum lugar.
 */
async function retomarTeste(demo, telefone) {
  if (!demo.demo_test_code || demo.demo_test_phone_verified_at) return null;
  if (!samePhone(demo.demo_test_phone, telefone)) return null;
  return (await sessaoLigadaAoDemo(telefone, demo.id)) ? demo.demo_test_code : null;
}

module.exports = async function handler(req, res) {
  setInternalCors(req, res);
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, error: 'Method not allowed' });
  }

  const { phone, restaurant_id, restaurant_name, token } = req.body || {};

  // ── 1. Validação (grátis, vem primeiro) ──
  const telefone = normalizarTelefone(phone);
  if (!telefone) {
    return res.status(400).json({
      success: false,
      code: 'INVALID_PHONE',
      error: 'Informe um número de WhatsApp válido com DDI e DDD.',
    });
  }

  // ── 1b. O demo vem do TOKEN secreto, nunca só do id (o id não é segredo).
  //      Antes dos limites: quem não tem o token não gasta a cota de um número
  //      alheio. Token ausente, errado, vencido ou de restaurante real: 404 com
  //      o mesmo corpo de um demo desconhecido; nada é enviado nem gravado. ──
  const naoEncontrado = () => res.status(404).json({
    success: false,
    code: 'DEMO_NOT_FOUND',
    error: 'Demo não encontrado.',
  });
  // demo_token é uuid: outro formato não casa com linha nenhuma e o banco responde com erro (500 em 20/12).
  if (typeof token !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(token)) return naoEncontrado();
  let demo = null;
  try {
    const { data, error } = await supabaseAdmin
      .schema('restaurant')
      .from('restaurant_config')
      .select('id, restaurant_name, agent_language, demo_expires_at, demo_test_phone, demo_test_phone_verified_at, demo_test_code')
      .eq('demo_token', token)
      .eq('is_demo', true)
      .maybeSingle();
    if (error) throw error;
    demo = data;
  } catch (err) {
    logger.error('Não foi possível ler o demo', { erro: err?.message || String(err) });
    return res.status(500).json({ success: false, code: 'INTERNAL', error: 'Erro interno.' });
  }
  // Demo vencido não conversa: responder como um restaurante que já
  // expirou daria ao dono a impressão de um produto que ele não tem mais.
  const vencido = demo?.demo_expires_at && new Date(demo.demo_expires_at) < new Date();
  if (!demo || vencido) return naoEncontrado();
  if (restaurant_id !== undefined && restaurant_id !== null && restaurant_id !== demo.id) return naoEncontrado();

  // ── 2. Defesas, da que protege terceiros para a que protege o bolso ──
  // Com e sem o nono dígito é o mesmo celular: um limite só.
  const porNumero = await checkRateLimit(`wa-test-phone:${normalizePhone(telefone)}`, 'demo_wa_test_phone');
  if (!porNumero.allowed) {
    // Não revela se o número já foi usado por OUTRA pessoa: isso transformaria
    // o endpoint num oráculo de "este telefone já testou o produto?".
    const codigoGuardado = await retomarTeste(demo, telefone);
    return res.status(429).json({
      success: false,
      code: 'PHONE_COOLDOWN',
      error: porNumero.message,
      retryAfter: porNumero.resetSeconds,
      ...(codigoGuardado ? { data: { code: codigoGuardado } } : {}),
    });
  }

  const porIp = await checkRateLimit(getClientId(req), 'demo_wa_test_ip');
  if (!porIp.allowed) {
    return res.status(429).json({
      success: false,
      code: 'IP_LIMIT',
      error: porIp.message,
      retryAfter: porIp.resetSeconds,
    });
  }

  const global = await checkRateLimit('wa-test-global', 'demo_wa_test_global');
  if (!global.allowed) {
    // Teto de custo estourado é evento operacional, não erro do visitante:
    // alguém precisa OLHAR. Silenciar aqui esconderia um ataque em curso.
    logger.error('Teto diário de testes por WhatsApp atingido — envios suspensos', {
      limite: global.limit,
    });
    return res.status(503).json({
      success: false,
      code: 'GLOBAL_LIMIT',
      error: global.message,
    });
  }

  // ── 3. Provedor configurado? ──
  if (!isWhatsAppConfigured()) {
    logger.error('Teste de WhatsApp pedido, mas o provedor não está configurado');
    return res.status(503).json({
      success: false,
      code: 'PROVIDER_UNAVAILABLE',
      error: 'O teste por WhatsApp está indisponível agora.',
    });
  }

  // ── 4. Nome e idioma: do demo confirmado pelo token; senão o informado ──
  let nome = demo.restaurant_name
    || (typeof restaurant_name === 'string' && restaurant_name.trim() ? restaurant_name.trim().slice(0, 80) : null);
  const idioma = demo.agent_language || 'pt-BR';
  // Só um demo CONFIRMADO pelo token pode receber a resposta do dono.
  const restaurante_do_demo = demo;
  if (!nome) nome = 'seu restaurante';

  // ── 5. Envio. Mensagem iniciada pela empresa exige TEMPLATE APROVADO — texto
  //      livre só funciona dentro da janela de 24h após o cliente escrever. ──
  const aprovados = await fetchApprovedMetaTestTemplates();
  const tentativas = buildMetaTemplateAttempts({
    templates: aprovados,
    restaurantLanguage: idioma,
    restaurantName: nome,
  });
  if (tentativas.length === 0) {
    const language = idioma.toLowerCase();
    const error = language.startsWith('es')
      ? 'La prueba por WhatsApp aún no está disponible en el idioma de tu restaurante.'
      : language.startsWith('en')
        ? 'The WhatsApp test is not yet available in your restaurant’s language.'
        : 'O teste por WhatsApp ainda não está disponível no idioma do seu restaurante.';
    return res.status(409).json({ success: false, code: 'TEST_TEMPLATE_UNAVAILABLE', error });
  }

  let resultado = null;
  let usado = null;
  for (const tentativa of tentativas) {
    resultado = await sendTemplateMessage(
      telefone,
      tentativa.templateName,
      tentativa.language,
      tentativa.bodyParameters
    );
    usado = tentativa;
    if (resultado?.success) break;
    // 132001 = template existe, idioma não. Vale tentar o próximo idioma;
    // qualquer outro erro é definitivo e insistir só queima cota.
    if (!isTemplateTranslationMissing(resultado)) break;
  }

  if (!resultado?.success) {
    // O dono clicou e nada chegou. Sem este log, o suporte fica sem nada para
    // investigar — e um template reprovado na Meta é invisível do nosso lado.
    logger.error('Teste por WhatsApp não foi entregue', {
      destino: mascarar(telefone),
      template: usado?.templateName || null,
      idioma: usado?.language || null,
      aprovados_na_conta: aprovados.length,
      erro: resultado?.error || 'desconhecido',
    });
    return res.status(502).json({
      success: false,
      code: 'SEND_FAILED',
      error: 'Não conseguimos enviar agora. Tente novamente em alguns minutos.',
    });
  }

  logger.info('Teste por WhatsApp enviado', {
    destino: mascarar(telefone),
    template: usado?.templateName,
    restaurante: nome,
  });

  // ── 5b. Guarda o telefone digitado como NÃO verificado, ANTES do vínculo da
  //      sessão: a resposta só chega depois dele, e ela precisa achar o telefone.
  //      Só o código de quatro dígitos, mandado desse telefone, o verifica
  //      (message-processor). O código vai apenas nesta resposta HTTP: nunca no
  //      log nem na mensagem. Um número DIFERENTE do guardado limpa a verificação
  //      antiga e ganha código novo; o mesmo número mantém o que já tinha. ──
  let verificado = false;
  let codigo = null;
  if (restaurante_do_demo) {
    const mesmoTelefone = samePhone(restaurante_do_demo.demo_test_phone, telefone);
    const tabela = () => supabaseAdmin.schema('restaurant').from('restaurant_config');
    const novoCodigo = () => String(crypto.randomInt(10000)).padStart(4, '0');
    try {
      if (!mesmoTelefone) {
        // O telefone, a verificação e o código mudam JUNTOS, num só update: nunca
        // o telefone sozinho ao lado de uma verificação de outro número. A conta que
        // o lead confirmou (keep-proof.js) sai também: quem confirmou foi o outro número.
        const code = novoCodigo();
        const { data: rows, error } = await tabela()
          .update({
            demo_test_phone: telefone, demo_test_phone_verified_at: null, demo_test_code: code,
            demo_keep_owner: null, demo_keep_code: null, demo_keep_confirmed_at: null,
          })
          .eq('id', restaurante_do_demo.id)
          .eq('is_demo', true)
          .select('id');
        if (error) throw new Error('update failed');
        if (rows?.length) codigo = code;
      } else {
        // Mesmo telefone: relê a linha agora (a leitura do início é antiga) e
        // informa `verified` e o código só pelo que está gravado.
        const { data, error } = await tabela()
          .select('demo_test_phone, demo_test_phone_verified_at, demo_test_code')
          .eq('id', restaurante_do_demo.id)
          .maybeSingle();
        if (error) throw new Error('read failed');
        if (samePhone(data?.demo_test_phone, telefone)) {
          verificado = Boolean(data.demo_test_phone_verified_at);
          if (!verificado) codigo = data.demo_test_code || null;
          if (!verificado && !codigo) {
            // Telefone guardado sem código. Só grava se a linha ainda for esta.
            const code = novoCodigo();
            const { data: rows, error: writeError } = await tabela()
              .update({ demo_test_code: code })
              .eq('id', restaurante_do_demo.id)
              .eq('is_demo', true)
              .eq('demo_test_phone', data.demo_test_phone)
              .is('demo_test_phone_verified_at', null)
              .is('demo_test_code', null)
              .select('id');
            if (writeError) throw new Error('update failed');
            if (rows?.length) codigo = code;
          }
        }
      }
    } catch (err) {
      verificado = false;
      codigo = null;
      logger.warn('Não foi possível guardar o telefone do teste', { demoId: restaurante_do_demo.id });
    }
  }

  // ── 6. Vincula o telefone ao demo, para que a RESPOSTA dele seja atendida
  //      pela IA do demo dele. Depois do envio, de propósito: se o vínculo
  //      falhar, a mensagem já saiu e o teste continua tendo valor — o dono só
  //      não terá diálogo de volta. Falhar aqui não pode desfazer o envio. ──
  let dialogo = false;
  if (restaurante_do_demo) {
    // As respostas chegam pelo wa_id, que pode vir sem o nono dígito: a sessão fica
    // nele. Um wa_id de outro número é ignorado. O demo guarda o número digitado.
    const r = await vincularTelefoneAoDemo({
      telefone: samePhone(resultado.waId, telefone) ? resultado.waId : telefone,
      demoId: restaurante_do_demo.id,
      nome,
      idioma,
    }).catch((err) => {
      logger.error('Vínculo com o demo lançou — teste enviado, mas sem diálogo de volta', {
        erro: err?.message || String(err),
      });
      return { vinculado: false, motivo: 'excecao' };
    });
    dialogo = r.vinculado;
  }

  return res.status(200).json({
    success: true,
    data: {
      verified: verificado,
      ...(codigo ? { code: codigo } : {}),
      sent_to: mascarar(telefone),
      // O cliente não recebe o messageId: é identificador interno da Meta e
      // não serve para nada na UI.
      restaurant_name: nome,
      // A UI usa isto para decidir se CONVIDA o dono a responder. Prometer
      // conversa quando o vínculo falhou seria a pior decepção possível: ele
      // responde animado e ninguém atende. Sem telefone gravado (sem código e
      // sem verificação) a resposta não prova nada: também não se convida.
      can_reply: dialogo && (verificado || Boolean(codigo)),
    },
  });
};
