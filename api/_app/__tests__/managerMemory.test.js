const mockEmbeddingsCreate = jest.fn();
const mockInsert = jest.fn();
const mockFrom = jest.fn();
const mockRpc = jest.fn();

jest.mock('../_lib/supabase', () => ({
  supabaseAdmin: {
    from: mockFrom,
    get rpc() { return mockRpc; },
  },
}));

jest.mock('openai', () => ({
  OpenAI: jest.fn().mockImplementation(() => ({
    embeddings: { create: mockEmbeddingsCreate },
  })),
}));

const fs = require('fs');
const path = require('path');
const {
  writeMemory, retrieveRelevantMemories, seedManagerMemoryFromInterview,
  MEMORY_TYPES, MEMORY_CATEGORIES, MEMORY_SOURCES,
} = require('../_services/managerMemory');

const mockSupabaseAdmin = require('../_lib/supabase').supabaseAdmin;
const mockOpenAI = { embeddings: { create: mockEmbeddingsCreate } };

beforeAll(() => { process.env.OPENAI_API_KEY = 'test-key'; });
afterAll(() => { delete process.env.OPENAI_API_KEY; });
beforeEach(() => jest.clearAllMocks());

describe('writeMemory', () => {
  it('embeds content and inserts into manager_memory', async () => {
    mockEmbeddingsCreate.mockResolvedValue({ data: [{ embedding: new Array(1536).fill(0.1) }] });
    mockInsert.mockResolvedValue({ error: null });
    mockFrom.mockReturnValue({ insert: mockInsert });

    await writeMemory('rest-1', 'fact', 'menu', 'We close at 10pm', 'onboarding_interview', 8);

    expect(mockEmbeddingsCreate).toHaveBeenCalledWith({
      model: 'text-embedding-ada-002',
      input: 'We close at 10pm',
    });
    expect(mockFrom).toHaveBeenCalledWith('manager_memory');
    expect(mockInsert).toHaveBeenCalledWith(expect.objectContaining({
      restaurant_id: 'rest-1',
      type: 'fact',
      category: 'menu',
      content: 'We close at 10pm',
      importance: 8,
    }));
  });

  it('throws when supabase insert fails', async () => {
    mockEmbeddingsCreate.mockResolvedValue({ data: [{ embedding: new Array(1536).fill(0) }] });
    mockInsert.mockResolvedValue({ error: { message: 'DB error' } });
    mockFrom.mockReturnValue({ insert: mockInsert });

    await expect(writeMemory('rest-1', 'fact', 'ops', 'test', 'system')).rejects.toThrow('DB error');
  });
});

describe('retrieveRelevantMemories', () => {
  it('calls match_manager_memories rpc and returns rows', async () => {
    mockEmbeddingsCreate.mockResolvedValue({ data: [{ embedding: new Array(1536).fill(0.2) }] });
    mockRpc.mockResolvedValue({
      data: [{ id: 'mem-1', content: 'Close at 10pm', type: 'fact', category: 'ops', importance: 8, similarity: 0.92 }],
      error: null,
    });

    const results = await retrieveRelevantMemories('rest-1', 'what time do you close', 5);

    expect(mockRpc).toHaveBeenCalledWith('match_manager_memories', {
      p_restaurant_id: 'rest-1',
      p_embedding: expect.any(Array),
      p_limit: 5,
    });
    expect(results).toHaveLength(1);
    expect(results[0].content).toBe('Close at 10pm');
  });

  it('returns empty array when rpc returns null data', async () => {
    mockEmbeddingsCreate.mockResolvedValue({ data: [{ embedding: new Array(1536).fill(0) }] });
    mockRpc.mockResolvedValue({ data: null, error: null });

    const results = await retrieveRelevantMemories('rest-1', 'anything');
    expect(results).toEqual([]);
  });
});

/** O banco de mentira recusa o que o de verdade recusa: os CHECK saem da migração. */
const MIGRATION = fs.readFileSync(
  path.join(__dirname, '../../../supabase/migrations/20260301_manager_agent.sql'), 'utf8',
);
const aceitos = (coluna) => MIGRATION
  .match(new RegExp(`CHECK \\(${coluna} IN \\(([^)]*)\\)`))[1]
  .split(',').map((v) => v.trim().replace(/'/g, ''));

function bancoComChecks() {
  const linhas = [];
  mockEmbeddingsCreate.mockResolvedValue({ data: [{ embedding: [0.1] }] });
  mockFrom.mockImplementation(() => ({
    select: () => ({ eq: () => ({ eq: async () => ({ count: 0 }) }) }),
    insert: async (linha) => {
      const ruim = ['type', 'category', 'source'].find((c) => !aceitos(c).includes(linha[c]));
      if (ruim) return { error: { message: `violates check constraint ${ruim}` } };
      linhas.push(linha);
      return { error: null };
    },
  }));
  return linhas;
}

describe('rótulos aceitos pela tabela', () => {
  it('as listas do código são as mesmas da migração', () => {
    expect(MEMORY_TYPES).toEqual(aceitos('type'));
    expect(MEMORY_CATEGORIES).toEqual(aceitos('category'));
    expect(MEMORY_SOURCES).toEqual(aceitos('source'));
  });

  it.each([
    ['type', ['nota', 'ops', 'system']],
    ['category', ['fact', 'strategy', 'system']],
    ['source', ['fact', 'ops', 'menu.pdf']],
  ])('%s desconhecido falha antes de gastar um embedding', async (campo, [type, category, source]) => {
    await expect(writeMemory('rest-1', type, category, 'x', source)).rejects.toThrow(`manager_memory.${campo}`);
    expect(mockEmbeddingsCreate).not.toHaveBeenCalled();
  });
});

describe('seedManagerMemoryFromInterview', () => {
  const { INTERVIEW_TOPICS } = require('../_services/learningInterview');
  const topicos = INTERVIEW_TOPICS.map((t) => t.id);

  it('todo tópico da entrevista é gravado', async () => {
    const linhas = bancoComChecks();
    const saber = Object.fromEntries(topicos.map((id) => [id, [`fato de ${id}`]]));
    const r = await seedManagerMemoryFromInterview('rest-1', saber, {
      persona_summary: 'Casa de bairro', cuisine_identity: { philosophy: 'Massa fresca' },
    });
    expect(topicos.length).toBeGreaterThan(10);
    expect(r.seeded).toBe(topicos.length + 2);
    expect(linhas).toHaveLength(topicos.length + 2);
  });

  it('o que é interno não vira "fact", que a recepcionista por voz lê', async () => {
    const linhas = bancoComChecks();
    await seedManagerMemoryFromInterview('rest-1', {
      business_goals: ['dobrar a margem'], team_culture: ['equipe nova'],
      operations_philosophy: ['compra na terça'], topico_novo: ['não classificado'],
      signature_dishes: ['cacio e pepe'],
    }, null);
    expect(linhas.filter((l) => l.type === 'fact').map((l) => l.content)).toEqual(['cacio e pepe']);
  });

  it('conta só o que o banco aceitou', async () => {
    bancoComChecks();
    mockEmbeddingsCreate.mockRejectedValueOnce(new Error('sem embedding'));
    const r = await seedManagerMemoryFromInterview('rest-1', { signature_dishes: ['a', 'b'] }, null);
    expect(r.seeded).toBe(1);
  });
});
