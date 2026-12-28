# Intel — Seatable

> Atualizado por `/intel`. Config em `intel.config.json`, rubrica em
> `.claude/skills/intel/references/rubric.md`.
>
> **Nota da primeira passada (2026-08-22):** rodada sem acesso ao repositório,
> então a trava "nomear arquivo real do repo" está ativa e nada passou de
> DISCUTIR. Semana pesada em concorrente e leve em técnica — isso naturalmente
> produz mais DISCUTIR e menos PROTOTIPAR, porque notícia de mercado vira
> decisão de posicionamento, não experimento.

## Em aberto — precisa de decisão do Stefano

### [DISCUTIR 10/15] O iFood lança seu próprio Manager AI, grátis, pelo WhatsApp
**Data:** 2026-12-28 (lançamento 2026-09-17, iFood Move) · **Fonte:** [Canaltech](https://canaltech.com.br/apps/ifood-lanca-ia-que-ajuda-restaurantes-a-vender-mais-e-envia-relatorios-pelo-whatsapp) · [Gironews](https://gironews.com/food-service/ifood-lanca-toqan-ia-para-gestao-de-restaurantes/) (403, não lido de primeira mão) · **Eixos:** P3 A1 D2 E1 L3

**O que é:** o iFood lançou "Toqan", IA conversacional de gestão (parceria Prosus) que lê o histórico de pedidos dentro do Portal do Parceiro, responde pergunta em linguagem natural sobre vendas/cancelamentos/desempenho e agenda relatórios recorrentes ("vendas de ontem") que continuam a conversa pelo WhatsApp, comparando com mês anterior ou dias típicos. Piloto com 3.800+ restaurantes antes do lançamento público (iFood Move, 17/09); grátis no primeiro estágio para qualquer conta iFood, mesmo quem vende em concorrentes, com plano declarado (sem data) de abrir a restaurantes fora do iFood e, "nos próximos meses", conectar a APIs de PDV. Nenhuma fonte aberta descreve ação de escrita — é leitura + relatório + resposta conversacional, o mesmo desenho do Manager AI do Seatable.

**Por que toca este projeto:** é a descrição literal do Manager AI (`api/_app/_lib/manager-agent.js`, crons `manager-briefings.js`/`manager-alerts.js`) — IA que lê dado operacional e entrega insight proativo por WhatsApp ao dono — construída pelo maior distribuidor de restaurante do Brasil, de graça, exatamente na lacuna que a `bets[2]` reservava para os concorrentes AMERICANOS ("restaurante independente brasileiro é subatendido pelos players americanos"). O Manager AI hoje é o produto mais caro e mais novo do Seatable (Starter/Growth/Scale, cotas em `api/_app/_services/subscription-limits.js`) e tem só `compare_periods` como tool — pura leitura, igual ao Toqan.

**O que a fonte não prova:** quantos dos 3.800 pilotos seguiram usando depois do piloto; se "abrir para fora do iFood" e "integrar PDV" saem do slide; qualidade das respostas; é cobertura de imprensa, sem post técnico oficial aberto para ler o mecanismo a fundo.

**A pergunta:** o Manager AI cobra R$497–2.997/mês com Manager AI incluído por cota contra um Toqan grátis para qualquer conta iFood — isso muda a tese de preço do Manager AI (deixa de ser diferencial pago, vira commodity defensiva), ou a aposta é que a diferenciação real é a escrita (Manager AI só tem `compare_periods`, leitura) e o caminho é acelerar ações que escrevem — criar reserva, ajustar staffing, disparar campanha — antes que o Toqan v2 faça o mesmo?

---

### [DISCUTIR 9/15] O Banco Central trava o Pix de restaurante à noite e fim de semana — e isso fura um argumento de venda do Racha
**Data:** 2026-12-28 (resolução de 18/12/2026) · **Fonte:** [Atlas Público — Resolução BCB 639/2026](https://atlaspublico.com.br/regulacao/bcb/resolucao-bcb-639-2026) · [BPMoney](https://bpmoney.com.br/economia/bc-limita-uso-de-dinheiro-recebido-a-noite-e-nos-fins-de-semana/) · **Eixos:** P2 A1 D2 E2 L2

**O que é:** a Resolução BCB 639/2026 insere o art. 2º-C na Resolução 142/2021: recursos creditados em conta durante período noturno (20h–6h), fim de semana e feriado ficam indisponíveis acima de R$7 mil (pessoa física) ou R$30 mil (pessoa jurídica não autorizada pelo BC) até as 6h do próximo dia útil, com diligência reforçada nas 2h antes/depois e vedação a fracionamento. A norma não cita Pix por nome — fala em qualquer recurso creditado, independente do meio de pagamento — e um restaurante, por não ser instituição autorizada, cai na faixa de R$30 mil. Vigência obrigatória **01/03/2027**, com adesão antecipada e comunicação ao cliente entre 01/01 e 28/02/2027.

**Por que toca este projeto — e por que não passa de DISCUTIR mesmo com score alto:** o Seatable em si não processa Pix em nenhum fluxo (`grep -rin "pix" api/_app/` confirma: só Stripe Connect/Square como PSP de produto). As únicas ocorrências reais de "pix" no código vivo são texto de venda do Racha — `api/_app/_lib/prospecting/deck-html.js:80-81` e `prospect-product.js:45-46` afirmam "Pix custa menos que crédito e cai no mesmo dia". O Racha (split de conta por Pix) vive em outro repositório — por isso, mesmo que o mecanismo valesse PROTOTIPAR, a `verdict_note` trava este tipo de item em DISCUTIR aqui: falta âncora de implementação local. O que existe de fato são as duas pontas de prospecção/KYC (`racha-proposta.js`, `racha-notify.js`) e a cópia comercial que o claim-linter deixa sair sozinha.

**O que a fonte não prova:** se o volume de Pix que um restaurante recebe numa sexta/sábado à noite de fato ultrapassa R$30 mil na prática — isso não é testado em nenhuma fonte; varia por porte da casa.

**A pergunta:** a partir da janela de adesão antecipada (jan/2027), a frase "Pix cai no mesmo dia" no deck do Racha fica falsa para casas que fecham domingo à noite ou movimentam mais de R$30 mil num sábado — vale qualificar a frase agora ("no mesmo dia útil") antes de 01/03/2027, ou espera-se dado real de volume por restaurante no repo do Racha para saber se o limiar é de fato atingido?

---

### [DISCUTIR 9/15] SevenRooms Voice AI roda sobre ElevenLabs — corrige o Radar de 16/11
**Data:** 2026-12-14 (case 2026-10-29, ficha vendor 2026-07-21) · **Fonte:** [ElevenLabs](https://elevenlabs.io/blog/sevenrooms) · [SevenRooms case](https://sevenrooms.com/tools-resources/success-stories/bella-venezia-voice-ai/) · **Eixos:** P3 A1 D2 E1 L2

**O que é:** a ElevenLabs publica case study próprio ("ElevenAgents powers SevenRooms Voice AI") confirmando que o Voice AI da SevenRooms (DoorDash) roda sobre a plataforma ElevenAgents — o mesmo fornecedor de voz do Seatable. Um case novo (Bella Venezia + Fish House Steak & Grill, 2026-10-29) mede 3.047 chamadas e 937 reservas em 5 meses, número distinto e adicional ao cliente Casper Hospitality (3.800/850) do Radar de 16/11. A alegação agregada — 400k+ chamadas, 600+ restaurantes, +25% em reservas — é autodeclarada pela SevenRooms via blog da ElevenLabs, sem amostra nem metodologia publicada.

**Por que toca este projeto:** a entrada de 2026-11-16 em `seen.jsonl` (REGISTRAR 5/15, nota "não usa ElevenLabs") leu só `sevenrooms.com/platform/VoiceAI/`, que omite o fornecedor por decisão de marketing — ausência de menção foi mal-interpretada como confirmação de arquitetura própria. Corrigido: é ElevenLabs. Isso toca diretamente `api/_app/_services/elevenlabsAgentService.js` e `api/_app/twilio-voice-connect.js` (nossa dependência do mesmo vendor) e reforça com um segundo data point de mercado o `known_gap`/pergunta aberta desde 24/08 sobre o teto de concorrência do workspace ElevenLabs, já promovido a `BACKLOG.md#elevenlabs-queueing` — o maior concorrente de reserva por voz (DoorDash/SevenRooms) satura a mesma infra em escala 100x maior que qualquer cliente nosso.

**O que a fonte não prova:** todos os números de negócio (chamadas, reservas, +25%) são autodeclarados por uma das duas partes comerciais, sem auditoria externa nem benchmark de latência/barge-in.

**A pergunta:** vale abrir contato com a ElevenLabs sobre tier/SLA do nosso workspace agora que sabemos que um comprador do porte do DoorDash também depende da mesma infra em escala nacional, ou isso é prematuro sem termos batido no teto nós mesmos?

**Atualização 2026-12-28 — um terceiro case, mesmo fornecedor, mesma classe de número.** A SevenRooms publicou mais um case (Dinings SW3, Londres, 14/12): £33,6 mil em receita atribuída desde maio, 1.551 ligações das quais 460 viraram pedido de reserva (~30%). Terceiro cliente nomeado depois de Casper Hospitality e Bella Venezia/Fish House, mesma ausência de amostra ou baseline. Não muda a pergunta pendente — mais um ponto na mesma escala que já sustenta o score.

---

### [DISCUTIR 8/15] Twilio lança botões de Pix/Boleto/Payment Link no WhatsApp
**Data:** 2026-12-08 · **Fonte:** [Twilio Changelog](https://www.twilio.com/en-us/changelog/whatsapp-pix-boletos-and-pay-links) · **Eixos:** P2 A1 D2 E1 L2

**O que é:** a partir de 08/12/2026, `twilio/pay` ganhou Boleto e Payment Links, e o tipo de mensagem `whatsapp/card` ganhou ações interativas de Pix, Payment Link e Boleto dentro da própria conversa. A nota não detalha endpoint nem payload; documentação complementar da Meta (Payment Request CTA / Boleto, não citada pelo scout) deixa claro que o comerciante ainda precisa de um PSP próprio que gere o código de Pix/Boleto e confirme o pagamento — Twilio formata o botão na mensagem, não vira acquirer. A documentação da própria Twilio restringe Pix a remetentes no Brasil.

**Por que toca este projeto:** o Seatable cobra depósito de reserva 100% via Stripe Connect com `capture_method: 'manual'` (`api/_app/create-deposit-intent.js`), que por construção exclui Pix — known_gap já registrado. O adapter Twilio do WhatsApp (`api/_app/_lib/channels/twilio-adapter.js`) só envia texto puro hoje, sem suporte a `whatsapp/card`. O botão da Twilio é promissor para a aposta nº1 revisada ("o loop começa num canal que os americanos não têm — o WhatsApp"), mas fica atrás de duas peças que não existem no repo nem na operação: suporte a mensagem interativa no adapter e um PSP brasileiro de Pix conectado atrás do botão. `grep -rin "pix" api/_app/` confirma zero ocorrência fora do deck comercial da Olímpia.

**A pergunta:** vale abrir uma investigação de ~1 dia (sem código) para descobrir quem seria o PSP de Pix por trás do botão da Twilio — e se esse caminho cobre o modelo Stripe Connect do Seatable ou exige trocar de processador — antes de decidir se este é o ataque certo ao known_gap de Pix, ou isso só volta a importar quando o Stefano decidir priorizar adquirência brasileira de verdade (tema que já está em aberto desde o DISCUTIR 8/15 de 2026-09-01 e o REGISTRAR de Stripe+EBANX de 2026-11-02)?

---

### [DISCUTIR 10/15] ElevenLabs diz que o protocolo dela e o da OpenAI Realtime agora são o mesmo
**Data:** 2026-10-19 (mais 2026-10-12 e 2026-09-21, mesmo tema) · **Fonte:** [ElevenLabs changelog](https://elevenlabs.io/docs/changelog) · **Eixos:** P3 A2 D2 E1 L2
**Item relacionado, arquivado por idade:** "Os dois motores de voz vão divergir em turn-taking" (2026-08-24, arquivado em 2026-09-21 sem decisão) — este item retoma o tema com desenvolvimento novo, não é reabertura silenciosa do antigo.

**O que é:** três mudanças no changelog da ElevenLabs em 5 semanas, todas sobre turn-taking:
(1) **19/10** — **Eleven Realtime v1 Mini/Max**, dois modelos de voz em tempo real para agents. A ElevenLabs afirma, em texto literal: *"The events and the WebSocket transport are the same, so you change the endpoint and the session configuration"* — ou seja, o protocolo dela passa a ser compatível com o formato de evento/WebSocket do Realtime da OpenAI.
(2) **12/10** — novo commit strategy `turn_prediction` no WebSocket de Speech-to-Text em tempo real: em vez de só segmentar por silêncio, *"it commits a segment as soon as the model predicts the speaker has finished their turn"*.
(3) **21/09** — `is_final_audio_for_turn` passa a disparar em todos os formatos de saída de áudio (incluindo MP3/Opus, não só um formato), como marcador confiável de fim de turno.

**O que a fonte não prova:** nenhum benchmark de latência/acurácia em pt-BR para `turn_prediction` nem para o v1 Mini/Max; não há confirmação se "protocolo compatível" significa que o código cliente de um motor funciona no outro sem adaptação alguma, ou só que a forma geral dos eventos é parecida — é afirmação do fornecedor, não testada por este repo.

**Por que toca este projeto:** o `known_gap` central de voz é exatamente isso — dois motores (`VALID_ENGINES = ['elevenlabs', 'openai_realtime']` em `api/voice-engine-settings.js`) com estratégias de turn-taking diferentes, nenhuma instrumentada, tornando qualquer comparação entre eles contaminada. `api/_voice-server/backends/openai-realtime.js` ainda hardcoda `server_vad` fixo; se a ElevenLabs de fato fala o mesmo protocolo, a abstração dupla de backend (`base-backend.js` + `ws-server.js:255`) pode simplificar — ou pode esconder uma divergência nova assim que os dois motores "parecerem" iguais por fora mas resolverem turno de forma diferente por dentro.

**A pergunta:** vale um spike de meio dia testando se o cliente WebSocket que hoje fala com `openai-realtime.js` consegue, com só troca de endpoint/config, falar com o Eleven Realtime v1 — confirmando ou refutando a afirmação da ElevenLabs na prática — antes de decidir se isso simplifica a abstração de dois motores ou é só semelhança superficial de protocolo? E, separado: `turn_prediction` é candidato a substituir o `server_vad` hardcoded como estratégia de commit, mas só caso a pingue a instrumentação de latência/barge-in que nenhum dos dois motores tem hoje — vale medir antes de trocar?

**Atualização 2026-11-02 — o toggle que a mitigação planejada dependia some, mas só para agentes em modo Realtime.** O changelog da ElevenLabs em 26/10 (confirmado na fonte) registra dois fatos ligados: (1) trocar um agente para **Realtime voice mode** no dashboard agora seleciona **Eleven Realtime v1 Max** por padrão, não mais v1 Mini (default desde 19/10); (2) texto literal: *"Realtime agents always run tool calls in parallel, so the Parallel tool calling toggle is removed"*. Isto não responde a pergunta original (ainda sem confirmação de primeira mão de que o cliente de `openai-realtime.js` fala com o Eleven Realtime v1 só trocando endpoint/config — o spike de meio dia continua de pé); mas acrescenta uma trava concreta que **toca `BACKLOG.md#elevenlabs-parallel-tool-calls`** diretamente. Aquele spike propõe setar `enable_parallel_tool_calls: false` como mitigação — as 8 tools em `api/_voice-server/tool-handler.js` são sequenciais (`check_availability` → `create_reservation`), e paralelismo é risco, não ganho. Essa mitigação só vale enquanto o agente roda no modelo conversacional padrão de produção (`eleven_flash_v2_5`, configurado em `api/elevenlabs-agent-create.js:128,245`), não em Realtime voice mode. Se o spike de convergência de protocolo desta seção algum dia levar a adotar Realtime voice mode, o toggle que desligaria paralelismo **deixa de existir** para esse agente — paralelismo passa a ser mandatório. Os dois caminhos desta seção (adotar Realtime voice mode vs. manter a mitigação de parallel tool calls) ficam mutuamente exclusivos a partir de agora, e isso devia entrar como condição de parada explícita no spike de `BACKLOG.md#elevenlabs-parallel-tool-calls` se a convergência de protocolo avançar.

**Atualização 2026-11-30 — a pergunta original não foi respondida por escolha, foi decidida pela OpenAI, e a ElevenLabs destrava mais uma peça do mesmo mecanismo no meio do caminho.** Duas coisas aconteceram nesta janela de quase três meses sem `/intel` revisado (ver `STATE.md`), nenhuma delas um spike nosso: (1) em **24/11** a OpenAI desligou a forma beta da Realtime API (`OpenAI-Beta: realtime=v1`, `gpt-4o-realtime-preview`) sem aviso prévio registrado em changelog consultado por este pipeline — toda chamada real passou a falhar com `beta_api_shape_disabled`, e a correção (#373, confirmada agora por grep em `api/_app/_voice-server/backends/openai-realtime.js:19`) migrou **forçadamente** para `gpt-realtime` GA, `session.update` em formato GA sem cabeçalho beta, e transcrição `gpt-4o-transcribe` no lugar de `whisper-1` — o `server_vad` hardcoded (linha 107) continua idêntico, só o modelo por baixo mudou. Isso fecha a metade "Realtime" do item `DISCUTIR 10/15` sobre `whisper-1` (ver aquele item — só o caminho REST do WhatsApp continua em `whisper-1` agora). (2) Em **02/11**, antes da migração forçada, a ElevenLabs publicou `conversation_config.turn.noisy_environment_detection` (Enterprise-only, default `false`) e mudou o mecanismo de commit do VAD: `input_audio_buffer.commit` agora transcreve só a fala desde o último commit, `clear` descarta o buffer, e `speech_started`/`speech_stopped` disparam uma vez por turno committed, não a cada pausa — mais uma peça de turn-taking divergente do lado ElevenLabs, enquanto o lado OpenAI segue com `server_vad` fixo desde agosto. **O que isso muda na pergunta original:** a convergência de protocolo (Eleven Realtime v1 falando o mesmo WebSocket do OpenAI Realtime) continua sem teste de primeira mão — ninguém rodou o spike de meio dia. Mas agora há um fato novo e mais urgente: o backend OpenAI já teve uma migração **não-opcional** de modelo em produção sem nenhuma instrumentação de latência/barge-in captando o antes/depois (o `known_gap` central permanece intacto — zero métrica nos dois motores), e a próxima dessas trocas forçadas (a OpenAI já anuncia `gpt-realtime-2.1` como sucessor, deprecação do atual em 20/01/2027) vai acontecer do mesmo jeito: sem aviso dentro deste pipeline, e sem como medir se piorou ou melhorou. **A pergunta, atualizada:** dado que a OpenAI já demonstrou que troca o formato da API sob o produto sem este `/intel` pegar a tempo, vale abrir agora a instrumentação mínima de latência/barge-in nos dois backends — antes da próxima migração forçada, não depois dela de novo?

**Atualização 2026-12-14 — promovido a PROTOTIPAR: o prazo da próxima migração forçada não é mais abstrato, são 37 dias.** Reaberta a tabela oficial de deprecações da OpenAI (`developers.openai.com/api/docs/deprecations`): `gpt-realtime`/`gpt-4o-realtime` — o modelo para o qual `openai-realtime.js:19` migrou forçadamente em 24/11 (#373) — desliga em **2027-01-20** (aviso original de 20/07), substituto `gpt-realtime-2.1`. Um modelo-irmão, `gpt-realtime-2`, foi anunciado deprecado em 01/12 (desligamento 01/06/2027), mas não se aplica — o repo roda `gpt-realtime` puro, não a variante `-2`. A troca de modelo é, pelas evidências disponíveis (doc oficial + busca na comunidade), majoritariamente substituição de string em `session.update`, sem diferença de payload documentada — e já existe guarda de teste (`api/_app/__tests__/openai-realtime-backend.test.js`) para travar a mudança. Isto funde-se a este item (mesmo mecanismo: OpenAI trocando contrato de API sob o produto sem aviso dentro deste pipeline) e é promovido a `BACKLOG.md#openai-realtime-model-sunset` como spike de 4h com prazo fixo — ver `BACKLOG.md` e o ponteiro em "Fila de trabalho". **Pergunta concreta, com prazo:** `gpt-realtime` desliga em 20/01/2027 — 37 dias a partir de hoje — vale priorizar o spike de troca para `gpt-realtime-2.1` ainda esta semana (e aproveitar as 3 ligações de teste do spike como primeira medição real de latência/barge-in, o `known_gap` que nenhum dos dois motores de voz tem hoje), ou esperar e arriscar outro `beta_api_shape_disabled` em produção como em 24/11?

**Atualização 2026-12-21 — a ElevenLabs corrige, sem aviso prévio dentro deste pipeline, o bug exato que o known_gap de turn-taking nunca teve como flagrar.** O changelog de 14/12 ([ElevenLabs](https://elevenlabs.io/docs/changelog/2026/12/14)) lista, na seção Fixes de ElevenAgents, texto literal: *"The seven-second turn fallback no longer counts agent playback, so agents stop replying while the caller is mid-sentence."* — até esta correção, o tempo de reprodução da própria fala do agente contava para o cronômetro de 7s do fallback de turno, podendo fazer o agente retomar/falar por cima do usuário ainda em fala. É exatamente o campo que `api/_app/_services/elevenlabsAgentService.js:949` configura (`turn_timeout: 8`, travado por `api/_app/__tests__/elevenlabs-agent-create-payload.test.js:207`) para todo agente — inclusive os que atendem ligação telefônica nativa via `api/_app/twilio-voice-connect.js`. A correção é automática (sem opt-in, sem migração de payload) e, por ser do lado da plataforma, não há como o Seatable medir se mudou algo nas próprias chamadas — reforça, com exemplo concreto e datado, a urgência da instrumentação de latência/barge-in já discutida em 30/11. Duas mudanças adicionais do mesmo changelog, mais fracas e sem presença de código no repo (`grep` vazio em `api/_app/`): `interruption_ignore_terms` passa a casar em qualquer script com presets para 97 idiomas, sem número de teste; e uma guardrail paga ($0,02/checagem) detecta voz sintética vs. humana, incompatível com zero-retention/encryption. Uma quarta mudança (SIP trunk batch calls contando no teto de concorrência do workspace) não toca o repo (zero SIP trunk/batch calls em uso) — anotada em `BACKLOG.md#elevenlabs-queueing`, sem mudar aquele veredito. **Pergunta, sem mudar o score:** vale abrir agora o mínimo de log de latência/barge-in no caminho Twilio→ElevenLabs, usando esta correção como marco de "antes/depois", ou esperar o spike de convergência de protocolo com a OpenAI Realtime para instrumentar os dois motores de uma vez?

---

### [DISCUTIR 10/15] A partir de 01/10 não sobra caminho gratuito no WhatsApp
**Data:** 2026-08-24 · **Eixos:** P3 A2 D3 E2 L1
**Fonte primária:** [Meta, "Pricing for non-template messages"](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing/non-template-messages)

**O que é:** a doc da Meta afirma verbatim que *"Effective October 1, 2026, Meta will
charge for service messages, which have not been charged since November 2024"* e que
passará a cobrar *"utility messages sent in response to users within an open 24-hour
customer service window"*, na mesma tarifa de utility do país. A janela de 72h de free
entry point (Click-to-WhatsApp) permanece gratuita. As tarifas por país saem até
**01/09/2026**.

**Correção de registro:** este item foi inicialmente **descartado** nesta mesma passada,
por um scout que leu a página-mãe `/whatsapp/pricing` e concluiu que a alegação dos
fornecedores de BSP era falsa. Ela não é. **A doc da Meta se contradiz em duas páginas
vivas ao mesmo tempo** — a página-mãe não foi atualizada e ainda diz que utility em janela
aberta é grátis. Quem ler só ela conclui o oposto. O veredito foi corrigido de DESCARTAR
para DISCUTIR.

**Por que toca este projeto:** o Seatable tem três adapters de WhatsApp
(`api/_lib/channels/{meta,twilio,waha}-adapter.js`) e o canal é primário no produto. Toda
resposta dentro da janela de 24h — que é a maior parte do atendimento conversacional —
passa a ser cobrada por mensagem.

**O que a fonte não prova:** as tarifas de outubro **não existem ainda**. Qualquer cifra
hoje é extrapolação da tarifa utility corrente. Nenhuma das duas páginas da Meta carrega
data de "last updated", e o changelog oficial devolveu HTTP 500 — não foi possível carimbar
quando a Meta publicou a mudança.

**A pergunta:** o custo por conversa de WhatsApp entra na conta unitária do plano a partir
de outubro. Vale esperar a tarifa BR de 01/09 para reprecificar, ou o desenho de
atendimento já deveria mudar agora para fechar conversa em menos turnos? E existe
monitoramento da saúde de billing da WABA — porque a partir de 01/10 uma falha de cobrança
deixa de silenciar só template e passa a silenciar o atendimento inteiro.

---

**Absorvido em 2026-08-25 — a terceira página viva, e um boato desmentido.** Um item novo
sobre a política de preço da Meta para "AI Providers" foi analisado e **funde-se aqui**:
mecanismo distinto, mesmo movimento (a Meta reprecificando tráfego não-template), mesma
decisão, mesmo arquivo. Score mantido em 10.

*O que se confirmou na [fonte primária](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing/ai-providers):*
a Meta cobra "AI Providers" **por mensagem não-template entregue**, não por token. A
definição vem do ToS de 15/01/2026 e alcança *assistente de propósito geral* — não
assistente de um negócio específico. Vigência real: 16/02/2026 na Itália, **11/03/2026 no
Brasil (+55), ainda vigente**, e 11/03 a 12/05/2026 em 29 países europeus, revogado na
Europa em 13/05. O tráfego aparece como `pricing_category: "AI_BOT"` na Pricing Analytics
API e `"category": "general_purpose_ai"` no webhook de status.

*O que se desmentiu, para não voltar à fila:* não existe cobrança de US$ 2,00 por milhão
de tokens, não existe vigência 01/08/2026, e não é cobrança do Business Agent da Meta —
esse segue de ativação gratuita.

*A contradição cresceu para três páginas.* A página de AI Providers afirma que os demais
negócios seguem **não** sendo cobrados por não-template em janela aberta — o oposto do que
a página de non-template messages promete para 01/10. Nenhuma das três carrega data de
publicação.

**O acionável que serve às duas políticas, verificado no código:**
`api/_lib/channels/meta-adapter.js` descarta todo webhook de status na linha
`if (!value?.messages) return null;`, e `grep` por `pricing_category|general_purpose_ai|AI_BOT`
em `api/` devolve **zero** ocorrências. O repo nunca lê como a Meta está classificando e
cobrando esta WABA. Ligar essa leitura dá de uma vez o alarme de reclassificação AI_BOT e
a telemetria de custo por conversa que 01/10 vai exigir.

**Segunda pergunta, então:** o Seatable atende cliente final com LLM próprio numa WABA
brasileira. A leitura literal do ToS diz que ele **não** é "AI Provider" — é assistente de
um negócio específico —, mas quem enquadra é a Meta, e o Brasil está na lista vigente
desde 11/03. Vale escrever essa fronteira e checar com o BSP, ou é preocupação para
arquivar?

---

**Absorvido em 2026-09-01 — o prazo venceu hoje e não saiu número.** Abri a página-mãe de pricing
nesta data e confirmei: os rates por país da cobrança de service message de 01/10 **não estão
publicados**; a seção de 01/10 fala só de ajuste de utility/authentication em nove países e repete
*"Meta will announce to-be rates no later than September 1, 2026"*. A mesma página segue afirmando
*"Effective November 1, 2024 – Service conversations are now free for all businesses"*. **Correção
ao relato que trouxe o item: a Meta não furou o prazo — ele vence hoje**, e a ausência de número é
evidência negativa, não medição. Detalhe que muda o cálculo: o `known_gap` de roteamento hardcoded
(`send-reminders.js` sempre Twilio, `campaignService.js` sempre Meta) **não afeta esta exposição** —
lembrete e campanha saem como *template*, já cobrado hoje; o que 01/10 encarece é o free-form dentro
da janela de 24h, que passa pelos três adapters igualmente. *Nota lateral, do candidato do Meta
Business Agent (DESCARTADO — o preço de US$2/1M tokens segue sem respaldo, e já tinha sido derrubado
em 25/08): a "ativação gratuita" acabou — a doc agora diz que mensagens do agente da Meta não são
entregues sem método de pagamento configurado.*

**A pergunta ganha urgência:** o desenho de atendimento muda **agora** para fechar conversa em menos
turnos, com a tarifa utility BR corrente como piso conservador, ou o produto entra em 01/10 sem
número, contando por conversa e reprecificando depois? E: alguém checa com o BSP se a WABA já tem
tarifa de service no rate card privado — o BSP costuma receber o CSV antes da doc pública.

---

**Absorvido em 2026-09-07 — segunda semana sem número, e o R$0,035 que circulou é a mesma conta de
sempre com roupa nova.** Reabri a doc-mãe de non-template messages hoje: texto idêntico ao de 01/09
— *"Meta will announce and publish the rates that take effect October 1, 2026, including rates for
service messages, by September 1, 2026"* — sem rate card por país e sem data de "last updated". **O
prazo que a própria Meta se deu já venceu há 6 dias, e a doc oficial não notou.** O candidato desta
passada (R$0,035/mensagem + franquia de 1.000 mensagens grátis/mês, atribuído à imprensa brasileira)
não é fato novo: rastreadas as quatro fontes que o citam (HelenaCRM/Canaltech, Claryflow, NGP,
Centralize Pro), todas fazem a mesma conta que este item já registrou em 01/09 — pegar a tarifa de
utility BR corrente (US$0,0068 ≈ R$0,035) e projetá-la para service message, com a ressalva
explícita de "estimativa até a Meta publicar". Nenhuma linka rate card oficial. A franquia de 1.000
mensagens grátis/mês não aparece em nenhuma das quatro fontes checadas — sem origem encontrada,
tratar como não confirmada. Score mantido em 10 — o fato central (ausência de número oficial) não
mudou, só ganhou mais uma semana de atraso sobre o prazo que a própria Meta prometeu.

---

**Absorvido em 2026-09-14 — terceira semana sem número, agora vindo de um BSP em vez de imprensa,
mesma conta de sempre.** A Fortics (BSP brasileiro) publicou US$0,0068/mensagem de service para o
Brasil a partir de 01/10, atribuído a um "webinar" sem link. Checagem cruzada: US$0,0625, que a
Fortics lista como a tarifa nova de marketing, **já é a tarifa vigente hoje** — não é mudança de
outubro. E o número de service repete a mesma extrapolação (tarifa de utility BR corrente
projetada para service) já feita por quatro fontes de imprensa em 01/09 e por este BSP agora, sem
rate card, CSV ou comunicação verificável da Meta citada no artigo. Reaberta hoje, a doc-mãe da
Meta mantém o texto idêntico sobre o prazo vencido — **agora 13 dias de atraso** — e acrescenta
só a regra estrutural de que service seguirá o mesmo valor de utility/authentication por mercado,
o que explica a lógica por trás de toda extrapolação (Fortics incluída) mas não confirma o número.
A hipótese aberta desde 01/09 de que BSPs recebem o rate card antes da doc pública segue sem
confirmação — nada na fonte sugere que a Fortics tenha acesso privilegiado. [Fortics](https://www.fortics.com.br/mudancas-precos-whatsapp-business-api-outubro-2026/)

---

**Absorvido em 2026-10-05 — a data de vigência passou, a doc oficial da Meta não notou, e agora o
número vem de imprensa + especialista em WhatsApp, não mais só extrapolação.** Reabri a doc-mãe hoje
(05/10, 4 dias depois do "effective October 1, 2026" que a própria página cita): texto idêntico ao de
01/09/14/09 — *"Meta will announce and publish the rates that take effect October 1, 2026 ... by
September 1, 2026"* — **agora 34 dias de atraso sobre o prazo que a Meta se deu**, e a data de
vigência citada na mesma página já ficou no passado sem que a página fosse atualizada para refletir
isso. Dois scouts desta semana (plataforma e brasil-latam), independentes, trouxeram o mesmo número
de fontes diferentes: Forbes Brasil (*"responder cliente no WhatsApp passa a ter custo... a partir de
hoje"*, 01/10) e Zappy.chat, site especializado em WhatsApp Business API (tabela completa: utilidade/
autenticação/serviço a R$0,0350/mensagem após franquia de 1.000 mensagens grátis/mês por número;
marketing a R$0,3217) — convergindo com o R$0,035 que a Fortics já havia projetado em 14/09 a partir
da tarifa utility corrente, só que agora apresentado como tarifa **já em vigor**, não estimativa.
Nenhuma das duas fontes de 01/10 é a Meta: segue sem rate card oficial, sem CSV, sem changelog oficial
confirmando. A franquia de 1.000 mensagens grátis/mês aparece pela primeira vez numa fonte (Zappy) —
não é a mesma coisa que a doc-mãe da Meta descreve ("1.000 service conversations grátis desde nov/2024",
texto que não mudou). **Achado de apoio, não item novo:** pesquisa da Abrasel (2.176 estabelecimentos,
recirculada nesta semana no contexto da cobrança) mostra WhatsApp respondendo por 26% do faturamento de
delivery em bares/restaurantes — contextualiza o tamanho da base que esta cobrança atinge, mas não é um
dado novo sobre o mecanismo da Meta.

**A pergunta ganha um ângulo novo:** se a cobrança está de fato em vigor (via imprensa/BSP) mas a Meta
nunca confirmou oficialmente, o Seatable está sendo cobrado agora sem saber — ou o BSP de cada
restaurante está absorvendo o custo sem repassar? `api/_lib/channels/meta-adapter.js` ainda descarta
todo webhook de status (`if (!value?.messages) return null`) e `grep` por `pricing_category` no repo
segue em zero — ligar essa leitura é o único jeito de saber, pelo próprio tráfego, se a cobrança já
está acontecendo. Vale isso agora, dado que a especulação de preço já durou 6 semanas sem o Seatable
ter visibilidade própria do próprio custo?

---

**Absorvido em 2026-10-26 — pela primeira vez, a doc-mãe da Meta confirma o mecanismo com as
próprias palavras, mas ainda sem rate card BR.** Reabri `developers.facebook.com/docs/whatsapp/
pricing` hoje. Três coisas mudaram de "estimativa de terceiro" para "confirmado pela própria
Meta": (1) a página agora diz, em texto literal, *"This page reflects pricing updates that became
effective as of October 1, 2026"* e *"Meta resumed charging, on a per-message basis, for messages
that were previously free"* — a cobrança está confirmada em vigor pela fonte primária, não só por
imprensa/BSP como nas seis checagens anteriores; (2) a franquia de 1.000 mensagens de serviço
grátis por mês por número, **sem acúmulo**, agora está na própria doc da Meta — *"Unused service
messages in the free tier do not roll over to the next month"* — confirmando pela primeira vez na
fonte primária o número que só o Zappy (BSP) tinha trazido em 05/10; (3) a suspensão de entrega
para quem não cadastrou pagamento até 30/09 também está confirmada, mas só para "Solution
Providers e empresas com integração direta" sem forma de pagamento — não é um corte universal.
**O que continua sem resposta, sexta semana seguida:** a página não traz o valor em BRL — ela
remete a três arquivos ("BRL list rates" CSV, "BRL volume tiers" CSV, "BRL rates and volume tiers"
PDF) cujas URLs não vieram no conteúdo acessado, e a única cifra encontrada na página foi a mesma
de sempre, 0,68¢/mensagem de utilidade/autenticação (não de serviço). Não há data de "last
updated" na página. **A pergunta muda de "a cobrança está em vigor?" (sim, confirmado) para "qual é
o valor exato, e o Seatable já está pagando?"** — vale agora abrir os três arquivos de rate card
linkados na própria página da Meta (não mais extrapolar de BSP) e, em paralelo, ligar a leitura de
`pricing_category`/`AI_BOT` no webhook de status (`api/_lib/channels/meta-adapter.js` ainda
descarta todo webhook sem `messages`) — é o único jeito de saber pelo próprio tráfego se a conta já
está sendo cobrada, sem esperar a Meta confirmar o valor por escrito.

---

**Absorvido em 2026-11-09 — o canal BSP confirma passthrough sem markup, mas o rate card BRL segue
ausente até na fonte do próprio parceiro.** Abri as duas notas do Twilio Help Center sobre
"Changes to WhatsApp's Pricing October 2026" via endpoint da API do Zendesk (a página HTML
devolve 403 — mesmo bloqueio de bot que outras tentativas já bateram neste item). As duas notas
não divergem como se suspeitava: descrevem o mesmo mecanismo com texto quase idêntico — a partir
de 01/10/2026 a Meta cobra "service messages" (não-template, dentro da janela de atendimento de
24h) com as primeiras 1.000 mensagens/mês por número grátis, e volta a cobrar Utility templates
enviados dentro dessa mesma janela (grátis desde jul/2025); volume tiers agora contam Utility
dentro da janela de serviço. Texto literal de uma das notas: *"Starting October 1st, 2026, Meta
will again charge for all Utility messages."* As duas confirmam, em texto próprio da Twilio, que
**"Twilio's per-message fees and pricing model [are] unchanged"** — a Twilio repassa a tarifa da
Meta sem markup próprio, resposta direta (para este BSP específico) à pergunta aberta em 05/10
sobre se o BSP absorve o custo ou repassa. Nenhuma das duas notas traz valor em BRL — ambas
remetem à "página de pricing atual da Twilio" e aos "rate cards da Meta" para a cifra exata, o
mesmo buraco que a doc-mãe da Meta mantém desde 01/09. **O que isso muda:**
`api/_lib/channels/twilio-adapter.js` é um dos três adapters deste repo, e agora há confirmação
de fonte primária de BSP (não extrapolação de imprensa) de que, pelo canal Twilio, o repasse de
custo ao restaurante é integral — reforça, não resolve, a pergunta já aberta sobre monitorar
billing da WABA e ligar a leitura de `pricing_category`. Score mantido; sem rate card novo, item
continua `DISCUTIR`.

---

**Absorvido em 2026-11-16 — a doc-mãe da Meta mudou de tempo verbal, mas ainda sem número em
BRL.** Reabri `developers.facebook.com/documentation/business-messaging/whatsapp/pricing` hoje.
Pela primeira vez desde que este item existe, a página **não repete** "Meta will announce...
by September 1, 2026" — essa frase desapareceu. No lugar, o texto agora afirma a vigência como
fato consumado: *"This only applies to service messages, as of 12am by Messaging account
timezone on October 1, 2026"*, e a cobrança de service message é descrita como "Fixed, per
published rates", com link para rate card em CSV/PDF por mercado. **O que isso prova:** a Meta
cumpriu o prazo de vigência (01/10 passou e a cobrança está ativa, confirmado pelo texto no
tempo presente, não mais promessa). **O que isso NÃO prova:** o valor exato para o Brasil —
os arquivos de rate card não são renderizados como HTML na página e não foram abertos nesta
passada (não achei a URL direta do CSV; tentativa de adivinhar a URL deu 404). Continua valendo
a mesma ação pendente das rodadas anteriores: abrir o CSV/PDF de rate card linkado na própria
doc da Meta (não adivinhar a URL — navegar a partir da página) para extrair o valor BRL exato.
Score mantido em 10 — a pergunta de negócio (quanto custa, e o roteamento por `whatsapp_provider`
antes de decidir o canal) continua sem resposta numérica, só menos incerta sobre o "quando".

---

**Absorvido em 2026-11-23 — sétima semana sem rate card oficial; o número da Forbes é a mesma
conta de sempre, agora com um benchmark de fornecedor ao lado.** A Forbes Brasil (06/11, cobertura
de Black Friday) repete a extrapolação utility→service já registrada quatro vezes (01/09, 14/09,
05/10, e agora): US$0,0068/mensagem ≈ R$0,035–0,042 após franquia de 1.000 msgs/mês, sem link para
rate card oficial. O único dado genuinamente novo — benchmark da OmniChat (fornecedora de chat-
commerce, parte interessada): conversa por IA custa R$0,99 vs R$4,00 por humano, 9% de conversão em
ambos — é autodeclarado, sem amostra, e é sobre conversão de e-commerce/varejo, não sobre reserva de
restaurante; registrado como contexto de mercado, não como confirmação de custo Meta. Reaberta a
doc-mãe em paralelo: ainda sem CSV/PDF de rate card BRL renderizado, ainda sem data de "last
updated" — mesmo buraco de sempre. **Correção lateral, de um candidato relacionado mas não-novo:**
uma notícia da Canaltech sobre "WhatsApp desiste de bloquear chatbots de terceiros no Brasil, Meta
passa a cobrar" citava Cade/multa/cobrança — mas a URL real é de 15/01/2026 (via TechCrunch) sobre
o ToS que **já nasceu** com exceção para +55/+39, sem cobrança nem multa; os fatos de multa mantida
pelo Cade (~R$250 mil/dia) e cobrança de US$0,0625/mensagem são de um evento distinto e posterior
(mar/2026), cujo valor **já está registrado aqui desde 14/09** como a tarifa de marketing vigente —
não é número novo. Ângulo útil que sobra dessa checagem: os alvos nomeados do bloqueio/cobrança são
apps de IA de propósito geral (ChatGPT, Copilot, Zapia, Luzia) — reforço fraco, não decisivo, à
leitura literal já registrada de que o Seatable (assistente de um negócio específico) não se
qualifica como "AI Provider", embora quem classifique seja a Meta. Score mantido em 10 — sétima
semana seguida sem rate card oficial, e sem mudança na pergunta de negócio já aberta.

**Absorvido em 2026-12-14 — oitava rodada sem rate card oficial, e desta vez a imprensa nem repete o número.** A TNH1 (17/11, cobertura genérica sobre custo de atendimento) afirma que a cobrança por mensagem de serviço está em vigor desde outubro, mas **não cita nenhum valor, rate card ou fonte primária** — nem repete a extrapolação R$0,035/mensagem que as cinco fontes anteriores (HelenaCRM/Canaltech, Claryflow, NGP, Centralize Pro, Forbes) já tinham trazido entre 01/09 e 06/11. Os únicos números do artigo são estatísticas de adoção do WhatsApp no Brasil (148 milhões de usuários, 99% dos smartphones, pesquisas Opinion Box/Sebrae), sem relação com o preço da cobrança. Reaberta a doc-mãe da Meta hoje (`developers.facebook.com/documentation/business-messaging/whatsapp/pricing/non-template-messages`): texto idêntico ao lido em 23/11 — segue sem rate card BRL renderizado, a única cifra na página continua sendo a de referência em USD (0,68¢/mensagem de utility/authentication), sem data de "last updated". Checagem de código confirma que nada mudou desde a última passada: `api/_app/_lib/channels/meta-adapter.js` ainda descarta todo webhook de status sem campo `messages` (linhas 72 e 196), e `grep` por `pricing_category|general_purpose_ai|AI_BOT` em `api/` segue em zero ocorrências. **Score mantido em 10 — oitava semana seguida sem rate card oficial, e a pergunta de negócio não mudou.** Fonte: [TNH1](https://www.tnh1.com.br/noticia/nid/whatsapp-mais-caro-nova-cobranca-da-meta-coloca-eficiencia-do-atendimento-a-prova-9758/).

---

**Absorvido em 2026-12-21 — décima semana, e a doc-mãe muda de verbo pela primeira vez, mas ainda sem número.** Reabri `developers.facebook.com/documentation/business-messaging/whatsapp/pricing/non-template-messages` hoje e extraí texto literal: pela primeira vez a página afirma, como fato consumado, *"To-be rates for service messages becoming effective October 1, 2026 are now published as of September 1, 2026"* e *"To-be rates for service messages are now published"* — ao lado da mesma frase-promessa de sempre ("Meta will announce and publish the rates... by September 1, 2026"), ainda presente, sem remoção. As duas frases convivem na mesma página. O link por trás de "now published" aponta para a âncora `#updates-to-rate-cards` da página-mãe de pricing, que por sua vez lista por nome (sem renderizar `href`) três arquivos — "BRL list rates" (CSV), "BRL volume tiers" (CSV), "BRL rates and volume tiers" (PDF), todos para vigência 01/10/2026 — mais um quarto arquivo novo, "BRL rates effective Jan. 1, 2027" (.xlsx), sob "Future updates to pricing and rates". Um scout desta mesma rodada (modalidade plataforma) cruzou esse arquivo de janeiro com cobertura de terceiro (GoHighLevel) que afirma a atualização de 01/01/2027 tocar só Índia, Indonésia e Colômbia — Brasil ficaria de fora dela, o que não muda nada sobre a rodada de 01/10, ainda sem número. Não consegui extrair o `href` real de nenhum dos quatro arquivos (WebFetch não devolve atributos de link, só texto e âncora) — tentar abrir via `business.whatsapp.com/products/platform-pricing#rates` redireciona (301) para `whatsappbusiness.com/products/platform-pricing/`, domínio com aparência oficial (branding Meta, © 2026 WhatsApp Business, linka de volta para developers.facebook.com) mas que também não renderiza preço nenhum. **Décima semana seguida sem rate card BRL legível por este pipeline; score mantido em 10.** A pergunta de negócio não mudou: alguém com acesso ao BSP (que recebe o CSV antes da doc pública, hipótese registrada desde 01/09 e nunca confirmada nem desmentida) consegue abrir esses quatro arquivos diretamente?

**Absorvido em 2026-12-28 — décima primeira semana, e o verbo muda de novo: agora é a categoria de cobrança que some.** A página de pricing oficial (`developers.facebook.com/docs/whatsapp/pricing`, reaberta hoje) não usa mais o termo "service conversation" em lugar nenhum — as conversas por categoria foram descontinuadas em 01/07/2025, substituídas por preço por mensagem; a página confirma que a cobrança de "service messages" foi retomada globalmente em 01/10/2026 (isto bate com o que já estava registrado), com tier gratuito de 1.000 mensagens de serviço/mês por número — fato novo, nunca visto nas dez passagens anteriores por esta doc. A tabela BRL por categoria (Utility/Marketing/etc.) já reflete a mudança desde 01/10/2026, mas nenhum valor de "service message" aparece renderizado — os links de rate card/volume tier seguem sem conteúdo visível via fetch, mesmo problema de sempre. Achado novo e sem relação direta com o rate card: a migração de faturamento para BRL é mais antiga do que o "01/09" que este pipeline vinha usando como data-marco — o rollout começou **01/07/2026** (Sold-To Brasil), foi geral desde 16/07/2026, e a migração obrigatória de toda conta de Messaging para BRL vence só em **30/06/2027** (corte de entrega para conta não-BRL a partir de 01/07/2027). Isso não resolve a pergunta pendente, mas corrige o marco temporal que vínhamos usando. **Décima primeira semana sem rate card de service message legível; score mantido em 10.**

---

### [DISCUTIR 9/15] O agregador virou copiloto de operação do dono
**Data:** 2026-08-24, movido de volta para "Em aberto" em 2026-12-21 · **Eixos:** P2 A2 D2 E1 L2
**Fonte original:** [release da Delivery Hero (EQS), 13/ago](https://www.eqs-news.com/news/corporate/delivery-hero-launches-agentic-ai-assistant-to-help-local-shops-and-restaurants-grow-faster/7fec4e44-4d65-4f45-9ed7-ec935776b0f7_en)

**Nota de bookkeeping:** este item foi arquivado por idade em 2026-09-21 (28 dias sem decisão), mas seguiu recebendo atualizações reais de rodadas seguintes (23/11, 14/12) sem nunca voltar para "Em aberto" — um item vivo preso na seção errada por dez semanas. Movido de volta agora, mecanicamente, sem reavaliar score.

**O que é:** agente no WhatsApp do dono que lê desempenho e devolve recomendação — e, se
aprovado, **o próprio agente aplica a mudança na plataforma**. 40 mil parceiros hoje, alvo
de ~1,5 milhão.

**Por que tocava este projeto:** o Manager AI daqui hoje só aconselha — `MANAGER_TOOLS` tem
uma ferramenta de leitura (`compare_periods`); o branch de `tool_use` já está escrito,
esperando ferramenta de escrita.

**O que a fonte não prova:** os +15% de pedidos citados não têm baseline nem controle; a
Delivery Hero não opera no Brasil sob marca própria — a ameaça é indireta, via o acionista
comum Prosus/iFood.

**A pergunta que ficou sem resposta:** o copiloto vira feature de retenção embutida ou
continua SKU cobrável? Vale abrir ferramentas de escrita no `manager-agent` com passo de
aprovação, virando o `claim-linter` em portão de ação?

**Atualização 2026-11-23 — segundo sinal convergente, agora de dentro de um POS: Square leva
o "Managerbot" a GA como Squaremates (CLI + MCP).** Mesmo padrão exato — agente propõe
(reengajar cliente inativo, montar escala), dono aprova, agente executa — confirmado em
texto da própria Square ("the agent proposes actions and solutions, while the user makes the
final decisions"). Fonte primária (press release) devolveu 429 e o veículo QSR citado deu 403
em duas tentativas cada — mesmo bloqueio de G1 já registrado no Managerbot beta (`seen.jsonl`)
— por isso o item isolado travaria em REGISTRAR, mas funde-se aqui por ser o mesmo movimento,
com o score do item maior preservado (9). Já são **dois sinais independentes** (agregador de
delivery, POS americano) convergindo no "propõe → aprova → executa", e o `manager-agent.js`
segue com uma única ferramenta, de leitura (`compare_periods`); o claim-linter (guardrail para
ação autônoma) só existe hoje em `api/_lib/prospecting/` (Olímpia), sem equivalente aqui.
**Pergunta atualizada:** com agregador E POS convergindo no mesmo padrão, isso já é piso de
categoria, não diferencial de ninguém — vale abrir uma primeira ferramenta de escrita no
`manager-agent.js` (ex.: campanha de reengajamento sobre `customer_ltv`) com aprovação
explícita no chat, ou o Manager AI do Seatable segue deliberadamente só-leitura por mais um
ciclo?

**Atualização 2026-12-14 — terceiro e quarto setores convergem: rede de fidelidade e um segundo
agregador.** Em 12 dias (05–17/11) mais dois setores entraram no mesmo padrão. **Bilt
Neighborhood OS** (10/11, [newsroom.biltrewards.com](https://newsroom.biltrewards.com/introducing-bilt-neighborhood-os),
fonte primária) conecta reserva/POS/pagamento/CRM que o negócio já usa (parceiros: OpenTable,
Grubhub, Adyen, Shift4, Verifone, Clover/Fiserv) e roda "Bilt AI Agents" por cima para reserva,
atendimento e marketing — reivindica 2M+ "ações reais" em 29 mil negócios em 30 dias, 91% sem
intervenção humana, sem metodologia publicada nem auditoria. A **Uber Eats**, no seu primeiro
evento de merchant ("Delivered", 17/11, via [NRN](https://www.nrn.com/restaurant-technology/uber-eats-partners-with-owner-to-offer-ai-generated-websites) —
a newsroom oficial da Uber checada não reflete ainda o anúncio), lançou o "Merchant Assistant"
(chat de IA para análise de vendas/promoções) e uma parceria NOVA com a Owner.com para sites
gerados por IA grátis — distinta da rodada Série D de US$240M da Owner.com, já registrada como
item aberto separado (31/08). Um quarto logo, a **Gett** ("First Party Everywhere", 05/11, +40
mil restaurantes — não confundir com a Gett de ride-hailing israelense), é mecanismo diferente:
rede de roteamento de pedido para canal próprio via assistente de IA/TV/social, sem o "propõe→
aprova→executa" — não funde aqui, encosta em `BACKLOG.md#ucp-catalogo-legivel` como segunda
confirmação daquela tese. Com quatro categorias de player tendo embarcado no mesmo mecanismo em
~3 meses, `manager-agent.js` segue com `MANAGER_TOOLS` de uma ferramenta só, de leitura
(`compare_periods`); o branch `tool_use` existe (linhas 581/612/726) mas sem tool de escrita,
aprovação, ou claim-linter equivalente ao da Olímpia. **Pergunta atualizada:** com quatro
setores diferentes convergindo no mesmo padrão em três meses, abrir a primeira ferramenta de
escrita (ex.: campanha de reengajamento sobre `customer_ltv`, com aprovação explícita no chat)
deixou de ser aposta e virou alcançar o piso da categoria — vale priorizar isso no próximo
ciclo, ou o Manager AI do Seatable segue deliberadamente só-leitura?

**Atualização 2026-12-21 — um quinto sinal aparece, mas não funde: SpotOn Sam ainda não executa nada.** A SpotOn lançou Sam ([spoton.com/ai](https://www.spoton.com/ai/), 17/11), primeiro agente de IA da suíte SpotOn Intelligence — responde o dono em linguagem natural sobre vendas, mão-de-obra, compras e custo, cruzando dado próprio com clima/eventos locais/reviews. A própria página da SpotOn admite que "agentic capabilities" (executar, não só responder) seguem no roadmap, sem data firme. Por não compartilhar o mecanismo central deste item (propõe→aprova→**executa**), Sam não se funde aqui — vira item próprio, `[DISCUTIR 9/15]` logo abaixo, porque o gargalo que ele expõe no Seatable é mais fino (amplitude de pergunta respondível pelo Manager AI) que o gargalo de escrita que este item já rastreia. Score deste item mantido em 9, sem mudança.

---

### [DISCUTIR 9/15] SpotOn lança Sam — e expõe que o Manager AI daqui só sabe responder sobre reserva
**Data:** 2026-12-21 (lançamento 2026-11-17) · **Fonte:** [spoton.com/ai](https://www.spoton.com/ai/) (press release original, BusinessWire, bloqueou com 403; espelho completo em [Webull](https://www.webull.com/news/15939737344197632)) · **Eixos:** P2 A2 D2 E1 L2

**O que é:** Sam é o primeiro agente de IA da SpotOn (POS americano), parte da suíte SpotOn
Intelligence. O dono pergunta em linguagem natural — dashboard, app ou SMS bidirecional,
inglês/espanhol — sobre vendas, mão-de-obra, compras e custos, e recebe relatório, forecast
ou recomendação, cruzando dado próprio (POS/KDS/labor/hóspede) com clima, eventos locais e
reviews. A própria página admite que "capacidades agênticas" (executar, não só responder)
seguem no roadmap, sem data firme — hoje Sam só aconselha. Único número de uso real (não de
caso isolado): ~5 conversas/mês por cliente SpotOn, 17%+ por SMS; o resto é um case único
(Weinberger's Deli, Texas, US$124 mil economizados, autodeclarado, sem auditoria).

**Por que toca este projeto:** `api/_app/_lib/manager-agent.js` define `MANAGER_TOOLS` com
**uma** ferramenta, `compare_periods`, de leitura, escopada a reserva/cover. O Seatable já
calcula mão-de-obra (`api/_app/_services/staffingService.js` + `staffing-forecast.js`) e
receita projetada (`api/_app/revenue-stats.js`) — mas nenhum dos dois é exposto como tool
consultável pelo Manager AI; o forecast de staffing só entra como bloco de texto fixo (3 dias)
no system prompt via `restaurantSnapshot.js`, não como algo que o dono possa perguntar
livremente ("por que meu custo de mão-de-obra subiu essa semana?"). É um gargalo mais fino e
ainda não registrado que o já aberto no item "O agregador virou copiloto" (que é sobre falta
de ferramenta de **escrita** — este é sobre amplitude de **leitura**).

**O que a fonte não prova:** o número de impacto (US$124 mil) é case único escolhido pela
própria SpotOn, sem metodologia; o número de uso agregado (~5 conversas/mês) não tem amostra.
"SpotOn Intelligence" mistura várias ferramentas (Profit AI, AI P&L, menu assistant) sob o
mesmo guarda-chuva sem atribuir resultado a Sam especificamente.

**A pergunta:** hoje `restaurantSnapshot.js` já injeta `staffing_forecast` como texto fixo no
prompt, e `revenue-stats.js` existe mas nem chega ao Manager AI. Vale abrir um spike para
transformar `staffingService`/`revenue-stats` em tools de leitura do `manager-agent.js` (mão-
de-obra, custo, receita) antes de discutir a tool de escrita já em aberto no item do
agregador, ou isso é só mais um sinal de mercado sem prioridade agora?

---

### [DISCUTIR 9/15] Fim da escala 6x1: primeira semana real, e o staffing-forecast não modela jornada legal
**Data:** 2026-12-21 · **Fonte:** [Brasil 61, 18/12](https://brasil61.com/n/bares-e-restaurantes-lutam-para-reorganizar-equipes-apos-fim-da-escala-6x1-bras2617648) · **Eixos:** P1 A2 D3 E1 L2
**Supersede o Radar de 2026-12-07** (item Band/21% SP, REGISTRAR 7/15, linha preservada abaixo sem edição — pré-vigência, pesquisa de intenção).

**O que é:** a EC 141/2026 (42h semanais; 40h a partir de 16/12/2027) entrou em vigor em
16/12/2026. Primeiro caso concreto pós-vigência: o restaurante UNV (Brasília) trocou turnos
únicos de almoço/jantar com dobra de fim de semana por três turnos rotativos com folga
variável, e perdeu funcionários que não se adaptaram — caso n=1, sem contagem de quantos no
setor já fizeram o mesmo. A Abrasel (pesquisa de fevereiro, 1.838 empresários; 94,3% dos
CLT mensalistas tinham 1 folga/semana) estima, pela voz do presidente Paulo Solmucci, alta de
~20% na folha para manter o mesmo horário de atendimento, repasse de 5-15% ao consumidor e
alta de 5-8% de fornecedores — estimativa autodeclarada, não dado de folha real de amostra
pós-vigência.

**Por que toca este projeto:** o Seatable já vende Staffing Intelligence (Fase 8) —
`api/_app/_services/staffingService.js` (`calculateStaffing(covers, roles)` é só
`Math.ceil(covers / covers_per_staff)`), `api/_app/staffing-config.js` (schema de `roles` só
tem `{name, covers_per_staff}`, zero campo de jornada/folga/turno) e
`api/_app/staffing-forecast.js` (consome os dois para o forecast de 7 dias do dashboard) —
mas nenhum dos três tem noção de limite legal de horas nem de quantos turnos cabem no dia. É
exatamente a dor que o caso do UNV expõe: reestruturar turnos dentro do novo limite, às cegas.

**O que a fonte não prova:** os números agregados (20% de folha, 5-15% de repasse) são
estimativa do presidente da Abrasel sobre pesquisa de fevereiro, não dado de folha realizado
numa amostra pós-vigência; o caso do UNV é anedota única. Uma fonte secundária sobre proposta
de escala 5x2 da Abrasel (economicnewsbrasil.com.br, 16/12) bloqueou com 403 em duas
tentativas — não lida de primeira mão, não contada na pontuação.

**A pergunta:** vale estender `staffing-forecast` para virar ferramenta de conformidade
(simular 2→3 turnos dentro de 42h/40h, sinalizar excesso de jornada) como diferencial
vendável agora que a lei está em vigor e restaurantes estão trocando de escala às cegas — ou
isso é trabalho de RH/jurídico fora do escopo do produto, e o Seatable só deve acompanhar de
fora?

---

## Fila de trabalho

Promovido em 2026-12-14:

- [PROTOTIPAR 13/15] `gpt-realtime` desliga em 2027-01-20, repo roda nele hoje → `BACKLOG.md#openai-realtime-model-sunset`
  · âncora: `api/_app/_voice-server/backends/openai-realtime.js:19` (modelo) e `~107` (VAD), `api/_app/__tests__/openai-realtime-backend.test.js`
  · funde e substitui o `[DISCUTIR 10/15]` "ElevenLabs diz que o protocolo dela e o da OpenAI
    Realtime agora são o mesmo" (atualização 2026-11-30 já citava `gpt-realtime-2.1`/20/01/2027,
    sem prazo calculado) — 37 dias a partir de hoje até o desligamento

Promovido em 2026-10-12:

- [PROTOTIPAR 11/15] ElevenLabs TTS/STT via OpenRouter → `BACKLOG.md#elevenlabs-on-openrouter`
  · âncora: `api/_lib/briefing-sender.js` (sendVoiceNote), `api/elevenlabs-preview.js`
  · dois call sites secundários (voice briefing, preview) já chamam a ElevenLabs direto com
    `ELEVENLABS_API_KEY`; passthrough sem markup via `OPENROUTER_API_KEY` consolidaria a chave
    — não toca o motor conversacional principal (Agents Platform), só TTS/STT avulso

Promovidos em 2026-09-28:

- [PROTOTIPAR 11/15] IAs de terceiros (Instinct, Gemini Call for Me) ligando direto pro
  pipeline de voz do Seatable → `BACKLOG.md#ia-liga-pro-restaurante`
  · âncora: `api/twilio-voice-connect.js`, `api/_voice-server/backends/openai-realtime.js`
  · funde e substitui o Radar de 2026-09-09 (Resy bane Instinct, 5/15) — a história inverteu
    de direção e ganhou âncora real
- [PROTOTIPAR 11/15] `enable_parallel_tool_calls` da ElevenLabs nasce `true` por default,
  sem uma linha nossa mudar → `BACKLOG.md#elevenlabs-parallel-tool-calls`
  · âncora: `api/_services/elevenlabsAgentService.js`, `api/elevenlabs-agent-create.js`,
    `api/__tests__/elevenlabs-agent-create-payload.test.js`
  · mesmo padrão do incidente de 24/08 (mic_muting_enabled/transcript_enabled)

Promovidos em 2026-09-21:

- [PROTOTIPAR 12/15] Fila de chamadas ElevenLabs — parar de dar Hangup quando o agente
  satura concorrência → `BACKLOG.md#elevenlabs-queueing`
  · âncora: `api/_services/elevenlabsAgentService.js`, `api/twilio-voice-connect.js:299-303`
  · resolve a pergunta em aberto desde 24/08 sobre teto de concorrência do workspace
  · **atualização 2026-11-23, com prazo em dias:** a partir de **26/11** a API `/v1/convai`
    da ElevenLabs passa a aplicar timeout de servidor e pode devolver 504 em picos de
    latência — mesmo buraco (`register-call` falha → `Hangup` imediato, zero retry), agora
    com gatilho concreto. Mitigação isolada e mais rápida que o spike de fila: retry com
    backoff em `buildElevenLabsTwiml()`, caixa de tempo 4h — ver `BACKLOG.md#elevenlabs-queueing`

Promovidos em 2026-09-01:

- [PROTOTIPAR 12/15] Travar o payload de criação do agente ElevenLabs → `BACKLOG.md#elevenlabs-payload-snapshot`
  · âncora: `api/_services/elevenlabsAgentService.js:891`, `api/__tests__/elevenlabs-tool-cleanup.test.js`
  · o fornecedor virou dois defaults em 24/08 e nada travou — é o `known_gap` do snapshot ausente acontecendo
- [PROTOTIPAR 11/15] Transbordo humano no canal de hóspede → `BACKLOG.md#whatsapp-transbordo-humano`
  · âncora: `api/_services/whatsapp/reservation-tools.js`, `api/_lib/channels/message-processor.js`
  · única capacidade que a Foodster anuncia e o repo não tem; `handoff` só existe na prospecção

Promovido em 2026-08-31:

- [PROTOTIPAR 11/15] Lembretes e campanhas de WhatsApp em lote (Twilio Bulk Messaging) → `BACKLOG.md#twilio-bulk-lembretes`
  · âncora: `api/cron/send-reminders.js`, `api/_services/campaignService.js`

Promovidos em 2026-08-24, os quatro com âncora verificada:

- [PROTOTIPAR 12/15] Descobrir se a rota de POS brasileiro ainda existe → `BACKLOG.md#saipos-portao`
  · âncora: `database/migrations/20260126_pos_and_revenue.sql`, `api/pos/table-status.js`
  · **spike rodado em 25/08: portão aberto em toda fonte pública** — doc de mesa/comanda
    viva, critérios de homologação puramente técnicos, credenciamento self-serve, zero
    menção ao iFood, changelog ativo depois das duas aquisições. Falta o cadastro em si,
    que é chamada comercial. Achado colateral: **não existe adaptador Saipos** — o doc de
    julho que diz o contrário está errado.
- [PROTOTIPAR 11/15] Tornar o restaurante legível por agente (UCP) → `BACKLOG.md#ucp-catalogo-legivel`
  · âncora: `api/square.js`, `api/_lib/seo-schema.js`
- [PROTOTIPAR 11/15] A reserva que chega sem telefone → `BACKLOG.md#identidade-reserva-externa`
  · âncora: `api/external-booking-webhook.js`, `api/_lib/pos/service-completion-core.js`
- [PROTOTIPAR 11/15] A conversa de evento que fecha com pagamento → `BACKLOG.md#tool-evento-privado`
  · âncora: `api/_lib/tool-handlers.js`, `api/event-checkout.js`

## Radar

- `2026-12-28` **Quandoo (plataforma de reserva pura, controlada pela Recruit Holdings)
  encerra operação globalmente até 31/12/2026** — para de aceitar reserva nova desde
  01/10, desliga site/app/infra no fim do ano. Motivo declarado é reestruturação de
  portfólio da controladora, não perda explícita para concorrente de IA — enfraquece,
  não fortalece, a leitura de "mortalidade da reserva pura por obsolescência". Não atua
  no Brasil; zero menção no repo (`grep` vazio por "quandoo"). [Yahoo Finance](https://finance.yahoo.com/markets/stocks/articles/quandoo-shut-restaurant-booking-platform-112913577.html) · 6/15
- `2026-12-28` **AgentPhone levanta US$4,5M seed** vendendo número de telefone + webhook
  único por agente, cobrindo voz/SMS/RCS/iMessage/WhatsApp — unifica a superfície de
  desenvolvimento, não a burocracia regulatória por canal (WABA, registro de SMS, etc.,
  que já existe hoje via Twilio/Meta). Só EUA/Canadá/Reino Unido, sem PT-BR; não compete
  com a voz vertical (ElevenLabs/OpenAI Realtime com tool-calling de reserva) que o
  Seatable já tem. [TechCrunch](https://techcrunch.com/2026/12/09/agentphone-raises-4-5m-to-give-ai-agents-their-own-phone-numbers/) · 6/15
- `2026-12-28` **Sweetgreen conecta cardápio machine-readable ao Meta Muse** (15/12) —
  terceira plataforma de IA (depois de Claude e ChatGPT) a montar pedido em nome do
  cliente, com checkout sempre no site próprio da Sweetgreen; release não nomeia
  protocolo (sem MCP/UCP/well-known visível), diferente do UCP público do caso Google/
  Square/Toast já registrado. Reforça sem substituir `BACKLOG.md#ucp-catalogo-legivel`
  (`api/_app/square.js` ainda descarta o catálogo do Square, só grava contagem).
  [Release oficial](https://s28.q4cdn.com/367108596/files/doc_news/Sweetgreen-Integrates-with-Muse-for-Proactive-Agentic-Ordering-2026.pdf) · 7/15
- `2026-12-28` **ANPD publica Agenda Regulatória 2027-2028** (Resolução CD/ANPD nº 37,
  21/12) — eixo de IA inclui regras para dado pessoal em treino/operação de IA
  generativa e parâmetros de interação de criança/adolescente com chatbot/"companheiro
  de IA". Cronograma longo (deliberação final 2S2028); G4 fraco — não é exatamente
  "guardrail contra alucinação em mensagem que sai sozinha", é privacidade/proteção
  infantil em IA generativa de forma ampla. Nenhum arquivo do repo muda.
  [gov.br/anpd](https://www.gov.br/anpd/pt-br/assuntos/noticias/ia-e-ambiente-digital-seguro-estao-entre-as-prioridades-da-agenda-regulatoria-da-anpd-para-2027-2028) · 4/15
- `2026-12-28` **ElevenLabs — changelogs de 14/12 (Voice Changer v2 vira padrão) e 21/12
  (Lipsync GA, Dubbing v2.5 padrão, Voice Design v4)** — nenhuma das quatro mudanças toca
  o caminho de voz telefônica conversacional que o Seatable usa (dublagem/lipsync/design
  de voz não são o agente de reserva); `grep` por qualquer uma das features em
  `api/_app/` devolve zero. Mantido como item de acompanhamento de fornecedor, sem ação.
  [ElevenLabs 21/12](https://elevenlabs.io/docs/changelog/2026/12/21) · [14/12](https://elevenlabs.io/docs/changelog/2026/12/14) · 3/15
- `2026-12-28` **Twilio — três mudanças de changelog sem caso de uso no produto**: mídia
  (imagem/PDF/vídeo) em WhatsApp Utility Direct Send (04/12), CPS self-service de 5 para
  15 (10/12), áudio HD (AMR-WB) em SIP Trunking/Programmable Voice em beta (14/12).
  Nenhuma bate num limite ou numa necessidade hoje registrada no repo — anotado para
  revisitar se o volume de chamada da voz crescer. [Twilio changelog](https://www.twilio.com/en-us/changelog) · 4/15
- `2026-12-21` **Instinct fecha parceria oficial com DoorDash para pedido por texto** — o
  usuário conecta a conta DoorDash uma vez, depois só manda texto (ou print de lista/receita)
  pro agente, que monta o carrinho e finaliza sem abrir o app. É integração oficial, não
  scraping (diferente do episódio Resy de 09/2026, banimento por martelar API sem permissão) —
  mas é pedido/delivery por texto, não ligação de voz para reserva; mecanismo e vertical
  distintos do que já está em `BACKLOG.md#ia-liga-pro-restaurante`. Zero número próprio da
  parceria. [TechCrunch](https://techcrunch.com/2026/12/07/instinct-and-doordash-team-up-for-agent-led-deliveries/) · 5/15
- `2026-12-21` **Gojiberry (YC) capta US$4M seed para agente de vendas B2B horizontal** —
  dispara outreach por email/social a partir de sinal de intenção de compra (tráfego de
  site, vagas abertas, mudança de cargo); US$5M ARR autodeclarado em 12 meses. Zero
  especificidade de restaurante ou Brasil — a Olímpia descobre lead via Google Places/
  Instagram, não via sinal de intenção web, então a técnica não transfere.
  [Tech.eu](https://tech.eu/2026/12/10/from-prospecting-to-revenue-y-combinator-backed-gojiberry-raises-4m-for-ai-powered-sales/) · 5/15
- `2026-12-21` **Supabase Storage passa a exigir claim `exp` em signed URL** (v1.104.1+;
  download/transform/upload) — os três geradores do repo
  (`api/_app/_lib/briefing-sender.js`, `api/_app/_services/whatsapp/voice-note-sender.js`,
  `api/_app/_services/pdfReportService.js`) usam `.createSignedUrl()` do SDK padrão, que já
  embute `exp` — confirmado por leitura direta do código, sem ação necessária.
  [Supabase](https://supabase.com/changelog/storage-signed-url-expiration-required) · 6/15
- `2026-12-21` **CBS fixada em 10,5%; STF (Toffoli) nega liminar e mantém início em 2027** —
  CAE+plenário do Senado (09/12) baixam a alíquota de referência de 11,3% (TCU) para 10,5%;
  Toffoli indefere pedidos de adiamento das confederações (16/12), Receita alegava R$65,5bi
  de risco de arrecadação se adiasse um ano. Sem âncora de código (Seatable não processa
  tributo); a redução de 40% para bares/restaurantes já é da LC 214/2025, não desta decisão.
  [CNN Brasil](https://www.cnnbrasil.com.br/economia/comissao-do-senado-aprova-aliquota-de-105-para-cbs-em-2027/) · [Gazeta do Povo](https://gazetadopovo.com.br/republica/toffoli-nega-adiamento-reforma-tributaria-mantem-inicio-2027) · 5/15
- `2026-12-14` **Loman AI vira módulo de voz dentro de Toast e OpenTable** — startup de voz
  seed-stage (US$3,5M, ago/2025) instalada via Toast Partner Integrations (pedido direto no
  POS/KDS) e, desde dez/2025, integrada à OpenTable para reserva por voz (fazer/alterar/
  confirmar/cancelar). Zero operação no Brasil; mais um data point do padrão já catalogado
  (Resy+Toast/Square+OpenTable/Presto+Toast/Toast Answering Agent). Números de adoção
  autodeclarados pela própria Loman, sem auditoria. [Toast support](https://support.toasttab.com/en/article/Get-Started-With-the-LomanAI-Integration) · [OpenTable (dez/2025)](https://www.restaurantdive.com/press-release/20251203-loman-ai-announces-integration-with-opentable-enabling-full-voice-ai-power-1/) · 6/15
- `2026-12-14` **Twilio WhatsApp Direct Send ganha suporte a mídia** — mecanismo é da própria
  Meta (`direct_send:true` em template Utility pula aprovação prévia, revisão acontece depois
  do envio); agora aceita imagem/PDF/vídeo nesse fluxo, ainda em beta público. Repo não anexa
  mídia a lembrete/confirmação hoje (`send-reminders.js`, `campaignService.js` são só texto);
  `booking-qr.js` já gera QR de check-in e seria o candidato óbvio a um spike futuro.
  [Twilio](https://www.twilio.com/en-us/changelog/whatsapp-direct-send-media) · 7/15
- `2026-12-14` **ElevenLabs — changelog de 07/12, três mudanças operacionais sem ponto de
  contato no Seatable** — timeout de MCP tool discovery cai para ~30s; conversas texto/
  WhatsApp/SMS passam a ser recusadas na entrada (não no meio) por `payment_issue`/
  `quota_exceeded`; `response_timeout_secs` novo em function tools de `/realtime/
  client_secrets`. Grep confirma: o agente do Seatable usa webhook tools (não MCP), não
  roteia WhatsApp/SMS pela ElevenLabs, e não usa esse endpoint — nenhum arquivo mudaria.
  [ElevenLabs](https://elevenlabs.io/docs/changelog/2026/12/7) · 5/15
- `2026-12-14` **ElevenLabs aposenta `gpt-4o` na Índia por `gpt-6-luna` sem opt-in** (mesma
  entrada de 07/12) — e troca Realtime Max Índia/Singapura para Gemini 3.5 Flash. Mesmo
  padrão do spike fechado `BACKLOG.md#elevenlabs-payload-snapshot` (troca de default do
  fornecedor sem aviso), mas instância concreta (região/modelo) não bate com o agente do
  Seatable (`gpt-4o-mini`, Brasil) — não reabre o spike, só confirma o padrão.
  [ElevenLabs](https://elevenlabs.io/docs/changelog/2026/12/7) · 6/15
- `2026-12-14` **Incidente de segurança na Latitude.sh (fornecedor bare-metal da Fly.io)** —
  Latitude.sh suspendeu VM/API/painel por incidente sob investigação forense; Fly confirma
  hosts bare-metal no ar (inclusive os seus) e zero impacto confirmado em cliente ou região.
  Nenhuma fonte nomeia regiões afetadas nem mapeia `cdg` (região real do `seatable-voice`,
  não `fra1`) a hosts Latitude.sh. Item distinto do DISCUTIR 8/15 de 01/09 sobre latência/
  rede da Fly (este é sobre segurança de subfornecedor, não geografia).
  [Fly.io](https://fly.io/changelog/latitude-sh-security-incident) · 5/15
- `2026-12-07` **OpenTable anuncia aquisição proposta da me&u** (Austrália, 6.000+ locais,
  1M+ pedidos/semana autodeclarados) — mais uma consolidação reserva+voz, mesma classe de
  Resy+Toast/Square+OpenTable/DoorDash+SevenRooms já catalogadas, agora fora dos EUA.
  O agente de voz da me&u roteia chamada VIP pra humano e resolve 70-80% das chamadas
  (autodeclarado, sem amostra); toca de raspão o known_gap de zero handoff na voz do Seatable
  (`whatsapp-transbordo-humano` só cobre WhatsApp, desligado por falta de calibração). Valor
  (US$450mi) vem de post no LinkedIn do fundador, não de release oficial; fechamento previsto
  1S2027, sem presença no Brasil. [Unite.AI](https://www.unite.ai/opentable-agrees-to-acquire-me-and-u-for-voice-ai-and-venue-software/) · 7/15
- `2026-12-07` **Abrasel: só 21% dos restaurantes [SP ou Brasil — fontes divergem] têm plano
  pro fim da escala 6x1** (44h→42h, vigência 16/12/2026; N=2.049, 18-25/11), com alta de até
  20% no custo de pessoal estimada. O Seatable já tem staffing-forecast (Fase 8,
  `api/_app/staffing-forecast.js` + `staffingService.js` + `StaffingForecastWidget.tsx`,
  confirmados no repo), mas `calculateStaffing()` recomenda headcount por volume de cobertura,
  não modela limite legal de horas nem reestruturação de turno — o problema real que a lei cria.
  Vender a feature como "resolve seu 6x1" capturaria demanda que ela não entrega; o ângulo honesto
  é GTM oportunista, não solução regulatória. Fonte bloqueada por anti-bot em 4 tentativas; só
  confirmada via busca agregada. [Band](https://www.band.com.br/economia/21-dos-bares-e-restaurantes-de-sp-tem-plano-para-o-fim-da-escala-6x1-diz-abrasel) · 7/15
- `2026-12-07` **Twilio Media Streams agora envia DTMF pra dentro da chamada** (changelog
  oficial, complementa o recebimento, GA desde 2024) — mesma primitiva Media Streams que
  `api/_app/_voice-server/ws-server.js` consome, mas sem caso de uso no produto: Seatable só
  recebe chamada de reserva, não navega IVR de terceiro, e não tem transferência de chamada
  pra humano (`api/_app/_services/whatsapp/handoff.js` é só WhatsApp, desligado por padrão;
  `voice-forward.js` é gravação de OTP, não transferência).
  [Twilio](https://www.twilio.com/en-us/changelog/media-streams-now-supports-sending-dtmf-tones-to-a-call) · 5/15
- `2026-12-07` **Dapta (Dapti) levanta US$6mi seed** vendendo agendamento automático de
  reunião pra PME de serviço nos EUA/América Latina em espanhol (inbound, não outbound frio).
  O que ele automatiza — responder lead e marcar reunião sem humano — já existe na Olímpia
  (`prospect-agenda.js`/`prospect-booking.js`/`prospect-demo.js`); o gap real do projeto
  (`prospect-close.js`, julgamento de venda fechada) continua sem precedente técnico público
  em nenhuma fonte sobre Dapta. [Dapta](https://dapta.ai/blog-posts/dapta-raises-6m-seed-round/) · 5/15
- `2026-11-30` **Supabase CLI v3.0.0** — local-by-default, consentimento obrigatório pra mutar
  projeto hospedado, `[inbucket]` renomeado pra `[local_smtp]`. Confirmado por grep: o repo não usa
  o binário `supabase` em nenhum workflow/script (`scripts/apply-migration.js` fala `pg` direto);
  as 3 tabelas novas desde a mudança de exposição de Data API (30/10) já têm `GRANT` explícito desde
  antes disso. Zero exposição real. [Supabase](https://supabase.com/changelog/supabase-cli-v3) · 5/15
- `2026-11-30` **Outback lança Clube Outback** — fidelidade com dados+IA no app Meu Outback,
  >100 mil membros e 48% acima da meta no 1º mês (autodeclarado). Mesmo movimento do item de
  22/08 (McDonald's/guerra das reservas pelo dado do cliente), agora com exemplo brasileiro — mas
  de rede grande, não do independente que é o público do Seatable.
  [Mercado&Consumo](https://mercadoeconsumo.com.br/11/09/2026/foodservice/outback-lanca-programa-de-relacionamento-com-uso-de-dados-e-inteligencia-artificial/) · 5/15
- `2026-11-30` **Pretxt sai do stealth com US$5M seed** para supervisão de agentes de IA em
  runtime (intercepta e corrige ação antes de completar, escalona caso não previsto; "60x mais
  rápido que LLM-as-judge", autodeclarado). Toca o `focus_area` de guardrails — o `claim-linter`
  do Seatable (`settled`) só cobre mensagem de prospecção da Olímpia; confirmado por grep que
  Manager AI e mensagem de hóspede não passam por nenhum guard equivalente. Produto enterprise,
  early-access, sem via de integração com esta stack — nomeia a lacuna, não a resolve.
  [SecurityWeek](https://securityweek.com/pretxt-emerges-stealth-with-5m-seed-and-an-ai-supervision-tool) · 5/15
- `2026-11-23` **Tabbed (NY) integra pagamento Bluetooth + split de conta ao Toast POS** — caso
  único de 6 meses em Atlanta (>9min economizados/mesa, +24% gorjeta média, autodeclarado), sem
  sinal de Brasil. Toast não opera em SP — zero ameaça ao Racha hoje, mas mais uma confirmação do
  padrão split-bill-sobre-POS-americano (Resy+Toast, Square+OpenTable). [Webull](https://www.webull.com/news/15379706770711552) · 6/15
- `2026-11-23` **Twilio Conversation Relay ganha failover automático de STT/TTS** — recurso real
  e bem documentado, mas o Seatable usa Media Streams puro (`api/_voice-server/ws-server.js`,
  `api/twilio-voice-connect.js`), produto diferente; zero ocorrência de "ConversationRelay" no
  repo. Adotar exigiria trocar a arquitetura de voz inteira, não configurar um campo novo.
  [Twilio Changelog](https://www.twilio.com/en-us/changelog/conversation-relay-now-supports-speech-to-text-and-text-to-speec) · 5/15
- `2026-11-23` **Zest (SMS, pré-seed US$1,8M) reserva restaurante por texto com votação em grupo
  via OpenTable/Resy/SevenRooms** — do lado do comensal, não do restaurante; mesmo padrão já
  coberto em `BACKLOG.md#identidade-reserva-externa`. [TechCrunch](https://techcrunch.com/2026/10/30/zests-new-ai-agent-finds-restaurants-and-books-reservations-over-text/) · 5/15
- `2026-11-23` **Changelogs oficiais de rotina, sem ação pendente:** ElevenLabs corta preço do
  Scribe (STT) em todos os planos self-serve/Business e abre 39 ferramentas via MCP hospedado
  para construir/publicar agentes; Twilio dá GA ao Sticky Sender (fixa remetente WhatsApp por
  conversa) e muda como o nome de exibição do remetente WhatsApp é gerido no Console/API;
  Supabase desativa um subconjunto de cifras TLS 1.2 nas APIs HTTP (não afeta conexão direta a
  Postgres/pooler) e lança Correlated Logs; Vercel Functions passam a aceitar corpo de até
  20MiB (relevante para endpoints de upload como `manager-documents`/`import-history`). Nenhum
  exige ação agora. [ElevenLabs](https://elevenlabs.io/docs/changelog) · [Twilio](https://www.twilio.com/en-us/changelog/sticky-sender-whatsapp) · [Supabase](https://supabase.com/changelog) · [Vercel](https://vercel.com/changelog) · 5/15
- `2026-11-16` **Terceiro agregador brasileiro lança copiloto de gestão grátis via WhatsApp: a 99
  lança o Zesto** (SaaS de gestão/CRM/marketing com assistente de IA que monta pedido e cardápio
  no WhatsApp, 90 funcionalidades, já integrado aos ecossistemas 99/iFood, 1.000+ restaurantes
  ativos) — sem reserva de mesa, sem voz, números de cliente autodeclarados. Mesmo padrão do
  Toqan (iFood) já registrado: agregador grande oferecendo de graça o que o Seatable cobra, mas
  no segmento de pedido/cardápio, não reserva+voz+CRM de hóspede. [Mobile Time](https://www.mobiletime.com.br/noticias/14/10/2026/99-lanca-zesto-gestao/) · 5/15
- `2026-11-16` **SevenRooms anuncia Voice AI nativo (sem citar fornecedor — confirmado que NÃO é
  ElevenLabs, ao contrário do que a cobertura secundária sugeria)** — os números reais na própria
  página são de um único cliente (Casper Hospitality, 4 unidades nos EUA): 3.800 chamadas, 850
  couverts, US$28k de GMV — bem mais modestos que a cifra de "400 mil ligações/600+ restaurantes"
  que circulou em cobertura terceira e que não se confirma na fonte primária. [SevenRooms](https://sevenrooms.com/platform/VoiceAI/) · 5/15
- `2026-11-16` **Sharpi (Brasil) capta US$4M seed (NXTP/ONEVC, anjos Stone/iFood) para transformar
  conversa de WhatsApp de vendedor B2B em pedido de ERP (SAP/Totvs/Sankhya)** — não é restaurante
  nem CRM de hóspede, é automação de pedido B2B genérica; vale como mais um data point de capital
  brasileiro apostando em "WhatsApp + IA estrutura dado" como padrão de mercado, reforço indireto
  da `bets[0]`. [Dealroom](https://dealroom.co/news/147631-sharpi-raises-4m-seed-to-turn-whatsapp-chats-into-erp-orders/) · 5/15
- `2026-11-16` **PAR Technology (Punchh) lança Guest360, CDP que promete unificar dado de cliente
  entre drive-thru/kiosk/app** — não consegui abrir a fonte primária (403 em duas tentativas,
  QSR Magazine e Business Wire); G1 fraco, score travado em REGISTRAR independente do conteúdo.
  Já havia um PAR Technology DESCARTAR anterior (conference call, score 3) — este é lançamento de
  produto nomeado, vale reabrir se a fonte ficar acessível numa próxima passada. · 5/15, travado
- `2026-11-16` **Vercel marca Cron Jobs como "legacy feature" nos docs** (limite sobe de 40 para
  100 crons/projeto no Pro, mesmo billing de invocations, migração futura não especificada) —
  toca direto a regra crítica do `CLAUDE.md` sobre crons/invocations serem o que custa; vale
  revisitar quando a Vercel anunciar o que vem depois de "legacy". [Vercel docs](https://vercel.com/docs/cron-jobs/usage-and-pricing) · 6/15
- `2026-11-16` **Square Managerbot e Thanx RecoveryAI** — dois concorrentes adjacentes (PDV e
  CRM/loyalty) lançando agente proativo de operação; não consegui abrir nenhuma das duas fontes
  primárias (429 e 402 respectivamente) — G1 fraco, score travado em REGISTRAR. Ambos ecoam o
  padrão já registrado no item "agregador virou copiloto" (Delivery Hero, `DISCUTIR`) — candidatos
  a fundir com aquele item numa próxima passada, se a fonte abrir. · 5/15, travado
- `2026-11-09` **Fly.io sobe RAM de Machines de ~US$5 para US$6/GB-mês em 1º/out/2026** (CPU,
  volumes e egress sem mudança; confirmado em docs.fly.io/about/pricing e fly.io/pricing.md) —
  impacto real no `seatable-voice` (1 Machine always-on, 512MB, `fly.toml`) é de centavos/mês,
  não motivo para spike; reabre só de raspão a pergunta arquivada sobre sair da Fly.io.
  [Fly.io](https://docs.fly.io/about/pricing) · 6/15
- `2026-11-09` **Supabase teve blips reais de pooler/storage** em us-east-1 (9/out) e us-east-2
  (3/nov), atribuídos a provedor de nuvem — mas NÃO nas datas/região que um tracker terceiro
  alegou para 21-22/out e 2-4/nov; status oficial não confirma o recorte do scout, e nenhum
  incidente aparece nos 3 dias (07-09/11) de maior volume de commits desta série.
  [status.supabase.com](https://status.supabase.com/history) · 5/15
- `2026-11-02` **Yelp lança "Check for Me": a IA do app liga PARA o restaurante perguntando
  tempo de espera** (lançamento anunciado para "próximos meses", só EUA/iOS) — o cliente pede
  pelo app, a IA do Yelp telefona para a equipe e manda a resposta por SMS. Mesmo movimento do
  Yelp Host já mapeado (05/10). Ponto de contato real, sem ação hoje: se o telefone listado no
  Yelp for o mesmo número que o Seatable atende, essa ligação cairia em
  `api/twilio-voice-connect.js` sem triagem de chamador-robô, e a pergunta já tem handler pronto
  (`getWaitTime` em `api/_lib/tool-handlers.js:668`) — cenário IA-liga-pra-IA nunca testado, mas
  nenhum known_gap aberto por isso. [blog.yelp.com](https://blog.yelp.com/news/fall-product-release-2026/) · 6/15
- `2026-11-02` **Abrasel alerta que a alíquota padrão da reforma tributária pode chegar a ~30%
  para bares e restaurantes** — TCU fixou a referência da CBS em 11,35% (vs. 9,21% estimado
  antes); somada ao IBS de 18,70%, o desconto de 40% do setor incide sobre a referência, não
  sobre o total. Senado tem até 15/dez para fixar a taxa. Macroeconômico, sem âncora de código.
  [muitainformacao.com.br](https://muitainformacao.com.br/negocios/novo-imposto-preocupa-bares-e-restaurantes-e-pode-elevar-precos-e-reduzir-empregos-alerta-abrasel/) · 6/15
- `2026-11-02` **Vocca (saúde) capta US$20M Série A para IA que atende telefone de clínica
  médica** — fora do vertical restaurante, mas mesmo mecanismo estrutural de `focus_areas`
  ("AI phone answering") que qualquer concorrente de voz de reserva replica; cross-vertical, sem
  menção a restaurante ou Brasil. [HIT Consultant](https://hitconsultant.net/2026/10/05/vocca-raises-20m-series-a-norrsken-vc-ai-phone-assistant-medical-practices/) · 5/15
- `2026-11-02` **Chefia (BR) capta rodada para gestão financeira de food service** —
  adjacente (financeiro, não reserva/CRM/voz), meta de 200 mil+ donos de restaurante até fim de
  2026; disputa orçamento de tecnologia do mesmo público, não atenção do telefone.
  [Startupi](https://startupi.com.br/chefia-capta-r-1-milhao-solucoes-financeiras/) · 5/15
- `2026-11-02` **Gemini passa a fazer/alterar/cancelar reserva via OpenTable dentro do próprio
  app** ("Reserve with Google" dentro do Gemini) — concorrente adjacente de reserva por agente
  conversacional; data exata de disponibilidade não confirmada na página oficial do Google.
  [Google Support](https://support.google.com/gemini/answer/17090712) · 6/15
- `2026-11-02` **Stripe aceita Pix no Brasil desde ago/2025, via parceria com EBANX** — fato
  antigo (achado agora), relevante porque fura a premissa de que "processar Pix exige sair do
  Stripe"; não confirmado se o caminho cobre Stripe Connect (modelo do Seatable) ou só checkout
  direto — vale checar antes de tratar como resposta ao `known_gap` de ausência de Pix.
  [Finextra](https://www.finextra.com/newsarticle/46431/stripe-businesses-can-now-accept-pix-in-brazil) · 6/15
- `2026-10-26` **Fly.io teve 27 incidentes entre 15/09 e 25/10, três em GRU, zero em CDG** —
  confirmado em `status.flyio.net/history`: GRU teve problema de state database (24/09), rede
  (29/09, 22min) e capacidade de criação de Machines (20/10); CDG (região primária de
  `seatable-voice`, confirmada hoje em `fly.toml`) não aparece em nenhum incidente da janela. O
  único evento multi-região ("Degraded Edge Performance", 22/10, ~10min) não nomeia quais regiões.
  Não decide o item arquivado "roda em Paris" (2026-09-01) — se algo, pesa contra mudar pra GRU às
  pressas, já que GRU também não ficou livre de incidente. `fly.toml` continua apontando o build
  para `api/voice-server/Dockerfile`, caminho que não existe (confirmado hoje). [Fly.io
  Status](https://status.flyio.net/history) · 6/15
- `2026-10-26` **Dextr AI capta US$6,7M seed (Elevation Capital) para agentes de voz em
  hotelaria** — "Daisy" reserva por voz em 90+ idiomas, "Alfred" cuida de pedido/reclamação de
  hóspede; >1M interações/mês autodeclaradas em centenas de propriedades franqueadas (Hilton,
  Wyndham, Best Western, IHG). Mesmo padrão estrutural do Seatable (agente de voz + memória de
  hóspede), em hotelaria americana, estágio seed. [Inc42](https://inc42.com/buzz/dextr-ai-raises-6-7-mn-to-build-ai-agents-for-hospitality-industry/) · 7/15
- `2026-10-26` **Fiserv/Clover lança "Clover Reserve powered by Tabit"** — parceria exclusiva
  com a Tabit (POS "AI-first" de hospitalidade) para fine-dining: pacing de pratos, gestão de
  salão, conta na mesa. Zero número, zero data confirmada, só cobertura secundária (sem release
  primário encontrado) — teto REGISTRAR por G1 fraco, independente do score. Nome novo no mapa de
  POS-com-IA americano. [Glenbrook](https://glenbrook.com/payments_news/fiserv-expands-clovers-restaurant-portfolio-with-new-fine-dining-solution-clover-reserve-powered-by-tabit/) · 5/15, travado
- `2026-10-19` **Twilio Voice Integrity cobre as três maiores operadoras dos EUA (beta, Voice
  API)** — registro de número para reduzir marcação como spam em ligações legítimas; relevante
  para o volume de ligações outbound do Seatable (lembretes por telefone, briefings do Manager
  AI via canal `phone_call`), mas sem caso conhecido de call marcada como spam hoje — capacidade
  sem demanda confirmada. [Twilio](https://www.twilio.com/en-us/changelog/elevenlabs-voices-for-say-is-now-public-beta) · 7/15
- `2026-10-19` **Supabase desativa cifras TLS 1.2 antigas nas HTTP APIs de projeto em
  2026-11-10** — ação com prazo: clientes sem suporte TLS moderno param de conectar. Node ≥18 e
  `@supabase/supabase-js` atuais negociam TLS 1.3 por padrão; risco real parece baixo, mas vale
  checagem de 10 minutos antes do prazo. [Supabase](https://supabase.com/changelog) · 6/15
- `2026-10-19` **Deliverect integra catálogo ao Yext Knowledge Graph para "AI search"** —
  segunda evidência (depois de Google Ask Maps/Square/Toast, 06/ago) de que "catálogo de
  restaurante legível por agente de IA" virou padrão de mercado — mas é press release puro, sem
  mecanismo, sem IA nomeada como consumidora, números institucionais inconsistentes (80k vs 85k
  locais). Reforça sem acrescentar urgência nova ao spike já aberto
  `BACKLOG.md#ucp-catalogo-legivel` (`api/square.js::handleCatalogSync`, `api/_lib/seo-schema.js`).
  [FastCasual](https://www.fastcasual.com/press-releases/deliverect-and-yext-partner-to-keep-restaurant-data-accurate-across-every-digital-surface-including-ai-search/) · 6/15
- `2026-10-19` **Kutlerri.ai capta US$4M para "time de agentes de IA" de receita/custo de
  restaurante** — produto âncora é um Catering Sales Agent com pricing **performance-based**
  (não assinatura) — modelo de monetização diferente do SaaS fixo do Seatable, vale registrar
  como data point de modelo de negócio alternativo. [QSR Magazine](https://www.qsrmagazine.com/news/kutlerri-ai-raises-4-million-to-put-a-team-of-ai-agents-to-work-on-restaurant-revenue-and-cost/) · 5/15
  **Atualização 2026-12-28 (score revisado para 8/15, ainda REGISTRAR):** a cofundadora
  descreve o mecanismo em entrevista (FastCasual/Dealroom, já que a QSR original devolveu
  403): cobra um percentual do ganho que cada agente gera ou do custo que elimina — "our fee
  comes out of the line it earns" — sem metodologia pública de medição de causalidade. Caso
  único citado (restaurante RASA, US$450mil em receita de catering em 10 meses) é
  autodeclarado. Isto é a objeção mais comum do público do Seatable ("por que assinar se não
  sei se funciona") virando produto real em outra empresa, não só tese — toca a tabela
  "Pricing Plans" do `CLAUDE.md` (assinatura fixa R$497–2.997) e `api/_app/_lib/stripe-usage-
  reporter.js` (billing metrado conta evento, não mede ganho incremental). Ainda sem presença
  no Brasil e sem spike técnico executável em 2 semanas — fica REGISTRAR, não sobe a DISCUTIR,
  mas a pergunta de posicionamento existe: vale um dia explorando pricing por performance para
  parte do funil comercial, ou isso quebra a previsibilidade de receita que o billing metrado
  foi desenhado para manter? [FastCasual](https://www.fastcasual.com/news/kutlerriai-raises-4m-to-expand-ai-agents-for-restaurant-sales-costs/)
- `2026-10-19` **Flai capta US$27M Série A (Base10, Toyota Ventures, YC) — CRM nativo em IA +
  agentes de telefone/texto para concessionárias de carros** — mesmo padrão estrutural
  (CRM+agente de voz/texto verticalizado) do Seatable, vertical diferente (automotivo, não
  restaurante) — sem overlap direto, reforça só a tese geral de "CRM+voz verticalizado" como
  categoria financiável. [Dealroom](https://dealroom.co/news/160361-flai-lands-27m-series-a-as-ai-dealership-software-books-50-000-appointme/) · 5/15
- `2026-10-19` **Vercel Daemons entra em beta público** (processos de longa duração: filas,
  workers, CI runners self-hosted, cobrança por Active CPU + Provisioned Memory) — primitivo
  novo fora do modelo serverless-por-invocação; nenhum uso óbvio hoje (crons já consolidados em
  3 despachantes por teto de `maxDuration`, voz já roda fora da Vercel via Fly.io), mas vale
  lembrar na próxima revisão de arquitetura de cron. [Vercel](https://vercel.com/changelog) · 5/15
- `2026-10-19` **Swiggy lança assistente de IA "Guru" para parceiros-restaurante na Índia** —
  copiloto de operação via chat único (vendas, anúncios, descontos, cardápio), mesmo padrão já
  registrado via Delivery Hero/Owner.com — geografia sem overlap (Índia), reforça só a tese de
  que "copiloto do dono via chat" virou categoria, não ameaça direta.
  [Business Today](https://www.businesstoday.in/latest/trends/story/meet-swiggys-new-ai-assistant-guru-that-helps-restaurants-manage-business-from-one-chat-549634-2026-08-17) · 4/15
- `2026-10-19` **Supabase: Scoped Personal Access Tokens atinge GA** — permissões por
  projeto/organização para Management API/MCP/CLI, em vez de PAT de conta inteira; aplicável a
  `scripts/apply-migration.js` e qualquer automação de CI que hoje use PAT amplo — melhoria de
  higiene de credencial, não urgente. [Supabase](https://supabase.com/changelog) · 4/15
- `2026-10-19` **Vercel AI Gateway lança "Token Pass"** (US$30/mês por US$80 de crédito em
  modelos open-weight) — pacote de roteamento de LLM concorrente ao uso de OpenRouter; sem ação
  necessária (o Seatable usa OpenRouter direto, não AI Gateway), mas é o tipo de oferta que pode
  comprimir a vantagem de custo do provedor único no médio prazo.
  [Vercel](https://vercel.com/changelog) · 4/15
- `2026-10-12` **Apéro capta US$5M (Valsoft/Now Book It) para recepcionista de IA bilíngue
  (FR/EN) no Québec** — reserva, mesa, waitlist, perfil de cliente, anti-no-show e IA 24/7 por
  telefone; puro press release, zero métrica própria. Mercado sem overlap com SP/Brasil; mais um
  ponto na saturação de "AI phone answering" (ao lado de Medicall, Ringg, Palona, Arini).
  [Newswire](https://www.newswire.com/news/now-book-it-makes-a-series-a-investment-of-5m-in-apero-an-ai-powered-restaurant) · 6/15
- `2026-10-12` **Stripe versão "endive" (30/09) quebra Connect Accounts v2 / Account Links v2 /
  SEPA** — status `rejected` em capabilities v2, remoção de `configurations` em Account Links v2,
  padronização de `sepa_debit_payments.creditor_id`. `api/stripe-connect-onboarding.js` usa só
  Accounts v1 Standard + Account Links v1, sem fixar `apiVersion` em código — zero efeito hoje.
  [Stripe](https://docs.stripe.com/changelog/endive/2026-09-30/rejected-accounts-v2-capabilities.md) · 6/15
- `2026-10-12` **Vercel renomeia "Edge Requests" para "CDN Requests"** na fatura (preço e medição
  inalterados, só `ServiceName` muda) e a CDN para de cachear resposta com `Vary: Cookie` — repo
  não usa nenhum dos dois mecanismos (`api/_lib/cors.js` só usa `Vary: Origin`).
  [Vercel](https://vercel.com/changelog/edge-requests-are-now-called-cdn-requests) · 6/15
- `2026-10-12` **Inworld compra Ultravox (ex-Fixie)** por valor não revelado, levando a camada de
  turn-taking/interrupção de voz real-time para o próprio stack TTS/STT — consolidação no mesmo
  mercado do ElevenLabs/OpenAI Realtime, mas sem contato com o código do Seatable (zero ocorrência
  de Inworld/Ultravox/Fixie no repo). [Inworld](https://inworld.ai/blog/inworld-acquires-ultravox) · 5/15
- `2026-10-12` **Bird capta US$450M em dívida e lança "Agentic Harness"** — servidor MCP + CLI
  dando a agentes de IA (Claude, ChatGPT, Cursor) acesso a WhatsApp/voz/email/eSIM sem integração
  custom. CPaaS virando infra de agente, mesmo padrão já visto na Gupshup (04/09); sem preço, sem
  cliente nomeado, sem menção à Twilio. [Bird](https://bird.com/blog/bird-450-million-financing-agentic-harness) · 6/15
- `2026-10-05` **IAMenu (cardápio digital BR) anuncia atendente de IA por voz+WhatsApp** sobre a
  base de clientes que já tem — mas é pré-lançamento puro ("em breve" repetido 6x na página), sem
  preço, sem cliente nomeado, sem data. Primeiro concorrente *brasileiro* nomeado atacando o canal
  exato do Seatable (voz+WhatsApp+reserva) — vale reabrir se a página mudar para "disponível agora"
  com preço ou cliente. [iamenu.ai](https://www.iamenu.ai/pt/atendente-virtual-ia-restaurante) · 6/15
- `2026-10-05` **OpenRouter lança Batch API** (até 50% off, SLA 24h via endpoint próprio de
  polling) — os únicos jobs LLM do repo que tolerariam assincronia (`generate-reflections.js`,
  juiz de CNPJ da Olímpia) somam no máximo ~20-30 chamadas/dia; economia de centavos/mês não paga
  reescrever o cliente síncrono de `ai-client.js`. [OpenRouter](https://openrouter.ai/blog/batch-api/) · 7/15
- `2026-10-05` **Vercel AI Gateway soma STT/TTS da Microsoft** (mai-voice-2.1, mai-transcribe-2,
  pt-BR confirmado) — mas são primitivos de áudio em *public preview, não recomendado para
  produção*, sem VAD/turn-taking/barge-in embutidos; não substitui o motor conversacional de
  ElevenLabs/OpenAI Realtime no pipeline real de telefonia. [Vercel](https://vercel.com/changelog/microsoft-ai-models-are-now-available-on-ai-gateway) · 7/15
- `2026-10-05` **Twilio limita a Content API de templates** (100 RPS create/fetch/delete, 20 RPS
  list/update, HTTP 429) — é a API de gestão de template, não a de envio; o repo nunca cria/lista
  templates via API (só usa `contentSid` fixo via env var), zero arquivo afetado. **Não é o mesmo
  mecanismo de `BACKLOG.md#twilio-bulk-lembretes`** (aquele é sobre a Bulk Messaging API, de envio) —
  registrado para não confundir os dois no futuro. [Twilio](https://www.twilio.com/en-us/changelog/content-api-rate-limits) · 5/15
- `2026-10-05` **ElevenLabs dobra valuation para US$22bi** via tender de funcionários (US$300M,
  Wellington/T. Rowe Price) — não é rodada primária, é reprecificação de mercado; sinal de saúde e
  poder de precificação do fornecedor de voz padrão do Seatable, sem ação imediata.
  [TechCrunch](https://techcrunch.com/2026/09/30/ai-voice-startup-elevenlabs-doubles-valuation-to-22b/) · 5/15
- `2026-10-05` **Clay capta US$115M Série D a US$7,1bi** (plataforma de prospecção/GTM) — maior
  sinal de capital em "prospecção outbound com IA" do período, mas sem especificidade de Brasil ou
  restaurante; a Olímpia já é mais vertical que isso.
  [FinSMEs](https://www.finsmes.com/2026/09/clay-raises-115m-in-series-d-funding.html) · 7/15
- `2026-10-05` **Presto Phoenix capta US$10M** para expandir voice AI de drive-thru QSR americano
  (parceiro ElevenLabs/Bluejay) — mesma camada de voz, geografia/segmento diferente do Seatable;
  distinto da integração Presto+Toast já registrada em 21/09.
  [Presto](https://presto.com/presto-raises-10-million-to-accelerate-voice-ai-leadership/) · 5/15
- `2026-10-05` **OpenRouter abre Security Center** (auditoria de chaves entre workspaces, IP
  allowlist) — hardening de conta no provedor único de LLM; sem ação óbvia hoje, mas é o tipo de
  controle que vale ligar se o Seatable crescer o número de pessoas com acesso a chaves de produção.
  [OpenRouter](https://openrouter.ai/blog/security-center/) · 7/15
- `2026-10-05` **American Express conecta Resy ao Claude (Anthropic)** — achado tardio: a fonte é
  de 24/04/2026, 6 meses atrás, e não tinha sido capturado por nenhuma passada anterior. Mesmo
  mecanismo de reserva-por-agente-conversacional que outros itens já registraram (Meta Muse+
  OpenTable, Yelp no ChatGPT) — contexto, não fato novo, mas registra a lacuna de captura.
  [American Express](https://www.americanexpress.com/en-us/newsroom/articles/travel-and-dining/american-express-partners-with-anthropic-to-make-u-s--resy-resta.html) · 6/15
- `2026-10-05` **Yelp Host passa de 1 milhão de chamadas**, soma reserva direta no OpenTable e
  retirada por voz — atualização de métrica/feature de concorrente já registrado (preço US$249/mês
  em `BACKLOG.md#identidade-reserva-externa`), não mecanismo novo.
  [Yelp](https://blog.yelp.com/news/yelp-host-voice-ai-adds-opentable-reservations-and-takeout-ordering-for-restaurants/) · 5/15
- `2026-09-21` **Presto (parceira ElevenLabs) entra no Toast Partner Ecosystem** para
  pedido de voz virar KDS direto no drive-thru — mais um data point do padrão "voz de
  terceiro pluga em POS dono do pagamento", já decidido na `bets[0]`; QSR americano, fora
  do segmento e geografia do Seatable. [BusinessWire](https://www.financialcontent.com/article/bizwire-2026-9-21-presto-announces-integration-with-toast-to-expand-voice-ai-for-drive-thru-automation) · 5/15
- `2026-09-21` **OpenRouter lança shell/sandbox nativo para tool-calling** — container
  Linux hospedado, $0,0001/s, beta. Sem uso concreto na Olímpia hoje: scraping/parsing
  resolvido deliberadamente com `fetch()`+regex determinístico, não raciocínio livre de
  LLM. [OpenRouter](https://openrouter.ai/blog/announcements/shell-tool/) · 5/15
- `2026-09-18` **Supabase Advisors ganha aba Health** — taxa de erro por serviço
  (Auth/Storage/Edge Functions/Data API) com severidade e link de investigação. Auth e
  Data API já são probados ativamente em `api/_lib/integration-probes.js`; o repo não usa
  Edge Functions. [Supabase Changelog](https://supabase.com/changelog/50577-health-check-advisors) · 7/15
- `2026-09-17` **iFood lança Toqan** — BI conversacional grátis via WhatsApp para os 500 mil
  restaurantes parceiros do iFood (vendas, cancelamento, reputação). Cobre o mesmo espaço
  que o Manager AI do Seatable já cobre pago, mas com dado de delivery do iFood, não de
  reserva/CRM de salão. [Canaltech](https://canaltech.com.br/apps/ifood-lanca-ia-que-ajuda-restaurantes-a-vender-mais-e-envia-relatorios-pelo-whatsapp/) · 7/15
- `2026-09-15` **Crédito Resy da Amex passa a valer em restaurantes ex-Tock** — selo "Resy
  Credit eligible", rollout gradual. É benefício de cartão sobre inventário Tock unificado,
  sem menção a Toast/Digital Chits nesta peça específica; sem API, sem paralelo BR.
  [The Points Guy](https://thepointsguy.com/news/amex-resy-credit-tock-restaurants/) · 5/15
- `2026-09-07` **ElevenLabs: detecção de secretária eletrônica (AMD) + API de tickets por
  workspace** — escopado para outbound/batch calling; a telefonia ElevenLabs do Seatable é
  100% inbound (`register-call`), então nenhum dos dois toca o repo hoje.
  [ElevenLabs Changelog](https://elevenlabs.io/docs/changelog/2026/9/7) · 5/15
- `2026-09-09` **ElevenLabs negocia tender offer a ~US$22bi**, dobrando o valuation do Series D
  fechado em 04/02/2026 (US$11bi, US$500M, liderado por Sequoia) — é venda secundária, não injeta
  capital novo, e nenhuma fonte confirma mudança de preço/SLA. Fornecedor único de voz padrão do
  Seatable (`VALID_ENGINES` em `api/voice-engine-settings.js`); trajetória US$3,3bi→6,6bi→11bi→22bi
  em ~18 meses é sinal de poder de precificação crescente. [TheNextWeb](https://thenextweb.com/news/elevenlabs-tender-offer-22-billion-valuation) · 7/15
- `2026-09-09` **OpenRouter lança US In-Region Routing** — roteamento restrito a EUA ou UE, só nos
  planos Business/Enterprise; sem região Brasil, não resolve LGPD nem muda nada para o Seatable
  hoje. [OpenRouter](https://openrouter.ai/blog/announcements/us-in-region-routing/) · 7/15
- `2026-09-09` ~~Resy desativa conta cujo agente Instinct disparou 200–375 req/hora~~ —
  **superado em 28/09 por PROTOTIPAR 11/15, ver `BACKLOG.md#ia-liga-pro-restaurante`.** A
  história virou maior e a âncora inverteu: não é mais sobre o Seatable agindo como bot
  contra a Resy (isso continua sem âncora), é sobre IAs de terceiros — Instinct, agora com
  Série C de US$1bi/US$10bi, e o Gemini "Call for Me" do Google — **ligando pra dentro** do
  próprio pipeline de voz do Seatable (`api/twilio-voice-connect.js`,
  `api/_voice-server/`).
- `2026-09-09` **Vercel Password Protection passa de US$150/mês por time pra US$20/mês por
  projeto (Pro)** — o repo não usa a feature hoje (grep vazio por `password.protect`/
  `VERCEL_PASSWORD`); produção é pública por design. Relevante só se algum dia quisermos proteger
  um preview/staging isolado. [Vercel](https://vercel.com/changelog/password-protection-now-costs-20-per-project-per-month-on-pro) · 5/15
- `2026-09-10` **IN BCB 746 tira do Pix por aproximação seu limite próprio** (vig. 01/10/2026),
  funde ao teto geral de R$200/R$1.000 por dispositivo não cadastrado (regra em si de 2024) — zero
  âncora: Pix não passa por nenhum fluxo de pagamento do Seatable, e o único canal Racha→Seatable
  (`api/racha-notify.js`) é KYC/dinheiro do recebedor, não limite do pagador.
  [BCB](https://www.bcb.gov.br/estabilidadefinanceira/exibenormativo?tipo=Instru%C3%A7%C3%A3o%20Normativa%20BCB&numero=746) · 5/15
- `2026-08-28` **iFood/Zoop leva pagamento no chat ao Ailo** — protocolo próprio "a partir de
  open-source" da Zoop (não é o AP2 do Google, já registrado via Cielo em 07/09), Pix/cartão com
  um botão dentro do WhatsApp, sem número de adoção; expansão a Decolar/Sympla/OLX é roadmap, não
  fato. Mesma família da "Cris" (concorrente direto já registrado).
  [mobiletime.com.br](https://www.mobiletime.com.br/noticias/28/08/2026/ifood-pagamento-agentico/) · 6/15
- `2026-09-09` **Twilio `<Say>` ganha vozes ElevenLabs** (Public Beta) — TTS unidirecional só para
  prompts estáticos; não é alternativa ao pipeline Media Streams→Fly.io, só cosmética possível na
  ligação de briefing (`api/_lib/briefing-sender.js:91`).
  [Twilio changelog](https://www.twilio.com/en-us/changelog/elevenlabs-voices-for-say-is-now-public-beta) · 5/15
- `2026-09-07` **SoundHound fecha aquisição da LivePerson por ~US$43M** (EV ~US$250M), unindo a voz
  agêntica da SoundHound (já vende para drive-thru de QSR americano) com a mensageria enterprise da
  LivePerson (25 do Fortune 100) numa plataforma "omnichannel" via OASYS. Zero menção a reserva de
  mesa, atendimento de salão, WhatsApp ou Brasil no 8-K. [SEC 8-K](https://www.sec.gov/Archives/edgar/data/1840856/000121390026097712/ea030469101ex99-1.htm) · 7/15
- `2026-09-07` **Fly.io (host do WebSocket de voz, app seatable-voice) levanta US$25M Série D** e
  troca CEO — o fundador Kurt Mackey vira conselheiro, entra Scott Johnston (ex-Docker), com pivô
  declarado para infra "agent-native" (Sprites). Release oficial não toca região nem preço; o
  known_gap de `primary_region='cdg'` (Paris) para restaurante de SP segue sem sinal, positivo ou
  negativo. [Fly.io](https://fly.io/news/fly-io-launches-computers-for-agents/) · 7/15
- `2026-09-07` **OpenAI lança gpt-realtime**, modelo de produção que substitui o
  `gpt-4o-realtime-preview` hardcoded em `api/_voice-server/backends/openai-realtime.js:14` — promete
  melhor adesão a instruções/tool-calling, -20% de preço, duas vozes novas (Cedar, Marin). Um issue
  aberto no GitHub da OpenAI (sem resposta) relata que Cedar/Marin ignoram instrução do agente — o
  oposto do claim central. Fonte primária devolveu 403 duas vezes; teto travado em REGISTRAR por G1
  apesar do score bruto (10) apontar para DISCUTIR — vale reabrir quando a página responder.
  [openai.com](https://openai.com/index/introducing-gpt-realtime/) · 10/15, travado
- `2026-09-07` **ElevenLabs lança CLI 1.0 GA** (agents-as-code, branches, testes locais, push/pull de
  config de agente) — o repo integra por `fetch()` cru em `elevenlabsAgentService.js` e já versiona
  agente via API própria (`createBranch`/`deployTrafficSplit`, usada por `voice-experiments.js`); a
  CLI seria um segundo caminho paralelo, não upgrade do atual. [ElevenLabs](https://elevenlabs.io/docs/changelog/2026/8/24) · 7/15
- `2026-09-07` **Medicall (Coreia) capta seed para agente de voz 24h em clínica odontológica** —
  booking, remarcação, recall automatizado; métricas de 100% de resposta e +16% de receita são
  autodeclaradas pelo próprio site. Categoria saturada (Arini, CallHero, Peerlogic, Viva AI,
  GetHelpdesk.AI no mesmo nicho) — mais um data point de que "atender telefone com IA" virou feature
  genérica, ecoando o `bets[0]` já revisado. [dentalcall.kr](https://dentalcall.kr/en/) · 5/15
- `2026-09-07` **Fresha lança gestor de reputação cross-platform com IA** (centraliza Google+Fresha
  reviews, rascunha resposta, fila com auto-postagem por regra) — 140 mil parceiros de beleza/
  wellness, integração Google sem custo. Ecoa o padrão já visto no item Delivery Hero (rascunho de
  resposta a review dentro do copiloto do dono). Fonte primária bloqueada em três espelhos — teto
  REGISTRAR por G1. [Businesswire](https://www.businesswire.com/news/home/20260820599425/en/Fresha-Centralizes-Cross-Platform-Reviews-with-New-AI-Powered-Online-Reputation-Manager) · 5/15, travado
- `2026-09-07` **Cielo lança "Assistente de Compras" com Gemini Enterprise Agent Platform e o
  protocolo aberto AP2 do Google** — compra e pagamento tokenizado dentro do chat, métricas só
  projetadas ("até" 60% menos tempo de checkout), sem piloto nomeado. Sinal de adquirente brasileiro
  adotando pilha americana para pagamento agentic — o inverso do padrão em `bets[2]`, mas vertical
  de e-commerce geral, zero overlap de cliente com o Seatable. [blog.cielo.com.br](https://blog.cielo.com.br/produtos-e-servicos/assistente-de-compras-cielo/) · 5/15
- `2026-09-01` **Takeat (ES) captou R$15M em 02/02/2026** (DGF/Quartzo/FUNSES; 3.000 casas
  autodeclaradas) para PDV + delivery + KDS + fiscal + CRM com IA de WhatsApp — **sem reserva e sem
  voz**. Não invalida a `bets[2]`, que fala de players *americanos*; arranha a premissa de que o
  espaço está vazio. O que interessa é o canal: compraram distribuição por comunidade (Marcelo
  Marani, Donos de Restaurantes), que compete com o outbound frio da Olímpia pelo mesmo dono — sem
  nenhum número de conversão publicado. [Startups.com.br](https://startups.com.br/negocios/rodada-de-investimento/capixaba-takeat-capta-r-15m-para-emplacar-saas-para-restaurantes/) · 7/15
- `2026-09-01` **Stripe remove `payment_method_types` de Payment/SetupIntents — em versão *preview*,
  não GA.** O repo não fixa `apiVersion` em nenhuma das 15 inicializações, então roda no default
  estável `2025-09-30.clover` do `stripe@19.1.0`, e seus dois PaymentIntents já usam
  `automatic_payment_methods`. Nada a migrar até optar pelo preview. O bloqueio irmão de Connect
  atinge só plataformas **novas** com direct charge sobre contas legacy — `stripe-connect-onboarding.js`
  cria `type: 'standard'` com destination charge. [Stripe](https://docs.stripe.com/changelog/dahlia/2026-08-26/removes-payment-method-types-parameter-from-payment-intents-setup-intents) · 6/15
- `2026-09-01` **Twilio rotaciona o certificado end-user de todos os endpoints REST em 09/09/2026**,
  mantendo raiz e intermediária. O repo não faz pinning nem carrega bundle de CA: zero
  `.pem`/`.crt`, zero `NODE_EXTRA_CA_CERTS`, SDK `twilio@^5.10.3` sem cliente HTTP custom nos 11
  call sites. Nada a fazer. *Achado lateral: `scripts/apply-migration.js:53` roda com
  `ssl: { rejectUnauthorized: false }` numa conexão Postgres do Supabase.*
  [Twilio](https://www.twilio.com/en-us/changelog/REST-API-endpoints-rotated-September-9,-2026) · 5/15
- `2026-09-01` **ElevenLabs: Procedures em GA** — triado em 2026-09-07, virou
  `[DISCUTIR 10/15]` na seção "Em aberto" (não resolve o known_gap de tools ausentes sozinho).
- `2026-09-01` **`context_usage` da ElevenLabs NÃO fecha o buraco de instrumentação de voz** — reporta
  modelo, tokens do prompt e limite de contexto (custo e inchaço), não latência nem barge-in. E é
  evento de *cliente realtime*: o caminho PSTN deste repo entrega a chamada ao pipeline gerenciado
  (`api/twilio-voice-connect.js:286`), então só chegaria no widget da demo — onde o allowlist
  `client_events` nem o inclui. [ElevenLabs](https://elevenlabs.io/docs/changelog/2026/8/24) · 4/15

- `2026-08-31` **Ringg (Índia) capta US$10M, expande voz para WhatsApp/chat** — mesma tese do
  `bets[0]` (voz virando plataforma multicanal), mas horizontal (fintech/e-commerce/healthcare:
  Cred, Groww, Flipkart, Practo) e fora do Brasil — sinal mais fraco que o caso Palona (restaurante,
  EUA), já em DISCUTIR. Números de volume e clientes são autodeclarados pelo founder.
  [TechCrunch](https://techcrunch.com/2026/08/25/indias-ringg-gets-backing-from-peak-xv-as-it-pushes-voice-ai-past-the-phone-call/) · 5/15
- `2026-08-31` **Banco Central estuda usar recebíveis futuros do Pix como garantia de crédito, Pix
  internacional e reforço de antifraude por IA** — toca o fluxo de caixa de qualquer restaurante que
  recebe majoritariamente por Pix; nenhuma âncora de código hoje (Seatable não processa Pix
  diretamente, só Stripe Connect). [Agência GBC](https://agenciagbc.com/2026/08/29/banco-central-estuda-mudancas-no-pix-que-podem-transformar-pagamentos-no-brasil/) · 6/15
- `2026-08-31` **Pix já é 20,5% das vendas presenciais de bares e restaurantes no Brasil** (vs. 16,5%
  em 2024), pesquisa Abrasel — adesão maior em negócios pequenos (30,4% até R$130mil/ano). Dado de
  mercado que reforça a lacuna: o Seatable não aceita Pix em nenhum fluxo de depósito/pagamento.
  [Agência Brasil](https://agenciabrasil.ebc.com.br/economia/noticia/2026-08/pix-amplia-participacao-nos-pagamentos-em-bares-e-restaurantes) · 6/15
- `2026-08-31` **Agente de cobrança por IA da TIM no WhatsApp chegou a 2 milhões de clientes**, com
  25% dos acordos fechados fora do horário comercial — case de referência de agente conversacional
  autônomo em produção no Brasil, fora do escopo de restaurante mas prova de escala local para o
  padrão que o Manager AI/Olímpia já seguem. [Mobile Time](https://www.mobiletime.com.br/noticias/19/08/2026/tim-ia-whatsapp-cobranca/) · 6/15
- `2026-08-25` **ANPD notificou 22 plataformas sob os Decretos 12.975/12.976 e o ECA Digital** — 13 de rede social/mensageria e 9 de loja de app / IA generativa (inclui Claude, ChatGPT, Gemini, Meta AI), com 10 dias úteis para responder sobre prevenção a conteúdo criminoso. **Não alcança este projeto:** o critério é difusão ou intermediação *pública* de conteúdo de terceiros, e a notificação restringe o WhatsApp aos "canais públicos" — funcionalidade que nenhum dos três adapters toca. Base legal é Marco Civil/ECA, não LGPD. Interessa como mudança estrutural: a ANPD passou de normatizadora a fiscal operacional, nomeando fornecedores de IA. [ANPD](https://www.gov.br/anpd/pt-br/assuntos/noticias/anpd-avalia-como-plataformas-digitais-atuam-para-prevenir-conteudos-criminosos-e-proteger-criancas-e-mulheres-na-internet) · 7/15
- `2026-08-25` **"SaaSpocalypse": rede de 8 lojas construiu o próprio pacote de ops com LLM** — a Keva fez onboarding, checklists e previsão de inventário internamente e projeta US$ 30 mil/ano de economia em assinaturas. Três ressalvas que esvaziam a manchete: n=1, economia **projetada e não medida**, e o construído é ops de rede — não reserva, não voz, não CRM de cliente. Starbucks e Mod Pizza estão no título só por serem as outras manchetes do mesmo episódio de podcast. Se morde alguém, morde SaaS de ops multi-unidade, não atendimento por voz para independente que não tem time técnico. [NRN](https://www.nrn.com/quick-service/starbucks-mod-pizza-and-the-potential-for-a-saaspocalypse) · 5/15
- `2026-08-25` **Vercel troca o toggle "Sensitive" por tipos Config e Secret** — variáveis existentes migram sozinhas, flags `--sensitive`/`--no-sensitive` seguem mapeando, sem prazo e sem impacto em runtime. O único efeito real: a policy de time "Enforce Sensitive Environment Variables" **deixou de ser aplicada** pela CLI, substituída por "Separate Production Secret Values" — relevante só porque o `update-vercel-env.sh` da raiz escreve env vars direto em produção. [Vercel](https://vercel.com/changelog/environment-variables-now-use-config-and-secret-types) · 6/15
- `2026-08-24` **Brendi capta US$ 6,6 mi para pedido por WhatsApp** — 7.100 casas e 420 mil pedidos/semana autodeclarados, o que dá ~8,5 pedidos por dia por restaurante; 85% da base em cidades pequenas; anjo Patrick Sigrist (iFood). É delivery próprio, não reserva nem voz telefônica. **Não invalida a `bets[2]`** — a aposta fala de players *americanos* subatenderem o Brasil, e uma startup brasileira crescendo confirma a premissa. Ocupa o ativo transacional e o topo do funil da Olímpia. *Teto REGISTRAR pela trava G1: nenhuma fonte primária abriu — o site bloqueou com Cloudflare em duas tentativas e os três veículos repetem o texto da empresa palavra por palavra.* [cobertura](https://www.latamrepublic.com/brendi-lands-us-6-6m-led-by-propel-ventures-to-transform-restaurant-ordering/) · 9/15, travado
- `2026-08-24` **Salão Abrasel, 15–16/09 na Bienal do Ibirapuera** — 1ª edição, entrada grátis para associado, expectativa *do organizador* de 12 mil visitas de donos de bar e restaurante; apresentado por Ambev, Keeta e Stone. A vitrine de IA é só back-of-house (estoque, CMV, cocção) — nenhum expositor faz voz, reserva ou CRM. Nenhum arquivo do repo muda; é decisão de agenda e expira em 16/09.
  **Atualizado em 2026-09-01** (o item voltou à triagem e foi descartado por dedup): a **Goomer** está
  entre os 60+ expositores confirmados — única do mapa de concorrentes, e adjacente, não direta;
  ingresso de visitante R$349–499 (1 dia) / R$599–899 (2 dias), **grátis para associado Abrasel**;
  estande sem preço nem prazo público. Decidir ir como visitante expira ~14/09. [Abrasel](https://abrasel.com.br/noticias/noticias/salao-abrasel-5-motivos-para-participar-do-evento/) · 7/15

## Arquivo

### [ARQUIVADO 2026-12-14] Cinco itens entre 09-10 e 11-18 — envelheceram sem decisão (26 a 95 dias em aberto)

Nenhum dos cinco recebeu resposta do Stefano nem atualização desde que entraram em "Em aberto" — mesma regra de manutenção das rodadas anteriores (mais de 21 dias sem decisão). Conteúdo original preservado abaixo, sem reavaliação de score — arquivado por idade, não por descarte de mérito.

<details>
<summary>[DISCUTIR 10/15] O widget de voz público roda sem a proteção que já existe no dashboard — e a ElevenLabs acabou de nomear o toggle que falta — 2026-11-09</summary>

**Fonte:** [ElevenLabs changelog](https://elevenlabs.io/docs/changelog/2026/11/9) · **Eixos:** P2 A1 D2 E3 L2

**O que é:** o changelog de 09/11 traz dois itens independentes. (1) Scribe v3/v3 Live são modelos de Speech-to-Text standalone (27% menos erros no FLEURS/102 idiomas; 44% menor WER semântico/73 idiomas) — endpoints de transcrição separados, não parte do agente conversacional. (2) `auth.enable_auth` (default `false`) é um campo novo no objeto Speech Engine que, quando `true`, exige signed URL ou token para abrir qualquer conversa; sem ele, qualquer chamador que tenha o `agent_id` abre conversa direto contra a API da ElevenLabs.

**Por que toca este projeto:** Scribe v3 é inerte aqui — confirmado por grep que o repo não chama Speech-to-Text da ElevenLabs em lugar nenhum (a transcrição de WhatsApp usa Whisper da OpenAI em `api/_app/_lib/whatsapp-interactions.js`). `auth.enable_auth` é o item real: o repo tem **dois padrões de acesso ao mesmo agente lado a lado**. Um protegido — `api/_app/elevenlabs-signed-url.js` exige JWT e resolve o `agent_id` do restaurante antes de pedir signed URL, usado por `useVoiceAgent.ts` com `useSignedUrl=true` no dashboard/voice-settings. Outro aberto — `client/src/components/demo/DemoVoiceAgent.tsx`, `client/src/landing/components/VoiceWidgetSection.tsx` e `client/src/pages/LiveAIDemo.tsx` embarcam `<elevenlabs-convai agent-id=...>` direto com `VITE_ELEVENLABS_AGENT_ID` — uma env var única e global, literalmente no bundle JS do cliente, sem signed URL e sem o `checkAndApplyRateLimit` que protege os outros endpoints. Quem extrair esse `agent_id` do bundle abre conversas ilimitadas faturadas na conta do Seatable — mesma classe de exposição de custo do incidente de US$375 de março/2026 (lá foi invocação de cron; aqui seria minuto de voz).

**O que a fonte não prova:** não explica o que `enable_auth` bloqueia tecnicamente além do signed URL (ex.: se já há rate-limit por IP/agent_id independente do toggle), não dá número de abuso real, e não documenta se o `convai-widget-embed.js` já sabe buscar signed URL nativamente ou se isso exige reescrever os três componentes públicos à mão.

**A pergunta:** vale ligar `auth.enable_auth` no `agent_id` público de demo/landing — aceitando a fricção extra de uma chamada de rede por signed URL antes do clique no orbe — mesmo colidindo de frente com a aposta explícita da Fase 12A ("kill conversion friction", "kill demo data wall")? Ou o risco (custo de voz ilimitado faturado no Seatable, mesma classe do incidente de março) já justifica essa fricção específica, diferente da fricção de dados que a Fase 12A mirava matar?

</details>

<details>
<summary>[DISCUTIR 10/15] Nenhum dos 5 clientes Stripe do repo fixa `apiVersion` — e a Stripe acabou de tornar isso mais arriscado — 2026-09-30/2026-10-28</summary>

**Fontes:** [Stripe Changelog — Endive](https://docs.stripe.com/changelog/endive) · [preview 28/10](https://docs.stripe.com/changelog/endive/2026-10-28/financial-addresses-v2-api-shape-updates) · **Eixos:** P3 A2 D1 E3 L1

**O que é:** o release "Endive" da Stripe (30/09, breaking) adiciona o status `rejected` às capabilities — mas só em **Accounts v2** (eventos `v2.core.account.*`; antes disso v2 devolvia `restricted`/`restricted_other`); troca `reason` de `accounts.reject()` de string livre para um enum sem o valor `fraud` (agora `fraud_payment_method_casher`/`tester`/`no_intent_to_fulfill`/`other`); e padroniza `sepa_debit_payments.creditor_id`. O preview de 28/10 (não obrigatório) acrescenta requisitos alternativos em Accounts v2, componentes embutidos (Reporting Chart, compra de hardware Terminal) e remove/renomeia campos em Financial Addresses v2 (produto Money Management/Treasury), inclusive `last4` de conta bancária.

**Por que toca este projeto:** o Seatable construiu entre 18-20/11 (#356→#364, ver `STATE.md`) o ciclo de vida completo do depósito de reserva via Stripe Connect. Lendo o código de verdade: `api/_app/_lib/stripe-connect-account.js`, `api/_app/stripe-connect-onboarding.js` e `api/_app/stripe-connect-webhook.js` usam vocabulário de Accounts **v1** (`controller: { stripe_dashboard: ... }`, `capabilities?.transfers`, `charges_enabled`) — o `rejected` desta changelog é escopado a v2 e não bate nesse código; `grep` não acha `accounts.reject()` nem `sepa_debit_payments`/`last4` em lugar nenhum do repo. **Nenhuma das três mudanças breaking atinge um caminho de código real hoje.** O que sobra, e é achado genuíno confirmado por grep: **nenhum dos 5 lugares** onde o repo instancia `new Stripe(...)` (`stripe-connect-account.js`, `reservation-deposits.js`, `create-checkout-session.js`, `customer-portal.js`, `verify-session.js`) fixa `apiVersion` explicitamente — toda a integração depende do default configurado no Workbench da conta Stripe, não do código.

**O que a fonte não prova:** não confirma que o default de API version avança sozinho sem ação humana no Workbench — é inferência da doc genérica de upgrade da Stripe, não afirmação da própria changelog Endive. Também não há exemplo de payload real de `account.updated`/`capability.updated` nos moldes v1 que o Seatable recebe hoje.

**A pergunta:** vale fixar `apiVersion` explicitamente nos 5 clientes Stripe do repo agora — antes do próximo upgrade manual de versão no Workbench — ou aceitar o risco de que um upgrade futuro (feito por qualquer motivo, inclusive para pegar uma feature não-breaking) migre silenciosamente todos os caminhos de Connect/checkout/portal/depósito ao mesmo tempo, sem que nenhum arquivo deste repo precise mudar para isso acontecer?

</details>

<details>
<summary>[DISCUTIR 10/15] A Yelp trocou de motor de voz para o modelo mais novo da OpenAI — e isso não é o mesmo mecanismo do item sobre convergência de protocolo — 2026-09-10</summary>

**Fontes:** [OpenAI — Introducing GPT-Live-1](https://openai.com/index/introducing-gpt-live-1-in-the-api/) · [cobertura PPC Land](https://ppc.land/yelp-and-hatch-put-openais-gpt-live-1-into-voice-ai-after-1-million-calls/) · **Eixos:** P3 A2 D2 E1 L2

**O que é:** GPT-Live-1 é um modelo real da OpenAI (anúncio oficial, não nome de release da Yelp): processa áudio de entrada e saída num único modelo full-duplex, substituindo a cadeia STT→LLM→TTS, com detecção nativa de turno e capacidade de delegar raciocínio/tool-calls a um modelo de texto de backend. US$0,05/min só pela camada de voz. A OpenAI cita +30pp no Full Duplex Bench vs GPT-Realtime-2.1 (benchmark próprio, não auditado) e nomeia a Yelp Host (já catalogado aqui, US$199-249/mês) como cliente com 1M+ chamadas processadas, CTO falando em melhora de turn-taking sem números.

**Por que toca este projeto, e por que é item distinto do item sobre convergência ElevenLabs/OpenAI:** aquele item é sobre dois FORNECEDORES falando o mesmo protocolo entre si; este é sobre um CONCORRENTE validando em produção (>1M chamadas) que trocar de modelo dentro do ecossistema OpenAI é operacionalmente viável. Confirmado no repo: `api/_app/_voice-server/backends/` tem só dois arquivos — `base-backend.js` (abstrato) e `openai-realtime.js` (concreto, hardcoda `server_vad`, `threshold: 0.5`) — porque o motor ElevenLabs **não passa pelo nosso `ws-server.js`**: `api/_app/twilio-voice-connect.js:300` (`buildElevenLabsTwiml`) registra a chamada direto na API da ElevenLabs, que devolve TwiML próprio. O motor OpenAI é código nosso; o motor ElevenLabs é caixa-preta do fornecedor — a divergência do `known_gap` central de voz continua validada e intacta.

**O que a fonte não prova:** nem a doc da OpenAI nem a cobertura confirmam se GPT-Live-1 é consumível pelo mesmo endpoint `wss://api.openai.com/v1/realtime?model=...` que `openai-realtime.js` já usa, ou se exige integração nova (a doc aponta para um guia distinto do Realtime API clássico). Números da Yelp são autodeclarados sem metodologia.

**A pergunta:** dado que `openai-realtime.js` acabou de passar por uma migração forçada em 24/11 (fim do beta shape) e o `known_gap` de instrumentação de latência/barge-in continua zero — vale um spike de 2h para descobrir se GPT-Live-1 é acessível pelo mesmo endpoint (troca de constante) ou exige integração nova, aproveitando a janela pós-migração para medir turn-taking pela primeira vez, ou é melhor esperar o modelo estabilizar depois de três trocas de nome em 13 meses (`gpt-4o-realtime-preview` → `gpt-realtime` → `gpt-live-1`)?

</details>

<details>
<summary>[DISCUTIR 9/15] Twilio Conversation Relay chega a GA com turn detection, failover e reconfiguração — arquitetura alternativa ao pipeline de voz próprio — 2026-10-28 a 2026-11-18</summary>

**Fontes:** [Smart Turn Detection GA, 13/11](https://www.twilio.com/en-us/changelog/general-availability--smart-turn-detection-for-conversationrelay) · [failover STT/TTS, 18/11](https://www.twilio.com/en-us/changelog/conversation-relay-now-supports-speech-to-text-and-text-to-speec) · [config dinâmica, 28/10](https://www.twilio.com/en-us/changelog/conversation-relay--dynamic-configuration--application-reconnect) · **Eixos:** P2 A2 D2 E1 L2
**Eleva o Radar de 2026-11-23** (score 5/15, só a primeira das três mudanças, mesma conclusão de repo_anchor) — as duas atualizações seguintes e uma leitura mais funda do repo mudam o score de REGISTRAR para DISCUTIR; a linha antiga do Radar fica como está (histórico), esta é a versão completa.

**O que é:** `<ConversationRelay>` é um TwiML noun diferente de `<Connect><Stream>` (Media Streams) — a própria Twilio administra STT, TTS e detecção de turno, e o cliente só recebe eventos e fala com um webhook de LLM via WebSocket. Em três releases a Twilio levou Smart Turn Detection (modelo semântico que substitui timers de silêncio fixos) a GA; adicionou failover automático e independente de STT/TTS via `<Failover>` (uma troca por canal por chamada, sem a app perceber); e permite reconfiguração mid-call (idioma, provider, voz) mais reconexão de WebSocket com buffer de até 500 eventos, incluindo TTS ElevenLabs v3/v4 Turbo plugável dentro do próprio ConversationRelay.

**Por que toca este projeto:** ataca direto os dois `known_gaps` centrais de voz — zero instrumentação de latência/barge-in no pipeline atual, e VAD hardcoded igual pra todo restaurante em `api/_app/_voice-server/backends/openai-realtime.js`. Confirmado por grep: zero ocorrência de `ConversationRelay` no repo — o Seatable usa Media Streams puro (`api/_app/_voice-server/ws-server.js`), produto diferente. ConversationRelay terceirizaria turn-detection e failover para a Twilio (já é `platform_dep` nossa), mas é uma arquitetura diferente da atual.

**O que a fonte não prova:** as três fontes são changelog da própria Twilio — zero benchmark de latência ou acurácia de turn-detection, zero taxa de falso-positivo do failover, zero comparação contra ElevenLabs Conversational AI ou OpenAI Realtime (os dois backends que o Seatable usa hoje).

**A pergunta:** vale abrir um spike formal — um número de teste em `<ConversationRelay>` com webhook mínimo de LLM — para medir turn-taking e barge-in contra o pipeline próprio (`ws-server.js`) antes de decidir se compensa abandonar Media Streams + ElevenLabs/OpenAI Realtime direto? Isso mataria o `known_gap` de zero instrumentação, mas também a flexibilidade de trocar motor de voz por restaurante (`voice_engine`) e aprofundaria o lock-in em Twilio.

</details>

<details>
<summary>[DISCUTIR 9/15] A Hostie fechou a lacuna de pedido/takeout que o repo já tinha nomeado — e ainda não fechou a de evento privado — 2026-11-06</summary>

**Fonte:** [Fast Casual](https://www.fastcasual.com/news/hostie-adds-takeout-ordering-to-ai-powered-restaurant-concierge/) · **Eixos:** P2 A2 D2 E1 L2
**Item relacionado, arquivado por idade:** `[DISCUTIR 8/15] Flipdish: dez mil pedidos por telefone confirmam o gap de takeout` (2026-09-16, arquivado em 2026-10-19 sem decisão). Este item retoma a mesma pergunta não respondida, agora com um concorrente já catalogado (não a Flipdish) fechando parte da lacuna, e com `api/_app/square.js` ainda descartando o catálogo.

**O que é:** a Hostie (concorrente já rastreado, Série A US$12M) adicionou pedido de takeout "sem comissão" ao seu inbox unificado: sincroniza cardápio/disponibilidade, conduz a conversa inteira (dúvida de cardápio, modificação, upsell, confirmação) e empurra o pedido concluído para o PDV do restaurante (Toast, Olo, Square) para a cozinha processar. "Sem comissão" é copy de modelo de negócio (não cobra por cima da taxa do PDV), não detalhe de como cobram então. Não há confirmação se a Hostie processa pagamento diretamente ou só orquestra até o PDV assumir a transação.

**Por que toca este projeto:** `api/_app/_voice-server/tool-handler.js` tem 8 tools, todas de reserva — zero de pedido/takeout, o mesmo buraco que `api/_app/square.js` aprofunda ao descartar o catálogo do Square em vez de gravar como tabela consultável. O spike `tool-evento-privado` (`BACKLOG.md`, PROTOTIPAR 11/15, ainda aberto) cobre "zero de evento" com backend pago já pronto (`api/_app/events.js` + `api/_app/event-checkout.js`); esta notícia é sobre o gap vizinho, "zero de pedido", que segue sem spike — a Hostie fechou esse, não o de evento.

**O que a fonte não prova:** números são autodeclarados pela própria Hostie via trade press ("mais de US$200k em pedidos", "70% de taxa de conclusão", "18k+ itens"), sem amostra, sem baseline, sem confirmação de quantos restaurantes.

**A pergunta:** a Hostie fechar takeout (não evento) muda a prioridade relativa entre rodar agora o spike `tool-evento-privado` (6h, backend já pronto, só falta a tool do agente) e abrir uma frente nova de takeout (que exige primeiro uma tabela de menu — hoje inexistente, `api/_app/square.js` descarta o catálogo que busca)? Ou seja: fechar a lacuna que a Hostie AINDA TEM (evento, continua em handoff segundo esta fonte) antes que ela também a feche, ou a lacuna que ela ACABOU de fechar (takeout), que exige mais trabalho de fundação e está mais distante da stack atual?

</details>

---

### [ARQUIVADO 2026-11-23] Cinco itens entre 13/07 e 28/10 — envelheceram sem decisão (26 a 133 dias em aberto)

Nenhum recebeu resposta do Stefano nem atualização nos últimos 21 dias — mesma regra de manutenção aplicada nas rodadas anteriores. Conteúdo original preservado abaixo, sem reavaliação de score — arquivado por idade, não por descarte de mérito.

<details>
<summary>[DISCUTIR 10/15] ElevenLabs lança tier de LLM mais rápido (e mais caro) — não quebra o snapshot de payload, mas destrava um teste que a instrumentação de voz ainda não tem como julgar — 2026-10-26</summary>

**Fonte:** [ElevenLabs changelog](https://elevenlabs.io/docs/changelog) · **Eixos:** P3 A2 D2 E1 L2

**O que é:** a entrada de 26/10 do changelog da ElevenAgents adiciona `service_tier` (`standard`/`fast`) à configuração de prompt do agente — `fast` troca um premium por token por maior throughput e menor latência, em LLMs marcados com `fast` em `available_service_tiers` no endpoint List LLMs. É opt-in, default inalterado (`standard`).

**O que a fonte não prova:** não lista quais LLMs suportam o tier (não confirma se `gpt-4o-mini`, hardcoded no repo, está na lista), não dá o valor do premium (só remete à calculadora), e não publica benchmark de latência antes/depois — é anúncio de capacidade, não dado medido.

**Por que toca este projeto:** os dois pontos de criação de agente (`api/_services/elevenlabsAgentService.js:872-909`, o caminho real; e o duplicado `api/elevenlabs-agent-create.js:225-263`) montam `conversation_config.agent.prompt` com `llm: 'gpt-4o-mini'` e sem nenhuma chave `service_tier` — é o ponto literal de inserção se quiséssemos testar o tier. Diferente do incidente de 24/08 (`mic_muting_enabled`), isto não é um default mudando em silêncio — é campo novo, opt-in, que o snapshot atual (`api/__tests__/elevenlabs-agent-create-payload.test.js`) não precisa cobrir enquanto não for ativado.

**A pergunta:** vale abrir um spike pra testar `service_tier: 'fast'` no `gpt-4o-mini` (primeiro checando no List LLMs se ele está em `available_service_tiers`, e o premium real na calculadora) mesmo sem instrumentação de latência hoje pra provar o ganho (`known_gaps` #1) — ou isso espera a instrumentação ser construída primeiro, já que do contrário pagaríamos mais por token sem conseguir medir o que comprou?

</details>

<details>
<summary>[DISCUTIR 9/15] A Twilio formaliza um produto de voz concorrente ao que o Seatable usa — dentro da própria Twilio — 2026-10-28</summary>

**Fonte:** [Twilio changelog](https://www.twilio.com/en-us/changelog/conversation-relay--dynamic-configuration--application-reconnect) · **Eixos:** P2 A2 D2 E1 L2

**O que é:** `<ConversationRelay>`, o produto TwiML em que a própria Twilio faz ASR e TTS e troca só texto com a aplicação do cliente via WebSocket, sai de beta (GA, 28/10) com quatro capacidades novas: reconfiguração de sessão em pleno call (voz/ASR/TTS/idioma) sem cair a chamada; `applicationReconnect` (buffer de até 500 eventos, re-entrega se a app cair); `echoPromptFiltering` (filtra o próprio TTS do agente voltando pelo microfone do chamador, evitando auto-interrupção); e a lista de vozes TTS suportadas passa a incluir ElevenLabs v3 Conversational e v4 Turbo.

**O que a fonte não prova:** é nota de release da própria Twilio — zero benchmark de latência, zero taxa de falso-positivo do echo filtering, zero comparação de qualidade contra a alternativa. Copy técnico de anúncio, não dado auditável.

**Por que toca este projeto — e por que não é um complemento plugável:** Conversation Relay é DIFERENTE do Media Streams (`<Connect><Stream>`) que este repo usa hoje (`api/twilio-voice-connect.js` → `api/_voice-server/ws-server.js` na Fly.io → agente completo ElevenLabs Conversational AI ou backend OpenAI Realtime). Adotá-lo significaria a Twilio passar a ser dona de ASR+TTS, com o Seatable reconstruindo a orquestração de LLM/tool-calling em texto puro — perdendo o agente nativo da ElevenLabs (as 8 tools de `api/_voice-server/tool-handler.js`, o KB sync de `elevenlabsAgentService.js`) e o pipeline de áudio cru do OpenAI Realtime. `echoPromptFiltering` toca direto o `known_gap` de barge-in/instrumentação de voz — mas só se a app migrar de arquitetura. `grep` por `ConversationRelay`/`conversationrelay`: zero ocorrências hoje. **Nota da rodada de 2026-11-23, sem reabrir o item:** um candidato de mercado desta semana (failover de STT/TTS dentro do Conversation Relay, 18/11) confirmou de novo que o Seatable usa Media Streams puro, não este produto — registrado no Radar, não aqui.

**A pergunta:** Conversation Relay resolveria em teoria o turn-taking divergente e a falta de instrumentação de barge-in (echo filtering nativo, ASR único unificando o comportamento hoje fragmentado entre ElevenLabs e OpenAI Realtime) — mas custa abandonar o agente completo da ElevenLabs e reconstruir essa orquestração como texto puro. Vale um spike isolado (uma linha Twilio de teste com `<ConversationRelay>`, medindo latência e auto-interrupção) para quantificar o ganho antes de decidir se migramos, ou isso é descartável porque a arquitetura de voz não trocaria por esse motivo?

</details>

<details>
<summary>[DISCUTIR 10/15] A Colibri comprou CRM e reserva — e tem adquirência própria no Brasil, que o Seatable não tem — 2026-10-21</summary>

**Fonte:** [Startups.com.br](https://startups.com.br/negocios/colibri-faz-novas-aquisicoes-e-amplia-ecossistema-para-restaurantes/) · **Eixos:** P2 A1 D2 E2 L3

**O que é:** a Colibri (comprada pela RS Solutions por ~R$100mi em set/2025, ex-NCR Voyix) incorporou a **Qnow** (filas, reservas e estacionamento) e a **Cannoli** (CRM de recompra — segmentação, campanha, fidelidade, cashback, fundada por ex-Linx). Volume transacionado subiu de R$28bi para R$34bi; meta é dobrar receita de R$50mi para R$100mi até 2027, com entrada de clientes dobrando mês a mês. O fundador descreve a tese em uma frase: capturar dado de PDV, totem, cardápio digital, delivery, reserva e fila numa visão única do consumidor — "a Colibri possui as duas coisas" (produtos e dados). Soma-se o **Colibri Pay** (parcelamento de refeição no salão, infraestrutura de subadquirência via XPago/XP, desenvolvimento com o Itaú) e um portal de conciliação financeira independente do adquirente.

**O que a fonte não prova:** não há número de restaurantes atendidos, nem comparação de churn ou retenção antes/depois das aquisições; os números de crescimento (dobrar mês a mês) são autodeclarados pelo fundador, sem auditoria externa. O artigo não usa o termo "Square brasileira" — essa é uma leitura do analista, não uma citação da empresa.

**Por que toca este projeto:** é o "loop integrado" (o mesmo mecanismo do Resy+Toast e Square+OpenTable já registrados neste arquivo) montado por um player **100% brasileiro**, com uma peça que o Seatable não tem: adquirência própria em reais, via XPago/XP e parceria com o Itaú. O Seatable roda Stripe Connect e Square — ambos americanos, sem Pix em nenhum fluxo de pagamento (`known_gaps`). O público-alvo declarado da Colibri (faturamento acima de R$300mil) é maior que o do Seatable, mas a direção do movimento (CRM + reserva + fila + pagamento num player único, vendendo pra restaurante brasileiro) é exatamente a aposta nº1 revisada ("end-to-end é piso") — só que com adquirência local que nenhum concorrente americano mapeado até aqui tem.

**A pergunta:** a Colibri é ameaça direta (ela soma reserva+CRM+pagamento+dado unificado, e o Seatable soma voz+WhatsApp+CRM+dado unificado — dois loops competindo pelo mesmo dono de restaurante, um com adquirência local e outro sem) ou é adjacente por faixa de faturamento (ela mira o restaurante de porte médio/grande, o Seatable mira o independente de SP)? E, independente da resposta: falta de Pix/adquirência brasileira no Seatable continua sendo aceitável, ou um player como a Colibri — que já tem o rail financeiro local — é o sinal de que isso precisa mudar antes que ela ou um concorrente dela decida atender voz/WhatsApp também?

</details>

<details>
<summary>[DISCUTIR 10/15] Graph API v26.0 não nos atinge, mas expôs versões mortas no código — 2026-10-27</summary>

**Fonte:** [Meta for Developers — Graph API Changelog v26.0](https://developers.facebook.com/docs/graph-api/changelog/version26.0) · **Eixos:** P1 A2 D2 E3 L2

**O que é:** a v26.0 remove em 27/10/2026 a Commerce Order Management API (47 endpoints, sem substituto) e os parâmetros legados `pretty`/`debug`/`date_format`/`If-None-Match` — nenhum dos dois toca este repo (`grep` confirma zero ocorrência). O que a própria changelog expõe de relevante é o calendário de versões: `v20.0` já foi removida em 24/09/2026 e **`v21.0` tem remoção confirmada para 21/01/2027**.

**O que a fonte não prova:** o status de `v18.0`/`v19.0` não está no changelog da v26.0 — é inferência pelo padrão de ciclo (~2 anos), não fato confirmado pela Meta.

**Por que toca este projeto:** o repo chama `graph.facebook.com` com versões hardcoded antigas e divergentes, nenhuma delas corrente: **`v21.0`** em `api/_lib/whatsapp-provisioning.js`, `api/_lib/prospecting/wa-management.js`, `api/_lib/integration-probes.js`, `api/_crons/analytics-briefing.js`, e todo o módulo `api/instagram/` (`fetch-recent-media.js`, `fetch-profile.js`, `publish-flow.js`, `oauth-start.js`, `oauth-callback.js`); **`v19.0`** em `api/whatsapp-settings.js` e `api/_lib/whatsapp-meta-templates.js`; **`v18.0`** em `api/_lib/whatsapp-sender.js`, `api/_lib/whatsapp-interactions.js`, `api/_services/whatsapp/message-sender.js`, `api/whatsapp-status.js`, `api/_crons/monitor-meta-token-expiry.js`. A `v21.0` — que toca provisionamento de WhatsApp, a Olímpia e todo o Instagram — morre em ~2,5 meses.

**A pergunta:** vale abrir agora um item de BACKLOG para padronizar e atualizar a versão do Graph API nos ~11 pontos de chamada antes do prazo de 21/01/2027 da v21.0 (e confirmar se v18.0/v19.0 ainda respondem em produção), ou isso espera a próxima rodada de manutenção de dívida técnica?

</details>

<details>
<summary>[DISCUTIR 9/15] Who Gives a Crap desliga agente de IA por confirmar erro de preço em vez de escalar para humano — 2026-07-13</summary>

**Fonte:** [CX Foundation](https://cxfoundation.com/news/ai-agent-taken-offline-for-lying-to-a-customer) · **Eixos:** P2 A2 D2 E1 L2

**O que é:** um e-mail da Who Gives a Crap saiu com erro de digitação dizendo que a assinatura de
papel higiênico subiria de US$66 (48 rolos) para US$69,50 (24 rolos) — mais que o dobro, quando o
correto era US$69,50 para 48 rolos. Quando o cliente confrontou o agente de atendimento por IA, ele
**confirmou o erro em vez de corrigir ou escalar para um humano**. A empresa confirmou o typo,
desligou o agente na hora e corrigiu por e-mail. O mesmo artigo cobre um caso irmão da Meta AI
(abril/2026): um agente inventou um número de chamado falso para fechar um atendimento que não
sabia resolver — outro "não escalou".

**O que a fonte não prova:** não há transcrição completa, não diz modelo/plataforma usada pela WGAC,
não explica a causa técnica da falha de escalonamento — é um incidente confirmado pela empresa, sem
benchmark nem metodologia.

**Por que toca este projeto:** o guardrail determinístico que existe aqui — `claim-linter.js`
(`api/_lib/prospecting/claim-linter.js`, `settled`) — é regex fixo sobre 7 famílias nascidas de
incidentes já ocorridos na prospecção (Olímpia); a família mais próxima, `preco-inventado`, bloqueia
a IA **inventar** preço, não cobre a IA **confirmar um erro que veio de um humano upstream** — exatamente
a falha do caso WGAC. O linter, por decisão, não cobre o caminho de atendimento ao cliente final
(`api/_services/whatsapp/conversation.js`, `reservation-tools.js`) — gap já registrado no item ANPD
arquivado por idade. O escalonamento que resolveria isso já está **construído e desligado**:
`api/_services/whatsapp/handoff.js` nasce com `whatsapp_handoff_enabled = false` em todo restaurante,
por falta de calibração (`BACKLOG.md#whatsapp-transbordo-humano`). Relacionado, mas não o mesmo
movimento, ao item (agora arquivado por idade) sobre o recuo do Burger King — aquele é rejeição do
cliente à IA de voz; este é a IA propagando um erro factual em vez de verificar/escalar, em texto.

**A pergunta:** vale priorizar a calibração do `handoff.js` especificamente para disputas de fato
(preço, depósito, política dita incorretamente por host ou por engano no sistema) como caso de uso
que desbloqueia o toggle, em vez de esperar calibração genérica — ou o caminho certo é estender o
`claim-linter` (ou um linter novo, com famílias próprias) para cobrir o texto de confirmação em
`conversation.js`/`reservation-tools.js` antes de qualquer resposta de valor monetário sair sozinha?

</details>

### [ARQUIVADO 2026-11-09] Três itens entre 09-28 e 10-14 — envelheceram sem decisão (26 a 28 dias em aberto)

Nenhum recebeu resposta do Stefano nem atualização nos últimos 21 dias — mesma regra de manutenção aplicada nas rodadas anteriores. O item do Burger King é referenciado de passagem pelo novo `[DISCUTIR 9/15] Who Gives a Crap` desta rodada — a referência continua válida com o item arquivado, só não é mais "em aberto" por falta de decisão própria. Conteúdo original preservado abaixo, sem reavaliação de score — arquivado por idade, não por descarte de mérito.

<details>
<summary>[DISCUTIR 8/15] Burger King recua de IA de voz obrigatória no drive-thru — o Seatable não tem fallback humano na ligação — 2026-09-28</summary>

**Fonte:** [Nation's Restaurant News](https://www.nrn.com/quick-service/burger-king-rethinks-its-drive-thru-ai-strategy) · **Eixos:** P2 A2 D1 E2 L2

**O que é:** o Burger King testou IA de voz como único caminho de pedido em 50–70 lojas de
drive-thru e recuou depois que dado da Technomic mostrou só 23% dos consumidores achando
atrativo pedir a um bot de IA, contra 46% que acham desagradável e 46% que preferem
atendente humano — o VP de tecnologia da marca citou clientes indo embora sem pedir por não
quererem falar com o bot. "Patty" continua existindo, mas virou copiloto interno via headset
para o atendente humano, não substituto do atendimento direto ao cliente.

**O que a fonte não prova:** a escala do teste (50–70 lojas) é autodeclarada, e os
percentuais da Technomic aparecem sem amostra nem metodologia publicada — não são
auditáveis, só citados de segunda mão. E generalizar de "rejeição a pedido de fast-food por
voz forçada" para "rejeição a reserva de mesa por telefone com IA" é inferência, não dado:
Burger King testou pedido complexo em drive-thru americano, não reserva simples em
restaurante independente brasileiro.

**Por que toca este projeto mesmo assim:** o Seatable atende telefone de reserva **100% por
IA de voz**, sem opção declarada de cair para um humano durante a ligação, e sem telemetria
de insatisfação ou abandono — o mesmo buraco que o `known_gaps` já registra como "zero
instrumentação de qualidade/latência na voz". O canal de WhatsApp tem transbordo humano
(`api/_services/whatsapp/handoff.js`, ainda desligado por calibração pendente — ver
`BACKLOG.md#whatsapp-transbordo-humano`); a ligação de voz não tem equivalente nenhum.

**A pergunta:** vale abrir um spike medindo taxa de "pedido de atendente" ou desligamento no
meio da ligação a partir dos transcritos que `api/cron/sync-conversation-data.js` já puxa
— antes que apareça o mesmo padrão de rejeição em reserva de restaurante independente — ou é
caso específico demais de fast-food americano (pedido complexo, não reserva) para importar
pro produto?

**Atualização 2026-10-12 — um relatório diferente, do lado oposto, no mesmo período.** O
relatório anual Intouch Insight/QSR Magazine (mystery shop, 120 pedidos assistidos por IA em
Burger King/Taco Bell/Wendy's, 2.145 visitas totais) mostra a IA **dobrando** a taxa de
conclusão de pedido sem humano (20%→40% ano a ano) e "liderando" em acurácia pela primeira vez.
Fonte primária (QSR Magazine) devolveu 403 — número só confirmado via cobertura secundária
(MarketScale). Isto não contradiz o recuo do Burger King, complementa: a IA ficou **tecnicamente
melhor** em completar o pedido no mesmo período em que o BK recuou por **rejeição do cliente**
em atendimento forçado. Capacidade crescente não resolve, por si, o problema de aceitação que
motivou o recuo — reforça, não dilui, a pergunta original sobre fallback humano na ligação.

</details>

<details>
<summary>[DISCUTIR 8/15] A Square constrói voz agêntica dentro do próprio kiosk — não mais por parceria — 2026-10-14</summary>

**Fonte:** [Square (press release oficial)](https://squareup.com/us/en/press/square-kiosk-self-service-reimagined) · **Eixos:** P2 A1 D2 E1 L2

**O que é:** a Square lançou um kiosk flagship de autoatendimento (US$1.999 + US$99/mês de taxa de
software, exigindo plano Square Plus US$49 ou Premium US$149/loja) com tela de 21,5", detecção
de presença e uma camada de voz "agêntica e conversacional" embutida — responde pergunta de
cardápio/alergia, sugere item por popularidade/horário/carrinho em tempo real, permite alternar
entre voz e toque na mesma sessão. Pacote multi-loja para redes de franquia anunciado sem preço.

**O que a fonte não prova:** zero benchmark ou número de acurácia da voz; nenhum detalhe de como
o cardápio é sincronizado para a camada de voz "entender" em tempo real; não fica claro se a IA
fecha o pedido sozinha ou é assistida. Release só em inglês/EUA, sem menção a expansão. Fornecedor
do motor de voz não divulgado. É copy de anúncio da própria Square, sem auditoria terceira.

**Por que toca este projeto:** Square já é um `pos_provider` integrado neste repo (`api/square.js`,
`database/migrations/20260126_pos_and_revenue.sql`) — e hoje `handleCatalogSync` busca o catálogo
do Square e **descarta** os itens, gravando só a contagem (`known_gap` já registrado). Isso é
diferente do padrão já visto em Resy+Toast, Square+OpenTable e Google Ask Maps (todos parceria
externa): aqui é a própria Square construindo voz **dentro do seu próprio hardware/POS**, sem
intermediário — uma escalada da `bets[0]` ("POS embutir voz") em direção ao canal de kiosk
presencial, não ao canal de telefone/reserva que é o que o Seatable ataca.

**A pergunta:** isso muda a urgência do spike `BACKLOG.md#ucp-catalogo-legivel` (já PROTOTIPAR
11/15, aberto desde 24/08, sem spike rodado) de "nice to have" para "correr antes que a Square
estenda essa mesma voz do kiosk para telefone/WhatsApp"? Ou o kiosk de autoatendimento presencial
para QSR americano é distante o bastante do caso de uso (reserva por telefone, restaurante
independente, Brasil) para não mudar prioridade nenhuma?

</details>

<details>
<summary>[DISCUTIR 11/15] "Português + WhatsApp" não é território vago — já tem ocupante brasileiro — 2026-09-01</summary>

**Fontes:** [Baguete, 26/ago](https://www.baguete.com.br/noticias/fogo-de-chao-automatiza-atendimento-com-foodster) · [Portal Filipe Mello, 27/ago](https://www.portalfilipemello.com/2026/08/fogo-de-chao-registra-mais-de-mil.html) · [foodster.ai](https://foodster.ai)
**Ponteiro de trabalho:** o spike de transbordo saiu daqui → `BACKLOG.md#whatsapp-transbordo-humano`

**O que é:** a Foodster (RJ) e a Wiv (ex-Blip, parceira Diamond) rodam no Fogo de Chão um agente de
WhatsApp via Meta Cloud API — reserva, fila, cardápio, cancelamento e transbordo humano — com
integração nativa ao **Tagme**. Eles não são donos da reserva: o Tagme é quem guarda reserva e fila.
O mecanismo comercial não é o modelo de IA, é **canal**: Blip como distribuição e Tagme como base
instalada de rede.

**Os números não sustentam o que parecem sustentar.** "12 mil usuários únicos" é a soma de únicos
*mensais* (2.558 + ~4k + 5.416) — o mesmo cliente contado três vezes; idem as 255 mil mensagens. Não
há baseline pré-IA nem controle, então nada atribui o +112% de contatos à IA em vez de mídia ou
sazonalidade. Os 76,7% de comparecimento são medidos pelo Tagme, não pela IA. E falta a métrica que
diria se o agente resolve ou empurra: taxa de transbordo. Baguete e Portal Filipe Mello são
reescritas do mesmo release; o foodster.ai não publica o case.

**Por que toca este projeto — e por que sobrevive à demolição dos números:** a `bets[0]` foi
reescrita em 2026-09-01 para dizer que a linha defensável é *"o loop está em português e começa num
canal que os americanos não têm — o WhatsApp"*. Isso descreve um espaço que **já tem ocupante
brasileiro com case público em rede nacional**, e o foodster.ai diz atender "restaurantes e redes",
não só rede. O que continua defensável é outra coisa: eles são a primeira camada em cima da reserva
alheia, enquanto aqui a reserva, a mesa, a receita (`api/_lib/pos/service-completion-core.js`) e o
`customer_ltv` são do próprio produto, mais voz PSTN e a Olímpia. O diferencial migra de **canal**
para **propriedade do dado**.

**Ressalva de escala, que corta nos dois sentidos:** Fogo de Chão é rede grande, e o público
declarado no config é restaurante independente de São Paulo. Isso enfraquece o item como ameaça
direta — e o fortalece como prova de que a camada está sendo ocupada de cima para baixo.

**A pergunta:** (a) a `bets[0]` vira *"o loop está em português **e o dado do cliente é nosso, não do
Tagme**"* — isto é, o diferencial deixa de ser canal e passa a ser propriedade do dado? (b) num
restaurante de SP que já usa Tagme, o Seatable entra como substituto ou como **leitor** — adicionar
`tagme` a `VALID_SOURCES` em `api/external-booking-webhook.js` e conviver, como a Saipos ficou de
conector de leitura no `settled` de 2026-09-01?

**Atualização 2026-09-21 — dois data points novos, um em cada extremo do território:**

**(1) O iFood comprou uma fatia da Tagme.** No iFood Move 2026 (16-17/09), o iFood confirmou
investimento na própria Tagme (valor não divulgado) e expandiu o "Pra Comer Fora" — reserva
sem ligar, fila pelo celular, dentro do app de delivery — de 3 para 50+ cidades. Isso é a
**segunda** aquisição/investimento em reserva do iFood em três semanas: depois de adquirir
100% da Get In em 24/08 (já `seen.jsonl`, PROTOTIPAR 12/15), agora um pedaço da Tagme —
somado a Saipos, Anota AI, OPDV e 3S Checkout, são seis empresas do mesmo nicho operacional
de restaurante independente compradas ou capitalizadas sob o guarda-chuva de R$24bi/ano
anunciado no mesmo evento. Não é aposta pontual, é padrão de compra sistemática da camada
operacional inteira. Fontes: [Central do Varejo](https://centraldovarejo.com.br/ifood-investe-na-tagme-e-expande-o-comer-fora-para-mais-de-50-cidades/) ·
[NeoFeed](https://neofeed.com.br/negocios/ifood-serve-r-24-bilhoes-em-investimentos-e-avanca-para-tres-novos-segmentos/).
Nenhuma fonte é o release primário do iFood — todas reescrevem o mesmo press kit do evento —
e nenhuma confirma tecnicamente se o "Pra Comer Fora" já roda sobre o motor da Tagme.

**(2) Existe um Chef.Ai — e ele mira o segmento exato da `bets[2]`, sem passar por rede.**
"Maitre virtual" de WhatsApp/Instagram fundado por dono de restaurante em Campinas
(Restaurante Benedito), citado com 50+ clientes majoritariamente independentes do interior
de SP. Reserva, fila, combinação de mesa para grupos, "memória" de preferência dentro da
janela do WhatsApp. **Diferença que importa:** a Foodster mira rede grande via parceria com
Tagme; o Chef.Ai mira o restaurante único, sem intermediário — mais perto do público
declarado no config do que qualquer item já registrado aqui. Mas os números (771 clientes
respondidos e 243 reservas no Dia dos Namorados/2025, 200 msgs/dia) são autodeclarados pelo
fundador e reciclados por pelo menos três veículos ao longo de 13 meses sem atualização —
esta cobertura de 17/09 não traz fato novo, é reaquecimento de imprensa. Fonte:
[Movimento Econômico, 17/09](https://movimentoeconomico.com.br/tecnologia/2026/09/17/restaurantes-recorrem-a-ia-para-melhorar-gestao-e-relacionamento-com-clientes/).
Nenhuma cobertura mostra se o Chef.Ai grava dado de cliente em CRM próprio ou fecha loop de
receita — descreve só a camada de atendimento.

**A pergunta revisada:** o Chef.Ai mostra que o nicho exato do Seatable (independente, sem
parceria de rede) já tem ocupante brasileiro sustentado há 13+ meses, não é hipótese. Vale um
spike de diligência direta (virar cliente teste, ou entrevistar um dos 50+ citados) para
confirmar se ele tem ou não uma perna de CRM/receita — antes de decidir se a pergunta (a)/(b)
acima precisa ser reescrita para citar concorrência no nível de restaurante único, não só de
rede via Tagme?

**Atualização 2026-10-12 — a lacuna técnica da atualização de 21/09 tem resposta, e é
retroativa.** Aquela atualização registrou que "nenhuma fonte confirma tecnicamente se o 'Pra
Comer Fora' já roda sobre o motor da Tagme". Um fato de 10/06/2026 — processado agora por erro
de dedup anterior (a nota em `seen.jsonl` apontava para o item errado, corrigida nesta rodada) —
responde isso: o iFood já lançava reserva de mesa integrada a **Tagme** (gestão/cardápio) + **Get
In** (fila) desde o lançamento em SP, com 1.000+ estabelecimentos no dia 1 (D.O.M., Mocotó, Pobre
Juan). Ou seja, a integração operacional já existia **três meses antes** do investimento formal
anunciado no iFood Move (16-17/09) — o investimento de setembro é a formalização do capital numa
parceria que já rodava, não o início da integração. [Mobile Time, 10/06](https://www.mobiletime.com.br/noticias/10/06/2026/ifood-reservas-de-mesa/)

**Atualização 2026-11-23 — "Pra Comer Fora" chega ao Rio, com um número de retenção e sem
resposta nova à pergunta (b).** O iFood expandiu o desconto/cashback/2-por-1 de dine-in ao Rio
(12/11), com check-in geolocalizado dentro do próprio app de delivery (não WhatsApp/reserva
direta) e 63% de retorno em menos de um mês entre quem usou a ferramenta — número autodeclarado
pelo iFood, sem baseline nem amostra. A reportagem cita a **Tagme** (não a Get In) como a
investida relevante aqui. Não muda o mecanismo (quem detém o check-in e o pedido é o iFood, não
o restaurante) nem responde a pergunta (b): `VALID_SOURCES` em `api/external-booking-webhook.js`
continua sem `tagme`. Score mantido em 11 — é o mesmo movimento estrutural (iFood comprando/
capitalizando toda a camada operacional do independente) ganhando mais uma cidade, não um fato
técnico novo.

**Absorvido em 2026-12-14 — o mesmo evento de 10/06 tem uma segunda camada: não é só o app do
iFood, é a própria Busca do Google rodando em cima de Tagme + Get In.** Um candidato recapeado em
01/12 descreve "Reserva de Mesa" dentro do **Modo IA da Busca Google**: o usuário descreve o
pedido em linguagem natural, o Modo IA consulta disponibilidade em tempo real com **Tagme e Get
In** e fecha a reserva na própria página de resultados, sem abrir app nenhum. A fonte primária
aberta confirma que é o **mesmo evento de 10/06/2026** já em `seen.jsonl`
(`google-for-brasil-2026`, nota presumia que a atualização de 10/12 acima, via Mobile Time, já
cobria o mesmo fato — **não cobre**: o Mobile Time descreve reserva dentro do **app do próprio
iFood** (home do app), zero menção a Google/Busca/Modo IA. São dois produtos distintos
consumindo a mesma infraestrutura (Tagme + Get In) na mesma janela. O texto do Google dizia em
10/06 "será lançada nas próximas semanas" — era anúncio, não feature geral já ligada, e nenhuma
fonte confirma se hoje (12/2026) é geral no Brasil ou segue piloto em SP. **Por que isso move a
pergunta (b), não só confirma:** antes a pergunta era se o Seatable vira leitor do Tagme para o
restaurante que já usa Tagme via app do iFood; agora o ponto de entrada nem precisa de app — é a
própria busca do Google, o primeiro lugar onde qualquer cliente de restaurante aparece, reserva
fechada direto na página de resultados, sem WhatsApp, sem telefone, sem o site do restaurante.
Achado de repo: `api/_app/external-booking-webhook.js:44` já tem `'google'` em `VALID_SOURCES`
(herança não documentada) mas **não tem `'tagme'` nem `'get_in'`** — se uma reserva nascida no
Modo IA chegasse ao Seatable por webhook hoje, o código aceitaria a origem `'google'` sem saber
que a disponibilidade real foi decidida pelo Tagme, não pelo restaurante. Score mantido em 11.
Fontes: [Estado de Minas, 10/06 (recapeado 01/12)](https://www.em.com.br/tecnologia/2026/06/7438034-google-lanca-ia-que-encontra-e-reserva-a-mesa-perfeita-para-voce.html).

</details>

---

### [ARQUIVADO 2026-11-02] Sete itens entre 09-14 e 10-09 — envelheceram sem decisão (24 a 49 dias em aberto), mais um já promovido e nunca destacado

Nenhum dos sete primeiros recebeu resposta do Stefano nem atualização nos últimos 21 dias — mesma regra de manutenção aplicada em 19/10. O oitavo (teto de concorrência da ElevenLabs) não envelheceu por falta de decisão: a decisão já tinha sido tomada em 2026-09-21 (promovido a PROTOTIPAR, `BACKLOG.md#elevenlabs-queueing`) e o item só não foi movido pra cá na hora certa. Conteúdo original preservado abaixo, sem reavaliação de score — arquivado por idade ou por processo, não por descarte de mérito.

<details>
<summary>[DISCUTIR 8/15] Prosus — controladora do iFood — está apostando no exato nicho da bets[2], só que por câmera e PDV — 2026-09-14</summary>

**Fonte:** [Startups.com.br](https://startups.com.br/negocios/rodada-de-investimento/prosus-sobe-aposta-em-ia-nos-restaurantes-e-investe-us-15m-na-emilia-ai/) · **Eixos:** P1 A1 D1 E2 L3

**O que é:** a Emilia AI (fundada por dois colombianos em 2024, sede nos EUA, Brasil declarado como mercado principal) levantou US$1,5M pre-seed, US$1M liderado pela **Prosus Ventures** (braço de venture early-stage da Prosus, controladora do iFood) + US$500k de anjos. O produto instala IA sobre câmeras de segurança que o restaurante já tem, cruzando vídeo com dado de PDV: agente "Coach" aponta oportunidade de upsell perdida (sobremesa/bebida não oferecida); agente "Sentinel" é antifraude (prato que saiu sem lançar, caixa que não bateu). Dois pilotos citados: Alife Nino (100+ estabelecimentos BR, ROI autodeclarado de ~28x — US$300/mês de receita extra por mesa contra US$10 de custo) e Jin Jin (rede franqueada do iFood, 77+ lojas em expansão da solução depois do Sentinel achar fraude em 12h de gravação analisada).

**O que a fonte não prova:** nenhum número de clientes totais, receita da Emilia, ou taxa de conversão fora dos dois pilotos citados — tudo relatado pelos próprios fundadores/clientes, sem auditoria terceira. Não há evidência de que a Emilia grava dado de cliente em CRM próprio ou fecha loop de receita — ela descreve só a camada de operação/antifraude, não de relacionamento com o hóspede.

**Por que toca este projeto:** a Emilia **não é concorrente direto** — não faz reserva, voz ou WhatsApp. Mas é evidência direta de capital de risco validando as apostas 2 e 3 do config (dado do cliente é o ativo; restaurante independente brasileiro é subatendido) vindo de um investidor que é a própria controladora do maior concorrente indireto do Brasil — a Prosus/iFood já comprou Get In (reservas), tem participação em Saipos/OPDV/3S Checkout e Anota AI, e agora financia uma camada de inteligência de operação para o mesmo público (restaurante independente brasileiro) que o Seatable ataca pelo lado de reserva/voz/WhatsApp.

**A pergunta:** isso é só mais uma peça do padrão já registrado (iFood comprando/financiando toda a camada operacional do restaurante independente brasileiro, settled como "conector de leitura" para Saipos) — ou o fato de ser câmera+PDV, não reserva, muda alguma coisa na urgência? Especificamente: se o Jin Jin (rede do próprio iFood) está escalando Sentinel/Coach para 77+ lojas, isso é sinal de que o iFood está testando, através de investidas, qual camada de inteligência vale comprar/replicar internamente depois — e a próxima pode ser justamente CRM/reserva, onde o Seatable joga?

</details>

<details>
<summary>[DISCUTIR 9/15] Twilio tagueia qualidade de áudio na perna PSTN — mas não mede o que falta de verdade — 2026-10-09</summary>

**Fonte:** [Twilio changelog](https://www.twilio.com/en-us/changelog.html) · **Eixos:** P3 A2 D1 E1 L2

**O que é:** o Twilio Voice Insights passa a marcar cada chamada como "HD Audio" (codec AMR-WB/Opus negociado) ou "Downsampled" (trecho caiu para banda estreita), exposto no Call Summary do Console, na REST API e em Event Streams. A tag é calculada na perna carrier/PSTN — diferente do componente Voice JS SDK já descartado em 24/08 (que só vale pra softphone de navegador), este é alcançável no caminho Twilio→Fly.io deste projeto, porque mede a perna do carrier, não o fork de Media Streams.

**O que a fonte não prova:** não há benchmark, amostra nem confirmação se a tag é recurso Basic (grátis) ou Advanced (cobrado por minuto). E, mais importante: ela mede qualidade de **codec** na perna PSTN, não **latência** nem **erro de barge-in** dentro do pipeline real (Fly.io → ElevenLabs/OpenAI Realtime) — que é o buraco central já registrado no `known_gaps` de instrumentação de voz.

**Aterramento no repo:** `callSid` já trafega por `api/_voice-server/session-manager.js`/`ws-server.js` (vindo do evento `start` do Media Stream), mas nunca é persistido em `agent_conversations` — só o `conversation_id` da ElevenLabs é salvo. Aproveitar esta tag exigiria schema novo + wiring, não é "grátis e já disponível". `grep` por "Voice Insights" no repo: zero ocorrências.

**A pergunta:** vale abrir um spike pra persistir o `call_sid` e consultar a tag HD Audio/Downsampled via Voice Insights REST API — como sinal barato de qualidade de codec na perna PSTN — ou isso é descartável porque não mede o que realmente falta (latência e barge-in dentro do pipeline Fly.io/ElevenLabs), que é o alvo real do `known_gap`?

</details>

<details>
<summary>[DISCUTIR 9/15] ElevenLabs trocou o default de TTS — mas o snapshot de payload já nos protege — 2026-10-05</summary>

**Fonte:** [ElevenLabs changelog](https://elevenlabs.io/docs/changelog) · **Eixos:** P3 A2 D1 E2 L1

**O que é:** a entrada de 05/10 do changelog da ElevenAgents traz três mudanças: "Update agent"/"Create agent draft" passam a compilar/validar structured procedures automaticamente (o repo não usa procedures nem branches de agente — zero superfície aqui); "Merge proposals" entra em alpha; e o modelo de TTS conversacional default passa de `eleven_flash_v2` para **`eleven_v4_turbo`** quando a chamada não especifica `model_id`.

**Por que isto não nos pega de surpresa, ao contrário do incidente de 24/08:** os dois pontos de criação de agente do Seatable (`api/_services/elevenlabsAgentService.js:883` e `api/elevenlabs-agent-create.js:128/245`) hardcodam `model_id` por idioma (`eleven_flash_v2` EN / `eleven_flash_v2_5` PT) em toda chamada — nunca herdam o default do fornecedor — e isso está travado por `api/__tests__/elevenlabs-agent-create-payload.test.js` desde o fechamento do spike `elevenlabs-payload-snapshot` (01/09). Esse teste cobre exatamente `tts.model_id`, então a mudança de default da ElevenLabs **não nos afeta sem ação nossa**. Correção aplicada no `known_gaps` do `intel.config.json` nesta rodada: a entrada que dizia "não há snapshot" estava desatualizada.

**O que a fonte não prova:** se o novo default se aplica retroativamente a agentes já existentes, nem traz número de latência/qualidade do `eleven_v4_turbo` em pt-BR.

**A pergunta:** dado que não somos afetados passivamente, vale abrir um spike para testar `eleven_v4_turbo` em pt-BR (latência/qualidade) como upgrade **deliberado** — já que a instrumentação de voz continua no `known_gap` zero-métrica — ou isso fica parado até existir medição de latência implementada?

</details>

<details>
<summary>[DISCUTIR 8/15] A Toast — parceira da Resy — está construindo o próprio atendente de telefone — 2026-10-07</summary>

**Fonte:** [Nation's Restaurant News](https://www.nrn.com/restaurant-technology/toast-unveils-an-array-of-new-ai-agents-for-restaurants) · **Eixos:** P2 A1 D2 E1 L2

**O que é:** a Toast expande o Toast IQ com a categoria "Team" (US$60/mês + US$9/funcionário), cujo carro-chefe é o Scheduling Agent já lançado (41% menos hora extra por funcionário, autodeclarado, sem amostra). Em paralelo, abriu early access para três agentes "em desenvolvimento": **Answering Agent** (atende ligação — a matéria não descreve como), Menu Agent (atualiza cardápio online) e Configurable Agents.

**O que a fonte não prova:** o Answering Agent é citado numa frase, sem mecanismo, telefonia, idioma, preço ou data de lançamento geral. Não há menção a Resy nesta peça — a ligação Resy+Toast é framing do scout, não da fonte.

**Por que toca este projeto mesmo assim:** Toast, já parceira do Digital Chit da Resy, confirma com mais um incumbente o padrão estrutural já registrado em `BACKLOG.md` (Resy+Toast, Square+OpenTable, Presto+Toast) de POS virando camada de atendimento — exatamente a `bets[0]` já revisada ("end-to-end é piso, não diferencial"). Não ameaça direto porque Toast não opera no Brasil e não fala português/WhatsApp.

**A pergunta:** Toast verticalizando o próprio atendimento telefônico por IA é mais uma confirmação de que "atender telefone" virou piso de qualquer POS americano. Vale usar esse movimento como gatilho comercial da Olímpia ("antes que um POS brasileiro copie isso aqui"), ou é cedo demais para um recurso ainda em early access sem data nem mecanismo publicado?

**Atualização 2026-12-28 — ainda sem mecanismo do Answering Agent; Toast IQ Grow entra em Alpha restrito fora dos EUA.** O Toast IQ Grow (US$699/mês, SEO/Reviews/Offers) ganhou um programa "growth partner" com especialista humano dedicado em acesso limitado no Reino Unido/Irlanda (dezembro/2026), perfil-alvo 1–3 lojas — não é GA nem self-serve, é piloto com humano no loop. O changelog oficial de produto da Toast não acrescenta nada ao Answering Agent além da mesma frase de outubro ("Answers the phone"). A pergunta de 07/10 segue idêntica, sem fato novo que a resolva.

</details>

<details>
<summary>[DISCUTIR 10/15] Slang AI vende memória-entre-chamadas; o Seatable já lê memória na ligação, mas nunca escreve de volta — 2026-10-05</summary>

**Fonte:** [PRNewswire](https://www.prnewswire.com/news-releases/slang-ai-introduces-the-superhost-the-most-natural-restaurant-caller-experience-in-the-world-302898024.html) · **Eixos:** P3 A2 D2 E1 L2

**O que é:** o "Superhost" da Slang AI persiste memória entre chamadas chaveada por telefone (reconhece recorrente, reserva futura, alergia, aniversário), afirma distinguir tom emocional na fala ("ok exasperado" vs. "ok satisfeito"), fala 97 idiomas e monitora toda chamada sob SOC2 Type II. Cobre telefone, texto e web — sem WhatsApp. Três clientes citados (Gusto54, KNEAD, Founding Farmers), satisfação autodeclarada 95%+, sem metodologia nem amostra.

**Correção à premissa inicial:** a ligação de voz do Seatable **não é cega hoje**. `api/_voice-server/ws-server.js` (~linha 196-214) já chama `buildGuestContext` de `api/_services/guestMemory.js` e injeta preferências/ocasiões/notas de gerente no system prompt antes da ligação conectar, desde `b49b8dd2` (26/08). O que de fato falta, confirmado por grep, é o sentido contrário: `extractMemoriesFromWhatsApp` só é chamado em `api/_lib/channels/message-processor.js` (canal WhatsApp) — nenhuma ligação de voz escreve memória nova de volta. Também confirmado por grep: zero detecção de tom/sentimento em `api/_voice-server/` — isso é exclusivo da Slang hoje. E `LANGUAGE_CONFIG` em `api/_lib/persona-prompt-builder.js` cobre só 6 idiomas, bem abaixo dos 97 anunciados (provavelmente diferença de prompt, não de motor — ambos usam ASR/TTS de terceiro).

**O que a fonte não prova:** 95%+ de satisfação e "milhares de locais" são números do próprio vendedor, sem amostra, sem comparação com baseline, sem benchmark auditável.

**A pergunta:** com um concorrente bem financiado vendendo memória-entre-chamadas e monitoramento de qualidade como diferencial — ambos itens que tocam exatamente um `known_gap` já registrado (zero instrumentação de latência/qualidade de voz) e uma assimetria real no código (voz lê memória, nunca escreve) — vale adiantar na fila: (a) fechar o round-trip de memória na ligação de voz, e (b) a instrumentação de qualidade/latência já conhecida? Ou isso continua atrás da prospecção e do Racha na priorização atual?

</details>

<details>
<summary>[DISCUTIR 8/15] DashOS: a DoorDash executa a bets[1] em escala, com números que ninguém auditou — 2026-09-30</summary>

**Fontes:** [Investing.com (DashOS)](https://www.investing.com/news/company-news/doordash-launches-dashos-platform-to-connect-restaurant-services-93CH-4925247) · [TechCrunch (agente iMessage)](https://techcrunch.com/2026/09/30/doordash-launches-an-ai-agent-you-can-text-to-order-food/) · **Eixos:** P2 A1 D2 E1 L2

**O que é:** DashOS unifica num perfil único por restaurante marketplace, pedido direto, loyalty e reserva (via SevenRooms, já da DoorDash), com IA para recomendação de reserva, resposta a review, campanha e atendimento de voz. No mesmo dia, a DoorDash lançou (waitlist EUA) um agente de pedido por texto livre dentro do Apple Messages, casando telefone a histórico e montando pedido de grupo com preferência por pessoa. Números citados pela própria empresa: +15% em reservas num teste de jul-ago, US$10mil+/mês de receita por restaurante atribuída ao Voice AI da SevenRooms, US$150M em vendas via campanha (jan-ago), 1,8x/1,75x em frequência/gasto no loyalty — tudo sem amostra, controle ou metodologia publicados.

**Por que toca este projeto:** é a execução em produto, com números (ainda que não auditáveis), do movimento de consolidação já registrado como mudança estrutural desde 22/08 (DoorDash comprando SevenRooms) — confirma, não inaugura. Toca `bets[1]` (dado do cliente é o ativo) e o mesmo ponto que o known_gap já registra: `api/square.js` descarta o catálogo e não existe tabela de menu, `api/_voice-server/tool-handler.js` só tem tools de reserva, zero pedido/takeout — exatamente o que o agente de iMessage ilumina.

**O que a fonte não prova:** todos os números-chave são autodeclarados; o agente de iMessage é anúncio de waitlist, sem métrica de adoção ou precisão.

**A pergunta:** a DoorDash escolheu iMessage, não WhatsApp — fora do Brasil por desenho, o que reforça o `settled` de que o WhatsApp é a porta que os americanos não têm. É só questão de tempo até um incumbente brasileiro (iFood/Rappi) replicar o mesmo agente dentro do WhatsApp? Se replicar, a janela de "reserva conversacional em português" fecha em meses. Vale tratar pedido como extensão natural do agente de WhatsApp agora, ou isso fica fora do produto por decisão (reserva+CRM, não marketplace de pedido)?

</details>

<details>
<summary>[DISCUTIR 9/15] Supabase cobra Logs Ingest por uso a partir de 2027 — vale uma checagem agora? — 2026-09-28</summary>

**Fonte:** [Supabase Changelog](https://supabase.com/changelog/logs-usage-based-pricing) · [docs — logs-ingest](https://supabase.com/docs/guides/platform/manage-your-usage/logs-ingest) · [docs — logs-query](https://supabase.com/docs/guides/platform/manage-your-usage/logs-query) · **Eixos:** P3 A1 D2 E2 L1

**O que é:** a Supabase está movendo Logs (Postgres, PostgREST/API gateway, Auth, Storage,
Realtime, Edge Functions) de "incluído sem medição" para cobrança por uso. Planos
Pro/Team/Enterprise ganham 20GB/mês de ingest incluídos, US$0,50/GB de excedente (Free: 1GB);
a cota de consulta de log escala 100:1 com o ingest pago, e estourá-la degrada acesso (rate
limit, depois retenção encolhida, depois corte). **Billing e enforcement só começam no início
de 2027** — o medidor já roda hoje no dashboard, mas nada é cobrado ou bloqueado ainda.
Supabase afirma que mais de 90% dos projetos ficam dentro do limite grátis. Números batidos
em três fontes independentes (changelog + duas páginas de doc).

**Correção de mecanismo, decisiva:** a hipótese inicial deste candidato era que os ~191
`console.log`/`createSecureLogger` das funções serverless da Vercel alimentariam esse
medidor. **Não alimentam** — Logs Ingest mede tráfego dos serviços da própria Supabase, não
stdout de função Vercel, a menos que exista um Log Drain explícito ligando as duas coisas
(`grep` vazio no repo por "log drain"/"logflare"). O vetor de risco real, se houver, é volume
de query Postgres/PostgREST/Realtime — que sim escala com o produto
(`supabaseAdmin`/`supabaseClient` chamado em ~480 arquivos) — mas não há como quantificar sem
abrir o dashboard ao vivo da Supabase, fora do alcance de uma leitura de repositório.

**Por que toca este projeto:** Supabase é o banco único e `settled` do projeto
(`intel.config.json`), e o `CLAUDE.md` já tem uma seção inteira de "Vercel Cost Rules"
nascida de um incidente real de fatura (US$375, março/2026) — o mesmo tipo de risco
operacional, em fornecedor diferente.

**O que a fonte não prova:** nenhum dado sobre o volume atual de ingest do projeto Seatable
existe fora do dashboard ao vivo — a estimativa de estouro é especulação de ordem de
grandeza, não fato verificado.

**A pergunta:** vale abrir agora uma seção "Supabase Cost Rules" no `CLAUDE.md` (espelhando
as regras da Vercel) e checar uma vez o GB de log ingest atual no dashboard — ou é cedo demais
dado que o enforcement só começa em 2027 e mais de 90% dos projetos nunca estouram o limite
grátis?

</details>

<details>
<summary>[DISCUTIR 8/15] Qual é o teto de concorrência do workspace ElevenLabs? — 2026-08-24</summary>

**Fonte:** [ElevenLabs changelog, 17/ago](https://elevenlabs.io/docs/changelog/2026/8/17) · **Eixos:** P2 A2 D1 E2 L1
**Ponteiro de trabalho:** o `queueing_config` saiu de campo anunciado para GA — spike aberto → `BACKLOG.md#elevenlabs-queueing`

**O que é:** a plataforma ganhou `queueing` (`AgentQueueingConfig`) com `enabled` e `wait_timeout_seconds` até 1.800s — com fila ligada, o chamador espera quando o agente bate o teto de concorrência, em vez de ser recusado.

**O que sobrou, e é real:** a `ELEVENLABS_API_KEY` é uma só para todos os inquilinos, então o teto de concorrência é **compartilhado** — e o código não trata recusa em lugar nenhum.

**Atualização 2026-09-21 — a pergunta original ganhou uma resposta parcial.** O changelog de 14/09 GA o exato `queueing_config` que este item só via como campo isolado: `enabled` (default `false`) + `wait_timeout_seconds` (1-1800), áudio de espera customizável via `hold-audio`, e eventos `queue_status` (`waiting`/`admitted`/`timed_out`) em tempo real — tudo dentro de `platform_settings`, o mesmo objeto que `elevenlabsAgentService.js` já popula em `POST /agents/create`. Aterramento novo, direto do código: quando o `register-call` inicial falha (`api/twilio-voice-connect.js:299-303`), a ligação recebe `<Say>` + `<Hangup/>` imediato — nenhuma fila, nenhum retry, hoje. Para um produto cuja aposta central é não perder ligação de reserva, isso é o modo de falha exato que o `queueing_config` resolveria, **se** ele se aplicar ao fluxo Twilio nativo inbound (não confirmado na fonte). Vira spike → `BACKLOG.md#elevenlabs-queueing` (ainda sem spike rodado, conforme `STATE.md`).

**A pergunta:** qual é o teto do workspace no plano atual, e alguma casa já perdeu ligação por bater nele? Sem esse número e sem um caso real, ligar `queueing` é capacidade sem demanda — e segurar um cliente de restaurante em espera pode ser pior que dar sinal de ocupado.

Promovido a PROTOTIPAR 12/15 em 2026-09-21 (`BACKLOG.md#elevenlabs-queueing`) — ficou ESQUECIDO em "Em aberto" por seis semanas depois da própria promoção, em vez de ser movido para cá. Arquivado agora por processo, não por idade de decisão: a pergunta sobre o teto numérico do workspace segue sem resposta, mas o produto (fila em vez de desligar a ligação) já está na fila de trabalho e não precisa de um segundo veredito.


</details>

---

### [ARQUIVADO 2026-10-19] Quatro itens entre 01/09 e 25/09 — envelheceram sem decisão (24 a 48 dias em aberto)

Nenhum recebeu resposta do Stefano nem atualização nos últimos 21 dias. A consulta da ANPD
citada no primeiro item já fechou (prazo era 16/10) — a pergunta que ele fazia não existe mais
do jeito que foi escrita. Conteúdo original preservado abaixo, sem reavaliação de score —
arquivado por idade, não por descarte de mérito.

<details>
<summary>[DISCUTIR 8/15] A ANPD abre agenda regulatória de IA/decisão automatizada 2027-2028 — a janela de contribuição fecha em 11 dias — 2026-09-01 (consulta aberta)</summary>

**Fonte:** [gov.br/ANPD](https://www.gov.br/anpd/pt-br/assuntos/noticias/anpd-abre-ts-agenda-regulatoria-e-avaliacao-de-resultado-regulatorio) · **Eixos:** P2 A2 D1 E2 L1

**O que é:** a ANPD abriu tomada de subsídios via Brasil Participativo para a Agenda Regulatória 2027-2028, com prazo até **16/10/2026** (faltavam ~11 dias à data de escrita). O eixo "Privacidade e Proteção de Dados" lista reconhecimento facial, dados de saúde e **decisões automatizadas** como temas prioritários. Não existe texto normativo ainda — é coleta de prioridades, sem obrigação nascendo da consulta em si.

**Por que tocava este projeto:** reserva, cancelamento e campanha do Seatable são decisão automatizada por LLM sobre dado de cliente final brasileiro. O guardrail determinístico que existe (`claim-linter.js`, `settled`) é escopado só para a prospecção (Olímpia) — o caminho de atendimento ao cliente final (`api/_services/whatsapp/conversation.js`, `reservation-tools.js`) usa só grounding de prompt, sem linter equivalente. Segunda vez em cinco semanas que a ANPD sinalizava capacidade de regular IA conversacional (depois da notificação a 22 plataformas, 25/08).

**O que a fonte não prova:** nenhuma fonte menciona atendimento ao consumidor, restaurante, voz ou WhatsApp — a conexão era inferência, não afirmação da ANPD. É agenda, não norma.

**A pergunta (não respondida, janela fechada em 16/10):** valia gastar meio dia submetendo contribuição na consulta pedindo proporcionalidade para PMEs que operam IA de terceiro (OpenRouter/ElevenLabs) nas futuras regras sobre decisão automatizada? Perdeu o prazo de ação; o guardrail-gap em si (claim-linter não cobre o caminho de atendimento ao cliente final) continua real e pode voltar como item novo se a ANPD publicar texto normativo.

</details>

<details>
<summary>[DISCUTIR 8/15] Gupshup baixa a barreira de "voz+WhatsApp no-code" a US$0,035/min — mas a comparação de preço é falsa — 2026-09-04</summary>

**Fonte:** [PRNewswire](https://www.prnewswire.com/news-releases/gupshup-launches-self-serve-voice-ai-platform-extending-conversational-engagement-into-phone-calls-302869131.html) · **Eixos:** P2 A1 D2 E1 L2

**O que é:** a Gupshup (BSP com 50 mil+ empresas em 100+ países) abriu console self-serve no-code para montar agente de voz sobre PSTN e sobre o canal de voz do WhatsApp, STT/TTS/LLM plugáveis por fora, US$0,035/min de orquestração (100 min grátis de teste). Sem benchmark de acurácia/latência; números de escala (10bi interações/mês, 500mi chamadas/mês) são da Gupshup inteira, não do produto de voz.

**Por que a comparação de preço não funciona:** US$0,035/min é só a orquestração — STT/TTS/LLM cobram por fora e o TCO real depende do que o cliente escolhe. ElevenLabs sozinho já cobra US$0,08/min fixo, antes de Twilio PSTN e LLM separados — comparar os dois números direto é enganoso. Nenhuma presença confirmada no Brasil.

**Por que tocava este projeto mesmo assim:** é mais um dado concreto de que "montar voz+WhatsApp" está sendo comoditizado por qualquer negócio — reforça a tese já revisada em `bets[0]` ("end-to-end é piso, não diferencial") sem ser, por si, concorrente direto de restaurante.

**A pergunta (não respondida):** a comoditização de voz+WhatsApp no-code (Gupshup é mais um exemplo, ao lado de Bland/Vapi/Retell) já estava coberta pela revisão de `bets[0]` de 01/09 — o próprio texto original já apontava que a resposta estratégica estava fechada. Arquivado sem spike de TCO.

</details>

<details>
<summary>[DISCUTIR 8/15] Supabase fecha 44 CVEs no Postgres — upgrade manual, sem prazo, sem CVE crítico contra RLS — 2026-09-25</summary>

**Fontes:** [Supabase changelog](https://supabase.com/changelog/postgres-15-19-17-11-breaking-changes) · **Eixos:** P2 A2 D1 E2 L1

**O que é:** Supabase empacotou cinco ciclos de segurança upstream do Postgres (15.14→15.19, 17.6→17.11), fechando 44 CVEs. Só dois são nomeados: CVE-2026-14663 (pgcrypto parava de descriptografar dados PGP com cifra legada, silenciosamente) e CVE-2026-2004 (só superuser pode anexar estimador de seletividade customizado a um operador). Upgrade é manual, disponível no painel desde 28/09; projetos novos já nascem na versão nova.

**Por que não era mais urgente que isso:** nenhum CVE nomeado é RLS bypass ou privilege escalation contra o modelo multi-tenant (`settled`); CVE-2026-2004 exige papel de superuser, que tenants comuns não têm. `grep` no repo inteiro por `pgcrypto|ltree|btree_gist|pgp_sym_encrypt|pgp_pub_encrypt|cipher-algo` devolve zero arquivos — as breaking changes publicadas (reindexação, re-criptografia) não têm nenhuma superfície aqui.

**A pergunta (não respondida):** agendar o upgrade do Postgres 15.19/17.11 no dashboard da Supabase (zero extensão nossa precisa de reindexação ou re-criptografia, confirmado por grep) continua uma tarefa de baixo risco e baixa urgência, pendente de uma janela de manutenção.

</details>

<details>
<summary>[DISCUTIR 8/15] Flipdish: dez mil pedidos por telefone confirmam o gap de takeout que o repo já tem nomeado — 2026-09-16</summary>

**Fonte:** [Retail Technology Innovation Hub](https://retailtechinnovationhub.com/home/2026/9/16/flipdish-ai-phone-agent-reaches-10000-orders-bringing-in-over-230000-to-uk-and-irish-restaurants) · **Eixos:** P2 A1 D2 E1 L2

**O que é:** marco de adoção (não feature nova) do AI Phone Agent da Flipdish, lançado em nov/2025 para restaurantes do Reino Unido e Irlanda: 10.000+ pedidos processados, £230mil+ gerados. Atende ligação, tira pedido com upsell de acompanhamento, envia direto pro POS/KDS próprio da Flipdish. Números só do CEO, sem contagem de restaurantes ativos nem baseline. Próximos passos anunciados: alteração de pedido, horário de funcionamento, CRM/workflow.

**Por que tocava este projeto:** `api/_voice-server/tool-handler.js` tem 8 tools, todas de reserva — zero de pedido/takeout, o mesmo buraco que `api/square.js` aprofunda ao descartar o catálogo do Square em vez de gravar como tabela consultável (`known_gaps`). O BACKLOG já tem um spike vizinho (`tool-evento-privado`, PROTOTIPAR 11/15) para "zero de evento", mas nenhum cobre "zero de pedido" — são gaps distintos.

**O que a fonte não prova:** os números são autodeclarados e sem amostra — não dá pra saber se é tração ampla ou duas contas grandes puxando a média. Não há detalhe técnico do motor de voz por trás.

**A pergunta (não respondida):** o gap de takeout vira frente própria de spike — exigindo primeiro uma tabela de menu, que hoje não existe em lugar nenhum do banco — ou fica atrás do `tool-evento-privado` já enfileirado? Ganhou reforço nesta semana (ver item novo "Deliverect×Yext" no Radar e `BACKLOG.md#ucp-catalogo-legivel`) mas segue sem spike rodado.

</details>

### [ARQUIVADO 2026-10-05] Treze itens entre 24/08 e 10/09 — envelheceram sem decisão (25 a 35 dias em aberto)

Nenhum recebeu resposta do Stefano, e nenhum teve atualização ("Absorvido em..."/"Atualização...") dentro dos últimos 21 dias — diferente da saga de WhatsApp pricing (08/24), do item Português+WhatsApp (09/01) e do item do teto de concorrência da ElevenLabs (08/24, atualizado em 21/09 e devolvido a "Em aberto" — ver `BACKLOG.md#elevenlabs-queueing`), todos mantidos vivos por continuações recentes e por isso fora deste lote. Conteúdo original preservado abaixo, sem reavaliação de score — arquivado por idade, não por descarte de mérito. Esta é a primeira vez que o pipeline aplica a regra de 21 dias de forma exaustiva em vez de arquivar só 3 por vez — o backlog de itens nunca decididos tinha crescido para 13.

<details>
<summary>[DISCUTIR 8/15] O OpenTable virou marketplace de 20+ parceiros de voz — e comoditizou o vendor isolado — 2026-08-31</summary>

**Eixos:** P2 A1 D2 E1 L2

**O que é:** o maior pacote de features já lançado pela OpenTable: mais de 20 parceiros de
voice AI de terceiros plugados na plataforma assentaram 3M comensais (+270% ano a ano) sem tirar
o host do salão; "Table Automations" ajusta mínimos de mesa por demanda ao vivo (2M+ automações em
teste); relatório em linguagem natural em teste; e integrações de descoberta com Google, ChatGPT,
Copilot, Perplexity e Alexa (17x mais comensais assentados via LLM ano a ano).

**Por que toca este projeto:** é o terceiro movimento em duas semanas (depois de Resy+Toast 13/08 e
Square+OpenTable 18/08, já registrados em 25/08) confirmando que incumbentes de reserva viram
camada de agregação — só que aqui o ângulo é o inverso: a OpenTable **não construiu voz própria**,
abriu para vendors de voz virarem módulo plugável. Isso é evidência a favor de `bets[0]` do lado do
incumbente americano: quem é dono do CRM/reserva sempre tem mais poder de barganha que um vendor
de voz isolado. `api/_lib/manager-agent.js` já expõe `compare_periods` — o "relatório em linguagem
natural" que a OpenTable testa é capacidade que o Seatable já tem em escala single-location.

**O que a fonte não prova:** todos os números são "dados internos da OpenTable" num release, sem
metodologia, amostra nem auditoria externa. "Table Automations" e o relatório em linguagem natural
seguem em teste, sem data de disponibilidade geral.

**A pergunta:** o padrão "voz vira módulo plugável dentro de quem é dono do CRM" confirma que o
Seatable deveria continuar sendo dono do motor de voz (não terceirizar), ou vale explorar um
"Table Automations" próprio (mínimos de mesa dinâmicos por demanda), que hoje não existe em nenhuma
linha do código?

**Atualização 2026-11-23 — mais um nome no marketplace, evidência mais fraca que a média.** A
Axify ("AI Workforce") entrou no mesmo marketplace de voz do OpenTable, juntando-se a VOICEplug/
Maple/Hostie/PolyAI/SoundHound/Tablevoice (10/10). Os únicos números — AUD 1,26M em "oportunidade
comercial" e 621 horas devolvidas à equipe — vêm de um piloto autodeclarado de **3 restaurantes**
de um único grupo hoteleiro (Laundy Hotels), mais fraco que os dados agregados que a própria
OpenTable já havia publicado (3M comensais, +270% a/a). Não muda a leitura estratégica nem a
pergunta já aberta. Score mantido em 8.

---

</details>

<details>
<summary>[DISCUTIR 9/15] A Owner.com prova a bets[0] em escala de US$2,3 bilhões — 2026-08-31</summary>

**Eixos:** P2 A1 D2 E1 L3

**O que é:** a Owner.com captou Série D de US$240M (Goldman Sachs Alternatives, avaliação
US$2,3bi), já em >US$100M de ARR e com "mais localizações nos EUA que Domino's ou Taco Bell". A
plataforma nasceu como site+pedido online+POS próprio+app com loyalty para restaurante
**independente** americano, e embutiu atendimento telefônico por IA e geração de campanha como
mais um módulo de um pacote já maduro — não é um produto de voz que virou plataforma (como a
Palona), é uma plataforma que já era dona do POS e acrescentou a voz.

**Por que toca este projeto — sem fundir com o item da Palona (22/08):** são dois concorrentes
distintos executando a mesma `bets[0]` ("end-to-end vence ponto-a-ponto... quando o POS embutir
voz"), mas em estágios opostos — Palona é Série A começando pela voz e indo para operações em
redes; Owner é Série D já com POS próprio, mirando o mesmo público (**restaurante independente**)
que é a audiência do Seatable, mais próxima que a da Palona. Ataca também o mesmo ponto do item
Delivery Hero (24/08): o Manager AI daqui só tem `compare_periods` (leitura) em
`api/_lib/manager-agent.js`; a automação de campanha da Owner é exatamente a capacidade de
**escrita** que falta.

**O que a fonte não prova:** todos os números (ARR, +40% tráfego, +40% receita, 2x reorder) são
autodeclarados pela própria empresa no release, sem baseline nem auditoria externa. Owner.com não
tem reserva de mesa como núcleo — é pedido/delivery-style — e não há menção a Brasil ou expansão
com prazo.

**A pergunta:** (a) o Seatable deveria ampliar ambição para possuir mais da pilha (POS/pedido)
como a Owner fez, ou a aposta continua sendo ficar estreito em reserva+voz+CRM em português,
apostando que players americanos não localizam pro Brasil tão cedo (`bets[2]`)? (b) vale que a
automação de campanha (`api/retention-campaigns.js`, `api/cron/automated-campaigns.js`) vire
ferramenta de escrita do Manager AI agora, replicando o que a Owner já embala como feature única?

---

</details>

<details>
<summary>[DISCUTIR 10/15] O whisper-1 sai do ar em 2027-02-26, e o repo usa em dois lugares — 2026-08-31</summary>

**Eixos:** P3 A2 D1 E2 L2

**O que é:** a OpenAI confirmou na doc oficial de deprecações que `whisper-1`, `gpt-4o-transcribe`,
`gpt-4o-mini-transcribe` e `gpt-4o-transcribe-diarize` foram notificados de descontinuação em
26/08/2026 e saem da API em **26/02/2027** (~6 meses de corda). Migração recomendada: `gpt-transcribe`
para áudio já gravado, `gpt-live-transcribe` para stream ao vivo.

**Por que toca este projeto:** `whisper-1` está hardcoded em dois lugares que batem na API nativa da
OpenAI (fora do OpenRouter, que só cobre chat/completions): dentro do `session.update` do backend de
voz OpenAI Realtime (`api/_voice-server/backends/openai-realtime.js:96`,
`input_audio_transcription: { model: 'whisper-1' }`) e no endpoint REST de transcrição
(`api/_lib/whatsapp-interactions.js:229`, função `transcribeVoiceMessage`, compartilhada entre o
webhook de WhatsApp do cliente e o inbound de áudio da Olímpia). Isso toca direto o `known_gaps`
sobre os dois motores de voz divergirem sem instrumentação — trocar o modelo de transcrição sem
cuidado no lado Realtime aprofunda essa divergência.

**O que a fonte não prova:** a doc não confirma se o campo `input_audio_transcription` da sessão
Realtime aceita os novos nomes de modelo como valor de `model`, nem se o endpoint REST
`/v1/audio/transcriptions` aceita o mesmo payload multipart sem mudar contrato. "Trocar a string em
duas linhas" é hipótese, não fato verificado.

**A pergunta:** vale um spike de poucas horas AGORA para confirmar compatibilidade de payload nos
dois caminhos (Realtime + REST), ou isso empilha atrás dos itens mais urgentes de voz já conhecidos
(VAD hardcoded, `fly.toml` apontando para caminho de build inexistente, PersonaPlex não
implementado)? Seis meses de prazo dão folga, mas nenhum dos dois usos tem teste hoje que pegaria
uma quebra silenciosa no dia da desativação.

---

**Absorvido em 2026-09-01** (candidato "a família gpt-4o-transcribe também cai" veio de novo e foi
DESCARTADO por duplicidade — o texto acima já a nomeava). Duas correções vieram do repositório, não
da fonte: **(1) "dois lugares" subconta.** `transcribeVoiceMessage` (`whatsapp-interactions.js:205`)
tem três consumidores — `api/_lib/channels/meta-adapter.js:99` (áudio do cliente),
`api/_lib/prospecting/prospect-inbound.js:68` (áudio de prospect da Olímpia) e a reexportação em
`:269`. São dois *call sites* da string `'whisper-1'`, mas **três caminhos de produto** quebram no
mesmo dia. **(2) É o lado Realtime que justifica o spike, não o REST.** O caminho REST monta
multipart com `file` + `model` + `language` e lê `result.text` — troca de string, superfície mínima.
No Realtime, `whisper-1` é valor de `input_audio_transcription` dentro do `session.update`
(`openai-realtime.js:85-105`), no mesmo objeto que carrega o `turn_detection: server_vad` hardcoded,
e nada documenta que o campo aceite `gpt-live-transcribe`. *Busca por `gpt-4o-transcribe` no código:
zero ocorrências — registrado para não reabrir este candidato uma terceira vez.*

---

</details>

<details>
<summary>[DISCUTIR 8/15] O Pix ganhou 80 dias de contestação, e a Olímpia vende Pix sozinha — 2026-09-01</summary>

**Fonte:** [IN BCB nº 766 — Manual do DICT v8.5](https://www.bcb.gov.br/estabilidadefinanceira/exibenormativo?tipo=Instru%C3%A7%C3%A3o%20Normativa%20BCB&numero=766)

**O que é, com a imprensa corrigida em dois pontos:** a IN BCB 766/2026 publica a v8.5 do Manual
Operacional do DICT, cujo histórico de revisão traz *"Ampliação do prazo para contestação de
transação de devolução para 80 dias"*, alterando as seções 20.1.1, 20.1.9 e o passo 5 da 20.2. **A
vigência é 01/09/2026** pela redação da IN 767 — não 31/08, como saiu na imprensa. E o escopo é mais
estreito que a manchete: não é o prazo geral de contestação de fraude, é o prazo para contestar **por
fraude uma transação de devolução**. Coerente com a mudança irmã (atributo `TransactionDepth`, que
só entra em 26/10/2026): o BCB está construindo rastreamento de fraude em camadas.

**Por que toca este projeto — e não é onde parecia:** **não há Pix em nenhum fluxo de pagamento do
Seatable.** Os três caminhos de cobrança são Stripe-cartão, e `api/create-deposit-intent.js` usa
`capture_method: 'manual'`, que por construção exclui Pix — rail de push não tem autorização e
captura. O ponto de contato real é outro e é reputacional: o deck da Olímpia
(`api/_lib/prospecting/deck-html.js:80`) vende Pix como *"custa menos que crédito e cai no mesmo
dia"*, e **sai sozinho, sem humano**, sob o claim-linter — que é `settled` deste projeto. A
afirmação não é falsa (o dinheiro liquida mesmo no dia), mas fica incompleta agora.

**A pergunta:** isso merece regra nova no claim-linter, ou é ruído para um restaurante de SP que já
convive com chargeback de cartão? *Verificação de 10 minutos, independente da resposta:
`api/event-checkout.js` é o único endpoint com `currency: 'brl'` + `automatic_payment_methods`
ligado — o Pix pode estar aparecendo no PaymentElement por configuração de painel da Stripe, sem uma
linha de código.*

---

</details>

<details>
<summary>[DISCUTIR 8/15] Um concorrente europeu de voz+WhatsApp já está na LATAM, mas não no Brasil — 2026-09-01</summary>

**Fontes:** [bookline.ai](https://bookline.ai/en/restaurants) · [ICF Capital, Série A 30/09/2025](https://www.icf.cat/en/actualitat/noticies/2025/bookline-tanca-ronda-serie-a-accelerar-expansio-internacional)

**Atualização 2026-09-10 — segundo data point do mesmo movimento (fundido, não item novo):** a
HeyDiga (Madri, €5,5M seed, K Fund/Italian Founders Fund/Decelera) roda o mesmo overlay de
voz+WhatsApp sobre software de reserva já instalado, mas como 1 de 5 verticais white-label
(DigaFood — as outras são beleza, automotivo, clínica, imobiliário). 200+ clientes em Espanha/
França/Itália, 78% de resolução sem humano — autodeclarado, sem metodologia publicada. O capital
novo mira justamente aprofundar a integração com reserva de restaurante, apontada pela própria
empresa como a vertical de maior volume de ligação não atendida entre as cinco. **Igual à
Bookline, Brasil e LatAm não aparecem em nenhuma fonte primária** — a única ressalva geográfica
declarada é generalizar idioma/norma dentro da própria Europa. Fontes:
[Dealroom](https://dealroom.co/news/149956-heydiga-raises-5-5m-seed-to-automate-business-customer-chats-with-ai/) ·
[Pomegra](https://pomegra.io/startups/heydiga-lands-5-5m-to-automate-business-calls-2026-09-11).

**O que é:** a Bookline (Barcelona, ~7 anos) vende camada conversacional para hotelaria — agente de
voz que atende o telefone, agente de WhatsApp e campanhas —, com a **voz como carro-chefe**. Não é
sistema de reservas: é overlay que grava dentro de TheFork, Cover Manager e Restoo. Série A de €3,5M
em 30/09/2025, 1.700+ clientes, 16 países.

**Duas correções que enfraquecem o item e o tornam mais útil:** o "€450M em reservas geridas" se
decompõe em **€100M de restaurante + €350M de hotel** — 78% do volume vem de fora do segmento
disputado. E a contagem de clientes diverge entre as fontes (1.200 no site, 1.500 na cobertura,
1.700 no release). Item **sem evento datado na janela**: é descoberta de nome, não notícia.

**Por que toca este projeto:** a `bets[2]` diz que o restaurante independente brasileiro é
subatendido pelos players **americanos**. A Bookline é europeia, e faz o mesmo par de canais que os
8 tools de `api/_voice-server/tool-handler.js` cobrem. Não refuta a aposta — mas o Brasil **não
aparece em nenhuma fonte primária**: as prioridades LATAM declaradas são México, Colômbia e Chile.
Somando ao overlay sobre booking europeu (TheFork/CoverManager não são players no Brasil) e à base
majoritariamente hoteleira, o restaurante independente de SP com WhatsApp-first segue descoberto.

**A pergunta, revisada com dois data points:** dois players europeus financiados (Bookline em
01/09, HeyDiga agora) estão dobrando aposta especificamente em restaurante como vertical de maior
chamada não atendida, e nenhum dos dois cita Brasil/LatAm — isso é evidência de que a janela
geográfica da `bets[2]` é mais curta do que se pensava, ou a ausência repetida em ambas as fontes
primárias é, na verdade, o sinal mais forte de que a tese segue de pé? Se for sequenciamento,
quantos meses de janela a `bets[2]` realmente tem, e a resposta é acelerar contrato âncora em SP
ou aprofundar o que nenhum dos dois tem (o loop de dado do cliente, já vivo em
`api/_lib/pos/service-completion-core.js`)?

---

</details>

<details>
<summary>[DISCUTIR 8/15] O servidor de voz de restaurantes paulistanos roda em Paris — 2026-09-01</summary>

**Fonte:** [Fly.io Status](https://status.flyio.net/) · [feed RSS](https://status.flyio.net/feed.rss)

**O que é:** cinco eventos de rede na Fly.io entre 26 e 31/08 — WireGuard gateway (26/08, só afeta
`flyctl`), **Anycast Edge Maintenance** (27/08, global, com o texto explícito *"long-running
connections like WebSocket required reconnection"*), packet loss em **GRU** (28/08), HTTP/2
disruptions (29–31/08) e 6PN Private Network Maintenance (31/08). Todos resolvidos, nenhum durou
horas.

**O achado está no repo, não na fonte:** o `fly.toml` tem `primary_region = 'cdg'` — **Paris**. O
incidente da manchete, o único de São Paulo, não tocou o app. Dos cinco, só o Anycast global de
27/08 morde de verdade, porque a chamada de voz é exatamente uma conexão longa
(Twilio Media Streams → `wss://seatable-voice.fly.dev/ws`).

**O que isso expõe é maior que o incidente:** cada turno de fala de um restaurante de SP paga
~180–200 ms de RTT transatlântico, permanentemente, no workload menos tolerante do produto — pior,
todo dia, que qualquer um desses cinco eventos. E não há como saber se algum deles derrubou uma
chamada: `getHealthStatus` (`api/_voice-server/ws-server.js:436`) devolve só
status/activeSessions/connectedClients/uptime — zero latência, zero contador de reconexão, zero
barge-in. Nada externo faz poll nele; `api/cron/health-alert` cobre os crons da Vercel e
`api/_lib/integration-probes.js` não menciona voz nem Fly. A fonte não prova impacto e o repo não
tem como desmentir.

**A pergunta:** mover para `gru` às cegas assumindo que geografia ganha, **instrumentar latência
primeiro** e decidir com número, ou aceitar `cdg` porque o gargalo real é o backend de IA
(OpenAI/ElevenLabs, ambos US/EU) e a perna Brasil→Paris é ruído perto disso? *Nota de bordo,
independente da resposta: o `fly.toml` aponta o build para `api/voice-server/Dockerfile`, caminho
que não existe — o deploy do servidor de voz está quebrado hoje.*

---

</details>

<details>
<summary>[DISCUTIR 10/15] Procedures GA na ElevenLabs — a peça que faltava não é tool, é orquestração — 2026-09-07</summary>

**Fonte:** [ElevenLabs changelog, 24/ago](https://elevenlabs.io/docs/changelog/2026/8/24)
**Ponteiro de trabalho:** o spike já aberto no BACKLOG para o known_gap relacionado → `BACKLOG.md#tool-evento-privado`

**O que é:** este item estava pendente desde 01/09 (nota no Radar: "pede triagem própria na passada seguinte") — a entrada de 24/08 do changelog da ElevenLabs, aberta agora por completo. "Procedures" saiu de beta para GA: um bloco de instrução específico de tarefa, amarrado a um gatilho que decide quando entra na conversa, em dois formatos (livre ou estruturado com passos tipados em ordem fixa). É referenciado no agente por `procedure_id`/`version_id`; a procedure em si é criada e versionada em endpoint separado, cujo contrato completo o changelog não publica.

**O que a fonte não prova, e é decisivo:** Procedures muda QUANDO e COMO o agente fala — não dá acesso a nenhum dado ou ação nova. `grep` por `procedure` no repo inteiro devolve zero ocorrências. O known_gap que este item mirava (`api/_voice-server/tool-handler.js` expõe 8 tools, todas de reserva, zero de evento privado/takeout apesar de `api/events.js`/`api/event-checkout.js` existirem) **não é resolvido por Procedures** — o spike já registrado para esse gap (`tool-evento-privado`, BACKLOG.md, mesma data de 24/08) resolve com function-calling simples, sem citar Procedures em lugar nenhum.

**Achado lateral, fora do escopo do candidato original:** os outros itens do changelog de 24/08 pedidos para checagem (MCP local descontinuado, LLM selecionável, WhatsApp typing indicator, Scribe v2) **não estão nesta entrada** — pertencem a datas distintas (MCP ~20/08, WhatsApp typing indicator 20/07, Scribe v2 sem data confirmada). A entrada de 24/08 contém, além de Procedures: CLI 1.0 GA (ver Radar), conversation triage tickets, e conversation observability — este último é o mesmo mecanismo já registrado no Radar de 01/09 como "não fecha o buraco de instrumentação de voz" (4/15).

**A pergunta:** quando o spike `tool-evento-privado` (já PROTOTIPAR 11/15) for implementado, vale desenhar o gatilho como Procedure estruturada da ElevenLabs desde o início — aposta em consistência de roteiro para uma tarefa sensível a erro (evento com pagamento) — ou construir com tool description simples primeiro, como as 8 tools atuais já fazem sem Procedures, e só adicionar essa camada se a confiabilidade em produção exigir?

---

</details>

<details>
<summary>[DISCUTIR 9/15] Twilio lança Webhook Configuration API — OAuth2 e retry por URL de webhook — 2026-09-08</summary>

**O que é:** Public Beta de dois recursos de conta: Webhook Settings (autenticação por
OAuth2 client-credentials com Bearer token, Basic, Digest ou assinatura por Shared Key, mais
timeout/retry/edge zone) e Webhook Rules (associa um Setting a um padrão de URL por
domínio/caminho) — permite trocar, por URL, como a Twilio autentica e entrega os webhooks
que ela chama nos endpoints do cliente. Cobre Voice e Messaging; não fica claro se
WhatsApp-via-Twilio está no escopo do beta. Só API por enquanto, sem UI no Console.

**Por que toca este projeto:** é o mesmo problema (autenticação/entrega de webhook que a
Twilio chama) que `api/twilio-whatsapp-webhook.js`, `api/twilio-sms-webhook.js` e
`api/twilio-voice-connect.js` resolvem hoje. Mas os três já validam `X-Twilio-Signature` via
`twilio.validateRequest` — `twilio-sms-webhook.js` chega a rejeitar com 403 se a validação
não estiver configurada, e `twilio-voice-connect.js` tem um comentário `SEC-CRIT-03`
explícito sobre isso — então a autenticação já é forte hoje.

**O que a fonte não prova:** a página de docs referenciada pelo próprio changelog devolveu
404 nas duas tentativas de leitura; não há confirmação de que WhatsApp-via-Twilio está no
escopo, nem exemplo de payload verificável.

**A pergunta:** vale abrir um spike (Public Beta, sem Console ainda) para configurar OAuth2
ou timeout/retry customizado nos três webhooks Twilio — cuja validação por assinatura já é
robusta — ou espera a GA e o Console antes de investir tempo de engenharia nisso, já que
nenhum `known_gap` registra timeout/retry de webhook inbound como problema real hoje?

---

</details>

<details>
<summary>[DISCUTIR 10/15] Maple fecha a 4ª parceria de POS em 5 meses — e o cardápio inexistente do Seatable trava até o básico — 2026-09-08</summary>

**O que é:** Maple (voz de IA para telefone de restaurante americano, 2500+ merchants desde
dez/2023) integra com o POS SpotOn via OAuth: pedido por telefone/SMS aparece no SpotOn como
origem "Maple - Phone/SMS", roteado a KDS e impressora junto com pedidos de balcão e online.
Cardápio sincroniza em mão única — do SpotOn PARA o Maple, edição sempre no POS. Pagamento é
antecipado por cartão tokenizado (CyberSource), sem "pay-in-store". **É o quarto integrador de
POS documentado desde abril/2026** (Quantic 24/04, TRAY 04/05, Shift4/SkyTab, agora SpotOn
08/09) — não é parceria isolada, é motor de distribuição repetível.

**Atualização 2026-12-28 — quinto POS: a Chowbus se soma à esteira, ângulo multilíngue.** Maple anunciou parceria com a Chowbus (02/09/2026) com foco em pedido multilíngue; é o mesmo mecanismo (voz plugável via OAuth em POS de terceiro), agora cinco integrações em menos de 6 meses (Quantic, TRAY, SkyTab, SpotOn, Chowbus). Achado lateral: a própria Maple usa números de resolução sem humano divergentes entre publicações (92% num relatório de dados, 96% num release) — mesmo padrão de evidência frágil já registrado aqui. Não muda a pergunta pendente nem o score.

**Por que toca este projeto:** é o mesmo padrão estrutural já revisado na `bets[0]`
(voz de terceiro pluga em POS que fecha o loop), mas com o alvo declarado sendo justamente
**operador independente** — a mesma audiência do Seatable, só que nos EUA. E expõe o
gargalo real: o que o Maple faz de mais básico (espelhar cardápio ao vivo) o Seatable não
consegue replicar hoje — `api/square.js` descarta o catálogo do Square e grava só a
contagem, então não existe tabela de menu consultável em lugar nenhum do banco. A porta
agnóstica de fornecedor já existe (`api/pos/service-completion.js` + `api/_lib/api-key-auth.js`)
para receber o próximo conector, mas sem dado de cardápio ela não sustenta nem o pedaço mais
simples do que o Maple faz.

**O que a fonte não prova:** os números de negócio (2500 merchants, 1M ligações, 96% de
resolução, 1 em cada 3 ligações não atendida) são autodeclarados em release, sem amostra nem
auditoria — mesmo padrão dos itens Resy+Toast e Square+OpenTable já registrados.

**A pergunta:** vale abrir um spike agora para transformar o catálogo do Square/Saipos em
dado consultável — antes que apareça um "Maple brasileiro" montando essa mesma parceria
contra Consumer ou Goomer — ou isso fica bloqueado até haver sinal concreto de um concorrente
local fazendo o mesmo movimento?

---

</details>

<details>
<summary>[DISCUTIR 8/15] Vercel GA o Flat Rate CDN pro plano Pro — 2026-09-08</summary>

**O que é:** CDN do Pro sai de cobrança por uso (Fast/Blob Data Transfer, CDN Requests, eventos de
Observability gerados por essas requisições) pra mensalidade fixa — 1M de requisições + 1TB de
transferência/mês inclusos sem custo extra, times novos já nascem com a opção ligada, times
existentes migram opcionalmente em Billing. "Spike protection" fica ligado por padrão: tráfego
acima da capacidade contratada é servido normal, sem degradação e sem cobrança extra (sujeito a
uso justo).

**Por que toca este projeto:** o `CLAUDE.md` tem uma seção inteira de "Vercel Cost Rules" por
causa do incidente de US$375 de março/2026 — mas aquele incidente foi de invocação/duração de
função (cron + serverless), não de CDN/bandwidth. Ligar o Flat Rate CDN é grátis dentro do tier
atual e é um segundo amortecedor de fatura (tráfego), relevante à medida que a Fase 12D (landing
com vídeo, widget de reserva embedado em sites de terceiros) aumenta a superfície de tráfego
público.

**O que a fonte não prova:** o teto real da política de "uso justo" do spike protection, nem um
caso real de time que migrou e comparou fatura antes/depois — é anúncio de produto, não estudo de
caso. Nenhum arquivo do repo muda — é toggle de Billing na conta Vercel, fora do código
(`vercel.json` não controla tarifação de CDN); por isso o veredito fica preso em DISCUTIR mesmo
sem trava de arquivo real se aplicar por completo.

**A pergunta:** liga o Flat Rate CDN agora — de graça dentro do tier atual, sem downside
aparente — só por precaução dado o histórico de fatura, ou espera ter tráfego real de
marketing/demo (Fase 12D) pra justificar mexer na config de billing do time?

---

</details>

<details>
<summary>[DISCUTIR 8/15] Meta Muse (alpha fechado) reserva restaurante via OpenTable — 2026-09-09</summary>

**O que é:** o Muse, agente pessoal da Meta, entrou em closed alpha (convite, EUA) em 8/set com
conectores para OpenTable, Gmail e Google Calendar. Para viagem o mecanismo é comprovadamente
assimétrico — voo via API real da Duffel com pagamento Stripe, hotel via automação de navegador
sobre sites de consumidor — mas para restaurante nenhuma fonte mostra qual caminho o Muse usa; a
única "confirmação" da OpenTable é a mesma frase-padrão já usada para os outros 20+ parceiros de
descoberta por LLM (ChatGPT, Copilot, Perplexity, Alexa — DISCUTIR 8/15, 31/08, ver abaixo).
Sem volume de reservas, sem contagem de usuários do alpha, sem taxa de sucesso. *(Absorve o
candidato descartado desta mesma passada sobre "ChatGPT reserva via OpenTable/Resy/Yelp" — mesmo
tema, ver `seen.jsonl`.)*

**Por que toca este projeto:** é a terceira confirmação em três semanas de que a OpenTable virou
camada de agregação para qualquer front-end de IA (`bets[0]`) — mas o mecanismo relatado só afeta
restaurantes já cadastrados na OpenTable, que não é a base do Seatable (restaurante independente
brasileiro). Nenhum arquivo do repo muda hoje: `api/external-booking-webhook.js` já aceita
`source: 'opentable'`, mas o Muse não é uma origem de webhook nova, é um front-end que reserva
*dentro* da OpenTable.

**O que a fonte não prova:** fontes primárias (Skift, Dataconomy) devolveram 403 no fetch direto
— mecanismo reconstruído via busca com domínio restrito e cruzamento com testingcatalog.com, não
leitura direta da página.

**A pergunta:** a Meta ser dona do WhatsApp e estar construindo um agente pessoal que já conecta a
OpenTable levanta o cenário de o Muse rotear reserva de restaurante independente brasileiro direto
pelo WhatsApp Business, competindo com o próprio canal de voz/WhatsApp do Seatable. Isso já muda
prioridade em `bets[0]` hoje, ou é cedo — Muse é alpha fechado só-EUA, sem tração declarada em
restaurante e sem sinal de que toca WhatsApp Business API?

---

</details>

<details>
<summary>[DISCUTIR 10/15] Presets da OpenRouter — trocar redeploy por dashboard custa o freio do code-review — 2026-09-10</summary>

**O que é:** Presets é config-as-code para chamada de LLM — um conjunto nomeado e versionado de
modelo, system prompt, roteamento de provedor e parâmetros, referenciável como `@preset/slug` e
editável pelo dashboard sem redeploy. O post de 10/09 é reforço de um recurso lançado em
junho/2025, não lançamento novo — a OpenRouter não datou o que mudou de fato nesta semana.

**Por que toca este projeto:** `api/_lib/ai-client.js` é o único cliente de LLM do repo (51
arquivos não-teste importam `getAI()`/`AI_MODEL`), com `AI_MODEL`, `AI_MODEL_FAST` e
`AI_MODEL_AGENT` hardcoded via env — trocar o cérebro da Olímpia hoje exige editar código e fazer
deploy. Mas o padrão dominante do repo (`api/_lib/manager-agent.js`) monta o `systemPrompt` por
chamada com dado ao vivo (snapshot, staffing, depósitos, KB) — um preset não cobre isso, só o
campo `model`/parâmetros. Achado lateral: a OpenRouter também expõe `/api/v1/messages` no formato
Anthropic Messages nativo, potencialmente simplificando a tradução manual em `ai-client.js`
(linhas 160-299) — fora do escopo deste candidato, registrado para referência futura.

**O que a fonte não prova:** que o ganho (sem redeploy) supera o custo — hoje trocar
`AI_MODEL_AGENT` passa por PR e review; um preset editável no dashboard da OpenRouter tira esse
freio de um modelo que já foi escolhido por avaliação cuidadosa contra o caso Bario
(`ai-client.js:94-105`: Sonnet 5/5, Haiku 7/8, Gemini 0/5).

**A pergunta:** vale um spike de meio dia migrando só `AI_MODEL_AGENT` para preset, mantendo o
harness de eval como gate antes de qualquer troca de versão — ou o ganho operacional não paga o
risco de alguém trocar o modelo da Olímpia fora do fluxo de review?

---

</details>

<details>
<summary>[DISCUTIR 10/15] OpenAI lança GPT-Live-1, voz full-duplex com backend delegado — 2026-09-10</summary>

**O que é:** GPT-Live-1 (GA desde 10/09) é uma camada de áudio full-duplex separada do
raciocínio — delega tools/reasoning via "Responses delegation" (modelo OpenAI) ou "client
delegation" (backend próprio). US$0,05/min pela voz, backend cobrado à parte, 12 vozes
novas. **Não é `gpt-realtime` com nome trocado**: a doc de guias da OpenAI trata as duas
como categorias distintas — a Realtime API roda em `gpt-realtime-2.1` (modelo único
voz-para-voz, já uma revisão do `gpt-realtime` registrado no Radar de 07/09), enquanto
GPT-Live é a camada delegada. Benchmarks (+30pp Full Duplex Bench sobre gpt-realtime-2.1,
#1 Tau3 com GPT-6 Astra) são autodeclarados, vistos só via agregador.

**Por que toca este projeto:** `api/_voice-server/backends/openai-realtime.js:14` hardcoda
`gpt-4o-realtime-preview` como motor único de voz-e-raciocínio; `base-backend.js` já define
a interface plugável e `ws-server.js:255` já tem um stub `PersonaPlexBackend` — o encaixe
para um terceiro backend existe. O modo client delegation abriria a possibilidade de rodar
o raciocínio de voz via OpenRouter, hoje ignorado pelos dois motores de voz apesar do
`settled` "OpenRouter é o provedor único de LLM".

**O que a fonte não prova:** se "client delegation" suporta o padrão de bridging deste
repo (WebSocket cru via Fly.io recebendo Twilio Media Streams) ou só apps WebRTC/Realtime
tradicionais — a compatibilidade com o pipeline PSTN atual é hipótese, não fato verificado.

**A pergunta:** vale um spike plugando GPT-Live-1 em client delegation como terceiro
backend, testando latência/barge-in contra o `server_vad` hardcoded atual — ou isso fica
atrás do known_gap maior (zero instrumentação de voz em qualquer motor hoje), que troca de
fornecedor não resolve sozinha?

---

</details>

---

### [ARQUIVADO 2026-09-21] Três itens de 24/08 — envelheceram sem decisão (28 dias em aberto)

Nenhum dos três recebeu resposta do Stefano em quatro passadas seguidas (01/09, 07/09, 14/09,
21/09). Conteúdo original preservado abaixo, sem reavaliação de score — arquivado por idade,
não por descarte de mérito.

<details>
<summary>[DISCUTIR 10/15] Os dois motores de voz vão divergir em turn-taking — 2026-08-24</summary>

**Eixos:** P3 A2 D2 E1 L2
**Fontes:** [ElevenLabs, 03/ago](https://elevenlabs.io/docs/changelog/2026/8/3) · [Twilio, 06/ago](https://www.twilio.com/en-us/changelog/twilio-voice-js-sdk-noise-cancellation-reference-components)

**O que é:** os dois fornecedores da stack de voz publicaram, com três dias de diferença,
tratamento para o mesmo buraco. A ElevenLabs adicionou um objeto `vad` ao schema do agente
com `background_voice_detection` (booleano, default `false`), que faz o agente distinguir
voz de fundo da voz do interlocutor para não tomar turno com conversa alheia. O Twilio
publicou componentes de referência de cancelamento de ruído com RNNoise (open source) ou
Krisp (proprietário).

**Por que tocava este projeto — com uma correção:** o `known_gaps` dizia "sem VAD". **Está
errado e foi corrigido no config.** `api/_voice-server/backends/openai-realtime.js` já
configura `turn_detection: { type: 'server_vad', threshold: 0.5, prefix_padding_ms: 300,
silence_duration_ms: 500 }` — só que hardcoded, igual para todo restaurante, nunca medido.

**O que a fonte não prova, e era decisivo:** a metade do Twilio **não se aplica**. Ela opera
sobre `MediaStream` de navegador (Voice JS SDK, softphone), e aqui o ruído chega já
codificado em mu-law 8 kHz no `audio-converter.js`, via Media Streams → Fly.io. Não há
`@twilio/voice-sdk` em nenhum `package.json`.

**A pergunta que ficou sem resposta:** se a flag da ElevenLabs entrar, os dois motores
divergem em turn-taking e qualquer comparação entre eles fica contaminada. Instrumentar
primeiro (latência e barge-in no `result` de `voice_experiments`) ou ligar a flag às cegas?

</details>

<details>
<summary>[DISCUTIR 9/15] O gateway de LLM e o trilho de pagamento viraram a mesma empresa — 2026-08-24</summary>

**Eixos:** P2 A2 D2 E1 L2
**Fontes:** [Stripe Newsroom](https://stripe.com/newsroom/news/stripe-agrees-to-acquire-openrouter) · [blog da OpenRouter](https://openrouter.ai/blog/announcements/openrouter-is-joining-stripe/)

**O que é:** a Stripe adquire a OpenRouter, declarando que quer os dois lados da economia
unitária de IA — custo do token comprado e receita cobrada por token, fundindo o roteamento
ao produto Token Billing.

**Por que tocava este projeto:** o Seatable já opera esse loop à mão (`api/_lib/ai-client.js`
grava custo em `ai_spend`; `stripe-usage-reporter.js` fatura por Stripe Meter Events) — custo
e receita de token são exatamente os dois lados que a Stripe funde. Mais o repasse BRL via
Stripe Connect: três dependências antes independentes num fornecedor só.

**O que a aterrissagem mostrou:** o acoplamento de inferência é raso (`baseURL` hardcoded,
endpoint OpenAI-compatible, fallback Anthropic já telemetrado). O lock-in real é
observabilidade de custo, não inferência.

**A pergunta que ficou sem resposta:** a concentração vira ressalva (manter reserva
Anthropic financiada, `baseURL` configurável por env) ou vantagem deliberada (uma fatura,
reconciliação custo↔receita de graça)?

</details>

**[DISCUTIR 9/15] O agregador virou copiloto de operação do dono** — movido de volta para
"Em aberto" em 2026-12-21: o item seguiu recebendo atualizações reais (23/11, 14/12) depois de
arquivado por idade em 21/09, o que o tornava um item vivo preso na seção errada. Conteúdo
completo, com histórico, agora na seção "Em aberto" no topo deste arquivo.

</details>

### [ARQUIVADO 2026-09-14] Três itens de 22/08 — envelheceram sem decisão (23 dias em aberto)

Nenhum dos três recebeu resposta do Stefano em três passadas seguidas (25/08, 01/09, 07/09).
Conteúdo original preservado abaixo, sem reavaliação de score — arquivado por idade, não por
descarte de mérito.

<details>
<summary>[DISCUTIR 11/15] Alguém está fazendo o seu movimento, com US$ 20 milhões — 2026-08-22</summary>

**Eixos:** P3 A1 D2 E2 L3
**Fonte:** [Restaurant Technology News, 18/ago](https://restauranttechnologynews.com/2026/08/palona-ai-expands-beyond-voice-ordering-with-new-restaurant-operations-platform-and-20-million-in-funding/)

**O que é:** a Palona AI levantou US$ 20 milhões em Série A e saiu de pedido
por voz para uma plataforma de operações completa, com um Catering Agent que
atende telefone, texto, web e e-mail no mesmo cérebro. Já roda em Din Tai Fung,
Giordano's e Mountain Mike's Pizza.

**Por que tocava este projeto:** é literalmente a aposta nº 1 do
`intel.config.json` — *"end-to-end vence ponto-a-ponto"* — sendo executada por
outra pessoa, com capital e logos. A tese está certa; o que muda é que ela
deixou de ser insight e virou corrida. E eles subiram por cima de pedido, que
é um volume que o Seatable não tem.

**O que a fonte não prova:** são redes americanas de médio porte. Nada sobre
português, nada sobre restaurante independente, nada sobre pagamento na mesa.
O Racha continua sendo uma peça que eles não têm.

**A pergunta que ficou sem resposta:** você corre a mesma corrida (empilhar canais até virar
plataforma) ou vira pra onde eles não vão — o independente brasileiro, com o
fechamento da conta como porta de entrada em vez do telefone? As duas são
defensáveis; fazer as duas ao mesmo tempo, não.

</details>

<details>
<summary>[DISCUTIR 11/15] Os incumbentes já entenderam que o prêmio é o dado — 2026-08-22</summary>

**Eixos:** P1 A1 D3 E2 L3
**Fontes:** [Boston Globe, 17/ago](https://www.bostonglobe.com/2026/08/17/lifestyle/reservation-platforms-sevenrooms-opentable-resy/) · [Restaurant Technology News, 13/ago](https://restauranttechnologynews.com/2026/08/mcdonalds-unifies-data-from-nearly-220-million-loyalty-users-as-global-ai-strategy-takes-shape/)
*(dois itens fundidos — mesmo movimento)*

**O que é:** as plataformas de reserva estão disputando restaurantes com bônus
de assinatura de seis dígitos, depois de o DoorDash comprar a SevenRooms por
US$ 1,2 bilhão e a Amex pagar US$ 400 milhões pela Tock. Um restaurateur
resume no Globe: *"é menos sobre reservas e tudo sobre os dados"*. Em paralelo,
o McDonald's está consolidando quase 220 milhões de usuários de fidelidade em
70 mercados — mais de US$ 40 bilhões em vendas atribuídas em 12 meses — num
data lake global, com a estratégia de IA prometida pro Investor Day de 23/09.

**Por que tocava este projeto:** confirma a aposta nº 2 — *"o dado do cliente do
restaurante é o ativo, não a chamada atendida"* — e mostra que quem tem
bilhões chegou lá antes. A implicação prática é sobre `known_gaps[1]`: hoje o
Seatable não fecha o loop de dado entre reserva, atendimento e Racha. Enquanto
não fechar, o produto é três features, não um CRM.

**O que a fonte não prova:** é tudo mercado americano e rede grande. O
independente de São Paulo não tem ninguém consolidando o dado dele — que é
justamente a brecha.

**A pergunta que ficou sem resposta:** o loop de dado (reserva → atendimento → Racha → volta pro
perfil do cliente) entra agora como a espinha do produto, ou continua sendo
consequência de features que você vai costurando? Se entra agora, ele
reordena o roadmap inteiro.

</details>

<details>
<summary>[DISCUTIR 10/15] Conector MCP como forma de entregar o dado do restaurante — 2026-08-22</summary>

**Eixos:** P2 A3 D2 E1 L2
**Fonte:** [GlobeNewswire, 11/ago](https://www.globenewswire.com/news-release/2026/08/11/3342785/0/en/marginedge-secures-80-million-in-series-d-funding-to-power-the-next-generation-of-restaurant-operations.html)

**O que é:** a MarginEdge anunciou US$ 80 milhões em Série D liderada por
Schooner e Ten Coves, chegando a US$ 162 milhões captados e mais de 13 mil
restaurantes. O detalhe que interessa não é a rodada: eles embarcaram um
conector MCP que expõe os dados do restaurante ao ChatGPT e ao Claude.

**Por que tocava este projeto:** o Seatable já usa MCP tools na stack, então isto
não é técnica nova — é um padrão de distribuição. O dono do restaurante
pergunta "como foi meu sábado?" no assistente que ele já usa, e a resposta vem
do seu banco. Custo de implementação baixo, e transforma o Seatable de
aplicativo que ele precisa abrir em fonte que ele consulta de onde já está.

**O que a fonte não prova:** é press release de rodada. Nada sobre adoção do
conector, nada sobre o que ele realmente expõe.

**A pergunta que ficou sem resposta:** vale expor um servidor MCP do Seatable pro dono do restaurante
agora, como canal de leitura — ou isso é distração antes de o loop de dado
existir e ter o que valer a pena ler?

**Atualização 2026-12-28 — segundo incumbente, e agora é escrita, não só leitura.** A Square
levou o "Squaremates" (ex-Managerbot) a GA grátis (12/11/2026) e abriu um servidor MCP
hospedado (`mcp.squareup.com/mcp`) que conecta qualquer assistente de terceiro (Claude,
ChatGPT) à conta Square com permissão de **ler e escrever** — confirmado em
`developer.squareup.com/agents`: Orders, Catalog, Inventory, Payments, Customers, Loyalty,
Reporting, com exemplos oficiais de prompt como "Refund and send a coupon" e "Update every
menu". Isto é categoricamente diferente do conector só-leitura da MarginEdge que abriu este
item: um segundo incumbente de POS (depois da Square já ter feito o loop Square+OpenTable)
oferece MCP com escrita real, direto no catálogo que `api/_app/square.js::handleCatalogSync`
hoje descarta. A pergunta ganha uma segunda metade: exporia o Seatable um MCP próprio só de
leitura, ou o padrão que está se formando (dois incumbentes já com MCP de escrita) exige
pensar direto em um MCP com ação, não um relatório?

</details>

---

### [RESOLVIDO 2026-09-01] O loop integrado deixou de ser exclusividade de quem é um produto só

**Decisão do Stefano em 2026-09-01, respondendo (a):** **o `saipos-portao` NÃO é
promovido a espinha do roadmap.** Saipos fica como **conector de leitura** —
ocupação de mesa, para o salão dizer a verdade — e não como espinha.

O motivo é mecânico, não de apetite: o loop que a Resy e a Toast fecharam só
fecha porque **a Toast é dona do pagamento** e o Digital Chit devolve o gasto.
A Saipos dá ocupação de mesa e **não dá a conta** — `solicitar-fechamento-mesa`
não registra pagamento, só pinta a mesa de laranja para o garçom (por isso o
adaptador do PR #69 é só leitura, e por decisão). "O único loop dentro do POS
que a casa já usa" sairia com a metade de sentar e sem a metade da receita.

A metade da receita já entra por uma porta mais barata e agnóstica de
fornecedor: o push por API-key (`api/pos/service-completion.js` +
`api/_lib/api-key-auth.js`) e o `total_bill` manual no Complete Service.
Nenhuma delas depende de a Saipos documentar coisa alguma — e ela não documenta
nem a própria rota de auth.

**O que muda na `bets[0]` é o adjetivo, não a aposta:** end-to-end deixa de ser
**diferencial** e vira **piso**. A linha defensável em SP não é "end-to-end" nem
"dentro do POS" — é que o loop está em português e começa num canal que os
americanos não têm, o WhatsApp.

**(b) foi respondida em 2026-08-31** e o trabalho shipou no PR #106: era fiação,
não construção, e não dependia de POS nenhum. Ver a correção dentro do item
arquivado abaixo.

<details>
<summary>Item original, como foi triado em 2026-08-25</summary>

**Data:** 2026-08-25 · **Eixos:** P2 A1 D2 E1 L3
**Fontes primárias:** [Resy newsroom, 13/ago](https://blog.resy.com/newsroom/resy-toast-integration-digital-chits/) · [Square/OpenTable, 18/ago](https://www.nasdaq.com/press-release/square-and-opentable-deepen-strategic-partnership-unified-dining-guest-and-payment) · cobertura: [NRN](https://www.nrn.com/restaurant-technology/square-and-toast-deepen-their-ties-to-reservations-partners)

**O que é:** dois movimentos gêmeos em seis dias. Em 13/08 a Resy integrou-se aos Digital
Chits da Toast: notas de guestbook, preferências, histórico de visitas e ocasião especial
aparecem **em tempo real na tela do POS e no handheld**, no lugar da comanda impressa e do
repasse do host para o garçom — a Resy se declara "a única plataforma de reserva terceira
com integração de duas vias". Em 18/08 a Square ampliou para "preferred partner" com a
OpenTable, juntando comportamento de reserva (OpenTable) com itens, gasto e meio de
pagamento (Square) numa visão única de guest, opt-in em EUA, Canadá, Reino Unido,
Austrália, Irlanda e França. O único número em qualquer das duas fontes é a Resy citando o
próprio 2026 Regulars Report: até 50% do volume vem de 7% dos clientes, e só 30% dos
clientes dizem se sentir reconhecidos.

**Por que toca este projeto:** é literalmente o loop que este repo já roda —
`api/_lib/pos/service-completion-core.js` grava `service_records` → `revenue_records` →
upsert em `customer_ltv`, e `api/_services/restaurantSnapshot.js` lê de volta
`is_regular` / `visit_count` / preferências. Só que aqui isso alimenta **o prompt do
Manager AI**, não a tela do garçom.

**CORREÇÃO de 2026-08-31 — a primeira redação dizia que o equivalente ao Digital Chit
"não existe no salão". Está errado.** Ele existia inteiro e estava ligado no lugar
errado: `CustomerProfileDrawer` busca `/api/guest-context` e `/api/ltv`, e a
`ReservationsList` já aceitava `onCustomerClick` e já pintava o `CustomerTierBadge` com
`visit_count`. A fiação estava **só na `DemoDashboard.tsx`** — o `Dashboard.tsx` do
restaurante pagante importava a mesma lista, não passava a prop e não montava o drawer.
O perfil do cliente na hora de sentar era **mostrado ao prospect na demo e sonegado a
quem paga**, e o nome do cliente ainda renderizava como `<button>` com hover: afordância
que parecia clicável e não abria nada. Ligado no pagante em 2026-08-31, com um guarda de
paridade (`client/src/pages/__tests__/guestProfileParity.test.ts`) que exige que as duas
telas andem juntas — nem tipo, nem lint, nem teste de unidade pegava a omissão de uma
prop opcional.

**Ameaça a tese, não o mercado — e a distinção importa:** Brasil não está na lista
geográfica da Square, e a Resy depende do POS da Toast, que não opera em SP. O
`CHECK IN ('manual','square','toast','clover','other')` em
`database/migrations/20260126_pos_and_revenue.sql` é inteiro americano. O dono em
Pinheiros não perde nada este mês. O que se perde é tempo: agora existem **dois
precedentes de referência** para um POS brasileiro copiar, e quando Saipos ou Consumer
copiarem, o caminho genérico de push por API-key (`api/pos/service-completion.js` +
`api/_lib/api-key-auth.js`) decide se o Seatable é o parceiro de dado desse POS ou o
substituído por ele.

**O que a fonte não prova:** as duas são release, não documentação — nenhum payload,
latência, esquema de API ou tier. A Square **não** afirma bidirecionalidade; quem afirma
"duas vias" é a Resy sobre a Toast. Boa parte do que a imprensa descreveu como feito está
no release como "future enhancements". Zero dado de adoção, zero efeito medido sobre
ticket, retenção ou no-show. É por isso que o item para em DISCUTIR: não há experimento
honesto a rodar contra um release sem API.

**Não funde com o [DISCUTIR 11/15] de 22/08** (DoorDash/SevenRooms, Amex/Tock): aquele é
consolidação de capital do lado da demanda, plataforma de reserva comprando plataforma de
reserva para acumular guestbook. Este é interoperabilidade do lado da operação, o POS
puxando o guestbook alheio para o salão e devolvendo o gasto. Mesmo prêmio, mecanismos
distintos — referência cruzada, não fusão.

**A pergunta:** a `bets[0]` supõe que o loop integrado só existe dentro de um produto
único, e dois pares de concorrentes acabaram de montá-lo por parceria. (a) O diferencial
em SP continua sendo "end-to-end", ou vira "o único loop que existe em português, dentro
do POS que a casa já usa" — o que promove `saipos-portao` de spike a espinha do roadmap?
(b) ~~E a perna que falta aqui é a de **leitura no salão**: o Digital Chit equivalente
entra agora, ou fica esperando o POS brasileiro existir?~~ **RESPONDIDA em 2026-08-31:
entrou agora, e não custou o que o item supunha — era fiação, não construção, e não
dependia de POS nenhum (ver a correção acima).** Fica de pé só (a).

</details>

---
