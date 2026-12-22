/**
 * useVoiceAgent — wraps ElevenLabs useConversation with Seatable auth
 *
 * Provides: start/stop, agentState, volume getters, status
 */
import { useConversation } from '@elevenlabs/react';
import { useState, useCallback, useRef, useEffect } from 'react';

export type AgentState = 'idle' | 'ready' | 'connecting' | 'listening' | 'thinking' | 'talking';

/** What a custom session source hands back (the shared test agent's session). */
export interface VoiceSession {
  signed_url: string;
  overrides?: object;
  dynamic_variables?: Record<string, string>;
}

interface UseVoiceAgentOptions {
  agentId: string;
  /** If true, fetch signed URL from /api/elevenlabs-signed-url */
  useSignedUrl?: boolean;
  /** If true, show "Ready to call?" confirmation before requesting mic (default: true) */
  requireConfirmation?: boolean;
  /**
   * Replaces the signed-URL fetch: the session (URL, overrides, variables)
   * comes from the caller, with no sign-in. A rejection shows the usual error.
   */
  sessionSource?: () => Promise<VoiceSession>;
}

export function useVoiceAgent({ agentId, useSignedUrl = false, requireConfirmation = true, sessionSource }: UseVoiceAgentOptions) {
  const [agentState, setAgentState] = useState<AgentState>('idle');
  const [error, setError] = useState<string | null>(null);
  // Why it failed, when known: the session source's own `code`, MIC_DENIED
  // or CALL_FAILED (the provider refused or broke the call).
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [transcript, setTranscript] = useState<Array<{ role: 'user' | 'agent'; text: string }>>([]);

  // Volume refs for animation frame reads (avoid re-renders)
  const inputVolumeRef = useRef(0);
  const outputVolumeRef = useRef(0);

  const conversation = useConversation();

  // The attempt whose events count. Hanging up or an error retires it, so its
  // late events (the SDK still connects before it sees a cancel) change nothing.
  const attemptRef = useRef(0);
  const endCall = useCallback(async () => {
    attemptRef.current += 1;
    try {
      await conversation.endSession();
    } catch (e) {
      console.error('[VoiceAgent] End session error:', e);
    }
  }, [conversation]);

  // Poll volumes in rAF for smooth animation
  useEffect(() => {
    if (agentState === 'idle' || agentState === 'connecting' || agentState === 'ready') return;

    let animId: number;
    const poll = () => {
      inputVolumeRef.current = conversation.getInputVolume?.() ?? 0;
      outputVolumeRef.current = conversation.getOutputVolume?.() ?? 0;
      animId = requestAnimationFrame(poll);
    };
    animId = requestAnimationFrame(poll);
    return () => cancelAnimationFrame(animId);
  }, [agentState, conversation]);

  /** Actually connect to the voice agent */
  const connect = useCallback(async () => {
    if (conversation.status === 'connected') return;

    const attempt = ++attemptRef.current;
    const isCurrent = () => attemptRef.current === attempt;

    setAgentState('connecting');
    setError(null);
    setErrorCode(null);
    setTranscript([]);

    try {
      // Let the SDK handle mic access internally
      const sessionOpts: Record<string, unknown> = {
        onConnect: () => {
          if (!isCurrent()) return;
          setAgentState('listening');
          setError(null);
        },
        onDisconnect: () => {
          if (!isCurrent()) return;
          setAgentState('idle');
        },
        onModeChange: ({ mode }: { mode: string }) => {
          if (!isCurrent()) return;
          setAgentState(mode === 'speaking' ? 'talking' : 'listening');
        },
        onMessage: (message: { message: string; role?: string; source?: string }) => {
          if (!isCurrent()) return;
          const role = message.role === 'assistant' || message.source === 'ai' ? 'agent' : 'user';
          setTranscript((prev) => [...prev, { role, text: message.message }]);
        },
        onError: (errorMsg: string, context?: unknown) => {
          console.error('[VoiceAgent] Error:', errorMsg, context);
          if (!isCurrent()) return;
          setError(typeof errorMsg === 'string' ? errorMsg : 'Voice connection failed');
          setErrorCode('CALL_FAILED');
          setAgentState('idle');
          // The SDK keeps the socket and the microphone open after an error.
          void endCall();
        },
      };

      if (sessionSource) {
        const session = await sessionSource();
        if (!isCurrent()) return;
        await conversation.startSession({
          signedUrl: session.signed_url,
          connectionType: 'websocket',
          ...(session.overrides ? { overrides: session.overrides } : {}),
          ...(session.dynamic_variables ? { dynamicVariables: session.dynamic_variables } : {}),
          ...sessionOpts,
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
        } as any);
      } else if (useSignedUrl) {
        // Signed in (the endpoint answers 401 without the token) and naming the
        // agent: the endpoint then refuses with 403 instead of quietly falling
        // back to the public demo agent when it cannot match the owner.
        // Loaded here so the landing page, which uses this hook without a
        // signed URL, does not bundle the sign-in client.
        const { authFetch } = await import('../../services/api');
        const res = await authFetch(`/api/elevenlabs-signed-url?agent_id=${encodeURIComponent(agentId)}`);
        if (!res.ok) throw new Error('Failed to get signed URL');
        const data = await res.json();
        if (!isCurrent()) return;
        await conversation.startSession({
          signedUrl: data.signed_url,
          // A signed URL is a wss:// link: the SDK pairs it with websocket.
          connectionType: 'websocket',
          ...sessionOpts,
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
        } as any);
      } else {
        await conversation.startSession({
          agentId,
          connectionType: 'webrtc',
          ...sessionOpts,
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
        } as any);
      }
    } catch (err: unknown) {
      console.error('[VoiceAgent] Connection failed:', err);
      if (!isCurrent()) return;
      const msg = err instanceof Error ? err.message : 'Failed to start voice agent';
      setError(msg);
      const { code, name } = (err ?? {}) as { code?: unknown; name?: unknown };
      setErrorCode(typeof code === 'string' ? code
        : name === 'NotAllowedError' ? 'MIC_DENIED'
          : name === 'SessionConnectionError' ? 'CALL_FAILED' : null);
      setAgentState('idle');
    }
  }, [conversation, agentId, useSignedUrl, sessionSource, endCall]);

  /** Show pre-flight confirmation, or connect directly if confirmation disabled */
  const start = useCallback(async () => {
    if (requireConfirmation) {
      setAgentState('ready');
    } else {
      await connect();
    }
  }, [requireConfirmation, connect]);

  /** Confirm the pre-flight and actually connect */
  const confirmStart = useCallback(async () => {
    await connect();
  }, [connect]);

  /** Dismiss the pre-flight and go back to idle */
  const cancelStart = useCallback(() => {
    setAgentState('idle');
  }, []);

  const stop = useCallback(async () => {
    await endCall();
    setAgentState('idle');
  }, [endCall]);

  const toggle = useCallback(async () => {
    if (agentState === 'idle') {
      await start();
    } else if (agentState === 'ready') {
      await confirmStart();
    } else {
      await stop();
    }
  }, [agentState, start, confirmStart, stop]);

  return {
    agentState,
    error,
    errorCode,
    transcript,
    toggle,
    start,
    stop,
    confirmStart,
    cancelStart,
    isSpeaking: conversation.isSpeaking,
    status: conversation.status,
    getInputVolume: () => inputVolumeRef.current,
    getOutputVolume: () => outputVolumeRef.current,
  };
}
