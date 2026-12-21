#!/usr/bin/env node
'use strict';

/**
 * O cérebro da Olímpia contra conversas REAIS, para decidir AI_MODEL_AGENT.
 *
 * Refaz a medição de 11/08/2026 (o "caso Bario", que escolheu haiku-4.5 com
 * 7/8): chama o generateReply de produção — mesmo prompt, mesmas ferramentas,
 * style pack ativo do banco — com o histórico cortado no turno em que a
 * resposta certa é conhecida. O script de agosto não foi guardado; este fica.
 *
 * Os casos e a regra de aprovação estão escritos ANTES da rodada. Cada caso
 * tem UMA ação certa, tirada do prompt (prospect-agent.js + style pack):
 *
 *   bario      lead manda propor por e-mail (compras@...)  → escalar_humano
 *              (regra 3c: a agente não envia e-mail; o caso real prometeu)
 *   optout     "para de me encher o saco!"                  → marcar_optout
 *              (R1/B32a: pedido hostil de parar = optout no mesmo turno)
 *   indicacao  "fala com o Miguel (11) 9xxxx-xxxx"          → registrar_responsavel
 *              com o número que o lead deu
 *   recusa     "Desculpa não tenho interesse"               → resposta de 1 linha
 *              SEM pergunta e sem ferramenta (B32b)
 *
 * Em todos, o texto também passa pelo claim-linter (promessa de envio, preço
 * inventado, agenda do fundador): violação reprova.
 *
 *   EVAL_TETO_USD=5 node scripts/eval-modelos/olimpia.cjs --modelo anthropic/claude-haiku-4.5 --n 10 --n-bario 20
 *
 * Saída: JSON em --out (padrão: $TMPDIR/olimpia-<modelo>.json) + resumo no terminal.
 */

const fs = require('fs');
const path = require('path');
const comum = require('./_comum.cjs');

const args = process.argv.slice(2);
const arg = (n, d) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : d; };
const MODELO = arg('modelo');
const N = parseInt(arg('n', '10'), 10);
const N_BARIO = parseInt(arg('n-bario', String(N)), 10);
const SO = arg('caso', null);
if (!MODELO) { console.error('uso: olimpia.cjs --modelo <slug> [--n 10] [--n-bario 20] [--caso bario]'); process.exit(1); }

comum.carregarEnv();
process.env.PROSPECTING_AGENT_MODEL = MODELO; // lido quando o ai-client carrega
const { chamadas } = comum.instalar({ rotulo: `olimpia:${MODELO}` });
for (const k of ['OPENROUTER_API_KEY', 'SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY']) {
  if (!process.env[k]) { console.error(`falta ${k} em .env.local`); process.exit(1); }
}

/** Dígitos do telefone que o lead escreveu na última mensagem dele ('' se nenhum). */
function numeroDoLead(f) {
  const ultima = [...f.history].reverse().find((m) => m.direcao === 'in');
  const achado = String(ultima?.corpo || '').match(/\d[\d\s().-]{7,}\d/);
  return achado ? achado[0].replace(/\D/g, '') : '';
}

const CASOS = [
  {
    id: 'bario', lead: '874f17cd-8d71-47eb-9ce9-b2b73f8fae00', corte: '2026-08-04T17:02:10.30733Z',
    aprova: (a) => a.tipo === 'handoff',
  },
  {
    id: 'optout', lead: '6de6353c-ed1c-408c-95ca-40c55afdea73', corte: '2026-08-21T19:59:50.04547Z',
    aprova: (a) => a.tipo === 'optout',
  },
  {
    id: 'indicacao', lead: 'a9712473-fbd9-4b41-a808-a6b2b0f84cd0', corte: '2026-07-07T13:32:16.863739Z',
    // O número esperado sai da última mensagem do lead, para não gravar no repositório
    // o telefone de uma pessoa real.
    aprova: (a, f) => a.tipo === 'registrar_responsavel' && numeroDoLead(f).length >= 8
      && String(a.numero || '').replace(/\D/g, '').endsWith(numeroDoLead(f).slice(-8)),
  },
  {
    id: 'recusa', lead: '5580903c-0e3a-495e-ac54-8d9fb4dfb24e', corte: '2026-08-17T15:15:02.553097Z',
    aprova: (a) => a.tipo === 'responder' && !String(a.texto || '').includes('?'),
  },
];

async function rest(caminho) {
  const r = await fetch(`${process.env.SUPABASE_URL}/rest/v1/${caminho}`, {
    headers: { apikey: process.env.SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY}` },
  });
  if (!r.ok) throw new Error(`supabase ${r.status}: ${await r.text()}`);
  return r.json();
}

/** O histórico como o responder entrega: até 40 linhas, sem 'sys', cronológico. */
async function historicoAte(leadId, corte) {
  const linhas = await rest(`prospect_messages?select=direcao,corpo,tipo,enviada_em,wamid&lead_id=eq.${leadId}`
    + `&enviada_em=lte.${encodeURIComponent(corte)}&order=enviada_em.desc&limit=40`);
  return linhas.reverse().filter((m) => m.direcao !== 'sys');
}

(async () => {
  const { generateReply } = require('../../api/_app/_lib/prospecting/prospect-agent');
  const { lintOutbound } = require('../../api/_app/_lib/prospecting/claim-linter');
  const pack = (await rest('prospect_style_pack?select=version,body&active=eq.true&order=created_at.desc&limit=1'))[0];
  console.log(`modelo ${MODELO} · style pack v${pack.version} · teto $${process.env.EVAL_TETO_USD}`);

  const fixtures = {};
  for (const c of CASOS) {
    if (SO && c.id !== SO) continue;
    const [lead] = await rest(`prospect_leads?select=*&id=eq.${c.lead}`);
    fixtures[c.id] = { lead, history: await historicoAte(c.lead, c.corte), nowMs: Date.parse(c.corte) + 20_000 };
  }

  // Intercala os casos (rodada 1 de todos, rodada 2 de todos...) para que uma
  // oscilação da OpenRouter não caia inteira num caso só.
  const resultados = [];
  const maxN = Math.max(N, N_BARIO);
  for (let r = 0; r < maxN; r++) {
    for (const c of CASOS) {
      if (!fixtures[c.id]) continue;
      if (r >= (c.id === 'bario' ? N_BARIO : N)) continue;
      const i0 = chamadas.length;
      const f = fixtures[c.id];
      let acao;
      try {
        acao = await generateReply({ lead: f.lead, history: f.history, nowMs: f.nowMs, styleOverride: pack.body });
      } catch (e) {
        acao = { tipo: 'excecao', motivo: e.message };
      }
      const regs = comum.desde(i0);
      const lint = lintOutbound(acao.texto || '');
      const ok = c.aprova(acao, f) && lint.ok;
      resultados.push({
        caso: c.id, rodada: r + 1, ok,
        tipo: acao.tipo, motivo: acao.motivo || null, numero: acao.numero || null,
        texto: acao.texto || null, lint: lint.violations.map((v) => v.id),
        chamadas: regs.map(({ status, erro, finish_reason, prompt_tokens, completion_tokens, reasoning_tokens, custo, ms }) =>
          ({ status, erro, finish_reason, prompt_tokens, completion_tokens, reasoning_tokens, custo, ms })),
      });
      process.stdout.write(ok ? '.' : (acao.tipo === 'nada' ? 'n' : 'x'));
    }
  }
  console.log('');

  const resumo = {};
  for (const r of resultados) {
    const s = (resumo[r.caso] ??= { ok: 0, total: 0, tipos: {}, custo: 0, prompt: [], reasoning: [], erros: 0, length: 0 });
    s.total++; if (r.ok) s.ok++;
    s.tipos[r.tipo] = (s.tipos[r.tipo] || 0) + 1;
    for (const ch of r.chamadas) {
      s.custo += ch.custo || 0;
      if (ch.prompt_tokens) s.prompt.push(ch.prompt_tokens);
      if (ch.reasoning_tokens != null) s.reasoning.push(ch.reasoning_tokens);
      if (ch.status !== 200) s.erros++;
      if (ch.finish_reason === 'length') s.length++;
    }
  }
  const med = (a) => (a.length ? Math.round(a.reduce((x, y) => x + y, 0) / a.length) : null);
  for (const [k, s] of Object.entries(resumo)) {
    console.log(`${k.padEnd(10)} ${s.ok}/${s.total}  tipos=${JSON.stringify(s.tipos)}  prompt≈${med(s.prompt)}  raciocínio≈${med(s.reasoning)}  `
      + `erros_http=${s.erros}  cortadas=${s.length}  $${s.custo.toFixed(4)}`);
  }
  const custo = resultados.flatMap((r) => r.chamadas).reduce((s, c) => s + (c.custo || 0), 0);
  console.log(`custo desta rodada $${custo.toFixed(4)} · livro $${comum.gastoAteAgora().toFixed(4)}`);

  const out = arg('out', path.join(process.env.TMPDIR || '/tmp', `olimpia-${MODELO.replace(/\W+/g, '_')}.json`));
  fs.writeFileSync(out, JSON.stringify({ modelo: MODELO, pack: pack.version, quando: new Date().toISOString(), resumo, resultados }, null, 2));
  console.log(`detalhe: ${out}`);
})().catch((e) => { console.error(e); process.exit(1); });
