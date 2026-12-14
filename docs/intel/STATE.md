# Estado do repositório — Seatable

> Reescrito pelo `/intel` de 2026-11-30. **Achado que precede o git desta
> janela, e que muda como ler todo o resto deste arquivo:** desde o último
> commit de intel realmente mesclado em `main` (`a7225181`, PR #145,
> 2026-09-11), **nenhuma rodada de `/intel` chegou a ser revisada ou
> mesclada** — nem uma. Formou-se uma cadeia de nove rodadas sucessivas, cada
> uma herdando e superando a anterior em vez de redigitar o trabalho
> (`intel/2026-09-14` → `09-21` → `09-28` → `2026-10-26` PR #214 → `11-02`
> PR #218 → `11-09` PR #286 → `11-16` PR #350 → `11-23` PR #370), e o
> `docs/intel/` em `main` ficou **congelado no snapshot de 2026-09-07** por
> quase três meses enquanto o código seguia a ~4 PRs/dia. Esta rodada faz a
> mesma coisa que as nove anteriores recomendaram fazer e nenhuma conseguiu:
> consolida a arqueologia inteira (lida nas sete rodadas anteriores, cujo
> conteúdo foi reaproveitado aqui, não redescoberto) e cobre a janela
> completa — `a7225181` (11/09) até `10b3c630` (28/11, `HEAD` de `main`),
> **291 commits não-merge, 119 PRs mergeados**. Esta é, de longe, a maior
> janela desta série. **Quando esta rodada for revisada, as PRs #214, #218,
> #286, #350 e #370 devem ser fechadas sem merge** — cada uma já recomendou
> isso para a seguinte, e ficou sem ninguém para executar. Reescrito a cada
> `/intel`. Fonte: o git e o GitHub, não o config.
>
> **Checagem de 2026-12-07, sem reescrita — o git não andou.** `git log
> 10b3c630..origin/main` devolve zero commits: nove dias sem nenhum push em
> `main`. A lista de PRs abertos também não mudou, com uma adição: `#380`
> (`fix(voz-fly): número ilegível não vira mais o número de quem ligou`,
> aberta 28/11, não-draft, mergeable) segue sem conflito, standalone, não é
> PR de intel. A arqueologia acima permanece a leitura corrente — esta
> passada processou só o lado de mercado (ver `INTEL.md`/`BACKLOG.md`) sobre
> a base de `intel/2026-11-30` (PR #381), em vez de redigitar STATE.md do
> zero contra o `main` congelado. A recomendação da linha acima — fechar
> `#214`/`#218`/`#286`/`#350`/`#370` sem merge — segue de pé e agora com um
> PR extra na mesma situação: esta própria rodada, antes de mesclada.
>
> **Checagem de 2026-12-14 — o git andou pouco, a cadeia represada cresceu
> mais uma vez.** `git log 10b3c630..origin/main` agora devolve **dois**
> commits: `#380` (mergeado em 08/12, era o standalone "mergeable" citado
> acima) e `#383` (`fix(voz-elevenlabs): a leitura de volta vem do servidor
> também nos agentes ElevenLabs`, 08/12) — ver detalhe em "O que shipou".
> Nenhum PR novo fora de intel foi aberto na janela. A fila de PRs abertos é
> a mesma de 07/12, **mais a própria PR #382** (`intel/2026-12-07`), que
> também não foi revisada: a cadeia represada passa de seis para **sete**
> rodadas (`#214`, `#218`, `#286`, `#350`, `#370`, `#381`, `#382`). Esta
> rodada (branch `intel/2026-12-14`) continua sobre `intel/2026-12-07`, não
> sobre a `main` congelada — mesma lógica das rodadas anteriores. `#169`,
> `#165`, `#140` seguem sem nenhuma mudança de estado (`updated_at`
> idêntico ao da checagem de 30/11); `#90` segue `mergeable: true`,
> `clean`, 110 dias aberta sem ninguém mesclar. Dependabot `#198`/`#206`/
> `#216`/`#369` seguem abertos, sem mudança.

## O parágrafo

Onze semanas sem revisão humana do próprio `/intel` é o achado mais caro
desta rodada — maior que qualquer item de mercado. Por baixo disso, o
repositório não parou: rodou, aproximadamente em ordem, (1) o piloto do Racha
na Olímpia e dois rounds de segurança no detector de confirmação de
indicação (12–30/09); (2) uma auditoria de "verdade na interface" de 14+ PRs
que fechou com `410` todo endpoint mostrando número sem fonte rastreável —
risco de churn como probabilidade, projeção de dois anos como receita, DNA
de cliente vazando entre inquilinos por desenho (11–12/10); (3) duas ondas de
integridade no WhatsApp — condição de corrida de capacidade e cancelamento
de reserva de outro hóspede por `reservation_id` sozinho (16–21/10); (4) um
**vazamento cross-tenant real em produção**, por dois mecanismos
independentes — `restaurant_id` lido de um campo de JWT editável pelo
próprio usuário, e uma policy de RLS que abria `agent_conversations`
(transcrição + telefone de quem ligou) para qualquer autenticado via
PostgREST direto (#219, 07/11); (5) a fiação de segurança para um número de
voz **compartilhado entre restaurantes**, construída do zero na mesma
semana (61 PRs, #220–#284); (6) uma segunda auditoria, pior que a primeira:
Google e parceiro **nunca reservaram uma vez em produção** — `CreateBooking`
inseria sem `reservation_id` (sempre falhava) e o webhook de parceiro batia
numa tabela inexistente (sempre 403) — corrigida unificando todo canal numa
função Postgres só (`book_guest_reservation`/`mutate_guest_reservation`,
11–16/11); (7) o ciclo de vida completo do depósito de reserva via Stripe
Connect, que antes eram três endpoints soltos (18–20/11); (8) uma auditoria
de latência real em São Paulo que achou o painel a ~10s frio por geografia
nunca fixada, corrigida movendo funções para `fra1` ao lado do banco
(21/11); e (9), a maior mudança estrutural da janela: **toda a árvore
`api/` virou `api/_app/`** — 162 funções serverless consolidadas em
`api/index.js`, build de ~11 min para 74s (#372, 24/11), seguida em três
dias por uma migração **forçada** (não escolhida) para a API Realtime GA da
OpenAI — a beta parou de responder com `beta_api_shape_disabled` — e por um
incidente real de produção com exposição de dados: a IA lia de volta um
telefone diferente do que seria salvo, e o WhatsApp de confirmação (código +
botões) foi entregue a um estranho (#379, 28/11, corrigido com fluxo de
confirmação em duas chamadas).

## O que shipou

- **Racha-notify deixa de recusar todo alerta de dinheiro** (12/09, três
  commits no mesmo dia) — a rota só aceitava o schema do aviso de
  recebedor e devolvia 400 para `reconcile_drift`/`reconcile_heartbeat`
  (cuja ausência É o alarme), disputa e estorno falho; nenhum alerta de
  dinheiro do Racha jamais tinha chegado a um humano. Um `200` que pulava
  os dois canais de entrega também parou de ser lido como "entregue".
- **Piloto do Racha na Olímpia + detector de confirmação de indicação**
  (PRs #161, #162, #164) — duas rodadas de ataque adversarial até o
  detector de "sim" parar de ler negação como confirmação ("não pode
  chamar", "sim, mas ele não quer"); virou lista FECHADA de mensagens
  inteiras normalizadas, porque negação não se enumera.
- **Landing: herói fotográfico em produção** (25/09, `d38c5b5`) — publicado
  por rota de artefato estático que substitui o `index.html` da raiz,
  **sem relação com o PR #140** (ainda aberto, implementação React
  diferente do mesmo herói) — as duas versões coexistem até hoje.
- **Auditoria de "verdade na interface", 14+ PRs em dois dias** (#173–#197,
  11–12/10) — padrão único: nenhuma tela mostra número sem fonte
  rastreável. Os mais sérios: risco de churn exibido como "100% de risco"
  quando a função é heurística 0–100, não probabilidade; valor futuro
  projetado por 2 anos sem desconto como se fosse receita (R$ 23.400 para
  duas visitas); endpoint global de `customer-dna` fechado com 410 — lia
  `customer_behavioral_profiles` sem `restaurant_id`, vazando DNA de
  cliente entre restaurantes por desenho; `/api/revenue` legado (colunas
  que não existem no schema atual) também fechado com 410; paginação de
  chamadas concatenando `offset`/`limit` como string (segunda página de 50
  buscava 5.000 linhas); teste de envio de WhatsApp que virava pesquisa a
  cada clique.
- **WhatsApp — integridade da reserva, duas ondas** (#201–#205, 16–19/10;
  #208–#213, 20–21/10) — função Postgres só para service-role serializando
  admissão por restaurante (fecha condição de corrida de capacidade
  explorável por retry/replay); as três ferramentas de reserva passam a
  exigir que o telefone autenticado do remetente bata com o telefone salvo
  do hóspede (antes, `reservation_id` sozinho autorizava cancelar ou
  alterar a reserva de **outro** hóspede); paginação do seletor de
  restaurante do número compartilhado (Meta limita a 10, a primeira versão
  mandava 19 numa lista só); token da Graph API tirado da URL para o
  cabeçalho `Authorization`.
- **Vazamento cross-tenant de voz/chamada, corrigido em duas frentes**
  (#219, 07/11) — `api/_lib/auth.js` (hoje `api/_app/_lib/auth.js`) parou
  de confiar em `user_metadata` do JWT, editável pelo próprio usuário, para
  resolver `restaurant_id`; `public.agent_conversations` tinha RLS
  habilitado mas com policy liberando leitura a **qualquer** autenticado
  via PostgREST direto — revogado por completo, leitura só por service-role.
  Mesma classe de erro do `verify-session.js` registrado em setembro
  (campo de posse nunca checado), com uma segunda causa independente que
  aquele não tinha.
- **Número de voz compartilhado entre restaurantes — toda a fiação de
  segurança construída numa janela só** (61 PRs, #220–#284, 07–09/11):
  `shared-voice-binding.js` (novo) e `platform-phone-policy.js` (novo)
  resolvem qual conversa pertence a qual inquilino numa linha com N
  restaurantes atrás dela, com reforço progressivo — falhar fechado em
  posse ambígua de número Twilio, rejeitar auth legada na linha
  compartilhada, aceitar apelido falado com desambiguação por cidade,
  reconhecer texto de prévia sem vazar para o restaurante errado, e por
  fim reservar a linha compartilhada **antes** de procurar inquilino
  dedicado — a inversão que fechou a ambiguidade original.
- **Fly: empacotamento e runtime do servidor de voz corrigidos** (#258,
  08/11) — `fly.toml` apontava para `api/voice-server/Dockerfile`,
  caminho que não existe, `known_gap` desde agosto. **Fechado.**
- **A segunda auditoria: Google e parceiro nunca reservaram uma vez em
  produção** (PR #328, 11/11, reproduzido em Postgres descartável com as
  funções reais) — portal mudava/cancelava sem checar regra nenhuma; voz
  ignorava mesa cheia (reproduzido: 12 pessoas em 8 lugares); validador
  lia horário em UTC e recusava a própria noite por fuso errado; Google
  `CreateBooking` inseria sem `reservation_id` (coluna `NOT NULL`, sempre
  falhava); webhook de parceiro procurava a chave numa `public.api_keys`
  que não existe (403 sempre). **Zero reservas desses dois canais já
  existiram em produção** — não é regressão, é "nunca funcionou".
- **Regra única de reserva, por canal** (#328→#349, 11–16/11) —
  `book_guest_reservation`/`mutate_guest_reservation` travam o restaurante
  (`FOR UPDATE`) e checam horário, fuso, antecedência (unificada em 1h por
  canal), limite de grupo e lugares de **todos os canais** antes de
  inserir ou mudar. Google passa a reservar por essa função com chave de
  idempotência; parceiro autentica por hash em `restaurant.api_keys` (a
  tabela que faltava).
- **Checagem de migração passa a comparar corpo de função SQL, não só
  tabela** (#336, 14/11) — gatilho real: uma função de confirmação por
  teclado foi mergeada e nunca aplicada em produção; só o smoke test pegou.
- **ElevenLabs — limpeza de órfãos, só com prova** (#342–#347) — apagar
  agente carrega as ferramentas; sincronização passa a comparar as 7
  ferramentas reais, não só 3.
- **Depósito de reserva: ciclo de vida completo via Stripe Connect**
  (#356→#364, 18–20/11, ~240 arquivos) — cotação emitida pelo servidor,
  autorização vinculada à reserva, captura única na confirmação de
  no-show (nunca automática — dono confirma o valor), reembolso idempotente
  com reversão de transfer Connect, fila de liberação em
  cancelamento/mudança, reconciliação por webhook + revisão periódica de
  autorizações expiradas. Onde antes só existiam três endpoints soltos da
  Phase 10 do roadmap.
- **Latência: funções movidas para `fra1`, ao lado do banco** (#365–#368,
  21/11) — funções saem de `iad1` (Virgínia, default nunca fixado) para
  Frankfurt, ao lado do Supabase (`eu-central-1`); ida ao banco cai de
  ~90ms para ~2ms, medido antes/depois. Mesma leva: 5 chamadas que o
  painel disparava e descartava, eliminadas; sobreposição de mesas no
  salão (duas telas com `TABLE_VISUAL_SCALE` divergente) corrigida; menu
  lateral de 13 itens reduzido a 5 (Hoje/Salão/Recepcionista/Clientes/
  Ajustes) — **"Marketing" saiu do menu sem registro em
  `settled`/`known_gaps`**, fica como pergunta no PR.
- **Uma função: 162 → 1** (#372, 24/11) — toda a árvore `api/` move para
  `api/_app/` (mantém o padrão `module.exports = async (req, res)`, soma
  uma linha em `routes.js`); build de ~11 min para 74s. **Mudança
  estrutural que invalida literalmente todo caminho `api/_lib/`,
  `api/_services/`, `api/_voice-server/`, `api/cron/` citado em
  `known_gaps`/`settled`/`BACKLOG.md` — ver "Divergências" abaixo.**
- **Migração forçada para a API Realtime GA da OpenAI** (#373, 24/11) — em
  teste de chamada real, a OpenAI fechava toda sessão com
  `beta_api_shape_disabled`: o backend ainda usava o formato beta
  (`gpt-4o-realtime-preview`, cabeçalho `OpenAI-Beta`). Agora `gpt-realtime`
  sem cabeçalho beta, `session.update` em formato GA, transcrição
  `gpt-4o-transcribe` — **fecha a metade do `known_gap`/DISCUTIR do
  `whisper-1`** que tocava o caminho Realtime; o caminho REST
  (`whatsapp-interactions.js`) continua em `whisper-1`. A saudação do
  restaurante também nunca era usada antes desta correção — cliente ouvia
  silêncio até falar.
- **`VOICE_WS_URL` com quebra de linha — toda chamada OpenAI caía em erro
  técnico, em produção, sem ninguém notar** (#374, 24/11) — variável da
  Vercel terminava em `\n`; `new URL()` descartava a quebra ao analisar, o
  roteador comparava o valor bruto, nunca batiam. Corrigido com `.trim()`
  dos dois lados + teste.
- **`end_call` no servidor de voz, e a IA espera o "sim" antes de reservar**
  (#375, #377, #378, 24–26/11) — antes a chamada só terminava por silêncio
  ou pelo cliente desligar; agora a IA desliga, mas só depois do áudio de
  despedida tocar.
- **Telefone discado vira E.164 no servidor Fly, como no ElevenLabs**
  (#376, 25/11).
- **Confirmação de WhatsApp entregue a um estranho — corrigido com leitura
  de volta do valor real, não do que a IA entendeu** (#379, 28/11) —
  ligação real de 27/11: cliente dita um número, IA lê de volta um número
  diferente (mas válido), cliente confirma, reserva salva o número errado,
  **o código de confirmação e os botões Confirmar/Cancelar saem para um
  terceiro**. Agora `create_reservation` devolve `read_back` (valores que
  serão salvos, telefone dígito a dígito) numa primeira chamada; só reserva
  numa segunda chamada com `confirmed: true` e os mesmos valores.
- **O mesmo buraco, mais dois lados fechados** (#380, #383, 08/12 — única
  coisa que o `main` ganhou nesta janela) — o #379 cobriu o portão de
  "ler de volta antes de salvar", mas uma ligação de teste em 28/11 achou a
  segunda metade do bug: número ilegível (sem DDD, por extenso, com zero de
  tronco) fazia o servidor Fly trocar em silêncio pelo número de **quem
  ligou** — risco de reserva e confirmação indo para o número da própria
  linha do restaurante. `tool-handler.js` passa a responder `invalid_phone`
  e pedir de novo com DDD em vez de substituir (#380, `voice-phone.js` ganha
  leitura de zero de tronco, 4 testes novos). Três dias depois, o mesmo
  padrão apareceu no canal que o #379/#380 não cobriam: os 22 agentes
  ElevenLabs próprios (mais a linha compartilhada) ainda reservavam com a
  leitura de volta da própria IA, sem o portão do Fly (#383) —
  `elevenlabs-webhook.js` agora exige `read_back` + `confirmed: true` nos
  últimos 15 minutos para os mesmos dados antes de `create_reservation`,
  guardado em `_lib/readback-store.js` (novo, Redis Upstash com fallback em
  memória, chave por SHA-256 de restaurante+dados — o agente próprio não
  manda ID de conversa). Falha do Redis na chamada confirmada abre a reserva
  mesmo assim, com aviso (falha aberta, registrado, não escondido). Com isso
  os três canais de voz (Fly/Realtime, ElevenLabs, e o #379 original) agora
  passam pelo mesmo portão de confirmação — o vazamento de 27/11 tinha três
  pernas e as três estão fechadas.

## O que está em voo

- **A cadeia de intel represada — achado central há três rodadas, piorando
  em vez de se resolver.** `#214`, `#218`, `#286`, `#350`, `#370`, `#381` e
  agora `#382` seguem abertas, draft, sem merge — sete rodadas. Cada uma já
  recomendou fechar as anteriores sem merge quando a seguinte fosse
  revisada; nenhuma foi revisada ainda. Esta rodada (`intel/2026-12-14`) é
  a oitava da cadeia.
- **PR #169** (`codex/phone-tenant-safety`, draft, "do not merge") — segue
  aberta; pode já estar resolvida por correções de telefone/tenant desta
  janela (#219, shared-voice-binding) — não verificado por nenhuma rodada
  desde setembro, vale conferir antes de represar de novo.
- **PR #165** (`codex/platform-insights-redesign`, draft, `dirty`), **PR
  #140** (herói fotográfico em React, 100+ dias aberto) — sem mudança de
  estado detectada (`updated_at` idêntico ao de 30/11).
- **PR #90** (`claude/e2e-racha-quebra-listagem`, não-draft) — `mergeable:
  true`, `clean`, candidata a merge rápido há **cinco rodadas seguidas**
  (desde 26/10), 110 dias aberta, sem bloqueio declarado.
- **Dependabot:** `#198`, `#206`, `#216`, `#369` seguem abertos sem merge,
  sem mudança de estado nesta janela.
- **Eval do Manager AI** (20 casos, PR #99) e **G5 — onboarding em
  conversa** seguem intocados desde setembro.
- **"Legacy-link cutover checks" do #359** — corpo do PR cita isso como
  "tracked separately" sem PR/issue correspondente encontrado; TODO solto.

## O que morreu

- Três endpoints legados fechados com `410` na auditoria de 11–12/10:
  `/api/revenue` (colunas inexistentes no schema atual), `customer-dna`
  global (vazava DNA de cliente entre restaurantes por desenho), rota
  legada de tendências LTV bienal.
- **Não morreu, moveu:** toda a árvore `api/_lib/`, `api/_services/`,
  `api/_voice-server/`, `api/cron/` etc. agora vive sob `api/_app/`
  (#372, 24/11). Nenhum arquivo foi removido — todo caminho citado em
  `known_gaps`/`settled`/`BACKLOG.md` de antes de 24/11 está um nível
  abaixo do que o texto diz.

## Áreas quentes

`api/_app/_lib/shared-voice-binding.js` + `platform-phone-policy.js` (linha
de voz compartilhada entre restaurantes — desenho estruturalmente frágil,
reforçado incrementalmente, não resolvido na raiz); as duas funções Postgres
`book_guest_reservation`/`mutate_guest_reservation` (ponto único de verdade
para toda reserva, de todo canal — qualquer regressão aqui regride
simultaneamente voz, WhatsApp, portal, Google e parceiro); a cadeia de
depósito Stripe Connect inteira (dinheiro do dono saindo errado é o pior
caso); `api/_app/_voice-server/backends/openai-realtime.js` (GA ainda
recente, 24/11, pouco tempo de produção); `api/index.js` + `api/_app/
routes.js` (ponto único de roteamento de toda a API agora).

## Divergências com o config

1. **Verificado e corrigido onde importava: `intel.config.json` já usa
   `api/_app/` em todo `known_gap` que cita caminho de arquivo — alguém (uma
   PR não-intel, provavelmente o próprio #372 fazendo find-replace em todo o
   repo) já varreu o config. O que ficou atrás, e é esperado pelo formato
   (`references/format.md` proíbe reescrever histórico): as âncoras `Toca:`
   em `BACKLOG.md` e as citações de arquivo em `INTEL.md` seguem com
   caminho pré-24/11 (`api/_lib/`, `api/_services/`, `api/_voice-server/`,
   `api/cron/`, `api/square.js`, `api/events.js`, `api/event-checkout.js`
   etc., sem `api/_app/`) em todo item escrito antes de #372 — confirmado
   por grep, nenhum arquivo deixou de existir, só mudou de prefixo. Ao
   promover ou revisitar qualquer um desses itens (`whatsapp-transbordo-
   humano`, `elevenlabs-payload-snapshot`, `twilio-bulk-lembretes`,
   `ucp-catalogo-legivel`, `identidade-reserva-externa`, `tool-evento-
   privado`, e os DISCUTIR que citam `tool-handler.js`/`ai-client.js`/
   `manager-agent.js`/`channels/*-adapter.js`), ler o caminho com
   `api/_app/` na frente — não é reescrita do histórico, é tradução para
   quem for implementar.
2. **`fly.toml` apontando para caminho de build inexistente** — `known_gap`
   desde agosto, **confirmado fechado** em #258 (08/11). Remover do
   `known_gaps` na próxima edição.
3. **Dois motores de voz divergindo em `gpt-4o-realtime-preview` hardcoded**
   — atualizado pela metade: o motor OpenAI Realtime migrou para
   `gpt-realtime` GA (forçado pela OpenAI, não por escolha) e transcrição
   `gpt-4o-transcribe`, em #373 (24/11). O `known_gap` persiste só na
   comparação ElevenLabs-vs-OpenAI em si (VAD ainda hardcoded do lado
   OpenAI, instrumentação ainda zero) — atualizar o texto para refletir que
   o modelo específico mudou.
4. **`whisper-1` em dois lugares** (DISCUTIR 10/15 aberto) — confirmado: o
   caminho Realtime fechou (`gpt-4o-transcribe`, via #373); o caminho REST
   (`api/_app/_lib/whatsapp-interactions.js`, 3 consumidores) continua em
   `whisper-1`, sem mudança. Reduz o item de dois caminhos para um.
5. **`customer_history`/no-show ainda não repontado para `customer_ltv`** —
   confirmado sem mudança (`grep` por `customer_ltv` em `_ml`/
   `batch-predict.js` não acha nada); segue decisão de produto pendente,
   não bug.
6. **Resíduo CARTESIA** (`.env.example`, `PrivacyPolicy.tsx`) — confirmado
   sem mudança.
7. **Square descarta o catálogo** (`handleCatalogSync` grava só
   `menu_items_synced` como contagem) — confirmado sem mudança; o spike
   `ucp-catalogo-legivel` do `BACKLOG.md` permanece 100% válido e não
   iniciado.
8. **PersonaPlex não implementado** (`ws-server.js` lança o erro) —
   confirmado sem mudança.
9. **`CLAUDE.md`** — a seção "One serverless function (since 2026-11-24)"
   e a estrutura `api/_app/` já descrevem corretamente o pós-#372; parece
   ter sido atualizado junto com o PR. A tabela de cron jobs **ainda lista
   caminhos diretos** (`/api/cron/check-late-reservations` etc.) — a
   divergência registrada em setembro (crons já roteiam por `/api/cron/
   run?job=` desde o #135) persiste, confirmado por grep nesta rodada.

**De julgamento, para o PR (nenhuma decidida sozinha):**
1. A remoção de "Marketing" do menu lateral (#368, 21/11) — decisão
   deliberada (campanhas migram para o Manager AI?) ou corte que precisa
   de rota alternativa? Sem registro em `settled`/`known_gaps`.
2. O "legacy-link cutover" do #359, sem PR/issue correspondente.
3. **A cadeia de intel represada em si, agora com sete PRs** — fechar
   #214/#218/#286/#350/#370/#381/#382 sem merge é a recomendação de dez
   rodadas seguidas; falta alguém
   confirmar e executar.
