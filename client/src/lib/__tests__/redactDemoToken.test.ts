import { describe, expect, it } from 'vitest';
import { redactDemoToken, redactDeep, redactEnvelope } from '../redactDemoToken';

const T = '3f2b8c1e-9a4d-4e6f-8b7a-1c2d3e4f5a6b';

describe('redactDemoToken', () => {
  it.each([
    [`https://seatable.one/demo/${T}`, 'https://seatable.one/demo/:token'],
    [`/demo/${T}?lang=es#x`, '/demo/:token?lang=es#x'],
    [`https://seatable.one/previa/${T}`, 'https://seatable.one/previa/:token'],
    [`/login?from=demo&token=${T}`, '/login?from=demo&token=redacted'],
    [`/api/demo/session?token=${T}&x=1`, '/api/demo/session?token=redacted&x=1'],
    [`/onboarding?demo_token=${T}`, '/onboarding?demo_token=redacted'],
    [`?token=${T}`, '?token=redacted'],
    [`<a href="/login?from=demo&amp;token=${T}">`, '<a href="/login?from=demo&amp;token=redacted">'],
    [`https://wa.me/?text=${encodeURIComponent(`https://seatable.one/demo/${T}`)}`, 'https://wa.me/?text=https%3A%2F%2Fseatable.one%2Fdemo%2F:token'],
    [`https://x.supabase.co/auth/v1/authorize?redirect_to=${encodeURIComponent(`https://seatable.one/welcome?from=demo&token=${T}`)}`,
      'https://x.supabase.co/auth/v1/authorize?redirect_to=https%3A%2F%2Fseatable.one%2Fwelcome%3Ffrom%3Ddemo%26token%3Dredacted'],
    [`{"demo_token":"${T}","n":1}`, '{"demo_token":"redacted","n":1}'],
    [JSON.stringify(JSON.stringify({ token: T })), '"{\\"token\\":\\"redacted\\"}"'],
    // Cut short by a length limit somewhere on the way.
    [`https://seatable.one/demo/${T.slice(0, 20)}`, 'https://seatable.one/demo/:token'],
    [`/previa/${T.slice(0, 3)}…`, '/previa/:token…'],
    [`%2Fdemo%2F${T.slice(0, 30)}`, '%2Fdemo%2F:token'],
    [`"/login?from=demo\\u0026token=${T}"`, '"/login?from=demo\\u0026token=redacted"'],
    [`"/login\\u003ftoken\\u003d${T}\\u0026x=1"`, '"/login\\u003ftoken\\u003dredacted\\u0026x=1"'],
    [`see /demo/${T} and /previa/${T}`, 'see /demo/:token and /previa/:token'],
  ])('%s', (text, expected) => {
    expect(redactDemoToken(text)).toBe(expected);
    expect(redactDemoToken(expected)).toBe(expected);
  });

  it.each(['/demo', '/demo/setup', '/demo/chat', '/api/demo/create', '/demo/cafeteria', '/api/demo/convert', '/previa', '/book/casa-azul', `/api/x?restaurant_id=${T}`, 'my_token=1'])(
    'leaves %s alone', (text) => { expect(redactDemoToken(text)).toBe(text); });
});

describe('redactDeep', () => {
  it('reaches nested values, arrays, object keys and demo_token fields, and keeps the project key of PostHog', () => {
    const event = {
      token: 'phc_project', demo_token: T, demoToken: T, n: 1, none: null,
      $heatmap_data: { [`https://seatable.one/demo/${T}`]: [{ x: 1 }] },
      list: [`/previa/${T}`, { href: `/login?token=${T}` }],
    };
    const out = redactDeep(event);
    expect(out).toEqual({
      token: 'phc_project', demo_token: 'redacted', demoToken: 'redacted', n: 1, none: null,
      $heatmap_data: { 'https://seatable.one/demo/:token': [{ x: 1 }] },
      list: ['/previa/:token', { href: '/login?token=redacted' }],
    });
    expect(JSON.stringify(event)).toContain(T); // the input is not changed
  });

  it('a field named token hides a test token, and only that', () => {
    expect(redactDeep({ token: T, a: { token: T.toUpperCase() }, demo_token: 'any' }))
      .toEqual({ token: 'redacted', a: { token: 'redacted' }, demo_token: 'redacted' });
    expect(redactDeep({ token: 'phc_project', restaurant_id: T })).toEqual({ token: 'phc_project', restaurant_id: T });
  });

  it('survives cycles and leaves binary data and dates as they are', () => {
    const bytes = new Uint8Array([1, 2]);
    const at = new Date(0);
    const event: Record<string, unknown> = { bytes, at, url: `/demo/${T}` };
    event.self = event;
    const out = redactDeep(event);
    expect(out.bytes).toBe(bytes);
    expect(out.at).toBe(at);
    expect(out.url).toBe('/demo/:token');
    expect(out.self).toBe(out);
  });
});

describe('redactEnvelope (Sentry)', () => {
  it('covers event, transaction, replay event and the recording, and corrects the length', () => {
    const recording = `{"segment_id":0}\n${JSON.stringify([{ type: 4, data: { href: `https://seatable.one/demo/${T}` } }])} é`;
    const out = redactEnvelope([{ event_id: 'e', trace: { transaction: `/demo/${T}` } }, [
      [{ type: 'event' }, { request: { url: `https://seatable.one/previa/${T}`, headers: { Referer: `https://seatable.one/login?token=${T}` } } }],
      [{ type: 'replay_event' }, { urls: [`https://seatable.one/demo/${T}`] }],
      [{ type: 'replay_recording', length: 1 }, recording],
    ]]);
    expect(JSON.stringify(out)).not.toContain(T);
    const [header, payload] = (out[1] as unknown[])[2] as [{ length: number }, string];
    expect(payload).toContain('https://seatable.one/demo/:token');
    expect(header.length).toBe(new TextEncoder().encode(payload).length);
  });
});
