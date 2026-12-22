/**
 * The ONE shared ElevenLabs agent that answers the browser voice call of every
 * test restaurant (demo). It carries no restaurant of its own: each call sends
 * its prompt, first message and language as overrides, and the demo token as
 * the secret dynamic variable `secret__test_token`, which only the tool
 * headers ever see (see demo-voice-session.js and _lib/voice-test-agent.js).
 *
 * Built by the server because the tool header carries
 * ELEVENLABS_TEST_TOOL_SECRET, which must never be typed into a dashboard.
 * Nothing here returns or logs that secret.
 *
 * The header does not hold the secret itself. It points at an ElevenLabs
 * workspace secret (TOOL_SECRET_NAME) that holds "Bearer <secret>". A literal
 * header value is shown in plain text in ElevenLabs call history, tool logs
 * and the tool's JSON view (seen 21/12/2026); a workspace secret is not.
 */
const { buildToolDefinitions } = require('../_services/elevenlabsAgentService');
const { END_CALL_TOOL, CLIENT_EVENTS } = require('./elevenlabs-call-setup');
const { AGENT_ASR, AGENT_TTS_MODEL } = require('./elevenlabs-voice-config');
const { productionBaseUrl } = require('./elevenlabs-tool-sync');

const BASE = 'https://api.elevenlabs.io/v1/convai';
const TEST_AGENT_NAME = 'Seatable — teste';
const MAX_CALL_SECONDS = 180;
// Held by ElevenLabs itself, whatever happens to our own counters. The daily
// limit equals demo_voice_test_global (rate-limit.js).
const CALL_LIMITS = { daily_limit: 100, agent_concurrency_limit: 5, bursting_enabled: false };
const DEFAULT_VOICE_ID = '21m00Tcm4TlvDq8ikWAM';
// Exactly what the webhook's test branch accepts (elevenlabs-webhook.js).
const TEST_TOOL_NAMES = ['get_current_datetime', 'check_availability', 'create_reservation', 'get_wait_time'];
const TOKEN_VARIABLE = 'secret__test_token';
const AGENT_ID = /^agent_[A-Za-z0-9]{10,64}$/;
// The workspace secret the tool header points at. One for the whole workspace.
const TOOL_SECRET_NAME = 'seatable_test_tool_authorization';

// Same rule as isTestAgentAuth: a secret the webhook would refuse is refused here.
function usableSecret(secret) {
  // No white space anywhere: a header value with a line break cannot be sent.
  return typeof secret === 'string' && secret.length >= 32 && !/\s/.test(secret) && !secret.startsWith('el_whsec_') &&
    secret !== process.env.CRON_SECRET && secret !== process.env.ELEVENLABS_WEBHOOK_SECRET &&
    secret !== process.env.ELEVENLABS_SHARED_TOOL_SECRET;
}

function testToolDefinitions(secretId, baseUrl = productionBaseUrl()) {
  if (typeof secretId !== 'string' || !secretId) throw new Error('A workspace secret id is required');
  // restaurantId null: no restaurant_id in any URL. The restaurant comes only from the token header.
  // No secret here: Authorization is set below as a pointer to the workspace secret.
  return buildToolDefinitions(baseUrl, null, null)
    .filter(tool => TEST_TOOL_NAMES.includes(tool.name))
    .map(tool => ({
      ...tool,
      api_schema: {
        ...tool.api_schema,
        // Every tool goes through the webhook, where the test branch lives. The
        // restaurants' get_wait_time points at /api/get-wait-time, which does
        // not know the test token.
        url: `${baseUrl}/api/elevenlabs-webhook?action=${tool.name}`,
        request_headers: {
          ...tool.api_schema.request_headers,
          Authorization: { secret_id: secretId },
          'x-test-token': { variable_name: TOKEN_VARIABLE },
        },
      },
    }));
}

function testAgentConfig(toolIds) {
  return {
    name: TEST_AGENT_NAME,
    tags: ['seatable-test'],
    conversation_config: {
      agent: {
        // Placeholder only: every call overrides prompt, first message and language.
        prompt: {
          prompt: 'You are the test receptionist of a restaurant. Every call replaces this text.',
          llm: 'gpt-4o-mini',
          tool_ids: toolIds,
          // end_call ONLY. No transfer tool: a test call must never reach a phone number.
          built_in_tools: { end_call: { ...END_CALL_TOOL, params: { ...END_CALL_TOOL.params } } },
        },
        first_message: 'Olá!',
        language: 'pt',
      },
      // The call's language override needs the language on the agent.
      language_presets: { en: { overrides: {} }, es: { overrides: {} } },
      tts: { voice_id: DEFAULT_VOICE_ID, model_id: AGENT_TTS_MODEL },
      conversation: { turn_timeout: 8, max_duration_seconds: MAX_CALL_SECONDS, client_events: [...CLIENT_EVENTS] },
      asr: { ...AGENT_ASR },
    },
    platform_settings: {
      // Without this, the agent id alone starts a call and skips our limits.
      auth: { enable_auth: true },
      call_limits: { ...CALL_LIMITS },
      overrides: {
        conversation_config_override: {
          agent: { prompt: { prompt: true }, first_message: true, language: true },
          // Lets a scripted proof run the same call in text, with no audio cost.
          conversation: { text_only: true },
        },
      },
      widget_config: { mic_muting_enabled: false, transcript_enabled: false },
    },
  };
}

async function api(fetchImpl, key, method, path, body) {
  const res = await fetchImpl(`${BASE}${path}`, {
    method,
    headers: { 'xi-api-key': key, 'Content-Type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`ElevenLabs ${method} ${path.replace(/[A-Za-z0-9_]{16,}/g, '…')} ${res.status}: ${text.slice(0, 300)}`);
  }
  return res.status === 204 ? null : res.json();
}

// What must hold on the live agent. Reads only; returns no header value.
function checkTestAgent(agent, tools) {
  const prompt = agent?.conversation_config?.agent?.prompt || {};
  const builtIn = Object.entries(prompt.built_in_tools || {}).filter(([, tool]) => tool).map(([name]) => name);
  const overrides = agent?.platform_settings?.overrides?.conversation_config_override?.agent || {};
  const limits = agent?.platform_settings?.call_limits || {};
  const names = tools.map(tool => tool?.tool_config?.name).sort();
  const headersOk = tools.every(tool => {
    const headers = tool?.tool_config?.api_schema?.request_headers || {};
    const url = String(tool?.tool_config?.api_schema?.url || '');
    // A pointer to a workspace secret, never a literal value (shown in call history).
    return typeof headers.Authorization?.secret_id === 'string' && headers['x-test-token']?.variable_name === TOKEN_VARIABLE && !/restaurant_id=/.test(url);
  });
  const checks = {
    max_call_seconds_180: agent?.conversation_config?.conversation?.max_duration_seconds === MAX_CALL_SECONDS,
    no_transfer_tool: !builtIn.some(name => name.startsWith('transfer')),
    only_end_call_built_in: builtIn.length === 1 && builtIn[0] === 'end_call',
    overrides_enabled: overrides.prompt?.prompt === true && overrides.first_message === true && overrides.language === true,
    four_test_tools: JSON.stringify(names) === JSON.stringify([...TEST_TOOL_NAMES].sort()),
    tool_headers: headersOk,
    signed_url_required: agent?.platform_settings?.auth?.enable_auth === true,
    daily_limit_100: limits.daily_limit === CALL_LIMITS.daily_limit,
    concurrency_limit_5: limits.agent_concurrency_limit === CALL_LIMITS.agent_concurrency_limit,
    bursting_off: limits.bursting_enabled === false,
  };
  return { ok: Object.values(checks).every(Boolean), checks, built_in_tools: builtIn, tools: names };
}

/**
 * Creates the workspace secret, or replaces its value. Returns its id only.
 * The stored value is the whole header value, "Bearer <secret>", because the
 * webhook compares the whole Authorization header.
 */
async function ensureToolSecret({ key, secret, fetchImpl = fetch }) {
  try {
    return await writeToolSecret({ key, secret, fetchImpl });
  } catch (err) {
    // An error body can echo the request (validation errors quote the input).
    throw new Error(String(err.message).split(secret).join('[secret]'));
  }
}

async function writeToolSecret({ key, secret, fetchImpl }) {
  const value = `Bearer ${secret}`;
  const listed = await api(fetchImpl, key, 'GET',
    `/secrets?search=${encodeURIComponent(TOOL_SECRET_NAME)}&include_dependencies=false`);
  const found = (listed?.secrets || []).find(item => item?.name === TOOL_SECRET_NAME);
  if (found?.secret_id) {
    await api(fetchImpl, key, 'PATCH', `/secrets/${found.secret_id}`, { type: 'update', name: TOOL_SECRET_NAME, value });
    return found.secret_id;
  }
  const made = await api(fetchImpl, key, 'POST', '/secrets', { type: 'new', name: TOOL_SECRET_NAME, value });
  if (!made?.secret_id) throw new Error('ElevenLabs did not return a secret id');
  return made.secret_id;
}

async function readTestAgent({ key, agentId, fetchImpl = fetch }) {
  const agent = await api(fetchImpl, key, 'GET', `/agents/${agentId}`);
  const ids = agent?.conversation_config?.agent?.prompt?.tool_ids || [];
  const tools = [];
  for (const id of ids) tools.push({ id, ...(await api(fetchImpl, key, 'GET', `/tools/${id}`)) });
  return { agent, tools };
}

/**
 * Without an agent id: creates the four tools and the agent. With one: brings
 * that agent and its tools back to the expected setup (safe to repeat, and how
 * a rotated secret reaches the tool headers). Always reads the result back.
 */
async function ensureTestAgent({ key, secret, agentId, fetchImpl = fetch }) {
  secret = typeof secret === 'string' ? secret.trim() : secret;
  if (!usableSecret(secret)) throw new Error('ELEVENLABS_TEST_TOOL_SECRET is missing or not usable');
  // The secret is written only after the agent is confirmed (or about to be created).
  const definitionsWithSecret = async () => testToolDefinitions(await ensureToolSecret({ key, secret, fetchImpl }));
  let id = agentId;
  let created = false;

  if (id) {
    if (!AGENT_ID.test(id)) throw new Error('ELEVENLABS_TEST_AGENT_ID is not an agent id');
    const { agent, tools } = await readTestAgent({ key, agentId: id, fetchImpl });
    if (agent?.name !== TEST_AGENT_NAME) throw new Error('The configured agent is not the test agent');
    const definitions = await definitionsWithSecret();
    const byName = new Map(tools.map(tool => [tool?.tool_config?.name, tool.id]));
    const toolIds = [];
    for (const definition of definitions) {
      const existing = byName.get(definition.name);
      if (existing) {
        await api(fetchImpl, key, 'PATCH', `/tools/${existing}`, { tool_config: definition });
        toolIds.push(existing);
      } else {
        const made = await api(fetchImpl, key, 'POST', '/tools', { tool_config: definition });
        toolIds.push(made.id || made.tool_id);
      }
    }
    const { name: _name, tags: _tags, ...config } = testAgentConfig(toolIds);
    await api(fetchImpl, key, 'PATCH', `/agents/${id}`, config);
  } else {
    const definitions = await definitionsWithSecret();
    const toolIds = [];
    for (const definition of definitions) {
      const made = await api(fetchImpl, key, 'POST', '/tools', { tool_config: definition });
      toolIds.push(made.id || made.tool_id);
    }
    const made = await api(fetchImpl, key, 'POST', '/agents/create', testAgentConfig(toolIds));
    id = made.agent_id;
    created = true;
  }

  const { agent, tools } = await readTestAgent({ key, agentId: id, fetchImpl });
  return { agent_id: id, created, ...checkTestAgent(agent, tools) };
}

module.exports = {
  TEST_AGENT_NAME, TEST_TOOL_NAMES, MAX_CALL_SECONDS, TOKEN_VARIABLE, TOOL_SECRET_NAME,
  usableSecret, ensureToolSecret, testToolDefinitions, testAgentConfig, checkTestAgent, readTestAgent, ensureTestAgent,
};
