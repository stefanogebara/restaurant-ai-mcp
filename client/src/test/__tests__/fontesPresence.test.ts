/**
 * As fontes da Presence (21/12/2026): Coconat nos títulos, Helvetica Neue com
 * Geist no texto, Geist Mono no código. Toda fonte passa pelas três variáveis
 * do index.css. Este guarda falha se um nome de fonte antigo ou solto voltar a
 * qualquer arquivo do cliente, inclusive nas telas que não dá para abrir sem
 * login (painel, onboarding, configurações).
 */
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, it, expect } from 'vitest';

const CLIENT = join(__dirname, '..', '..', '..');
const SRC = join(CLIENT, 'src');

function arquivos(dir: string, acc: string[] = []): string[] {
  for (const nome of readdirSync(dir)) {
    const p = join(dir, nome);
    if (statSync(p).isDirectory()) {
      if (nome === '__tests__' || nome === 'node_modules' || nome === 'vendor') continue;
      arquivos(p, acc);
    } else if (/\.(tsx?|css)$/.test(nome) && !/\.test\./.test(nome)) {
      acc.push(p);
    }
  }
  return acc;
}

const ANTIGAS = /Instrument Serif|Instrument Sans|DM Sans|DM_Sans|JetBrains|Playfair|Palatino|font-\[Inter\]|['"]Inter['"]|\bInter,/;

describe('fontes da Presence', () => {
  it('nenhum arquivo do cliente usa uma fonte antiga', () => {
    const achados = arquivos(SRC)
      .filter((p) => !p.includes(`${join('src', 'test')}`))
      .flatMap((p) =>
        readFileSync(p, 'utf8')
          .split('\n')
          .map((linha, i) => ({ linha, i }))
          .filter(({ linha }) => ANTIGAS.test(linha))
          .map(({ linha, i }) => `${relative(CLIENT, p)}:${i + 1}: ${linha.trim().slice(0, 120)}`),
      );
    expect(achados).toEqual([]);
  });

  it('o index.css define as três variáveis e o tailwind só aponta para elas', () => {
    const css = readFileSync(join(SRC, 'index.css'), 'utf8');
    expect(css).toMatch(/--font-display:\s*'Coconat'/);
    expect(css).toMatch(/--font-body:\s*'Helvetica Neue', 'Geist'/);
    expect(css).toMatch(/--font-mono:\s*'Geist Mono'/);
    const tw = readFileSync(join(CLIENT, 'tailwind.config.js'), 'utf8');
    expect(tw).toMatch(/sans: \['var\(--font-body\)'\]/);
    expect(tw).toMatch(/serif: \['var\(--font-display\)'\]/);
    expect(tw).toMatch(/mono: \['var\(--font-mono\)'\]/);
  });

  it('as fontes são servidas daqui, sem Google Fonts', () => {
    const html = readFileSync(join(CLIENT, 'index.html'), 'utf8');
    expect(html).toContain('/fonts/coconat.css');
    expect(html).toContain('/fonts/geist.css');
    expect(html).not.toContain('fonts.googleapis.com');
    expect(existsSync(join(CLIENT, 'public', 'fonts', 'coconat-regular.woff2'))).toBe(true);
    expect(existsSync(join(CLIENT, 'public', 'fonts', 'Coconat-OFL.txt'))).toBe(true);
  });

  it('a Coconat tem os três cortes da Presence: Regular, Demi e Bold', () => {
    const coconat = readFileSync(join(CLIENT, 'public', 'fonts', 'coconat.css'), 'utf8');
    const pesos = [...coconat.matchAll(/font-weight:\s*(\d+)/g)].map((m) => m[1]);
    expect(pesos).toEqual(['400', '500', '700']);
    for (const f of ['coconat-regular', 'coconat-demi', 'coconat-bold']) {
      expect(existsSync(join(CLIENT, 'public', 'fonts', `${f}.woff2`))).toBe(true);
    }
  });

  it('nenhum título em Coconat leva classe de peso: todos ficam no 400', () => {
    // A página de mesas põe os títulos em .dashboard, que usa a fonte do texto:
    // ali o peso é do texto, não da Coconat, e pode ficar.
    const CORPO = new Set(['pages/TableConfigPage.tsx', 'components/host/TableAdjacencyModal.tsx']);
    const PESO = /(?<![\w:-])(?:[a-z0-9]+:)*font-(?:medium|semibold|bold|extrabold|black)(?![\w-])/;
    const achados: string[] = [];
    for (const p of arquivos(SRC).filter((f) => f.endsWith('.tsx'))) {
      const rel = relative(SRC, p);
      if (CORPO.has(rel)) continue;
      const linhas = readFileSync(p, 'utf8').split('\n');
      let emTitulo = false;
      linhas.forEach((linha, i) => {
        const abre = /<h[1-6]\b/.exec(linha);
        if (abre) emTitulo = true;
        const literais = linha.match(/"[^"\n]*"|'[^'\n]*'|`[^`\n]*`/g) ?? [];
        for (const lit of literais) {
          if (lit.includes('font-sans')) continue;
          if ((emTitulo || lit.includes('font-serif')) && PESO.test(lit)) achados.push(`${rel}:${i + 1}: ${lit.slice(0, 100)}`);
        }
        if (emTitulo && /(?<!=)>/.test(abre ? linha.slice(abre.index + 3) : linha)) emTitulo = false;
      });
    }
    expect(achados).toEqual([]);
  });
});
