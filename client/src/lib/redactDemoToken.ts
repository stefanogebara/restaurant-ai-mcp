/**
 * The token of a test restaurant is a key: whoever has it can open the test. It
 * sits in our own addresses (/demo/<token>, /previa/<token>, ?token=, ?demo_token=),
 * so everything that PostHog and Sentry send passes here first.
 */

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
// Also the encoded forms, as in ?redirect_to=https%3A%2F%2F…%2Fwelcome%3Ftoken%3D…
const SLASH = '(?:/|%(?:25)*2F)';
// Whole, or cut short by a length limit on the way: hex and dashes up to a non-word character.
const PATH = new RegExp(`(${SLASH}(?:demo|previa)${SLASH})(?:${UUID}|[0-9a-f][0-9a-f-]*(?![\\w-]))`, 'gi');
const QUERY = /((?:^|[?&#;]|%(?:25)*(?:3F|26|23)|\\u00(?:3F|26|23))(?:demo_token|token)(?:=|%(?:25)*3D|\\u003D))[^&#%\s"'<>\\]+/gi;
const JSON_FIELD = new RegExp(`((?:demo_?token|token)\\\\*"\\s*:\\s*\\\\*")${UUID}`, 'gi');
const TOKEN_KEYS = new Set(['demo_token', 'demoToken']);
const ONLY_UUID = new RegExp(`^${UUID}$`, 'i');
// `token` is also the name of PostHog's own project key, which must arrive.
const holdsToken = (key: string, value: unknown) =>
  typeof value === 'string' && (TOKEN_KEYS.has(key) || (key === 'token' && ONLY_UUID.test(value)));

export function redactDemoToken(text: string): string {
  if (!/demo|previa|token/i.test(text)) return text;
  return text.replace(PATH, '$1:token').replace(QUERY, '$1redacted').replace(JSON_FIELD, '$1redacted');
}

/** A copy with every string redacted, object keys included. Other values stay as they are. */
export function redactDeep<T>(value: T, seen = new Map<object, unknown>()): T {
  if (typeof value === 'string') return redactDemoToken(value) as T;
  if (value === null || typeof value !== 'object') return value;
  if (seen.has(value)) return seen.get(value) as T;
  if (Array.isArray(value)) {
    const list: unknown[] = [];
    seen.set(value, list);
    for (const item of value) list.push(redactDeep(item, seen));
    return list as T;
  }
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) return value; // Date, Uint8Array, Blob…
  const copy: Record<string, unknown> = {};
  seen.set(value, copy);
  for (const [key, item] of Object.entries(value)) {
    copy[redactDemoToken(key)] = holdsToken(key, item) ? 'redacted' : redactDeep(item, seen);
  }
  return copy as T;
}

/**
 * A Sentry envelope is [headers, items], and an item is [header, payload]. The
 * payload of a session replay is one string, and its header holds the size.
 */
export function redactEnvelope<T>(envelope: T): T {
  const [headers, items] = redactDeep(envelope) as unknown as [unknown, Array<[Record<string, unknown>, unknown]>];
  const sized = items.map(([header, payload]) => [
    typeof payload === 'string' && 'length' in header
      ? { ...header, length: new TextEncoder().encode(payload).length }
      : header,
    payload,
  ]);
  return [headers, sized] as unknown as T;
}
