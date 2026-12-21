#!/usr/bin/env node
/**
 * Modelos aposentados — cada modelo que o código chama precisa existir na
 * OpenRouter.
 *
 * Por que existe: a OpenRouter aposentou 'anthropic/claude-sonnet-4' e, de
 * 14/10 a 21/12/2026, toda chamada do Manager AI voltou 404 ("no provider
 * serves this model"). O briefing noturno falhou todas as noites e nada
 * avisou: o erro só aparecia no log da Vercel.
 *
 * O que lê: em api/_app (sem testes) e scripts/, o valor padrão de
 * `process.env.X || '<slug>'` e todo `model: '<slug>'` literal. Compara com a
 * lista pública de modelos da OpenRouter (sem chave).
 *
 * Saída 1 quando um modelo usado não está na lista. Se a própria lista não
 * puder ser lida (rede, OpenRouter fora), avisa e sai 0: rede instável não
 * pode deixar o CI vermelho.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const DIRS = ['api/_app', 'scripts'];
const LIST_URL = 'https://openrouter.ai/api/v1/models';

const SLUG = String.raw`['"]([a-z0-9-]+\/[a-z0-9.:_-]+)['"]`;
const PATTERNS = [
  new RegExp(String.raw`process\.env\.[A-Z0-9_]+\s*\|\|\s*` + SLUG, 'g'),
  new RegExp(String.raw`\bmodel\s*:\s*` + SLUG, 'g'),
];

function* walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === '__tests__') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(full);
    else if (/\.(c|m)?js$/.test(entry.name) && !/\.test\./.test(entry.name)) yield full;
  }
}

function findModelUses() {
  const uses = new Map(); // slug -> ['file:line', ...]
  for (const dir of DIRS) {
    const abs = path.join(ROOT, dir);
    if (!fs.existsSync(abs)) continue;
    for (const file of walk(abs)) {
      const src = fs.readFileSync(file, 'utf8');
      for (const re of PATTERNS) {
        re.lastIndex = 0;
        let m;
        while ((m = re.exec(src))) {
          const line = src.slice(0, m.index).split('\n').length;
          const where = `${path.relative(ROOT, file)}:${line}`;
          if (!uses.has(m[1])) uses.set(m[1], []);
          uses.get(m[1]).push(where);
        }
      }
    }
  }
  return uses;
}

async function main() {
  const uses = findModelUses();
  if (uses.size === 0) {
    console.error('Nenhum modelo encontrado — o padrão de busca quebrou?');
    process.exit(1);
  }

  let listed;
  try {
    const res = await fetch(LIST_URL, { signal: AbortSignal.timeout(20000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const body = await res.json();
    listed = new Set((body.data || []).map((m) => m.id));
    if (listed.size === 0) throw new Error('lista vazia');
  } catch (err) {
    console.warn(`::warning::Não consegui ler a lista da OpenRouter (${err.message}). Checagem pulada.`);
    process.exit(0);
  }

  const missing = [...uses.entries()].filter(([slug]) => !listed.has(slug));
  for (const [slug, where] of uses) {
    console.log(`${listed.has(slug) ? 'ok     ' : 'FALTA  '} ${slug}  (${where.join(', ')})`);
  }
  if (missing.length) {
    console.error(`\n${missing.length} modelo(s) não existem mais na OpenRouter. Troque pelo sucessor e rode de novo.`);
    process.exit(1);
  }
  console.log(`\n${uses.size} modelo(s) conferidos, todos na OpenRouter.`);
}

main();
