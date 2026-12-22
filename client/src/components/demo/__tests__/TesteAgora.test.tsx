/**
 * "Teste agora": as três portas do teste (chat, ligação, WhatsApp próprio).
 * Só o SDK da ElevenLabs é falso: o código da recusa atravessa o hook real
 * até a frase na tela.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

type SessionOpts = { onConnect: () => void; onDisconnect: () => void };
const startSession = vi.fn<(o: SessionOpts) => Promise<string>>();
const endSession = vi.fn(async () => {});
vi.mock('@elevenlabs/react', () => ({
  useConversation: () => ({
    status: 'disconnected', startSession, endSession: () => endSession(), isSpeaking: false,
    getInputVolume: () => 0, getOutputVolume: () => 0,
  }),
}));

import TesteAgora from '../TesteAgora';

const fetchMock = vi.fn();
const stopTrack = vi.fn();
const getUserMedia = vi.fn();
let queryClient: QueryClient;
let consoleError: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  startSession.mockReset().mockResolvedValue('conv');
  endSession.mockReset().mockResolvedValue(undefined);
  fetchMock.mockReset().mockResolvedValue({ ok: true, json: async () => ({ signed_url: 'wss://x' }) });
  vi.stubGlobal('fetch', fetchMock);
  stopTrack.mockReset();
  getUserMedia.mockReset().mockResolvedValue({ getTracks: () => [{ stop: stopTrack }] });
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia } });
  consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
  onOpenChat.mockClear();
  queryClient = new QueryClient();
});
afterEach(() => {
  consoleError.mockRestore();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(navigator, 'mediaDevices');
});

const failureWasLogged = () =>
  expect(consoleError).toHaveBeenCalledWith('[VoiceAgent] Connection failed:', expect.anything());

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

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
async function hangUp() {
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Encerrar' })); });
}
const chatDoor = () => screen.getByRole('button', { name: /Conversar por escrito/ });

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
    ['IP_LIMIT', 429, /esta conexão chegou ao limite de hoje/i],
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
    failureWasLogged();
  });

  it('a network failure reads as unavailable', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    renderDoors();
    await call();
    expect(screen.getByRole('alert')).toHaveTextContent(/mais tarde/i);
    failureWasLogged();
  });

  it('a refused microphone says how to allow it and asks the server for nothing', async () => {
    getUserMedia.mockRejectedValue(new DOMException('Permission denied', 'NotAllowedError'));
    renderDoors();
    await call();
    expect(screen.getByRole('alert')).toHaveTextContent(/permissões do site.*permita o microfone/i);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(startSession).not.toHaveBeenCalled();
    failureWasLogged();
  });

  it('asks for the microphone, lets it go, and only then asks for the session', async () => {
    renderDoors();
    await call();
    expect(getUserMedia).toHaveBeenCalledWith({ audio: true });
    expect(stopTrack).toHaveBeenCalled();
    expect(stopTrack.mock.invocationCallOrder[0]).toBeLessThan(fetchMock.mock.invocationCallOrder[0]);
    expect(startSession).toHaveBeenCalledTimes(1);
  });

  it('shuts the chat door while a call connects or runs, and opens it after', async () => {
    renderDoors();
    expect(chatDoor()).toBeEnabled();
    await call();
    expect(chatDoor()).toBeDisabled();
    const opts = startSession.mock.calls[0][0];
    act(() => { opts.onConnect(); });
    expect(chatDoor()).toBeDisabled();
    act(() => { opts.onDisconnect(); });
    expect(chatDoor()).toBeEnabled();
  });

  it('tells the page when a call starts and ends, so nothing covers the hang-up button', async () => {
    const onCallActiveChange = vi.fn();
    renderDoors({ onCallActiveChange });
    await call();
    expect(onCallActiveChange).toHaveBeenLastCalledWith(true);
    act(() => { startSession.mock.calls[0][0].onDisconnect(); });
    expect(onCallActiveChange).toHaveBeenLastCalledWith(false);
  });

  it('hanging up while the session is on its way starts no call and says nothing', async () => {
    const answer = deferred<unknown>();
    fetchMock.mockReturnValue(answer.promise);
    renderDoors();
    await call();
    await hangUp();
    await act(async () => { answer.resolve({ ok: true, json: async () => ({ signed_url: 'wss://x' }) }); });
    expect(startSession).not.toHaveBeenCalled();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(chatDoor()).toBeEnabled();
    failureWasLogged();
  });

  it('hanging up while the browser asks for the microphone sends no request', async () => {
    const answer = deferred<unknown>();
    getUserMedia.mockReturnValue(answer.promise);
    renderDoors();
    await call();
    await hangUp();
    await act(async () => { answer.resolve({ getTracks: () => [{ stop: stopTrack }] }); });
    expect(stopTrack).toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(startSession).not.toHaveBeenCalled();
  });

  it('hanging up while the SDK connects says nothing and is not an ended call', async () => {
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    let reject!: (e: Error) => void;
    startSession.mockReturnValue(new Promise<string>((_, no) => { reject = no; }));
    endSession.mockImplementation(async () => {
      startSession.mock.calls[0][0].onConnect();
      reject(new Error('Session cancelled during connection'));
    });
    renderDoors();
    await call();
    await hangUp();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(invalidate).not.toHaveBeenCalled();
    expect(chatDoor()).toBeEnabled();
    failureWasLogged();
  });

  it('a connection the provider refuses does not blame the microphone', async () => {
    startSession.mockRejectedValue(Object.assign(new Error('limit'), { name: 'SessionConnectionError' }));
    renderDoors();
    await call();
    expect(screen.getByRole('alert')).toHaveTextContent('A ligação não está disponível agora.');
    failureWasLogged();
  });

  it('a second press after hanging up starts exactly one call', async () => {
    const first = deferred<unknown>();
    const second = deferred<unknown>();
    fetchMock.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    renderDoors();
    await call();
    await hangUp();
    await call();
    const ok = { ok: true, json: async () => ({ signed_url: 'wss://x' }) };
    await act(async () => { first.resolve(ok); });
    expect(startSession).not.toHaveBeenCalled();
    await act(async () => { second.resolve(ok); });
    expect(startSession).toHaveBeenCalledTimes(1);
  });

  it('leaving the page while the session is on its way starts no call', async () => {
    const answer = deferred<unknown>();
    fetchMock.mockReturnValue(answer.promise);
    const { unmount } = renderDoors();
    await call();
    unmount();
    await act(async () => { answer.resolve({ ok: true, json: async () => ({ signed_url: 'wss://x' }) }); });
    expect(startSession).not.toHaveBeenCalled();
  });

  it('speaks the page language', async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 429, json: async () => ({ code: 'DEMO_LIMIT' }) });
    renderDoors({ lang: 'es' });
    expect(screen.getByText('Pruébala ahora')).toBeInTheDocument();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Llamarla' })); });
    expect(screen.getByRole('alert')).toHaveTextContent(/límite de hoy/i);
    failureWasLogged();
  });

  it.each([['en', 'Call her', /this connection reached today/i], ['es', 'Llamarla', /esta conexión llegó al límite de hoy/i]])(
    'says the limit of the connection in %s', async (lang, button, reason) => {
      fetchMock.mockResolvedValue({ ok: false, status: 429, json: async () => ({ code: 'IP_LIMIT' }) });
      renderDoors({ lang });
      await act(async () => { fireEvent.click(screen.getByRole('button', { name: button })); });
      expect(screen.getByRole('alert')).toHaveTextContent(reason);
      failureWasLogged();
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
