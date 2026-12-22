var mockFrom = jest.fn();
var mockSchemaFrom = jest.fn();
var mockGetUserById = jest.fn();
var mockSupabaseAdmin = {
  from: mockFrom,
  schema: jest.fn().mockReturnValue({ from: mockSchemaFrom }),
  auth: { admin: { getUserById: mockGetUserById } },
};

jest.mock('../_lib/supabase', () => ({ supabaseAdmin: mockSupabaseAdmin }));
jest.mock('../_lib/secure-logger', () => ({
  createSecureLogger: () => ({ error: jest.fn(), info: jest.fn(), warn: jest.fn() }),
}));
jest.mock('../_lib/sentry', () => ({
  initSentry: jest.fn(),
  captureMessage: jest.fn(),
  captureException: jest.fn(),
}));
jest.mock('../_lib/cron-tracker', () => ({
  logCronRun: jest.fn().mockResolvedValue(undefined),
}));

var mockDeleteAgent = jest.fn();
jest.mock('../_services/elevenlabsAgentService', () => ({ deleteAgent: (...a) => mockDeleteAgent(...a) }));

const handler = require('../_crons/cleanup-expired-demos');

function mockRes() {
  const r = {};
  r.status = jest.fn().mockReturnValue(r);
  r.json = jest.fn().mockReturnValue(r);
  return r;
}

// restaurant_config after the first read: the claim right before the first delete
// (update.eq.eq.select) and the last delete (delete.eq.eq.select). `claim` and `last` are the answers.
const ROW = { data: [{ id: 'demo-1' }], error: null };
function configTable({ claim = ROW, last = ROW, calls = [] } = {}) {
  const operation = (op, answer) => jest.fn((value) => {
    const filters = {};
    const query = {
      eq: (column, v) => { filters[column] = v; return query; },
      select: async () => { calls.push({ op, value, filters }); return typeof answer === 'function' ? answer() : answer; },
    };
    return query;
  });
  return { update: operation('claim', claim), delete: operation('delete', last) };
}

beforeAll(() => { process.env.CRON_SECRET = 'test-cron-secret'; });
afterAll(() => { delete process.env.CRON_SECRET; });
beforeEach(() => { jest.clearAllMocks(); mockDeleteAgent.mockResolvedValue({ success: true }); });

describe('cron/cleanup-expired-demos', () => {
  test('returns 401 for wrong CRON_SECRET', async () => {
    const req = { headers: { authorization: 'Bearer wrong' } };
    const res = mockRes();
    await handler(req, res);
    expect(res.status).toHaveBeenCalledWith(401);
  });

  test('returns 200 with 0 deleted when no expired demos', async () => {
    mockSchemaFrom.mockReturnValue({
      select: jest.fn().mockReturnValue({
        eq: jest.fn().mockReturnValue({
          lt: jest.fn().mockResolvedValue({ data: [], error: null }),
        }),
      }),
    });

    const req = { headers: { authorization: 'Bearer test-cron-secret' } };
    const res = mockRes();
    await handler(req, res);
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ success: true, deleted_demos: 0 }));
  });

  test('deletes expired demos and dependent data', async () => {
    // First call to schema: fetch expired demos
    // Subsequent calls: delete restaurant_config
    let schemaCallCount = 0;
    mockSupabaseAdmin.schema.mockImplementation(() => ({
      from: jest.fn().mockImplementation(() => {
        schemaCallCount++;
        if (schemaCallCount === 1) {
          return {
            select: jest.fn().mockReturnValue({
              eq: jest.fn().mockReturnValue({
                lt: jest.fn().mockResolvedValue({
                  data: [{ id: 'demo-1', restaurant_name: 'Demo', demo_expires_at: '2026-01-01', demo_contact_email: 'a@b.com' }],
                  error: null,
                }),
              }),
            }),
          };
        }
        return configTable();
      }),
    }));

    // Mock per-table to cover BOTH shapes the cron uses on public schema:
    //  - delete().eq()       — dependent tables + reservations + tables
    //  - delete().in()       — ml_interventions (by reservation_id list)
    //  - select('id').eq()   — reservations lookup that feeds ml_interventions
    //  - select.eq.maybeSingle — V.5 cron_config kill-switch probe
    mockFrom.mockImplementation((table) => {
      if (table === 'cron_config') {
        // V.5 kill switch: return a chain whose maybeSingle resolves
        // to no row → fail-open, cron stays enabled.
        return {
          select: jest.fn().mockReturnValue({
            eq: jest.fn().mockReturnValue({
              maybeSingle: jest.fn().mockResolvedValue({ data: null, error: null }),
            }),
          }),
        };
      }
      if (table === 'reservations') {
        // Cron calls both `.select('id').eq(...)` (to feed ml_interventions
        // cleanup) AND `.delete({count}).eq(...)` (to delete rows).
        return {
          select: jest.fn().mockReturnValue({
            eq: jest.fn().mockResolvedValue({
              data: [{ id: 'res-1' }, { id: 'res-2' }],
              error: null,
            }),
          }),
          delete: jest.fn().mockReturnValue({
            eq: jest.fn().mockResolvedValue({ error: null, count: 2 }),
          }),
        };
      }
      if (table === 'ml_interventions') {
        return {
          delete: jest.fn().mockReturnValue({
            in: jest.fn().mockResolvedValue({ error: null }),
          }),
        };
      }
      // All other dependent tables + final `tables` delete.
      return {
        delete: jest.fn().mockReturnValue({
          eq: jest.fn().mockResolvedValue({ error: null, count: 5 }),
        }),
      };
    });

    const req = { headers: { authorization: 'Bearer test-cron-secret' } };
    const res = mockRes();
    await handler(req, res);
    expect(res.status).toHaveBeenCalledWith(200);
    const json = res.json.mock.calls[0][0];
    expect(json.success).toBe(true);
    expect(json.deleted_demos).toBe(1);
  });

  // ── Guarda de posse (G5, risco 2) ────────────────────────────────────────
  //
  // Estes quatro testes cobrem o cenário que ainda NÃO existe: quando a linha
  // do demo passar a ser promovida a conta real (attach do user_id +
  // is_demo=false), uma lambda que congele no meio do flip deixa a linha com
  // dono real e is_demo ainda true. Este cron a apagaria 30 dias depois, com
  // assinatura, histórico e memória do gerente junto.
  //
  // Escritos ANTES da promoção existir de propósito: o custo de errar aqui é
  // um cliente pagante apagado, e a janela entre "promoção mergeada" e "bomba
  // detona" é de 30 dias — tempo de sobra para ninguém lembrar do risco.
  function montaCandidatos(linhas) {
    let schemaCallCount = 0;
    mockSupabaseAdmin.schema.mockImplementation(() => ({
      from: jest.fn().mockImplementation(() => {
        schemaCallCount++;
        if (schemaCallCount === 1) {
          return {
            select: jest.fn().mockReturnValue({
              eq: jest.fn().mockReturnValue({
                lt: jest.fn().mockResolvedValue({ data: linhas, error: null }),
              }),
            }),
          };
        }
        return configTable();
      }),
    }));
    mockFrom.mockImplementation((table) => {
      if (table === 'cron_config') {
        return { select: jest.fn().mockReturnValue({ eq: jest.fn().mockReturnValue({
          maybeSingle: jest.fn().mockResolvedValue({ data: null, error: null }) }) }) };
      }
      if (table === 'reservations') {
        return {
          select: jest.fn().mockReturnValue({ eq: jest.fn().mockResolvedValue({ data: [], error: null }) }),
          delete: jest.fn().mockReturnValue({ eq: jest.fn().mockResolvedValue({ error: null, count: 0 }) }),
        };
      }
      if (table === 'ml_interventions') {
        return { delete: jest.fn().mockReturnValue({ in: jest.fn().mockResolvedValue({ error: null }) }) };
      }
      return { delete: jest.fn().mockReturnValue({ eq: jest.fn().mockResolvedValue({ error: null, count: 0 }) }) };
    });
  }

  const CANDIDATO = { id: 'demo-1', restaurant_name: 'Demo', demo_expires_at: '2026-01-01', demo_contact_email: 'a@b.com' };

  test('NÃO apaga linha cujo user_id pertence a uma conta real (promoção parcial)', async () => {
    montaCandidatos([{ ...CANDIDATO, user_id: 'dono-de-verdade' }]);
    mockGetUserById.mockResolvedValue({ data: { user: { id: 'dono-de-verdade' } }, error: null });

    const res = mockRes();
    await handler({ headers: { authorization: 'Bearer test-cron-secret' } }, res);

    const json = res.json.mock.calls[0][0];
    expect(json.deleted_demos).toBe(0);
    expect(json.pulados_por_dono).toBe(1);
  });

  test('apaga normalmente quando o user_id é sintético (não existe em auth.users)', async () => {
    montaCandidatos([{ ...CANDIDATO, user_id: 'uuid-sintetico-do-demo' }]);
    mockGetUserById.mockResolvedValue({ data: { user: null }, error: { status: 404, message: 'User not found' } });

    const res = mockRes();
    await handler({ headers: { authorization: 'Bearer test-cron-secret' } }, res);

    const json = res.json.mock.calls[0][0];
    expect(json.deleted_demos).toBe(1);
    expect(json.pulados_por_dono).toBe(0);
  });

  test('na DÚVIDA não apaga — falha ao verificar o dono pula a linha', async () => {
    montaCandidatos([{ ...CANDIDATO, user_id: 'indeterminado' }]);
    mockGetUserById.mockRejectedValue(new Error('auth service unreachable'));

    const res = mockRes();
    await handler({ headers: { authorization: 'Bearer test-cron-secret' } }, res);

    const json = res.json.mock.calls[0][0];
    expect(json.deleted_demos).toBe(0);
    expect(json.pulados_por_dono).toBe(1);
  });

  test('teto de sanidade: aborta sem apagar nada quando o predicado traz demais', async () => {
    const muitos = Array.from({ length: 51 }, (_, i) => ({ ...CANDIDATO, id: `demo-${i}`, user_id: `u-${i}` }));
    montaCandidatos(muitos);
    mockGetUserById.mockResolvedValue({ data: { user: null }, error: { status: 404, message: 'User not found' } });

    const res = mockRes();
    await handler({ headers: { authorization: 'Bearer test-cron-secret' } }, res);

    const json = res.json.mock.calls[0][0];
    expect(json.aborted).toBe('candidate_count_exceeds_ceiling');
    expect(json.deleted_demos).toBe(0);
    // O teto tem que barrar ANTES de qualquer delete — não adianta abortar
    // depois de já ter apagado 50.
    expect(mockGetUserById).not.toHaveBeenCalled();
  });

  test('returns 500 on database fetch error', async () => {
    mockSchemaFrom.mockReturnValue({
      select: jest.fn().mockReturnValue({
        eq: jest.fn().mockReturnValue({
          lt: jest.fn().mockResolvedValue({ data: null, error: { message: 'DB error' } }),
        }),
      }),
    });

    const req = { headers: { authorization: 'Bearer test-cron-secret' } };
    const res = mockRes();
    await handler(req, res);
    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ success: false }));
  });

  // 2026-11-16: a failed table or agent delete only logged a warning and the
  // demo row was deleted anyway. The row is the only link to its tables and
  // to its ElevenLabs agent, so both were stranded for good (72 orphan tables
  // and dozens of orphan agents found on 2026-11-15). Now the row stays and
  // the next run retries.
  describe('a failed delete keeps the demo row for the next run', () => {
    function monta({ tablesError = null, claim, last }) {
      const calls = [];
      let schemaCallCount = 0;
      mockSupabaseAdmin.schema.mockImplementation(() => ({
        from: jest.fn().mockImplementation(() => {
          schemaCallCount++;
          if (schemaCallCount === 1) {
            return { select: jest.fn().mockReturnValue({ eq: jest.fn().mockReturnValue({
              lt: jest.fn().mockResolvedValue({ data: [{ ...CANDIDATO, user_id: null }], error: null }) }) }) };
          }
          return configTable({ claim, last, calls });
        }),
      }));
      mockFrom.mockImplementation((table) => {
        if (table === 'cron_config') {
          return { select: jest.fn().mockReturnValue({ eq: jest.fn().mockReturnValue({ maybeSingle: jest.fn().mockResolvedValue({ data: null, error: null }) }) }) };
        }
        if (table === 'reservations') {
          return { select: jest.fn().mockReturnValue({ eq: jest.fn().mockResolvedValue({ data: [], error: null }) }),
            delete: jest.fn().mockReturnValue({ eq: jest.fn().mockResolvedValue({ error: null, count: 0 }) }) };
        }
        if (table === 'tables') {
          return { delete: jest.fn().mockReturnValue({ eq: jest.fn().mockResolvedValue({ error: tablesError }) }) };
        }
        return { delete: jest.fn().mockReturnValue({ eq: jest.fn().mockResolvedValue({ error: null, count: 0 }) }) };
      });
      return calls;
    }

    test('tables that fail to delete keep the demo row (and its agent)', async () => {
      const calls = monta({ tablesError: { message: 'timeout' } });
      const res = mockRes();
      await handler({ headers: { authorization: 'Bearer test-cron-secret' } }, res);
      expect(calls.filter(({ op }) => op === 'delete')).toEqual([]);
      expect(mockDeleteAgent).not.toHaveBeenCalled();
      expect(res.json.mock.calls[0][0]).toMatchObject({ deleted_demos: 0 });
    });

    test('an agent that fails to delete keeps the demo row, which holds its id', async () => {
      const calls = monta({});
      mockDeleteAgent.mockResolvedValue({ success: false, error: 'Failed to delete agent from ElevenLabs' });
      const res = mockRes();
      await handler({ headers: { authorization: 'Bearer test-cron-secret' } }, res);
      expect(calls.filter(({ op }) => op === 'delete')).toEqual([]);
      expect(res.json.mock.calls[0][0]).toMatchObject({ deleted_demos: 0 });
    });

    test('when everything succeeds, the demo row goes', async () => {
      const calls = monta({});
      const res = mockRes();
      await handler({ headers: { authorization: 'Bearer test-cron-secret' } }, res);
      // Both writes carry the condition: only a row that is still a test.
      expect(calls).toEqual([
        { op: 'claim', value: { demo_token: null }, filters: { id: 'demo-1', is_demo: true } },
        { op: 'delete', value: undefined, filters: { id: 'demo-1', is_demo: true } },
      ]);
      expect(res.json.mock.calls[0][0]).toMatchObject({ deleted_demos: 1 });
    });

    // The list is read once and a run can take minutes. The owner may press
    // "Ficar com ela" in between: from then on the row is a real restaurant.
    const deletes = () => mockFrom.mock.results.filter(({ value }) => value.delete?.mock.calls.length > 0).length;

    test.each([
      ['a row that became real during the run', { data: [], error: null }],
      ['a database error on the second check', { data: null, error: { message: 'timeout' } }],
      ['a second check that throws', () => { throw new Error('socket closed'); }],
    ])('%s loses nothing: no delete in any table, bookings included, and the agent stays', async (_name, claim) => {
      const calls = monta({ claim });
      const res = mockRes();
      await handler({ headers: { authorization: 'Bearer test-cron-secret' } }, res);
      expect(calls.map(({ op }) => op)).toEqual(['claim']);
      expect(deletes()).toBe(0);
      expect(mockDeleteAgent).not.toHaveBeenCalled();
      expect(res.json.mock.calls[0][0]).toMatchObject({ success: true, deleted_demos: 0, skipped_not_test: 1 });
    });

    test('the last delete removed no row: it is not counted as deleted', async () => {
      monta({ last: { data: [], error: null } });
      const res = mockRes();
      await handler({ headers: { authorization: 'Bearer test-cron-secret' } }, res);
      expect(res.json.mock.calls[0][0]).toMatchObject({ deleted_demos: 0, failed_demos: 1 });
    });
  });
});

