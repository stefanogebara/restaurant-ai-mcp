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
  it('a sidebar do demo é a cápsula flutuante, como a do painel', () => {
    const demo = read('components/demo/DemoSidebar.tsx');
    expect(demo).toContain('lg:rounded-[26px]');
    expect(demo).toContain('lg:top-4 lg:bottom-4 lg:left-4');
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
});
