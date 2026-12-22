'use strict';

/**
 * Regras do cadastro partilhadas entre o onboarding e a promoção do
 * restaurante de teste: validação, mesas, saudações, slug, progresso ao vivo
 * e etapas de configuração.
 */

jest.mock('../_lib/supabase', () => ({ supabaseAdmin: {} }));
jest.mock('../_lib/secure-logger', () => ({
  createSecureLogger: jest.fn(() => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn() })),
}));
jest.mock('../_services/onboardingRecovery', () => ({ runSetupStep: jest.fn() }));

const { runSetupStep } = require('../_services/onboardingRecovery');
const {
  parseOnboardingInput,
  buildTables,
  voiceMessages,
  voiceLocale,
  isVoiceLanguage,
  generateUniqueSlug,
  setupProgress,
  runSetupSteps,
} = require('../_lib/onboarding-input');

const BODY = {
  customer_email: ' dono@example.com ',
  restaurant_name: '  Cantina  ',
  phone_number: ' +5511999999999 ',
  email: ' contato@example.com ',
  country: 'Brasil',
  business_hours: [{ day: 'Monday', is_open: true, open_time: '12:00', close_time: 'tarde' }],
};

describe('parseOnboardingInput', () => {
  test('devolve os campos aparados, o país em ISO e o horário conferido', () => {
    expect(parseOnboardingInput({ ...BODY, restaurant_type: 'italian' })).toEqual({
      input: {
        customer_email: 'dono@example.com',
        restaurant_name: 'Cantina',
        phone_number: '+5511999999999',
        email: 'contato@example.com',
        countryIso: 'BR',
        businessHours: [{ day: 'Monday', is_open: true, open_time: '12:00', close_time: '22:00' }],
        restaurantType: 'italian',
      },
    });
  });

  test('e-mail @demo.seatable.one é recusado', () => {
    const { errors, input } = parseOnboardingInput({ ...BODY, email: 'demo-1@Demo.Seatable.one' });
    expect(input).toBeUndefined();
    expect(errors).toEqual([
      { field: 'email', reason: 'placeholder demo email is not a real contact address' },
    ]);
  });

  test('país não suportado é recusado', () => {
    expect(parseOnboardingInput({ ...BODY, country: 'Atlantis' }).errors)
      .toEqual([{ field: 'country', reason: 'unsupported country' }]);
  });

  test('sem dia aberto, aplica a semana padrão com domingo fechado', () => {
    const { input } = parseOnboardingInput({ ...BODY, business_hours: [] });
    expect(input.businessHours).toHaveLength(7);
    expect(input.businessHours.filter((d) => d.is_open)).toHaveLength(6);
  });

  test('tipo fora da lista vira null', () => {
    expect(parseOnboardingInput({ ...BODY, restaurant_type: 'nave' }).input.restaurantType).toBeNull();
  });
});

describe('buildTables', () => {
  test.each([undefined, []])('sem áreas (%p), 4 mesas de 4 lugares', (areas) => {
    const tables = buildTables(areas);
    expect(tables).toHaveLength(4);
    expect(tables.map((t) => t.capacity)).toEqual([4, 4, 4, 4]);
    expect(tables.map((t) => t.table_number)).toEqual([1, 2, 3, 4]);
    expect(tables.every((t) => !('restaurant_id' in t))).toBe(true);
  });

  test('numera as mesas em sequência pelas áreas', () => {
    const tables = buildTables([
      { name: 'Salão', tables: [{ capacity: 2, count: 2 }] },
      { name: 'Varanda', tables: [{ capacity: 6, count: 1 }] },
    ]);
    expect(tables.map((t) => [t.table_number, t.capacity, t.location]))
      .toEqual([[1, 2, 'Salão'], [2, 2, 'Salão'], [3, 6, 'Varanda']]);
  });
});

describe('voiceMessages', () => {
  test('a saudação nomeia o restaurante, no idioma dele', () => {
    const { greeting, farewell, locale } = voiceMessages('Cantina', 'pt');
    expect(greeting).toContain('Cantina');
    expect(greeting).toMatch(/^Obrigado por ligar/);
    expect(farewell).toMatch(/^Obrigado por ligar/);
    expect(locale).toBe('pt-PT');
  });

  test('idioma desconhecido cai no inglês', () => {
    expect(voiceMessages('Cantina', 'xx')).toEqual(voiceMessages('Cantina', 'en'));
  });

  test('isVoiceLanguage só aceita idiomas do agente', () => {
    expect(isVoiceLanguage('ja')).toBe(true);
    expect(isVoiceLanguage('xx')).toBe(false);
    expect(isVoiceLanguage('toString')).toBe(false);
    expect(isVoiceLanguage(undefined)).toBe(false);
  });
});

describe('voiceLocale', () => {
  test.each([
    ['pt', 'BR', '+351912345678', 'pt-BR'],
    ['pt', 'PT', '+5511999999999', 'pt-BR'],
    ['pt', 'PT', '+351912345678', 'pt-PT'],
    ['es', 'BR', '+5511999999999', 'es-ES'],
  ])('%s, %s, %s → %s', (language, country, phone, locale) => {
    expect(voiceLocale(language, country, phone)).toBe(locale);
  });

  test('outside Brazil it is the locale of the voice messages, for every language', () => {
    const languages = [...new Set(Object.values(require('../_lib/country-locale').COUNTRY_LANGUAGE_MAP))];
    for (const language of languages) {
      expect(isVoiceLanguage(language)).toBe(true);
      expect(voiceLocale(language, 'PT', '+351912345678')).toBe(voiceMessages('X', language).locale);
    }
  });
});

describe('generateUniqueSlug', () => {
  const client = (rows) => ({
    schema: () => ({
      from: () => ({ select: () => ({ eq: () => ({ limit: async () => ({ data: rows.shift() }) }) }) }),
    }),
  });

  test('tira acentos e símbolos', async () => {
    await expect(generateUniqueSlug('Café São José!', client([[]]))).resolves.toBe('cafe-sao-jose');
  });

  test('em colisão, acrescenta 4 dígitos', async () => {
    await expect(generateUniqueSlug('Cantina', client([[{ id: 'x' }], []])))
      .resolves.toMatch(/^cantina-\d{4}$/);
  });
});

describe('runSetupSteps', () => {
  test('devolve cada etapa e emite o progresso com o mesmo id', async () => {
    runSetupStep.mockImplementation(async (config, step) => ({
      whatsapp_registry: { status: 'ok' },
      subscription: { status: 'ok', plan: 'trial', trial_end: '2027-01-04' },
      voice_agent: { status: 'failed' },
      knowledge_base: { status: 'pending' },
    })[step]);
    const res = { writeHead: jest.fn(), write: jest.fn(), end: jest.fn() };
    const progress = setupProgress({ headers: { accept: 'text/event-stream' } }, res);

    const result = await runSetupSteps({ restaurantId: 'r1', userId: 'u1', language: 'pt', progress });

    expect(result).toEqual({
      setup: {
        restaurant: 'ok', whatsapp_registry: 'ok', voice_agent: 'failed',
        knowledge_base: 'pending', subscription: 'ok',
      },
      voiceAgentId: null,
      trialEnd: '2027-01-04',
    });
    for (const [config] of runSetupStep.mock.calls) {
      expect(config).toEqual(expect.objectContaining({ id: 'r1', user_id: 'u1' }));
    }
    const frames = res.write.mock.calls.map(([frame]) => JSON.parse(frame.slice(6)));
    expect(frames.map((f) => f.key))
      .toEqual(['whatsapp_registry', 'voice_agent', 'knowledge_base', 'subscription']);
    expect(frames[1]).toEqual(
      { type: 'step', key: 'voice_agent', status: 'failed', language: 'pt', agent_id: null });
    expect(frames[3]).toEqual(
      { type: 'step', key: 'subscription', status: 'ok', plan: 'trial', trial_end: '2027-01-04' });
  });
});
