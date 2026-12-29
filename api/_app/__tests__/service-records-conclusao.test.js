/**
 * Concluir um atendimento é uma transição, não uma gravação.
 *
 * Auditoria de 28/12/2026, defeito F1: `updateServiceRecord` gravava
 * `completed` em qualquer registro, inclusive um já concluído. O painel então
 * liberava as mesas de novo, e a mesa aparecia livre com outro grupo sentado.
 * A conclusão agora só acontece a partir de `active`, e a repetição diz o que
 * encontrou em vez de reescrever.
 */
process.env.SUPABASE_URL = 'https://fake.supabase.co';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'fake-service-role-key';
process.env.SUPABASE_ANON_KEY = 'fake-anon-key';

const mockQueries = [];
let mockAnswers = [];

function mockQuery(table) {
  const q = { table, op: 'select', filters: {}, payload: null };
  mockQueries.push(q);
  const chain = {
    update(payload) { q.op = 'update'; q.payload = payload; return chain; },
    select() { return chain; },
    eq(column, value) { q.filters[column] = value; return chain; },
    maybeSingle() { return Promise.resolve(mockAnswers.shift() || { data: null, error: null }); },
    single() { return Promise.resolve(mockAnswers.shift() || { data: null, error: { code: 'PGRST116' } }); },
  };
  return chain;
}

jest.mock('../_lib/db/clients', () => ({
  supabase: { from: (table) => mockQuery(table) },
  handleSupabaseResponse: (data, error) => ({ success: false, error: true, message: error?.message || 'failed' }),
  logger: { info: jest.fn(), error: jest.fn(), warn: jest.fn() },
}));

const { updateServiceRecord } = require('../_lib/db/service-records');

beforeEach(() => { mockQueries.length = 0; mockAnswers = []; });

describe('updateServiceRecord ao concluir', () => {
  test('só conclui um atendimento que ainda está ativo', async () => {
    mockAnswers = [{ data: { service_id: 'SVC-1', table_ids: ['1'], status: 'completed' }, error: null }];

    const result = await updateServiceRecord('rest-1', 'SVC-1', { status: 'completed', actual_departure: '2026-12-28T20:00:00Z' });

    expect(result.success).toBe(true);
    expect(mockQueries[0].op).toBe('update');
    expect(mockQueries[0].filters).toEqual({ restaurant_id: 'rest-1', service_id: 'SVC-1', status: 'active' });
  });

  test('a repetição não grava nada e diz que já estava concluído', async () => {
    mockAnswers = [
      { data: null, error: null },                         // nenhuma linha ativa para concluir
      { data: { status: 'completed' }, error: null },      // o registro existe e já foi concluído
    ];

    const result = await updateServiceRecord('rest-1', 'SVC-1', { status: 'completed', actual_departure: '2026-12-28T21:00:00Z' });

    expect(result).toEqual(expect.objectContaining({ success: false, code: 'already_completed' }));
    expect(mockQueries.filter(q => q.op === 'update')).toHaveLength(1);
    expect(mockQueries[1].filters).toEqual({ restaurant_id: 'rest-1', service_id: 'SVC-1' });
  });

  test('um atendimento que não existe neste restaurante é "not_found"', async () => {
    mockAnswers = [{ data: null, error: null }, { data: null, error: null }];

    const result = await updateServiceRecord('rest-2', 'SVC-1', { status: 'completed' });

    expect(result).toEqual(expect.objectContaining({ success: false, code: 'not_found' }));
  });
});
