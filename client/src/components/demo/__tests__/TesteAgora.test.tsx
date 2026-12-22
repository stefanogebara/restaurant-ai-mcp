/**
 * "Teste agora": as três portas do teste (chat, ligação, WhatsApp próprio).
 * Só o SDK da ElevenLabs é falso: o código da recusa atravessa o hook real
 * até a frase na tela.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

type SessionOpts = { onConnect: () => void; onDisconnect: () => void };
const startSession = vi.fn<(o: SessionOpts) => Promise<string>>();
vi.mock('@elevenlabs/react', () => ({
  useConversation: () => ({
    status: 'disconnected', startSession, endSession: vi.fn(), isSpeaking: false,
    getInputVolume: () => 0, getOutputVolume: () => 0,
  }),
}));

import TesteAgora from '../TesteAgora';

const fetchMock = vi.fn();
let queryClient: QueryClient;
beforeEach(() => {
  startSession.mockReset().mockResolvedValue('conv');
  fetchMock.mockReset().mockResolvedValue({ ok: true, json: async () => ({ signed_url: 'wss://x' }) });
  vi.stubGlobal('fetch', fetchMock);
  queryClient = new QueryClient();
});

const onOpenChat = vi.fn();
function renderDoors(props: Partial<Parameters<typeof TesteAgora>[0]> = {}) {
  return render(
    <QueryClientProvider client={queryClient}>
      <TesteAgora demoToken="tok" restaurantId="r-1" restaurantName="Mocotó" lang="pt-BR"
        closed={false} onOpenChat={onOpenChat} {...props} />
    </QueryClientProvider>,
  );
}

async function call() {
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Ligar para ela' })); });
}

describe('TesteAgora', () => {
  it('shows chat, call and WhatsApp for a token demo, without ?ligar=1', () => {
    renderDoors();
    expect(screen.getByText('Teste agora')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Conversar por escrito/ }));
    expect(onOpenChat).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Ligar para ela' })).toBeEnabled();
    expect(screen.getByRole('textbox', { name: 'Seu número de WhatsApp' })).toBeInTheDocument();
  });

  it('shows no door for a demo without a token', () => {
    const { container } = renderDoors({ demoToken: undefined });
    expect(container).toBeEmptyDOMElement();
  });

  it.each([
    ['DEMO_LIMIT', 429, /limite de hoje/i],
    ['RATE_LIMIT', 429, /um minuto/i],
    ['GLOBAL_LIMIT', 503, /mais tarde/i],
    ['DEMO_NOT_FOUND', 404, /venceu/i],
    ['UNAVAILABLE', 502, /mais tarde/i],
    ['SOMETHING_NEW', 418, /mais tarde/i],
    [undefined, 500, /mais tarde/i],
  ])('says why the call did not start: %s', async (code, status, reason) => {
    fetchMock.mockResolvedValue({ ok: false, status, json: async () => ({ code }) });
    renderDoors();
    await call();
    expect(screen.getByRole('alert')).toHaveTextContent(reason);
    expect(startSession).not.toHaveBeenCalled();
  });

  it('a network failure reads as unavailable', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    renderDoors();
    await call();
    expect(screen.getByRole('alert')).toHaveTextContent(/mais tarde/i);
  });

  it('a refused microphone says how to allow it', async () => {
    startSession.mockRejectedValue(new DOMException('Permission denied', 'NotAllowedError'));
    renderDoors();
    await call();
    expect(screen.getByRole('alert')).toHaveTextContent(/permissões do site.*permita o microfone/i);
  });

  it('speaks the page language', async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 429, json: async () => ({ code: 'DEMO_LIMIT' }) });
    renderDoors({ lang: 'es' });
    expect(screen.getByText('Pruébala ahora')).toBeInTheDocument();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Llamarla' })); });
    expect(screen.getByRole('alert')).toHaveTextContent(/límite de hoy/i);
  });

  it('refreshes the demo after a call that connected and ended', async () => {
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    renderDoors();
    await call();
    const opts = startSession.mock.calls[0][0];
    act(() => { opts.onConnect(); });
    expect(invalidate).not.toHaveBeenCalled();
    act(() => { opts.onDisconnect(); });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['demo-session', 'tok'] });
  });

  it('closed: no door can be used and the reason is on the screen', () => {
    renderDoors({ closed: true });
    expect(screen.getByText('O teste terminou. Fique com ela para continuar.')).toBeInTheDocument();
    const doors = screen.getAllByRole('button');
    expect(doors).toHaveLength(3);
    doors.forEach((door) => expect(door).toBeDisabled());
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.queryByTestId('talk-to-receptionist')).not.toBeInTheDocument();
  });
});
