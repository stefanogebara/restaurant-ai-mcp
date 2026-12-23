/**
 * Webhook da Resend. Dois trabalhos:
 *  - `email.bounced`, `email.suppressed`, `email.failed`: corrige o registro de
 *    um e-mail ao gerente que não chegou (_services/managerMessageDelivery.js);
 *  - `email.received`: reencaminha hello@seatable.one para a caixa do dono
 *    (HELLO_FORWARD_TO). O resto deste texto é sobre ele.
 *
 * O corpo do webhook não é confiável e não precisa ser: ele só diz
 * qual mensagem olhar. Ela é lida de volta na API da Resend, então um POST forjado não
 * consegue enviar nada que não tenha chegado de verdade, e a chave de
 * idempotência impede que uma repetição vire um segundo e-mail.
 *
 * Duas chaves, de propósito: RESEND_API_KEY só envia (menor privilégio, usada
 * no app inteiro) e a Resend exige acesso total para LER um e-mail recebido.
 * RESEND_INBOUND_API_KEY existe só aqui.
 *
 * Falha devolve 500 para a Resend tentar de novo; a mensagem continua no
 * painel da Resend (Emails, aba Receiving) em qualquer caso.
 */
const { Resend } = require('resend');
const { createSecureLogger } = require('./_lib/secure-logger');
const { checkAndApplyRateLimit } = require('./_lib/rate-limit');
const { applyManagerEmailFailure, EMAIL_FAILURES } = require('./_services/managerMessageDelivery');

const logger = createSecureLogger('ResendInbound');

const HELLO = 'hello@seatable.one';
const API = 'https://api.resend.com/emails/receiving';
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

const endereco = (s) => (String(s).match(/<([^<>]+)>\s*$/)?.[1] || String(s)).trim().toLowerCase();

const paraHello = (m) => [m?.to, m?.cc, m?.bcc, m?.received_for].flat().filter(Boolean)
  .some((d) => endereco(d) === HELLO);

function nomeDoRemetente(from) {
  const nome = String(from).replace(/<[^<>]*>\s*$/, '').replace(/[<>",;:\\\r\n]/g, ' ').replace(/\s+/g, ' ').trim();
  return (nome || endereco(from).replace(/[<>",;:\\\s]/g, '')).slice(0, 80);
}

async function lerNaResend(caminho, chave) {
  const r = await fetch(`${API}/${caminho}`, {
    headers: { Authorization: `Bearer ${chave}` },
    signal: AbortSignal.timeout(15000),
  });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`Resend respondeu ${r.status} em receiving`);
  return r.json();
}

module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  if (await checkAndApplyRateLimit(req, res, 'api')) return;

  if (EMAIL_FAILURES.includes(req.body?.type)) {
    try {
      return res.status(200).json({ recorded: await applyManagerEmailFailure(req.body) });
    } catch (err) {
      logger.error('Falha de e-mail não foi registrada:', err.message);
      return res.status(500).json({ error: 'not recorded' });
    }
  }

  const { RESEND_API_KEY, RESEND_INBOUND_API_KEY, HELLO_FORWARD_TO } = process.env;
  if (!RESEND_API_KEY || !RESEND_INBOUND_API_KEY || !HELLO_FORWARD_TO
    || endereco(HELLO_FORWARD_TO).endsWith('@seatable.one')) {
    logger.error('Reencaminhamento de hello@ sem configuração válida');
    return res.status(503).json({ error: 'not configured' });
  }

  const id = req.body?.data?.email_id;
  // A conta da Resend é dividida com o TwinMe, e o webhook avisa de todo e-mail
  // da conta. O que não é para hello@ sai aqui, sem ser aberto.
  if (req.body?.type !== 'email.received' || !UUID.test(String(id)) || !paraHello(req.body.data)) {
    return res.status(200).json({ ignored: true });
  }

  try {
    const email = await lerNaResend(`${id}?html_format=cid`, RESEND_INBOUND_API_KEY);
    if (!paraHello(email)) return res.status(200).json({ ignored: true });

    let attachments;
    if (email.attachments?.length) {
      const lista = await lerNaResend(`${id}/attachments?limit=100`, RESEND_INBOUND_API_KEY);
      if (!lista) throw new Error('lista de anexos não encontrada');
      attachments = lista.data.map((a) => ({
        filename: a.filename || 'anexo',
        path: a.download_url,
        contentType: a.content_type,
        ...(a.content_id && { contentId: a.content_id.replace(/^<|>$/g, '') }),
      }));
    }

    // Reenviada por nós, a mensagem passa na verificação do Gmail mesmo que a
    // original não passasse. A marca devolve esse aviso a quem lê.
    const marca = email.authentication?.dmarc === 'fail' ? '[remetente não verificado] ' : '';

    const { error } = await new Resend(RESEND_API_KEY).emails.send({
      from: `${nomeDoRemetente(email.from)} via Seatable <${HELLO}>`,
      to: HELLO_FORWARD_TO,
      replyTo: email.reply_to?.length ? email.reply_to : [email.from],
      subject: marca + (email.subject || '(sem assunto)'),
      ...(email.html && { html: email.html }),
      text: email.text || (email.html ? undefined : '(mensagem sem texto)'),
      ...(attachments && { attachments }),
    }, { idempotencyKey: `hello-forward/${id}` });
    if (error) throw new Error(error.message);

    return res.status(200).json({ forwarded: true });
  } catch (err) {
    logger.error('Falha ao reencaminhar e-mail de hello@:', err.message);
    return res.status(500).json({ error: 'forward failed' });
  }
};
