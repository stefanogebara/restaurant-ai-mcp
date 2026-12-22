'use strict';

/**
 * Base comum das medições de troca de modelo (eval-modelos).
 *
 * Três garantias, porque estes scripts rodam com chaves de PRODUÇÃO:
 *
 * 1. Teto de gasto. Cada resposta da OpenRouter traz `usage.cost` (o que eles
 *    cobraram de verdade). O total vai para um livro-caixa em disco, comum a
 *    todos os processos; passou do teto (EVAL_TETO_USD), a próxima chamada
 *    lança antes de sair. Nenhuma rodada esquecida estoura o orçamento.
 *
 * 2. Banco só-leitura. Toda escrita no Supabase (POST/PATCH/PUT/DELETE fora
 *    de RPC de leitura) é respondida aqui mesmo com sucesso falso, sem sair
 *    da máquina. Assim o código de produção roda inteiro (mesmo prompt, mesmo
 *    laço de ferramenta) sem gravar turno, memória, uso cobrável nem linha em
 *    ai_spend.
 *
 * 3. Nada é engolido. O generateReply da Olímpia transforma erro de API em
 *    'nada', o que leria como "o modelo escolheu calar". O registro de cada
 *    chamada (status HTTP, finish_reason, tokens de raciocínio) fica ao lado
 *    do resultado.
 */

const fs = require('fs');
const path = require('path');

const RAIZ = path.resolve(__dirname, '..', '..');
const LIVRO = process.env.EVAL_LIVRO
  || path.join(process.env.TMPDIR || '/tmp', 'eval-modelos-livro.jsonl');
const TETO = Number(process.env.EVAL_TETO_USD || '0');

function carregarEnv() {
  const arq = path.join(RAIZ, '.env.local');
  if (!fs.existsSync(arq)) return;
  for (const linha of fs.readFileSync(arq, 'utf8').split(/\r?\n/)) {
    const m = linha.match(/^([A-Z0-9_]+)=(.*)$/);
    if (!m) continue;
    const v = m[2].trim().replace(/^["']|["']$/g, '');
    if (v && !(m[1] in process.env)) process.env[m[1]] = v;
  }
  // O contador de orçamento da Olímpia é um Redis compartilhado com a agente
  // ao vivo. Sem Upstash ele cai na memória do processo: a medição não come
  // a cota horária de produção.
  delete process.env.UPSTASH_REDIS_REST_URL;
  delete process.env.UPSTASH_REDIS_REST_TOKEN;
  delete process.env.KV_REST_API_URL;
  delete process.env.KV_REST_API_TOKEN;
}

function gastoAteAgora() {
  if (!fs.existsSync(LIVRO)) return 0;
  return fs.readFileSync(LIVRO, 'utf8').split('\n').filter(Boolean)
    .reduce((s, l) => { try { return s + (Number(JSON.parse(l).custo) || 0); } catch { return s; } }, 0);
}

const chamadas = []; // registro desta execução

/** RPCs que só leem. Toda outra RPC é tratada como escrita e não sai daqui. */
const RPCS_DE_LEITURA = new Set(['match_manager_memories']);

function respostaFalsa(corpo, status = 200) {
  return new Response(JSON.stringify(corpo), {
    status,
    headers: { 'content-type': 'application/json', 'content-range': '0-0/0' },
  });
}

/**
 * @param {object} op
 * @param {string} op.rotulo  - nome da medição, vai para o livro-caixa
 * @param {(url: URL, init: object) => Response|null} [op.leituraFalsa]
 *        devolve uma resposta pronta para uma leitura que deve ser isolada
 *        (ex.: histórico do gerente vazio), ou null para ir ao banco de verdade.
 */
function instalar({ rotulo, leituraFalsa } = {}) {
  if (!(TETO > 0)) throw new Error('Defina EVAL_TETO_USD (o teto de gasto aprovado).');
  const fetchReal = globalThis.fetch;
  const supa = process.env.SUPABASE_URL ? new URL(process.env.SUPABASE_URL).host : null;

  globalThis.fetch = async function fetchVigiado(entrada, init = {}) {
    const url = new URL(typeof entrada === 'string' ? entrada : entrada.url || String(entrada));
    const metodo = String(init.method || 'GET').toUpperCase();

    // ── Supabase: só leitura ──────────────────────────────────────────────
    if (supa && url.host === supa) {
      // RPC é POST, mas só as de LEITURA passam (lista fechada). Qualquer
      // outra — increment_usage, claim_* — é escrita e recebe sucesso falso.
      const rpc = (url.pathname.match(/\/rest\/v1\/rpc\/([\w]+)/) || [])[1];
      const rpcDeLeitura = rpc && RPCS_DE_LEITURA.has(rpc);
      if (metodo !== 'GET' && metodo !== 'HEAD' && !rpcDeLeitura) {
        return respostaFalsa(metodo === 'POST' ? [] : null, metodo === 'POST' ? 201 : 200);
      }
      if (leituraFalsa) {
        const r = leituraFalsa(url, init);
        if (r) return r;
      }
      return fetchReal(entrada, init);
    }

    // ── OpenRouter: teto + registro ───────────────────────────────────────
    if (url.host === 'openrouter.ai' && url.pathname.endsWith('/chat/completions')) {
      const gasto = gastoAteAgora();
      if (gasto >= TETO) {
        throw new Error(`TETO ATINGIDO: $${gasto.toFixed(4)} de $${TETO} — nenhuma chamada nova sai.`);
      }
      let pedido = {};
      try { pedido = JSON.parse(init.body); } catch { /* corpo não-JSON */ }
      // EVAL_CORPO_EXTRA: campos JSON somados ao pedido (ex.: '{"reasoning":{"effort":"low"}}'
      // ou '{"max_tokens":2000}'), para medir a configuração que uma troca de modelo
      // levaria ao ai-client antes de mexer nele.
      if (process.env.EVAL_CORPO_EXTRA) {
        pedido = { ...pedido, ...JSON.parse(process.env.EVAL_CORPO_EXTRA) };
        init = { ...init, body: JSON.stringify(pedido) };
      }
      const t0 = Date.now();
      const resp = await fetchReal(entrada, init);
      const bruto = await resp.clone().text();
      let dados = null;
      try { dados = JSON.parse(bruto); } catch { /* erro em texto */ }
      const u = dados?.usage || {};
      const custo = Number(u.cost ?? 0) || 0;
      const reg = {
        rotulo,
        quando: new Date().toISOString(),
        modelo: pedido.model,
        temperature: pedido.temperature,
        max_tokens: pedido.max_tokens,
        status: resp.status,
        erro: resp.ok ? null : bruto.slice(0, 400),
        finish_reason: dados?.choices?.[0]?.finish_reason ?? null,
        tem_texto: Boolean(dados?.choices?.[0]?.message?.content),
        tool_calls: (dados?.choices?.[0]?.message?.tool_calls || []).map((t) => t.function?.name),
        tem_reasoning: Boolean(dados?.choices?.[0]?.message?.reasoning
          || (dados?.choices?.[0]?.message?.reasoning_details || []).length),
        prompt_tokens: u.prompt_tokens ?? null,
        completion_tokens: u.completion_tokens ?? null,
        reasoning_tokens: u.completion_tokens_details?.reasoning_tokens ?? null,
        custo,
        extra: process.env.EVAL_CORPO_EXTRA || null,
        ms: Date.now() - t0,
      };
      chamadas.push(reg);
      fs.appendFileSync(LIVRO, JSON.stringify(reg) + '\n');
      return resp;
    }

    return fetchReal(entrada, init);
  };

  return { chamadas, gastoAteAgora, LIVRO, TETO };
}

/** Recorte de chamadas a partir de um índice — o que UMA execução gerou. */
function desde(i) { return chamadas.slice(i); }

module.exports = { RAIZ, carregarEnv, instalar, desde, chamadas, gastoAteAgora, respostaFalsa };
