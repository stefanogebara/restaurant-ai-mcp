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
>
> **Checagem de 2026-12-28 — `main` ganhou `docs/intel/` pela primeira vez
> na própria história, e não foi por este pipeline.** Dois achados que
> mudam como ler este arquivo daqui pra frente. **Primeiro:** o PR #399
> (`fix(demo): o demo abre no topo e fala a língua do painel real`,
> mesclado 21/12 às 00:57, *antes* do commit da rodada `intel/2026-12-21`
> às 12:57) trouxe consigo, sem relação com o próprio título, os cinco
> arquivos de `docs/intel/` + `intel.config.json` — mas vieram de um lado
> da árvore que nunca tinha sido mesclado, então o conteúdo que chegou em
> `main` é o **snapshot congelado de 2026-09-07**, não o estado real que já
> existia nas nove rodadas represadas. `git log --all -- docs/intel/
> STATE.md` mostra só este único merge em toda a história de `main`; os
> commits `a7225181`/PR#145 citados no cabeçalho desta nota como "o último
> intel realmente mesclado" **não existem em nenhum branch do repositório
> remoto** — ou a numeração daquela nota estava errada desde 30/11, ou
> aquele merge também não sobreviveu. Nenhuma das duas hipóteses foi
> resolvida aqui; registrada como pergunta em "Divergências". **Segundo:**
> isto cria exatamente o conflito de merge que a nota de 21/12 já havia
> previsto ("qualquer uma [das PRs represadas] que for mesclada sem rebase
> vai conflitar pesado") — só que o conflito chegou pelo lado oposto, via
> uma PR que não era de intel. Esta rodada (branch `intel/2026-12-28`) foi
> aberta **sobre `intel/2026-12-21`**, não sobre a `main` atual, para não
> perder as nove rodadas de trabalho acumulado; o merge desta PR para
> `main` vai pedir resolução de conflito nos cinco arquivos, e a resolução
> certa é "ficar inteiro com o lado desta branch" — o lado de `main` é
> estritamente mais velho. `git log --no-merges --since="2026-12-21
> 12:57:17"` (hora do commit da rodada anterior) `origin/main` devolve
> **91 commits não-merge** nesta janela de sete dias — a maior desde que
> este pipeline existe. A cadeia represada seria de **dez** rodadas
> contando esta (`#214`, `#218`, `#286`, `#350`, `#370`, `#381`, `#382`,
> `#384`, `#406`, mais esta), mas ver "Divergências" — a recomendação desta
> vez é mais forte que "revisar e fechar as demais": é "revisar só a mais
> recente e fechar todas as outras sem resgate", porque qualquer uma das
> nove anteriores, se mesclada em vez desta, reintroduziria o snapshot de
> setembro por cima do trabalho desta semana.

## O parágrafo

Sete dias (21→28/12), **91 commits não-merge** — a maior janela de
atividade que este pipeline já cobriu de uma vez — e três fios se cruzam de
novo, continuando os da semana passada: **fechar a "Promoção"** (converter
demo em restaurante real por código de lead confirmado via WhatsApp, a
metade final de "Um restaurante só"), **endurecer a confiabilidade do chat**
(a IA não pode mais inventar data, confirmar reserva alheia pelo código
errado, nem tratar "sim" repetido como confirmação nova), e **dois achados
graves de produção silenciosa, achados só porque alguém finalmente olhou**:
o Manager AI estava **mudo desde 14/10** (2 meses e 1 semana) porque a
OpenRouter aposentou o modelo padrão e toda chamada voltava 404 sem alerta
nenhum; e as ações contra no-show nunca salvavam nem liam nada, porque o
código usava nomes de coluna que `public.ml_interventions` não tem em
produção — a mesma classe de bug fantasma-de-coluna que a auditoria de
setembro (`schema-snapshot.json`) deveria ter eliminado, reaparecendo numa
tabela que aquela auditoria não cobriu. No meio disso, dois fornecedores de
voz quebraram contrato em produção na própria janela sem aviso dentro
deste pipeline: a ElevenLabs removeu o provedor de ASR `'elevenlabs'` em
21/12 (agentes passam a usar `'scribe_realtime'`) e o teste de criação de
agente voltou 400 no mesmo dia. Em paralelo, revisão de design pedida
diretamente pelo Stefano (24/12): telas com barra lateral (o painel do
dono) perdem os quatro orbes quentes do fundo e ficam no mesmo branco da
barra — as páginas públicas continuam com o gradiente (ver "Divergências").
Fechando a semana: uma varredura de alvos de toque de 40px em seis PRs
sucessivas (#443–#448) e a extensão da visão "a sala, ao vivo" (mesas
rotuladas em tempo real) do demo para o painel real, com fuso horário do
restaurante.

## O que shipou

*(Itens de até 21/12 — unificação da regra de reserva por canal, "Um
restaurante só", vazamento de telefone nos três canais de voz, landing
Liquid Glass v2, e tudo o que precede — Racha-notify, piloto da Olímpia,
depósito Stripe Connect, migração forçada `gpt-realtime`, etc. — ver a
versão arquivada deste arquivo em `git log -p -- docs/intel/STATE.md` ou no
histórico da cadeia de PRs de intel; mantidos fora daqui para este arquivo
não crescer sem limite, igual ao scroll de `INTEL.md`.)*

- **Manager AI estava mudo desde 14/10 — a OpenRouter aposentou o modelo
  padrão, 404 em toda chamada, zero alerta** (21/12, commit direto, sem
  PR): `ai_spend` do `manager-agent.js` não grava nada desde 14/10 —
  dois meses e uma semana sem resposta no chat do gestor nem briefing
  noturno, e nada neste pipeline nem na operação pegou antes de alguém
  tentar usar. `AI_MODEL` padrão vira `anthropic/claude-sonnet-4.6`
  (mesmo preço); `scripts/compile-project-wiki.js` também usava um modelo
  já aposentado (`claude-3.5-haiku`). Guarda nova: `npm run
  audit:ai-models` compara todo modelo citado no código contra a lista
  pública da OpenRouter, agora no gate de PR e no Live Smoke diário —
  rodada contra o estado anterior, apontou os dois casos.
- **As ações contra no-show nunca salvavam nem liam nada — colunas
  fantasma de novo, numa tabela que a auditoria de setembro não cobriu**
  (22/12): `public.ml_interventions` em produção não tem os nomes de
  coluna que o código usava, e a gravação não mandava `restaurant_id`.
  Toda leitura e gravação falhavam, inclusive o botão do anfitrião para
  registrar ação. Um módulo único passa a falar com a tabela, com as
  colunas reais (148 linhas de teste novo).
- **O relatório semanal voltava a não sair — dependia de um serviço
  externo nunca configurado em produção** (24/12, #432): mesmo se
  configurado, o PDF sairia como documento comum e seria recusado fora da
  janela de 24h do WhatsApp. PDF passa a ser gerado aqui dentro, entregue
  junto com o lembrete de reserva (que já está dentro da janela).
- **"Promoção" — a metade que fecha "Um restaurante só": o demo vira
  restaurante real por um código de lead confirmado no WhatsApp** (21–22/12,
  ~20 commits, `feat(promocao)`): função única (`f9d1f1d8`) promove o
  restaurante de teste a real; o lead confirma por WhatsApp quem fica com a
  prévia (evita que o celular de quem preencheu o formulário não seja o
  dono de fato); código de seis dígitos que não se parece com hora nem
  data; cadastro só promove o teste que o próprio lead preencheu; demo
  vencido ainda pode ser promovido; telefone fixo verificado não é
  confundido com o celular do lead; a sessão de teste de WhatsApp
  sobrevive a recarregar a página sem reabrir a conversa do telefone.
  Nove correções sucessivas no mesmo dia (`fix(promocao)`) — sinal de que
  o caminho de promoção só foi mesmo exercitado ao vivo agora, como os
  bugs de reserva da semana passada.
- **Confiabilidade do chat — quatro furos que deixavam a IA inventar ou
  confirmar errado** (22/12): a IA não marca mais "sexta, 27 de dezembro"
  num domingo (todo dia da semana passa a ser conferido contra a data
  real); o código de uma reserva antiga não confirma mais uma reserva
  nova, nem a segunda reserva da mesma conversa pode ser inventada; o
  histórico passa a guardar um "sim" repetido em vez de reagir a ele como
  se fosse resposta nova.
- **Dois fornecedores de voz quebraram contrato em produção dentro da
  própria janela, sem aviso dentro deste pipeline** (21/12): a ElevenLabs
  removeu o provedor de ASR `'elevenlabs'` ("Original ASR") — o PATCH do
  agente de teste e a criação de agente de restaurante novo passam a usar
  `'scribe_realtime'`, travado por teste contra o valor antigo. Mesmo dia:
  o segredo das ferramentas do agente de teste vira segredo de **workspace**
  da ElevenLabs (não de agente), provado numa chamada real; um erro agora
  encerra a chamada em vez de travar, e desligar durante a conexão deixa
  de mostrar erro.
- **Revisão de design pedida pelo Stefano: telas de painel perdem o
  gradiente de 4 orbes, ficam no mesmo branco da barra lateral** (24/12,
  "Painel branco") — cápsulas e cartões de vidro ganham borda de fio de
  tinta no branco; as páginas públicas não mudam. Moldura única
  (`.page-frame`) corrige oito alturas de início de título divergentes
  entre abas (268 a 595px, medido em produção) para uma só. Guarda de fonte
  (Coconat, pesos Demi/Bold) remove 210 classes de peso de título em 130
  arquivos para reforçar a regra já existente de título sem classe de peso
  — ver "Divergências" sobre o branco vs. o gradiente.
- **"A sala, ao vivo" sai do demo para o painel pagante, com fuso horário
  do restaurante** (#448→#449→#450, 27–28/12) — rótulo por mesa em tempo
  real e cartão ao tocar; completar serviço, sentar um grupo ou trocar de
  mesa agora atualiza a página do anfitrião que está olhando, não só a de
  quem fez a ação.
- **Varredura de alvos de toque de 40px, seis PRs seguidas** (#443–#448,
  27/12) — telefone, demo, lista de reservas, páginas públicas, confirmação
  e página de gerenciar reserva.
- **Olímpia e e-mail, miscelânea**: escalada barrada pelo portão não deixa
  mais o lead no vácuo (`739a4b2d`); segundo toque do Racha volta a sair —
  template sem variável deixava de incluir o nome (#434); o que chega em
  `hello@seatable.one` é reencaminhado ao dono; briefing que a Resend não
  entrega deixa de constar como enviado; e-mail de outro domínio da conta
  sai antes de ser aberto por engano; briefing fora da janela de 24h do
  WhatsApp passa a sair por template aprovado (#429); medição de troca de
  modelo (Olímpia + Manager AI) contra conversas reais, com teto de custo
  em dólar por chamada — os três padrões atuais ficam, por ora.

## O que está em voo

- **A cadeia de intel represada — dez rodadas agora, incluindo esta, mais
  o acidente do PR #399.** `#214`, `#218`, `#286`, `#350`, `#370`, `#381`,
  `#382`, `#384` e `#406` seguem abertas, draft, sem merge. Esta rodada
  (branch `intel/2026-12-28`, continua sobre `intel/2026-12-21`) é a
  décima. Ver "Divergências" — a recomendação mudou de "revisar a mais
  recente e fechar as demais" para "revisar só esta e fechar as nove".
  **PR #405 foi mesclada nesta janela** (21/12, peça final de "Um
  restaurante só") — sai da lista de pendências.
- **PR #140** (herói fotográfico em React, aberta desde 06/09, agora 113
  dias) — segue exatamente como estava: provavelmente obsoleta, a landing
  pública já passou por duas implementações sem relação com o código dela
  (estática de 25/09, Liquid Glass de 20/12). Nenhum movimento nesta
  janela. Pergunta em "Divergências" continua aberta.
- **PR #169** (`codex/phone-tenant-safety`, draft) e **PR #165**
  (`codex/platform-insights-redesign`, draft) — sem mudança de estado
  nesta janela (`updated_at` de outubro).
- **PR #90** (`claude/e2e-racha-quebra-listagem`) — `mergeable: true`,
  `clean`, candidata a merge rápido há **sete rodadas seguidas** (desde
  26/10), agora 124 dias aberta, sem bloqueio declarado.
- **Dependabot:** `#198`, `#206`, `#216`, `#369` seguem abertos sem
  mudança de estado (`updated_at` de 30/11, antes das duas últimas
  janelas).
- **Eval do Manager AI** (PR #99) e **G5 — onboarding em conversa** seguem
  intocados desde setembro.

## O que morreu

Nada foi removido por decisão de produto nesta janela — a semana foi quase
toda fix e feature nova (ver "O parágrafo"). As duas remoções da janela
anterior (`/api/check-availability`, a ação de notas do anfitrião) seguem
de pé; nenhuma reapareceu.

## Áreas quentes

`api/_app/_services/promotion.js` (ou onde a função única de promoção
viver — nove correções no mesmo dia que a criou, mesmo padrão de "só
achou o bug ao testar de verdade" da regra de reserva na semana anterior);
`api/_app/_services/manager-agent.js` (mudo por dois meses sem alerta —
qualquer novo "silêncio sem 404 visível" aqui passa batido de novo sem o
`audit:ai-models` rodando a cada deploy, não só no gate de PR); `public.
ml_interventions` e qualquer outra tabela ainda não coberta pelo
`schema-snapshot.json` da auditoria de setembro (ver "Divergências" — isto
é a segunda ocorrência da mesma classe de bug); `api/_app/_lib/db/` +
`shared/reservation-contract.cjs` (ponto único de verdade para toda regra
de horário, inclusive anfitrião, desde a semana passada); `client/src/
landing/glass/` e as telas de painel que acabaram de perder o gradiente de
4 orbes (ver "Divergências" sobre `DESIGN.md`).

## Divergências com o config

Nenhuma linha de `bets`/`settled`/`known_gaps` do `intel.config.json` foi
tocada nesta janela por decisão de julgamento própria. Três achados
mecânicos e um de julgamento, nenhum editado sozinho:

1. **O acidente do PR #399 (ver a nota de 2026-12-28 no cabeçalho) —
   `main` carrega hoje o snapshot de `docs/intel/` de 2026-09-07, não o
   estado real.** Mecânico, não de julgamento: esta PR, ao mesclar, vai
   substituir inteiramente esses cinco arquivos pelo conteúdo real
   (acumulado desde a rodada de 24/10 em diante). Quem revisar precisa
   saber que o diff vai parecer enorme — é a dívida de três meses e meio
   de nove rodadas represadas aparecendo de uma vez, não uma reescrita de
   histórico.
2. **Segunda ocorrência da mesma classe de bug que a auditoria de
   setembro deveria ter eliminado** — o commit `416ee16c` (22/12) achou
   `public.ml_interventions` com nomes de coluna que não existem em
   produção, a mesma causa-raiz do `audit:phantom-columns`/
   `schema-snapshot.json` de setembro (PR #111→#132, já arquivado neste
   `STATE.md`). Isto não é entrada mecânica em `known_gaps` — é pergunta
   de julgamento que fica para o PR: a auditoria de colunas fantasma
   cobre hoje todas as tabelas que o código consulta, ou só as que
   motivaram a varredura original? Não verificado nesta rodada.
3. **Revisão de design do próprio Stefano tira o gradiente de 4 orbes das
   telas de painel** (commit `7f671bc4`, 24/12, "Painel branco") — o
   `CLAUDE.md` descreve a Liquid Glass v2 como "o gradiente de 4 orbes em
   `client/src/index.css`" de forma incondicional, sem distinguir telas
   públicas de telas de painel. Isso não é desvio de IA — é pedido direto
   do Stefano, registrado no próprio commit — mas o `CLAUDE.md`/`DESIGN.md`
   não foram atualizados para refletir a distinção (público = gradiente,
   painel = branco). Fora do escopo deste pipeline (`docs/intel/` +
   `intel.config.json`) corrigir — só registrar que existe, como a
   divergência de tabela de crons já registrada em 2026-09-07.
4. **PR #140 parece obsoleta** — sem mudança desde a janela passada; a
   pergunta de fechar sem merge continua em aberto, agora há 113 dias.
5. **A cadeia de intel represada em si, agora com nove PRs e esta fazendo
   a décima** — fechar `#214`/`#218`/`#286`/`#350`/`#370`/`#381`/`#382`/
   `#384`/`#406` sem merge é a recomendação de doze rodadas seguidas (a
   anterior já tinha subido o tom de "revisar e fechar" para "fechar sem
   resgate"). Esta rodada reforça: qualquer uma das nove, se mesclada no
   lugar desta, reintroduziria o snapshot de setembro por cima de todo o
   trabalho de outubro a dezembro.
