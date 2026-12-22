import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The real PostHog and Sentry, with a fake network: what would leave the browser
 * when the address holds a demo token. The token is a key: whoever reads it can
 * open the test, and may keep it.
 */
const T = '3f2b8c1e-9a4d-4e6f-8b7a-1c2d3e4f5a6b';
const ADDRESSES = [
  [`/demo/${T}`, '/demo/:token'],
  [`/previa/${T}`, '/previa/:token'],
  [`/login?from=demo&token=${T}`, 'token=redacted'],
  [`/onboarding?demo_token=${T}`, 'demo_token=redacted'],
] as const;

const sent: Array<{ url: string; body: string }> = [];
const text = async (body: unknown): Promise<string> => {
  if (typeof body === 'string') return body;
  if (body instanceof Blob) return new Response(body).text();
  if (body instanceof Uint8Array || body instanceof ArrayBuffer) return new TextDecoder().decode(body);
  return String(body ?? '');
};
const everything = () => sent.map(({ url, body }) => `${url}\n${body}\n${decodeBase64(body)}`).join('\n');
const decodeBase64 = (body: string) => {
  const data = /(?:^|&)data=([^&]+)/.exec(body)?.[1];
  try { return data ? atob(decodeURIComponent(data)) : ''; } catch { return ''; }
};

beforeEach(() => {
  vi.resetModules();
  localStorage.clear(); sessionStorage.clear(); sent.length = 0;
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    sent.push({ url: String(input), body: await text(init?.body) });
    return new Response('{}', { status: 200 });
  }));
  Object.defineProperty(navigator, 'sendBeacon', { configurable: true, value: undefined });
  vi.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => {
  vi.doUnmock('posthog-js');
  vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks();
  window.history.replaceState({}, '', '/');
  Object.defineProperty(document, 'referrer', { configurable: true, value: '' });
});

const open = (address: string) => {
  window.history.replaceState({}, '', address);
  Object.defineProperty(document, 'referrer', { configurable: true, value: `${window.location.origin}${address}` });
};

describe.each(ADDRESSES)('at %s', (address, clean) => {
  it('PostHog: events, referrer, autocaptured links, person and flag requests', async () => {
    open(address);
    vi.stubEnv('VITE_POSTHOG_KEY', 'phc_test');
    vi.stubEnv('VITE_POSTHOG_HOST', 'https://posthog.test');
    // A new instance each time: the library itself is loaded only once.
    const { PostHog } = await import('posthog-js');
    const posthog = new PostHog();
    vi.doMock('posthog-js', () => ({ default: posthog }));
    const analytics = await import('../analytics');
    // The page's own options; only the transport is made readable and immediate.
    const init = posthog.init.bind(posthog);
    vi.spyOn(posthog, 'init').mockImplementation((key, options, name) =>
      init(key, { ...options, request_batching: false, disable_compression: true }, name as never) as never);
    // A visitor from before this filter has the address stored.
    localStorage.setItem('ph_phc_test_posthog', JSON.stringify({ $initial_person_info: { r: document.referrer, u: window.location.href } }));
    analytics.initAnalytics();
    analytics.trackDemoStarted({ source: 'x' });
    posthog.capture('$autocapture', { $elements: [{ attr__href: address }], $heatmap_data: { [window.location.href]: [] } });
    posthog.capture('$snapshot', { $snapshot_data: [{ type: 4, data: { href: window.location.href } }] });
    analytics.identifyUser(`owner of ${clean}`, { from: window.location.href });
    posthog.reloadFeatureFlags();
    await vi.waitFor(() => {
      for (const part of ['demo_started', '$snapshot', '$identify', 'person_properties']) expect(everything()).toContain(part);
    }, { timeout: 8000 });
    expect(everything()).toContain(clean);
    expect(everything()).not.toContain(T);
    expect(everything()).toContain('phc_test');
  }, 15000);

  it('Sentry: event, request, breadcrumbs and message', async () => {
    open(address);
    vi.stubEnv('MODE', 'production');
    vi.stubEnv('VITE_SENTRY_DSN', 'https://key@sentry.test/1');
    const { initSentry, Sentry } = await import('../sentry');
    expect(initSentry()).toBe(true);
    window.history.pushState({}, '', `/other?token=${T}`);
    await fetch(`/api/demo/session?token=${T}`).catch(() => {});
    Sentry.addBreadcrumb({ category: 'navigation', data: { from: address, to: '/other' } });
    Sentry.captureException(new Error(`failed at ${window.location.origin}${address}`));
    await Sentry.flush(3000);
    const bodies = sent.filter(({ url }) => url.includes('sentry.test')).map(({ body }) => body).join('\n');
    expect(bodies).toContain('breadcrumbs');
    expect(bodies).toContain(clean);
    expect(bodies).not.toContain(T);
    await Sentry.close(100);
  }, 15000);
});

it('PostHog autocapture: a click on the lead\'s code, or on its WhatsApp button, sends nothing', async () => {
  vi.stubEnv('VITE_POSTHOG_KEY', 'phc_test');
  vi.stubEnv('VITE_POSTHOG_HOST', 'https://posthog.test');
  vi.doMock('../../services/api', () => ({
    authFetch: async (url: string) => Response.json(url.includes('keep-code') ? { code: '482913', confirmed: false } : {}),
  }));
  const { PostHog } = await import('posthog-js');
  const posthog = new PostHog();
  vi.doMock('posthog-js', () => ({ default: posthog }));
  const init = posthog.init.bind(posthog);
  vi.spyOn(posthog, 'init').mockImplementation((key, options, name) =>
    init(key, { ...options, request_batching: false, disable_compression: true }, name as never) as never);
  (await import('../analytics')).initAnalytics();
  const { createElement } = await import('react');
  const { render, fireEvent, screen, cleanup } = await import('@testing-library/react');
  const { default: CodigoDoLead } = await import('../../components/onboarding/CodigoDoLead');
  const nothing = () => {};
  render(createElement(CodigoDoLead, {
    token: T, lang: 'en', auto: true, onConfirmed: nothing, onRefused: nothing, onHasRestaurant: nothing, onGone: nothing, onSignedOut: nothing,
  }));
  const code = await screen.findByText('482 913');
  document.addEventListener('click', (event) => event.preventDefault());
  // PostHog waits for the project's settings before it captures clicks.
  posthog.autocapture!.onRemoteConfig({ ok: true, config: { autocapture_opt_out: false } } as never);
  // Proves that clicks are captured at all.
  await vi.waitFor(() => {
    fireEvent.click(screen.getByRole('button', { name: 'Show my code again' }));
    expect(everything()).toContain('$autocapture');
  }, { timeout: 5000 });
  fireEvent.click(code);
  fireEvent.click(screen.getByRole('link', { name: 'Open WhatsApp with the code' }));
  fireEvent.click(screen.getByRole('button', { name: 'Show my code again' }));
  await new Promise((done) => setTimeout(done, 200));
  expect(everything()).not.toMatch(/482\s?913|4 8 2 9 1 3|wa\.me/);
  cleanup();
  vi.doUnmock('../../services/api');
}, 15000);

it('PostHog session replay: the recorder passes page and request addresses through the same filter', async () => {
  vi.stubEnv('VITE_POSTHOG_KEY', 'phc_test');
  const { default: posthog } = await import('posthog-js');
  const init = vi.spyOn(posthog, 'init').mockReturnValue(posthog);
  (await import('../analytics')).initAnalytics();
  const recording = init.mock.calls[0][1]!.session_recording!;
  // Compressed events would pass the event filter unread.
  expect(recording.compress_events).toBe(false);
  // With a mask of our own, PostHog no longer scrubs bodies: none is recorded,
  // whatever the project's settings say.
  expect(recording).toMatchObject({ recordBody: false, recordHeaders: false });
  const masked = recording.maskCapturedNetworkRequestFn!({
    name: `https://seatable.one/api/demo/session?token=${T}`, status: 200,
    requestBody: '{"password":"hunter2"}', responseBody: '{"access_token":"jwt"}',
    requestHeaders: { authorization: 'Bearer jwt' }, responseHeaders: { 'set-cookie': 'jwt' },
  } as never);
  expect(masked).toMatchObject({ name: 'https://seatable.one/api/demo/session?token=redacted', status: 200 });
  expect(JSON.stringify(masked)).not.toMatch(/hunter2|jwt|Body|Headers/);
});

/** Reading any field of it fails, so it cannot be redacted. */
const unreadable = () => Object.defineProperty({}, 'url', { enumerable: true, get: () => { throw new Error('unreadable'); } });

it('PostHog: what cannot be redacted is dropped, never sent as it is', async () => {
  vi.stubEnv('VITE_POSTHOG_KEY', 'phc_test');
  const { default: posthog } = await import('posthog-js');
  const init = vi.spyOn(posthog, 'init').mockReturnValue(posthog);
  (await import('../analytics')).initAnalytics();
  const options = init.mock.calls[0][1]!;
  const beforeSend = options.before_send as (event: unknown) => unknown;
  expect(beforeSend({ event: 'x', properties: unreadable() })).toBeNull();
  expect(options.session_recording!.maskCapturedNetworkRequestFn!(unreadable() as never)).toBeUndefined();
});

it('PostHog: a stored first address that cannot be redacted is replaced', async () => {
  open(`/demo/${T}`);
  vi.stubEnv('VITE_POSTHOG_KEY', 'phc_test');
  const { default: posthog } = await import('posthog-js');
  const init = vi.spyOn(posthog, 'init').mockReturnValue(posthog);
  (await import('../analytics')).initAnalytics();
  const stored: Record<string, unknown> = { $initial_person_info: unreadable(), $initial_referrer_info: unreadable(), $stored_person_properties: { from: `/demo/${T}` } };
  init.mock.calls[0][1]!.loaded!({
    get_property: (key: string) => stored[key],
    register: (values: object) => Object.assign(stored, values),
    unregister: (key: string) => { delete stored[key]; },
  } as never);
  expect(stored).toEqual({
    $initial_person_info: { r: '$direct', u: `${window.location.origin}/` },
    $stored_person_properties: { from: '/demo/:token' },
  });
});

it('Sentry session replay: the recording is not compressed, so its addresses can be read and redacted', async () => {
  vi.stubEnv('MODE', 'production');
  vi.stubEnv('VITE_SENTRY_DSN', 'https://key@sentry.test/1');
  const replay = vi.fn((options: unknown) => ({ name: 'Replay', options }));
  vi.doMock('@sentry/react', async (original) => ({ ...(await original<object>()), replayIntegration: replay, init: vi.fn() }));
  (await import('../sentry')).initSentry();
  expect(replay).toHaveBeenCalledWith(expect.objectContaining({ useCompression: false }));
  vi.doUnmock('@sentry/react');
});

it('demo_completed carries no token', async () => {
  vi.stubEnv('VITE_POSTHOG_KEY', 'phc_test');
  const { default: posthog } = await import('posthog-js');
  vi.spyOn(posthog, 'init').mockReturnValue(posthog);
  const capture = vi.spyOn(posthog, 'capture').mockReturnValue(undefined);
  const analytics = await import('../analytics');
  analytics.initAnalytics();
  analytics.trackDemoCompleted();
  expect(capture).toHaveBeenCalledWith('demo_completed', undefined);
});
