#!/usr/bin/env node
'use strict';

/**
 * Fase 0: sondas de centavos ANTES de qualquer bateria.
 *
 * Responde três perguntas que decidem se vale medir qualidade:
 *
 *  A. `temperature` num modelo que a OpenRouter não lista com esse parâmetro:
 *     a chamada volta 400 ou o valor é descartado em silêncio?
 *  B. O raciocínio liga sozinho? Quantos tokens ele come de um max_tokens
 *     pequeno (400 na Olímpia, 1024 no Gerente)?
 *  C. O laço de ferramenta do Gerente (compare_periods), montado EXATAMENTE
 *     como o ai-client.js monta — sem devolver o raciocínio da 1ª resposta —
 *     funciona na 2ª chamada?
 *
 *   EVAL_TETO_USD=0.10 node scripts/eval-modelos/sonda.cjs anthropic/claude-sonnet-5.5 anthropic/claude-haiku-5.5
 */

const comum = require('./_comum.cjs');
comum.carregarEnv();
const { chamadas } = comum.instalar({ rotulo: 'sonda' });
if (!process.env.OPENROUTER_API_KEY) { console.error('falta OPENROUTER_API_KEY em .env.local'); process.exit(1); }

const { getAI } = require('../../api/_app/_lib/ai-client');

// Cópia literal da ferramenta do Gerente (manager-agent.js não a exporta).
const COMPARE = {
  name: 'compare_periods',
  description:
    'Compare reservation and cover metrics between two time periods for this restaurant. ' +
    'Use this when the manager asks how this week/month compares to last week/month, or asks about trends.',
  input_schema: {
    type: 'object',
    properties: {
      period_a: { type: 'string', enum: ['last_7_days', 'last_30_days', 'this_week', 'last_week', 'this_month', 'last_month'], description: 'The baseline period (e.g. last_week)' },
      period_b: { type: 'string', enum: ['last_7_days', 'last_30_days', 'this_week', 'last_week', 'this_month', 'last_month'], description: 'The comparison period (e.g. this_week)' },
    },
    required: ['period_a', 'period_b'],
  },
};

const SISTEMA = 'Você é o gerente de IA de um restaurante em São Paulo. Responda em português, curto. '
  + 'Use a ferramenta compare_periods sempre que pedirem comparação entre períodos.';

async function sondar(modelo) {
  const ai = getAI();
  const i0 = chamadas.length;
  const out = { modelo };

  // A + B: temperature 0.6 e max_tokens 400 (o par da Olímpia).
  try {
    const r = await ai.messages.create({
      model: modelo, max_tokens: 400, temperature: 0.6,
      system: 'Responda em uma frase curta, em português.',
      messages: [{ role: 'user', content: 'Oi! Vocês abrem domingo?' }],
    });
    out.temperatura = { ok: true, texto: (r.content.find((b) => b.type === 'text') || {}).text || '' };
  } catch (e) { out.temperatura = { ok: false, erro: e.message.slice(0, 300) }; }

  // C: laço de ferramenta como o manager-agent.js faz, max_tokens 1024.
  try {
    const messages = [{ role: 'user', content: 'Como foi esta semana comparada com a semana passada?' }];
    const r1 = await ai.messages.create({ model: modelo, max_tokens: 1024, system: SISTEMA, messages, tools: [COMPARE] });
    const tu = r1.content.find((b) => b.type === 'tool_use');
    out.laco_1 = { stop_reason: r1.stop_reason, chamou: tu ? tu.name : null, input: tu ? tu.input : null };
    if (tu) {
      const resultado = { period_a: { reservations: 31, covers: 88 }, period_b: { reservations: 42, covers: 121 }, change_pct: { reservations: 35.5, covers: 37.5 } };
      const r2 = await ai.messages.create({
        model: modelo, max_tokens: 1024, system: SISTEMA, tools: [COMPARE],
        messages: [
          ...messages,
          { role: 'assistant', content: r1.content },
          { role: 'user', content: [{ type: 'tool_result', tool_use_id: tu.id, content: JSON.stringify(resultado) }] },
        ],
      });
      const t = (r2.content.find((b) => b.type === 'text') || {}).text || '';
      out.laco_2 = { stop_reason: r2.stop_reason, texto: t.slice(0, 300), usa_numeros: /42|35|121|37/.test(t) };
    }
  } catch (e) { out.laco = { ok: false, erro: e.message.slice(0, 300) }; }

  out.chamadas = chamadas.slice(i0).map(({ status, erro, finish_reason, temperature, max_tokens, tem_reasoning, prompt_tokens, completion_tokens, reasoning_tokens, custo }) =>
    ({ status, erro, finish_reason, temperature, max_tokens, tem_reasoning, prompt_tokens, completion_tokens, reasoning_tokens, custo }));
  return out;
}

(async () => {
  const modelos = process.argv.slice(2);
  if (!modelos.length) { console.error('uso: sonda.cjs <slug> [slug...]'); process.exit(1); }
  for (const m of modelos) console.log(JSON.stringify(await sondar(m), null, 2));
  console.log(`gasto total no livro: $${comum.gastoAteAgora().toFixed(4)}`);
})();
