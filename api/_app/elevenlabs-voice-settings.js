/**
 * ElevenLabs Voice Settings API - Vercel Serverless Function
 * GET  /api/elevenlabs-voice-settings - Fetch current voice config from agent
 * PATCH /api/elevenlabs-voice-settings - Update voice/settings on existing agent
 */

const { supabaseAdmin } = require('./_lib/supabase');
const { verifyAuth } = require('./_lib/auth');
const { checkSubscription, requireFeature } = require('./_lib/subscription-middleware');
const { createSecureLogger } = require('./_lib/secure-logger');
const { validateElevenLabsVoiceId } = require('./_lib/validation');
const { buildFirstMessage } = require('./_lib/voice-first-message');
const { compatibleTtsModel, summaryLanguageFor } = require('./_lib/elevenlabs-voice-config');
const { setInternalCors, handlePreflight } = require('./_lib/cors');
const { checkAndApplyRateLimit } = require('./_lib/rate-limit');
const logger = createSecureLogger('VoiceSettings');

const DEFAULT_VOICE_SETTINGS = {
  stability: 0.5,
  similarity_boost: 0.75,
  style: 0.0,
  speed: 1.0
};

function buildStoredVoiceResponse(restaurant, overrides = {}) {
  return {
    voice_id: restaurant?.voice_id || null,
    voice_name: null,
    language: restaurant?.agent_language || 'en',
    tts_model_id: 'eleven_flash_v2_5',
    voice_settings: DEFAULT_VOICE_SETTINGS,
    agent_id: restaurant?.elevenlabs_agent_id || null,
    restaurant_name: restaurant?.restaurant_name || null,
    agent_updated_at: restaurant?.updated_at || null,
    ...overrides
  };
}

module.exports = async (req, res) => {
  // CORS headers
  setInternalCors(req, res);

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  const rateLimited = await checkAndApplyRateLimit(req, res, 'elevenlabs_voice_settings', 30, 60);
  if (rateLimited) return;

  // Verify authentication
  const authResult = await verifyAuth(req, { required: true });
  if (authResult.error) {
    return res.status(authResult.status || 401).json({ success: false, error: authResult.error });
  }
  req.user = authResult.user;

  // Founder-only maintenance, not a tenant route: compare every restaurant's
  // own agent with agent_language, or bring one agent in sync. The ElevenLabs
  // key exists only on the server (sensitive on Vercel), so this is the only
  // way to replay a database language change to the agent (2026-11-12).
  const adminAction = String(req.query?.action || '');
  if (['admin_language_report', 'admin_language_sync', 'admin_tools_report', 'admin_tools_sync',
    'admin_tools_orphans', 'admin_tools_orphans_delete',
    'admin_agents_orphans', 'admin_agents_orphans_delete', 'admin_test_agent'].includes(adminAction)) {
    return handleAdminLanguage(req, res, adminAction);
  }

  // Check subscription + voice_ai feature access (Growth+ only)
  let subscriptionChecked = false;
  await checkSubscription(req, res, () => { subscriptionChecked = true; });
  if (!subscriptionChecked) return;

  let featureAllowed = false;
  requireFeature('voice_ai')(req, res, () => { featureAllowed = true; });
  if (!featureAllowed) return;

  if (req.method === 'POST' && req.query.action === 'refresh_prompt') {
    return handleRefreshPrompt(req, res);
  } else if (req.method === 'GET') {
    return handleGet(req, res);
  } else if (req.method === 'PATCH') {
    return handlePatch(req, res);
  } else {
    return res.status(405).json({
      success: false,
      error: 'Method not allowed. Use GET, PATCH, or POST?action=refresh_prompt.'
    });
  }
};

/**
 * POST ?action=refresh_prompt — Repair the saved persona, including its opening line.
 */
async function handleRefreshPrompt(req, res) {
  try {
    if (!process.env.ELEVENLABS_API_KEY) {
      return res.status(200).json({
        success: true,
        skipped: true,
        reason: 'elevenlabs_not_configured'
      });
    }

    const { refreshVoiceAgentPrompt } = require('./_services/voiceAgentService');
    const result = await refreshVoiceAgentPrompt(req.user?.restaurant_id, { syncFirstMessage: true });
    return res.status(200).json({ success: true, ...result });
  } catch (error) {
    logger.error('[VoiceSettings] refresh_prompt error:', error);
    return res.status(500).json({ success: false, error: 'Failed to refresh prompt' });
  }
}

/**
 * GET - Fetch current voice configuration from the ElevenLabs agent.
 */
async function handleGet(req, res) {
  try {
    const restaurantId = req.user?.restaurant_id;
    // Query restaurant_config (restaurant_id = restaurant_config.id)
    const { data: restaurant, error: dbError } = await supabaseAdmin
      .schema('restaurant')
      .from('restaurant_config')
      .select('id, restaurant_name, elevenlabs_agent_id, voice_id, agent_language, updated_at')
      .eq('id', restaurantId)
      .maybeSingle();

    if (dbError) {
      logger.error('[VoiceSettings] DB error fetching restaurant:', dbError);
      return res.status(500).json({ success: false, error: 'Database error' });
    }

    if (!restaurant || !restaurant.elevenlabs_agent_id) {
      // No agent configured yet — return empty defaults so page can render setup UI
      return res.status(200).json({
        success: true,
        data: {
          voice_id: null,
          voice_name: null,
          language: 'en',
          tts_model_id: 'eleven_turbo_v2_5',
          voice_settings: DEFAULT_VOICE_SETTINGS,
          agent_id: null,
          restaurant_name: restaurant?.restaurant_name || null,
          agent_updated_at: null,
          source: 'not_configured'
        }
      });
    }

    if (!process.env.ELEVENLABS_API_KEY) {
      logger.warn('[VoiceSettings] ElevenLabs API key missing, returning stored settings only');
      return res.status(200).json({
        success: true,
        data: buildStoredVoiceResponse(restaurant, { source: 'database_only' })
      });
    }

    // Fetch agent config from ElevenLabs
    const agentResponse = await fetch(
      `https://api.elevenlabs.io/v1/convai/agents/${restaurant.elevenlabs_agent_id}`,
      {
        method: 'GET',
        headers: {
          'xi-api-key': process.env.ELEVENLABS_API_KEY,
          'Content-Type': 'application/json'
        }
      }
    );

    if (!agentResponse.ok) {
      const errorText = await agentResponse.text();
      logger.error('[VoiceSettings] Failed to fetch agent:', agentResponse.status, errorText);
      // Return what we have from DB even if agent fetch fails
      return res.status(200).json({
        success: true,
        data: buildStoredVoiceResponse(restaurant, { source: 'database_only' })
      });
    }

    const agent = await agentResponse.json();
    const ttsConfig = agent.conversation_config?.tts || {};
    const agentConfig = agent.conversation_config?.agent || {};

    return res.status(200).json({
      success: true,
      data: {
        voice_id: ttsConfig.voice_id || restaurant.voice_id || null,
        voice_name: restaurant.agent_voice_name || null, // stored on save, not available from ElevenLabs agent API
        language: agentConfig.language || restaurant.agent_language || 'en',
        tts_model_id: ttsConfig.model_id || restaurant.tts_model_id || 'eleven_turbo_v2_5',
        voice_settings: {
          stability: ttsConfig.stability ?? restaurant.voice_settings?.stability ?? 0.5,
          similarity_boost: ttsConfig.similarity_boost ?? restaurant.voice_settings?.similarity_boost ?? 0.75,
          style: ttsConfig.style ?? restaurant.voice_settings?.style ?? 0.0,
          speed: ttsConfig.speed ?? restaurant.voice_settings?.speed ?? 1.0,
        },
        agent_id: restaurant.elevenlabs_agent_id,
        agent_name: agent.name || null,
        restaurant_name: restaurant.restaurant_name,
        agent_updated_at: restaurant.updated_at,
        created_at: agent.metadata?.created_at || null,
        source: 'agent_api'
      }
    });
  } catch (error) {
    logger.error('[VoiceSettings GET] Error:', error);
    return res.status(500).json({
      success: false,
      error: 'Failed to fetch voice settings'
    });
  }
}

function voiceAdminEmails() {
  return String(process.env.VOICE_ADMIN_EMAILS || process.env.PROSPECTING_ADMIN_EMAILS || 'stefanogebara@gmail.com')
    .split(',').map(value => value.trim().toLowerCase()).filter(Boolean);
}

function languageRow(config, plan) {
  // Never return prompts or greetings: the report is for comparison only.
  return {
    restaurant_id: config.id,
    restaurant_name: config.restaurant_name,
    agent_language: config.agent_language,
    agent: { language: plan.current?.language ?? null, model: plan.current?.model ?? null, summary: plan.current?.summary ?? null },
    status: plan.status,
    reasons: plan.reasons,
  };
}

async function handleAdminLanguage(req, res, action) {
  const email = String(req.user?.email || '').toLowerCase();
  if (!email || !voiceAdminEmails().includes(email)) {
    logger.warn('[VoiceSettings] admin language action denied');
    return res.status(403).json({ success: false, error: 'Forbidden' });
  }
  const key = process.env.ELEVENLABS_API_KEY;
  if (!key) return res.status(503).json({ success: false, error: 'ElevenLabs is unavailable' });
  const { planLanguageSync, fetchAgent, syncAgentLanguage, CONFIG_COLUMNS } = require('./_lib/elevenlabs-language-sync');
  const configs = () => supabaseAdmin.schema('restaurant').from('restaurant_config').select(CONFIG_COLUMNS);

  if (action === 'admin_tools_orphans' || action === 'admin_tools_orphans_delete') {
    return handleAdminOrphanTools(req, res, action, { key });
  }
  if (action === 'admin_agents_orphans' || action === 'admin_agents_orphans_delete') {
    return handleAdminOrphanAgents(req, res, action, { key });
  }
  if (action === 'admin_test_agent') return handleAdminTestAgent(req, res, { key });
  if (action === 'admin_tools_report' || action === 'admin_tools_sync') {
    return handleAdminTools(req, res, action, { key, configs, fetchAgent });
  }

  if (action === 'admin_language_report') {
    if (req.method !== 'GET') return res.status(405).json({ success: false, error: 'Use GET' });
    const { data, error } = await configs().not('elevenlabs_agent_id', 'is', null);
    if (error || !Array.isArray(data)) return res.status(500).json({ success: false, error: 'Database error' });
    const rows = [];
    for (let i = 0; i < data.length; i += 5) {
      rows.push(...await Promise.all(data.slice(i, i + 5).map(async config => {
        try {
          return languageRow(config, planLanguageSync(config, await fetchAgent(config.elevenlabs_agent_id, key)));
        } catch (fetchError) {
          return languageRow(config, { status: 'error', reasons: [fetchError.message], current: {} });
        }
      })));
    }
    return res.status(200).json({ success: true, rows });
  }

  if (req.method !== 'POST') return res.status(405).json({ success: false, error: 'Use POST' });
  const restaurantId = String(req.query?.restaurant_id || '');
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(restaurantId)) {
    return res.status(400).json({ success: false, error: 'restaurant_id must be a UUID' });
  }
  const { data: config, error } = await configs().eq('id', restaurantId).maybeSingle();
  if (error) return res.status(500).json({ success: false, error: 'Database error' });
  if (!config?.elevenlabs_agent_id) return res.status(404).json({ success: false, error: 'Restaurant has no own agent' });
  try {
    const result = await syncAgentLanguage(config, key);
    logger.info('[VoiceSettings] admin language sync', { restaurant_id: restaurantId, changed: result.changed });
    return res.status(200).json({ success: true, changed: result.changed,
      before: languageRow(config, result.before), after: languageRow(config, result.after) });
  } catch (syncError) {
    logger.error('[VoiceSettings] admin language sync failed:', syncError.message);
    return res.status(502).json({ success: false, error: syncError.message });
  }
}

// Tools of a restaurant's own agent vs. the current definitions (audit F4).
// Report: one row per agent, no URLs or secrets. Sync: one restaurant.
async function handleAdminTools(req, res, action, { key, configs, fetchAgent }) {
  const { syncAgentTools } = require('./_lib/elevenlabs-tool-sync');
  const { buildToolDefinitions } = require('./_services/elevenlabsAgentService');
  const columns = 'id, restaurant_name, elevenlabs_agent_id, elevenlabs_webhook_secret';
  const toolRow = (config, result) => ({
    restaurant_id: config.id,
    restaurant_name: config.restaurant_name,
    status: result.status,
    reasons: result.reasons,
  });
  const run = async (config, apply) => {
    const agent = await fetchAgent(config.elevenlabs_agent_id, key);
    return syncAgentTools(config, agent, key, { buildToolDefinitions, apply });
  };

  if (action === 'admin_tools_report') {
    if (req.method !== 'GET') return res.status(405).json({ success: false, error: 'Use GET' });
    const { data, error } = await supabaseAdmin.schema('restaurant').from('restaurant_config')
      .select(columns).not('elevenlabs_agent_id', 'is', null);
    if (error || !Array.isArray(data)) return res.status(500).json({ success: false, error: 'Database error' });
    const rows = [];
    for (let i = 0; i < data.length; i += 4) {
      rows.push(...await Promise.all(data.slice(i, i + 4).map(async config => {
        try {
          const { plan } = await run(config, false);
          return toolRow(config, plan);
        } catch (readError) {
          return toolRow(config, { status: 'error', reasons: [readError.message] });
        }
      })));
    }
    return res.status(200).json({ success: true, rows });
  }

  if (req.method !== 'POST') return res.status(405).json({ success: false, error: 'Use POST' });
  const restaurantId = String(req.query?.restaurant_id || '');
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(restaurantId)) {
    return res.status(400).json({ success: false, error: 'restaurant_id must be a UUID' });
  }
  const { data: config, error } = await supabaseAdmin.schema('restaurant').from('restaurant_config')
    .select(columns).eq('id', restaurantId).maybeSingle();
  if (error) return res.status(500).json({ success: false, error: 'Database error' });
  if (!config?.elevenlabs_agent_id) return res.status(404).json({ success: false, error: 'Restaurant has no own agent' });
  try {
    const result = await run(config, true);
    logger.info('[VoiceSettings] admin tools sync', { restaurant_id: restaurantId, changed: result.changed });
    return res.status(200).json({ success: true, changed: result.changed,
      before: toolRow(config, result.plan), after: toolRow(config, result.after || result.plan) });
  } catch (syncError) {
    logger.error('[VoiceSettings] admin tools sync failed:', syncError.message);
    return res.status(502).json({ success: false, error: syncError.message });
  }
}

// Leftover ElevenLabs tools of restaurants that no longer exist (2026-11-15).
// GET admin_tools_orphans: read-only buckets of the whole tool list (ids and
// counts only; no URLs or secrets). POST admin_tools_orphans_delete with
// { bucket, tool_ids } (at most 25): every rule is re-checked on the server
// for every id before a force delete (api/_lib/elevenlabs-tool-cleanup.js).
const ORPHAN_BUCKETS = ['missing_restaurant', 'unscoped'];
const ORPHAN_BATCH = 25;

async function handleAdminOrphanTools(req, res, action, { key }) {
  const { listAllTools, classifyTools, cleanupTool } = require('./_lib/elevenlabs-tool-cleanup');
  const { data: rows, error } = await supabaseAdmin.schema('restaurant').from('restaurant_config').select('id');
  if (error || !Array.isArray(rows)) return res.status(500).json({ success: false, error: 'Database error' });
  const existingIds = new Set(rows.map(row => row.id));

  if (action === 'admin_tools_orphans') {
    if (req.method !== 'GET') return res.status(405).json({ success: false, error: 'Use GET' });
    try {
      const classified = classifyTools(await listAllTools(key), existingIds);
      return res.status(200).json({ success: true, ...classified });
    } catch (listError) {
      logger.error('[VoiceSettings] admin orphan tools list failed:', listError.message);
      return res.status(502).json({ success: false, error: listError.message });
    }
  }

  if (req.method !== 'POST') return res.status(405).json({ success: false, error: 'Use POST' });
  const bucket = String(req.body?.bucket || '');
  const ids = Array.isArray(req.body?.tool_ids) ? [...new Set(req.body.tool_ids.map(String))] : [];
  if (!ORPHAN_BUCKETS.includes(bucket)) return res.status(400).json({ success: false, error: 'bucket must be missing_restaurant or unscoped' });
  if (!ids.length || ids.length > ORPHAN_BATCH) return res.status(400).json({ success: false, error: `send 1 to ${ORPHAN_BATCH} tool_ids` });

  const ctx = { key, bucket, existingIds, fetchImpl: fetch, agentCache: new Map() };
  const results = [];
  for (let i = 0; i < ids.length; i += 4) {
    results.push(...await Promise.all(ids.slice(i, i + 4).map(id => cleanupTool(id, ctx))));
  }
  const summary = { deleted: 0, already_gone: 0, kept_in_use: 0, refused: 0, failed: 0, dependent_agent_statuses: {} };
  for (const result of results) {
    summary[result.outcome] += 1;
    for (const [status, n] of Object.entries(result.agentStatuses || {})) {
      summary.dependent_agent_statuses[status] = (summary.dependent_agent_statuses[status] || 0) + n;
    }
  }
  logger.info('[VoiceSettings] admin orphan tools delete', { bucket, ...summary });
  return res.status(200).json({ success: true, summary, results });
}

// Old agents of restaurants that no longer exist (2026-11-16). GET
// admin_agents_orphans?cursor=: read-only classification of one page of
// agents (20). POST admin_agents_orphans_delete { agent_ids } (at most 5):
// each agent is re-checked on the server and deleted without force
// (api/_lib/elevenlabs-agent-cleanup.js). Only agent names and buckets are
// returned.
const ORPHAN_AGENT_BATCH = 5;

async function handleAdminOrphanAgents(req, res, action, { key }) {
  const cleanup = require('./_lib/elevenlabs-agent-cleanup');
  const { data: rows, error } = await supabaseAdmin.schema('restaurant').from('restaurant_config').select('id, elevenlabs_agent_id');
  if (error || !Array.isArray(rows)) return res.status(500).json({ success: false, error: 'Database error' });
  const base = {
    key,
    fetchImpl: fetch,
    now: Date.now(),
    existingIds: new Set(rows.map(row => row.id)),
    linkedIds: new Set(rows.map(row => row.elevenlabs_agent_id).filter(Boolean)),
    envIds: cleanup.appSettingAgentIds(),
  };

  try {
    base.phoneIds = await cleanup.phoneAgentIds(key);
    if (action === 'admin_agents_orphans') {
      if (req.method !== 'GET') return res.status(405).json({ success: false, error: 'Use GET' });
      const cursor = typeof req.query?.cursor === 'string' ? req.query.cursor.slice(0, 500) : '';
      const page = await cleanup.listAgentsPage(key, cursor);
      const out = [];
      for (let i = 0; i < page.agents.length; i += 2) {
        out.push(...await Promise.all(page.agents.slice(i, i + 2).map(async agent => {
          const verdict = cleanup.classifyAgent(agent, await cleanup.toolsUsedBy(agent.agent_id, key), base);
          return { agent_id: agent.agent_id, name: agent.name, bucket: verdict.bucket, reason: verdict.reason || null,
            missing_restaurants: verdict.restaurantIds ? verdict.restaurantIds.length : 0 };
        })));
      }
      return res.status(200).json({ success: true, rows: out, next_cursor: page.next_cursor });
    }

    if (req.method !== 'POST') return res.status(405).json({ success: false, error: 'Use POST' });
    const ids = Array.isArray(req.body?.agent_ids) ? [...new Set(req.body.agent_ids.map(String))] : [];
    if (!ids.length || ids.length > ORPHAN_AGENT_BATCH) {
      return res.status(400).json({ success: false, error: `send 1 to ${ORPHAN_AGENT_BATCH} agent_ids` });
    }
    const results = [];
    for (const id of ids) results.push(await cleanup.cleanupAgent(id, base));
    const summary = results.reduce((acc, r) => { acc[r.outcome] = (acc[r.outcome] || 0) + 1; return acc; }, {});
    logger.info('[VoiceSettings] admin orphan agents delete', summary);
    return res.status(200).json({ success: true, summary, results });
  } catch (cleanupError) {
    logger.error('[VoiceSettings] admin orphan agents failed:', cleanupError.message);
    return res.status(502).json({ success: false, error: cleanupError.message });
  }
}

// admin_test_agent: the demos' one shared test agent (_lib/elevenlabs-test-agent.js).
// GET reads it back and reports the checks. POST creates it when no id is set,
// otherwise brings the configured agent back to the expected setup. The tool
// secret never leaves the server: only its presence is reported.
async function handleAdminTestAgent(req, res, { key }) {
  const testAgent = require('./_lib/elevenlabs-test-agent');
  const secret = require('./_lib/voice-test-agent').testToolSecret();
  const agentId = String(process.env.ELEVENLABS_TEST_AGENT_ID || '').trim();
  const settings = { secret_set: testAgent.usableSecret(secret), agent_id_set: Boolean(agentId) };
  try {
    if (req.method === 'GET') {
      if (!agentId) return res.status(200).json({ success: true, ...settings, agent: null });
      const { agent, tools } = await testAgent.readTestAgent({ key, agentId });
      return res.status(200).json({ success: true, ...settings,
        agent: { agent_id: agentId, name: agent?.name, ...testAgent.checkTestAgent(agent, tools) } });
    }
    if (req.method !== 'POST') return res.status(405).json({ success: false, error: 'Use GET or POST' });
    if (!settings.secret_set) {
      return res.status(409).json({ success: false, ...settings, error: 'Add ELEVENLABS_TEST_TOOL_SECRET on Vercel first (32+ characters), then deploy' });
    }
    const result = await testAgent.ensureTestAgent({ key, secret, agentId: agentId || undefined });
    logger.info('[VoiceSettings] admin test agent ensured', { created: result.created, ok: result.ok });
    return res.status(200).json({ success: true, ...settings, agent: result });
  } catch (testAgentError) {
    logger.error('[VoiceSettings] admin test agent failed:', testAgentError.message);
    return res.status(502).json({ success: false, ...settings, error: testAgentError.message });
  }
}

/**
 * PATCH - Update voice and/or settings on the existing ElevenLabs agent.
 */
async function handlePatch(req, res) {
  try {
    const {
      voice_id,
      voice_name,
      language,
      voice_settings,
      tts_model_id
    } = req.body || {};

    const restaurantId = req.user?.restaurant_id;
    // Query restaurant_config (restaurant_id = restaurant_config.id)
    const { data: restaurant, error: dbError } = await supabaseAdmin
      .schema('restaurant')
      .from('restaurant_config')
      .select('id, restaurant_name, elevenlabs_agent_id, agent_language, agent_greeting, country, ai_config')
      .eq('id', restaurantId)
      .maybeSingle();

    if (dbError) {
      logger.error('[VoiceSettings] DB error on PATCH:', dbError);
      return res.status(500).json({ success: false, error: 'Database error' });
    }

    if (!restaurant || !restaurant.elevenlabs_agent_id) {
      return res.status(400).json({
        success: false,
        error: 'No ElevenLabs agent configured. Complete onboarding first.'
      });
    }

    // Validate voice_id format if provided — prevents path traversal via agent update payload
    if (voice_id) {
      const voiceIdValidation = validateElevenLabsVoiceId(voice_id);
      if (!voiceIdValidation.valid) {
        return res.status(400).json({
          success: false,
          error: voiceIdValidation.error
        });
      }
    }

    if (!process.env.ELEVENLABS_API_KEY) {
      return res.status(503).json({
        success: false,
        error: 'ElevenLabs is unavailable. Voice settings were not saved.'
      });
    }

    // Build PATCH payload for agent update
    const patchPayload = {
      conversation_config: {}
    };

    let effectiveModel = tts_model_id;
    if (language) {
      // Read the current model rather than replacing an already compatible
      // selection. A language and its required model must land in one PATCH.
      let currentAgent;
      try {
        const currentResponse = await fetch(
          `https://api.elevenlabs.io/v1/convai/agents/${restaurant.elevenlabs_agent_id}`,
          { method: 'GET', headers: { 'xi-api-key': process.env.ELEVENLABS_API_KEY }, signal: AbortSignal.timeout(10_000) }
        );
        if (!currentResponse.ok) throw new Error('Agent configuration unavailable');
        currentAgent = await currentResponse.json();
        const currentModel = currentAgent.conversation_config?.tts?.model_id;
        if (!effectiveModel && (typeof currentModel !== 'string' || !currentModel)) {
          throw new Error('Agent TTS model missing');
        }
        const chosenModel = effectiveModel || currentModel;
        const compatibleModel = compatibleTtsModel(language, chosenModel);
        if (compatibleModel !== chosenModel) effectiveModel = compatibleModel;
      } catch (readError) {
        logger.error('[VoiceSettings PATCH] Failed to read current agent:', readError);
        return res.status(502).json({ success: false, error: 'Could not read the current voice configuration. Please retry.' });
      }
      patchPayload.platform_settings = {
        summary_language: summaryLanguageFor(language, currentAgent.platform_settings?.summary_language, restaurant),
      };
    }

    // Update TTS settings
    const ttsUpdates = {};
    if (voice_id) {
      ttsUpdates.voice_id = voice_id;
    }
    if (effectiveModel) {
      ttsUpdates.model_id = effectiveModel;
    }
    if (voice_settings) {
      if (voice_settings.stability !== undefined) ttsUpdates.stability = voice_settings.stability;
      if (voice_settings.similarity_boost !== undefined) ttsUpdates.similarity_boost = voice_settings.similarity_boost;
      if (voice_settings.style !== undefined) ttsUpdates.style = voice_settings.style;
      if (voice_settings.speed !== undefined) ttsUpdates.speed = voice_settings.speed;
    }
    if (Object.keys(ttsUpdates).length > 0) {
      patchPayload.conversation_config.tts = ttsUpdates;
    }

    // Update language
    if (language) patchPayload.conversation_config.agent = { language };

    // Keep owner-authored opening text unchanged; only regenerate the default.
    if (language && language !== restaurant.agent_language) {
      patchPayload.conversation_config.agent.first_message = buildFirstMessage({
        restaurant_name: restaurant.restaurant_name,
        language,
        custom_greeting: restaurant.agent_greeting,
      });
    }

    // ElevenLabs is the live source of truth. Do not claim a local-only save:
    // there is no worker that later replays those settings to the agent.
    let patchResponse;
    try {
      patchResponse = await fetch(
        `https://api.elevenlabs.io/v1/convai/agents/${restaurant.elevenlabs_agent_id}`,
        {
          method: 'PATCH',
          headers: {
            'xi-api-key': process.env.ELEVENLABS_API_KEY,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify(patchPayload),
          signal: AbortSignal.timeout(15_000)
        }
      );
    } catch (syncError) {
      logger.error('[VoiceSettings PATCH] ElevenLabs sync exception:', syncError);
      return res.status(502).json({ success: false, error: 'ElevenLabs could not save these voice settings. Please retry.' });
    }
    if (!patchResponse.ok) {
      logger.error('[VoiceSettings PATCH] ElevenLabs rejected update:', patchResponse.status);
      return res.status(502).json({ success: false, error: 'ElevenLabs rejected these voice settings. Please retry.' });
    }

    const dbUpdates = { updated_at: new Date().toISOString() };
    if (voice_id) dbUpdates.voice_id = voice_id;
    if (language) dbUpdates.agent_language = language;
    const { error: updateError } = await supabaseAdmin
      .schema('restaurant')
      .from('restaurant_config')
      .update(dbUpdates)
      .eq('id', restaurantId);
    if (updateError) {
      logger.error('[VoiceSettings PATCH] DB update failed after ElevenLabs save:', updateError);
      return res.status(500).json({
        success: false,
        provider_updated: true,
        error: 'The voice agent was updated, but local settings could not be saved. Refresh before retrying.'
      });
    }

    return res.status(200).json({
      success: true,
      message: 'Voice settings updated successfully',
      data: {
        voice_id: voice_id || null,
        language: language || null,
        voice_settings: voice_settings || null,
        tts_model_id: effectiveModel || null,
        agent_updated_at: dbUpdates.updated_at
      }
    });
  } catch (error) {
    logger.error('[VoiceSettings PATCH] Error:', error);
    return res.status(500).json({
      success: false,
      error: 'Failed to update voice settings'
    });
  }
}
