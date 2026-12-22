/**
 * Prova da chamada de voz do demo com o agente de teste compartilhado.
 *
 *   TOKENS=<token do demo A>,<token do demo B> node scripts/e2e-demo/voz-teste.mjs
 *
 * Faz, para cada demo, a MESMA chamada que o botão de ligar do demo faz no navegador
 * (URL assinada de /api/demo/voice-session, ajustes por chamada e a variável
 * secreta com o token), mas em texto: ninguém fala e nada de áudio é cobrado.
 * Depois tenta uma chamada SEM a variável secreta, que não pode funcionar.
 *
 * O que só os logs e o banco provam (o id do restaurante em cada
 * check_availability, a linha da reserva) é conferido à parte.
 * O token nunca é impresso inteiro.
 */
const BASE = process.env.BASE_URL || 'https://seatable.one';
const TOKENS = String(process.env.TOKENS || '').split(',').map((t) => t.trim()).filter(Boolean);
if (TOKENS.length < 2) {
  console.error('Passe dois tokens de demos de restaurantes diferentes: TOKENS=a,b');
  process.exit(2);
}

const curto = (t) => t.slice(0, 8) + '…';
const dorme = (ms) => new Promise((r) => setTimeout(r, ms));

async function sessao(token) {
  const res = await fetch(`${BASE}/api/demo/voice-session?token=${encodeURIComponent(token)}`);
  if (!res.ok) throw new Error(`voice-session respondeu ${res.status}`);
  return res.json();
}

/** Uma chamada em texto. `falas` são as frases do "cliente", uma por vez. */
async function chamada(session, falas, { semVariavel = false } = {}) {
  const ws = new WebSocket(session.signed_url);
  const linhas = [];
  let conversationId = null;
  let fechou = null;
  let pendente = null; // resolve quando o agente termina de responder
  let ultimaResposta = 0;

  ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.type === 'ping') ws.send(JSON.stringify({ type: 'pong', event_id: msg.ping_event?.event_id }));
    if (msg.type === 'conversation_initiation_metadata') conversationId = msg.conversation_initiation_metadata_event?.conversation_id;
    if (msg.type === 'agent_response') {
      linhas.push({ quem: 'IA', texto: msg.agent_response_event?.agent_response || '' });
      ultimaResposta = Date.now();
    }
    if (msg.type === 'agent_tool_response' || msg.type === 'client_tool_call') ultimaResposta = Date.now();
  });
  ws.addEventListener('close', (ev) => { fechou = { code: ev.code, reason: String(ev.reason || '').slice(0, 200) }; pendente?.(); });
  await new Promise((ok, erro) => { ws.addEventListener('open', ok, { once: true }); ws.addEventListener('error', () => erro(new Error('WebSocket não abriu')), { once: true }); });

  const a = session.overrides?.agent || {};
  ws.send(JSON.stringify({
    type: 'conversation_initiation_client_data',
    conversation_config_override: {
      agent: { prompt: { prompt: a.prompt?.prompt }, first_message: a.firstMessage, language: a.language },
      conversation: { text_only: true },
    },
    ...(semVariavel ? {} : { dynamic_variables: session.dynamic_variables }),
  }));

  // Espera o agente falar e ficar 4 s quieto (ele pode chamar ferramenta no meio), até 45 s.
  const esperaResposta = async () => {
    const inicio = Date.now();
    const antes = linhas.length;
    while (Date.now() - inicio < 45_000 && !fechou) {
      // "Um momento enquanto verifico..." precede uma ferramenta: espera mais.
      const ultima = linhas[linhas.length - 1];
      const quieto = ultima?.quem === 'IA' && /(\.\.\.|…)\s*$/.test(ultima.texto) ? 15_000 : 4_000;
      if (linhas.length > antes && Date.now() - ultimaResposta > quieto) return;
      await dorme(300);
    }
  };

  await esperaResposta(); // a saudação
  for (const fala of falas) {
    if (fechou) break;
    linhas.push({ quem: 'cliente', texto: fala });
    ws.send(JSON.stringify({ type: 'user_message', text: fala }));
    await esperaResposta();
  }
  if (!fechou) ws.close();
  return { linhas, conversationId, fechou };
}

const FALAS = [
  'Qual é o nome do restaurante e que horas vocês abrem?',
  'Quero uma mesa para 2 pessoas amanhã às 20h.',
  'Meu nome é Zilda Nascimento e meu telefone é 11 99999-0000.',
  'Sim, pode confirmar.',
];

let falhou = false;
for (const token of process.env.SO_SEM_VARIAVEL ? [] : TOKENS.slice(0, 2)) {
  console.log(`\n=== Demo ${curto(token)}`);
  try {
    const s = await sessao(token);
    const r = await chamada(s, FALAS);
    console.log(`conversa: ${r.conversationId || '(sem id)'}${r.fechou ? ` · fechou cedo (${r.fechou.code} ${r.fechou.reason})` : ''}`);
    for (const l of r.linhas) console.log(`  ${l.quem}: ${l.texto.replace(/\s+/g, ' ').slice(0, 400)}`);
    if (!r.linhas.some((l) => l.quem === 'IA')) { falhou = true; console.log('  FALHA: a IA não respondeu'); }
  } catch (err) {
    falhou = true;
    console.log('  FALHA: ' + err.message);
  }
}

console.log(`\n=== Sem a variável secreta (demo ${curto(TOKENS[0])}) — não pode funcionar`);
try {
  const s = await sessao(TOKENS[0]);
  const r = await chamada(s, [FALAS[1], 'Pode verificar, por favor?'], { semVariavel: true });
  console.log(`conversa: ${r.conversationId || '(sem id)'}${r.fechou ? ` · fechou (${r.fechou.code} ${r.fechou.reason})` : ' · ficou aberta'}`);
  for (const l of r.linhas) console.log(`  ${l.quem}: ${l.texto.replace(/\s+/g, ' ').slice(0, 400)}`);
} catch (err) {
  console.log('  recusada: ' + err.message);
}

process.exitCode = falhou ? 1 : 0;
