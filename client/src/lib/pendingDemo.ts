/**
 * The test restaurant a visitor wants to keep, remembered by its token until
 * POST /api/demo/promote answers. The token is the only way back to the test, so
 * it goes only when the answer is final: kept (200), this account already has a
 * restaurant (409) or no such test any more (404). Never after a refusal, a server
 * error or a lost connection.
 */
import { LS_PENDING_DEMO_TOKEN } from '../config/localStorageKeys';

export function readPendingDemo(): string | null {
  try { return localStorage.getItem(LS_PENDING_DEMO_TOKEN); } catch { return null; }
}

export function rememberPendingDemo(token: string): void {
  try { localStorage.setItem(LS_PENDING_DEMO_TOKEN, token); } catch { /* private mode */ }
}

/** Forgets this token only: another tab may have stored a newer test. */
export function dropPendingDemo(token: string): void {
  try {
    if (localStorage.getItem(LS_PENDING_DEMO_TOKEN) === token) localStorage.removeItem(LS_PENDING_DEMO_TOKEN);
  } catch { /* private mode */ }
}

/**
 * The account has a restaurant: what became of the test?
 *  - gone: it no longer exists as a test. Most often it IS that restaurant.
 *  - not_kept: it is still a test, so the restaurant is another one.
 *  - unknown: no clear answer. Say nothing and keep the token.
 */
export type TestFate = { kind: 'gone' | 'unknown' } | { kind: 'not_kept'; name: string };

export async function findTestFate(token: string): Promise<TestFate> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 5000);
  try {
    const apiBase = import.meta.env.VITE_API_BASE_URL || '/api';
    const response = await fetch(`${apiBase}/demo/session?token=${encodeURIComponent(token)}`, { signal: controller.signal });
    if (response.status === 404) return { kind: 'gone' };
    const data = await response.json();
    return response.ok && data?.success === true
      ? { kind: 'not_kept', name: String(data.restaurant?.restaurant_name || '') }
      : { kind: 'unknown' };
  } catch {
    return { kind: 'unknown' };
  } finally {
    window.clearTimeout(timer);
  }
}
