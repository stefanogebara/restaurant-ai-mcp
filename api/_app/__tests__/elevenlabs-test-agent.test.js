'use strict';

jest.mock('../_lib/secure-logger', () => ({ createSecureLogger: () => ({ info() {}, warn() {}, error() {} }) }));
jest.mock('../_lib/supabase', () => ({ supabaseAdmin: {} }));

const SECRET = 'a'.repeat(64);
const {
  testToolDefinitions, testAgentConfig, checkTestAgent, ensureTestAgent, usableSecret, TEST_TOOL_NAMES,
} = require('../_lib/elevenlabs-test-agent');

// A tiny ElevenLabs: stores what it is sent and serves it back.
function fakeElevenLabs() {
  const tools = new Map();
  const agents = new Map();
  const secrets = new Map();
  const calls = [];
  let n = 0;
  const fetchImpl = async (url, { method, body }) => {
    const path = url.replace('https://api.elevenlabs.io/v1/convai', '');
    const json = body ? JSON.parse(body) : null;
    calls.push({ method, path, json });
    const ok = data => ({ ok: true, status: 200, json: async () => data, text: async () => '' });
    if (method === 'GET' && path.startsWith('/secrets?')) {
      return ok({ secrets: [...secrets].map(([secret_id, s]) => ({ secret_id, name: s.name, type: 'stored' })) });
    }
    if (method === 'POST' && path === '/secrets') { const id = `sec_${++n}`; secrets.set(id, json); return ok({ type: 'stored', secret_id: id, name: json.name }); }
    if (method === 'PATCH' && path.startsWith('/secrets/')) { secrets.set(path.slice(9), json); return ok({ type: 'stored', secret_id: path.slice(9), name: json.name }); }
    if (method === 'POST' && path === '/tools') { const id = `tool_${++n}`; tools.set(id, json); return ok({ id }); }
    if (method === 'PATCH' && path.startsWith('/tools/')) { tools.set(path.slice(7), json); return ok({}); }
    if (method === 'GET' && path.startsWith('/tools/')) return ok(tools.get(path.slice(7)));
    if (method === 'POST' && path === '/agents/create') { agents.set('agent_abcdefghij1234', json); return ok({ agent_id: 'agent_abcdefghij1234' }); }
    if (method === 'PATCH' && path.startsWith('/agents/')) { agents.set(path.slice(8), { ...agents.get(path.slice(8)), ...json }); return ok({}); }
    if (method === 'GET' && path.startsWith('/agents/')) return ok(agents.get(path.slice(8)));
    return { ok: false, status: 404, text: async () => 'nope', json: async () => ({}) };
  };
  return { fetchImpl, tools, agents, secrets, calls };
}

test('the tools are exactly the four the webhook accepts, with no restaurant in the URL and the token from the secret variable', () => {
  const defs = testToolDefinitions('sec_1', 'https://seatable.one');
  expect(defs.map(d => d.name).sort()).toEqual([...TEST_TOOL_NAMES].sort());
  for (const def of defs) {
    expect(def.api_schema.url).toBe(`https://seatable.one/api/elevenlabs-webhook?action=${def.name}`);
    expect(def.api_schema.request_headers).toEqual({
      Authorization: { secret_id: 'sec_1' }, 'x-test-token': { variable_name: 'secret__test_token' },
    });
  }
});

test('the agent has a 180 s limit, end_call as its only built-in tool, and overrides for prompt, first message and language', () => {
  const config = testAgentConfig(['t1']);
  expect(config.name).toBe('Seatable — teste');
  expect(config.conversation_config.conversation.max_duration_seconds).toBe(180);
  expect(Object.keys(config.conversation_config.agent.prompt.built_in_tools)).toEqual(['end_call']);
  expect(JSON.stringify(config)).not.toMatch(/transfer/);
  expect(config.platform_settings.overrides.conversation_config_override.agent)
    .toEqual({ prompt: { prompt: true }, first_message: true, language: true });
  expect(JSON.stringify(config)).not.toContain(SECRET);
  expect(JSON.stringify(config)).not.toContain('secret__test_token'); // no default value: a call without it must not work
});

test('creating: four tools, one agent, the result read back and all checks green, and the secret is never returned', async () => {
  const el = fakeElevenLabs();
  const result = await ensureTestAgent({ key: 'k', secret: SECRET, fetchImpl: el.fetchImpl });
  expect(result).toMatchObject({ agent_id: 'agent_abcdefghij1234', created: true, ok: true });
  expect(el.tools.size).toBe(4);
  expect(JSON.stringify(result)).not.toContain(SECRET);
});

test('repeating on the same agent creates nothing new and rewrites the tool headers (secret rotation)', async () => {
  const el = fakeElevenLabs();
  const first = await ensureTestAgent({ key: 'k', secret: SECRET, fetchImpl: el.fetchImpl });
  const rotated = 'b'.repeat(64);
  const again = await ensureTestAgent({ key: 'k', secret: rotated, agentId: first.agent_id, fetchImpl: el.fetchImpl });
  expect(again).toMatchObject({ created: false, ok: true });
  expect(el.tools.size).toBe(4);
  expect(el.calls.filter(c => c.path === '/agents/create')).toHaveLength(1);
  // One workspace secret, its value replaced; every tool points at it.
  expect(el.secrets.size).toBe(1);
  const [[secretId, stored]] = [...el.secrets];
  expect(stored).toEqual({ type: 'update', name: 'seatable_test_tool_authorization', value: `Bearer ${rotated}` });
  for (const tool of el.tools.values()) expect(tool.tool_config.api_schema.request_headers.Authorization).toEqual({ secret_id: secretId });
});

test('it refuses to touch an agent that is not the test agent', async () => {
  const el = fakeElevenLabs();
  el.agents.set('agent_abcdefghij9999', { name: 'Cantina AI Host', conversation_config: { agent: { prompt: { tool_ids: [] } } } });
  await expect(ensureTestAgent({ key: 'k', secret: SECRET, agentId: 'agent_abcdefghij9999', fetchImpl: el.fetchImpl }))
    .rejects.toThrow('not the test agent');
  expect(el.calls.some(c => c.method !== 'GET')).toBe(false);
});

test('the read-back catches a transfer tool, a longer limit and a tool tied to a restaurant', async () => {
  const el = fakeElevenLabs();
  const { agent_id } = await ensureTestAgent({ key: 'k', secret: SECRET, fetchImpl: el.fetchImpl });
  const agent = JSON.parse(JSON.stringify(el.agents.get(agent_id)));
  const tools = [...el.tools.values()];
  expect(checkTestAgent(agent, tools).ok).toBe(true);
  agent.conversation_config.agent.prompt.built_in_tools.transfer_to_number = { type: 'system' };
  agent.conversation_config.conversation.max_duration_seconds = 600;
  const bad = checkTestAgent(agent, [{ tool_config: { ...tools[0].tool_config,
    api_schema: { ...tools[0].tool_config.api_schema, url: 'https://seatable.one/api/elevenlabs-webhook?action=x&restaurant_id=1' } } }, ...tools.slice(1)]);
  expect(bad.checks).toMatchObject({ no_transfer_tool: false, max_call_seconds_180: false, tool_headers: false });
  expect(bad.ok).toBe(false);
});

test('starting a call needs a signed URL, and the provider caps calls per day and at the same time', async () => {
  const settings = testAgentConfig([]).platform_settings;
  expect(settings.auth).toEqual({ enable_auth: true });
  expect(settings.call_limits).toEqual({ daily_limit: 100, agent_concurrency_limit: 5, bursting_enabled: false });

  const el = fakeElevenLabs();
  const { agent_id } = await ensureTestAgent({ key: 'k', secret: SECRET, fetchImpl: el.fetchImpl });
  // The update sends every block we own, so none depends on how the PATCH merges.
  await ensureTestAgent({ key: 'k', secret: SECRET, agentId: agent_id, fetchImpl: el.fetchImpl });
  const patch = el.calls.find(c => c.method === 'PATCH' && c.path === `/agents/${agent_id}`);
  expect(patch.json.platform_settings).toEqual(settings);
  expect(Object.keys(settings).sort()).toEqual(['auth', 'call_limits', 'overrides', 'widget_config']);
});

test.each([
  ['signed_url_required', s => { s.auth.enable_auth = false; }],
  ['signed_url_required', s => { delete s.auth; }],
  ['daily_limit_100', s => { s.call_limits.daily_limit = 100000; }],
  ['concurrency_limit_5', s => { s.call_limits.agent_concurrency_limit = -1; }],
  ['bursting_off', s => { delete s.call_limits.bursting_enabled; }],
])('the read-back catches a missing protection: %s', async (check, breakIt) => {
  const el = fakeElevenLabs();
  const { agent_id, checks } = await ensureTestAgent({ key: 'k', secret: SECRET, fetchImpl: el.fetchImpl });
  expect(checks[check]).toBe(true);
  const agent = JSON.parse(JSON.stringify(el.agents.get(agent_id)));
  breakIt(agent.platform_settings);
  const report = checkTestAgent(agent, [...el.tools.values()]);
  expect(report.checks[check]).toBe(false);
  expect(report.ok).toBe(false);
});

test('a secret the webhook would refuse is refused before anything is created', async () => {
  const el = fakeElevenLabs();
  expect(usableSecret('short')).toBe(false);
  expect(usableSecret('el_whsec_' + 'a'.repeat(40))).toBe(false);
  await expect(ensureTestAgent({ key: 'k', secret: 'short', fetchImpl: el.fetchImpl })).rejects.toThrow('not usable');
  expect(el.calls).toHaveLength(0);
});

test('a secret with a trailing line break is trimmed before it reaches a tool header', async () => {
  const el = fakeElevenLabs();
  const result = await ensureTestAgent({ key: 'k', secret: `${SECRET}\n`, fetchImpl: el.fetchImpl });
  expect(result.ok).toBe(true);
  expect([...el.secrets.values()][0].value).toBe(`Bearer ${SECRET}`);
});

test('speech recognition uses scribe_realtime: ElevenLabs refuses the removed elevenlabs provider', () => {
  const { AGENT_ASR } = require('../_lib/elevenlabs-voice-config');
  expect(AGENT_ASR.provider).toBe('scribe_realtime');
  expect(testAgentConfig([]).conversation_config.asr.provider).toBe('scribe_realtime');
  const fs = require('fs');
  const path = require('path');
  for (const file of ['_lib/elevenlabs-test-agent.js', '_services/elevenlabsAgentService.js']) {
    expect(fs.readFileSync(path.join(__dirname, '..', file), 'utf8')).not.toMatch(/provider:\s*'elevenlabs'/);
  }
});

test('no tool ever carries the secret itself: the header is only a pointer to the workspace secret', async () => {
  const el = fakeElevenLabs();
  await ensureTestAgent({ key: 'k', secret: SECRET, fetchImpl: el.fetchImpl });
  expect(JSON.stringify([...el.tools.values()])).not.toContain(SECRET);
  expect(JSON.stringify([...el.agents.values()])).not.toContain(SECRET);
});

test('the read-back refuses a tool whose Authorization is a literal value', async () => {
  const el = fakeElevenLabs();
  const { agent_id } = await ensureTestAgent({ key: 'k', secret: SECRET, fetchImpl: el.fetchImpl });
  const tools = [...el.tools.values()];
  const literal = JSON.parse(JSON.stringify(tools[0]));
  literal.tool_config.api_schema.request_headers.Authorization = `Bearer ${SECRET}`;
  expect(checkTestAgent(el.agents.get(agent_id), [literal, ...tools.slice(1)]).checks.tool_headers).toBe(false);
});

test('an ElevenLabs error that echoes the request never carries the secret into the thrown message', async () => {
  const fetchImpl = async (url, { method, body }) => {
    if (method === 'GET') return { ok: true, status: 200, json: async () => ({ secrets: [] }), text: async () => '' };
    return { ok: false, status: 422, json: async () => ({}), text: async () => `{"detail":[{"input":${body}}]}` };
  };
  const err = await ensureTestAgent({ key: 'k', secret: SECRET, fetchImpl }).catch(e => e);
  expect(err.message).toMatch(/422/);
  expect(err.message).not.toContain(SECRET);
});
