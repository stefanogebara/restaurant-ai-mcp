# Backlog de intel — Seatable

Promovidos pela passada de 2026-08-24, a primeira com o repositório aberto. Os quatro
têm âncora verificada. Estado do repositório em `STATE.md`.

---

### openai-realtime-model-sunset — gpt-realtime desliga em 2027-01-20, repo roda nele hoje
**Origem:** INTEL 2026-09-10 (DISCUTIR 10/15), atualizado 2026-11-30, fundido e promovido em 2026-12-14 · **Veredito:** PROTOTIPAR 13/15 (P3 A3 D2 E2 L3)
**Fonte:** [OpenAI, deprecações](https://developers.openai.com/api/docs/deprecations)

**Hipótese:** se trocarmos `OPENAI_REALTIME_MODEL` de `gpt-realtime` para `gpt-realtime-2.1` em `openai-realtime.js` e validarmos com chamadas reais, a migração é segura antes do desligamento de 20/01/2027 (37 dias a partir de 14/12/2026) sem quebrar turn-taking, transcrição ou tool-calling.

**Spike (4h):** trocar a constante; rodar `api/_app/__tests__/openai-realtime-backend.test.js`; fazer 3 ligações reais de teste (silêncio inicial, interrupção/barge-in, reserva completa via tool call) comparando com o comportamento atual; registrar manualmente timestamp de início/fim de resposta nessas 3 chamadas — é a primeira medição real de latência que o `known_gap` de instrumentação pede.

**Medir:** as 3 ligações completam sem erro de sessão/tool-call; nenhuma regressão perceptível em barge-in ou transcrição frente ao `gpt-realtime` atual.

**Parar se:** `session.update` com `gpt-realtime-2.1` devolver erro de shape ou tool-calling falhar em qualquer uma das 3 chamadas — abrir isso com antecedência, não esperar o desligamento, e avaliar mover restaurantes desse backend para ElevenLabs como fallback temporário.

**Toca:** `api/_app/_voice-server/backends/openai-realtime.js` (linha 19 `OPENAI_REALTIME_MODEL`, linha ~107 `turn_detection`), `api/_app/__tests__/openai-realtime-backend.test.js`
**Status:** aberto

**Contexto:** fundido do item `[DISCUTIR 10/15]` "ElevenLabs diz que o protocolo dela e o da OpenAI Realtime agora são o mesmo" em `INTEL.md` — a atualização de 2026-11-30 já citava `gpt-realtime-2.1` e a deprecação de 20/01/2027, mas sem o prazo calculado contra a data de hoje. `openai-realtime.js:19` migrou forçadamente de `gpt-4o-realtime-preview` para `gpt-realtime` em 24/11/2026 (#373, quando a OpenAI desligou a forma beta sem aviso) — é exatamente esse modelo, recém-adotado, que agora tem data de desligamento confirmada.

---

### elevenlabs-on-openrouter — Consolidar TTS avulso na chave que já pagamos
**Origem:** INTEL 2026-10-12 · **Veredito:** PROTOTIPAR 11/15 (P3 A3 D2 E2 L1)
**Fonte:** [OpenRouter, 07/10](https://openrouter.ai/blog/announcements/elevenlabs-on-openrouter/)

**O mecanismo:** a OpenRouter passou a expor 9 modelos de TTS e 2 de STT da ElevenLabs
(`POST /api/v1/audio/speech` e `/audio/transcriptions`), autenticados com a própria
`OPENROUTER_API_KEY`, preço pass-through da tabela ElevenLabs sem markup (50% de desconto
promocional até 19/10). Não é o motor conversacional (Agents Platform) que atende telefone —
é TTS/STT avulso, encadeável manualmente.

**Por que dói mesmo sendo avulso:** dois call sites do repo já fazem exatamente a chamada que
isto substituiria, direto pra `api.elevenlabs.io` com `xi-api-key`: `sendVoiceNote` em
`api/_lib/briefing-sender.js` (linhas ~95-137, narra o briefing de voz por WhatsApp) e
`api/elevenlabs-preview.js` (linha ~90, preview de voz no painel). Migrar os dois consolidaria
numa única chave (`OPENROUTER_API_KEY`, já usada por `ai-client.js`) e tornaria
`ELEVENLABS_API_KEY` dispensável para esses dois caminhos — sem tocar o pipeline de voz
principal (Twilio→Fly.io→ElevenLabs Agents Platform), que não é afetado por este anúncio.

**Hipótese:** se `sendVoiceNote` e `elevenlabs-preview.js` forem migrados para
`POST https://openrouter.ai/api/v1/audio/speech`, então o áudio gerado (voz "Jessica",
`eleven_multilingual_v2`, PT-BR) fica indistinguível em qualidade/latência do caminho atual, e
a chave direta da ElevenLabs deixa de ser necessária nesses dois pontos.

**Spike:** script isolado fora do repo chamando os dois endpoints (ElevenLabs direto vs.
OpenRouter `/audio/speech`) com o mesmo texto PT-BR de um briefing real e o `voice_id`
`cgSgspJ2msm6clMCkdW9`; comparar tamanho/duração do MP3, latência round-trip e `usage.cost`
reportado. Se os números baterem, trocar o `fetch` em `briefing-sender.js` por trás de uma
flag. **Caixa de tempo: 3h.**

**Medir:** latência via OpenRouter ≤20% mais lenta que direto, e `usage.cost` batendo com a
tabela de preço ElevenLabs pass-through em pelo menos 5 textos de teste.

**Parar se:** `eleven_multilingual_v2` não estiver mapeado 1:1 no catálogo de 9 modelos da
OpenRouter, ou a latência adicional passar de 1s por chamada (briefing roda em cron, não em
tempo real — tolerância é alta, mas acima disso não compensa a troca).

**Toca:** `api/_lib/briefing-sender.js`, `api/elevenlabs-preview.js`
**Status:** aberto

**Atualização 2026-10-19 — confirmado: não é roteamento de voz conversacional, mas ganha um
detalhe de privacidade de graça.** Verificado na doc de API real (não só o changelog) que
`SpeechInput`/`SpeechTurn` (06/10) servem só para narração multi-locutor num único request
síncrono — texto ou array de turnos com voz/instruções próprias, ainda request→resposta única,
sem sessão nem STT acoplado; suportado por Gemini TTS/Fish Audio, não confirmado para
ElevenLabs. `judge_model` do `SwitchyardRouterPlugin` (06-07/10) é roteamento de **texto**
(`/chat/completions`), não tem relação com áudio — fora do escopo deste item. O que é real e
barato: `STTRequest`/`SpeechRequest` ganharam `zdr` (zero data retention) e `data_collection`
(`'deny'|'allow'`) em `provider.*` — dá pra somar `provider: { zdr: true, data_collection:
'deny' }` ao request de migração já planejado, melhorando a postura de LGPD no caminho
ElevenLabs-via-OpenRouter sem custo extra. Soma 1h ao timebox do spike (total 4h): testar com
e sem o bloco `provider`, parar se a API devolver 400/404 por nenhum provider ElevenLabs
atender `zdr`/`data_collection` (a migração em si segue válida sem a flag). Pipeline continua
intocado — `settled` "OpenRouter é o provedor único de LLM" não é afetado.

---

### ia-liga-pro-restaurante — Quando quem liga pro Seatable também é uma IA
**Origem:** INTEL 2026-09-28 · **Veredito:** PROTOTIPAR 11/15 (P2 A2 D3 E2 L2)
**Fontes:** [TechCrunch, 17/09](https://techcrunch.com/2026/09/17/rival-ai-agents-instinct-and-metas-muse-both-add-the-ability-to-make-calls/) · [TechCrunch (Gemini), 24/09](https://techcrunch.com/2026/09/24/google-tests-letting-gemini-make-phone-calls-initially-for-us-pixel-owners/) · [CNN/ABC17, 23/09](https://abc17news.com/money/cnn-business-consumer/2026/09/23/now-ai-is-trying-to-gobble-up-dinner-reservations/) · [NBC News, 28/09](https://www.nbcnews.com/tech/tech-news/trying-get-restaurant-reservation-get-ready-compete-ai-agents-rcna599738) · [PYMNTS (Série C), 28/09](https://www.pymnts.com/startups/2026/instinct-ai-assistant-targets-10-billion-dollar-valuation/)

**O mecanismo:** Instinct (feature "Concierge") e Meta Muse ganharam a capacidade de LIGAR
para negócios em nome do usuário — o caso de uso citado explicitamente é "restaurante que
não aceita reserva online", o público exato do Seatable. O Google testa "Call for Me" no
Gemini: a IA disca do próprio número do usuário via app Telefone do Android (beta, só Pixel
11, só EUA, só assinante pago), com transcrição ao vivo e opção de retomada humana, para
checar estoque, remarcar hora ou reservar mesa. A Resy confirma que bane contas cujo agente
Instinct martela a API "centenas de vezes por hora" — ToS "não permite atualmente bots ou
agentes de terceiros não aprovados". Cinco semanas depois de captar US$250M a US$2,5bi, o
Instinct captou **US$1 bilhão em Série C a US$10 bilhões de valuation** (28/09, confirmado
por múltiplas fontes financeiras independentes com o mesmo número — 100mil+ usuários,
limite de capacidade computacional como causa da rodada).

**Correção ao candidato original:** a alegação de que a Resy tem integrações *aprovadas* com
ChatGPT/Claude **não se confirma** na fonte CNN/ABC17 — refeito o fetch duas vezes, a única
menção a esses nomes é uma comparação estilística de tom, não uma parceria. Tratar como não
verificado até achar fonte primária. O corpo do artigo da NBC (28/09) também não carregou
via WebFetch — só manchete e legenda do case study do Izakaya Seki foram recuperáveis.

**Por que promove — e por que substitui o item de 2026-09-09 (5/15) em vez de só somar:** a
entrada anterior do Radar cobria só o incidente pontual do banimento, com veredito "sem
âncora — Seatable não opera como agente de terceiro contra APIs de reserva alheias". Isso
continua verdadeiro e não muda. O que inverteu a direção: não é mais sobre o Seatable agindo
como bot contra a Resy, é sobre IAs de terceiros **ligando pra dentro** do próprio pipeline
de voz do Seatable (`api/twilio-voice-connect.js`, `api/_voice-server/`) — isso tem âncora
real, e escala junto com a Série C de US$1bi e o rollout do Gemini.

**Hipótese:** se um chamador com cadência de fala de IA (sem hesitação, sem pausas de
preenchimento, ritmo constante) ligar para o pipeline de voz do Seatable, então o
`server_vad` hardcoded (`threshold: 0.5`, `silence_duration_ms: 500`) em
`api/_voice-server/backends/openai-realtime.js` erra detecção de fim-de-turno com
frequência maior do que para um chamador humano.

**Spike:** gerar 10 áudios TTS com cadência "de IA" (sem hesitação) e 10 com cadência humana
(pausas, "eh"); discar o número de teste Twilio do Seatable com cada um; contar interrupções
indevidas e falhas de resposta em até 2s após o fim real do turno. **Caixa de tempo: 4h.**

**Medir:** taxa de falha de turno (% de trocas com corte indevido ou sem resposta em 2s) —
sucesso do spike é confirmar se a cadência-IA falha ≥2x mais que a cadência-humana.

**Parar se:** a taxa de falha para cadência-IA for igual ou menor que a cadência-humana — o
VAD hardcoded já absorve o caso, e a urgência cai de volta pro known_gap geral de
instrumentação de voz, sem item novo.

**Toca:** `api/twilio-voice-connect.js`, `api/_voice-server/ws-server.js`,
`api/_voice-server/backends/openai-realtime.js`, `api/_voice-server/session-manager.js`
**Status:** aberto

---

### elevenlabs-parallel-tool-calls — `enable_parallel_tool_calls` nasce `true` sem nossa escolha
**Origem:** INTEL 2026-09-28 · **Veredito:** PROTOTIPAR 11/15 (P3 A3 D1 E2 L2)
**Fonte:** [ElevenLabs Changelog, 21/09](https://elevenlabs.io/docs/changelog/2026/9/21)

**O mecanismo:** o changelog de 21/09 (confirmado no HTML bruto, não só no resumo
renderizado) traz três mudanças na Conversational AI API: (1) `gpt-6-astra` vira opção de
LLM para agentes; (2) o payload de criação de agente ganha `enable_parallel_tool_calls`
(boolean, **default `true`**) — "quando ligado, modelos suportados podem executar múltiplas
tools num único turno"; (3) `is_final_audio_for_turn` passa a ser emitido de forma
confiável para todo formato de áudio bufferizado (MP3/Opus incluídos, antes só PCM tinha
essa garantia).

**Por que promove:** `enable_parallel_tool_calls` reincide exatamente no padrão de risco já
documentado no próprio código como comentário (`elevenlabs-agent-create.js:890-899`) do
incidente de 24/08, quando `mic_muting_enabled`/`transcript_enabled` mudaram de default em
silêncio. Hoje **zero ocorrência** do campo no repo — todo agente criado a partir de agora
nasce com paralelismo de tools ligado, sem que uma linha nossa tenha mudado. As 8 tools em
`api/_voice-server/tool-handler.js` são todas de reserva **sequencial**
(`check_availability` → `create_reservation`), então paralelismo aqui é risco, não ganho.

**`is_final_audio_for_turn` não tem âncora hoje, e a razão é arquitetural:** para chamada
por telefone (motor ElevenLabs, o default), `api/twilio-voice-connect.js` chama
`POST /v1/convai/twilio/register-call` e devolve a TwiML da própria ElevenLabs — o Twilio
conecta direto ao WebSocket deles; `api/_voice-server/ws-server.js` (Fly.io) nunca vê esse
tráfego, e seu `createBackend()` só sabe instanciar `OpenAIRealtimeBackend`. O widget de
navegador usa `@elevenlabs/react` + WebRTC, que abstrai áudio e não expõe marcadores de
streaming raw. Endereçar o known_gap de turn-taking com esse campo exigiria trocar
`register-call` por uma ponte WebSocket própria — decisão arquitetural maior, fora deste
spike.

**Hipótese:** se `enable_parallel_tool_calls` não for setado explicitamente, o agente herda
`true` do fornecedor — e como as tools do produto são sequenciais por natureza, isso é
superfície de risco sem benefício, não capacidade nova aproveitável.

**Spike:** rodar 5 diálogos de reserva via `/api/elevenlabs-signed-url` forçando cenários
onde o LLM poderia paralelizar ("verifica se tem mesa pra 4 às 20h e já reserva"); inspecionar
logs do `VoiceToolHandler` por tool calls concorrentes na mesma sessão. Em paralelo, setar
`enable_parallel_tool_calls: false` explícito nos dois arquivos de criação de agente e
estender `elevenlabs-agent-create-payload.test.js` para travar o campo. **Caixa de tempo:
4h.**

**Medir:** zero tool calls concorrentes indevidas em 5 diálogos de teste; teste de snapshot
novo passa e trava o valor escolhido.

**Parar se:** em 5 tentativas de forçar o cenário o modelo (`gpt-4o-mini`, hardcoded em três
lugares) nunca disparar tools em paralelo — o risco é teórico com o LLM atual; documentar a
decisão e não investir mais tempo até trocar de modelo.

**Toca:** `api/_services/elevenlabsAgentService.js`, `api/elevenlabs-agent-create.js`,
`api/__tests__/elevenlabs-agent-create-payload.test.js`, `api/_voice-server/tool-handler.js`
**Status:** aberto

---

### elevenlabs-queueing — Fila de chamadas ElevenLabs em vez de Hangup imediato
**Origem:** INTEL 2026-09-21 · **Veredito:** PROTOTIPAR 12/15 (P3 A2 D2 E2 L3)
**Fonte:** [ElevenLabs Changelog, 14/set](https://elevenlabs.io/docs/changelog/2026/9/14)

**O mecanismo:** desde 14/09 os agentes ElevenLabs aceitam `platform_settings.queueing_config`
(`enabled` boolean, default `false`; `wait_timeout_seconds` 1-1800, default 180) — quando o
agente satura o teto de concorrência do workspace, o chamador ouve áudio de espera
customizável (`POST/DELETE /v1/convai/agents/{agent_id}/hold-audio`) em vez de ser recusado,
com eventos de servidor `queue_status` (`waiting`/`admitted`/`timed_out`) e `queue_wait_secs`
separando tempo de fila de duração faturável. `platform_settings` é o mesmo objeto que
`api/_services/elevenlabsAgentService.js:871-908` já popula em `POST /agents/create`.

**Por que promove — pergunta de 24/08 ganha resposta parcial.** O item já aberto desde 24/08
("Qual é o teto de concorrência do workspace ElevenLabs?") apontava que `ELEVENLABS_API_KEY`
é única para todos os inquilinos — o teto é compartilhado — e que **nada no código trata
recusa**. Confirmado agora com leitura direta: `api/twilio-voice-connect.js:299-303` — se o
POST inicial a `register-call` falhar, a ligação recebe `<Say>` + `<Hangup/>` imediato, sem
fila nem retry. Para um produto cuja aposta central é não perder ligação de reserva, é o modo
de falha exato que `queueing_config` resolveria — **se** ele cobrir o fluxo Twilio nativo
inbound, o que o changelog não confirma explicitamente (só que vive em `platform_settings`
geral, o mesmo objeto usado por telefonia).

**Hipótese:** se `platform_settings.queueing_config.enabled = true` for ligado no agente de um
restaurante de teste, então uma segunda chamada simultânea (enquanto a primeira está em
conversa ativa) recebe áudio de espera e é admitida depois, em vez de cair em Hangup
imediato.

**Spike:** (1) confirmar que `queueing_config` se aplica ao fluxo Twilio nativo
(`register-call`), não só a outbound/batch/SIP — ligar duas vezes seguidas para o mesmo
número de um restaurante de staging enquanto a primeira ligação segue ativa. (2) Se
aplicável, adicionar o campo ao payload de `POST /agents/create` em
`elevenlabsAgentService.js` seguindo o padrão já estabelecido no arquivo ("todo campo
sensível a default de fornecedor vai explícito no payload" — a mesma lição do incidente de
24/08 com `mic_muting_enabled`/`transcript_enabled`), estender
`elevenlabs-agent-create-payload.test.js`, e repetir o teste de duas chamadas observando
`queue_status`/`queue_wait_secs`. **Caixa de tempo: 4h.**

**Medir:** a segunda chamada recebe áudio de espera (não Hangup) e é admitida dentro de
`wait_timeout_seconds`; `queue_wait_secs` aparece no payload de metadata da conversa
sincronizada por `sync-conversation-data`.

**Parar se:** `queueing_config` não afeta o fluxo Twilio nativo (só outbound/batch/SIP) ou
exige um tier de plano ElevenLabs que o Seatable não tem — nesse caso o item cai para
REGISTRAR e a mitigação de perda de chamada vira problema de produto separado.

**Toca:** `api/_services/elevenlabsAgentService.js`, `api/twilio-voice-connect.js:299-303`,
`api/__tests__/elevenlabs-agent-create-payload.test.js`
**Status:** aberto

**Atualização 2026-10-19 — o fornecedor já decidiu por nós, silenciosamente.** Changelog de
12/10 confirmado verbatim na fonte: *"New agents are created with call queueing enabled unless
`platform_settings.queueing_config.enabled` is set explicitly. Existing agents keep their
current setting."* — o default de `queueing_config.enabled` virou `true` para agentes **criados
a partir de agora** (a entrada de 14/09 tinha GA'd o campo com default `false`). Confirmado por
grep: `api/_services/elevenlabsAgentService.js:887-906` não envia `queueing_config` no payload
de `POST /agents/create` — só popula `widget_config`. Logo, todo agente novo nasce com fila
ligada sem que o Seatable tenha decidido ou medido isso — o mesmo tipo de campo que a lição do
incidente de 24/08 (comentário nas linhas 891-899 do próprio arquivo) manda travar explícito, e
ainda não foi aplicada a este campo. Ação de uma linha, independente do spike maior: travar
`queueing_config.enabled: false` explícito em `elevenlabsAgentService.js` (mesmo padrão de
`mic_muting_enabled`/`transcript_enabled`), preservando o comportamento testado até hoje — e só
então decidir, com medição, se vale ligar `true` de propósito. Pré-requisito de 2h antes de
mexer no código: confirmar via `GET /v1/convai/agents/{agent_id}` se um agente criado hoje sem o
campo no payload realmente veio com `enabled: true` (parar se o novo default só valer para
criação via painel/dashboard da ElevenLabs, não via API). Também confirmado nesta rodada: a
mesma entrada de changelog adiciona `turn_prediction` como `commit_strategy` no STT realtime
standalone da ElevenLabs — sem âncora no repo (o Seatable nunca chama esse WebSocket; telefone
usa `register-call` opaco, OpenAI Realtime usa `server_vad` próprio), não muda este item.

**Atualização 2026-11-23 — prazo concreto, e agora em dias: timeout de servidor em
`/v1/convai` a partir de 26/11.** Changelog confirmado verbatim em dois permalinks
(`elevenlabs.io/docs/changelog/2026/11/16` e `/17`): a partir de 26/11/2026 a API
`/v1/convai` passa a aplicar timeout no lado do servidor e pode devolver HTTP 504 em picos
de latência — a própria ElevenLabs instrui o cliente a tratar isso com retry e backoff.
Isto **não é mecanismo novo**, é o mesmo buraco já registrado acima (`register-call` falha →
`<Say>`+`<Hangup/>` imediato, zero retry) ganhando um gatilho concreto e um prazo. Confirmado
por grep: zero `Gemini` em qualquer caminho de agente de voz do Seatable (os dois pontos de
criação de agente, `api/elevenlabs-agent-create.js:120,237` e
`api/_services/elevenlabsAgentService.js:879`, hardcodam `llm: 'gpt-4o-mini'`) — a metade
"fallback de modelo Gemini" do changelog é inaplicável aqui, só a metade do timeout importa.

**Mitigação isolada, menor que o spike de `queueing_config` e com prazo mais curto — vale
fazer primeiro:** adicionar retry com backoff curto (1-2 tentativas) ao redor do `fetch` em
`buildElevenLabsTwiml()` (`api/twilio-voice-connect.js`) quando a resposta de
`register-call` for 504/5xx, em vez de cair direto em `Hangup`. **Caixa de tempo: 4h.**
Checar antes de implementar: o timeout do webhook do Twilio (tipicamente ~15s) é mais
restritivo que o `maxDuration` de 120s já configurado em `vercel.json` para
`twilio-voice-connect.js` — se não sobrar orçamento de tempo para nem um retry com backoff
sem o próprio Twilio cortar a chamada antes, a mitigação não é retry em linha e o problema
fica só no spike maior (`queueing_config`, acima). **Medir:** 0 quedas para Hangup imediato
em 5 simulações de 504 (mock de fetch); log `register_call_retry_count` criado, alimentando
de quebra o `known_gap` de zero instrumentação de latência de voz.

**Nota 2026-12-21 (não muda veredito nem spike):** o changelog da ElevenLabs de 14/12
confirma que chamadas em lote via SIP trunk contam destinatários tocando no mesmo teto de
concorrência do workspace (*"SIP trunk batch calls count ringing recipients toward the
concurrency limit"*). O Seatable não usa SIP trunk nem batch calls (`grep` vazio em
`api/_app/`) — opera só por `register-call` via Twilio Media Streams — então o detalhe não
muda o spike proposto aqui, só confirma que o pool de concorrência é compartilhado entre
modalidades de chamada dentro do workspace.

---

### whatsapp-transbordo-humano — Transbordo humano no canal de hóspede
**Origem:** INTEL 2026-09-01 · **Veredito:** PROTOTIPAR 11/15 (P3 A2 D2 E1 L3)
**Fonte:** [Baguete, 26/ago](https://www.baguete.com.br/noticias/fogo-de-chao-automatiza-atendimento-com-foodster) · [Portal Filipe Mello, 27/ago](https://www.portalfilipemello.com/2026/08/fogo-de-chao-registra-mais-de-mil.html)

**O mecanismo:** a Foodster (RJ) + Wiv (ex-Blip) puseram no ar um agente de WhatsApp via Meta
Cloud API no Fogo de Chão — reserva, fila, cardápio, cancelamento e **transbordo para humano** —
com integração nativa ao Tagme, que é quem guarda reserva e fila. Eles NÃO são donos da reserva:
são a primeira camada em cima de um sistema alheio.

**Os números não sustentam o que parecem sustentar, e isso importa:** "12 mil usuários únicos" é a
soma de únicos *mensais* (2.558 + ~4k + 5.416) — conta o mesmo cliente três vezes; idem as 255 mil
mensagens. Não há baseline pré-IA nem controle, então nada atribui o +112% de contatos à IA em vez
de mídia ou sazonalidade. Os 76,7% de comparecimento são medidos pelo **Tagme**, não pela IA. E
falta justamente a métrica que diria se o agente resolve ou empurra: taxa de transbordo.

**Por que promove mesmo com evidência fraca:** o que ameaça não é o case, é a estrutura — Blip como
distribuição e Tagme como base instalada ocupando a camada conversacional de restaurante no Brasil.
E das capacidades que eles anunciam, **uma só o repo não tem**: transbordo humano. `handoff` existe
no subsistema de prospecção (`api/cron/prospect-handoff-digest.js`) e tem **zero ocorrências** em
`api/_services/whatsapp/` e `api/_lib/channels/`. Hoje a conversa do hóspede morre num "posso
verificar isso e te respondo".

**Hipótese:** se o canal de hóspede ganhar transbordo humano explícito (pausa da IA + notificação ao
host + retomada), então a conversa que hoje morre na frase de esquiva passa a terminar com resposta
humana.

**Spike:** tool `handoff_to_human` em `api/_services/whatsapp/reservation-tools.js` + estado de pausa
por sessão em `api/_lib/whatsapp-sessions.js`, com o message-processor pulando a chamada de LLM
enquanto pausado e avisando o host pelo caminho que já existe (`api/_lib/whatsapp-sender.js`). Rodar
contra 20 transcrições reais e contar quantas deveriam ter escalado. **Caixa de tempo: 1 dia.**

**Medir:** sucesso = em ≥15 das 20 transcrições o gatilho dispara exatamente onde o prompt hoje emite
a esquiva, com **zero falso-positivo** em 20.

**Parar se:** qualquer falso-positivo — transbordo mal calibrado transforma automação em plantão
humano e vale menos que a esquiva atual.

**Toca:** `api/_services/whatsapp/reservation-tools.js`, `api/_lib/whatsapp-sessions.js`,
`api/_lib/channels/message-processor.js`, `api/_services/whatsapp/conversation.js`,
`api/_lib/whatsapp-sender.js`
**Status:** **mecanismo construído e DESLIGADO (2026-09-01); a calibração ficou bloqueada por
credencial.**

**O que foi feito.** `api/_services/whatsapp/handoff.js` + a fiação em três pontos (tool no
`executeTool`, exposição condicional em `conversation.js`, portão no `message-processor.js`) +
migration `20260901_whatsapp_handoff.sql`. 20 testes.

**Três propriedades valem mais que o recurso, e cada uma tem teste:**
1. **A pausa expira** (30 min). Pausa sem prazo é pior que a esquiva: se o host estiver servindo
   mesa e não vir o aviso, o cliente fala sozinho para sempre. `isPaused` compara com o relógio a
   cada leitura, então a retomada não depende de nenhum cron existir.
2. **Falha ao avisar o host desfaz a pausa.** IA calada + host que não sabe de nada é o pior estado
   possível. Só `manager_phone` com `manager_whatsapp_verified = true` conta — avisar número não
   verificado é o mesmo que não avisar, mas com a IA muda.
3. **Nasce desligado por restaurante.** É o `parar se` deste spike aplicado a si mesmo: sem medir
   falso-positivo não dá para ligar.

**Buraco achado durante a construção, que nenhum teste anterior pegaria:** o cache de sessão em
memória vive 60 s. Sem invalidar na pausa, a mensagem seguinte num Lambda quente leria a sessão
pré-pausa e **a IA responderia por cima do humano, logo depois de dizer que ia chamar alguém**.
`_invalidateCachedSession` passou a ser exportado só por causa disso.

**Sabotagem:** seis mutações, seis quebras — TTL infinito, flag aceitando truthy, remoção da metade
negativa da descrição da tool, tool exposta ignorando o flag, remoção do portão, e não desfazer a
pausa quando o aviso falha. Suíte: 256 arquivos / 3911 testes.

**O que ficou de fora, e por quê.** O experimento do spike — rodar contra 20 transcrições reais e
contar acertos e falsos-positivos — precisa de `SUPABASE_SERVICE_ROLE_KEY` e `OPENROUTER_API_KEY`,
que não existem no ambiente onde isto foi construído. **Inventar 20 conversas e medir contra elas
mediria a minha imaginação, não o produto.** O arnês está pronto, é só leitura, e carrega os
critérios escritos antes de rodar:

```
SUPABASE_URL=… SUPABASE_SERVICE_ROLE_KEY=… OPENROUTER_API_KEY=… \
  node scripts/calibrate-whatsapp-handoff.js
```

Ele rotula as conversas pela própria frase de esquiva do system prompt (`conversation.js:244`), não
por julgamento meu, e sai com código 1 em qualquer falso-positivo. **Enquanto ele não rodar verde,
`whatsapp_handoff_enabled` fica false em todo restaurante** — o que é o estado em que este PR
entrega.

**Decisão de posicionamento pendente, separada do spike:** ver o bloco em `INTEL.md` — a `bets[0]`
reescrita em 2026-09-01 precisa de ressalva, e há a pergunta de entrar como substituto ou como
leitor de Tagme (`VALID_SOURCES` em `api/external-booking-webhook.js` não inclui `tagme`).

**Sinal de mercado, 2026-10-26 — alguém pequeno já lançou em produção o que está desligado aqui.**
A FLÆ Robotics (startup tcheca, seed de ~€1M, Purple Ventures + Garage Angels, anunciado 13/10)
roda o "BE-A": triagem de mensagens de hóspede de hotel por WhatsApp/voz/e-mail/web, com
roteamento automático pra equipe certa e ações diretas (consultar disponibilidade, reservar). Em
mais de 60 hotéis (RU/Alemanha/Tcheca), jul-ago/2026: ~265 mil interações, >3.400 reservas
concluídas **sem intervenção humana** — números autodeclarados, sem auditoria. Fonte:
[The Recursive, 13/10](https://www.therecursive.com/czech-startup-flae-robotics-raises-eur1m-to-scale-its-ai-hotel-agent-be-a.md).
Não resolve a credencial que trava o spike (`SUPABASE_SERVICE_ROLE_KEY`/`OPENROUTER_API_KEY`
continuam ausentes neste ambiente), mas é evidência de que o mecanismo que o Seatable já construiu
e manteve `whatsapp_handoff_enabled = false` por falta de calibração já roda em produção, em escala
pequena, num vertical adjacente — reforça a urgência de obter a credencial e rodar
`scripts/calibrate-whatsapp-handoff.js`, não muda o spike em si.

---

### elevenlabs-payload-snapshot — Travar o payload de criação do agente
**Origem:** INTEL 2026-09-01 · **Veredito:** PROTOTIPAR 12/15 (P3 A3 D2 E2 L2)
**Fonte:** [ElevenLabs Changelog, 24/ago](https://elevenlabs.io/docs/changelog/2026/8/24)

**O mecanismo:** em 24/08 a ElevenLabs virou dois defaults do widget do agente —
`mic_muting_enabled` e `transcript_enabled` — de `false` para `true`. O
`platform_settings.widget_config` montado em `api/_services/elevenlabsAgentService.js:891-896`
escreve apenas `avatar_url` e `title`: os dois campos que mudaram são **herdados**, nunca escritos.
Todo agente criado a partir de agora nasce diferente sem que uma linha do código tenha mudado.

**O estrago desta vez é pequeno; o modo de falha não é.** A superfície afetada é o widget embarcado,
usado só em `client/src/components/demo/DemoVoiceAgent.tsx` (a demo pública) — o telefone real não
passa por widget. Mas isto é a materialização exata de um `known_gap` já escrito: *"não há snapshot
do payload de criação do agente ElevenLabs em nenhum teste — mudança de default vinda do fornecedor
não seria travada por nada"*. Confirmado: dos cinco testes de ElevenLabs, só
`api/__tests__/elevenlabs-tool-cleanup.test.js` chega perto, e ele afirma apenas o formato de
`tool_ids` para provar que `deleteAgent` acha o que `createAgent` criou.

**Hipótese:** se o payload de `agents/create` for travado por snapshot e passar a setar
`mic_muting_enabled`/`transcript_enabled` explicitamente, então qualquer mudança futura de default
do fornecedor quebra o CI em vez de vazar em silêncio para o agente de todo restaurante novo.

**Spike:** `api/__tests__/elevenlabs-agent-create-payload.test.js` — mockar fetch, chamar
`createAgent` com um restaurante fixo e comparar o body inteiro do POST contra snapshot inline,
cobrindo `conversation_config.agent.prompt` (llm, `tool_ids`), `tts.model_id` por idioma,
`conversation.turn_timeout`, `client_events`, `asr` e `platform_settings.widget_config`. Depois
setar os dois campos explicitamente e verificar via `GET /agents/{id}` se o default novo se aplicou
**retroativamente** a agente já existente — a doc não diz, e é isso que decide o tamanho do estrago.
**Caixa de tempo: 4h.**

**Medir:** sucesso = o teste passa e mutar qualquer campo do `widget_config` ou do
`conversation_config` o faz falhar; mais a resposta binária registrada sobre retroatividade.

**Parar se:** o `GET` mostrar que agentes existentes preservaram os defaults antigos **e** a decisão
de produto for aceitar mute/transcript ligados na demo — nesse caso entra só o snapshot, sem tocar
no payload.

**Toca:** `api/_services/elevenlabsAgentService.js`, `api/__tests__/` (arquivo novo),
`client/src/components/demo/DemoVoiceAgent.tsx`
**Status:** **fechado (2026-09-01) na metade que dependia só de código; a metade da
retroatividade ficou bloqueada por credencial.**

**O que foi feito.** `api/__tests__/elevenlabs-agent-create-payload.test.js` (5 testes) trava o
corpo do POST `/agents/create`, e o `widget_config` passou a enviar `mic_muting_enabled` e
`transcript_enabled` **explicitamente** — com os valores do comportamento em que o produto foi
construído (`false`/`false`), não com o default novo do fornecedor. Um dos testes usa lista fechada
de chaves, então acrescentar campo ao `widget_config` obriga a atualizar o teste, que é o ponto em
que alguém para e decide se o valor é o desejado.

**Critério de sucesso atingido.** Seis mutações, seis quebras, cada uma no guarda correspondente:
`turn_timeout`, `llm`, remoção de `transcript_enabled`, `asr.quality`, remoção de um `client_event`
e campo novo no `widget_config`. Suíte completa: 255 arquivos / 3891 testes passando.

**Erro no caminho, que vale registrar:** o primeiro mock respondia a `/tools/create`; o endpoint
real é `/tools`. `createAgent` abortava em `toolIds.length === 0` e os cinco testes falhavam com
"POST /agents/create não foi chamado" — sintoma que parecia bug do teste e era do mock.

**O que ficou de fora, e por quê.** A pergunta *"a mudança de 24/08 foi retroativa aos agentes já
criados?"* precisa de `ELEVENLABS_API_KEY`, que não existe neste ambiente. Ela decide o tamanho do
estrago: se foi retroativa, todo restaurante com agente teve o widget alterado sem aviso; se não
foi, só os novos nasciam diferentes — e esse caso já está fechado. A sonda está pronta e é só
leitura: `ELEVENLABS_API_KEY=xxx node scripts/probe-elevenlabs-widget-defaults.js` (sem argumento
descobre os agentes pelo Supabase). **Só um agente criado antes de 24/08 responde**, e a sonda diz
INCONCLUSIVO se a amostra não tiver nenhum.

**Decisão de produto separada, deixada para o Stefano:** ligar `transcript_enabled` na demo pública
pode ser desejável — ver a transcrição prova que a IA entendeu. Isso é escolha de produto, não
default de fornecedor, e agora é uma linha para trocar em vez de um campo herdado.

---

### twilio-bulk-lembretes — Lembretes e campanhas de WhatsApp em lote
**Origem:** INTEL 2026-08-31 · **Veredito:** PROTOTIPAR 11/15 (P3 A2 D2 E2 L2)
**Fonte:** [Twilio Changelog, 14/ago](https://www.twilio.com/en-us/changelog/bulk-messaging-supports-whatsapp-content-templates) · [Twilio Docs](https://www.twilio.com/docs/bulk-messaging)

**O mecanismo:** a Bulk Messaging API do Twilio (Public Beta, sem SLA) agora aceita Content
Templates de WhatsApp num único request endereçando até 10.000 destinatários (até 1 milhão via
grupos de destinatário armazenados), com variáveis por destinatário e fallback configurável por
prioridade de canal (ex.: WhatsApp→SMS). Mesma forma de request da Messaging API padrão, só que o
lote inteiro sai numa chamada em vez de uma REST call por destinatário.

**Por que dói mesmo assim:** o repo já reimplementa isso na mão, dois caminhos diferentes, nenhum
checando a preferência real do restaurante:
- `api/_crons/send-reminders.js` (moveu de `api/cron/` no #135, 09/09) — loop sequencial via
  Twilio, uma chamada Twilio + 500ms de espera por destinatário.
- `api/_services/campaignService.js` — importa `sendTemplateMessage` de
  `api/_lib/whatsapp-sender.js`, que é **Meta-only**, sem checar `whatsapp_provider` do
  restaurante.

**Achado colateral do spike de leitura, fora do mecanismo do Twilio Bulk:** lembretes de reserva
saem sempre por Twilio (hardcoded) e campanhas de retenção sempre por Meta (hardcoded) — nenhum dos
dois lê a preferência `whatsapp_provider` configurada pelo restaurante antes de decidir o canal.
Um restaurante configurado para WAHA ou só-Meta pode estar recebendo lembrete por um provedor que
nem tem credencial ativa. Isto é bug de roteamento independente do valor do Twilio Bulk — vale
issue própria, não é parte do spike abaixo.

**Hipótese:** se o loop sequencial de `send-reminders.js` for trocado por uma única chamada à Bulk
Messaging API com até 10 destinatários personalizados, o tempo total do lote cai de
N×(request+500ms) para uma chamada, sem perda de entregabilidade.

**Spike (1 dia):** script isolado no scratchpad chamando o endpoint REST/SDK de Bulk Messaging do
Twilio contra 5-10 números sandbox, replicando o `contentSid` + variáveis (nome, restaurante,
horário, pax) hoje usados em `sendTemplateMessage` de `api/_crons/send-reminders.js`; comparar latência total,
taxa de sucesso, e se o fallback WhatsApp→SMS funciona quando o número não tem WhatsApp ativo.

**Medir:** latência do lote cai para menos de 5s (vs. N×~1s do loop atual) e taxa de erro igual ou
menor que o loop sequencial atual, com IDs de mensagem individuais retornados para manter o
rastreio por reserva.

**Parar se:** a API exigir Messaging Service SID/configuração de conta que o plano Twilio atual não
tem, ou o SDK `twilio` `^5.10.3` instalado não expuser o endpoint sem chamada REST manual instável
— não vale trocar um cron de produção (lembretes de reserva) por uma dependência Public Beta sem
SLA.

**Toca:** `api/_crons/send-reminders.js`, `api/_services/campaignService.js`, `api/_lib/whatsapp-sender.js`, `api/_lib/whatsapp/message-sender.js`, `api/_lib/channels/twilio-adapter.js`
**Status:** aberto

---

### ucp-catalogo-legivel — Tornar o restaurante legível por agente
**Origem:** INTEL 2026-08-24 · **Veredito:** PROTOTIPAR 11/15 (P2 A2 D3 E1 L3)
**Fonte:** [blog do Google, 06/ago](https://blog.google/products-and-platforms/products/maps/order-food-in-ask-maps/) · [PYMNTS](https://www.pymnts.com/news/artificial-intelligence/2026/square-and-google-let-restaurants-offer-conversational-ai-ordering/) · [PPC Land](https://ppc.land/google-maps-gains-food-ordering-through-square-and-toast/)

**O mecanismo:** o Ask Maps resolve restrição em linguagem natural e adiciona o prato ao
carrinho, roteando o pedido pelo **POS** — Square e Toast no lançamento — e não por
agregador. Do lado do comerciante o trabalho é zero: seller Square com Google Business
Profile entra automaticamente, com cardápio, horário e local sincronizando do Dashboard,
*"with no added setup, contracts, or fees necessary"*. O Google enquadra como
co-desenvolvimento de um "Universal Commerce Protocol for Food", variante do UCP que já
existe publicamente desde jan/2026 — spec no GitHub sob Apache-2.0, integração por um
JSON público em `/.well-known/ucp`.

**Correção de premissa:** o pedido é **só nos EUA**. Os "150+ países" são do Ask Maps em
geral; o blog diz literalmente que o pedido está "rolling out now in the U.S.". Não há
prazo para o Brasil em nenhuma das três fontes.

**Por que dói mesmo assim:** é a `bets[0]` acontecendo — *"quem só atende telefone vira
commodity quando o POS embutir voz"*. A defesa registrada no `STATE.md` seria estar dentro
do POS, e o Google acabou de distribuir essa voz de graça exatamente pelos dois provedores
que estão no `CHECK` de `pos_provider`. E nenhuma fonte diz quem fica com o dado do
cliente do pedido feito pelo agente, o que põe a `bets[1]` em risco não medido.

**Hipótese:** se o Seatable persistir o catálogo do Square que **já busca e descarta**, e
publicar o restaurante como dado legível por agente, um cliente vira endereçável sem
depender de POS americano — e isso é observável em consulta de nível de prato.

**Spike (1 dia), um restaurante piloto:**
1. Trocar o descarte em `handleCatalogSync` de `api/square.js` por gravação numa tabela
   `menu_items` — hoje ele filtra `foodItems` e grava só a contagem em `pos_connections`.
2. Adicionar `restaurantSchema`/`menuSchema` em `api/_lib/seo-schema.js` (hoje só emite
   `SoftwareApplication`, `FAQPage` e `Article` — nenhum `Restaurant`, `Menu` ou
   `OrderAction`) e emitir na página servida por `api/seo/city-cuisine.js`.
3. Publicar um `/.well-known/ucp` mínimo declarando só descoberta, sem checkout.
4. Consultar Ask Maps e Gemini com 5 formulações de um prato que só essa casa serve.

**Medir:** ≥90% dos objetos ITEM do Square persistidos (hoje é **0%**) e o restaurante
retornado em ≥3 das 5 formulações.

**Parar se:** `/.well-known/ucp` exigir aprovação de Merchant Center ou entidade nos EUA,
ou se 0 das 5 consultas surfar a casa dentro do timebox. Aí não é jogada de POS — vira
item de SEO comum e volta pra fila de `api/seo/`, sem tocar a camada de POS.

**Toca:** `api/square.js`, `api/_lib/seo-schema.js`, `api/seo/city-cuisine.js`, `database/migrations/20260126_pos_and_revenue.sql`, `supabase/migrations/20260412_pos_connections.sql`
**Status:** aberto

---

### saipos-portao — Descobrir se a rota de POS brasileiro ainda existe
**Origem:** INTEL 2026-08-24 · **Veredito:** PROTOTIPAR 12/15 (P3 A2 D3 E1 L3)
**Fonte:** [institucional do iFood](https://institucional.ifood.com.br/restaurantes/ifood-investe-em-empresas/) · [Bloomberg Línea, 29/abr](https://www.bloomberglinea.com.br/tech/do-delivery-ao-salao-do-restaurante-ifood-adquire-100-da-startup-de-reservas-get-in/)

**O mecanismo:** em 29/04/2026 o iFood comprou 100% da Get In (reservas + gestão de fila)
e lançou o "iFood para Comer Fora", pondo reserva, check-in, desconto e cashback de salão
dentro do app de delivery, com piloto em Campinas e Curitiba. A Get In é a ponta de
aquisição de demanda de um stack montado por baixo: a página institucional do próprio
iFood confirma **Saipos, OPDV e 3S Checkout** como investidas, ao lado da Anota AI, do
iFood Pago e do quiosque iFood Salão.

**Correção de premissa:** Saipos/OPDV/3S foram anunciadas em **abril de 2025**, um ano
antes da Get In. Não é o mesmo pacote — é a mesma tese em duas ondas: primeiro o PDV,
depois a demanda.

**Por que dói:** a Saipos é um dos três POS de SP nomeados no `known_gaps` como não
integrado. Se o iFood é dono, a pergunta de integração deixa de ser técnica e vira
política. E o próprio `.claude/plans/2026-07-27-teardown-integracoes/README.md` já
classifica a Get In como **concorrente** do Seatable.

**Hipótese:** se o iFood fechou o portão de parceiro da Saipos a terceiros que competem em
reserva e salão, o credenciamento da Order API — hoje documentado como 5 dias úteis, token
em 1 — não conclui, ou o sandbox não libera. Aí a rota Saipos está **morta**, não pendente.

**Spike (4h de trabalho ativo + janela de espera de 5 dias úteis):** submeter
credenciamento de parceiro na Saipos Order API como Seatable, declarando o caso de uso
real (ler mesa e comanda para reserva e service completion). Em paralelo, reexecutar a
sondagem que o teardown já documentou contra o sandbox com as credenciais atuais, para
separar "nunca funcionou" de "parou de funcionar".

**Medir:** binário. Token emitido e sandbox respondendo array de mesa em ≤5 dias úteis =
rota viva, e aí vale estender o `CHECK` de `pos_provider` para incluir `saipos`. Sem
resposta, recusa, ou exigência de aprovação comercial do iFood = rota morta.

**Parar se:** o credenciamento exigir contrato ou aprovação do iFood — parar imediatamente
e **não** estender o enum. A decisão vira escolher entre Cielo LIO e Abrahão como rota
genérica, e isso é chamada do Stefano, não spike. Parar também se passar de 4h de trabalho
ativo: o valor aqui é o sinal de portão aberto ou fechado, não a integração.

**Toca:** `database/migrations/20260126_pos_and_revenue.sql`, `api/pos/reservations.js`, `api/pos/table-status.js`, `api/check-availability.js`, `.claude/plans/2026-07-27-teardown-integracoes/README.md`
**Status:** **FECHADO em 2026-08-25 — rota VIVA, confirmada contra o sandbox**

#### Veredito: rota viva

O Stefano credenciou; a sonda rodou. Critério binário do spike **atingido**:
token emitido e `sale-status-by-table-or-pad` devolvendo array com HTTP 200 em 4/4
chamadas contra a loja de teste (arrays vazios = mesas livres, que é sucesso).
`CHECK` de `pos_provider` estendido para aceitar `saipos` em
`database/migrations/20260825_pos_provider_saipos.sql` — até então o enum era
inteiramente americano, e nenhum dos provedores operava em São Paulo.

#### A rota de autenticação que a Saipos não documenta

O maior custo do spike não foi o portão, foi descobrir como autenticar. **A primeira
versão da sonda estava errada**: assumia que a chave do painel era um token estático de
API. Não é. O fluxo real:

```
POST /auth   { "idPartner": "<Id Partner>", "secret": "<chave do painel>" }
  → 200 { "token": "<JWT>" }, válido 48h
depois:  Authorization: <JWT>      (cru, SEM prefixo Bearer)
```

Três armadilhas, cada uma capaz de fazer alguém concluir "rota morta" numa rota viva:

1. **A doc cita a rota mas nunca diz qual é.** `criar-pedido` manda "informe o token
   gerado na rota de autenticação"; nenhuma página do portal documenta `/auth`. Achada
   varrendo caminhos prováveis — só ela responde algo diferente de 404.
2. **camelCase importa.** `id_partner` em snake_case devolve 400 com a **mesma
   mensagem** que credencial inválida (`"Id do parceiro ou secret inválidos!"`). É
   fácil culpar a credencial quando o erro é a grafia.
3. **O 401 da consulta não distingue nada.** Sem mandar auth alguma, a resposta é
   idêntica à de token errado — mesmo `errorCode 901`, mesma mensagem. O 401 só diz
   "não autenticado", nunca por quê.

Também confirmado pelo painel: **não existe host de sandbox separado.** A "URL base p/
requisições" é `https://order-api.saipos.com` mesmo, produção e teste no mesmo host,
separados pela loja. Eu tinha suspeitado de host errado — era hipótese falsa.

#### O que fica

`scripts/probe-saipos-sandbox.js` faz o fluxo inteiro e distingue falha de auth de
falha de consulta. Roda com `SAIPOS_ID_PARTNER` + `SAIPOS_SECRET`. Verificada nos três
caminhos: sem credencial, credencial errada, credencial real.

**Atualização de 2026-08-31 — o próximo trabalho já saiu:** `api/_lib/pos/saipos-adapter.js`
foi escrito e testado (PR #69), cobrindo as três armadilhas documentadas acima (auth em
camelCase, array vazio como sucesso, 404/946 como estado vazio). `pos_provider` já aceita
`saipos` desde a migration citada abaixo. A ressalva sobre o `close-sale` continua valendo
tal como escrita — o adaptador só lê, por decisão registrada no cabeçalho do próprio arquivo,
não por limitação pendente.

#### Resultado do spike

**Primeiro achado: metade do spike não podia rodar como escrita.** A instrução era
"reexecutar a sondagem contra o sandbox com as credenciais atuais". **Não existem
credenciais atuais.** Não há `SAIPOS_*` no `.env.example`, não há adaptador, e
`git log --all -S"saipos" -- api/*` devolve um único commit — o `137baf3`, que é o regex
de autoresponder da prospecção detectando link `saipos.com` como resposta de robô.
Nenhum arquivo Saipos jamais existiu no histórico.

**Correção de registro:** `.claude/plans/2026-07-27-conclusoes-produto/README.md` afirma
que "o adaptador Saipos que já está escrito serve pra *ler* a mesa". Isso está **errado**
— ou descreve trabalho feito fora do repo e nunca commitado. O `known_gaps` do
`intel.config.json` ("Saipos tem zero ocorrências em código") é que está certo. Quem for
retomar isto começa do zero, não de um adaptador pronto.

**Segundo achado: nenhuma das condições de "parar se" aparece em fonte pública.** A
condição era parar se o credenciamento exigisse contrato ou aprovação do iFood. Conferido
em quatro páginas da doc oficial, todas públicas e sem login:

| O que se procurou | O que se achou |
|---|---|
| Aprovação do iFood | **Nenhuma menção ao iFood em nenhuma página** |
| Exigência de contrato comercial | Nenhuma |
| Exclusão de concorrente / aprovação de modelo de negócio | Nenhuma — os [critérios de homologação](https://saipos-docs-order-api.readme.io/reference/criterios-de-homologacao.md) são **puramente técnicos**: validam os fluxos de Delivery, Ficha, Mesa, Mesa com Comanda e Balcão |
| Credenciamento self-serve | Sim — formulário em `developer.saipos.com`, e a doc diz que "o sistema fornece automaticamente as credenciais" (chave pública, loja de teste, Store ID, IDPartner) |
| Endpoints de mesa ainda documentados | Sim, os quatro: consultar por mesa ou comanda, consultar status de comanda, solicitar fechamento de mesa, transferência de pedido de mesa |
| Mudança de política desde as aquisições | Nenhuma. O [changelog](https://saipos-docs-order-api.readme.io/reference/changelog.md) tem entradas de 30/01/2026 e 02/07/2026, ambas técnicas (campo de e-mail, código de erro 950 de contingência) — API viva e mantida **depois** da compra da Saipos (abr/2025) e da Get In (abr/2026) |

**Leitura:** a hipótese do spike era que o iFood teria fechado o portão a terceiros que
competem em reserva e salão. **Nada em fonte pública sustenta isso.** A rota parece viva,
e a doc de mesa/comanda continua sendo exatamente o que serve ao caso de uso (ler mesa e
comanda para reserva e service completion).

**O que falta, e por que parei aqui:** o teste decisivo é submeter o credenciamento — e
isso não é leitura, é **cadastrar o Seatable como parceiro de uma empresa do iFood,
declarando o caso de uso real**. O `.claude/plans/2026-07-27-teardown-integracoes/README.md`
classifica a Get In, também do iFood, como concorrente direto. Registrar-se revela intenção
de produto ao dono do concorrente, e isso é chamada comercial do Stefano, não passo de
spike. O sinal técnico já foi colhido: **o portão está aberto até onde se vê de fora.**

**Decisão do Stefano em 2026-08-25:** ele faz o cadastro (é ato comercial em nome da
empresa, com aceite de termos); a parte técnica fica comigo.

**A sonda já está escrita e esperando credencial:** `scripts/probe-saipos-sandbox.js`.
Roda com `SAIPOS_API_KEY=xxx node scripts/probe-saipos-sandbox.js` e responde a pergunta
binária do spike. Detalhes que ela já embute, para ninguém redescobrir:

- **Endpoint:** `GET https://order-api.saipos.com/sale-status-by-table-or-pad`
- **Colchetes literais:** `?table=[5]`, um valor por chamada. A query é montada à mão
  porque `encodeURIComponent` viraria `%5B5%5D` e o endpoint não aceita. Coberto por
  asserção no próprio script.
- **Sucesso é array no topo**, e `[]` **é sucesso** — significa mesa livre, não falha.
  Confundir isso é o jeito mais fácil de ler "rota morta" numa rota viva.
- **Dois modos de auth:** a doc oferece header `Authorization` *e* query `api_key`, sem
  dizer qual vale no sandbox. A sonda tenta os dois e relata qual funcionou.
- **Somente leitura, de propósito:** `solicitar-fechamento-mesa` **não** é chamado —
  ele muda estado, pintando a mesa de laranja para o garçom. Sondar não pode disparar
  isso, nem em loja de teste.
- **HTTP 950** é modo de contingência da Saipos (GET bloqueado), não recusa de
  credencial — a sonda distingue os dois no veredito.

Se a sonda devolver array: estender o `CHECK` de `pos_provider` para incluir `saipos` e
escrever o adaptador **do zero** (não existe nenhum — ver o primeiro achado acima).

**Ressalva que sobrevive ao spike, e que muda o valor da rota:** mesmo com o portão aberto,
o `close-sale` da Saipos **não registra pagamento** — ele pinta a mesa de laranja avisando
o garçom que o cliente pediu a conta. O body aceita só `order_id` e `cod_store`. A rota
serve para **ler** mesa e comanda, não para fechar a conta. Se o argumento de venda for
"fechamos o loop pelo POS", isso vira promessa quebrada na implantação.

---

### identidade-reserva-externa — A reserva que chega sem telefone
**Origem:** INTEL 2026-08-24 · **Veredito:** PROTOTIPAR 11/15 (P3 A2 D2 E1 L3)
**Fonte:** [Yelp no ChatGPT, 10/ago](https://blog.yelp.com/news/yelp-chatgpt-integration/) · [Yelp Host, 28/jul](https://blog.yelp.com/news/yelp-host-voice-ai-adds-opentable-reservations-and-takeout-ordering-for-restaurants/)

**O mecanismo:** o Yelp expôs Reservations e Waitlist dentro do ChatGPT (EUA e Canadá) —
o comensal confirma mesa sem sair do chat e o restaurante recebe a reserva **já fechada,
sem ter tocado no comensal**. Em paralelo, o Yelp Host escreve reserva direto no OpenTable
em tempo real, recebe takeout empurrando para Toast/Square/Clover, ganhou 16 idiomas
incluindo português, e tem preço publicado: **US$ 249/mês**, ou US$ 199 para cliente do
Guest Manager. É a única âncora pública de preço de atendente de voz de restaurante que
apareceu nesta varredura.

**Por que dói:** todo o CRM deste repo é chaveado por **telefone** —
`api/_services/guestMemory.js` diz literalmente *"customer_id (which IS the phone
number)"*, e `service-completion-core.js`, `guest-profile.js` e `ltv.js` seguem a mesma
chave. Mas `api/external-booking-webhook.js` já aceita `source` `'yelp'` e `'opentable'` e
grava `customer_phone || null`. A `bets[1]` — *"o dado do cliente é o ativo"* — hoje está
protegida por um **campo opcional**, não por identidade resolvida.

**Hipótese:** se uma reserva externa chegar sem `customer_phone`, o loop de dado falha em
100% dos pontos: `guest-profile.js`, `ltv.js` e `getGuestMemories` retornam vazio e nenhuma
linha de `customer_ltv` é criada.

**Spike (4h):** injetar 20 reservas sintéticas com `source='yelp'`/`'opentable'` — 10 com
telefone, 10 só com e-mail. Rodar até `service-completion-core.js` e consultar os três
pontos de leitura. Depois implementar resolução por e-mail como chave secundária no webhook
e no upsert de `customer_ltv`, e repetir. Documentar de passagem que
`api/external-booking-webhook.js` e `api/google-booking/server.js` estão roteados no
`vercel.json` mas **ausentes** do `docs/openapi.yaml`.

**Medir:** antes, nº de reservas email-only que reconciliam num perfil (esperado 0/10).
Depois, ≥9/10 reconciliam na mesma linha de `customer_ltv` sem duplicata, e 0 falsos merges
no lote com telefone.

**Parar se:** a inspeção do payload real de plataforma externa mostrar que nem telefone nem
e-mail chegam, só um ID opaco. Aí o problema deixa de ser resolução de identidade e vira
decisão comercial de não integrar, que é do Stefano.

**Toca:** `api/external-booking-webhook.js`, `api/google-booking/server.js`, `api/_lib/pos/service-completion-core.js`, `api/guest-profile.js`, `api/ltv.js`, `api/_services/guestMemory.js`, `docs/openapi.yaml`
**Status:** aberto

---

### tool-evento-privado — A conversa de evento que fecha com pagamento
**Origem:** INTEL 2026-08-24 · **Veredito:** PROTOTIPAR 11/15 (P3 A2 D2 E1 L3)
**Fonte:** [anúncio de Série A da Hostie](https://hostie.ai/blogs/hostie-news-seriesa) · [Restaurant Technology News](https://restauranttechnologynews.com/2026/07/hostie-raises-12-million-to-expand-its-ai-powered-virtual-concierge-for-restaurant-guest-communication/)

**O mecanismo:** a Hostie levantou US$ 12 mi (Obvious Ventures, US$ 16 mi totais) para uma
camada de comunicação que atende telefone, SMS, e-mail, Instagram e Google Maps num inbox
único e **roteia a intenção para sistemas de terceiros** — reserva vai para
OpenTable/Resy/Tock/SevenRooms, pedido para Olo/Stream, evento privado para
Tripleseat/Perfect Venue. Preço fixo por unidade: US$ 199 / 399 / 599. Conselheiros são
ex-CEO e ex-SVP do OpenTable.

**Onde eles param, e o Seatable não precisa parar:** em nenhuma das quatro páginas abertas
há pagamento, depósito, ingresso, fechamento de conta ou CRM próprio — o produto termina no
handoff. Os **50 mil private event inquiries** que eles citam são a categoria mais cara por
conversa que aparece no material, e eles apenas encaminham.

**O que já existe aqui:** `api/events.js`, `api/event-checkout.js` com PaymentIntent
funcionando, `api/event-refund.js` e `api/event-public.js`. E
`api/_voice-server/tool-handler.js` expõe **8 tools, todas de reserva** — zero de evento,
zero de takeout. O backend pago está pronto e o agente não sabe que ele existe.

**Hipótese:** se o agente ganhar uma tool de consulta de evento privado que leia
`api/events.js` e devolva link de `api/event-checkout.js` pelo WhatsApp, a conversa de
evento fecha **dentro** do Seatable com pagamento — capacidade que a Hostie explicitamente
não tem.

**Spike (6h):** adicionar duas tools em `api/_lib/tool-handlers.js` e o roteamento
correspondente no `switch` de `executeToolCall` em `api/_voice-server/tool-handler.js` e em
`api/_lib/channels/message-processor.js`: `list_events(restaurant_id, date_range)` lendo
`restaurant.events`, e `send_event_link(event_id, phone)` disparando o link público pelo
adapter de WhatsApp. Testar com 10 diálogos gravados de consulta de evento (grupo de 12,
aniversário, corporativo) contra um restaurante de teste com 3 eventos cadastrados.

**Medir:** 8 dos 10 diálogos terminam com o link certo enviado e um `event_booking` em
`payment_status: 'pending'` criado. **Zero vazamento cross-tenant no `restaurant_id`** — o
repo já teve três incidentes desse tipo (`ac17be4d`, `bb4a57c3`, `bb7f132e`).

**Parar se:** a tool exigir mudar o schema de `restaurant.events`, ou se o agente confundir
evento com reserva comum em mais de 2 dos 10 diálogos. Aí o caminho vira formulário no link
do menu, não tool do agente.

**Toca:** `api/_lib/tool-handlers.js`, `api/_voice-server/tool-handler.js`, `api/_lib/channels/message-processor.js`, `api/events.js`, `api/event-checkout.js`, `api/event-public.js`
**Status:** aberto
