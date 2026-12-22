/**
 * POST /api/demo/keep-code: the six digits by which a lead says, from their own
 * WhatsApp, which account may keep a preview. With `check`, only whether that
 * happened for this account. Never logs the token or the code.
 */
import { authFetch } from '../services/api';
import { isKeepRefusal, type KeepRefusal } from '../hooks/useDemoSession';

export type LeadCodeAnswer =
  | { kind: 'code'; code: string }
  /** The lead confirmed this account, or the test needs no confirmation. */
  | { kind: 'confirmed' }
  | { kind: 'waiting' }
  | { kind: 'refused'; reason: KeepRefusal }
  | { kind: 'has_restaurant' | 'gone' | 'signed_out' | 'failed' }
  | { kind: 'limited'; seconds: number };

export async function askLeadCode(token: string, check: boolean, signal: AbortSignal): Promise<LeadCodeAnswer> {
  try {
    const response = await authFetch('/api/demo/keep-code', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(check ? { demo_token: token, check: true } : { demo_token: token }),
      signal,
    });
    const data = await response.json().catch(() => null);
    switch (response.status) {
      case 200:
        if (data?.confirmed === true) return { kind: 'confirmed' };
        if (check) return { kind: data?.confirmed === false ? 'waiting' : 'failed' };
        return /^\d{6}$/.test(String(data?.code)) ? { kind: 'code', code: String(data.code) } : { kind: 'failed' };
      case 400: return { kind: data?.code === 'not_needed' ? 'confirmed' : 'failed' };
      case 401: return { kind: 'signed_out' };
      case 403: return isKeepRefusal(data?.code) && data.code !== 'lead_code_required'
        ? { kind: 'refused', reason: data.code } : { kind: 'failed' };
      case 404: return { kind: data?.code === 'demo_not_found' ? 'gone' : 'failed' };
      case 409: return { kind: 'has_restaurant' };
      case 429: return { kind: 'limited', seconds: Math.max(1, Math.ceil(Number(data?.retryAfter) || 60)) };
      default: return { kind: 'failed' };
    }
  } catch {
    return { kind: 'failed' };
  }
}

/**
 * The number that sent the test message and receives the code: the server asks Meta
 * which one it is. Null when it cannot say; WhatsApp then asks for the chat.
 */
export async function readSeatableWhatsApp(signal: AbortSignal): Promise<string | null> {
  try {
    const response = await authFetch('/api/whatsapp-status', { signal });
    const meta = (await response.json())?.meta;
    const phone = String(meta?.phone_number ?? '').trim();
    return response.ok && meta?.approved === true && /^\+?[\d\s().-]{8,24}$/.test(phone) && /^\d{8,15}$/.test(phone.replace(/\D/g, ''))
      ? phone : null;
  } catch {
    return null;
  }
}
