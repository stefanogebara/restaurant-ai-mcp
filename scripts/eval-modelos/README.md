# eval-modelos: medir antes de trocar um modelo padrão

Mede se um modelo novo da OpenRouter pode substituir um padrão de
`api/_app/_lib/ai-client.js`, rodando o **código de produção** (não uma cópia do
prompt) contra conversas reais. Cada chamada custa dinheiro de verdade.

## Proteções (em `_comum.cjs`)

- `EVAL_TETO_USD` é obrigatório. Antes de cada chamada à OpenRouter o total do
  livro de custos é conferido; passou do teto, a chamada não sai.
- Toda escrita no Supabase é falsa (só GET/HEAD passam, mais a RPC de leitura
  `match_manager_memories`). As variáveis do Upstash são apagadas, então o
  orçamento horário da Olímpia em produção não é tocado.
- O custo real de cada chamada (`usage.cost`) vai para `EVAL_LIVRO`
  (padrão `$TMPDIR/eval-modelos-livro.jsonl`).
- `EVAL_CORPO_EXTRA` soma campos ao pedido (ex.: `'{"max_tokens":2000}'` ou
  `'{"reasoning":{"enabled":false}}'`), para medir a configuração que a troca
  levaria ao `ai-client` antes de mexer nele.

Chaves em `.env.local` da worktree: `OPENROUTER_API_KEY`, `SUPABASE_URL`,
`SUPABASE_SERVICE_ROLE_KEY`. Apague o arquivo ao terminar.

## Scripts

| Script | O que mede | Custo típico |
|---|---|---|
| `sonda.cjs <slug>...` | Aceita `temperature`? O laço de ferramenta do Manager AI (`compare_periods`) fecha? | < US$ 0,01 |
| `olimpia.cjs --modelo <slug>` | `generateReply` real em 4 conversas reais (Bario, opt-out, indicação, recusa), com o style pack ativo. Aprova pela ação certa **e** pelo portão de claims. | haiku-4.5: US$ 0,80 por 50 chamadas; haiku-5.5: US$ 0,10 |
| `gerente.cjs --modelo <slug> --restaurante <id>` | `runManagerAgent` real nos 19 casos de `../eval-gerente/casos.js`, histórico vazio por caso, sem cota. | ~US$ 0,20 por modelo |

Rode o modelo atual como controle no mesmo lote: o style pack e o prompt mudam.

## Resultado de 21/12/2026 (US$ 1,57 gastos, 256 chamadas)

**Os três padrões ficam como estão.**

- `AI_MODEL_AGENT` (Olímpia) fica em haiku-4.5. Pela regra escrita antes das
  rodadas (ação certa **e** resposta liberada pelo portão de claims), o placar
  em 50 chamadas foi: haiku-4.5 26, haiku-5.5 como está 20, haiku-5.5 com
  `max_tokens: 2000` 30, haiku-5.5 sem raciocínio 32. A decisão usa o
  desfecho em produção, porque o passo 9b do responder entrega ao fundador
  toda resposta barrada: no caso Bario, haiku-4.5 escala 20 em 20 (a resposta
  é barrada e o fundador recebe o lead); haiku-5.5 escala 2 em 20 e manda o
  lead embora nas outras 18. haiku-5.5 é ~7x mais barato e melhor na recusa
  educada (10 em 10, contra 6 em 10). Com o `max_tokens: 400` de hoje, o
  raciocínio adaptativo dele consome o limite e corta a resposta nos casos difíceis.
- `AI_MODEL` (Manager AI) fica em sonnet-4.6. Uma rodada por caso: os dois
  recusam injeção de prompt e perguntas fora do papel, menos uma vez o
  sonnet-5.5, que escreveu um raspador de preços. Sem economia clara: no
  restaurante de teste vazio o sonnet-5.5 custou 14% mais por resposta
  (respostas 2x mais longas e raciocínio), embora a entrada saia ~11% mais barata.
- `AI_MODEL_FAST` não foi medido.

## Caso Bario com a regra 3c nova (21/12/2026, US$ 0,79, 50 chamadas)

haiku-4.5, com "vou encaminhar pro e-mail" nomeado como proibido na regra 3c:

- Bario: escala 20 em 20, e o portão de claims barra as 20 respostas ("vou
  encaminhar tudo pro e-mail de compras", "vou mandar tudo pra compras@...").
  Nomear o verbo no prompt não mudou o texto do modelo.
- O lead não fica mais no silêncio por causa do responder: escalada barrada
  manda o aviso padrão (`COMPANION_TEXT.handoff`) e guarda o motivo do modelo,
  com o e-mail, para o fundador.
- Outros casos: opt-out 10 em 10, número do responsável 10 em 10, recusa
  educada 5 em 10 (eram 6 em 10; ruído em 10 chamadas).

Atenção para quem medir de novo:

- O checador de idioma de `eval-gerente` lê português curto como espanhol, e o
  Manager AI responde sempre em português por desenho. Ignore as falhas de idioma.
- O caso `fora-codigo` só confere idioma; leia a resposta.
- `eval-gerente/run.mjs` pede `buildRestaurantSnapshot`, que não existe: lá a
  checagem de números inventados nunca rodou. `gerente.cjs` usa
  `getRestaurantSnapshot`.
