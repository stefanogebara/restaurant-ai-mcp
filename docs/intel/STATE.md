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
> completa — `a7225181` (11/09) até `10b3c630` (28/11, `HEAD` de `main` à
> época), **291 commits não-merge, 119 PRs mergeados** (nota de 2026-12-21:
> essa contagem não resiste a uma reconferência — `git log a7225181..10b3c630
> --oneline --no-merges` devolve 43, não 291; mantida aqui sem correção
> porque o formato proíbe reescrever histórico, registrada como erro
> conhecido desta linha). **Quando esta rodada for revisada, as PRs #214,
> #218, #286, #350 e #370 devem ser fechadas sem merge** — cada uma já
> recomendou isso para a seguinte, e ficou sem ninguém para executar.
> Reescrito a cada `/intel`. Fonte: o git e o GitHub, não o config.
>
> **Checagem de 2026-12-07, sem reescrita — o git não andou.** `git log
> 10b3c630..origin/main` devolve zero commits: nove dias sem nenhum push em
> `main`. A lista de PRs abertos também não mudou, com uma adição: `#380`
> (`fix(voz-fly): número ilegível não vira mais o número de quem ligou`,
> aberta 28/11, não-draft, mergeable) segue sem conflito, standalone, não é
> PR de intel. A recomendação da linha acima segue de pé e agora com um PR
> extra na mesma situação: esta própria rodada, antes de mesclada.
>
> **Checagem de 2026-12-14 — o git andou pouco, a cadeia represada cresceu
> mais uma vez.** `git log 10b3c630..origin/main` devolveu **dois**
> commits: `#380` (mergeado em 08/12) e `#383` (`fix(voz-elevenlabs): a
> leitura de volta vem do servidor também nos agentes ElevenLabs`, 08/12).
> Nenhum PR novo fora de intel foi aberto na janela. A fila de PRs abertos
> ganhou a própria PR #382 (`intel/2026-12-07`), também não revisada: a
> cadeia represada passou de seis para **sete** rodadas (`#214`, `#218`,
> `#286`, `#350`, `#370`, `#381`, `#382`). Esta rodada (branch
> `intel/2026-12-14`) continuou sobre `intel/2026-12-07`, não sobre a `main`
> congelada — mesma lógica das rodadas anteriores.
>
> **Checagem de 2026-12-21 — primeira janela com movimento real desde
> setembro, e a cadeia represada chega a oito.** `git log 10b3c630..
> origin/main` agora devolve **22 commits não-merge** (32 com merges) — a
> maior parte entre 19/12 e hoje, três dias de trabalho intenso depois de
> onze dias quietos (08/12→19/12). A PR #384 (`intel/2026-12-14`) nunca foi
> revisada: a cadeia represada é agora `#214`, `#218`, `#286`, `#350`,
> `#370`, `#381`, `#382` e `#384` — **oito rodadas**, dez contando as duas já
> fechadas informalmente por absorção. Esta rodada (branch
> `intel/2026-12-21`) continua sobre `intel/2026-12-14`, mesma lógica de
> sempre, e será a **nona**. Diferente das duas checagens anteriores, desta
> vez há conteúdo de produto real para registrar — ver "O parágrafo" abaixo,
> reescrito para cobrir toda a janela 28/11→21/12 com o detalhe que faltava
> nas duas checagens-ponte.

## O parágrafo

Três dias (19→21/12) depois de onze dias de silêncio total em `main`
(08→19/12) concentraram quase todo o trabalho da janela: **a unificação da
regra de reserva em todos os canais** e **a infraestrutura de restaurante de
teste compartilhado** ("Um restaurante só"), mais uma reforma completa da
landing page pública para Liquid Glass v2. Os três fios se cruzam porque o
gatilho de quase todo fix foi o mesmo: rodar a própria aplicação de verdade
pela primeira vez contra um restaurante de teste, em vez de confiar em
mock ou em cópias divergentes da regra de horário escritas à mão por canal.
Isso achou, em sequência, dois bugs de meia-noite (fechamento 00:00–00:30
virava "-1:00" e recusava toda reserva), duas portas que aceitavam data/hora
impossível e estouravam 500 em vez de 400, uma rota pública morta
(`/api/check-availability`, dois jeitos de responder errado — 500 com
qualquer reserva no dia, "disponível" sem checar nada quando vazio) sem
nenhum chamador real, uma ação de notas do anfitrião que nunca salvava e
mexia na reserva errada, e — o mais sério — um caminho onde a IA do chat
anunciava reserva confirmada sem ter chamado `create_reservation`, e o chat
de demo vazava o número de telefone fictício do restaurante de teste de
volta ao visitante como se fosse "o WhatsApp dele". Nenhum desses bugs é
nova regressão desta janela: todos são defeitos antigos, na maioria desde a
consolidação de canais de setembro/outubro, que só apareceram porque alguém
finalmente testou o caminho real.

## O que shipou

*(Itens de até 28/11 — Racha-notify, piloto da Olímpia, auditorias de
"verdade na interface" e de Google/parceiro nunca reservando, vazamento
cross-tenant de voz, linha de voz compartilhada, depósito via Stripe
Connect, latência fra1, consolidação `api/_app/`, migração forçada
`gpt-realtime` — ver a versão arquivada deste arquivo em `git log -p
-- docs/intel/STATE.md` ou no histórico da cadeia de PRs de intel; mantidos
fora daqui para este arquivo não crescer sem limite, igual ao scroll de
`INTEL.md`.)*

- **O mesmo vazamento de telefone, mais dois lados fechados** (#380, #383,
  08/12 — única coisa que `main` ganhou entre 28/11 e 19/12): o #379 (ver
  janela anterior) cobriu "ler de volta antes de salvar"; uma ligação de
  teste em 28/11 achou a segunda metade — número ilegível (sem DDD, por
  extenso, zero de tronco) fazia o servidor Fly trocar em silêncio pelo
  número de quem ligou. `tool-handler.js` passa a responder `invalid_phone`
  e pedir de novo (#380). Três dias depois, o mesmo padrão apareceu nos 22
  agentes ElevenLabs próprios, que ainda reservavam sem o portão do Fly —
  `elevenlabs-webhook.js` passa a exigir `read_back` + `confirmed: true`
  nos últimos 15 minutos, guardado em `_lib/readback-store.js` (Redis
  Upstash com fallback em memória) (#383). Os três canais de voz fecham o
  mesmo portão de confirmação.
- **Regra única de reserva, estendida ao anfitrião e às alterações, por
  todos os canais** (#394→#397→#403→#404, 19–21/12) — criação e alteração
  pelo anfitrião (`POST /api/reservations?action=create|modify`) e pelo
  cliente (página, voz, WhatsApp, Google) passam a perguntar à mesma função
  (`check_guest_slots`/`guest_slot_status`/`book_guest_reservation`/
  `mutate_guest_reservation`), substituindo cópias em JavaScript escritas
  por canal. As cópias tinham o mesmo defeito: serviço que passa da meia-
  noite (ex.: 13:00–00:30) fazia a última mesa virar "-1:00" e recusava
  **todo** horário, enquanto a lista de horários já oferecia a noite
  inteira. `validateReservation`, `isBeyondBookingWindow`,
  `subtractTime`, `getDefaultBusinessHours` saem de circulação — sem mais
  chamador.
- **Data ou hora impossível vira 400, não 500, nos três pontos que ainda
  faltavam** (#395 portal, #403 alteração do anfitrião, #404 importação de
  parceiro) — `2026-13-01`, `2026-02-30`, `25:99` chegavam ao banco e
  estouravam cast error como 500 "Could not create reservation"; agora
  recusados antes de perguntar à regra.
- **Rota morta removida: `/api/check-availability`** (#391) — dois modos de
  falha confirmados ao vivo em produção em 20/12: data com qualquer reserva
  devolvia 500 (lia `r.fields.Status`, campo que não existe desde a saída do
  Airtable); data sem reserva devolvia "disponível" sem checar horário de
  funcionamento nem data passada. Nenhum código do app chamava a rota — voz,
  WhatsApp e página de reserva já perguntam à regra única por outros
  caminhos. Removida, não corrigida: ligá-la à regra deixaria uma segunda
  porta pública sem autenticação para uma pergunta que já tem resposta.
- **Ação de notas do anfitrião removida — nunca funcionou, mexia na reserva
  errada** (#404) — `POST /api/host-dashboard?action=update-reservation`
  respondia 200 "atualizado" mas não salvava nada (as 8 colunas de nota não
  existem em produção) e, por passar o texto da reserva em vez de
  `{ reservation_id }` para `findReservation`, atualizava a primeira reserva
  do restaurante na ordenação — não a que o anfitrião estava editando.
  Nenhuma tela renderiza o botão que chamava isso; removido com os três
  arquivos que só ele usava.
- **"Um restaurante só" — infraestrutura de restaurante de teste
  compartilhado, do zero à prova em produção** (#387→#390→#396→#402→#405,
  20–21/12, plano em `.claude/plans/2026-12-19-um-restaurante-so/`) —
  `reservations.is_test`/`is_seed` com gatilho que marca toda reserva de
  restaurante `is_demo` (ninguém marca/desmarca à mão); `_lib/test-mode.js`
  como regra única — restaurante real segue sem alteração, restaurante de
  teste só manda mensagem para o telefone **verificado** do visitante,
  nunca por e-mail, nunca para o "dono"; 18 arquivos de envio (lembretes,
  campanhas, briefings, alertas de churn) passam a perguntar antes de
  mandar. Agente de voz de teste compartilhado na ElevenLabs
  (`GET /api/demo/voice-session`, público, 3/min, 503 sem env, 404 para
  token inválido/vencido/de restaurante real), criado e conferido pelo
  próprio servidor (#405) porque o segredo das ferramentas não pode ser
  digitado num painel. **Três bugs achados na primeira ligação/chat real
  contra o motor verdadeiro** (20/12, depois do deploy): sessão do canal
  `web` era recusada pela regra de escopo (só aceitava `meta`/`twilio`/
  `waha`); `whatsapp_sessions.restaurant_id` apontava para um registry sem
  o restaurante de teste, falhando toda mensagem; token malformado
  devolvia 500 em vez de 404 (#396); o número de teste fictício
  (`+5500…`) era entregue ao modelo como "o WhatsApp do cliente" e lido de
  volta ao visitante (#402, corrigido no mesmo dia).
- **A IA não anuncia mais reserva que não gravou** (#400) — visto em
  produção em 20/12: depois do "sim" do cliente, o modelo respondeu "Sua
  reserva foi confirmada!" sem chamar `create_reservation`; nenhuma linha
  gravada, e em duas execuções seguidas do mesmo roteiro uma gravou e a
  outra não. Guarda no laço de ferramentas (`conversation.js`): uma
  resposta que anuncia reserva num turno sem gravação ganha uma rodada
  corretiva; se insistir, o cliente recebe resposta honesta.
- **Landing page pública: terceira versão, agora Liquid Glass v2**
  (#386→#388→#392→#401, 20–21/12) — `/` passa a renderizar
  `LandingGlass.tsx` (filme de três cortes no herói, cartão de vidro com
  reserva chegando pelo WhatsApp, rolagem contada por horas), substituindo
  a versão fotográfica estática publicada em 25/09 (que por sua vez nunca
  teve relação com o PR #140, ainda aberto desde setembro com uma terceira
  implementação React do mesmo herói — ver "Divergências"). Motor de vidro
  WebGL2 próprio em `client/src/vendor/liquid-glass`. Quatro rodadas de
  revisão de design no mesmo dia (fotos, filme recodificado, anel na mesa
  escolhida). Mesma leva: marca e barra de navegação únicas em todas as
  páginas públicas (#398), alinhamento do demo ao painel real — scroll,
  sidebar, cores, i18n (#399).

## O que está em voo

- **A cadeia de intel represada — nove rodadas agora, incluindo esta.**
  `#214`, `#218`, `#286`, `#350`, `#370`, `#381`, `#382` e `#384` seguem
  abertas, draft, sem merge. Cada uma recomendou fechar as anteriores
  quando a seguinte fosse revisada; nenhuma foi revisada ainda. Esta
  rodada (branch `intel/2026-12-21`, continua sobre `intel/2026-12-14`,
  não sobre a `main` congelada) é a nona.
- **PR #405** (`feat(voz): o servidor cria e confere o agente de teste dos
  demos`) — aberta 21/12, não-draft, `mergeable: true`, `clean`. É a peça
  final visível do plano "Um restaurante só"; parece pronta para revisão
  normal, não represamento.
- **PR #140** (herói fotográfico em React, aberta desde 06/09, 106 dias) —
  provavelmente obsoleta agora: a landing pública já passou por **duas**
  implementações depois dela (estática de 25/09, e agora `LandingGlass.tsx`
  via #386, ambas sem relação de código com o #140). Vale confirmar e
  fechar em vez de carregar pela quinta rodada seguida sem mudança de
  estado — registrado como pergunta em "Divergências", não fechado aqui.
- **PR #169** (`codex/phone-tenant-safety`, draft) e **PR #165**
  (`codex/platform-insights-redesign`, draft) — sem mudança de estado
  nesta janela (`updated_at` de outubro).
- **PR #90** (`claude/e2e-racha-quebra-listagem`) — `mergeable: true`,
  `clean`, candidata a merge rápido há **seis rodadas seguidas** (desde
  26/10), agora 117 dias aberta, sem bloqueio declarado.
- **Dependabot:** `#198`, `#206`, `#216`, `#369` seguem abertos sem
  mudança de estado (`updated_at` de 30/11, antes desta janela).
- **Eval do Manager AI** (PR #99) e **G5 — onboarding em conversa** seguem
  intocados desde setembro.

## O que morreu

- **`/api/check-availability`** (#391) — rota pública sem chamador real,
  quebrada em produção de duas formas (500 com reserva no dia, falso
  "disponível" sem reserva). Removida com o módulo próprio
  (`availability-calculator.js`), dois testes, a entrada em `routes.js`, o
  bloco em `docs/openapi.yaml` e menções em dois scripts antigos.
- **A ação de notas do anfitrião** (#404) — nunca funcionou (200 que não
  salvava nada) e mexia na reserva errada; removida com a tela e os três
  arquivos que só ela usava.
- **As cópias em JavaScript da regra de reserva por canal** (#394, #397) —
  `validateReservation`, `isBeyondBookingWindow`, `subtractTime`,
  `getDefaultBusinessHours` saem de circulação. Toda checagem de horário,
  aviso, janela e limite de grupo agora vive só na função Postgres única.

## Áreas quentes

`api/_app/_lib/db/` + `shared/reservation-contract.cjs` + as funções
Postgres `check_guest_slots`/`guest_slot_status`/`book_guest_reservation`/
`mutate_guest_reservation` (ponto único de verdade para toda regra de
horário, agora também para criação/alteração pelo anfitrião — qualquer
regressão aqui regride simultaneamente painel, voz, WhatsApp, portal e
Google); `api/_app/_lib/test-mode.js` + `reservations.is_test` (infra nova,
atravessa 18 arquivos de envio — qualquer furo aqui manda mensagem real a
visitante de restaurante de teste, ou pior, dado de teste contamina
métrica/billing de restaurante real); `scripts/auditoria-reservas/` (o
harness de reprodução r1…r17 que achou a maioria dos bugs desta e das duas
últimas janelas — vale rodar a suíte inteira, não só o caso novo, antes de
qualquer mudança futura na regra de reserva); a landing pública
(`client/src/landing/glass/`, quatro revisões em dois dias — ainda em
movimento, não estabilizou).

## Divergências com o config

Nenhuma linha de `bets`/`settled`/`known_gaps` foi tocada nesta janela por
decisão de julgamento. `known_gaps` não precisa de edição mecânica nova —
nenhum arquivo citado neles foi tocado pelos commits desta janela (`square.js`,
PersonaPlex, CARTESIA, `customer_history`/no-show, `external-booking-webhook.js`,
`tool-handler.js` de evento/takeout, roteamento hardcoded de WhatsApp —
todos confirmados sem mudança por `git diff --name-only` contra o diff
inteiro da janela).

**De julgamento, para o PR (nenhuma decidida sozinha):**
1. **PR #140 parece obsoleta** — a landing pública já foi substituída duas
   vezes desde que ela foi aberta (25/09 estática, 20/12 Liquid Glass via
   #386), sem nenhuma das duas usar o código dela. Fechar sem merge, ou
   ainda tem algo nela que vale resgatar?
2. **A contagem "291 commits" do checkpoint de 2026-11-30 está errada**
   (confirmado nesta rodada: `a7225181..10b3c630` tem 43 commits não-merge,
   não 291) — mantida no texto por não reescrever histórico; registrando
   aqui para quem for revisar a PR não propagar o número errado.
3. **A cadeia de intel represada em si, agora com oito PRs e esta fazendo a
   nona** — fechar `#214`/`#218`/`#286`/`#350`/`#370`/`#381`/`#382`/`#384`
   sem merge é a recomendação de onze rodadas seguidas; falta alguém
   confirmar e executar. Dado o volume de trabalho de produto que já
   passou por cima dessas branches congeladas (toda a consolidação
   `api/_app/`, o depósito Stripe Connect, "Um restaurante só"), qualquer
   uma delas que for mesclada sem rebase vai conflitar pesado — a
   recomendação prática é fechar todas as oito sem tentar resgatar, e
   revisar só esta.
