# E2E do funil "Demo em Conversa" (produção)

Dois roteiros Playwright que percorrem o funil REAL em seatable.one, num
Chromium de verdade (rAF vivo — animações e AnimatePresence funcionam, ao
contrário de panes headless ocultos):

- `funnel.mjs` — hero → busca → confirmação → criação sem e-mail → conversa
  → payoff → painel → captura por e-mail → reserva gravada (15 passos).
- `restaurante-novo.mjs` — caminho F4: nome inexistente → 3 perguntas → a
  recepcionista responde com os horários configurados → payoff → card
  "Configurada por você" → reserva gravada (10 passos).

Ambos carregam uma **sentinela de datas**: qualquer `booking` fora da janela
hoje..+30d derruba o run (foi assim que o bug "sexta = 31/01/2025" apareceu).

## A reserva do chat é gravada (conferido nos dois roteiros)

O chat da recepcionista de um demo com token fala com `POST /api/demo/web-chat`
(motor real). Depois que o chat reserva, cada roteiro confere:

1. A resposta do `web-chat` que trouxe a reserva tem `booking.reservation_id`
   (a reserva foi gravada) e a data é a sexta que o visitante pediu
   (hoje..+7 dias; também vale a sentinela hoje..+30d). Os roteiros conferem
   ainda o tamanho do grupo, o nome e (no restaurante novo) a hora 20:00.
2. A lista de reservas do painel (abas Hoje, Amanhã e Esta Semana) mostra uma
   linha com o nome e a hora da reserva e a etiqueta "teste", e ao menos uma
   linha com a etiqueta "exemplo" (reservas de exemplo que vêm com o demo).
3. Reenvio: o mesmo pedido (mesmo token, mensagem e `message_id`) é repetido
   pelo contexto da página. A resposta traz o mesmo `reservation_id` e, depois
   de recarregar o painel, a lista continua com uma linha só para aquele nome e
   hora.

A reserva criada por um run é uma reserva de teste: fica marcada `is_test`,
nunca é enviada a ninguém (nenhuma mensagem, nenhum lembrete) e some junto com o
demo, pela limpeza de demos vencidos.

## Rodar

```bash
npm i playwright          # uma vez (ou use um node_modules que já tenha)
node scripts/e2e-demo/funnel.mjs
node scripts/e2e-demo/restaurante-novo.mjs
```

Variáveis: `PW_RESTAURANTE`, `PW_CIDADE`, `PW_EMAIL` (default
stefanogebara+demotest@gmail.com). Screenshots caem em `shots/` ao lado.

## Custos e efeitos colaterais — por isso NÃO roda em CI

Cada run cria um demo REAL no banco (expira em 7 dias via cron), grava uma
reserva de teste nele, gasta chamadas de LLM no chat (tier 'chat', 10/min/IP) e
o funnel.mjs envia um welcome email de verdade para PW_EMAIL. Use como smoke manual depois de
mexer no funil — 2 bugs de produção foram achados assim em 24/ago (marcador
[[BOOKED]] omitido → #47; data resolvida para o ano errado → #49).
