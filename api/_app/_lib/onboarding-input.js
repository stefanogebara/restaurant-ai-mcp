'use strict';

/**
 * Regras do cadastro partilhadas entre o onboarding
 * (api/_app/onboarding/complete.js) e a promoção do restaurante de teste:
 * validação, mesas, saudações, slug, progresso ao vivo e etapas de
 * configuração.
 */

const crypto = require('crypto');
const { createSecureLogger } = require('./secure-logger');
const { resolveCountryIso } = require('./country-locale');
const { runSetupStep } = require('../_services/onboardingRecovery');

const logger = createSecureLogger('Onboarding');

// ============ Input Validation ============

/**
 * @param {object} body - Corpo do pedido de cadastro
 * @returns {{errors: Array<{field: string, reason: string}>} | {input: object}}
 */
function parseOnboardingInput(body) {
  const {
    customer_email,
    restaurant_name,
    phone_number,
    email,
    restaurant_type,
    country,
    business_hours,
  } = body;

  // Validate required fields — hardened to reject empty strings and
  // obviously malformed input rather than letting them land in the DB.
  // The previous version only checked truthiness, so `"   "` and an
  // unvalidated email would pass and crash downstream lookups.
  const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  const PHONE_RE = /^\+?[0-9\s().-]{7,32}$/;
  const trimStr = (v) => (typeof v === 'string' ? v.trim() : '');

  const trimmedCustomerEmail = trimStr(customer_email);
  const trimmedRestaurantName = trimStr(restaurant_name);
  const trimmedPhone = trimStr(phone_number);
  const trimmedEmail = trimStr(email);

  const fieldErrors = [];
  if (!trimmedCustomerEmail) fieldErrors.push({ field: 'customer_email', reason: 'required' });
  else if (!EMAIL_RE.test(trimmedCustomerEmail)) fieldErrors.push({ field: 'customer_email', reason: 'invalid email format' });

  if (!trimmedRestaurantName) fieldErrors.push({ field: 'restaurant_name', reason: 'required' });
  else if (trimmedRestaurantName.length > 255) fieldErrors.push({ field: 'restaurant_name', reason: 'must be 255 characters or less' });

  if (!trimmedPhone) fieldErrors.push({ field: 'phone_number', reason: 'required' });
  else if (!PHONE_RE.test(trimmedPhone)) fieldErrors.push({ field: 'phone_number', reason: 'invalid phone format' });

  if (!trimmedEmail) fieldErrors.push({ field: 'email', reason: 'required' });
  else if (!EMAIL_RE.test(trimmedEmail)) fieldErrors.push({ field: 'email', reason: 'invalid email format' });
  // Defesa em profundidade contra o placeholder do demo: <slug>@demo.seatable.one
  // satisfaz o NOT NULL do demo e passa na regex — mas como e-mail transacional
  // do restaurante real é um buraco negro (o prefill também filtra; isto pega
  // qualquer cliente que não filtre).
  else if (trimmedEmail.toLowerCase().endsWith('@demo.seatable.one')) {
    fieldErrors.push({ field: 'email', reason: 'placeholder demo email is not a real contact address' });
  }

  const resolvedCountryIso = resolveCountryIso(country);
  if (country == null || (typeof country === 'string' && !country.trim())) {
    fieldErrors.push({ field: 'country', reason: 'required' });
  } else if (!resolvedCountryIso) {
    fieldErrors.push({ field: 'country', reason: 'unsupported country' });
  }

  if (fieldErrors.length > 0) return { errors: fieldErrors };

  // Validate and sanitize business_hours
  const HH_MM_REGEX = /^\d{2}:\d{2}$/;
  let validatedBusinessHours = Array.isArray(business_hours) ? business_hours : [];

  // Validate time format for each day
  validatedBusinessHours = validatedBusinessHours.map(day => ({
    ...day,
    open_time: HH_MM_REGEX.test(day.open_time) ? day.open_time : '11:00',
    close_time: HH_MM_REGEX.test(day.close_time) ? day.close_time : '22:00',
  }));

  // Check if at least one day has valid open/close times
  const hasAnyOpenDay = validatedBusinessHours.some(
    day => day.is_open && day.open_time && day.close_time
  );

  if (!hasAnyOpenDay) {
    logger.warn(' No open days in business_hours — applying default schedule (Mon-Sat 11:00-22:00)');
    const defaultDays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
    validatedBusinessHours = defaultDays.map(day => ({
      day,
      is_open: day !== 'Sunday',
      open_time: '11:00',
      close_time: '22:00',
    }));
  }

  // Validate restaurant_type against allowed values
  // Must include all slugified types sent by the frontend (Step1Welcome.tsx)
  const ALLOWED_RESTAURANT_TYPES = [
    'traditional', 'modern', 'fast-casual', 'fine-dining',
    'casual-dining', 'cafe', 'bar', 'bistro',
    'pizzeria', 'steakhouse', 'seafood', 'other',
    // Cozinha do enum do banco — o prefill do demo envia estes quando o
    // Google identifica a cozinha; rejeitá-los degradava para 'other'.
    'italian', 'japanese', 'mexican',
    // Variantes underscore (enum do demo) — defesa para clientes que não
    // passem pelo normalizador do wizard (ex.: onboarding-chat).
    'fine_dining', 'casual_dining', 'fast_casual',
  ];
  const validatedRestaurantType = ALLOWED_RESTAURANT_TYPES.includes(restaurant_type)
    ? restaurant_type
    : null;  // Set to null if invalid value provided

  if (restaurant_type && !validatedRestaurantType) {
    logger.warn(` Invalid restaurant_type. Must be one of: ${ALLOWED_RESTAURANT_TYPES.join(', ')}. Setting to null.`);
  }

  return {
    input: {
      customer_email: trimmedCustomerEmail,
      restaurant_name: trimmedRestaurantName,
      phone_number: trimmedPhone,
      email: trimmedEmail,
      countryIso: resolvedCountryIso,
      businessHours: validatedBusinessHours,
      restaurantType: validatedRestaurantType,
    },
  };
}

// ============ Slug Generation ============

/**
 * Generate a URL-friendly slug from a restaurant name.
 * Handles accented characters, special chars, and trims to 50 chars.
 * @param {string} name - Restaurant name
 * @returns {string} URL-safe slug
 */
function generateSlug(name) {
  return name
    .toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '') // Remove accents
    .replace(/[^a-z0-9\s-]/g, '')  // Remove special chars
    .replace(/\s+/g, '-')           // Spaces to hyphens
    .replace(/-+/g, '-')            // Collapse consecutive hyphens
    .replace(/^-|-$/g, '')          // Trim leading/trailing hyphens
    .slice(0, 50);
}

/**
 * Generate a unique slug for a restaurant, checking against existing slugs.
 * If a collision is found, appends a random 4-digit suffix.
 * @param {string} name - Restaurant name
 * @param {object} supabaseClient - Supabase client instance
 * @returns {Promise<string>} Unique slug
 */
async function generateUniqueSlug(name, supabaseClient) {
  const baseSlug = generateSlug(name);

  // Check if this slug already exists (restaurant_config is in 'restaurant' schema)
  const { data: existing } = await supabaseClient
    .schema('restaurant')
    .from('restaurant_config')
    .select('id')
    .eq('slug', baseSlug)
    .limit(1);

  if (!existing || existing.length === 0) {
    return baseSlug;
  }

  // Collision detected: append cryptographically random 4-digit suffix
  const suffix = (crypto.randomBytes(2).readUInt16BE(0) % 9000) + 1000; // 1000-9999
  const slugWithSuffix = `${baseSlug.slice(0, 45)}-${suffix}`;

  // Verify the suffixed slug is also unique (extremely unlikely collision but safe)
  const { data: existingWithSuffix } = await supabaseClient
    .schema('restaurant')
    .from('restaurant_config')
    .select('id')
    .eq('slug', slugWithSuffix)
    .limit(1);

  if (!existingWithSuffix || existingWithSuffix.length === 0) {
    return slugWithSuffix;
  }

  // Last resort: add timestamp fragment
  return `${baseSlug.slice(0, 40)}-${Date.now().toString(36).slice(-6)}`;
}

// ============ Tables ============

/**
 * @param {Array} [areas] - Áreas com mesas, como o onboarding envia
 * @returns {Array<object>} Linhas de mesa sem restaurant_id
 */
function buildTables(areas) {
  // Create new tables from areas configuration
  let tableNumber = 1;
  const tablesToInsert = [];

  for (const area of areas || []) {
    for (const tableConfig of area.tables || []) {
      for (let i = 0; i < tableConfig.count; i++) {
        tablesToInsert.push({
          table_number: tableNumber,
          capacity: tableConfig.capacity,
          location: area.name,
          status: 'available',  // Must be lowercase to match database enum
          is_active: true,
          current_service_id: null,
          is_fixed: tableConfig.is_fixed || false,  // Flexible table support
          shape: tableConfig.shape || 'square',  // Table shape from onboarding
          is_joinable: tableConfig.is_joinable !== false,  // Default to joinable
          is_fixed_seating: tableConfig.is_fixed_seating || false
        });
        tableNumber++;
      }
    }
  }

  if (tablesToInsert.length === 0) {
    logger.warn(' No tables provided in onboarding — creating 4 default tables');
    for (let i = 1; i <= 4; i++) {
      tablesToInsert.push({
        table_number: i,
        capacity: 4,
        location: 'Main',
        status: 'available',
        is_active: true,
        current_service_id: null,
        is_fixed: false,
        shape: 'square',
        is_joinable: true,
        is_fixed_seating: false
      });
    }
  }

  return tablesToInsert;
}

// ============ Voice Messages ============

// Language code to locale mapping (e.g., 'es' → 'es-ES')
const languageToLocale = {
  'en': 'en-US',
  'es': 'es-ES',
  'fr': 'fr-FR',
  'de': 'de-DE',
  'it': 'it-IT',
  'pt': 'pt-PT',
  'pl': 'pl-PL',
  'tr': 'tr-TR',
  'ru': 'ru-RU',
  'nl': 'nl-NL',
  'sv': 'sv-SE',
  'da': 'da-DK',
  'no': 'no-NO',
  'fi': 'fi-FI',
  'ja': 'ja-JP'
};

function isVoiceLanguage(language) {
  return typeof language === 'string'
    && Object.prototype.hasOwnProperty.call(languageToLocale, language);
}

/**
 * @returns {{greeting: string, farewell: string, locale: string}} Idioma sem
 * tradução cai no inglês.
 */
function voiceMessages(restaurant_name, language) {
  // Multilingual greeting messages
  const greetingMessages = {
    'en': `Thank you for calling ${restaurant_name}! How may I assist you today?`,
    'es': `¡Gracias por llamar a ${restaurant_name}! ¿Cómo puedo ayudarle hoy?`,
    'fr': `Merci d'appeler ${restaurant_name}! Comment puis-je vous aider aujourd'hui?`,
    'de': `Vielen Dank für Ihren Anruf bei ${restaurant_name}! Wie kann ich Ihnen heute helfen?`,
    'it': `Grazie per aver chiamato ${restaurant_name}! Come posso aiutarla oggi?`,
    'pt': `Obrigado por ligar para ${restaurant_name}! Como posso ajudá-lo hoje?`,
    'pl': `Dziękujemy za telefon do ${restaurant_name}! Jak mogę Ci dzisiaj pomóc?`,
    'tr': `${restaurant_name}'i aradığınız için teşekkür ederiz! Bugün size nasıl yardımcı olabilirim?`,
    'ru': `Спасибо, что позвонили в ${restaurant_name}! Чем я могу вам помочь сегодня?`,
    'nl': `Bedankt voor het bellen naar ${restaurant_name}! Hoe kan ik u vandaag helpen?`,
    'sv': `Tack för att du ringer ${restaurant_name}! Hur kan jag hjälpa dig idag?`,
    'da': `Tak fordi du ringer til ${restaurant_name}! Hvordan kan jeg hjælpe dig i dag?`,
    'no': `Takk for at du ringer ${restaurant_name}! Hvordan kan jeg hjelpe deg i dag?`,
    'fi': `Kiitos kun soitit ${restaurant_name}! Kuinka voin auttaa sinua tänään?`,
    'ja': `${restaurant_name}にお電話いただきありがとうございます！本日はどのようにお手伝いできますか？`
  };

  // Multilingual farewell messages
  const farewellMessages = {
    'en': 'Thank you for calling. Have a great day!',
    'es': '¡Gracias por llamar. Que tenga un gran día!',
    'fr': 'Merci d\'avoir appelé. Passez une excellente journée!',
    'de': 'Vielen Dank für Ihren Anruf. Haben Sie einen schönen Tag!',
    'it': 'Grazie per aver chiamato. Buona giornata!',
    'pt': 'Obrigado por ligar. Tenha um ótimo dia!',
    'pl': 'Dziękujemy za telefon. Miłego dnia!',
    'tr': 'Aradığınız için teşekkür ederiz. İyi günler!',
    'ru': 'Спасибо за звонок. Хорошего дня!',
    'nl': 'Bedankt voor het bellen. Fijne dag nog!',
    'sv': 'Tack för att du ringde. Ha en bra dag!',
    'da': 'Tak for dit opkald. Ha en god dag!',
    'no': 'Takk for at du ringte. Ha en fin dag!',
    'fi': 'Kiitos soitosta. Mukavaa päivänjatkoa!',
    'ja': 'お電話ありがとうございました。良い一日をお過ごしください！'
  };

  return {
    greeting: greetingMessages[language] || greetingMessages.en,
    farewell: farewellMessages[language] || farewellMessages.en,
    locale: languageToLocale[language] || 'en-US',
  };
}

// The locale of the agent: Brazilian Portuguese for a restaurant in Brazil or
// with a Brazilian phone, otherwise the default locale of the language.
function voiceLocale(language, countryIso, phone) {
  return language === 'pt' && (countryIso === 'BR' || /^\+55/.test(phone))
    ? 'pt-BR'
    : languageToLocale[language] || 'en-US';
}

// Live setup progress (2026-11-16). A client that sends
// `Accept: text/event-stream` gets one event per setup result as soon as that
// result is known, so the onboarding screen shows what really happened instead
// of timed guesses. The stream opens only AFTER the restaurant is saved: every
// earlier refusal (bad input, 409, save failure) stays a JSON response with its
// status code, exactly as without the header. Without the header nothing changes.
function setupProgress(req, res) {
  const wanted = String(req.headers?.accept || '').includes('text/event-stream');
  const sent = new Set();
  let open = false;
  const write = (frame) => res.write(`data: ${JSON.stringify(frame)}\n\n`);
  return {
    get open() { return open; },
    /** One event per key; a second call for the same key is ignored. */
    step(key, status, detail = {}) {
      if (!wanted || sent.has(key)) return;
      if (!open) {
        res.writeHead(200, {
          'Content-Type': 'text/event-stream',
          'Cache-Control': 'no-cache, no-transform',
          Connection: 'keep-alive',
        });
        open = true;
      }
      sent.add(key);
      write({ type: 'step', key, status, ...detail });
    },
    finish(body) {
      if (!open) return res.status(200).json(body);
      write({ type: 'done', ...body });
      return res.end();
    },
    fail(message) {
      write({ type: 'error', error: message });
      return res.end();
    },
  };
}

// ============ Setup Steps ============

/**
 * Etapas depois de o restaurante estar gravado. Emite um evento de progresso
 * por etapa. `runStep` permite a quem chama decidir o que fazer quando uma lança.
 * @returns {Promise<{setup: object, voiceAgentId: string|null, trialEnd: string|null}>}
 */
async function runSetupSteps({ restaurantId, userId, language, progress, runStep = runSetupStep }) {
  const setup = { restaurant: 'ok' };
  const config = { id: restaurantId, user_id: userId };
  const registry = await runStep(config, 'whatsapp_registry');
  setup.whatsapp_registry = registry.status;
  progress.step('whatsapp_registry', registry.status);

  // The initial plan is independent of the provider and can finish even
  // if the voice request hits its timeout.
  const planPromise = runStep(config, 'subscription');
  const voice = await runStep(config, 'voice_agent');
  setup.voice_agent = voice.status;
  progress.step('voice_agent', voice.status, { language, agent_id: voice.agent_id ?? null });
  const knowledge = await runStep({ ...config, elevenlabs_agent_id: voice.agent_id }, 'knowledge_base');
  setup.knowledge_base = knowledge.status;
  progress.step('knowledge_base', knowledge.status);
  const subscription = await planPromise;
  const { status, ...planDetail } = subscription;
  setup.subscription = status;
  progress.step('subscription', status, planDetail);

  return { setup, voiceAgentId: voice.agent_id ?? null, trialEnd: subscription.trial_end ?? null };
}

module.exports = {
  parseOnboardingInput,
  buildTables,
  voiceMessages,
  voiceLocale,
  isVoiceLanguage,
  generateUniqueSlug,
  setupProgress,
  runSetupSteps,
};
