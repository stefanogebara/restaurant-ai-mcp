import { describe, it, expect, vi, beforeAll } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

// jsdom has no IntersectionObserver, WebGL or media playback.
beforeAll(() => {
  globalThis.IntersectionObserver = class IntersectionObserver {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    constructor(_cb: IntersectionObserverCallback) {}
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof globalThis.IntersectionObserver;
  window.matchMedia = window.matchMedia || ((query: string) => ({
    matches: false, media: query, onchange: null,
    addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
  window.HTMLMediaElement.prototype.play = () => Promise.resolve();
  window.HTMLMediaElement.prototype.pause = () => {};
});

vi.mock('../../vendor/liquid-glass/glass-layer', () => ({
  GlassLayer: () => null,
  GlassStyles: () => null,
}));
vi.mock('border-beam', () => ({ BorderBeam: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));
vi.mock('thinking-orbs', () => ({ ThinkingOrb: () => null }));
vi.mock('voice-glow', () => ({ VoiceBeam: ({ children }: { children?: React.ReactNode }) => <div>{children}</div> }));

import LandingGlass from '../glass/LandingGlass';

function renderPage() {
  return render(<MemoryRouter><LandingGlass /></MemoryRouter>);
}

describe('LandingGlass (home page)', () => {
  it('shows one headline that says what the product does', () => {
    renderPage();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Nenhuma reserva sem resposta.');
  });

  it('sends the main action to the demo setup', () => {
    renderPage();
    const cta = screen.getByRole('link', { name: /Ver com o meu restaurante/ });
    expect(cta).toHaveAttribute('href', '/demo/setup');
  });

  it('tells the night in four hour-stamped chapters', () => {
    const { container } = renderPage();
    const hours = Array.from(container.querySelectorAll('[data-hour]')).map((el) => el.getAttribute('data-hour'));
    expect(hours).toEqual(['18h12', '20h05', '20h32', '08h00']);
  });

  it('keeps pricing, sign-in and legal links reachable', () => {
    renderPage();
    expect(screen.getAllByRole('link', { name: 'Planos' })[0]).toHaveAttribute('href', '/precos');
    expect(screen.getAllByRole('link', { name: 'Entrar' })[0]).toHaveAttribute('href', '/login');
    expect(screen.getByRole('link', { name: 'Privacidade' })).toHaveAttribute('href', '/privacy');
  });

  it('uses no emoji in place of icons', () => {
    const { container } = renderPage();
    expect(container.textContent).not.toMatch(/\p{Emoji_Presentation}/u);
  });
});
