/**
 * GET /api/demo/voice-session?token=<demo_token>
 *
 * Dá ao navegador de um restaurante de teste (demo) o que ele precisa para
 * iniciar uma chamada de voz com o ÚNICO agente de teste compartilhado do
 * ElevenLabs: URL assinada, ajustes por chamada (prompt, primeira frase,
 * idioma) e uma variável secreta que leva o token às ferramentas.
 *
 * Fica inerte (503) até existirem ELEVENLABS_TEST_AGENT_ID e
 * ELEVENLABS_TEST_TOOL_SECRET. Nunca devolve o id do restaurante nem o
 * segredo das ferramentas, e nunca registra o token.
 *
 * As recusas levam um `code` que a página lê: DEMO_NOT_FOUND, IP_LIMIT,
 * DEMO_LIMIT, RATE_LIMIT, GLOBAL_LIMIT ou UNAVAILABLE.
 */
const { supabaseAdmin } = require('./_lib/supabase');
const { checkAndApplyRateLimit, checkRateLimit, getClientId } = require('./_lib/rate-limit');
const { setInternalCors, handlePreflight } = require('./_lib/cors');
const { createSecureLogger } = require('./_lib/secure-logger');
const { withinDailyLimit } = require('./_lib/demo-daily-limit');
const { buildPersonaPrompt, buildFirstMessage } = require('./_lib/persona-prompt-builder');

const logger = createSecureLogger('DemoVoiceSession');

// Each call costs money once the feature is on: 10 per token per day.
const DAILY_LIMIT = 10;

module.exports = async function handler(req, res) {
  setInternalCors(req, res);
  if (handlePreflight(req, res)) return;

  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const agentId = String(process.env.ELEVENLABS_TEST_AGENT_ID || '').trim();
  const apiKey = process.env.ELEVENLABS_API_KEY;
  if (!agentId || !require('./_lib/voice-test-agent').testToolSecret() || !apiKey) {
    return res.status(503).json({ error: 'Voice test agent not configured', code: 'UNAVAILABLE' });
  }

  if (await checkAndApplyRateLimit(req, res, 'demo-voice', { code: 'RATE_LIMIT' })) return;

  const token = req.query?.token;
  // demo_token is a uuid column: another shape cannot match a row and makes the database error.
  if (typeof token !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(token)) {
    return res.status(404).json({ error: 'Demo not found', code: 'DEMO_NOT_FOUND' });
  }

  let config;
  try {
    const { data, error } = await supabaseAdmin
      .schema('restaurant')
      .from('restaurant_config')
      .select('*')
      .eq('demo_token', token)
      .eq('is_demo', true)
      .gt('demo_expires_at', new Date().toISOString())
      .maybeSingle();
    if (error) throw error;
    config = data;
  } catch (err) {
    logger.error('Demo lookup failed', { error: err?.message || String(err) });
    return res.status(500).json({ error: 'Internal error' });
  }

  if (!config) {
    return res.status(404).json({ error: 'Demo not found', code: 'DEMO_NOT_FOUND' });
  }

  // After the token proved to be a valid test restaurant, and first of the daily
  // limits: an IP over its own limit uses up neither the demo's nor the total.
  const byIp = await checkRateLimit(getClientId(req), 'demo_voice_test_ip');
  if (!byIp.allowed) {
    return res.status(429).json({ error: 'Too Many Requests', message: byIp.message, code: 'IP_LIMIT' });
  }

  if (!(await withinDailyLimit('voice', token, DAILY_LIMIT))) {
    return res.status(429).json({
      error: 'Too Many Requests',
      message: 'Daily voice test limit reached for this demo.',
      code: 'DEMO_LIMIT',
    });
  }

  // Cost cap for all demos together. Checked last, so a demo over its own limit
  // does not use it up. If Redis fails, this count is per instance only; the
  // agent's own daily_limit at ElevenLabs (elevenlabs-test-agent.js) still holds.
  const total = await checkRateLimit('voice-test-global', 'demo_voice_test_global');
  if (!total.allowed) {
    logger.error('Daily voice test cap reached; demo calls are suspended', { limite: total.limit });
    return res.status(503).json({ error: total.message, code: 'GLOBAL_LIMIT' });
  }

  try {
    // include_conversation_id: the signature then works for one conversation only.
    const url = `https://api.elevenlabs.io/v1/convai/conversation/get-signed-url?agent_id=${encodeURIComponent(agentId)}&include_conversation_id=true`;
    const response = await fetch(url, { method: 'GET', headers: { 'xi-api-key': apiKey } });
    if (!response.ok) {
      logger.error('ElevenLabs signed URL request failed', { status: response.status });
      return res.status(502).json({ error: 'Failed to get signed URL from ElevenLabs', code: 'UNAVAILABLE' });
    }
    const { signed_url } = await response.json();

    const language = String(config.agent_language || 'pt').toLowerCase().split('-')[0];
    return res.json({
      signed_url,
      overrides: {
        agent: {
          prompt: { prompt: buildPersonaPrompt(config, { channel: 'voice', language }) },
          // A test restaurant is seeded with a generic English greeting in
          // ai_config. Only a greeting the owner wrote (agent_greeting) wins;
          // otherwise the caller hears the restaurant's name in its language.
          firstMessage: buildFirstMessage({ ...config, ai_config: { ...(config.ai_config || {}), greeting_message: undefined } }, language),
          language,
        },
      },
      dynamic_variables: { secret__test_token: token },
    });
  } catch (err) {
    logger.error('Voice session error', { error: err?.message || String(err) });
    return res.status(500).json({ error: 'Internal error' });
  }
};
