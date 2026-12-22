'use strict';

/**
 * What "Ficar com ela" may change on the test restaurant's row.
 *
 * `row` is the restaurant_config row. `input` is the checked confirmation sheet:
 * the fields of parseOnboardingInput, the raw optional fields of the body, the
 * `slug` and the `tables` that will be created. A key that is left out keeps the
 * row's value; a null would erase it, so the patch never holds one. The keys must
 * stay inside the list of public.promote_test_restaurant.
 *
 * Never here: reservation_settings, scraped_data, menu_url, website. The sheet
 * does not show them, so what it sends for them is only a default.
 */

const { resolveCountryIso, COUNTRY_LANGUAGE_MAP } = require('./country-locale');
const { suggestTimezone } = require('./timezone');
const { voiceMessages, voiceLocale, isVoiceLanguage } = require('./onboarding-input');
const { PERSONA_PRESETS } = require('./vibe-to-persona-preset');
const { normalizeRestaurantType } = require('./restaurant-type');
const { montarPerfil } = require('./perfil-do-scrape');
const { isPlainObject } = require('./preview-owner');

const samePlace = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
const text = (value, max) => (typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : null);
const isEmpty = (value) => !isPlainObject(value) || Object.keys(value).length === 0;

// Form value → database enum, as sign-up maps these two; the rest as the demo does.
const FORM_TYPES = { traditional: 'casual_dining', modern: 'fine_dining' };
const databaseType = (formType) => FORM_TYPES[formType] || normalizeRestaurantType(formType.replace(/-/g, '_'));

function metricProfile(row, input) {
  const base = isPlainObject(row.metric_profile) ? row.metric_profile : {};
  const plan = text(input.plan, 50) || base.plan || 'Starter';
  const tax = {
    cnpj: text(input.cnpj, 40)?.replace(/\D/g, '').slice(0, 14),
    razao_social: text(input.razao_social, 200),
    socio_confirmado: text(input.socio_confirmado, 200),
  };
  return {
    ...base,
    customer_email: input.customer_email,
    plan,
    template: /^(growth|scale)$/i.test(plan) ? 'advanced' : 'simple',
    ...Object.fromEntries(Object.entries(tax).filter(([, value]) => value)),
    onboarding_completed_at: new Date().toISOString(),
  };
}

function tableConfiguration(tables) {
  const areas = new Map();
  for (const { location, table_number: number, capacity } of tables) {
    if (!areas.has(location)) areas.set(location, []);
    areas.get(location).push({ table_number: String(number), capacity });
  }
  return [...areas].map(([area_name, list]) => ({ area_name, tables: list }));
}

function buildPromotionPatch(row, input) {
  const { restaurant_name: name, phone_number: phone, countryIso } = input;
  const city = text(input.city, 100);
  const moved = resolveCountryIso(row.country) !== countryIso || (city !== null && !samePlace(city, row.city));

  const language = [input.selected_voice_language, row.agent_language].find(isVoiceLanguage)
    || COUNTRY_LANGUAGE_MAP[countryIso];
  const { greeting, farewell } = voiceMessages(name, language);

  const patch = {
    restaurant_name: name,
    phone,
    email: input.email,
    country: countryIso,
    slug: input.slug,
    agent_language: language,
    ai_config: {
      ...(isPlainObject(row.ai_config) ? row.ai_config : {}),
      greeting_message: greeting,
      farewell_message: farewell,
      language: voiceLocale(language, countryIso, phone),
      transfer_phone: phone,
    },
    metric_profile: metricProfile(row, input),
    table_configuration: tableConfiguration(input.tables),
  };
  if (input.selected_voice_id && input.selected_voice_id !== 'default') patch.voice_id = input.selected_voice_id;
  if (city) patch.city = city;
  if (moved) patch.timezone = suggestTimezone(countryIso, city || row.city);
  if (input.businessHours) {
    patch.business_hours = Object.fromEntries(input.businessHours.map(({ day, is_open, open_time, close_time }) => (
      [day.toLowerCase(), { is_open: Boolean(is_open), open_time, close_time }])));
  }
  if (input.restaurantType) patch.restaurant_type = databaseType(input.restaurantType);

  const preset = Object.hasOwn(PERSONA_PRESETS, input.voz_preset ?? '') ? input.voz_preset : undefined;
  if (preset) patch.ai_personality = { ...PERSONA_PRESETS[preset], _derived_from_preset: preset };

  if (isEmpty(row.restaurant_profile) && !isEmpty(row.scraped_data)) {
    const { restaurant_profile: profile, cobertura } = montarPerfil({
      scraped_data: row.scraped_data,
      restaurant_name: name,
      restaurant_type: patch.restaurant_type || row.restaurant_type,
      preset,
    });
    if (cobertura._preenchidas > 0) patch.restaurant_profile = profile;
  }
  return patch;
}

module.exports = { buildPromotionPatch };
