import { useCallback } from 'react';
import TalkToReceptionist from '../onboarding/folha/TalkToReceptionist';
import { getSheetCopy } from '../onboarding/folha/sheetCopy';
import type { VoiceSession } from '../voice/useVoiceAgent';

const API_BASE = import.meta.env.VITE_API_BASE_URL || '';

type Refusal = 'DEMO_NOT_FOUND' | 'DEMO_LIMIT' | 'RATE_LIMIT' | 'GLOBAL_LIMIT' | 'UNAVAILABLE';

/** Why the server gave no session; `code` is what the page explains. */
export class VoiceSessionError extends Error {
  code: string;

  constructor(code: string) {
    super(`voice-session ${code}`);
    this.name = 'VoiceSessionError';
    this.code = code;
  }
}

const REASONS: Record<'pt' | 'en' | 'es', Record<Refusal | 'MIC_DENIED', string>> = {
  pt: {
    DEMO_NOT_FOUND: 'Este teste venceu. Crie um novo para ligar.',
    DEMO_LIMIT: 'Este teste chegou ao limite de hoje para ligações. Tente amanhã ou use o chat.',
    RATE_LIMIT: 'Muitas tentativas seguidas. Espere um minuto e tente de novo.',
    GLOBAL_LIMIT: 'As ligações de teste estão pausadas. Tente mais tarde ou use o chat.',
    UNAVAILABLE: 'A ligação não está disponível agora. Tente mais tarde ou use o chat.',
    MIC_DENIED: 'O microfone está bloqueado. Abra as permissões do site no navegador, permita o microfone e tente de novo.',
  },
  en: {
    DEMO_NOT_FOUND: 'This test expired. Create a new one to call.',
    DEMO_LIMIT: 'This test reached today’s limit of calls. Try again tomorrow or use the chat.',
    RATE_LIMIT: 'Too many tries in a row. Wait a minute and try again.',
    GLOBAL_LIMIT: 'Test calls are paused. Try again later or use the chat.',
    UNAVAILABLE: 'The call is not available right now. Try again later or use the chat.',
    MIC_DENIED: 'The microphone is blocked. Open the site permissions in your browser, allow the microphone and try again.',
  },
  es: {
    DEMO_NOT_FOUND: 'Esta prueba venció. Crea una nueva para llamar.',
    DEMO_LIMIT: 'Esta prueba llegó al límite de hoy para llamadas. Inténtalo mañana o usa el chat.',
    RATE_LIMIT: 'Demasiados intentos seguidos. Espera un minuto y vuelve a intentarlo.',
    GLOBAL_LIMIT: 'Las llamadas de prueba están en pausa. Inténtalo más tarde o usa el chat.',
    UNAVAILABLE: 'La llamada no está disponible ahora. Inténtalo más tarde o usa el chat.',
    MIC_DENIED: 'El micrófono está bloqueado. Abre los permisos del sitio en el navegador, permite el micrófono e inténtalo de nuevo.',
  },
};

/**
 * The demo's voice call. Without a demo token it renders nothing. The visitor
 * has no login, so the session comes from the public endpoint with the demo
 * token, never from authFetch. The token is not logged.
 */
export default function DemoCallButton({ demoToken, lang, onEnded }: {
  demoToken?: string;
  lang: string;
  /** A call that connected has ended. */
  onEnded?: () => void;
}) {
  const sessionSource = useCallback(async (): Promise<VoiceSession> => {
    const res = await fetch(`${API_BASE}/api/demo/voice-session?token=${encodeURIComponent(demoToken ?? '')}`)
      .catch(() => null);
    if (res?.ok) return res.json();
    // A network failure, a 405 or a 500 carries no code.
    const body = await res?.json().catch(() => null);
    throw new VoiceSessionError(body?.code || 'UNAVAILABLE');
  }, [demoToken]);

  if (!demoToken) return null;
  const reasons = REASONS[lang.startsWith('es') ? 'es' : lang.startsWith('en') ? 'en' : 'pt'];
  // agentId is unused: the session source decides which agent answers.
  return (
    <TalkToReceptionist
      agentId="demo-test-agent"
      copy={getSheetCopy(lang)}
      sessionSource={sessionSource}
      onEnded={onEnded}
      errorMessage={(code) => reasons[code as Refusal | 'MIC_DENIED'] ?? reasons.UNAVAILABLE}
    />
  );
}
