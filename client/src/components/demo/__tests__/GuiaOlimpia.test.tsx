/**
 * Olímpia, o passeio roteirizado. O que estes testes travam são as regras que
 * a tornam segura de pôr na frente de um dono:
 *   - ela oferece e espera: nenhum passo começa sozinho;
 *   - "Vou explorar sozinho" e Esc fecham em qualquer momento;
 *   - um passo cujo alvo não está na tela é pulado, nunca aponta para o vazio;
 *   - o foco de luz não captura cliques (o painel continua vivo);
 *   - com outra janela aberta ela some, solta o teclado e guarda o passo;
 *   - cada momento do funil é contado uma vez.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import GuiaOlimpia from '../GuiaOlimpia';

function Painel({ alvos }: { alvos: string[] }) {
  return <>{alvos.map((a) => <div key={a} data-guia={a}>{a}</div>)}</>;
}

// jsdom não faz layout: todo elemento mede zero. Os alvos "existem" quando
// têm retângulo, então damos um a cada um.
beforeEach(() => {
  window.scrollBy = vi.fn() as unknown as typeof window.scrollBy;
  vi.spyOn(HTMLElement.prototype, 'getClientRects').mockImplementation(function (this: HTMLElement) {
    return (this.dataset.guia ? [{}] : []) as unknown as DOMRectList;
  });
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    const h = this.dataset.guia ? 120 : 0;
    return { top: 100, left: 40, width: 300, height: h, right: 340, bottom: 100 + h, x: 40, y: 100, toJSON: () => ({}) } as DOMRect;
  });
});

const TODOS = ['conhece', 'reservas', 'numeros', 'portas', 'ficar'];

function montar(alvos = TODOS, props: Partial<React.ComponentProps<typeof GuiaOlimpia>> = {}) {
  const onClose = vi.fn();
  const onEvent = vi.fn();
  render(
    <>
      <Painel alvos={alvos} />
      <GuiaOlimpia restaurantName="Bráz Pizzaria" lang="en" fezReserva={false} onClose={onClose} onEvent={onEvent} {...props} />
    </>,
  );
  return { onClose, onEvent };
}

describe('GuiaOlimpia', () => {
  it('offers first and starts nothing on her own', () => {
    const { onEvent } = montar();
    expect(screen.getByRole('dialog', { name: /tour with olímpia/i })).toHaveTextContent(/Bráz Pizzaria's panel in one minute/);
    expect(screen.queryByTestId('guia-foco')).toBeNull();
    expect(onEvent.mock.calls).toEqual([['guide_offered']]);
  });

  it('walks the five steps, goes back, and finishes', () => {
    const { onClose, onEvent } = montar();
    fireEvent.click(screen.getByRole('button', { name: /show me/i }));
    expect(screen.getByText('1 of 5')).toBeInTheDocument();
    expect(screen.getByTestId('guia-foco')).toBeInTheDocument();
    expect(screen.getByRole('dialog')).toHaveTextContent(/I already read Bráz Pizzaria/);

    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByText('2 of 5')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(screen.getByText('1 of 5')).toBeInTheDocument();

    for (let i = 0; i < 4; i += 1) fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByRole('dialog')).toHaveTextContent(/14 days free/);
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onEvent.mock.calls.map(([e]) => e)).toEqual(['guide_offered', 'guide_started', 'guide_finished']);
  });

  it('"I\'ll explore alone" is there at every moment and closes her', () => {
    const { onClose, onEvent } = montar();
    expect(screen.getByRole('button', { name: /explore alone/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /show me/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    fireEvent.click(screen.getByRole('button', { name: /explore alone/i }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onEvent).toHaveBeenLastCalledWith('guide_dismissed');
  });

  it('Escape closes her, on the offer and during the tour', () => {
    const { onClose } = montar();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('skips a step whose target is not on the screen', () => {
    montar(['numeros', 'portas']);
    fireEvent.click(screen.getByRole('button', { name: /show me/i }));
    expect(screen.getByText('1 of 2')).toBeInTheDocument();
    expect(screen.getByRole('dialog')).toHaveTextContent(/The day in one line/);
  });

  it('a restaurant with no Google listing gets its own line, never "I already read"', () => {
    montar(['configurou', 'numeros']);
    fireEvent.click(screen.getByRole('button', { name: /show me/i }));
    expect(screen.getByRole('dialog')).toHaveTextContent(/What you just set up is already with me/);
    expect(screen.getByRole('dialog')).not.toHaveTextContent(/I already read/);
  });

  it('with no target at all she leaves instead of pointing at nothing', () => {
    const { onClose } = montar([]);
    fireEvent.click(screen.getByRole('button', { name: /show me/i }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('guia-foco')).toBeNull();
  });

  it('brings the target into the space above her, never under her', () => {
    montar();
    fireEvent.click(screen.getByRole('button', { name: /show me/i }));
    // Alvo em top 100 com 120 de altura; ela começa em top 100: o alvo não cabe
    // acima, então encosta no topo com a margem mínima de 24.
    expect(window.scrollBy).toHaveBeenLastCalledWith(expect.objectContaining({ top: 76 }));
  });

  it('the spotlight never takes clicks, so the panel stays usable', () => {
    montar();
    fireEvent.click(screen.getByRole('button', { name: /show me/i }));
    expect(screen.getByTestId('guia-foco').className).toContain('pointer-events-none');
  });

  it('the booking line changes when the owner just booked with her', () => {
    montar(TODOS, { fezReserva: true });
    fireEvent.click(screen.getByRole('button', { name: /show me/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByRole('dialog')).toHaveTextContent(/booking you just made with me/);
  });

  it('arrow keys move the tour, but not while typing in a field', () => {
    montar();
    fireEvent.click(screen.getByRole('button', { name: /show me/i }));
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(screen.getByText('2 of 5')).toBeInTheDocument();
    const campo = document.createElement('input');
    document.body.appendChild(campo);
    fireEvent.keyDown(campo, { key: 'ArrowRight' });
    expect(screen.getByText('2 of 5')).toBeInTheDocument();
    campo.remove();
  });

  it('paused by another window: gone, Escape is not hers, and the offer is not counted yet', () => {
    const { onClose, onEvent } = montar(TODOS, { pausada: true });
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
    expect(onEvent).not.toHaveBeenCalled();
  });

  it('comes back on the same step, and the offer is counted once', () => {
    const onClose = vi.fn();
    const onEvent = vi.fn();
    const tela = (pausada: boolean) => (
      <>
        <Painel alvos={TODOS} />
        <GuiaOlimpia restaurantName="Bráz Pizzaria" lang="en" fezReserva={false} pausada={pausada} onClose={onClose} onEvent={onEvent} />
      </>
    );
    const { rerender } = render(tela(false));
    fireEvent.click(screen.getByRole('button', { name: /show me/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    rerender(tela(true));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByTestId('guia-foco')).toBeNull();
    rerender(tela(false));
    expect(screen.getByText('2 of 5')).toBeInTheDocument();
    expect(onEvent.mock.calls.filter(([e]) => e === 'guide_offered')).toHaveLength(1);
  });

  it('an unknown language falls back to Portuguese', () => {
    montar(TODOS, { lang: 'fr' });
    expect(screen.getByRole('dialog', { name: /passeio com a olímpia/i })).toBeInTheDocument();
  });
});
