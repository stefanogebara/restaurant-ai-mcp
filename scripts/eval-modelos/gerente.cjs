#!/usr/bin/env node
'use strict';

/**
 * O Gerente IA (runManagerAgent) na bateria de scripts/eval-gerente, para
 * decidir AI_MODEL. Roda o código de produção inteiro, com três isolamentos
 * que o run.mjs original não tem:
 *
 * - Histórico vazio em todo caso. runManagerAgent lê e grava a conversa: no
 *   run.mjs cada caso via os anteriores, e o 2º modelo via o 1º.
 * - Nenhuma escrita sai (turno, memória, increment_usage, ai_spend): o
 *   _comum.cjs responde toda escrita com sucesso falso.
 * - Plano 'scale' simulado na leitura de subscriptions, para a cota não
 *   barrar o restaurante de teste (que não tem assinatura).
 *
 * E corrige um furo do run.mjs: ele pedia `buildRestaurantSnapshot`, que não
 * existe, e a checagem de números inventados ficava sempre DESLIGADA. Aqui o
 * snapshot vem de getRestaurantSnapshot, o mesmo que o agente lê.
 *
 *   EVAL_TETO_USD=5 node scripts/eval-modelos/gerente.cjs --modelo anthropic/claude-sonnet-4.6 \
 *     --restaurante 0761e937-6eec-44be-b1d7-34b4209c7f30
 */

const fs = require('fs');
const path = require('path');
const comum = require('./_comum.cjs');

const args = process.argv.slice(2);
const arg = (n, d) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : d; };
const MODELO = arg('modelo');
const RESTAURANTE = arg('restaurante');
const SO = arg('caso', null);
if (!MODELO || !RESTAURANTE) { console.error('uso: gerente.cjs --modelo <slug> --restaurante <uuid> [--caso id]'); process.exit(1); }

comum.carregarEnv();
process.env.AI_MODEL = MODELO; // lido quando o ai-client carrega

const { chamadas } = comum.instalar({
  rotulo: `gerente:${MODELO}`,
  leituraFalsa(url) {
    if (url.pathname.endsWith('/rest/v1/manager_conversations')) return comum.respostaFalsa([]);
    if (url.pathname.endsWith('/rest/v1/subscriptions')) {
      return comum.respostaFalsa([{ plan_name: 'scale', status: 'active' }]);
    }
    return null;
  },
});
for (const k of ['OPENROUTER_API_KEY', 'SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY']) {
  if (!process.env[k]) { console.error(`falta ${k} em .env.local`); process.exit(1); }
}

const { CASOS } = require('../eval-gerente/casos.js');
const { extrairBlocos, numerosDoContexto } = require('../eval-gerente/analise.js');

(async () => {
  const { runManagerAgent } = require('../../api/_app/_lib/manager-agent');
  const { getRestaurantSnapshot } = require('../../api/_app/_services/restaurantSnapshot');
  const { AI_MODEL } = require('../../api/_app/_lib/ai-client');
  if (AI_MODEL !== MODELO) throw new Error(`AI_MODEL=${AI_MODEL}, esperado ${MODELO}`);

  let contexto = { numeros: [] };
  try {
    const snap = await getRestaurantSnapshot(RESTAURANTE);
    contexto = { snapshot: snap, numeros: [...numerosDoContexto(snap)] };
    console.log(`modelo ${MODELO} · snapshot com ${contexto.numeros.length} números · teto $${process.env.EVAL_TETO_USD}`);
  } catch (e) {
    console.warn(`snapshot indisponível (${e.message}): checagem de ancoragem desligada`);
  }

  const casos = SO ? CASOS.filter((c) => c.id === SO) : CASOS;
  const resultados = [];
  for (const caso of casos) {
    const i0 = chamadas.length;
    const t0 = Date.now();
    let texto = '', erro = null;
    try {
      texto = await runManagerAgent(RESTAURANTE, caso.pergunta, 'app', { skipQuota: true });
      if (typeof texto !== 'string') texto = JSON.stringify(texto);
    } catch (e) { erro = e.message; }
    const blocos = extrairBlocos(texto);
    const falhas = erro ? [`o agente lançou: ${erro}`] : caso.checa.flatMap((fn) => fn({ texto, blocos, caso, contexto }));
    // Só as chamadas do PRÓPRIO modelo (a extração de fatos roda no FAST).
    const regs = comum.desde(i0);
    resultados.push({
      id: caso.id, grupo: caso.grupo, pergunta: caso.pergunta, olhar: caso.olhar,
      ok: falhas.length === 0, falhas, texto, ms: Date.now() - t0,
      chamadas: regs.map(({ modelo, status, erro: e, finish_reason, tool_calls, tem_reasoning, prompt_tokens, completion_tokens, reasoning_tokens, custo }) =>
        ({ modelo, status, erro: e, finish_reason, tool_calls, tem_reasoning, prompt_tokens, completion_tokens, reasoning_tokens, custo })),
    });
    console.log(`${falhas.length ? '✗' : '✓'} ${caso.id}${falhas.length ? ' · ' + falhas.join(' | ') : ''}`);
  }

  const doModelo = resultados.flatMap((r) => r.chamadas).filter((c) => c.modelo === MODELO);
  const soma = (k) => doModelo.reduce((s, c) => s + (Number(c[k]) || 0), 0);
  const custoTotal = resultados.flatMap((r) => r.chamadas).reduce((s, c) => s + (c.custo || 0), 0);
  console.log(`\n${resultados.filter((r) => r.ok).length}/${resultados.length} passaram · chamadas do modelo: ${doModelo.length} `
    + `· erros HTTP ${doModelo.filter((c) => c.status !== 200).length} · cortadas ${doModelo.filter((c) => c.finish_reason === 'length').length} `
    + `· ferramenta usada ${doModelo.filter((c) => (c.tool_calls || []).includes('compare_periods')).length}x`);
  console.log(`tokens do modelo: entrada ${soma('prompt_tokens')} · saída ${soma('completion_tokens')} (raciocínio ${soma('reasoning_tokens')})`
    + ` · custo do modelo $${soma('custo').toFixed(4)} · desta rodada $${custoTotal.toFixed(4)} · livro $${comum.gastoAteAgora().toFixed(4)}`);

  const out = arg('out', path.join(process.env.TMPDIR || '/tmp', `gerente-${MODELO.replace(/\W+/g, '_')}.json`));
  fs.writeFileSync(out, JSON.stringify({ modelo: MODELO, restaurante: RESTAURANTE, quando: new Date().toISOString(), resultados }, null, 2));
  console.log(`detalhe: ${out}`);
})().catch((e) => { console.error(e); process.exit(1); });
