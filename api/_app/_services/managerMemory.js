const { supabaseAdmin } = require('../_lib/supabase');
const { OpenAI } = require('openai');
const { createSecureLogger } = require('../_lib/secure-logger');
const logger = createSecureLogger('manager-memory');

let openaiClient = null;
function getOpenAI() {
  if (!process.env.OPENAI_API_KEY) {
    throw new Error('OPENAI_API_KEY not configured');
  }
  if (!openaiClient) openaiClient = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
  return openaiClient;
}

async function embedText(text) {
  if (!text || typeof text !== 'string') {
    throw new Error('Text is required for embedding generation');
  }
  const res = await getOpenAI().embeddings.create({
    model: 'text-embedding-ada-002',
    input: text.slice(0, 8000),
  });
  return res.data[0].embedding;
}

// Os valores que a tabela aceita (CHECK em supabase/migrations/20260301_manager_agent.sql;
// o teste compara as duas listas). Quem grava com outro valor perde a memória: foi assim
// que entrevista, documento, CSV e estratégia nunca salvaram nada até 24/12/2026.
const MEMORY_TYPES = ['fact', 'episode', 'insight', 'preference'];
const MEMORY_CATEGORIES = ['menu', 'staff', 'guest', 'policy', 'finance', 'ops', 'general'];
const MEMORY_SOURCES = ['onboarding_interview', 'document_upload', 'conversation', 'system'];

function assertAccepted(field, value, accepted) {
  if (!accepted.includes(value)) {
    throw new Error(`manager_memory.${field} não aceita "${value}" (aceita: ${accepted.join(', ')})`);
  }
}

/**
 * ATENÇÃO ao `type`: a base de conhecimento da recepcionista por voz, que fala com o
 * CLIENTE, lê o que é 'fact'. Informação interna do negócio entra como 'insight'.
 */
async function writeMemory(restaurantId, type, category, content, source, importance = 5) {
  assertAccepted('type', type, MEMORY_TYPES);
  assertAccepted('category', category, MEMORY_CATEGORIES);
  assertAccepted('source', source, MEMORY_SOURCES);
  const embedding = await embedText(content);
  const { error } = await supabaseAdmin.from('manager_memory').insert({
    restaurant_id: restaurantId,
    type,
    category,
    content,
    source,
    importance,
    embedding,
  });
  if (error) {
    logger.error('writeMemory failed', { restaurantId, error: error.message });
    throw new Error(error.message);
  }
}

async function retrieveRelevantMemories(restaurantId, query, limit = 10) {
  try {
    const embedding = await embedText(query);
    const { data, error } = await supabaseAdmin.rpc('match_manager_memories', {
      p_restaurant_id: restaurantId,
      p_embedding: embedding,
      p_limit: limit,
    });
    if (error) {
      logger.error('retrieveRelevantMemories failed', { restaurantId, error: error.message });
      return [];
    }
    return data || [];
  } catch (err) {
    logger.warn('retrieveRelevantMemories skipped (embedding unavailable)', { restaurantId, error: err.message });
    return [];
  }
}

/**
 * Seed manager_memory from interview extracted_knowledge + restaurant_profile.
 * Called after persona generation completes.
 *
 * Maps interview topics → memory categories, and keeps the internal ones away from guests.
 * Skips if memories already exist from this source to avoid duplicates.
 */
const TOPIC_TO_CATEGORY = {
  cuisine_identity: 'menu',
  atmosphere_vibe: 'general',
  signature_dishes: 'menu',
  guest_experience: 'guest',
  unique_differentiators: 'general',
  communication_style: 'policy',
  special_occasions: 'guest',
  things_to_know: 'general',
  operations_philosophy: 'ops',
  team_culture: 'staff',
  business_goals: 'finance',
  ai_expectations: 'policy',
};

// O que o cliente pode ouvir. Tópico fora daqui, inclusive um novo, fica só com o gerente.
const GUEST_SAFE_TOPICS = new Set([
  'cuisine_identity',
  'atmosphere_vibe',
  'signature_dishes',
  'unique_differentiators',
  'special_occasions',
]);

const INTERVIEW_SOURCE = 'onboarding_interview';

async function seedManagerMemoryFromInterview(restaurantId, extractedKnowledge, restaurantProfile) {
  if (!restaurantId) return { seeded: 0 };

  // Check if already seeded (avoid duplicates)
  const { count } = await supabaseAdmin
    .from('manager_memory')
    .select('id', { count: 'exact', head: true })
    .eq('restaurant_id', restaurantId)
    .eq('source', INTERVIEW_SOURCE);

  if (count > 0) {
    logger.info('Manager memory already seeded from interview', { restaurantId, existing: count });
    return { seeded: 0, skipped: true };
  }

  const writes = [];
  const seed = (type, category, content, importance, label) => writes.push(
    writeMemory(restaurantId, type, category, content, INTERVIEW_SOURCE, importance).then(
      () => true,
      (err) => {
        logger.warn('seedMemory write failed', { restaurantId, label, error: err.message });
        return false;
      },
    ),
  );

  // Seed from extracted_knowledge (topic → facts array)
  if (extractedKnowledge && typeof extractedKnowledge === 'object') {
    for (const [topicId, facts] of Object.entries(extractedKnowledge)) {
      if (!Array.isArray(facts)) continue;
      const category = TOPIC_TO_CATEGORY[topicId] || 'general';
      const type = GUEST_SAFE_TOPICS.has(topicId) ? 'fact' : 'insight';
      for (const fact of facts) {
        if (typeof fact === 'string' && fact.trim()) {
          seed(type, category, fact.trim(), 7, topicId);
        }
      }
    }
  }

  // Seed high-level identity from restaurant_profile
  if (restaurantProfile) {
    if (restaurantProfile.persona_summary) {
      seed('insight', 'general', restaurantProfile.persona_summary, 9, 'persona_summary');
    }
    if (restaurantProfile.cuisine_identity?.philosophy) {
      seed('fact', 'menu', `Cooking philosophy: ${restaurantProfile.cuisine_identity.philosophy}`, 8, 'philosophy');
    }
  }

  const seeded = (await Promise.all(writes)).filter(Boolean).length;
  logger.info('Manager memory seeded from interview', { restaurantId, seeded, failed: writes.length - seeded });
  return { seeded };
}

module.exports = {
  writeMemory,
  retrieveRelevantMemories,
  embedText,
  seedManagerMemoryFromInterview,
  MEMORY_TYPES,
  MEMORY_CATEGORIES,
  MEMORY_SOURCES,
};
