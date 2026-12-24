/**
 * Exclusão de dados do cliente (LGPD). A memória do gerente era procurada em
 * `restaurant.manager_memory`, que não existe: nada era apagado e a resposta dizia
 * "deleted successfully".
 */
const consultas = [];
let falhaNaMemoria = null;

function mockConsulta(schema, tabela) {
  const q = { schema, tabela, filtros: {} };
  const encadeia = {
    update: () => { q.op = 'update'; return encadeia; },
    delete: () => { q.op = 'delete'; return encadeia; },
    eq: (c, v) => { q.filtros[c] = v; return encadeia; },
    ilike: (c, v) => { q.filtros[c] = v; return encadeia; },
    select: async () => {
      consultas.push(q);
      if (tabela === 'manager_memory') {
        const erro = schema !== 'public' ? 'relation does not exist' : falhaNaMemoria;
        return erro ? { data: null, error: { message: erro } } : { data: [{ id: 'm1' }], error: null };
      }
      return { data: [], error: null };
    },
  };
  return encadeia;
}

jest.mock('../_lib/supabase', () => ({
  supabaseAdmin: {
    from: (t) => mockConsulta('public', t),
    schema: (s) => ({ from: (t) => mockConsulta(s, t) }),
  },
}));
jest.mock('../_lib/auth', () => ({ verifyAuth: async () => ({ user: { restaurant_id: 'rest-1' } }) }));
jest.mock('../_lib/rate-limit', () => ({ checkAndApplyRateLimit: async () => false }));
jest.mock('../_lib/cors', () => ({ setInternalCors: () => {}, handlePreflight: () => false }));
jest.mock('../_lib/secure-logger', () => ({
  createSecureLogger: () => ({ info() {}, warn() {}, error() {} }),
}));

const handler = require('../data-deletion');

async function apagar() {
  const res = { status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } };
  await handler({ method: 'DELETE', headers: {}, body: { customer_phone: '+5511900000000' } }, res);
  return res;
}

beforeEach(() => { consultas.length = 0; falhaNaMemoria = null; });

it('apaga a memória do gerente que cita o telefone, só deste restaurante', async () => {
  const res = await apagar();
  expect(res.code).toBe(200);
  expect(res.body.details.memory_records_deleted).toBe(1);
  expect(consultas.find((q) => q.tabela === 'manager_memory')).toMatchObject({
    schema: 'public', op: 'delete', filtros: { restaurant_id: 'rest-1', content: '%+5511900000000%' },
  });
});

it('se a memória não pôde ser apagada, a resposta diz', async () => {
  falhaNaMemoria = 'timeout';
  const res = await apagar();
  expect(res.body.details.memory_deletion_failed).toBe('timeout');
});
