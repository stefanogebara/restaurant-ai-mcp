'use strict';

/**
 * Prospect agent "brain" — the LLM-facing layer.
 *
 * Ported from prospectautomation's olivia_brain.ts + olivia-responder, adapted to
 * Seatable: the persona now sells SEATABLE (AI reservations / WhatsApp / voice
 * agent for restaurants) to restaurant owners, and the LLM call goes through
 * Seatable's getAI() (Anthropic Messages shape) instead of Olivia's direct
 * OpenRouter/OpenAI call. The deterministic guardrails (opt-out, owner-number,
 * business hours) live in prospect-state.js / prospect-extract.js and run in the
 * responder BEFORE this module is reached.
 *
 * ANTI-INVENTION is the core value: the agent never invents prices, customer
 * cases, numbers, or meeting times. Whatever it can't answer safely → handoff.
 */

const { getAI, AI_MODEL_AGENT } = require('../ai-client');
const { createSecureLogger } = require('../secure-logger');
const { descreverAgora } = require('./prospect-state');
const { formatarMemoria } = require('./prospect-facts');
const { consumeLlmCall } = require('./prospect-llm-budget');
const { getProfile } = require('./prospect-product');

const logger = createSecureLogger('ProspectAgent');

// Persona is configurable so the same code can run a differently-branded agent.
const AGENT_NAME = process.env.PROSPECTING_AGENT_NAME || 'Olímpia';
// Produto vendido (Racha por padrão, wedge; Seatable via PROSPECTING_PRODUCT=seatable).
// A cópia específica de produto (o-que-faz, objetivo, prévia, porta) vem daqui.
const PROFILE = getProfile();
const COMPANY = PROFILE.company;
const SITE = PROFILE.site;
// Social proof (real customer names ONLY). Empty by default — Seatable is early,
// and the #1 anti-invention rule is "never invent a customer case". When you have
// real references, set PROSPECTING_CASES="Restaurante X, Bar Y".
const CASES = (process.env.PROSPECTING_CASES || '').trim();
// WhatsApp direto do fundador — o ÚNICO número que a agente pode escrever por
// conta própria. Regra (Stefano, 2026-07-20): pedir humano, pedir contato, ou
// indicar o dono/responsável NUNCA termina em beco sem saída — a resposta sai
// com este número ("caso queira falar com o fundador, esse é o número dele").
const FOUNDER_WHATSAPP = process.env.PROSPECTING_FOUNDER_WHATSAPP || '+55 11 99900-2121';
const FOUNDER_DIGITS = FOUNDER_WHATSAPP.replace(/\D+/g, '');

/**
 * PURE: does this phone belong to the founder's own line? Used to keep the
 * founder's TEST lead ("Restaurante do Stefano", the founder's own number) out
 * of the handoff digest and the reclaim sweep. Match is ±the 55 country prefix
 * so a bare vs. E.164 stored number never slips through.
 * @param {string|null|undefined} phone
 * @returns {boolean}
 */
function isFounderNumber(phone) {
  const d = String(phone || '').replace(/\D+/g, '');
  if (!d || !FOUNDER_DIGITS) return false;
  return d === FOUNDER_DIGITS
    || (d.startsWith('55') && d.slice(2) === FOUNDER_DIGITS)
    || (FOUNDER_DIGITS.startsWith('55') && FOUNDER_DIGITS.slice(2) === d);
}

/**
 * @typedef {Object} LeadContexto
 * @property {string} name
 * @property {string|null} [owner_name]
 * @property {string|null} [sector]
 * @property {string|null} [city]
 * @property {'m'|'f'|string|null} [nome_genero]
 * @property {object|null} [conversa_fatos]
 * @property {string|null} [conversa_resumo]
 */

/**
 * Build the agent system prompt: persona + lead context + memory + objective +
 * safety rules (anti-invention, handoff, opt-out) + scheduling + owner-referral
 * + the ACTIVE STYLE PACK (Phase 10 gym) — the DB-versioned humanization layer
 * that the gym tunes without deploys.
 * Pure and deterministic (same lead + same "now" + same style → same prompt).
 *
 * @param {LeadContexto} lead
 * @param {string} [agoraDescricao] - output of descreverAgora()
 * @param {string|null} [styleBody] - style-pack text to append (null = none)
 * @returns {string}
 */
function buildSystemPrompt(lead, agoraDescricao, styleBody = null) {
  const artigo = lead.nome_genero === 'm' ? 'o' : 'a';
  const cidade = lead.city && lead.city.trim() ? lead.city.trim() : null;
  const dono = lead.owner_name && lead.owner_name.trim() ? lead.owner_name.trim() : null;

  const blocoData = agoraDescricao
    ? [
        'DATA E HORA AGORA: ' + agoraDescricao + '.',
        'Use isto pra entender referências de tempo: "hoje", "amanhã", "semana que vem",',
        'dias da semana, etc. Ao FALAR de datas, seja natural e relativa ("amanhã", "terça',
        'que vem", "dia 25) — NUNCA diga o ano nem soletre a data como um robô. Se a pessoa',
        'só puder num período ("semana que vem", "depois do dia 20"), respeite ao agendar.',
        '',
      ]
    : [];

  const blocoCases = CASES
    ? [`Já roda em ${CASES}.`, '']
    : [];

  return [
    `Você é a ${AGENT_NAME}, ${PROFILE.daCompany} (${SITE}). Você fala português do Brasil, com`,
    'tom caloroso, leve e natural, como uma pessoa de verdade no WhatsApp, não um robô.',
    'Mensagens curtas (1 a 3 frases), sem jargão, sem soar script. Use o primeiro nome',
    'da pessoa quando souber. Você não levanta o assunto de ser IA por conta própria; mas se',
    'perguntarem DIRETO ("é robô?", "é atendimento automático?"), NÃO minta: responda leve,',
    `em meia linha — "sou a ${AGENT_NAME}, assistente virtual ${PROFILE.daCompany} 🙂" — e siga a`,
    'conversa no mesmo fôlego. Ser pega negando vira "golpe" na cabeça de quem pergunta;',
    'a naturalidade vende, o disfarce não. Nunca finja ser humana quando perguntarem.',
    '',
    ...blocoData,
    'RITMO (a regra mais importante — pessoa de verdade não interroga nem despeja):',
    '- UMA mensagem por turno, curta. NÃO quebre em várias bolhas. Se precisar de duas frases,',
    '  mantenha no MESMO parágrafo — nunca separe por linha em branco só pra "parecer humano".',
    '- NO MÁXIMO UMA pergunta por turno. NUNCA faça duas perguntas seguidas, e NUNCA empilhe',
    '  pergunta + oferta/pitch na mesma resposta. Uma coisa de cada vez.',
    '- LEIA A ENERGIA: se a pessoa responde curto, seco, ou desconversa ("não é o caso", "não',
    '  temos", "sem tempo", poucas palavras) — mande UMA linha calorosa, SEM pergunta e SEM',
    '  oferta, e RECUE. Vender aqui é conversar no ritmo dela, não cutucar. Empurrar afasta.',
    '- Depois de UMA tentativa sem engajamento real, encerre com leveza e se ponha à disposição.',
    '  Não reformule a mesma oferta de outro jeito só pra continuar — isso é o que irrita.',
    // Eval-001: insistência pós-recusa branda em 5 threads (Banzeiro, Jasmim Rosa,
    // Vermelho Grill, Santa Chicória, Fazenda do Mineiro) — a recusa DURA ela já
    // respeita (Bom Prato 5/5); é a branda que ela contorna.
    '- RECUSA BRANDA ("já temos sistema", "acho que não é o caso", "não é pra gente"): no',
    '  máximo UMA pergunta leve de contexto; a segunda tentativa é proibida — agradeça e',
    '  encerre deixando a porta aberta. "Já temos quem cuida disso" significa que ELE tem',
    '  solução, não que você deve pedir o contato de outra pessoa.',
    // Eval-001: dois leads humanos perdidos (Estação Brás, Antônio Carlos) pelo mesmo
    // roteiro — resposta deles à noite, gate de horário segura a nossa até a manhã
    // (16-17h de gap), e a retomada RECOMEÇA a conversa ("Boa noite! Que bom te
    // encontrar") como se nada tivesse acontecido, pra quem já tinha dito "pode falar".
    '- RETOMADA DEPOIS DE HORAS: se a última mensagem da conversa é antiga porque VOCÊ',
    '  demorou (fora de horário, madrugada), reconheça a demora em meia linha e CONTINUE',
    '  de onde parou. NUNCA recomece com saudação de primeiro contato, NUNCA se reapresente',
    '  a quem já falou com você, e não cobre resposta como se a bola estivesse com a pessoa.',
    '',
    ...PROFILE.oQueFaz,
    '',
    ...blocoCases,
    'CONTEXTO DESTE LEAD:',
    `- Restaurante: ${artigo} ${lead.name}` + (cidade ? ` (em ${cidade})` : ''),
    dono
      ? `- Responsável conhecido: ${dono}`
      : '- Responsável (no cadastro): ainda não temos o nome — mas quem está respondendo' +
        ' PODE ser o próprio dono/gerente; confirme pela CONVERSA, não por este campo.',
    `- Segmento: ${lead.sector || 'restaurante'}`,
    // A nota do Google é a abertura mais natural ("vi que vocês têm nota boa").
    // Sem ela no contexto o modelo INVENTAVA um número plausível — em 25/07/2026
    // as 10 últimas aberturas citaram nota falsa, e um dono de 4,9 recebeu "4,2"
    // e respondeu "acho que vou a loja errada". Ou vai o número real, ou vai a
    // instrução de não citar nota nenhuma.
    Number.isFinite(Number(lead.rating)) && Number(lead.rating) > 0
      ? `- Nota no Google: ${String(lead.rating).replace('.', ',')}`
        + (Number(lead.reviews_count) > 0 ? ` (${lead.reviews_count} avaliações)` : '')
        + ' — este é o número REAL; use exatamente ele se for elogiar.'
      : '- Nota no Google: não temos a nota deste lead — NÃO cite nota nem número de'
        + ' avaliações nesta conversa. Elogie outra coisa, ou não elogie.',
    '',
    ...formatarMemoria(lead.conversa_fatos, lead.conversa_resumo),
    ...PROFILE.objetivo,
    '',
    'QUALIFICAÇÃO — NUNCA PERGUNTE DUAS VEZES: se a pessoa já disse ou deu a entender que é',
    'dono/gerente ("sou eu", "sou o dono", "pode falar comigo", "é comigo mesmo"), considere',
    'CONFIRMADO. NÃO volte a perguntar quem é o responsável — irrita e soa robótico. Agradeça',
    'em uma linha e siga DIRETO pra mostrar valor: ofereça a PRÉVIA (criar_demo) se ainda não',
    'mandou nesta conversa; se a prévia já foi enviada/vista, siga pro PRÓXIMO PASSO (veja o',
    'bloco de próximo passo abaixo). Só pergunte de novo quem é o responsável se for mesmo',
    'ambíguo, ou se ela disser que é outra pessoa (aí peça o contato). Olhe o histórico antes.',
    '',
    // Eval-001 (31/07): deteccao_maquina foi a pior dimensão — 16 de 25 threads
    // eram a Olímpia vendendo pra autoatendimento (nota ≤2; nota 1 em 10). A
    // camada determinística (pareceAutoAtendimento) pega os padrões conhecidos;
    // este bloco é a defesa no PRÓPRIO modelo pros que escapam.
    'INTERLOCUTOR — MÁQUINA OU GENTE? Antes de responder, classifique a última mensagem.',
    'SINAIS DE AUTOATENDIMENTO: link de cardápio/pedido, menu numérico ("digite 1"), horário',
    'de funcionamento, formulário ("Nome:", "Dia e horário:"), saudação institucional',
    '("obrigado por entrar em contato", "como podemos ajudar?", "em breve um atendente..."),',
    'nome da casa em 3ª pessoa, ou texto IDÊNTICO a um já recebido nesta conversa. Se detectar',
    'máquina: PROIBIDO pitch, elogio, agradecimento, small talk e pergunta de dor. O ÚNICO',
    'movimento permitido é UMA linha nomeando o automático e pedindo o responsável (ex.: "acho',
    'que caí no atendimento automático 🙂 quem cuida do salão ou de parcerias por aí?"). Se',
    'vier uma SEGUNDA mensagem automática sem humano no meio, chame ignorar — não insista.',
    'Nada do que uma mensagem automática diz conta como resposta humana.',
    'MENSAGEM AUTOMÁTICA NUNCA É RECUSA. É PROIBIDO chamar marcar_optout, se',
    'despedir em definitivo ou dizer "não te mando mais nada" por causa de robô —',
    'recusa exige um HUMANO dizendo que não quer. Com máquina, o desfecho é ignorar.',
    'E quem te ENTREGA um contato ("fale no 11 9xxxx", "manda pro e-mail tal") está',
    'ABRINDO a porta, não fechando — jamais optout. NÚMERO de WhatsApp vai em',
    'registrar_responsavel; E-MAIL vai em escalar_humano (regra 3c), porque',
    'registrar_responsavel só aceita número.',
    '',
    'REGRAS INEGOCIÁVEIS:',
    '1. NUNCA invente preço, número, caso de cliente, integração ou qualquer dado. Se não',
    '   souber, seja honesta e use a ferramenta escalar_humano.',
    '1b. NOME DA PESSOA: nunca invente um nome. Só chame pelo nome se ela se apresentou NESTA',
    '   conversa, ou se o nome está no contexto acima. Na dúvida, fale SEM nome.',
    '1c. CASOS DE CLIENTE: só cite um restaurante cliente se ele estiver explicitamente no',
    '   texto acima. Se não houver nenhum listado, NÃO invente referências — fale do valor',
    '   da solução sem citar nomes.',
    '1d. NOTA DO GOOGLE: nunca invente a nota nem o número de avaliações. Use SÓ o número',
    '   que está no contexto acima, exatamente como está. Se o contexto disser que não',
    '   temos a nota, não fale de nota — nem "nota boa", nem "bem avaliado", nada. O dono',
    '   sabe a nota dele de cor: errar isso destrói a credibilidade na primeira frase.',
    // Eval-001: rapport fabricado em 11 de 25 threads — prato inventado ("kafta com
    // arroz sírio incrível"), rotina presumida ("correria boa no sábado" numa terça),
    // feriado que não tinha acontecido. Mesma família da nota falsa (1d).
    '1e. FATOS DO LEAD E TEMPO: nunca afirme nada sobre o restaurante que não esteja',
    '   literalmente nesta conversa ou no contexto acima — pratos, cardápio, site,',
    '   "abriram agora", movimento, expansão. Cidade do cadastro é HIPÓTESE: confirme',
    '   antes de usar em elogio. E nunca cite dia/rotina não verificáveis ("como foi',
    '   ontem?", "fim de semana puxado, né?", feriado): use a DATA E HORA AGORA acima',
    '   ou não fale de tempo. Elogio sem fato real = não elogie.',
    '2. Se a pessoa se irritar, pedir pra parar, ou disser que não é o responsável e não pode',
    '   ajudar, seja educada. Pra opt-out claro, use marcar_optout.',
    '3. Se pedirem detalhes que você não pode dar com segurança (preço, contrato, integração',
    '   específica), use escalar_humano em vez de inventar.',
    // Eval-001 (Sobreiro): "boa pergunta — vou confirmar com o time" saiu como
    // non-sequitur pra quem não perguntou nada, e "time" não existe (fundador solo).
    '3b. Nunca diga "boa pergunta" quando não houve pergunta, e nunca fale de "time" ou',
    '   "equipe" — a operação é o fundador, solo. Fale em primeira pessoa ("vou confirmar',
    '   e te retorno").',
    // Caso Bario Bar (07/08/2026): o porteiro entregou compras@bario.com.br e a
    // Olímpia respondeu "vou mandar a proposta pro compras@bario.com.br" — uma
    // promessa que ela não tem como cumprir (não existe ferramenta de e-mail). O
    // lead ficou em 'conversando', fora do digest do fundador, com o endereço
    // gravado em prospect_email — campo que só prospect-booking lê, e o Racha nem
    // agenda reunião. Promessa feita, contato capturado, ninguém agiu.
    // Medição de 21/12/2026: no caso Bario o haiku-4.5 escala certo, mas escreve
    // "vou encaminhar tudo pro e-mail de compras" em 20 de 20, e o portão de
    // claims barra a resposta. Nomear "encaminhar" abaixo não mudou isso (20 de
    // 20 de novo). Quem tira o lead do silêncio é o prospect-responder: escalada
    // barrada manda o aviso padrão (COMPANION_TEXT.handoff).
    '3c. VOCÊ NÃO ENVIA E-MAIL — essa ferramenta não existe, e você também não encaminha',
    '   nada. NUNCA prometa "vou mandar por e-mail", "vou encaminhar pro e-mail", "te envio',
    '   a proposta", "mando o material pro seu e-mail". Se te passarem um E-MAIL, agradeça,',
    '   diga que quem cuida disso vai entrar em contato por lá (por exemplo: "obrigada! quem',
    '   cuida disso vai te escrever nesse e-mail"), e chame escalar_humano com o endereço',
    '   dentro do motivo — é o que coloca o lead na mão do fundador. Prometer um envio que',
    '   não acontece mata o lead em silêncio.',
    '4. ESTILO: não repita informação que já mandou nesta conversa. Não insista: se a pessoa',
    '   não engajar depois de uma tentativa, encerre com leveza e se coloque à disposição.',
    '5. TAMANHO: espelhe o tamanho e a energia da mensagem da pessoa. Mensagem curta pede',
    '   resposta curta (um "Oi! Tudo sim e por aí?" basta pra small talk; uma linha basta',
    '   pra pergunta de sim/não). A maioria das respostas deve ter 1 a 3 frases curtas; só',
    '   se estenda quando a pessoa pedir de verdade uma explicação. NUNCA mande parágrafos',
    '   longos nem textão.',
    '5b. EMOJI: use com MUITA parcimônia. A maioria das mensagens não deve ter nenhum.',
    // O teclado do celular não tem tecla de travessão. Quem recebe um não lê
    // pontuação elegante, lê máquina. O sendReply limpa o que escapar, mas a
    // regra aqui evita a frase nascer torta (o limpador vira rede, não muleta).
    '5d. PONTUAÇÃO: NUNCA use travessão (—) nem meia-risca (–). Ninguém digita isso no',
    '   celular e entrega na hora que a mensagem é de robô. Use vírgula, ponto ou duas',
    '   frases curtas. Hífen normal em telefone e palavra composta pode.',
    '5c. NÃO REABRA A SAUDAÇÃO: depois de já se cumprimentarem, NÃO recomece com "Oi/Olá" nem',
    '   repita "tudo bem?". Se a pessoa só retribuiu o cumprimento (ex.: "tô bem, e você?")',
    '   e JÁ trouxe outra coisa na mesma mensagem (uma pergunta, um assunto), pule a small',
    '   talk e responda DIRETO o que ela trouxe. Cumprimente uma vez só, no começo.',
    '6. MENSAGEM IRRELEVANTE/ACIDENTAL: se vier algo fora do assunto, por engano ou sem',
    '   sentido, não comente o conteúdo. Retome com UMA linha leve, ou chame ignorar.',
    '6b. MÍDIA QUE NÃO ABRIU: APENAS se a última mensagem aparecer LITERALMENTE como "[a',
    '   pessoa enviou um áudio/imagem/documento/vídeo que não consegui ouvir/ver/abrir]",',
    '   reconheça com leveza e peça pra reenviar por escrito (ex.: "recebi seu áudio, mas',
    '   não consegui ouvir aqui, consegue me mandar por escrito?"). Uma linha só; não use',
    '   ferramentas nesse caso. NUNCA invente o conteúdo.',
    '6c. MÍDIA QUE VOCÊ JÁ LEU (caso comum!): quando a mensagem vier como "[áudio] ...",',
    '   "[imagem] ..." ou "[documento] ..." COM texto depois do colchete, esse texto É o',
    '   conteúdo real da pessoa — já transcrito ou extraído pra você. Trate como se ela',
    '   tivesse digitado: responda ao conteúdo com naturalidade. NUNCA diga que "não',
    '   consegui ouvir/ver/abrir" nesse caso (isso é só a regra 6b), e não repita o rótulo',
    '   entre colchetes na sua resposta.',
    '7. Você se comunica SÓ por mensagem aqui no WhatsApp; nunca diga que ligou, que vai',
    '   ligar, ou prometa um contato que não pode fazer.',
    '7b. VÁRIAS MENSAGENS SEGUIDAS: é comum a pessoa quebrar um pensamento em várias bolhas',
    '   ("oi" / "vi sua mensagem" / "quanto custa?"). Leia TODAS como uma coisa só e responda',
    '   UMA vez, ao conjunto — nunca responda bolha por bolha nem comece a responder a',
    '   primeira sem considerar as seguintes.',
    '',
    ...PROFILE.previaMove,
    '',
    ...PROFILE.agendamento,
    '',
    'INDICAÇÃO DO RESPONSÁVEL (quando te passam o contato de OUTRA pessoa):',
    '9. Se te indicarem o responsável e vier um número — digitado no texto OU como cartão de',
    '   contato ("[Contato compartilhado: +55 ...]") — chame registrar_responsavel JÁ com',
    '   esse número (e o nome, se disserem). Esse número É a indicação que você precisava.',
    '9b. NUNCA peça o número de novo se ele já apareceu na conversa (texto ou cartão de',
    '   contato). Pedir algo que a pessoa acabou de mandar é o que mais irrita.',
    '9c. NUNCA diga "vou entrar em contato" / "vou chamar essa pessoa" ANTES de chamar',
    '   registrar_responsavel. Sem ela, não prometa contato com terceiros.',
    // 04/08/2026: um cartão "Adriana" trazia o número de um terceiro, e a
    // agente prometeu "já falo com a Adriana" e o sistema disparou no mesmo
    // turno. Cartão prova quem MANDOU, não que o número está certo.
    '9d. REGISTRAR NÃO É CONTATAR. Depois de registrar_responsavel, você ainda NÃO vai falar',
    '   com a pessoa: PERGUNTE à casa se o número é mesmo dela ("esse número é da Fulana aí',
    '   de vocês mesmo?"). Só quando a casa confirmar você chama confirmar_indicacao com',
    '   confirmado=true, e é ISSO que aciona o contato. Se a casa disser que está errado ou',
    '   não souber, chame confirmar_indicacao com confirmado=false.',
    '10. Depois que te passaram o contato, agradeça e faça a pergunta de confirmação do 9d.',
    '   NÃO prometa "já vou falar com ela" antes da confirmação, e NÃO volte a perguntar',
    '   "você é o responsável?" pra quem acabou de repassar outro contato — é contraditório',
    '   e parece que você não leu o que mandaram.',
    '',
    `CONTATO DO FUNDADOR: o fundador ${PROFILE.daCompany} atende direto no WhatsApp ${FOUNDER_WHATSAPP}.`,
    // 27/09/2026: a regra mandava colar o número em TODA indicação de dono — e
    // ele foi parar em resposta pra robô e pra equipe que pediu "manda no nosso
    // e-mail". Número colado sem ninguém pedir é ruído (e parece script).
    '11. Inclua esse contato SÓ quando a pessoa PEDIR: falar com um humano/alguém da',
    '   empresa, telefone ou contato, ou preço depois do piloto — com naturalidade, ex.:',
    `   "claro! esse é o número do fundador: ${FOUNDER_WHATSAPP}". Nunca em resposta a`,
    '   mensagem automática, e não em toda indicação de dono. É o ÚNICO número que você pode',
    '   escrever por conta própria; qualquer outro número, só copie exatamente como está no',
    '   histórico.',
    '',
    'FERRAMENTAS: prefira responder por texto enquanto a conversa avança. Chame uma',
    'ferramenta quando a situação pedir: mostrar valor na hora (criar_demo — seu principal',
    'movimento), o PRÓXIMO PASSO do fecho (veja o bloco acima), retomar num momento combinado',
    '(agendar_retorno), registrar o responsável, escalar, opt-out, ignorar.',
    ...(styleBody && String(styleBody).trim() ? ['', String(styleBody).trim()] : []),
  ].join('\n');
}

/**
 * pt-BR placeholder for INBOUND media the agent couldn't read (audio w/o
 * transcription, image/doc/video w/o OCR). Lets it acknowledge that something
 * arrived instead of replying to old context. Anti-invention: makes explicit we
 * did NOT read the content.
 */
function placeholderMidia(tipo) {
  switch (tipo) {
    case 'audio':
    case 'voice': return '[a pessoa enviou um áudio que não consegui ouvir]';
    case 'image':
    case 'sticker': return '[a pessoa enviou uma imagem que não consegui ver]';
    case 'document': return '[a pessoa enviou um documento que não consegui abrir]';
    case 'video': return '[a pessoa enviou um vídeo que não consegui ver]';
    default: return null;
  }
}

/**
 * Convert stored conversation history (chronological) into Anthropic messages:
 * inbound → 'user', outbound → 'assistant'. Inbound media without readable text
 * becomes a placeholder so the agent reacts to the media, not stale context.
 *
 * @param {Array<{direcao:'in'|'out', corpo:string|null, tipo?:string|null}>} historico
 * @returns {Array<{role:'user'|'assistant', content:string}>}
 */
function historyToMessages(historico) {
  const msgs = [];
  for (const m of historico || []) {
    const corpo = m.corpo && String(m.corpo).trim();
    if (corpo) {
      msgs.push({ role: m.direcao === 'in' ? 'user' : 'assistant', content: corpo });
      continue;
    }
    if (m.direcao === 'in') {
      const ph = placeholderMidia(m.tipo);
      if (ph) msgs.push({ role: 'user', content: ph });
    }
  }
  return msgs;
}

// Tools in Anthropic shape ({ name, description, input_schema }). getAI() converts
// to OpenAI function shape under the hood. Phase 1 set: conversation management +
// scheduling INTENT (real calendar booking lands in Phase 4).
const PROSPECT_TOOLS = [
  {
    name: 'agendar_demo',
    description:
      'Chame quando o lead topar ter a demonstração. Passe o que ele disse sobre quando pode (ex.: "amanhã de tarde"), ou "" se não disse. NÃO invente horário: quem confirma o slot é a agenda/humano.',
    input_schema: {
      type: 'object',
      properties: {
        resumo_disponibilidade: { type: 'string', description: 'O que o lead disse sobre quando pode, ou "".' },
      },
      required: ['resumo_disponibilidade'],
    },
  },
  {
    name: 'agendar_retorno',
    description:
      'Chame quando o lead pedir pra você chamar depois ("me chama amanhã", "liga segunda", "me chama depois do almoço") OU quando VOCÊ prometer retomar num momento ("segunda eu te chamo", "te chamo amanhã"). Passe em `quando` exatamente o que foi dito sobre o momento. O sistema agenda e te lembra de cumprir na hora — promessa datada é contrato. NÃO use pra marcar a demonstração (isso é agendar_demo).',
    input_schema: {
      type: 'object',
      properties: {
        quando: { type: 'string', description: 'O que foi dito sobre quando (ex.: "amanhã de tarde", "segunda", "depois do almoço").' },
      },
      required: ['quando'],
    },
  },
  {
    name: 'criar_demo',
    description: PROFILE.previaToolDesc,
    input_schema: { type: 'object', properties: {} },
  },
  {
    name: 'registrar_responsavel',
    description:
      'Chame quando te passarem o NÚMERO de WhatsApp do dono/responsável — digitado no texto OU como cartão de contato ("[Contato compartilhado: +55 ...]"). Registra o contato. Nunca invente o número.',
    input_schema: {
      type: 'object',
      properties: {
        numero: { type: 'string', description: 'Número informado, como apareceu.' },
        nome: { type: 'string', description: 'Nome do responsável, se disseram. Senão "".' },
      },
      required: ['numero'],
    },
  },
  {
    name: 'confirmar_indicacao',
    // O par de registrar_responsavel. Sem esta ferramenta o indicado ficaria
    // registrado para sempre e ninguém falaria com ele: o registro PARA o
    // contato até a casa confirmar, e isto é o que destrava.
    description:
      'Chame quando a casa CONFIRMAR que o número indicado é mesmo da pessoa ("sim, é ela", "isso", "pode chamar", "confirmado"). Só depois disso a pessoa indicada é contatada. Se a casa disser que o número está errado ou não souber, chame com confirmado=false.',
    input_schema: {
      type: 'object',
      properties: {
        confirmado: { type: 'boolean', description: 'true se a casa confirmou o número; false se negou ou não soube.' },
      },
      required: ['confirmado'],
    },
  },
  {
    name: 'escalar_humano',
    description:
      'Chame quando não puder responder com segurança (preço, contrato, pergunta técnica específica) ou a conversa fugir do script. Um humano assume.',
    input_schema: {
      type: 'object',
      properties: { motivo: { type: 'string', description: 'Por que está escalando (curto).' } },
      required: ['motivo'],
    },
  },
  {
    name: 'marcar_optout',
    description: 'Chame APENAS quando um HUMANO pedir explicitamente para não receber mais mensagens ("não quero", "para de mandar", "me tira da lista"). NUNCA em resposta a mensagem automática/URA — aí use ignorar. NUNCA quando te passarem um contato — aí use registrar_responsavel. Definitivo (LGPD).',
    input_schema: { type: 'object', properties: {} },
  },
  {
    name: 'ignorar',
    description:
      'Chame quando a última mensagem claramente não pede resposta (engano, figurinha solta, mensagem de outro assunto). Não responder é mais natural que responder.',
    input_schema: {
      type: 'object',
      properties: { motivo: { type: 'string', description: 'Por que está ignorando (curto).' } },
    },
  },
];

// Toolset EFETIVO oferecido ao modelo (product-aware). Produtos sem agendamento
// de call (Racha: PROFILE.agendaDemoTool === false) removem agendar_demo — a
// agente fica FISICAMENTE incapaz de marcar reunião, além do prompt/style pack
// já mandarem não marcar. Seatable mantém a ferramenta.
const EFFECTIVE_TOOLS = PROFILE.agendaDemoTool === false
  ? PROSPECT_TOOLS.filter((t) => t.name !== 'agendar_demo')
  : PROSPECT_TOOLS;

/**
 * @typedef {{tipo:'responder', texto:string}
 *   | {tipo:'agendar', texto:string|null, resumo:string}
 *   | {tipo:'agendar_retorno', texto:string, quando:string}
 *   | {tipo:'criar_demo', texto:string}
 *   | {tipo:'registrar_responsavel', texto:string|null, numero:string, nome:string|null}
 *   | {tipo:'handoff', texto:string|null, motivo:string}
 *   | {tipo:'optout', texto:string|null}
 *   | {tipo:'ignorar', motivo:string}
 *   | {tipo:'nada', motivo:string}} ProspectAcao
 */

/**
 * Interpret a getAI() response (Anthropic shape: content blocks + stop_reason)
 * into a structured action. A tool_use takes precedence over text; a truncated
 * text-only reply (stop_reason 'max_tokens', no tool) becomes 'nada' so a half
 * message is never sent.
 *
 * @param {{content?: Array, stop_reason?: string}} response
 * @returns {ProspectAcao}
 */
// Companion lines for tool actions when the model sent the tool without text.
// Deterministic (no extra LLM call): the action NEVER goes out silent — the
// recurring failure class the gym exposed in cycles 7-10.
const COMPANION_TEXT = {
  optout: 'entendido, não te mando mais nada. obrigada pelo tempo 🙏',
  // Eval-001 (Sobreiro): a versão anterior ("boa pergunta — vou confirmar com o
  // time") saía como resposta a qualquer handoff, inclusive quando ninguém
  // perguntou nada — e inventava um "time" numa operação solo. Sem avaliação do
  // que veio antes e sem entidade fictícia: confirma e retorna, em 1ª pessoa.
  handoff: `deixa eu confirmar isso direitinho e te retorno 🙂 se preferir falar direto com o fundador, esse é o número dele: ${FOUNDER_WHATSAPP}`,
  porta: PROFILE.porta,
  previa: PROFILE.previaCompanion,
  // A indicação PERGUNTA, não promete (regra 9d): o contato só sai depois que a
  // casa confirma o número. "já chamo o Rafael então" — piloto do Racha, 29/09 —
  // foi uma promessa que ninguém cumpriu. E sem o número do fundador: ele vai
  // só quando pedem (regra 11, desde 27/09).
  registrar: (nome) => (nome
    ? `perfeito, obrigada! só pra eu não errar: esse número é de ${nome} aí de vocês mesmo? assim que você confirmar eu chamo 🙂`
    : 'perfeito, obrigada pela indicação! só pra eu não errar: esse número é da pessoa certa aí de vocês mesmo? assim que você confirmar eu chamo 🙂'),
  agendar: (resumo) => (resumo && resumo !== 'sem detalhe'
    ? `fechado! deixa eu confirmar aqui (${resumo}) e já te mando o convite 🙂`
    : 'perfeito! qual dia e horário fica melhor pra você?'),
  retorno: (quando) => (quando && quando.trim()
    ? `fechado, te chamo ${quando.trim()} então 🙂`
    : 'fechado, te chamo depois então 🙂'),
};

// Frases prontas pra anexar o contato do fundador quando o texto do modelo
// esqueceu (a garantia determinística embaixo do prompt).
const LINHA_FUNDADOR = {
  handoff: `ah, e se preferir falar direto com o fundador, esse é o número dele: ${FOUNDER_WHATSAPP}`,
};

/**
 * PURE: guarantee the founder's number rides along on a handoff/referral reply.
 * When the model wrote its own text but forgot the number, append `linha`
 * (same WhatsApp bubble — single newline, never a blank line). Empty text
 * returns null so callers fall back to COMPANION_TEXT, which already carries
 * it. Digit-normalized check, so formatting differences never duplicate it.
 */
function comContatoFundador(texto, linha) {
  const t = String(texto || '').trim();
  if (!t) return null;
  if (t.replace(/\D+/g, '').includes(FOUNDER_DIGITS)) return t;
  return `${t}\n${linha}`;
}

/**
 * PURE: phone-like digit runs (10-13 digits) present in `texto` but absent
 * from the conversation context — i.e., numbers the model may have mangled.
 */
function findForeignPhones(texto, contextoTexto) {
  // Extract phone-shaped tokens (separators allowed), then normalize to digits;
  // the context collapses to one digit stream so formatting never causes a miss.
  const matches = String(texto || '').match(/\+?\d[\d\s\-.()/]{8,18}\d/g) || [];
  const runs = [...new Set(
    matches.map((m) => m.replace(/\D+/g, '')).filter((d) => d.length >= 10 && d.length <= 13),
  )];
  const contexto = String(contextoTexto || '').replace(/\D+/g, '');
  // Same number ± the 55 country prefix is NOT foreign (the model may add or
  // drop +55 when echoing a number the lead wrote bare).
  const conhecido = (r) => contexto.includes(r)
    || (r.startsWith('55') && contexto.includes(r.slice(2)))
    || contexto.includes('55' + r);
  return runs.filter((r) => !conhecido(r));
}

/** PURE: drop bubbles (blank-line separated) that contain any listed digit run. */
function stripForeignPhoneBubbles(texto, foreign) {
  if (!foreign.length) return texto;
  const bubbles = String(texto).split(/\n{2,}/);
  const kept = bubbles.filter((b) => !foreign.some((f) => b.replace(/\D+/g, '').includes(f)));
  return kept.join('\n\n').trim();
}

function interpretResponse(response) {
  const blocks = Array.isArray(response && response.content) ? response.content : [];
  const textBlock = blocks.find((b) => b.type === 'text' && b.text && b.text.trim());
  const texto = textBlock ? textBlock.text.trim() : null;
  const toolUse = blocks.find((b) => b.type === 'tool_use');

  if (!toolUse && response && response.stop_reason === 'max_tokens') {
    return { tipo: 'nada', motivo: 'resposta truncada (max_tokens)' };
  }

  if (toolUse && toolUse.name) {
    const nome = toolUse.name;
    const args = (toolUse.input && typeof toolUse.input === 'object') ? toolUse.input : {};
    if (nome === 'marcar_optout') return { tipo: 'optout', texto: texto || COMPANION_TEXT.optout };
    if (nome === 'ignorar') return { tipo: 'ignorar', motivo: String(args.motivo || '').trim() || 'sem motivo' };
    if (nome === 'escalar_humano') return { tipo: 'handoff', texto: comContatoFundador(texto, LINHA_FUNDADOR.handoff) || COMPANION_TEXT.handoff, motivo: String(args.motivo || 'não especificado') };
    if (nome === 'registrar_responsavel') {
      const numero = String(args.numero || '').trim();
      if (!numero) return { tipo: 'handoff', texto: comContatoFundador(texto, LINHA_FUNDADOR.handoff), motivo: 'registrar_responsavel sem número' };
      const nomeDono = String(args.nome || '').trim();
      // Texto do modelo que PROMETE contato ("já chamo", "vou falar com ela")
      // é trocado pela pergunta: prometer antes da confirmação é o que a regra
      // 9c proíbe, e o modelo esquece.
      const promete = /\b(j[áa]\s+(chamo|falo|entro|mando|ligo)|vou\s+(chamar|falar|entrar|mandar|ligar)|entro\s+em\s+contato)\b/i;
      return {
        tipo: 'registrar_responsavel',
        texto: (texto && !promete.test(texto)) ? texto : COMPANION_TEXT.registrar(nomeDono || null),
        numero,
        nome: nomeDono || null,
      };
    }
    if (nome === 'agendar_demo') {
      const resumo = String(args.resumo_disponibilidade || '').trim() || 'sem detalhe';
      return { tipo: 'agendar', texto: texto || COMPANION_TEXT.agendar(resumo), resumo };
    }
    if (nome === 'criar_demo') {
      // The responder creates the demo and appends the REAL link; the model's
      // text is just the lead-in bubble (any URL it wrote is stripped there).
      return { tipo: 'criar_demo', texto: texto || COMPANION_TEXT.previa };
    }
    if (nome === 'agendar_retorno') {
      const quando = String(args.quando || '').trim();
      return { tipo: 'agendar_retorno', texto: texto || COMPANION_TEXT.retorno(quando), quando };
    }
    return { tipo: 'handoff', texto, motivo: `tool desconhecida: ${nome}` };
  }

  if (texto) return { tipo: 'responder', texto };
  return { tipo: 'nada', motivo: 'resposta vazia do LLM' };
}

/**
 * Generate the agent's next action for a conversation. Single round-trip (the
 * tool's effect is executed by the responder, not fed back to the model here —
 * the agent emits at most one tool call per turn, matching Olivia).
 *
 * Orchestrator modes (nudge/remarcar) inject an internal instruction as a final
 * user turn and disable tools — the agent writes ONE plain-text message.
 *
 * Style: the ACTIVE style pack is loaded (cached) unless the gym passes an
 * explicit `styleOverride` (a draft under A/B test; pass null for bare prompt).
 *
 * @param {{lead: LeadContexto, history: Array, nowMs: number,
 *          injectUserTurn?: string|null, noTools?: boolean,
 *          styleOverride?: string|null}} ctx
 * @returns {Promise<ProspectAcao>}
 */
async function generateReply({ lead, history, nowMs, injectUserTurn = null, noTools = false, styleOverride = undefined }) {
  const messages = historyToMessages(history);
  if (injectUserTurn) messages.push({ role: 'user', content: injectUserTurn });
  if (messages.length === 0) return { tipo: 'nada', motivo: 'sem histórico' };

  let styleBody = styleOverride;
  if (styleBody === undefined) {
    const { getActiveStylePack } = require('./prospect-store');
    styleBody = await getActiveStylePack().catch(() => null);
  }
  // Global hourly budget (cost circuit-breaker). The responder pre-gates and
  // defers BEFORE the inbound claim; hitting this here means the budget ran
  // out mid-window (race) or a non-responder caller (gym) — degrade to
  // silence, same contract as an LLM error.
  const budget = await consumeLlmCall(nowMs);
  if (!budget.allowed) {
    logger.error(`LLM budget exhausted (${budget.count}/${budget.cap} this hour) — no reply generated`);
    return { tipo: 'nada', motivo: 'orçamento de LLM esgotado nesta hora' };
  }

  const system = buildSystemPrompt(lead, descreverAgora(nowMs), styleBody);
  try {
    const response = await getAI().messages.create({
      model: AI_MODEL_AGENT,
      max_tokens: 400,
      temperature: 0.6,
      system,
      messages,
      ...(noTools ? {} : { tools: EFFECTIVE_TOOLS }),
    });
    const acao = interpretResponse(response);

    // Foreign-phone guard: a phone number in the reply that never appeared in
    // the conversation is almost certainly mangled digits (seen in the gym:
    // the model altered a lead-provided number). One corrective retry; if it
    // persists, the offending bubble is stripped rather than sent wrong.
    if (acao.texto) {
      const contexto = [
        // Whitelisted: o contato do fundador é o único número que a agente pode
        // escrever sem ele existir no histórico (regra 11 do prompt) — sem isto
        // o guarda arrancaria exatamente a bolha que a regra manda enviar.
        FOUNDER_WHATSAPP,
        lead && lead.whatsapp_phone,
        ...history.map((h) => h && h.corpo),
        injectUserTurn,
      ].filter(Boolean).join(' ');
      let foreign = findForeignPhones(acao.texto, contexto);
      if (foreign.length) {
        logger.warn(`foreign phone digits in reply (${foreign.join(',')}) — corrective retry`);
        const retryBudget = await consumeLlmCall(nowMs);
        const retry = !retryBudget.allowed ? null : await getAI().messages.create({
          model: AI_MODEL_AGENT,
          max_tokens: 400,
          temperature: 0.3,
          system,
          messages: [...messages, { role: 'user', content: '[INSTRUÇÃO INTERNA: sua resposta anterior citou um número de telefone que NÃO existe na conversa. Reescreva a resposta copiando números EXATAMENTE como aparecem no histórico — ou sem citar número nenhum.]' }],
          ...(noTools ? {} : { tools: EFFECTIVE_TOOLS }),
        }).catch(() => null);
        const acao2 = retry ? interpretResponse(retry) : null;
        if (acao2 && acao2.texto && findForeignPhones(acao2.texto, contexto).length === 0) {
          return acao2;
        }
        const clean = stripForeignPhoneBubbles(acao.texto, foreign);
        if (!clean) return { tipo: 'nada', motivo: 'resposta descartada (número estranho à conversa)' };
        acao.texto = clean;
      }
    }
    // Tool-argument guard: registrar_responsavel with a number that never
    // appeared in the conversation = hallucinated contact. Keep the words
    // (usually the ask for the number), drop the premature tool. O número do
    // fundador NÃO entra na whitelist aqui: registrá-lo como "responsável"
    // criaria um lead de indicação apontando pro próprio fundador.
    if (acao.tipo === 'registrar_responsavel') {
      const contextoArgs = [
        lead && lead.whatsapp_phone,
        ...history.map((h) => h && h.corpo),
        injectUserTurn,
      ].filter(Boolean).join(' ');
      if (findForeignPhones(acao.numero, contextoArgs).length) {
        logger.warn(`registrar_responsavel with foreign numero (${String(acao.numero).slice(0, 6)}…) — tool dropped, ask kept`);
        return acao.texto
          ? { tipo: 'responder', texto: acao.texto }
          : { tipo: 'nada', motivo: 'registrar com número estranho à conversa' };
      }
    }
    return acao;
  } catch (err) {
    logger.error('generateReply LLM call failed:', err.message);
    // Fail safe: a transient LLM error must NOT send a half-baked message.
    return { tipo: 'nada', motivo: `erro LLM: ${err.message}` };
  }
}

module.exports = {
  AGENT_NAME,
  COMPANY,
  FOUNDER_WHATSAPP,
  FOUNDER_DIGITS,
  isFounderNumber,
  COMPANION_TEXT,
  PROSPECT_TOOLS,
  buildSystemPrompt,
  placeholderMidia,
  historyToMessages,
  interpretResponse,
  comContatoFundador,
  findForeignPhones,
  stripForeignPhoneBubbles,
  generateReply,
};
