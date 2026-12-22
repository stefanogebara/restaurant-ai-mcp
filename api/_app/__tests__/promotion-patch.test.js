'use strict';

/** Which fields of a test restaurant "Ficar com ela" may change. */

jest.mock('../_lib/supabase', () => ({ supabaseAdmin: {} }));
jest.mock('../_lib/secure-logger', () => ({
  createSecureLogger: () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn() }),
}));

const { buildPromotionPatch } = require('../_lib/promotion-patch');
const { VALID_RESTAURANT_TYPES } = require('../_lib/restaurant-type');
const { parseOnboardingInput, buildTables } = require('../_lib/onboarding-input');

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
// Shaped like the row demo/index.js handleCreate inserts.
const row = (extra = {}) => ({
  id: 'r1', restaurant_type: 'italian', city: 'São Paulo', country: 'BR', timezone: 'America/Sao_Paulo',
  agent_language: 'pt', slug: 'demo-1a2b3c4d', email: 'demo-1a2b3c4d@demo.seatable.one', phone: 'N/A',
  ai_config: { greeting_message: 'Hello!', enable_voicemail: true, phone: { status: 'pending' } },
  ai_personality: { humor_type: 'warm' },
  scraped_data: { editorial_summary: 'Massa fresca na Mooca.', cuisine_type: 'Italian' },
  reservation_settings: { max_party_size: 8 }, metric_profile: { default_dining_duration: 75 },
  restaurant_profile: null, ...extra,
});
const BODY = {
  customer_email: 'dono@cantina.com', restaurant_name: 'Cantina Nova', phone_number: '+5511999999999',
  email: 'contato@cantina.com', country: 'Brazil', city: 'São Paulo',
  business_hours: DAYS.map((day) => ({ day, is_open: day !== 'Monday', open_time: '12:00', close_time: '23:00' })),
};
const input = (body = {}) => {
  const all = { ...BODY, ...body };
  return { ...all, ...parseOnboardingInput(all).input, slug: 'cantina-nova', tables: buildTables(all.areas) };
};

test('sheet defaults do not overwrite the row', () => {
  const patch = buildPromotionPatch(row(), input({
    advance_booking_days: 30, buffer_time: 15, cancellation_policy: 'x', website: 'https://x.test', menu_url: 'https://x.test/m',
    average_dining_duration: 90,
  }));
  expect(Object.keys(patch).sort()).toEqual([
    'agent_language', 'ai_config', 'business_hours', 'city', 'country', 'email', 'metric_profile', 'phone',
    'restaurant_name', 'restaurant_profile', 'slug', 'table_configuration',
  ]);
});

test('name, phone, e-mail, slug and hours come from the sheet, and the country is an ISO code', () => {
  const patch = buildPromotionPatch(row(), input());
  expect(patch).toMatchObject({
    restaurant_name: 'Cantina Nova', phone: '+5511999999999', email: 'contato@cantina.com', slug: 'cantina-nova',
    country: 'BR', city: 'São Paulo',
  });
  expect(patch.business_hours.monday).toEqual({ is_open: false, open_time: '12:00', close_time: '23:00' });
  expect(Object.keys(patch.business_hours)).toHaveLength(7);
});

test('no value of the patch is null or undefined, also when the sheet and the row are almost empty', () => {
  const bare = row({ ai_config: null, scraped_data: null, metric_profile: null, ai_personality: null });
  const patch = buildPromotionPatch(bare, input({ city: '  ' }));
  expect(Object.values(patch).filter((v) => v === null || v === undefined)).toEqual([]);
  expect(patch).not.toHaveProperty('city');
  expect(patch).not.toHaveProperty('restaurant_profile');
});

test('the greeting names the restaurant, in its language', () => {
  const { ai_config: config } = buildPromotionPatch(row(), input());
  expect(config).toEqual({
    enable_voicemail: true, phone: { status: 'pending' },
    greeting_message: 'Obrigado por ligar para Cantina Nova! Como posso ajudá-lo hoje?',
    farewell_message: 'Obrigado por ligar. Tenha um ótimo dia!',
    language: 'pt-BR', transfer_phone: '+5511999999999',
  });
});

test('Portuguese outside Brazil is pt-PT', () => {
  const patch = buildPromotionPatch(row({ country: 'PT' }), input({ country: 'Portugal', phone_number: '+351912345678' }));
  expect(patch.ai_config.language).toBe('pt-PT');
});

test('the language is the row\'s, unless a voice in another supported language was chosen', () => {
  expect(buildPromotionPatch(row({ agent_language: 'it' }), input()).agent_language).toBe('it');
  const chosen = buildPromotionPatch(row(), input({ selected_voice_language: 'es' }));
  expect(chosen.agent_language).toBe('es');
  expect(chosen.ai_config.language).toBe('es-ES');
  expect(buildPromotionPatch(row(), input({ selected_voice_language: 'toString' })).agent_language).toBe('pt');
});

test('timezone: only when the country or the city changed', () => {
  expect(buildPromotionPatch(row({ timezone: 'America/Manaus' }), input({ city: ' são paulo ' }))).not.toHaveProperty('timezone');
  expect(buildPromotionPatch(row({ country: 'Brazil' }), input())).not.toHaveProperty('timezone');
  expect(buildPromotionPatch(row(), input({ country: 'Spain', city: 'Madrid' })).timezone).toBe('Europe/Madrid');
  expect(buildPromotionPatch(row({ timezone: 'UTC' }), input({ city: 'Recife' })).timezone).toBe('America/Sao_Paulo');
});

test('ai_personality: only for a voice chosen on the sheet', () => {
  expect(buildPromotionPatch(row(), input({ voz_preset: 'fine_dining' })).ai_personality)
    .toMatchObject({ communication_style: 'formal', _derived_from_preset: 'fine_dining' });
  expect(buildPromotionPatch(row(), input({ voz_preset: 'constructor' }))).not.toHaveProperty('ai_personality');
});

test.each([
  [undefined, undefined], ['', undefined], ['nave', undefined],
  ['japanese', 'japanese'], ['fine-dining', 'fine_dining'], ['modern', 'fine_dining'], ['traditional', 'casual_dining'],
  ['cafe', 'cafe'], ['pizzeria', 'italian'], ['other', 'other'],
])('restaurant_type %p on the sheet → %p in the patch', (type, expected) => {
  expect(buildPromotionPatch(row(), input({ restaurant_type: type })).restaurant_type).toBe(expected);
});

test('only the form value "other" becomes other', () => {
  for (const type of ['traditional', 'modern', 'fast-casual', 'fine-dining', 'casual-dining', 'cafe', 'bar', 'bistro', 'pizzeria',
    'steakhouse', 'seafood', 'italian', 'japanese', 'mexican', 'fine_dining', 'casual_dining', 'fast_casual']) {
    const { restaurant_type: saved } = buildPromotionPatch(row(), input({ restaurant_type: type }));
    expect(VALID_RESTAURANT_TYPES).toContain(saved);
    expect(saved).not.toBe('other');
  }
});

test('restaurant_profile: built from the research only when empty', () => {
  expect(buildPromotionPatch(row(), input()).restaurant_profile).toMatchObject({ persona_summary: 'Massa fresca na Mooca.' });
  expect(buildPromotionPatch(row({ restaurant_profile: {} }), input())).toHaveProperty('restaurant_profile');
  expect(buildPromotionPatch(row({ restaurant_profile: { version: 1 } }), input())).not.toHaveProperty('restaurant_profile');
});

test('metric_profile: the row\'s, plus plan and tax data', () => {
  expect(buildPromotionPatch(row(), input({ plan: 'growth', cnpj: '12.345.678/0001-90', razao_social: 'Cantina LTDA' })).metric_profile)
    .toMatchObject({ default_dining_duration: 75, plan: 'growth', template: 'advanced', cnpj: '12345678000190', razao_social: 'Cantina LTDA' });
  expect(buildPromotionPatch(row(), input()).metric_profile).toMatchObject({ plan: 'Starter', template: 'simple' });
});

test('voice_id: only for a voice the owner chose', () => {
  expect(buildPromotionPatch(row(), input({ selected_voice_id: '21m00Tcm4TlvDq8ikWAM' })).voice_id).toBe('21m00Tcm4TlvDq8ikWAM');
  for (const none of [undefined, null, '', 'default']) {
    expect(buildPromotionPatch(row(), input({ selected_voice_id: none }))).not.toHaveProperty('voice_id');
  }
});

test('hours the sheet did not send stay as they are', () => {
  expect(buildPromotionPatch(row(), { ...input(), businessHours: undefined })).not.toHaveProperty('business_hours');
});

test('table_configuration describes the same tables that are created', () => {
  const areas = [{ name: 'Salão', tables: [{ capacity: 2, count: 2 }] }, { name: 'Varanda', tables: [{ capacity: 6, count: 1 }] }];
  expect(buildPromotionPatch(row(), input({ areas })).table_configuration).toEqual([
    { area_name: 'Salão', tables: [{ table_number: '1', capacity: 2 }, { table_number: '2', capacity: 2 }] },
    { area_name: 'Varanda', tables: [{ table_number: '3', capacity: 6 }] },
  ]);
});
