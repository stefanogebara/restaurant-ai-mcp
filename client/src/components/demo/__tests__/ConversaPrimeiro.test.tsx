/**
 * ConversaPrimeiro — Ato 1 do Demo em Conversa (F2).
 *
 * Prende o contrato do overlay:
 *  1. nunca prende o dono — "pular" está sempre disponível e devolve null;
 *  2. quando a IA fecha reserva, a saída vira o CTA de payoff e devolve o
 *     booking para o painel inserir a reserva.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import ConversaPrimeiro from '../ConversaPrimeiro';
import type { DemoChatBooking } from '../DemoWhatsAppSim';
import type { DemoStrings } from '../../../hooks/useDemoLocale';

const BOOKING: DemoChatBooking = {
  date: '2026-08-29',
  time: '20:00',
  party_size: 4,
  name: 'João Pedro Nascimento',
};

// O sim real chama /api/demo-chat; aqui só precisamos do gatilho onBooking.
const simProps = vi.fn();
vi.mock('../DemoWhatsAppSim', () => ({
  default: (props: { onBooking?: (b: DemoChatBooking) => void }) => {
    simProps(props);
    return (
      <button type="button" onClick={() => props.onBooking?.(BOOKING)}>
        simular booking
      </button>
    );
  },
}));

const t = {
  convEyebrow: 'Seu demo começa numa conversa',
  convTitle: 'Fale com a sua recepcionista IA — como se você fosse um cliente',
  convSkip: 'Pular e ver o painel →',
  convBooked: 'Reserva confirmada — veja ela cair no seu painel',
  convBookedCta: 'Ver no painel',
} as unknown as DemoStrings;

function renderOverlay(onDone = vi.fn()) {
  render(
    <ConversaPrimeiro
      restaurantName="Cantina da Praça"
      lang="pt-BR"
      restaurantId="rest-1"
      t={t}
      onDone={onDone}
    />,
  );
  return onDone;
}

describe('ConversaPrimeiro', () => {
  beforeEach(() => { Element.prototype.scrollIntoView = vi.fn(); });

  it('repassa o token e o pedido de atualização do painel ao chat', () => {
    const onRefreshDemo = vi.fn();
    render(
      <ConversaPrimeiro
        restaurantName="Cantina da Praça"
        lang="pt-BR"
        restaurantId="rest-1"
        demoToken="tok-1"
        onRefreshDemo={onRefreshDemo}
        t={t}
        onDone={vi.fn()}
      />,
    );
    expect(simProps).toHaveBeenCalledWith(
      expect.objectContaining({ demoToken: 'tok-1', onRefreshDemo }),
    );
  });

  it('mostra a conversa com saída de escape sempre visível', () => {
    const onDone = renderOverlay();
    expect(screen.getByText(t.convTitle)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /pular e ver o painel/i }));
    expect(onDone).toHaveBeenCalledWith(null);
  });

  it('Esc sai do overlay como o Pular', () => {
    const onDone = vi.fn();
    render(<ConversaPrimeiro restaurantName="Cantina" lang="pt-BR" t={t} onDone={onDone} />);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onDone).toHaveBeenCalledWith(null);
  });

  it('booking troca o skip pelo CTA de payoff e devolve a reserva', async () => {
    const onDone = renderOverlay();
    fireEvent.click(screen.getByRole('button', { name: /simular booking/i }));

    // findBy*: o AnimatePresence (mode="wait") só monta o bloco de payoff
    // depois da animação de saída do link de pular.
    expect(await screen.findByText(/Reserva confirmada/)).toBeInTheDocument();
    // O botão nasce abaixo do telefone: ele rola para a tela, sem roubar o foco.
    const cta = await screen.findByRole('button', { name: t.convBookedCta });
    // A rolagem espera o bloco assentar; a folga (scroll-mb) mantém o botão inteiro.
    await waitFor(() => expect(Element.prototype.scrollIntoView).toHaveBeenCalledWith(expect.objectContaining({ block: 'nearest' })), { timeout: 2000 });
    expect(cta.className).toContain('scroll-mb-8');
    expect(cta).not.toHaveFocus();
    fireEvent.click(cta);
    expect(onDone).toHaveBeenCalledWith(BOOKING);
  });
});
