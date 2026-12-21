import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import SiteNav from '../SiteNav';
import Wordmark from '../Wordmark';

function renderAt(path: string, ui: React.ReactNode) {
  return render(<MemoryRouter initialEntries={[path]}>{ui}</MemoryRouter>);
}

describe('SiteNav', () => {
  it('leva às quatro portas do site, com a ação principal em burgundy', () => {
    renderAt('/precos', <SiteNav />);
    const nav = screen.getByRole('navigation');
    const hrefs = [...nav.querySelectorAll('a')].map((a) => a.getAttribute('href'));
    expect(hrefs).toEqual(['/', '/#produto', '/precos', '/login', '/demo/setup']);
    expect(nav.querySelector('a[href="/demo/setup"]')?.className).toContain('bg-burgundy');
  });

  it('na página inicial o "Produto" é uma âncora da própria página', () => {
    renderAt('/', <SiteNav tone="dark" lng="pt-BR" />);
    expect(screen.getByRole('navigation').querySelector('a[href="#produto"]')).not.toBeNull();
  });

  it('na página de criar a demo não repete o botão que leva a ela mesma', () => {
    renderAt('/demo/setup', <SiteNav />);
    expect(screen.getByRole('navigation').querySelector('a[href="/demo/setup"]')).toBeNull();
  });

  it('só mostra o seletor de idioma quando a página tem as três línguas', () => {
    const { unmount } = renderAt('/', <SiteNav />);
    expect(screen.queryByRole('button')).toBeNull();
    unmount();
    renderAt('/precos', <SiteNav showLanguage />);
    expect(screen.getByRole('button')).toBeTruthy();
  });
});

describe('Wordmark', () => {
  it('é a marca da plataforma: serif, com o ponto em burgundy', () => {
    const { container } = render(<Wordmark />);
    const mark = container.firstElementChild as HTMLElement;
    expect(mark.textContent).toBe('seatable.');
    expect(mark.className).toContain('font-serif');
    expect(mark.querySelector('span')?.className).toContain('text-burgundy');
  });
});
