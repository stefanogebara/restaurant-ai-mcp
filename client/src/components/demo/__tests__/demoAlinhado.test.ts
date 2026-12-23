import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';

/**
 * O demo é a primeira tela do produto que um visitante vê, vindo da página
 * inicial. Cada asserção aqui é um desvio que existiu nele de verdade
 * (auditoria de 20/dez/2026).
 */
const ROOT = resolve(__dirname, '../../..');
const read = (file: string) => readFileSync(resolve(ROOT, file), 'utf-8');

describe('demo alinhado ao painel real', () => {
  it('a sidebar do demo é integrada à borda, clara, como a do painel', () => {
    // 23/12/2026: o Stefano trocou a cápsula escura flutuante por uma barra
    // clara, reta e colada à borda. As duas cópias andam juntas.
    for (const file of ['components/demo/DemoSidebar.tsx', 'components/layout/Sidebar.tsx']) {
      const src = read(file);
      expect(src).toContain('border-r border-deep-charcoal/[0.08]');
      expect(src).not.toContain('lg:rounded-[26px]');
      expect(src).not.toContain('lg:top-4 lg:bottom-4 lg:left-4');
      expect(src).not.toContain('bg-deep-charcoal/90');
    }
    expect(read('pages/DemoDashboard.tsx')).not.toMatch(/lg:ml-\[276px\]/);
    expect(read('pages/DemoDashboard.tsx')).not.toMatch(/lg:ml-\[220px\]/);
  });

  it('as análises do demo falam em reais e em português', () => {
    const panel = read('components/demo/DemoAnalyticsPanel.tsx');
    expect(panel).not.toContain('€');
    expect(panel).toContain("pt: 'Prato do dia'");
  });

  it('os avatares dos clientes só usam matizes quentes', () => {
    const list = read('components/dashboard/ReservationsList.tsx');
    expect(list).not.toMatch(/%\s*360/);
  });

  it('os chats rolam só a própria lista, nunca a página', () => {
    for (const file of ['components/demo/DemoAIInsightsBar.tsx', 'components/dashboard/ManagerChatPanel.tsx']) {
      expect(read(file)).not.toContain('.scrollIntoView(');
    }
  });

  it('os objetos do painel do demo são cápsulas, não os cards antigos', () => {
    // 23/12/2026: o demo ainda usava `glass-card` (raio 16) enquanto o painel
    // real e a página inicial já estavam em `.liquid-capsule` (raio 24).
    for (const file of [
      'pages/DemoDashboard.tsx',
      'components/demo/RealRestaurantCard.tsx',
      'components/demo/AIKnowsCard.tsx',
      'components/demo/CapturaPosAha.tsx',
      'components/demo/DemoAIInsightsBar.tsx',
      'components/demo/DemoAnalyticsPanel.tsx',
    ]) {
      const src = read(file);
      expect(src, file).not.toContain('glass-card');
      expect(src, file).not.toMatch(/border-l-4/);
    }
    expect(read('components/demo/TesteAgora.tsx')).toMatch(/<TestarNoMeuWhatsApp[^>]*capsule/s);
  });
});
