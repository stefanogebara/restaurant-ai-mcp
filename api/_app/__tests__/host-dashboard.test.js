/**
 * Host Dashboard API Tests
 *
 * Tests all 14 actions: dashboard, check-in, check-walk-in, seat-party,
 * complete-service, mark-table-clean, update-table-status,
 * update-table-position, update-table-properties, link-tables, unlink-tables,
 * delete-table, create-table, auto-assign-shapes.
 * Follows multi-tenancy.test.js mock pattern.
 */

// ---------------------------------------------------------------------------
// Fake environment
// ---------------------------------------------------------------------------
process.env.SUPABASE_URL = 'https://fake.supabase.co';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'fake-service-role-key';
process.env.SUPABASE_ANON_KEY = 'fake-anon-key';

const RESTAURANT_ID = 'rest-dashboard-001';

// ---------------------------------------------------------------------------
// Chainable Supabase mock for supabase query
// ---------------------------------------------------------------------------
function mockCreateChainableMock(resolvedValue = { data: null, error: null }) {
  const calls = [];
  const handler = {
    get(target, prop) {
      if (prop === 'then') return (resolve) => resolve(resolvedValue);
      if (prop === '__calls') return calls;
      return (...args) => {
        calls.push({ method: prop, args });
        return proxy;
      };
    },
  };
  const proxy = new Proxy({}, handler);
  return proxy;
}

// ---------------------------------------------------------------------------
// Mocks
// ---------------------------------------------------------------------------
const mockGetAllTables = jest.fn(() =>
  Promise.resolve({
    success: true,
    tables: [
      { id: 't1', table_number: 1, capacity: 4, location: 'Main', status: 'available', is_fixed: false, is_joinable: true, shape: 'square' },
      { id: 't2', table_number: 2, capacity: 2, location: 'Patio', status: 'occupied', is_fixed: false, is_joinable: true, shape: 'round' },
    ],
  })
);

const mockGetActiveServiceRecords = jest.fn(() =>
  Promise.resolve({
    success: true,
    service_records: [
      {
        service_id: 'SRV-001',
        customer_name: 'Alice',
        customer_phone: '+1111',
        party_size: 2,
        table_ids: '2',
        seated_at: new Date(Date.now() - 30 * 60 * 1000).toISOString(),
        estimated_departure: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
      },
    ],
  })
);

const mockGetUpcomingReservations = jest.fn(() =>
  Promise.resolve({
    success: true,
    reservations: [
      { reservation_id: 'RES-001', customer_name: 'Bob', party_size: 4, time: '19:00', date: '2026-03-15' },
    ],
  })
);

const mockFindReservation = jest.fn(() =>
  Promise.resolve({
    success: true,
    reservation: {
      reservation_id: 'RES-001',
      customer_name: 'Bob',
      party_size: 4,
    },
  })
);

const mockUpdateReservation = jest.fn(() => Promise.resolve({ success: true }));
const mockCreateServiceRecord = jest.fn(() => Promise.resolve({ success: true }));
const mockUpdateServiceRecord = jest.fn(() =>
  Promise.resolve({
    success: true,
    service_record: { reservation_id: 'RES-001', table_ids: '1', seated_at: new Date().toISOString() },
  })
);
const mockSeatBookedParty = jest.fn();
const mockSettleArrivalDeposit = jest.fn().mockResolvedValue('released');
const mockDeleteServiceRecord = jest.fn(() => Promise.resolve({ success: true }));
const mockUpdateTable = jest.fn(() =>
  Promise.resolve({ success: true, data: { fields: { 'Table Number': 1 } } })
);
const mockGenerateServiceId = jest.fn(() => 'SRV-TEST-001');
const mockFindBestTableCombination = jest.fn(() => [
  { tables: [{ id: 't1', table_number: 1, capacity: 4 }], totalCapacity: 4, waste: 0 },
]);
const mockCanAccommodateParty = jest.fn(() => true);
const mockCreateTable = jest.fn(() =>
  Promise.resolve({ success: true, table: { id: 't3', table_number: 3 } })
);
const mockUpdateTableConfig = jest.fn(() => Promise.resolve({ success: true, table: {} }));
const mockDeleteTable = jest.fn(() => Promise.resolve({ success: true, table_number: 1 }));
const mockLinkTables = jest.fn(() => Promise.resolve({ success: true }));
const mockUnlinkTables = jest.fn(() => Promise.resolve({ success: true }));
const mockGetTableById = jest.fn(() =>
  Promise.resolve({ success: true, table: { id: 't1', table_number: 1, status: 'available' } })
);

jest.mock('../_lib/deposit-change-release', () => ({
  settleChangedDepositForReservation: mockSettleArrivalDeposit,
}));
jest.mock('../_lib/supabase', () => ({
  supabaseAdmin: { rpc: mockSeatBookedParty },
  getAllTables: mockGetAllTables,
  getActiveServiceRecords: mockGetActiveServiceRecords,
  getUpcomingReservations: mockGetUpcomingReservations,
  findReservation: mockFindReservation,
  updateReservation: mockUpdateReservation,
  createServiceRecord: mockCreateServiceRecord,
  updateServiceRecord: mockUpdateServiceRecord,
  deleteServiceRecord: mockDeleteServiceRecord,
  updateTable: mockUpdateTable,
  generateServiceId: mockGenerateServiceId,
  findBestTableCombination: mockFindBestTableCombination,
  canAccommodateParty: mockCanAccommodateParty,
  createTable: mockCreateTable,
  updateTableConfig: mockUpdateTableConfig,
  deleteTable: mockDeleteTable,
  linkTables: mockLinkTables,
  unlinkTables: mockUnlinkTables,
  getTableById: mockGetTableById,
  query: {
    rpc: jest.fn().mockResolvedValue({ data: [], error: null }),
    schema: jest.fn(() => ({
      from: jest.fn(() => mockCreateChainableMock({ data: { slug: 'test-restaurant' }, error: null })),
    })),
    // Source post-2026 also uses query.from() directly for an orphan-reservation
    // check on delete-table (line 272 of floor-plan-actions.js). Default to
    // empty result so the delete proceeds — tests asserting blocked-delete
    // can override the chain explicitly.
    from: jest.fn(() => mockCreateChainableMock({ data: [], error: null })),
  },
}));

jest.mock('../_ml/data-logger', () => ({
  logCustomerShowedUp: jest.fn(() => Promise.resolve()),
  logCustomerCancelled: jest.fn(() => Promise.resolve()),
}));

jest.mock('../_lib/validation', () => ({
  validateServiceRecord: jest.fn(() => ({ valid: true, errors: [] })),
  sanitizeInput: jest.fn((v) => v),
  validateWaitlistEntry: jest.fn(() => ({ valid: true, errors: [] })),
}));

jest.mock('../_lib/cors', () => ({
  setInternalCors: jest.fn(),
  handlePreflight: jest.fn(() => false),
}));

jest.mock('../_lib/auth', () => ({
  verifyAuth: jest.fn(() =>
    Promise.resolve({
      user: { id: 'user-1', restaurant_id: RESTAURANT_ID, timezone: 'UTC' },
    })
  ),
}));

jest.mock('../_lib/rate-limit', () => ({
  checkAndApplyRateLimit: jest.fn(() => Promise.resolve(false)),
}));

jest.mock('../_lib/constants', () => ({
  getDiningDuration: jest.fn(() => 90),
  DEFAULT_DINING_DURATION_MINUTES: 90,
}));

jest.mock('../_lib/secure-logger', () => ({
  createSecureLogger: jest.fn(() => ({
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  })),
}));

jest.mock('../_lib/subscription-middleware', () => ({
  inlineCheckSubscription: jest.fn().mockResolvedValue(false),
  softCheckSubscription: jest.fn().mockResolvedValue(false),
  checkSubscriptionByRestaurantId: jest.fn().mockResolvedValue({ active: true, plan: 'growth', status: 'active' }),
  inlineRequireFeature: jest.fn().mockReturnValue(false),
  checkSubscription: jest.fn((req, res, next) => next()),
  requireFeature: jest.fn(() => (req, res, next) => next()),
  checkReservationLimits: jest.fn((req, res, next) => next()),
  isDemoRestaurant: jest.fn().mockResolvedValue(false),
}));

jest.mock('../_lib/sentry', () => ({
  initSentry: jest.fn(),
  captureException: jest.fn(),
}));

// ---------------------------------------------------------------------------
// Require handler
// ---------------------------------------------------------------------------
const dashboardHandler = require('../host-dashboard');

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function mockReqRes({ action, method = 'POST', body = {} } = {}) {
  const req = {
    method,
    query: { action },
    body,
    headers: { authorization: 'Bearer test-token' },
    socket: { remoteAddress: '127.0.0.1' },
    ip: '127.0.0.1',
  };
  const res = {
    status: jest.fn().mockReturnThis(),
    json: jest.fn().mockReturnThis(),
    setHeader: jest.fn(),
    end: jest.fn(),
  };
  return { req, res };
}

beforeEach(() => {
  jest.clearAllMocks();
  // clearAllMocks resets call history but does NOT drain mockResolvedValueOnce
  // queues. Tests using `.mockResolvedValueOnce(failure)` can leak failure
  // responses into the next test. Reset + re-init the mocks that use Once.
  mockUpdateTableConfig.mockReset();
  mockUpdateTableConfig.mockResolvedValue({ success: true, table: {} });
  mockDeleteTable.mockReset();
  mockDeleteTable.mockResolvedValue({ success: true });
});

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('GET dashboard action', () => {
  test('returns tables, active parties, and reservations', async () => {
    const { req, res } = mockReqRes({ action: 'dashboard', method: 'GET' });

    await dashboardHandler(req, res);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(mockGetAllTables).toHaveBeenCalledWith(RESTAURANT_ID);
    expect(mockGetActiveServiceRecords).toHaveBeenCalledWith(RESTAURANT_ID);
    // 35 minutes of grace: a late guest stays on the dashboard (the live room).
    expect(mockGetUpcomingReservations).toHaveBeenCalledWith(RESTAURANT_ID, 'UTC', { lateGraceMinutes: 35 });

    const responseData = res.json.mock.calls[0][0];
    expect(responseData.tables).toBeDefined();
    expect(responseData.active_parties).toBeDefined();
    expect(responseData.upcoming_reservations).toBeDefined();
    expect(responseData.summary).toBeDefined();
    expect(responseData.summary.total_capacity).toBe(6);
  });

  test('a saved table reads Reserved only around its booking: 60 minutes before to 35 after', async () => {
    // The restaurant of the test is in UTC: 19:30 on its wall.
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] }).setSystemTime(new Date('2026-03-15T19:30:00Z'));
    const statusOfT1 = async (booking) => {
      mockGetUpcomingReservations.mockResolvedValueOnce({ success: true, reservations: [
        { reservation_id: 'R', customer_name: 'Ana', party_size: 2, table_ids: ['t1'], ...booking },
      ] });
      const { req, res } = mockReqRes({ action: 'dashboard', method: 'GET' });
      await dashboardHandler(req, res);
      return res.json.mock.calls[0][0].tables.find(t => t.id === 't1').status;
    };
    try {
      expect(await statusOfT1({ date: '2026-03-15', time: '20:00' })).toBe('Reserved');   // due in 30 min
      expect(await statusOfT1({ date: '2026-03-15', time: '19:00' })).toBe('Reserved');   // 30 min late
      expect(await statusOfT1({ date: '2026-03-15', time: '22:00' })).toBe('Available');  // tonight, later
      expect(await statusOfT1({ date: '2026-03-15', time: '18:30' })).toBe('Available');  // past the late window
      expect(await statusOfT1({ date: '2026-03-22', time: '19:30' })).toBe('Available');  // next week
      expect(await statusOfT1({ date: '2026-03-15', time: '19:40', checked_in: true })).toBe('Available'); // already seated elsewhere
    } finally {
      jest.useRealTimers();
    }
  });

  test('returns the restaurant’s cancelled deposits separately from service metrics', async () => {
    const deposits = [
      { reservation_id: 'pending', customer_name: 'Guest', date: '2026-01-15', time: '18:00', deposit_currency: 'eur', deposit_release_pending: true, deposit_outstanding_amount: null },
      { reservation_id: 'partial', customer_name: 'Guest', date: '2026-01-15', time: '17:00', deposit_currency: 'eur', deposit_release_pending: false, deposit_outstanding_amount: 14.5 },
    ];
    const { query } = require('../_lib/supabase');
    query.rpc.mockResolvedValueOnce({ data: deposits, error: null });
    const { req, res } = mockReqRes({ action: 'dashboard', method: 'GET' });

    await dashboardHandler(req, res);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(query.rpc).toHaveBeenCalledWith('list_cancelled_reservation_deposits', { p_restaurant_id: RESTAURANT_ID });
    const data = res.json.mock.calls[0][0];
    expect(data.cancelled_reservation_deposits).toEqual(deposits);
    expect(data.upcoming_reservations.map(row => row.reservation_id)).toEqual(['RES-001']);
    expect(data.summary).toMatchObject({ upcoming_reservations: 1, peak_hours: '7PM' });
  });

  test('keeps the dashboard available if the cancelled deposits lookup fails', async () => {
    const { query } = require('../_lib/supabase');
    query.rpc.mockResolvedValueOnce({ data: null, error: { code: 'PGRST202' } });
    const { req, res } = mockReqRes({ action: 'dashboard', method: 'GET' });

    await dashboardHandler(req, res);

    expect(res.status).toHaveBeenCalledWith(200);
    const data = res.json.mock.calls[0][0];
    expect(data.cancelled_reservation_deposits).toBeNull();
    expect(data.summary.upcoming_reservations).toBe(1);
    expect(data.upcoming_reservations.map(row => row.reservation_id)).toEqual(['RES-001']);
  });

  test('dashboard summary calculates occupancy correctly', async () => {
    const { req, res } = mockReqRes({ action: 'dashboard', method: 'GET' });

    await dashboardHandler(req, res);

    const summary = res.json.mock.calls[0][0].summary;
    expect(summary.total_capacity).toBe(6);
    expect(summary.active_parties).toBe(1);
    expect(summary.upcoming_reservations).toBe(1);
  });
});

describe('POST check-in action', () => {
  test('checks in a reservation and recommends tables', async () => {
    const { req, res } = mockReqRes({
      action: 'check-in',
      body: { reservation_id: 'RES-001' },
    });

    await dashboardHandler(req, res);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(mockFindReservation).toHaveBeenCalledWith(RESTAURANT_ID, { reservation_id: 'RES-001' });
  });

  test('rejects check-in without reservation_id', async () => {
    const { req, res } = mockReqRes({
      action: 'check-in',
      body: {},
    });

    await dashboardHandler(req, res);

    expect(res.status).toHaveBeenCalledWith(400);
  });

  test('returns 404 when reservation not found', async () => {
    mockFindReservation.mockResolvedValueOnce({ success: false });

    const { req, res } = mockReqRes({
      action: 'check-in',
      body: { reservation_id: 'RES-NONEXISTENT' },
    });

    await dashboardHandler(req, res);

    expect(res.status).toHaveBeenCalledWith(404);
  });

  test('advises seating when PostgREST table status is formatted for display', async () => {
    const table = { id: 't1', table_number: 1, capacity: 4, status: 'Available' };
    mockGetAllTables.mockResolvedValueOnce({ success: true, tables: [table] });
    const { req, res } = mockReqRes({ action: 'check-in', body: { reservation_id: 'RES-001' } });

    await dashboardHandler(req, res);

    expect(mockFindBestTableCombination).toHaveBeenCalledWith([table], 4);
    expect(res.json.mock.calls[0][0].success).toBe(true);
    expect(mockSeatBookedParty).not.toHaveBeenCalled();
    expect(mockSettleArrivalDeposit).not.toHaveBeenCalled();
  });

});

describe('POST complete-service action', () => {
  // Auditoria de 28/12/2026, F5: o passo de feedback da conclusão nunca rodou,
  // e a pesquisa pós-visita já sai pelo cron send-surveys. Se a conclusão
  // voltar a agendar feedback, o cliente recebe duas mensagens.
  test('completion schedules no feedback request, even when the record carries a phone', async () => {
    const feedback = require('../_services/feedbackService');
    const spy = jest.spyOn(feedback, 'scheduleFeedback').mockResolvedValue(null);
    mockUpdateServiceRecord.mockResolvedValueOnce({
      success: true,
      service_record: { service_id: 'SRV-001', table_ids: ['1'], status: 'completed', customer_phone: '+12025550123', customer_name: 'Alice' },
    });
    const { req, res } = mockReqRes({ action: 'complete-service', body: { service_record_id: 'SRV-001' } });

    await dashboardHandler(req, res);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  test('completes a service and frees tables', async () => {
    const { req, res } = mockReqRes({
      action: 'complete-service',
      body: { service_record_id: 'SRV-001' },
    });

    await dashboardHandler(req, res);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(mockUpdateServiceRecord).toHaveBeenCalledWith(
      RESTAURANT_ID,
      'SRV-001',
      expect.objectContaining({ status: 'completed' })
    );
  });

  // Auditoria de 28/12/2026, F1: a segunda conclusão liberava a mesa de novo,
  // com outro grupo já sentado nela.
  test('a repeated completion answers 200 and frees no table', async () => {
    mockUpdateServiceRecord.mockResolvedValueOnce({ success: false, error: true, code: 'already_completed' });
    mockUpdateTable.mockClear();
    const { req, res } = mockReqRes({ action: 'complete-service', body: { service_record_id: 'SRV-001' } });

    await dashboardHandler(req, res);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ success: true, already_completed: true, tables_freed: [] }));
    expect(mockUpdateTable).not.toHaveBeenCalled();
  });

  test('an unknown service answers 404 and frees no table', async () => {
    mockUpdateServiceRecord.mockResolvedValueOnce({ success: false, error: true, code: 'not_found' });
    mockUpdateTable.mockClear();
    const { req, res } = mockReqRes({ action: 'complete-service', body: { service_record_id: 'SRV-NOPE' } });

    await dashboardHandler(req, res);

    expect(res.status).toHaveBeenCalledWith(404);
    expect(mockUpdateTable).not.toHaveBeenCalled();
  });

  test('rejects without service_record_id', async () => {
    const { req, res } = mockReqRes({
      action: 'complete-service',
      body: {},
    });

    await dashboardHandler(req, res);

    expect(res.status).toHaveBeenCalledWith(400);
  });
});

describe('POST create-table action', () => {
  test('creates a new table', async () => {
    const { req, res } = mockReqRes({
      action: 'create-table',
      body: { table_number: 10, capacity: 6 },
    });

    await dashboardHandler(req, res);

    expect(res.status).toHaveBeenCalledWith(201);
    expect(mockCreateTable).toHaveBeenCalledWith(
      RESTAURANT_ID,
      expect.objectContaining({
        table_number: '10',
        capacity: 6,
      })
    );
  });

  test('rejects create-table without table_number', async () => {
    const { req, res } = mockReqRes({
      action: 'create-table',
      body: { capacity: 4 },
    });

    await dashboardHandler(req, res);

    expect(res.status).toHaveBeenCalledWith(400);
  });

  test('rejects create-table without capacity', async () => {
    const { req, res } = mockReqRes({
      action: 'create-table',
      body: { table_number: 10 },
    });

    await dashboardHandler(req, res);

    expect(res.status).toHaveBeenCalledWith(400);
  });
});

describe('Invalid action', () => {
  test('returns 400 for unknown action', async () => {
    const { req, res } = mockReqRes({ action: 'nonexistent_action' });

    await dashboardHandler(req, res);

    expect(res.status).toHaveBeenCalledWith(400);
  });
});

describe('Authentication', () => {
  test('returns 401 without auth', async () => {
    const { verifyAuth } = require('../_lib/auth');
    verifyAuth.mockResolvedValueOnce({ error: 'Authentication required', status: 401 });

    const { req, res } = mockReqRes({ action: 'dashboard' });

    await dashboardHandler(req, res);

    expect(res.status).toHaveBeenCalledWith(401);
  });
});

describe('Rate limiting', () => {
  test('returns early when rate limited', async () => {
    const { checkAndApplyRateLimit } = require('../_lib/rate-limit');
    checkAndApplyRateLimit.mockResolvedValueOnce(true);

    const { req, res } = mockReqRes({ action: 'dashboard' });

    await dashboardHandler(req, res);

    expect(mockGetAllTables).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// OPTIONS preflight
// ---------------------------------------------------------------------------
describe('OPTIONS preflight', () => {
  test('returns early when handlePreflight returns true', async () => {
    const { handlePreflight } = require('../_lib/cors');
    handlePreflight.mockReturnValueOnce(true);

    const { req, res } = mockReqRes({ action: 'dashboard', method: 'OPTIONS' });
    await dashboardHandler(req, res);

    expect(mockGetAllTables).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// Dashboard error path
// ---------------------------------------------------------------------------
describe('Dashboard error paths', () => {
  test('returns 500 when getAllTables fails', async () => {
    mockGetAllTables.mockResolvedValueOnce({ success: false });

    const { req, res } = mockReqRes({ action: 'dashboard', method: 'GET' });
    await dashboardHandler(req, res);

    expect(res.status).toHaveBeenCalledWith(500);
  });

  test('returns 500 when getActiveServiceRecords fails', async () => {
    mockGetActiveServiceRecords.mockResolvedValueOnce({ success: false });

    const { req, res } = mockReqRes({ action: 'dashboard', method: 'GET' });
    await dashboardHandler(req, res);

    expect(res.status).toHaveBeenCalledWith(500);
  });
});

// ---------------------------------------------------------------------------
// check-walk-in
// ---------------------------------------------------------------------------
describe('POST check-walk-in action', () => {
  test('returns 400 when party_size is missing', async () => {
    const { req, res } = mockReqRes({ action: 'check-walk-in', body: {} });
    await dashboardHandler(req, res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      error: 'Party size is required',
    }));
  });

  test('returns can_accommodate=true when tables are available', async () => {
    const { req, res } = mockReqRes({
      action: 'check-walk-in',
      body: { party_size: 2 },
    });
    await dashboardHandler(req, res);

    expect(res.status).toHaveBeenCalledWith(200);
    const data = res.json.mock.calls[0][0];
    expect(data.success).toBe(true);
    expect(data.can_accommodate).toBe(true);
    expect(data.recommendation).toBeDefined();
  });

  // Auditoria de 28/12/2026, F4: getAllTables devolve o estado como o painel
  // o mostra ('Available'), e a busca comparava com 'available'. Com os dados
  // de verdade ela nunca achava mesa, e a fila de espera não sentava ninguém.
  test('offers a free table when the status arrives as the database layer sends it', async () => {
    const free = { id: 't1', table_number: 1, capacity: 4, location: 'Main', status: 'Available' };
    const busy = { id: 't2', table_number: 2, capacity: 2, location: 'Patio', status: 'Occupied' };
    mockGetAllTables.mockResolvedValueOnce({ success: true, tables: [free, busy] });
    mockFindBestTableCombination.mockClear();
    const { req, res } = mockReqRes({ action: 'check-walk-in', body: { party_size: 2 } });

    await dashboardHandler(req, res);

    expect(mockFindBestTableCombination).toHaveBeenCalledWith([free], 2);
    expect(res.json.mock.calls[0][0].can_accommodate).toBe(true);
  });

  test('returns can_accommodate=false when no tables match', async () => {
    mockFindBestTableCombination.mockReturnValueOnce([]);

    const { req, res } = mockReqRes({
      action: 'check-walk-in',
      body: { party_size: 20 },
    });
    await dashboardHandler(req, res);

    expect(res.status).toHaveBeenCalledWith(200);
    const data = res.json.mock.calls[0][0];
    expect(data.can_accommodate).toBe(false);
    expect(data.estimated_wait_time).toBeDefined();
  });

  test('filters by preferred_location when provided', async () => {
    const { req, res } = mockReqRes({
      action: 'check-walk-in',
      body: { party_size: 2, preferred_location: 'Main' },
    });
    await dashboardHandler(req, res);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(mockFindBestTableCombination).toHaveBeenCalled();
  });

  test('returns 500 when getAllTables fails', async () => {
    mockGetAllTables.mockResolvedValueOnce({ success: false });

    const { req, res } = mockReqRes({
      action: 'check-walk-in',
      body: { party_size: 2 },
    });
    await dashboardHandler(req, res);

    expect(res.status).toHaveBeenCalledWith(500);
  });
});

// ---------------------------------------------------------------------------
// seat-party
// ---------------------------------------------------------------------------
describe('POST seat-party action', () => {
  const validSeatBody = {
    customer_name: 'Alice Smith',
    customer_phone: '+1234567890',
    party_size: 2,
    table_ids: ['t1'],
  };

  test('returns 400 when validation fails', async () => {
    const { validateServiceRecord } = require('../_lib/validation');
    validateServiceRecord.mockReturnValueOnce({ valid: false, errors: ['Name required'] });

    const { req, res } = mockReqRes({
      action: 'seat-party',
      body: { customer_name: '', party_size: 2, table_ids: ['t1'] },
    });
    await dashboardHandler(req, res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      error: 'Validation failed',
    }));
  });

  test('returns 400 when table UUID not found', async () => {
    const { req, res } = mockReqRes({
      action: 'seat-party',
      body: { ...validSeatBody, table_ids: ['nonexistent-uuid'] },
    });
    await dashboardHandler(req, res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      error: expect.stringContaining('not found'),
    }));
  });

  // Auditoria de 28/12/2026, F2: o walk-in gravava o atendimento e depois as
  // mesas, sem olhar o estado delas. Agora é uma função só, que trava e confere.
  test('seats a walk-in through one transaction', async () => {
    mockSeatBookedParty.mockResolvedValueOnce({ data: { state: 'seated', service_id: 'SRV-TEST-001', table_ids: ['t1'] } });
    mockCreateServiceRecord.mockClear();
    mockUpdateTable.mockClear();
    const { req, res } = mockReqRes({
      action: 'seat-party',
      body: validSeatBody,
    });
    await dashboardHandler(req, res);

    expect(res.status).toHaveBeenCalledWith(200);
    const data = res.json.mock.calls[0][0];
    expect(data.success).toBe(true);
    expect(data.service_record_id).toBe('SRV-TEST-001');
    expect(mockSeatBookedParty).toHaveBeenCalledWith('seat_walk_in', expect.objectContaining({
      p_restaurant_id: RESTAURANT_ID, p_service_id: 'SRV-TEST-001', p_table_ids: ['t1'],
      p_customer_name: 'Alice Smith', p_customer_phone: '+1234567890', p_party_size: 2,
    }));
    expect(mockCreateServiceRecord).not.toHaveBeenCalled();
    expect(mockUpdateTable).not.toHaveBeenCalled();
  });

  test('refuses a walk-in when the table was taken, and writes nothing itself', async () => {
    mockSeatBookedParty.mockResolvedValueOnce({ data: { state: 'tables_unavailable' } });
    mockCreateServiceRecord.mockClear();
    mockUpdateTable.mockClear();
    const { req, res } = mockReqRes({ action: 'seat-party', body: validSeatBody });
    await dashboardHandler(req, res);

    expect(res.status).toHaveBeenCalledWith(409);
    expect(res.json.mock.calls[0][0]).toEqual(expect.objectContaining({ success: false, error: 'The selected tables are no longer available' }));
    expect(mockCreateServiceRecord).not.toHaveBeenCalled();
    expect(mockUpdateTable).not.toHaveBeenCalled();
  });

  test('reconciles the hold after booked seating commits', async () => {
    mockSeatBookedParty.mockResolvedValueOnce({
      data: { state: 'seated', reservation_id: 'row-001', service_id: 'SRV-TEST-001', table_ids: ['t1'] },
    });
    const { req, res } = mockReqRes({ action: 'seat-party', body: { ...validSeatBody, reservation_id: 'RES-001' } });

    await dashboardHandler(req, res);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(mockSeatBookedParty).toHaveBeenCalledWith('seat_booked_party', expect.objectContaining({
      p_restaurant_id: RESTAURANT_ID, p_reservation_id: 'RES-001', p_table_ids: ['t1'],
    }));
    expect(mockSettleArrivalDeposit).toHaveBeenCalledWith(RESTAURANT_ID, 'row-001');
    expect(mockCreateServiceRecord).not.toHaveBeenCalled();
  });

  test('does not release the hold when booked seating conflicts', async () => {
    mockSeatBookedParty.mockResolvedValueOnce({ data: { state: 'tables_unavailable' } });
    const { req, res } = mockReqRes({ action: 'seat-party', body: { ...validSeatBody, reservation_id: 'RES-001' } });

    await dashboardHandler(req, res);

    expect(res.status).toHaveBeenCalledWith(409);
    expect(mockSettleArrivalDeposit).not.toHaveBeenCalled();
  });

  test('returns 500 when the walk-in transaction fails', async () => {
    mockSeatBookedParty.mockResolvedValueOnce({ data: null, error: { code: 'XX000' } });

    const { req, res } = mockReqRes({
      action: 'seat-party',
      body: validSeatBody,
    });
    await dashboardHandler(req, res);

    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json.mock.calls[0][0].success).toBe(false);
  });

  test('returns 500 when getAllTables fails during seat-party', async () => {
    mockGetAllTables.mockResolvedValueOnce({ success: false });

    const { req, res } = mockReqRes({
      action: 'seat-party',
      body: validSeatBody,
    });
    await dashboardHandler(req, res);

    expect(res.status).toHaveBeenCalledWith(500);
  });
});

// ---------------------------------------------------------------------------
// mark-table-clean
// ---------------------------------------------------------------------------
describe('POST mark-table-clean action', () => {
  test('returns 400 when table_id is missing', async () => {
    const { req, res } = mockReqRes({ action: 'mark-table-clean', body: {} });
    await dashboardHandler(req, res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      error: 'Table ID is required',
    }));
  });

  test('marks table as available successfully', async () => {
    const { req, res } = mockReqRes({
      action: 'mark-table-clean',
      body: { table_id: 't1' },
    });
    await dashboardHandler(req, res);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(mockUpdateTable).toHaveBeenCalledWith(RESTAURANT_ID, 't1', { status: 'available' });
    const data = res.json.mock.calls[0][0];
    expect(data.success).toBe(true);
  });

  test('returns 500 when DB update fails', async () => {
    mockUpdateTable.mockResolvedValueOnce({ success: false });

    const { req, res } = mockReqRes({
      action: 'mark-table-clean',
      body: { table_id: 't1' },
    });
    await dashboardHandler(req, res);

    expect(res.status).toHaveBeenCalledWith(500);
  });
});

// ---------------------------------------------------------------------------
// update-table-status
// ---------------------------------------------------------------------------
describe('POST update-table-status action', () => {
  test('returns 400 when table_id or status missing', async () => {
    const { req, res } = mockReqRes({ action: 'update-table-status', body: { table_id: 't1' } });
    await dashboardHandler(req, res);

    expect(res.status).toHaveBeenCalledWith(400);
  });

  test('returns 400 for invalid status', async () => {
    const { req, res } = mockReqRes({
      action: 'update-table-status',
      body: { table_id: 't1', status: 'invalid-status' },
    });
    await dashboardHandler(req, res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      error: expect.stringContaining('Invalid status'),
    }));
  });

  test('updates status to available successfully', async () => {
    const { req, res } = mockReqRes({
      action: 'update-table-status',
      body: { table_id: 't1', status: 'available' },
    });
    await dashboardHandler(req, res);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(mockUpdateTable).toHaveBeenCalledWith(RESTAURANT_ID, 't1', { status: 'available' });
  });

  test('handles "being cleaned" status (maps space to underscore)', async () => {
    const { req, res } = mockReqRes({
      action: 'update-table-status',
      body: { table_id: 't1', status: 'being cleaned' },
    });
    await dashboardHandler(req, res);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(mockUpdateTable).toHaveBeenCalledWith(RESTAURANT_ID, 't1', { status: 'being_cleaned' });
  });

  test('returns 500 when DB update fails', async () => {
    mockUpdateTable.mockResolvedValueOnce({ success: false });

    const { req, res } = mockReqRes({
      action: 'update-table-status',
      body: { table_id: 't1', status: 'occupied' },
    });
    await dashboardHandler(req, res);

    expect(res.status).toHaveBeenCalledWith(500);
  });
});

// ---------------------------------------------------------------------------
// update-reservation: removed 20/12/2026. It looked the booking up without a
// filter, saved none of its fields (the columns do not exist) and answered
// 200 (scripts/auditoria-reservas/r17-notas-do-anfitriao.cjs).
// ---------------------------------------------------------------------------
describe('POST update-reservation action (removed)', () => {
  test('is refused as an unknown action and touches nothing', async () => {
    const { req, res } = mockReqRes({ action: 'update-reservation', body: { reservation_id: 'RES-001', internal_notes: 'VIP' } });
    await dashboardHandler(req, res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(mockFindReservation).not.toHaveBeenCalled();
    expect(mockUpdateReservation).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// update-table-position (floor plan editor)
// ---------------------------------------------------------------------------
describe('POST update-table-position action', () => {
  test('returns 400 when table_id is missing', async () => {
    const { req, res } = mockReqRes({
      action: 'update-table-position',
      body: { position_x: 10, position_y: 20 },
    });
    await dashboardHandler(req, res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      error: 'table_id is required',
    }));
  });

  test('returns 400 when position_x or position_y is missing', async () => {
    const { req, res } = mockReqRes({
      action: 'update-table-position',
      body: { table_id: 't1', position_x: 10 },
    });
    await dashboardHandler(req, res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      error: 'position_x and position_y are required',
    }));
  });

  test('updates position successfully', async () => {
    // Floor-plan grid is 24x20; server-side bounds check rejects anything
    // out of range. Use values inside the grid.
    const { req, res } = mockReqRes({
      action: 'update-table-position',
      body: { table_id: 't1', position_x: 10, position_y: 15 },
    });
    await dashboardHandler(req, res);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(mockUpdateTableConfig).toHaveBeenCalledWith(
      RESTAURANT_ID,
      't1',
      expect.objectContaining({ position_x: 10, position_y: 15 })
    );
  });

  test('includes optional width, height, rotation when provided', async () => {
    const { req, res } = mockReqRes({
      action: 'update-table-position',
      body: { table_id: 't1', position_x: 5, position_y: 7, width: 120, height: 80, rotation: 45 },
    });
    await dashboardHandler(req, res);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(mockUpdateTableConfig).toHaveBeenCalledWith(
      RESTAURANT_ID,
      't1',
      expect.objectContaining({ width: 120, height: 80, rotation: 45 })
    );
  });

  test('returns 400 when updateTableConfig fails', async () => {
    mockUpdateTableConfig.mockResolvedValueOnce({ success: false, message: 'Not found' });

    const { req, res } = mockReqRes({
      action: 'update-table-position',
      body: { table_id: 't1', position_x: 10, position_y: 20 },
    });
    await dashboardHandler(req, res);

    expect(res.status).toHaveBeenCalledWith(400);
  });
});

// ---------------------------------------------------------------------------
// update-table-properties (floor plan editor)
// ---------------------------------------------------------------------------
describe('POST update-table-properties action', () => {
  test('returns 400 when table_id is missing', async () => {
    const { req, res } = mockReqRes({
      action: 'update-table-properties',
      body: { shape: 'round' },
    });
    await dashboardHandler(req, res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      error: 'table_id is required',
    }));
  });

  test('returns 400 when no properties provided', async () => {
    const { req, res } = mockReqRes({
      action: 'update-table-properties',
      body: { table_id: 't1' },
    });
    await dashboardHandler(req, res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      error: expect.stringContaining('At least one property'),
    }));
  });

  test('returns 400 for invalid shape', async () => {
    const { req, res } = mockReqRes({
      action: 'update-table-properties',
      body: { table_id: 't1', shape: 'triangle' },
    });
    await dashboardHandler(req, res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      error: expect.stringContaining('shape must be one of'),
    }));
  });

  test('returns 400 for capacity out of range', async () => {
    const { req, res } = mockReqRes({
      action: 'update-table-properties',
      body: { table_id: 't1', capacity: 25 },
    });
    await dashboardHandler(req, res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      error: expect.stringContaining('capacity must be a number between 1 and 20'),
    }));
  });

  test('updates shape and capacity successfully', async () => {
    const { req, res } = mockReqRes({
      action: 'update-table-properties',
      body: { table_id: 't1', shape: 'round', capacity: 4, is_joinable: true },
    });
    await dashboardHandler(req, res);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(mockUpdateTableConfig).toHaveBeenCalledWith(
      RESTAURANT_ID,
      't1',
      expect.objectContaining({ shape: 'round', capacity: 4, is_joinable: true })
    );
  });
});

// ---------------------------------------------------------------------------
// link-tables
// ---------------------------------------------------------------------------
describe('POST link-tables action', () => {
  test('returns 400 when table_id or linked_table_id is missing', async () => {
    const { req, res } = mockReqRes({
      action: 'link-tables',
      body: { table_id: 't1' },
    });
    await dashboardHandler(req, res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      error: 'table_id and linked_table_id are required',
    }));
  });

  test('returns 400 when linking table to itself', async () => {
    const { req, res } = mockReqRes({
      action: 'link-tables',
      body: { table_id: 't1', linked_table_id: 't1' },
    });
    await dashboardHandler(req, res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      error: 'Cannot link a table to itself',
    }));
  });

  test('links tables successfully', async () => {
    mockLinkTables.mockResolvedValueOnce({
      success: true,
      message: 'Tables linked',
      linked: ['t1', 't2'],
    });

    const { req, res } = mockReqRes({
      action: 'link-tables',
      body: { table_id: 't1', linked_table_id: 't2' },
    });
    await dashboardHandler(req, res);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(mockLinkTables).toHaveBeenCalledWith(RESTAURANT_ID, 't1', 't2');
    const data = res.json.mock.calls[0][0];
    expect(data.success).toBe(true);
  });

  test('returns 400 when linkTables fails', async () => {
    mockLinkTables.mockResolvedValueOnce({ success: false, message: 'Already linked' });

    const { req, res } = mockReqRes({
      action: 'link-tables',
      body: { table_id: 't1', linked_table_id: 't2' },
    });
    await dashboardHandler(req, res);

    expect(res.status).toHaveBeenCalledWith(400);
  });
});

// ---------------------------------------------------------------------------
// unlink-tables
// ---------------------------------------------------------------------------
describe('POST unlink-tables action', () => {
  test('returns 400 when required fields are missing', async () => {
    const { req, res } = mockReqRes({
      action: 'unlink-tables',
      body: { table_id: 't1' },
    });
    await dashboardHandler(req, res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      error: 'table_id and linked_table_id are required',
    }));
  });

  test('unlinks tables successfully', async () => {
    mockUnlinkTables.mockResolvedValueOnce({
      success: true,
      message: 'Tables unlinked',
      unlinked: ['t1', 't2'],
    });

    const { req, res } = mockReqRes({
      action: 'unlink-tables',
      body: { table_id: 't1', linked_table_id: 't2' },
    });
    await dashboardHandler(req, res);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(mockUnlinkTables).toHaveBeenCalledWith(RESTAURANT_ID, 't1', 't2');
    const data = res.json.mock.calls[0][0];
    expect(data.success).toBe(true);
  });

  test('returns 400 when unlinkTables fails', async () => {
    mockUnlinkTables.mockResolvedValueOnce({ success: false, message: 'Not linked' });

    const { req, res } = mockReqRes({
      action: 'unlink-tables',
      body: { table_id: 't1', linked_table_id: 't2' },
    });
    await dashboardHandler(req, res);

    expect(res.status).toHaveBeenCalledWith(400);
  });
});

// ---------------------------------------------------------------------------
// delete-table
// ---------------------------------------------------------------------------
describe('POST delete-table action', () => {
  test('returns 400 when table_id is missing', async () => {
    const { req, res } = mockReqRes({ action: 'delete-table', body: {} });
    await dashboardHandler(req, res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      error: 'table_id is required',
    }));
  });

  test('returns 404 when table not found', async () => {
    mockGetTableById.mockResolvedValueOnce({ success: false });

    const { req, res } = mockReqRes({ action: 'delete-table', body: { table_id: 'nonexistent' } });
    await dashboardHandler(req, res);

    expect(res.status).toHaveBeenCalledWith(404);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      error: 'Table not found',
    }));
  });

  test('returns 400 when table is currently occupied', async () => {
    mockGetTableById.mockResolvedValueOnce({
      success: true,
      table: { id: 't1', table_number: 1, status: 'occupied' },
    });

    const { req, res } = mockReqRes({ action: 'delete-table', body: { table_id: 't1' } });
    await dashboardHandler(req, res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      error: 'Cannot delete a table that is currently occupied',
    }));
  });

  test('deletes table successfully', async () => {
    mockDeleteTable.mockResolvedValueOnce({ success: true, table_number: 5, message: 'Table 5 deleted' });

    const { req, res } = mockReqRes({ action: 'delete-table', body: { table_id: 't1' } });
    await dashboardHandler(req, res);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(mockDeleteTable).toHaveBeenCalledWith(RESTAURANT_ID, 't1');
    const data = res.json.mock.calls[0][0];
    expect(data.success).toBe(true);
    expect(data.table_number).toBe(5);
  });

  test('returns 400 when deleteTable fails', async () => {
    mockDeleteTable.mockResolvedValueOnce({ success: false, message: 'Constraint violation' });

    const { req, res } = mockReqRes({ action: 'delete-table', body: { table_id: 't1' } });
    await dashboardHandler(req, res);

    expect(res.status).toHaveBeenCalledWith(400);
  });
});

// ---------------------------------------------------------------------------
// auto-assign-shapes
// ---------------------------------------------------------------------------
describe('POST auto-assign-shapes action', () => {
  test('returns 200 with updated=0 when no tables exist', async () => {
    mockGetAllTables.mockResolvedValueOnce({ success: true, tables: [] });

    const { req, res } = mockReqRes({ action: 'auto-assign-shapes', body: {} });
    await dashboardHandler(req, res);

    expect(res.status).toHaveBeenCalledWith(200);
    const data = res.json.mock.calls[0][0];
    expect(data.success).toBe(true);
    expect(data.updated).toBe(0);
  });

  test('assigns shapes based on capacity', async () => {
    mockGetAllTables.mockResolvedValueOnce({
      success: true,
      tables: [
        { id: 'ta', table_number: 1, capacity: 2 },
        { id: 'tb', table_number: 2, capacity: 4 },
        { id: 'tc', table_number: 3, capacity: 6 },
        { id: 'td', table_number: 4, capacity: 8 },
        { id: 'te', table_number: 5, capacity: 1 },
      ],
    });

    const { req, res } = mockReqRes({ action: 'auto-assign-shapes', body: {} });
    await dashboardHandler(req, res);

    expect(res.status).toHaveBeenCalledWith(200);
    const data = res.json.mock.calls[0][0];
    expect(data.success).toBe(true);
    // Capacity 2 → round, capacity 1 → bar-stool, capacity 8 → rectangle
    const shapes = data.shapes.reduce((acc, s) => { acc[s.table_number] = s.shape; return acc; }, {});
    expect(shapes[1]).toBe('round');      // capacity 2
    expect(shapes[5]).toBe('bar-stool'); // capacity 1
    expect(shapes[4]).toBe('rectangle'); // capacity 8
  });

  test('returns 500 when getAllTables fails', async () => {
    mockGetAllTables.mockResolvedValueOnce({ success: false });

    const { req, res } = mockReqRes({ action: 'auto-assign-shapes', body: {} });
    await dashboardHandler(req, res);

    expect(res.status).toHaveBeenCalledWith(500);
  });
});
