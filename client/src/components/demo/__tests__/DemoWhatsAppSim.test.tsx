/**
 * DemoWhatsAppSim — para onde o chat da recepcionista manda a mensagem.
 *
 * Demo com token (linha real no banco): POST /api/demo/web-chat, que roda o motor
 * real e GRAVA a reserva. Demo de preset (sem linha): continua em /api/demo-chat.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import DemoWhatsAppSim from '../DemoWhatsAppSim';

vi.mock('../TestarNoMeuWhatsApp', () => ({ default: () => <div data-testid="cartao-meu-whatsapp" /> }));

const BOOKING = {
  reservation_id: 'R-123',
  date: '2026-12-26',
  time: '20:00',
  party_size: 4,
  customer_name: 'Marina Souza',
};

function jsonResponse(status: number, body: unknown) {
  return Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }));
}

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  window.HTMLElement.prototype.scrollTo = vi.fn();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function type(text: string) {
  fireEvent.change(screen.getByPlaceholderText(/Digite como se fosse um cliente/), { target: { value: text } });
  fireEvent.submit(screen.getByPlaceholderText(/Digite como se fosse um cliente/).closest('form')!);
}

const lastBody = (call = 0) => JSON.parse(fetchMock.mock.calls[call][1].body);

describe('DemoWhatsAppSim — demo com token', () => {
  it('posta em /api/demo/web-chat com token, mensagem e um message_id novo, sem histórico', async () => {
    fetchMock.mockImplementation(() => jsonResponse(200, { reply: 'Claro!', booking: null, test_mode_notice: null }));
    render(<DemoWhatsAppSim restaurantName="Cantina" lang="pt-BR" restaurantId="r1" demoToken="tok-1" />);

    type('Mesa pra 4 sexta');
    expect(await screen.findByText('Claro!')).toBeInTheDocument();
    type('às 20h');
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));

    expect(fetchMock.mock.calls[0][0]).toBe('/api/demo/web-chat');
    const first = lastBody(0);
    expect(first).toEqual({ token: 'tok-1', message: 'Mesa pra 4 sexta', message_id: expect.stringMatching(/^[0-9a-f-]{36}$/), lang: 'pt-BR' });
    expect(first).not.toHaveProperty('history');
    expect(lastBody(1).message_id).not.toBe(first.message_id);
  });

  it('uma reserva devolvida dispara o payoff com os campos mapeados e pede a atualização do painel', async () => {
    fetchMock.mockImplementation(() => jsonResponse(200, { reply: 'Reservado!', booking: BOOKING, test_mode_notice: null }));
    const onBooking = vi.fn();
    const onRefreshDemo = vi.fn();
    render(<DemoWhatsAppSim restaurantName="Cantina" lang="pt-BR" demoToken="tok-1" onBooking={onBooking} onRefreshDemo={onRefreshDemo} />);

    type('Mesa pra 4');
    await screen.findByText('Reservado!');
    expect(onBooking).toHaveBeenCalledWith({
      reservation_id: 'R-123', date: '2026-12-26', time: '20:00', party_size: 4, name: 'Marina Souza',
    });
    expect(onRefreshDemo).toHaveBeenCalledTimes(1);
  });

  it('o negrito do WhatsApp aparece em negrito, sem asteriscos na bolha', async () => {
    fetchMock.mockImplementation(() => jsonResponse(200, { reply: 'Tudo certo!\n*Confirmação: RES-1*\nAté **sábado**', booking: null, test_mode_notice: null }));
    render(<DemoWhatsAppSim restaurantName="Cantina" lang="pt-BR" restaurantId="r1" demoToken="tok-1" />);
    type('confirma');
    const forte = await screen.findByText('Confirmação: RES-1');
    expect(forte.tagName).toBe('STRONG');
    expect(forte.parentElement!.textContent).not.toContain('*');
    expect(screen.getByText('sábado').tagName).toBe('STRONG');
  });

  it('mostra test_mode_notice como uma linha de texto sob a resposta, nunca como HTML', async () => {
    fetchMock.mockImplementation(() => jsonResponse(200, {
      reply: 'Reservado!', booking: BOOKING, test_mode_notice: 'Em produção, a confirmação iria para o WhatsApp. <b>x</b>',
    }));
    const { container } = render(<DemoWhatsAppSim restaurantName="Cantina" lang="pt-BR" demoToken="tok-1" />);
    type('Mesa pra 4');
    expect(await screen.findByText(/Em produção, a confirmação iria/)).toBeInTheDocument();
    expect(container.querySelector('b')).toBeNull();
  });

  it('falha de rede: tenta mais uma vez com o MESMO message_id e depois avisa', async () => {
    fetchMock.mockImplementation(() => Promise.reject(new TypeError('Failed to fetch')));
    render(<DemoWhatsAppSim restaurantName="Cantina" lang="pt-BR" demoToken="tok-1" />);
    type('Mesa pra 4');
    expect(await screen.findByText(/IA indisponível agora/, {}, { timeout: 3000 })).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(lastBody(1).message_id).toBe(lastBody(0).message_id);
  });

  it('5xx seguido de sucesso: a segunda tentativa reusa o id e mostra a resposta', async () => {
    fetchMock
      .mockImplementationOnce(() => jsonResponse(500, { error: 'boom' }))
      .mockImplementationOnce(() => jsonResponse(200, { reply: 'Pronto!', booking: BOOKING, test_mode_notice: null }));
    const onBooking = vi.fn();
    render(<DemoWhatsAppSim restaurantName="Cantina" lang="pt-BR" demoToken="tok-1" onBooking={onBooking} />);
    type('Mesa pra 4');
    expect(await screen.findByText('Pronto!', {}, { timeout: 3000 })).toBeInTheDocument();
    expect(lastBody(1).message_id).toBe(lastBody(0).message_id);
    expect(onBooking).toHaveBeenCalledTimes(1);
  });

  // 20/12/2026: em produção o motor real respondia 500 para todo demo e o chat
  // ficava em "IA indisponível". Agora o visitante recebe o chat antigo.
  it('5xx nas duas tentativas: cai no chat antigo (/api/demo-chat) e a conversa segue', async () => {
    fetchMock.mockImplementation((url: string) => (url === '/api/demo/web-chat'
      ? jsonResponse(500, { error: 'Internal error' })
      : jsonResponse(200, { reply: 'Abrimos às 18h.', booking: null })));
    render(<DemoWhatsAppSim restaurantName="Cantina" lang="pt-BR" restaurantId="r1" demoToken="tok-1" />);
    type('Que horas vocês abrem?');
    expect(await screen.findByText('Abrimos às 18h.', {}, { timeout: 3000 })).toBeInTheDocument();
    expect(screen.queryByText(/IA indisponível agora/)).toBeNull();
    const urls = fetchMock.mock.calls.map((c) => c[0]);
    expect(urls).toEqual(['/api/demo/web-chat', '/api/demo/web-chat', '/api/demo-chat']);
    const fallback = lastBody(2);
    expect(fallback).toMatchObject({ message: 'Que horas vocês abrem?', persona: 'recepcionista', restaurant_id: 'r1' });
    expect(fallback).not.toHaveProperty('token');
  });

  it('5xx e o chat antigo também falha: avisa que a IA está indisponível', async () => {
    fetchMock.mockImplementation(() => jsonResponse(500, { error: 'Internal error' }));
    render(<DemoWhatsAppSim restaurantName="Cantina" lang="pt-BR" restaurantId="r1" demoToken="tok-1" />);
    type('Mesa pra 4');
    expect(await screen.findByText(/IA indisponível agora/, {}, { timeout: 3000 })).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('429 mostra a linha de "muitas mensagens", sem tentar de novo e sem texto cru', async () => {
    fetchMock.mockImplementation(() => jsonResponse(429, { error: 'Daily message limit reached for this demo.' }));
    render(<DemoWhatsAppSim restaurantName="Cantina" lang="pt-BR" demoToken="tok-1" />);
    type('Mesa pra 4');
    expect(await screen.findByText(/Muitas mensagens/)).toBeInTheDocument();
    expect(screen.queryByText(/Daily message limit/)).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('404 mostra o aviso de demo vencido e pede ao painel que busque o demo de novo', async () => {
    fetchMock.mockImplementation(() => jsonResponse(404, { error: 'Demo not found' }));
    const onRefreshDemo = vi.fn();
    render(<DemoWhatsAppSim restaurantName="Cantina" lang="pt-BR" demoToken="tok-1" onRefreshDemo={onRefreshDemo} />);
    type('Mesa pra 4');
    expect(await screen.findByText(/O link deste demo expirou/)).toBeInTheDocument();
    expect(onRefreshDemo).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('DemoWhatsAppSim — demo de preset (sem linha no banco)', () => {
  it('continua em /api/demo-chat com histórico e preset_key', async () => {
    fetchMock.mockImplementation(() => jsonResponse(200, { reply: 'Olá!', booking: null }));
    render(<DemoWhatsAppSim restaurantName="Cantina" lang="pt-BR" presetKey="italian" />);
    type('Oi');
    await screen.findByText('Olá!');
    expect(fetchMock.mock.calls[0][0]).toBe('/api/demo-chat');
    const body = lastBody(0);
    expect(body).toMatchObject({ persona: 'recepcionista', preset_key: 'italian', message: 'Oi' });
    expect(Array.isArray(body.history)).toBe(true);
    expect(body).not.toHaveProperty('message_id');
  });
});

describe('DemoWhatsAppSim — moldura', () => {
  it('a conversa vem dentro do telefone; na prévia (compact) vem sem moldura', () => {
    const cheio = render(<DemoWhatsAppSim restaurantName="Cantina" lang="pt-BR" />);
    expect(cheio.queryByTestId('whatsapp-phone')).not.toBeNull();
    cheio.unmount();
    const compacto = render(<DemoWhatsAppSim restaurantName="Cantina" lang="pt-BR" compact />);
    expect(compacto.queryByTestId('whatsapp-phone')).toBeNull();
  });

  it('no demo o telefone fica sozinho; o cartão "no meu WhatsApp" só aparece na prévia', () => {
    const cheio = render(<DemoWhatsAppSim restaurantName="Cantina" lang="pt-BR" demoToken="tok-1" />);
    expect(cheio.queryByTestId('cartao-meu-whatsapp')).toBeNull();
    cheio.unmount();
    const compacto = render(<DemoWhatsAppSim restaurantName="Cantina" lang="pt-BR" demoToken="tok-1" compact />);
    expect(compacto.queryByTestId('cartao-meu-whatsapp')).not.toBeNull();
  });
});
