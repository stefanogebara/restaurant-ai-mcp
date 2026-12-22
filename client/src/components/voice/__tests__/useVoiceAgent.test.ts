import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';

type SessionOpts = {
  onConnect: () => void; onDisconnect: () => void; onError: (message: string) => void;
  onModeChange: (e: { mode: string }) => void;
};
const startSession = vi.fn<(o: SessionOpts) => Promise<string>>(async () => 'conv');
const endSession = vi.fn(async () => {});
vi.mock('@elevenlabs/react', () => ({
  useConversation: () => ({
    status: 'disconnected', startSession, endSession: () => endSession(), isSpeaking: false,
    getInputVolume: () => 0, getOutputVolume: () => 0,
  }),
}));
const authFetch = vi.fn();
vi.mock('../../../services/api', () => ({ authFetch: (...a: unknown[]) => authFetch(...a) }));

import { useVoiceAgent } from '../useVoiceAgent';

let consoleError: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  startSession.mockReset().mockResolvedValue('conv');
  endSession.mockReset().mockResolvedValue(undefined);
  authFetch.mockClear();
  consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => { consoleError.mockRestore(); });

describe('useVoiceAgent sessionSource', () => {
  it('starts the session from the source, with overrides and dynamic variables, without authFetch', async () => {
    const sessionSource = vi.fn(async () => ({
      signed_url: 'wss://x', overrides: { a: 1 }, dynamic_variables: { secret__test_token: 't' },
    }));
    const { result } = renderHook(() =>
      useVoiceAgent({ agentId: 'ignored', useSignedUrl: true, requireConfirmation: false, sessionSource }));
    await act(async () => { await result.current.start(); });
    expect(authFetch).not.toHaveBeenCalled();
    expect(startSession).toHaveBeenCalledTimes(1);
    expect(startSession).toHaveBeenCalledWith(expect.objectContaining({
      signedUrl: 'wss://x', connectionType: 'websocket',
      overrides: { a: 1 }, dynamicVariables: { secret__test_token: 't' },
    }));
  });

  it('shows the error state when the source rejects, and never starts a session', async () => {
    const sessionSource = vi.fn(async () => { throw new Error('503'); });
    const { result } = renderHook(() =>
      useVoiceAgent({ agentId: 'ignored', requireConfirmation: false, sessionSource }));
    await act(async () => { await result.current.start(); });
    expect(startSession).not.toHaveBeenCalled();
    expect(result.current.error).toBe('503');
    expect(result.current.errorCode).toBeNull();
    expect(consoleError).toHaveBeenCalledWith('[VoiceAgent] Connection failed:', expect.any(Error));
    expect(result.current.agentState).toBe('idle');
  });

  it.each([
    [Object.assign(new Error('nope'), { code: 'DEMO_LIMIT' }), 'DEMO_LIMIT'],
    [new DOMException('Permission denied', 'NotAllowedError'), 'MIC_DENIED'],
  ])('exposes the code of the failure', async (failure, code) => {
    const sessionSource = vi.fn(async () => { throw failure; });
    const { result } = renderHook(() =>
      useVoiceAgent({ agentId: 'ignored', requireConfirmation: false, sessionSource }));
    await act(async () => { await result.current.start(); });
    expect(result.current.errorCode).toBe(code);
    expect(consoleError).toHaveBeenCalledWith('[VoiceAgent] Connection failed:', failure);
  });
});

describe('useVoiceAgent, a call that breaks or is cancelled', () => {
  const sessionSource = async () => ({ signed_url: 'wss://x' });
  const mount = () => renderHook(() =>
    useVoiceAgent({ agentId: 'ignored', requireConfirmation: false, sessionSource }));
  const session = () => startSession.mock.calls[0][0];

  it('an error during a live call ends the session once and keeps the error', async () => {
    const { result } = mount();
    await act(async () => { await result.current.start(); });
    act(() => { session().onConnect(); });
    // The SDK answers endSession with one onDisconnect.
    endSession.mockImplementation(async () => { session().onDisconnect(); });
    await act(async () => { session().onError('Server error: boom'); });

    expect(endSession).toHaveBeenCalledTimes(1);
    expect(result.current.agentState).toBe('idle');
    expect(result.current.error).toBe('Server error: boom');
    expect(result.current.errorCode).toBe('CALL_FAILED');

    // Late events of the ended call change nothing and end nothing again.
    await act(async () => { session().onModeChange({ mode: 'speaking' }); session().onError('again'); });
    expect(endSession).toHaveBeenCalledTimes(1);
    expect(result.current.agentState).toBe('idle');
    expect(result.current.error).toBe('Server error: boom');

    await act(async () => { await result.current.start(); });
    expect(startSession).toHaveBeenCalledTimes(2);
    expect(result.current.error).toBeNull();
  });

  it('an error while the SDK still connects keeps its own message', async () => {
    let reject!: (e: Error) => void;
    startSession.mockReturnValue(new Promise<string>((_, no) => { reject = no; }));
    const { result } = mount();
    await act(async () => { void result.current.start(); });
    endSession.mockImplementation(async () => { reject(new Error('Session cancelled during connection')); });
    await act(async () => { session().onError('Server error: boom'); });
    expect(result.current.error).toBe('Server error: boom');
    expect(result.current.agentState).toBe('idle');
  });

  it('hanging up while the SDK connects shows no error and never counts as a call', async () => {
    let reject!: (e: Error) => void;
    startSession.mockReturnValue(new Promise<string>((_, no) => { reject = no; }));
    const states: string[] = [];
    const { result } = renderHook(() => {
      const voice = useVoiceAgent({ agentId: 'ignored', requireConfirmation: false, sessionSource });
      states.push(voice.agentState);
      return voice;
    });
    await act(async () => { void result.current.start(); });
    // What the real SDK does: it connects first, and only then sees the cancel.
    endSession.mockImplementation(async () => {
      session().onConnect();
      reject(new Error('Session cancelled during connection'));
    });
    await act(async () => { await result.current.stop(); });
    expect(result.current.error).toBeNull();
    expect(result.current.agentState).toBe('idle');
    expect(states).not.toContain('listening');
  });

  it('a session that arrives after hanging up starts nothing', async () => {
    let resolve!: (v: { signed_url: string }) => void;
    const late = () => new Promise<{ signed_url: string }>((ok) => { resolve = ok; });
    const { result } = renderHook(() =>
      useVoiceAgent({ agentId: 'ignored', requireConfirmation: false, sessionSource: late }));
    await act(async () => { void result.current.start(); });
    await act(async () => { await result.current.stop(); });
    await act(async () => { resolve({ signed_url: 'wss://x' }); });
    expect(startSession).not.toHaveBeenCalled();
    expect(result.current.agentState).toBe('idle');
  });

  it('a refused connection has a code of its own, apart from the microphone', async () => {
    startSession.mockRejectedValue(Object.assign(new Error('limit'), { name: 'SessionConnectionError' }));
    const { result } = mount();
    await act(async () => { await result.current.start(); });
    expect(result.current.errorCode).toBe('CALL_FAILED');
  });
});
