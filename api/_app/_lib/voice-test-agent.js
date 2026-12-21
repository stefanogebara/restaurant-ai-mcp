/**
 * Autenticação e resolução das chamadas de ferramenta do agente de teste
 * compartilhado do ElevenLabs (chamada de voz pelo navegador, só para
 * restaurantes de teste).
 *
 * O agente envia `Authorization: Bearer <ELEVENLABS_TEST_TOOL_SECRET>` e o
 * cabeçalho `x-test-token: <demo_token>`. O restaurante vem SEMPRE do token,
 * nunca de um id escrito pelo modelo. Inerte enquanto o segredo não existe.
 * Nunca registra o token nem o segredo.
 */
const { supabaseAdmin } = require('./supabase');
const { getRestaurantById } = require('./restaurant-loader');
const { bearerEquals } = require('./secure-compare');


// The value as pasted on Vercel can end with a line break (`openssl ... | pbcopy`
// copies one). A header cannot carry it, so every reader takes the trimmed value.
function testToolSecret() {
  return String(process.env.ELEVENLABS_TEST_TOOL_SECRET || '').trim();
}

function isTestAgentAuth(req) {
  const secret = testToolSecret();
  return secret.length >= 32 &&
    !secret.startsWith('el_whsec_') &&
    secret !== process.env.CRON_SECRET &&
    secret !== process.env.ELEVENLABS_WEBHOOK_SECRET &&
    secret !== process.env.ELEVENLABS_SHARED_TOOL_SECRET &&
    bearerEquals(req.headers?.authorization, secret);
}

async function resolveTestRestaurant(req) {
  const token = req.headers?.['x-test-token'];
  // demo_token is a uuid column: another shape cannot match a row and makes the database error.
  if (typeof token !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(token)) {
    throw new Error('Test restaurant not found');
  }
  // A validade fica na consulta: demo_expires_at nulo não passa.
  const { data, error } = await supabaseAdmin
    .schema('restaurant')
    .from('restaurant_config')
    .select('id')
    .eq('demo_token', token)
    .eq('is_demo', true)
    .gt('demo_expires_at', new Date().toISOString())
    .maybeSingle();
  if (error) throw error;
  if (!data?.id) throw new Error('Test restaurant not found');

  const restaurant = await getRestaurantById(data.id);
  if (!restaurant || restaurant.id !== data.id || restaurant.is_demo !== true) {
    throw new Error('Test restaurant not found');
  }
  return restaurant;
}

module.exports = { isTestAgentAuth, resolveTestRestaurant, testToolSecret };
