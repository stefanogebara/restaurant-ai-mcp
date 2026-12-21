import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';

/**
 * As quatro páginas que sobraram da reforma das páginas públicas (21/12/2026):
 * criar a demo, a demo de voz, a prévia do prospect e a reserva do cliente.
 * Cada asserção trava um desvio que um revisor independente encontrou nelas.
 */

const ROOT = resolve(__dirname, '../..');
const code = (file: string) =>
  readFileSync(resolve(ROOT, file), 'utf-8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '')
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, '');

describe('demo de voz', () => {
  const files = ['pages/LiveAIDemo.tsx', 'pages/VoiceDemoDashboard.tsx', 'components/voice/VoiceOrb.tsx'];

  it.each(files)('%s não usa rose (burgundy disfarçado) para estado', (file) => {
    expect(code(file)).not.toMatch(/\brose-\d{2,3}\b/);
  });

  it('o canvas é escuro e quente, não preto-azulado', () => {
    expect(code('pages/LiveAIDemo.tsx')).not.toMatch(/#0a0a0f/i);
    expect(code('pages/VoiceDemoDashboard.tsx')).not.toMatch(/#111118/i);
  });

  it('o painel não tem moldura de navegador', () => {
    expect(code('pages/VoiceDemoDashboard.tsx')).not.toMatch(/#ff5f57|#febc2e|#28c840|seatable\.one\/dashboard/i);
  });

  it('"confirmada" é esmeralda', () => {
    expect(code('pages/VoiceDemoDashboard.tsx')).toMatch(/bg-emerald-400\/15 text-emerald-300/);
  });

  it('usa a barra do site', () => {
    expect(code('pages/LiveAIDemo.tsx')).toContain('<SiteNav tone="dark"');
  });
});

describe('criar a demo', () => {
  it('usa a barra do site, não uma barra própria', () => {
    const src = code('pages/DemoSetupPage.tsx');
    expect(src).toContain('<SiteNav');
    expect(src).not.toMatch(/<nav\b/);
  });
});

describe('reserva pública', () => {
  const src = code('pages/BookingPage.tsx');

  it('o cartão do restaurante não usa burgundy de fundo nem marca d\'água', () => {
    expect(src).not.toMatch(/from-burgundy/);
    expect(src).not.toMatch(/cuisineEmoji/);
    expect(src).not.toMatch(/text-white\/\[0\.06\]/);
  });

  it('serif sem peso', () => {
    expect(src).not.toMatch(/font-serif[^"'`]*font-(medium|semibold|bold)/);
  });

  it('o horário e o número de pessoas escolhidos não ficam em burgundy (burgundy é ação)', () => {
    expect(code('components/booking/BookingForm.tsx')).not.toMatch(/border-burgundy bg-burgundy\/\[4%\] text-burgundy/);
  });

  it('o que falta para reservar é texto de apoio, não a caixa âmbar', () => {
    expect(code('components/booking/BookingForm.tsx')).not.toMatch(/bg-amber-50 border border-amber-100/);
  });
});

describe('prévia do prospect', () => {
  it.each(['pages/PreviaPage.tsx', 'components/previa/PreviaBlindSpots.tsx'])(
    '%s não usa burgundy em rótulo',
    (file) => {
      expect(code(file)).not.toMatch(/uppercase[^"'`]*text-burgundy/);
    },
  );

  it('o controle deslizante não usa âmbar, vermelho nem burgundy como decoração', () => {
    const css = readFileSync(resolve(ROOT, 'index.css'), 'utf-8');
    const block = css.slice(css.indexOf('.previa-range {'), css.indexOf('.previa-pulse'));
    expect(block).not.toMatch(/#D97706|#EF4444|#9F1239/i);
  });

  it('sem foto do Google, não desenha um bloco de cor no lugar', () => {
    expect(code('pages/PreviaPage.tsx')).not.toMatch(/from-amber-200/);
  });
});
