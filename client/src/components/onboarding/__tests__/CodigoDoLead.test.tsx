import { StrictMode } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import CodigoDoLead from '../CodigoDoLead';
import { authFetch } from '../../../services/api';

/** The six digits that say which account keeps a preview, and the wait for the lead's message. */

vi.mock('../../../services/api', () => ({ authFetch: vi.fn() }));
const api = vi.mocked(authFetch);
const TOKEN = '3f2b8c1e-9a4d-4e6f-8b7a-1c2d3e4f5a6b';
const NUMBER = { meta: { approved: true, phone_number: '+55 21 90000-0000' } };

type Reply = [status: number, body: unknown] | 'down' | Promise<Response>;
/** What the server says now. A test changes these as it goes. */
const server: { code: Reply; check: Reply; number: Reply } = { code: [200, {}], check: [200, {}], number: [200, NUMBER] };
const answer = (reply: Reply): Promise<Response> => {
  if (reply === 'down') return Promise.reject(new TypeError('Failed to fetch'));
  return Array.isArray(reply) ? Promise.resolve(Response.json(reply[1], { status: reply[0] })) : reply;
};
const bodies = () => api.mock.calls.filter(([url]) => url === '/api/demo/keep-code').map(([, init]) => JSON.parse(String(init?.body)));
const asked = () => bodies().filter((b) => !('check' in b)).length;
const checked = () => bodies().filter((b) => b.check === true).length;

const on = { onConfirmed: vi.fn(), onRefused: vi.fn(), onHasRestaurant: vi.fn(), onGone: vi.fn(), onSignedOut: vi.fn() };
const pass = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const press = async (name: string) => { await act(async () => { fireEvent.click(screen.getByRole('button', { name })); }); await pass(0); };
let hidden = false;
const setHidden = async (value: boolean) => { hidden = value; act(() => { document.dispatchEvent(new Event('visibilitychange')); }); await pass(0); };
async function open({ strict = false, auto = true, lang = 'pt-BR' } = {}) {
  const step = <CodigoDoLead token={TOKEN} auto={auto} lang={lang} {...on} />;
  const view = render(strict ? <StrictMode>{step}</StrictMode> : step);
  await pass(0);
  return view;
}
const MINUTE = 60_000;

const spies: Array<ReturnType<typeof vi.spyOn>> = [];
beforeEach(() => {
  vi.useFakeTimers(); vi.clearAllMocks(); hidden = false;
  vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden);
  spies.splice(0, spies.length, ...(['log', 'info', 'warn', 'error', 'debug'] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => {})));
  Object.assign(server, { code: [200, { code: '482913', confirmed: false }], check: [200, { confirmed: false }], number: [200, NUMBER] });
  api.mockImplementation((url, init) => answer(url === '/api/whatsapp-status' ? server.number
    : JSON.parse(String(init?.body)).check ? server.check : server.code));
});
afterEach(() => {
  expect(JSON.stringify(spies.flatMap((s) => s.mock.calls))).not.toMatch(/482\s?913|3f2b8c1e/);
  vi.useRealTimers(); vi.restoreAllMocks();
});

describe('the code', () => {
  it('is large and in two groups, with what it is for, who sends it and to which number', async () => {
    await open();
    expect(screen.getByText('482 913')).toHaveClass('text-5xl');
    expect(screen.getByText(/do WhatsApp em que falamos com o restaurante/)).toHaveTextContent('+55 21 90000-0000');
    // The page has another code, of four digits.
    expect(screen.getByText(/seis números/)).toHaveTextContent(/quatro números/);
  });

  it('the button opens WhatsApp at the number of the test message, with only the code typed', async () => {
    await open();
    const link = screen.getByRole('link', { name: 'Abrir o WhatsApp com o código' });
    expect(link).toHaveAttribute('href', 'https://wa.me/5521900000000?text=482913');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    expect(link).toHaveClass('min-h-11');
  });

  it.each([
    ['not approved', [200, { meta: { approved: false, phone_number: null } }]],
    ['malformed', [200, { meta: { approved: true, phone_number: 'evil.example/?x=1' } }]],
    ['lost', 'down'],
  ] as Array<[string, Reply]>)('without that number (%s): WhatsApp asks for the chat, and the text says which', async (_name, number) => {
    server.number = number;
    await open();
    expect(screen.getByRole('link', { name: 'Abrir o WhatsApp com o código' })).toHaveAttribute('href', 'https://wa.me/?text=482913');
    expect(screen.getByText(/na conversa do teste com a Seatable/)).toBeInTheDocument();
  });

  it.each([['en', 'Open WhatsApp with the code'], ['es', 'Abrir WhatsApp con el código']])('speaks %s', async (lang, name) => {
    await open({ lang });
    expect(screen.getByRole('link', { name })).toBeInTheDocument();
  });

  it('is asked for once under React double effects', async () => {
    await open({ strict: true });
    expect(asked()).toBe(1);
    await pass(3000);
    expect(checked()).toBe(1);
  });

  it('leaves the browser only for WhatsApp: every copy sits where PostHog and Sentry do not look', async () => {
    const { container } = await open();
    const holders = [...container.querySelectorAll('*')].filter((el) =>
      [...el.attributes].some((a) => /482\s?913|4 8 2 9 1 3/.test(a.value))
      || [...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && /482\s?913|4 8 2 9 1 3/.test(n.textContent ?? '')));
    expect(holders.length).toBeGreaterThan(1);
    for (const el of holders) {
      expect(el.closest('.ph-no-capture')).not.toBeNull();
      expect(el.closest('[data-sentry-block]')).not.toBeNull();
    }
    expect(screen.getByRole('status')).not.toHaveTextContent(/482/);
    await pass(3000);
    // No request carries it: the server already knows it.
    expect(JSON.stringify(api.mock.calls)).not.toContain('482913');
    expect(new Set(api.mock.calls.map(([url]) => url))).toEqual(new Set(['/api/demo/keep-code', '/api/whatsapp-status']));
  });

  it.each([['500', [500, { error: 'x' }]], ['a lost connection', 'down'], ['a code of another shape', [200, { code: '12', confirmed: false }]]] as Array<[string, Reply]>)(
    '%s before the first code: says it, and "Tentar de novo" asks once', async (_name, reply) => {
      server.code = reply;
      await open();
      expect(screen.getByRole('status')).toHaveTextContent('Não conseguimos buscar o código agora');
      await pass(MINUTE);
      expect([asked(), checked()]).toEqual([1, 0]);
      server.code = [200, { code: '482913', confirmed: false }];
      await press('Tentar de novo');
      expect(screen.getByText('482 913')).toBeInTheDocument();
      expect(asked()).toBe(2);
    });
});

describe('the wait', () => {
  it('asks every 3 seconds, and the lead\'s word goes on by itself, once', async () => {
    await open();
    await pass(9000);
    expect(checked()).toBe(3);
    expect(on.onConfirmed).not.toHaveBeenCalled();
    server.check = [200, { confirmed: true }];
    await pass(3000);
    // Announced before the page changes.
    expect(screen.getByRole('status')).toHaveTextContent('Confirmado pelo WhatsApp');
    await pass(MINUTE);
    expect(on.onConfirmed).toHaveBeenCalledTimes(1);
    expect(checked()).toBe(4);
  });

  it.each([['anything but true', [200, { confirmed: 'true' }]], ['another answer', [200, { success: true }]], ['true with an error', [500, { confirmed: true }]]] as Array<[string, Reply]>)(
    '%s is not the lead\'s word', async (_name, reply) => {
      server.check = reply;
      await open();
      await pass(MINUTE);
      expect(on.onConfirmed).not.toHaveBeenCalled();
    });

  it('never has two requests at the same time', async () => {
    await open();
    let resolve!: (r: Response) => void;
    server.check = new Promise<Response>((done) => { resolve = done; });
    await pass(12_000);
    expect(checked()).toBe(1);
    await setHidden(true); await setHidden(false);
    expect(checked()).toBe(1);
    server.check = [200, { confirmed: false }];
    resolve(Response.json({ confirmed: false }));
    await pass(3000);
    expect(checked()).toBe(2);
  });

  it('an answer that never comes gives up after 15 seconds, and the next one is asked', async () => {
    await open();
    server.check = new Promise<Response>(() => {});
    await pass(3000 + 15_000);
    expect(screen.getByRole('status')).toHaveTextContent('Não conseguimos conferir agora');
    server.check = [200, { confirmed: true }];
    await pass(3000);
    expect(screen.getByRole('status')).toHaveTextContent('Confirmado');
  });

  it('stops while the page is hidden, and asks at once when it comes back', async () => {
    await open();
    await setHidden(true);
    await pass(10 * MINUTE);
    expect(checked()).toBe(0);
    server.check = [200, { confirmed: true }];
    await setHidden(false);
    expect(checked()).toBe(1);
    expect(screen.getByRole('status')).toHaveTextContent('Confirmado');
  });

  it('an answer that comes while the page is hidden starts nothing', async () => {
    await open();
    let resolve!: (r: Response) => void;
    server.check = new Promise<Response>((done) => { resolve = done; });
    await pass(3000);
    await setHidden(true);
    resolve(Response.json({ confirmed: false }));
    await pass(MINUTE);
    expect(checked()).toBe(1);
  });

  it('a double press on "Já enviei" asks once', async () => {
    await open();
    await pass(5 * MINUTE);
    const before = checked();
    server.check = new Promise<Response>(() => {});
    await press('Já enviei'); await press('Já enviei');
    expect(checked()).toBe(before + 1);
  });

  it('after 5 minutes in sight it stops, and "Já enviei" asks once each time', async () => {
    await open();
    expect(screen.queryByRole('button', { name: 'Já enviei' })).not.toBeInTheDocument();
    await pass(5 * MINUTE);
    const before = checked();
    expect(before).toBeGreaterThan(90);
    expect(before).toBeLessThanOrEqual(100);
    await pass(5 * MINUTE);
    expect(checked()).toBe(before);
    await press('Já enviei');
    expect(checked()).toBe(before + 1);
    expect(screen.getByRole('status')).toHaveTextContent('ainda não chegou');
    await pass(5 * MINUTE);
    expect(checked()).toBe(before + 1);
    server.check = [200, { confirmed: true }];
    await press('Já enviei');
    await pass(2000);
    expect(on.onConfirmed).toHaveBeenCalledTimes(1);
  });

  it('a slow yes after the page has gone does nothing', async () => {
    const { unmount } = await open();
    let resolve!: (r: Response) => void;
    server.check = new Promise<Response>((done) => { resolve = done; });
    await pass(3000);
    unmount();
    resolve(Response.json({ confirmed: true }));
    await pass(MINUTE);
    expect(on.onConfirmed).not.toHaveBeenCalled();
    expect(checked()).toBe(1);
  });

  it('gone between the yes and the promotion: nothing goes on', async () => {
    const { unmount } = await open();
    server.check = [200, { confirmed: true }];
    await pass(3000);
    unmount();
    await pass(MINUTE);
    expect(on.onConfirmed).not.toHaveBeenCalled();
  });

  it('hidden and shown again right after the yes: still goes on, once', async () => {
    await open();
    server.check = [200, { confirmed: true }];
    await pass(3000);
    await setHidden(true);
    await pass(200);
    await setHidden(false);
    await pass(MINUTE);
    expect(on.onConfirmed).toHaveBeenCalledTimes(1);
  });

  it('a yes that arrives while the page is hidden goes on, once', async () => {
    await open();
    let resolve!: (r: Response) => void;
    server.check = new Promise<Response>((done) => { resolve = done; });
    await pass(3000);
    await setHidden(true);
    resolve(Response.json({ confirmed: true }));
    await pass(100);
    await setHidden(false);
    await pass(MINUTE);
    expect(on.onConfirmed).toHaveBeenCalledTimes(1);
  });

  it('when it will not go on by itself, it does not say that it will', async () => {
    await open({ auto: false });
    expect(screen.getByRole('status')).toHaveTextContent('Esperando o código chegar. Depois, toque em “Ficar com ela”.');
    expect(screen.getByRole('status')).not.toHaveTextContent('segue sozinha');
  });

  it('already confirmed when it opens: goes on, with no code', async () => {
    server.code = [200, { confirmed: true }];
    await open();
    await pass(2000);
    expect(on.onConfirmed).toHaveBeenCalledTimes(1);
    expect(checked()).toBe(0);
  });

  it('a test that needs no code goes on to the promotion', async () => {
    server.code = [400, { code: 'not_needed' }];
    await open();
    await pass(2000);
    expect(on.onConfirmed).toHaveBeenCalledTimes(1);
  });

  it('after one promotion that was refused, it does not go on by itself again', async () => {
    server.code = [200, { confirmed: true }];
    await open({ auto: false });
    await pass(MINUTE);
    expect(on.onConfirmed).not.toHaveBeenCalled();
    await press('Ficar com ela');
    expect(on.onConfirmed).toHaveBeenCalledTimes(1);
  });
});

describe('"Mostrar meu código de novo"', () => {
  it('asks once, and a new code replaces the old one everywhere', async () => {
    await open();
    server.code = [200, { code: '555666', confirmed: false }];
    await press('Mostrar meu código de novo');
    expect(asked()).toBe(2);
    expect(screen.getByText('555 666')).toBeInTheDocument();
    expect(document.body.innerHTML).not.toMatch(/482\s?913/);
    expect(screen.getByRole('link', { name: /Abrir o WhatsApp/ })).toHaveAttribute('href', expect.stringContaining('text=555666'));
    expect(screen.getByRole('status')).toHaveTextContent('O anterior não vale mais');
    // The checks behind it do not take the answer away.
    await pass(MINUTE);
    expect(checked()).toBeGreaterThan(10);
    expect(screen.getByRole('status')).toHaveTextContent('O anterior não vale mais');
    server.check = 'down';
    await pass(3000);
    expect(screen.getByRole('status')).toHaveTextContent('O anterior não vale mais');
    expect(asked()).toBe(2);
    // After the five minutes, the next step is said too.
    server.check = [200, { confirmed: false }];
    await pass(5 * MINUTE);
    expect(screen.getByRole('status')).toHaveTextContent('toque em “Já enviei”');
    await press('Já enviei');
    expect(screen.getByRole('status')).not.toHaveTextContent('O anterior não vale mais');
  });

  it('the same code says so', async () => {
    await open();
    await press('Mostrar meu código de novo');
    expect(screen.getByRole('status')).toHaveTextContent('O código é o mesmo');
  });

  it('takes the place of a check that is still open', async () => {
    await open();
    let resolve!: (r: Response) => void;
    server.check = new Promise<Response>((done) => { resolve = done; });
    await pass(3000);
    const check = api.mock.calls.filter(([url]) => url === '/api/demo/keep-code').at(-1)![1];
    await press('Mostrar meu código de novo');
    expect(check?.signal?.aborted).toBe(true);
    expect(asked()).toBe(2);
    // What that check says afterwards no longer counts.
    resolve(Response.json({ code: 'lead_phone_required' }, { status: 403 }));
    await pass(0);
    expect(on.onRefused).not.toHaveBeenCalled();
  });

  it('starts the five minutes again', async () => {
    await open();
    await pass(5 * MINUTE);
    await press('Mostrar meu código de novo');
    const before = checked();
    await pass(6000);
    expect(checked()).toBe(before + 2);
    expect(screen.queryByRole('button', { name: 'Já enviei' })).not.toBeInTheDocument();
  });

  it('429: says when, asks nothing before that, and keeps the code and the wait', async () => {
    await open();
    server.code = [429, { retryAfter: 600 }];
    await press('Mostrar meu código de novo');
    expect(screen.getByRole('status')).toHaveTextContent('em 10 minutos');
    expect(screen.getByText('482 913')).toBeInTheDocument();
    await press('Mostrar meu código de novo');
    expect(asked()).toBe(2);
    await pass(6000);
    expect(checked()).toBe(2);
    expect(screen.getByRole('status')).toHaveTextContent('Você pediu o código muitas vezes');
    await pass(9 * MINUTE);
    expect(screen.getByRole('status')).toHaveTextContent('Você pediu o código muitas vezes');
    await pass(MINUTE);
    expect(screen.getByRole('status')).not.toHaveTextContent('Você pediu o código muitas vezes');
    server.code = [200, { code: '482913', confirmed: false }];
    await press('Mostrar meu código de novo');
    expect(asked()).toBe(3);
  });
});

describe('pressed while a check is open', () => {
  let resolve!: (r: Response) => void;
  const openCheck = async () => {
    server.check = new Promise<Response>((done) => { resolve = done; });
    await pass(3000);
  };
  const answerCheck = async () => { resolve(Response.json({ confirmed: false })); server.check = [200, { confirmed: false }]; await pass(3000); };

  it('the new code is still said', async () => {
    await open();
    await openCheck();
    server.code = [200, { code: '555666', confirmed: false }];
    await press('Mostrar meu código de novo');
    await answerCheck();
    expect(screen.getByRole('status')).toHaveTextContent('O anterior não vale mais');
  });

  it('the limit is still said, also when the page already knew it', async () => {
    await open();
    server.code = [429, { retryAfter: 600 }];
    await press('Mostrar meu código de novo');
    await openCheck();
    await press('Mostrar meu código de novo');
    await answerCheck();
    expect(asked()).toBe(2);
    expect(screen.getByRole('status')).toHaveTextContent('Você pediu o código muitas vezes');
  });
});

describe('two limits, and a change of mind', () => {
  it('a check limit behind a code limit does not keep the code limit on screen after its time', async () => {
    await open();
    server.code = [429, { retryAfter: 120 }];
    await press('Mostrar meu código de novo');
    expect(screen.getByRole('status')).toHaveTextContent('em 2 minutos');
    server.check = [429, { retryAfter: 60 }];
    await pass(3000);
    server.check = [200, { confirmed: false }];
    await pass(MINUTE - 3000);
    expect(screen.getByRole('status')).toHaveTextContent('em 1 minuto.');
    await pass(MINUTE);
    expect(screen.getByRole('status')).not.toHaveTextContent('Você pediu o código muitas vezes');
  });

  it.each([
    ['pt', 'Tentar de novo', 'Já dá para pedir o código. Toque em “Tentar de novo”.'],
    ['en', 'Try again', 'You can ask for the code now. Press “Try again”.'],
    ['es', 'Intentar de nuevo', 'Ya puedes pedir el código. Toca «Intentar de nuevo».'],
  ])('no code when the limit ends (%s), first on opening and then on the retry: always a way to ask', async (lang, button, free) => {
    server.code = [429, { retryAfter: 120 }];
    await open({ lang });
    for (const requests of [1, 2]) {
      expect(asked()).toBe(requests);
      await pass(2 * MINUTE);
      expect(screen.getByRole('status')).toHaveTextContent(free);
      await pass(10 * MINUTE);
      expect(asked()).toBe(requests);
      if (requests === 1) await press(button);
    }
    server.code = [200, { code: '482913', confirmed: false }];
    await press(button);
    expect(screen.getByText('482 913')).toBeInTheDocument();
    expect(screen.getByRole('status')).not.toHaveTextContent(free);
  });

  it('after a stop, "show my code again" starts the checks again, and a yes still waits for the press', async () => {
    const props = { token: TOKEN, lang: 'pt', ...on };
    const { rerender } = render(<CodigoDoLead {...props} auto />);
    await pass(0);
    rerender(<CodigoDoLead {...props} auto={false} stopped />);
    await pass(MINUTE);
    expect(checked()).toBe(0);
    await press('Mostrar meu código de novo');
    server.check = [200, { confirmed: true }];
    await pass(MINUTE);
    expect(checked()).toBe(1);
    expect(on.onConfirmed).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Ficar com ela' })).toBeInTheDocument();
  });

  it('stopped while the code is still on its way: shows it, and asks nothing by itself', async () => {
    let resolve!: (r: Response) => void;
    server.code = new Promise<Response>((done) => { resolve = done; });
    const props = { token: 'demo-abc', lang: 'pt', ...on };
    const { rerender } = render(<CodigoDoLead {...props} auto />);
    await pass(100);
    rerender(<CodigoDoLead {...props} auto={false} stopped />);
    resolve(Response.json({ code: '482913', confirmed: false }));
    await pass(MINUTE);
    expect(screen.getByText('482 913')).toBeInTheDocument();
    expect(checked()).toBe(0);
  });

  it.each([
    ['en', 'Waiting for the code. After that, press “Keep her”.', 'We could not check right now. We will try again.'],
    ['es', 'Esperando el código. Después, toca «Quedarme con ella».', 'No pudimos comprobarlo ahora. Vamos a intentarlo de nuevo.'],
  ])('says what is true in %s', async (lang, waiting, failed) => {
    await open({ auto: false, lang });
    expect(screen.getByRole('status')).toHaveTextContent(waiting);
    server.check = 'down';
    await pass(3000);
    expect(screen.getByRole('status')).toHaveTextContent(failed);
  });
});

describe('the other answers', () => {
  it('429 to a check: waits retryAfter, says when, and keeps the code', async () => {
    await open();
    server.check = [429, { retryAfter: 40 }];
    await pass(3000);
    expect(screen.getByRole('status')).toHaveTextContent('em 40 segundos');
    expect(screen.getByText('482 913')).toBeInTheDocument();
    await setHidden(true); await setHidden(false);
    await pass(39_000);
    expect(checked()).toBe(1);
    server.check = [200, { confirmed: false }];
    await pass(1500);
    expect(checked()).toBe(2);
    expect(screen.getByRole('status')).toHaveTextContent('Esperando');
  });

  it.each([['500', [500, { error: 'x' }]], ['a lost connection', 'down']] as Array<[string, Reply]>)(
    '%s to a check: says it, keeps the code, and asks again', async (_name, reply) => {
      await open();
      server.check = reply;
      await pass(3000);
      expect(screen.getByRole('status')).toHaveTextContent('Não conseguimos conferir agora. Vamos tentar de novo.');
      expect(screen.getByText('482 913')).toBeInTheDocument();
      server.check = [200, { confirmed: false }];
      await pass(3000);
      expect(checked()).toBe(2);
      expect(screen.getByRole('status')).toHaveTextContent('Esperando');
      // Once only the visitor asks, the page does not promise to.
      await pass(5 * MINUTE);
      server.check = reply;
      await press('Já enviei');
      expect(screen.getByRole('status')).toHaveTextContent('Não conseguimos conferir agora. Toque em “Já enviei” de novo.');
    });

  it.each([
    ['403 lead_phone_required', [403, { code: 'lead_phone_required' }], 'onRefused', ['lead_phone_required']],
    ['403 lead_without_mobile', [403, { code: 'lead_without_mobile' }], 'onRefused', ['lead_without_mobile']],
    ['409', [409, { error: 'restaurant_already_exists' }], 'onHasRestaurant', []],
    ['404 demo_not_found', [404, { code: 'demo_not_found' }], 'onGone', []],
    ['401', [401, { error: 'Unauthorized' }], 'onSignedOut', []],
  ] as Array<[string, Reply, keyof typeof on, unknown[]]>)('%s stops the wait and tells the page once', async (_name, reply, handler, args) => {
    await open();
    server.check = reply;
    await pass(3000);
    await pass(MINUTE);
    expect(on[handler]).toHaveBeenCalledTimes(1);
    expect(on[handler]).toHaveBeenCalledWith(...args);
    expect(checked()).toBe(1);
    expect(on.onConfirmed).not.toHaveBeenCalled();
  });

  it('a 404 without a code is no answer about the test', async () => {
    await open();
    server.check = [404, 'Not found'];
    await pass(3000);
    expect(on.onGone).not.toHaveBeenCalled();
    expect(screen.getByText('482 913')).toBeInTheDocument();
  });
});
