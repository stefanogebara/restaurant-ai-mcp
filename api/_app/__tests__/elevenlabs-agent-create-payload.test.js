'use strict';

/**
 * Trava o payload de POST /agents/create.
 *
 * ORIGEM: em 24/08/2026 a ElevenLabs virou dois defaults do widget do agente —
 * `mic_muting_enabled` e `transcript_enabled` — de `false` para `true`. O repo
 * monta `platform_settings.widget_config` com APENAS `avatar_url` e `title`, e
 * os dois campos que mudaram são HERDADOS do default do fornecedor. Resultado:
 * todo agente criado a partir daquela data nasce diferente, sem que uma linha
 * deste repositório tenha mudado, e nada acusa.
 *
 * Isso é o `known_gaps` do intel.config.json acontecendo ao vivo: "não há
 * snapshot do payload de criação do agente ElevenLabs em nenhum teste — mudança
 * de default vinda do fornecedor não seria travada por nada". Dos cinco testes
 * de ElevenLabs, só `elevenlabs-tool-cleanup.test.js` chegava perto, e ele
 * afirma apenas o formato de `tool_ids`.
 *
 * O QUE ESTE ARQUIVO PROTEGE, e a distinção importa: ele NÃO impede a ElevenLabs
 * de mudar defaults — ninguém aqui pode. Ele garante que, quando o payload que
 * NÓS enviamos mudar, o CI acuse; e que os campos sensíveis a default do
 * fornecedor sejam enviados EXPLICITAMENTE, para que o default deixe de ser
 * consultado.
 *
 * Mesmo padrão de mock do teste irmão: o serviço usa o `fetch` global do Node
 * (>=18), resolvido a cada chamada, então o mock é de `global.fetch`.
 */

process.env.ELEVENLABS_API_KEY = 'sk-teste';
process.env.ELEVENLABS_POST_CALL_WEBHOOK_ID = '009feaa21d50415bbd87da12d0379704';

const mockFetch = jest.fn();
global.fetch = mockFetch;

const mockLogger = { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() };
jest.mock('../_lib/secure-logger', () => ({ createSecureLogger: () => mockLogger }));

// O agente real precisa de um restaurante e de um segredo persistido para
// autenticar todas as ferramentas enviadas à ElevenLabs.
const mockTestSecret = `el_whsec_${'a'.repeat(64)}`;
let mockRestaurantConfig = null;
let mockConfigReadError = null;
const mockSelectFields = jest.fn();
jest.mock('../_lib/supabase', () => ({
  supabaseAdmin: {
    schema: () => ({
      from: () => ({
        select: (fields) => {
          mockSelectFields(fields);
          return { eq: () => ({ maybeSingle: async () => ({
            data: fields === 'elevenlabs_webhook_secret'
              ? { elevenlabs_webhook_secret: mockTestSecret }
              : mockRestaurantConfig,
            error: fields === 'elevenlabs_webhook_secret' ? null : mockConfigReadError,
          }) }) };
        },
        update: () => ({ eq: async () => ({ error: null }) }),
      }),
    }),
  },
}));

const { createAgent } = require('../_services/elevenlabsAgentService');

const ok = (body) => ({ ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) });

/**
 * Responde aos POST /tools (o endpoint é `/tools`, NÃO `/tools/create` — a
 * primeira versão deste mock errou isso e createAgent abortou antes de montar
 * o payload, com `toolIds.length === 0`) e ao /agents/create.
 */
function wireFetch() {
  mockFetch.mockReset();
  mockFetch.mockImplementation(async (url) => {
    const u = String(url);
    if (u.includes('/agents/create')) return ok({ agent_id: 'agent_novo' });
    if (u.endsWith('/tools')) return ok({ id: 'tool_x' });
    return ok({});
  });
}

/** O corpo do POST /agents/create, já desserializado. */
function corpoDoCreate() {
  const chamada = mockFetch.mock.calls.find(([u]) => String(u).includes('/agents/create'));
  if (!chamada) throw new Error('POST /agents/create não foi chamado');
  return JSON.parse(chamada[1].body);
}

const ARGS = {
  restaurantId: 'restaurant-1',
  restaurant_name: 'Cantina do Zé',
  voice_id: '21m00Tcm4TlvDq8ikWAM',
  language: 'pt',
  phone: '+5511999998888',
  address: 'Rua Augusta, 100',
  business_hours: {},
};

describe('payload de criação do agente ElevenLabs', () => {
  beforeEach(() => {
    mockRestaurantConfig = null;
    mockConfigReadError = null;
    mockSelectFields.mockClear();
    wireFetch();
  });

  it('não cria um agente genérico quando a leitura da configuração falha', async () => {
    mockConfigReadError = { message: 'database unavailable' };
    const result = await createAgent(ARGS);
    expect(result.success).toBe(false);
    expect(mockFetch.mock.calls.some(([url]) => String(url).includes('/agents/create'))).toBe(false);
  });

  it('nasce com a persona, conhecimento, políticas e saudação já salvos', async () => {
    mockRestaurantConfig = {
      restaurant_name: ARGS.restaurant_name,
      agent_name: 'Sofia',
      agent_greeting: 'Olá, aqui é a Sofia!',
      restaurant_profile: { signature_dishes: [{ name: 'Baião da casa' }] },
      scraped_data: { menu: { popular_dishes: ['Moqueca especial'] } },
      ai_strategy_doc: 'Priorize reservas para o almoço.',
      deposit_config: { enabled: true, amount: 40, min_party_size: 6, type: 'flat' },
    };

    await createAgent(ARGS);
    const columns = mockSelectFields.mock.calls.find(([fields]) => fields.includes('restaurant_name'))[0]
      .split(',').map(column => column.trim());
    expect(columns).toEqual(expect.arrayContaining([
      'agent_name', 'agent_greeting', 'restaurant_profile', 'scraped_data',
      'ai_strategy_doc', 'deposit_config', 'reservation_settings',
    ]));

    const agent = corpoDoCreate().conversation_config.agent;
    expect(agent.first_message).toBe('Olá, aqui é a Sofia!');
    expect(agent.prompt.prompt).toContain('You are Sofia');
    expect(agent.prompt.prompt).toContain('Baião da casa');
    expect(agent.prompt.prompt).toContain('Moqueca especial');
    expect(agent.prompt.prompt).toContain('Priorize reservas para o almoço.');
    expect(agent.prompt.prompt).toContain('Rua Augusta, 100');
    expect(agent.prompt.prompt).toContain('R$40');
  });

  it('mantém prioridade de uma saudação explícita ao criar o agente', async () => {
    mockRestaurantConfig = { restaurant_name: ARGS.restaurant_name, agent_greeting: 'Saudação salva' };
    await createAgent({ ...ARGS, custom_greeting: 'Saudação desta criação' });
    expect(corpoDoCreate().conversation_config.agent.first_message).toBe('Saudação desta criação');
  });

  it('usa o idioma solicitado para o prompt mesmo se o cadastro ainda estiver no idioma antigo', async () => {
    mockRestaurantConfig = { restaurant_name: ARGS.restaurant_name, agent_language: 'en' };
    await createAgent({ ...ARGS, language: 'pt-BR' });
    const agent = corpoDoCreate().conversation_config.agent;
    expect(agent.language).toBe('pt-BR');
    expect(agent.prompt.prompt).toContain('If unsure, default to Portuguese');
  });

  it('fixa o idioma do resumo como português brasileiro para um restaurante no Brasil', async () => {
    mockRestaurantConfig = { country: 'BR', ai_config: { language: 'pt-PT' }, restaurant_name: ARGS.restaurant_name };
    await createAgent(ARGS);
    expect(corpoDoCreate().platform_settings.summary_language).toBe('pt-br');
  });

  it('preserva português europeu em Portugal e espanhol para agentes espanhóis', async () => {
    mockRestaurantConfig = { country: 'PT', ai_config: { language: 'pt-PT' }, restaurant_name: ARGS.restaurant_name };
    await createAgent(ARGS);
    expect(corpoDoCreate().platform_settings.summary_language).toBe('pt');
    mockRestaurantConfig = { country: 'ES', ai_config: { language: 'es-ES' }, restaurant_name: ARGS.restaurant_name };
    wireFetch();
    await createAgent({ ...ARGS, language: 'es' });
    expect(corpoDoCreate().platform_settings.summary_language).toBe('es');
  });

  it('usa a variante regional quando o idioma chega como pt-BR sem país no cadastro', async () => {
    await createAgent({ ...ARGS, language: 'pt-BR' });
    expect(corpoDoCreate().platform_settings.summary_language).toBe('pt-br');
  });

  it('define explicitamente os resumos em inglês e italiano', async () => {
    await createAgent({ ...ARGS, language: 'en' });
    expect(corpoDoCreate().platform_settings.summary_language).toBe('en');
    wireFetch();
    await createAgent({ ...ARGS, language: 'it' });
    expect(corpoDoCreate().platform_settings.summary_language).toBe('it');
  });

  it('cria o agente e chama POST /agents/create uma vez', async () => {
    const r = await createAgent(ARGS);
    expect(r).toMatchObject({ success: true, agent_id: 'agent_novo' });
    expect(mockFetch.mock.calls.filter(([u]) => String(u).includes('/agents/create'))).toHaveLength(1);
  });

  /**
   * O guarda central. Qualquer mudança no que ENVIAMOS quebra aqui — de
   * propósito: a quebra é o aviso de que alguém precisa olhar.
   */
  it('envia exatamente esta forma de conversation_config', async () => {
    await createAgent(ARGS);
    const body = corpoDoCreate();

    expect(body.name).toBe('Cantina do Zé AI Host');
    expect(body.conversation_config.agent.prompt.llm).toBe('gpt-4o-mini');
    expect(Array.isArray(body.conversation_config.agent.prompt.tool_ids)).toBe(true);
    expect(body.conversation_config.agent.language).toBe('pt');
    // Voz v4 Turbo em todo idioma (16/11/2026).
    expect(body.conversation_config.tts.model_id).toBe('eleven_v4_turbo');
    expect(body.conversation_config.tts.voice_id).toBe(ARGS.voice_id);
    expect(body.conversation_config.conversation.turn_timeout).toBe(8);
    // 'audio' + 'interruption': without them a browser call is silent (2026-11-16).
    expect(body.conversation_config.conversation.client_events).toEqual([
      'audio',
      'interruption',
      'agent_response',
      'agent_response_correction',
      'user_transcript',
      'internal_tentative_agent_response',
    ]);
    // The prompt tells her to use end_call; the tool has to exist.
    expect(body.conversation_config.agent.prompt.built_in_tools).toEqual({
      end_call: { type: 'system', name: 'end_call', description: '', params: { system_tool_type: 'end_call' } },
    });
    // ElevenLabs removed 'elevenlabs' (Original ASR) on 21/12/2026 and refuses it.
    expect(body.conversation_config.asr).toEqual({ quality: 'high', provider: 'scribe_realtime' });
  });

  it('usa eleven_v4_turbo também quando o idioma é en', async () => {
    await createAgent({ ...ARGS, language: 'en' });
    expect(corpoDoCreate().conversation_config.tts.model_id).toBe('eleven_v4_turbo');
  });

  /**
   * O motivo de este arquivo existir. Os dois campos precisam ser ENVIADOS,
   * não herdados — herdar é o que permitiu a mudança de 24/08 passar em branco.
   */
  it('envia mic_muting_enabled e transcript_enabled EXPLICITAMENTE', async () => {
    await createAgent(ARGS);
    const w = corpoDoCreate().platform_settings.widget_config;

    expect(w).toHaveProperty('mic_muting_enabled');
    expect(w).toHaveProperty('transcript_enabled');
    expect(typeof w.mic_muting_enabled).toBe('boolean');
    expect(typeof w.transcript_enabled).toBe('boolean');
    expect(w.avatar_url).toBe('https://seatable.one/logo.png');
    expect(w.title).toBe('Cantina do Zé AI Host');
  });

  it('roteia a transcricao para o webhook exclusivo do Seatable, sem audio', async () => {
    await createAgent(ARGS);
    expect(corpoDoCreate().platform_settings.workspace_overrides).toEqual({
      webhooks: {
        post_call_webhook_id: '009feaa21d50415bbd87da12d0379704',
        events: ['transcript'],
        transcript_format: 'json',
        send_audio: false,
      },
    });
  });

  it('não deixa nenhum campo do widget_config sem valor declarado', async () => {
    await createAgent(ARGS);
    // Lista fechada: acrescentar campo ao widget_config exige atualizar aqui,
    // que é o ponto em que alguém para e pensa se o valor é o desejado.
    expect(Object.keys(corpoDoCreate().platform_settings.widget_config).sort()).toEqual(
      ['avatar_url', 'mic_muting_enabled', 'title', 'transcript_enabled'],
    );
  });
});
