import { useCallback } from 'react';
import TalkToReceptionist from '../onboarding/folha/TalkToReceptionist';
import { getSheetCopy } from '../onboarding/folha/sheetCopy';
import type { VoiceSession } from '../voice/useVoiceAgent';

const API_BASE = import.meta.env.VITE_API_BASE_URL || '';

/**
 * The demo's voice call, behind the URL flag `?ligar=1`. Without the flag
 * (or without a demo token) it renders nothing. The visitor has no login, so
 * the session comes from the public endpoint with the demo token, never from
 * authFetch. The token is not logged.
 */
export default function DemoCallButton({ demoToken, enabled, lang }: {
  demoToken?: string;
  enabled: boolean;
  lang: string;
}) {
  const sessionSource = useCallback(async (): Promise<VoiceSession> => {
    const res = await fetch(`${API_BASE}/api/demo/voice-session?token=${encodeURIComponent(demoToken ?? '')}`);
    if (!res.ok) throw new Error(`voice-session ${res.status}`);
    return res.json();
  }, [demoToken]);

  if (!enabled || !demoToken) return null;
  // agentId is unused: the session source decides which agent answers.
  return <TalkToReceptionist agentId="demo-test-agent" copy={getSheetCopy(lang)} sessionSource={sessionSource} />;
}
