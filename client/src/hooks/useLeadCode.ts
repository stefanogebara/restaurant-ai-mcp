import { useCallback, useEffect, useRef, useState } from 'react';
import { askLeadCode, readSeatableWhatsApp, type LeadCodeAnswer } from '../lib/leadCode';
import type { KeepRefusal } from './useDemoSession';

const EVERY = 3000;
const AT_MOST = 5 * 60_000;
const PATIENCE = 15_000;
/** Time to read, and to hear, that the lead confirmed. */
const BEFORE_GOING_ON = 1500;

export type LeadCodeNote =
  | { kind: 'same' | 'replaced' | 'not_yet' | 'code_free' | 'code_failed' | 'check_failed' }
  | { kind: 'code_limited' | 'check_limited'; until: number };

interface State {
  code: string | null;
  note: LeadCodeNote | null;
  confirmed: boolean;
  /** The five minutes are over: the page asks only when the visitor does. */
  waited: boolean;
}
const START: State = { code: null, note: null, confirmed: false, waited: false };

export interface LeadCodeHandlers {
  onConfirmed: () => void;
  onRefused: (reason: KeepRefusal) => void;
  onHasRestaurant: () => void;
  onGone: () => void;
  onSignedOut: () => void;
}

/**
 * Shows this account's code and waits for the lead's message. One request at a time;
 * it asks by itself every 3 seconds, for 5 minutes in sight, and never while hidden.
 * Each handler ends the wait and is called at most once, and never after the unmount.
 * `auto`: go on by itself after the lead's word.
 * `stopped`: the visitor chose something else, so the wait ends. Asking to see the code
 * again starts a new wait. The caller sends `auto` false with it: a yes then needs a press.
 */
export function useLeadCode(token: string, auto: boolean, stopped: boolean, handlers: LeadCodeHandlers) {
  const [state, setState] = useState<State>(START);
  const [number, setNumber] = useState<string | null>(null);
  const latest = useRef({ auto, handlers });
  useEffect(() => { latest.current = { auto, handlers }; });
  const actions = useRef({ showAgain: () => {}, checkNow: () => {}, stop: () => {} });

  useEffect(() => {
    let over = false;
    let timer = 0;
    // On its own, so that hiding the page or planning a check cannot cancel it.
    let goOn = 0;
    let stopped = false;
    let request: { check: boolean; controller: AbortController } | null = null;
    let code: string | null = null;
    let left = AT_MOST;
    let inSightSince: number | null = document.hidden ? null : Date.now();
    const freeAt = { code: 0, check: 0 };
    const numberRequest = new AbortController();
    const update = (next: Partial<State>) => setState((previous) => ({ ...previous, ...next }));

    // An answer that nobody asked for replaces only another one of its kind: what the
    // visitor's own press said stays until the next press.
    const updateNote = (note: LeadCodeNote | null, byHand: boolean) => setState((previous) => (
      byHand || !previous.note || previous.note.kind === 'check_failed' || previous.note.kind === 'check_limited'
        ? { ...previous, note } : previous
    ));
    const remaining = () => left - (inSightSince === null ? 0 : Date.now() - inSightSince);
    const planCheck = (wait: number) => {
      window.clearTimeout(timer);
      if (over || request || !code || document.hidden) return;
      const time = Math.max(0, remaining());
      timer = wait < time
        ? window.setTimeout(() => { void ask(true); }, wait)
        : window.setTimeout(() => update({ waited: true }), time);
    };
    const finish = (tell: () => void) => {
      over = true;
      window.clearTimeout(timer);
      tell();
    };

    const settle = (answer: LeadCodeAnswer, check: boolean, byHand: boolean) => {
      switch (answer.kind) {
        case 'confirmed':
          over = true;
          update({ confirmed: true, note: null });
          if (latest.current.auto) goOn = window.setTimeout(() => latest.current.handlers.onConfirmed(), BEFORE_GOING_ON);
          return;
        case 'refused': return finish(() => latest.current.handlers.onRefused(answer.reason));
        case 'has_restaurant': return finish(() => latest.current.handlers.onHasRestaurant());
        case 'gone': return finish(() => latest.current.handlers.onGone());
        case 'signed_out': return finish(() => latest.current.handlers.onSignedOut());
        case 'code':
          update({ code: answer.code, waited: false, note: code ? { kind: code === answer.code ? 'same' : 'replaced' } : null });
          code = answer.code;
          left = stopped && !byHand ? 0 : AT_MOST;
          inSightSince = document.hidden ? null : Date.now();
          break;
        case 'waiting':
          updateNote(byHand ? { kind: 'not_yet' } : null, byHand);
          break;
        case 'limited': {
          const until = Date.now() + answer.seconds * 1000;
          freeAt[check ? 'check' : 'code'] = until;
          updateNote({ kind: check ? 'check_limited' : 'code_limited', until }, byHand || !check);
          break;
        }
        default:
          updateNote({ kind: check ? 'check_failed' : 'code_failed' }, byHand || !check);
      }
      planCheck(Math.max(EVERY, freeAt.check - Date.now()));
    };

    async function ask(check: boolean, byHand = false) {
      if (over) return;
      const until = freeAt[check ? 'check' : 'code'];
      if (until > Date.now()) {
        update({ note: { kind: check ? 'check_limited' : 'code_limited', until } });
        return;
      }
      if (request) {
        // A check writes nothing, so asking for the code may take its place.
        if (check || !request.check) return;
        request.controller.abort();
      }
      window.clearTimeout(timer);
      const mine = { check, controller: new AbortController() };
      request = mine;
      let patience = 0;
      const answer = await Promise.race([
        askLeadCode(token, check, mine.controller.signal),
        new Promise<LeadCodeAnswer>((resolve) => { patience = window.setTimeout(() => resolve({ kind: 'failed' }), PATIENCE); }),
      ]);
      window.clearTimeout(patience);
      if (request !== mine) return;
      mine.controller.abort();
      request = null;
      if (!over) settle(answer, check, byHand);
    }

    const onVisibility = () => {
      if (document.hidden) {
        left = remaining();
        inSightSince = null;
        window.clearTimeout(timer);
      } else {
        inSightSince ??= Date.now();
        // Back from WhatsApp, most often: ask at once.
        planCheck(Math.max(0, freeAt.check - Date.now()));
      }
    };

    const stop = () => {
      stopped = true;
      window.clearTimeout(goOn);
      left = 0;
      inSightSince = null;
      if (request?.check) {
        request.controller.abort();
        request = null;
      }
      window.clearTimeout(timer);
      if (code) update({ waited: true });
    };

    actions.current = { showAgain: () => { void ask(false, true); }, checkNow: () => { void ask(true, true); }, stop };
    document.addEventListener('visibilitychange', onVisibility);
    // In a timer, so React's double effect cancels the first one before it asks.
    timer = window.setTimeout(() => {
      void ask(false);
      void readSeatableWhatsApp(numberRequest.signal).then((phone) => { if (!numberRequest.signal.aborted) setNumber(phone); });
    }, 0);
    return () => {
      over = true;
      window.clearTimeout(timer);
      window.clearTimeout(goOn);
      request?.controller.abort();
      request = null;
      numberRequest.abort();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [token]);

  // Keeps the minutes of a limit right, and takes it away when its time is over. With
  // no code yet nothing else is running, so the page says that it can be asked for.
  const until = state.note && 'until' in state.note ? state.note.until : null;
  useEffect(() => {
    if (until === null) return;
    let tick = 0;
    const follow = () => {
      const ms = until - Date.now();
      if (ms <= 0) setState((previous) => ({ ...previous, note: previous.code ? null : { kind: 'code_free' } }));
      else tick = window.setTimeout(() => { setState((previous) => ({ ...previous })); follow(); }, ms % 60_000 || 60_000);
    };
    follow();
    return () => window.clearTimeout(tick);
  }, [until]);

  useEffect(() => { if (stopped) actions.current.stop(); }, [stopped]);

  const showAgain = useCallback(() => actions.current.showAgain(), []);
  const checkNow = useCallback(() => actions.current.checkNow(), []);
  return { ...state, number, showAgain, checkNow };
}
