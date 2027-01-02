/**
 * A página "Hoje" fala com uma voz só (01/01/2027).
 *
 * Medida em produção antes do conserto: 20 estilos de texto, o título da página
 * na fonte do texto (todas as outras páginas usam a Coconat), a data em mono e
 * quatro desenhos diferentes de título de bloco. A causa de fundo era uma regra
 * `.dashboard h1…h4` que pesava mais que as classes do próprio título.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect } from 'vitest';
import { SECTION_TITLE, CAPTION } from '../../components/dashboard/typeTokens';

const SRC = join(__dirname, '..', '..');
const ler = (rel: string) => readFileSync(join(SRC, rel), 'utf8');

// Os blocos que aparecem na página "Hoje".
const BLOCOS = [
  'components/dashboard/ReservationsList.tsx',
  'components/dashboard/TableLayoutPanel.tsx',
  'components/dashboard/ActivePartiesPanel.tsx',
  'components/dashboard/ManagerNotesPanel.tsx',
  'components/dashboard/StaffingForecastWidget.tsx',
  'components/dashboard/RevenueStatsWidget.tsx',
  'components/dashboard/RevenueByPartySizeWidget.tsx',
  'components/dashboard/ProactiveCommsPanel.tsx',
  'components/dashboard/CancelledReservationDeposits.tsx',
  'components/dashboard/NoShowReservationDeposits.tsx',
  'components/dashboard/TableTimeline.tsx',
  'components/host/WaitlistPanel.tsx',
];

describe('página Hoje: uma voz só', () => {
  it('nenhuma regra de CSS tira a Coconat do título da página', () => {
    const css = ler('index.css');
    expect(css).not.toMatch(/\.dashboard\s+h1/);
    // A regra dos títulos de bloco pesa como um elemento só: as classes vencem.
    expect(css).toContain(':where(.dashboard) :is(h2, h3, h4):where(:not(.font-serif))');
  });

  it('o título da página é o único título em Coconat; a data não usa mono', () => {
    const pagina = ler('pages/Dashboard.tsx');
    expect(pagina).toMatch(/<h1 className="font-serif /);
    expect(pagina).not.toContain('font-mono');
  });

  it('todo bloco nomeia a si mesmo com o mesmo título de seção', () => {
    for (const rel of BLOCOS) {
      expect(ler(rel), rel).toMatch(/SECTION_TITLE(_BASE)?\b/);
    }
  });

  it('nenhum bloco escreve à mão um título em caixa alta com outro espaçamento', () => {
    const solto = /uppercase[^"'`\n]*tracking-\[0\.(?:1|10|2|20)em\]|tracking-\[0\.(?:1|10|2|20)em\][^"'`\n]*uppercase|uppercase tracking-widest/;
    for (const rel of [...BLOCOS, 'pages/Dashboard.tsx']) {
      const achado = ler(rel).split('\n').find((linha) => solto.test(linha) && !linha.includes('font-mono'));
      expect(achado, rel).toBeUndefined();
    }
  });

  it('o texto usa os pesos 400 e 500; o 600 fica só no título de seção', () => {
    const PESO = /(?<![\w:-])(?:[a-z0-9]+:)*font-(?:semibold|bold|extrabold|black)(?![\w-])/;
    for (const rel of BLOCOS.slice(0, 8).concat('components/host/WaitlistPanel.tsx')) {
      const achado = ler(rel).split('\n').find((linha) => PESO.test(linha));
      expect(achado, rel).toBeUndefined();
    }
    expect(SECTION_TITLE).toContain('font-semibold');
    expect(CAPTION).not.toMatch(/font-(medium|semibold|bold)/);
  });

  it('os dois rótulos pedem a fonte do texto e o mesmo tamanho', () => {
    for (const token of [SECTION_TITLE, CAPTION]) {
      expect(token).toContain('font-sans');
      expect(token).toContain('text-[12px]');
      expect(token).toContain('uppercase');
    }
  });
});
