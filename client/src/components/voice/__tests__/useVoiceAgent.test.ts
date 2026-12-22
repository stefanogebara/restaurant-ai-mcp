import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';

const startSession = vi.fn(async () => 'conv');
vi.mock('@elevenlabs/react', () => ({
  useConversation: () => ({
    status: 'disconnected', startSession, endSession: vi.fn(), isSpeaking: false,
    getInputVolume: () => 0, getOutputVolume: () => 0,
  }),
}));
const authFetch = vi.fn();
vi.mock('../../../services/api', () => ({ authFetch: (...a: unknown[]) => authFetch(...a) }));

import { useVoiceAgent } from '../useVoiceAgent';

let consoleError: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  startSession.mockClear();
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
