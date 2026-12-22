'use strict';
/**
 * No-show interventions against a stand-in for public.ml_interventions that
 * refuses what production refuses: an unknown column, a missing restaurant_id
 * or a reservation_id that is not a UUID. The columns were read in production
 * on 2026-12-22. Before this, every save and every read of the table failed.
 */
const mockColumns = new Set(['id', 'restaurant_id', 'reservation_id', 'customer_phone', 'intervention_type',
  'trigger_score', 'action_taken', 'outcome', 'revenue_impact', 'created_at', 'resolved_at']);
const mockUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
let mockRows = [];
let mockFailReads = false;

function mockTable() {
  const state = { op: 'select', filters: [], values: null, limit: null, order: null, single: false };
  const unknown = names => names.find(n => !mockColumns.has(n));
  const run = () => {
    const fail = message => ({ data: null, error: { message } });
    if (state.op === 'select' && mockFailReads) return fail('connection lost');
    if (state.bad) return fail(`column ${state.bad} does not exist`);
    if (state.values) {
      const bad = unknown(Object.keys(state.values));
      if (bad) return fail(`column ${bad} does not exist`);
    }
    if (state.op === 'insert') {
      if (!state.values.restaurant_id) return fail('null value in column restaurant_id');
      if (state.values.reservation_id && !mockUuid.test(state.values.reservation_id)) return fail('invalid uuid');
      const row = { id: `int-${mockRows.length + 1}`, action_taken: null, outcome: null, revenue_impact: null,
        created_at: new Date(Date.now() + mockRows.length).toISOString(), ...state.values };
      mockRows.push(row);
      return { data: { ...row }, error: null };
    }
    let found = mockRows.filter(r => state.filters.every(f => f(r)));
    if (state.op === 'update') found.forEach(r => Object.assign(r, state.values));
    if (state.order) found = [...found].sort((a, b) => (a.created_at < b.created_at ? 1 : -1) * (state.order.ascending ? -1 : 1));
    if (state.limit) found = found.slice(0, state.limit);
    const data = found.map(r => ({ ...r }));
    return { data: state.single ? data[0] || null : data, error: null };
  };
  const filter = (column, f) => { state.bad = state.bad || unknown([column]); state.filters.push(f); return api; };
  const api = {
    select: cols => { state.bad = state.bad || unknown(String(cols || 'id').replace(/reservations\([^)]*\)/, 'id').split(',').map(c => c.trim())); return api; },
    insert: v => { state.op = 'insert'; state.values = v; return api; },
    update: v => { state.op = 'update'; state.values = v; return api; },
    eq: (c, v) => filter(c, r => r[c] === v),
    is: (c, v) => filter(c, r => (r[c] ?? null) === v),
    not: (c, _op, v) => filter(c, r => (r[c] ?? null) !== v),
    in: (c, v) => filter(c, r => v.includes(r[c])),
    gte: (c, v) => filter(c, r => r[c] >= v),
    lt: (c, v) => filter(c, r => r[c] < v),
    order: (_c, o) => { state.order = o || { ascending: true }; return api; },
    limit: n => { state.limit = n; return api; },
    single: () => { state.single = true; return api; },
    maybeSingle: () => { state.single = true; return api; },
    then: (ok, no) => Promise.resolve(run()).then(ok, no),
  };
  return api;
}
jest.mock('../_lib/supabase', () => ({ supabaseAdmin: { from: () => mockTable() } }));
jest.mock('../_lib/secure-logger', () => ({ createSecureLogger: () => ({ info() {}, warn() {}, error() {} }) }));

const {
  recordRecommendation, recordAction, recordOutcome, listInterventions, decorateInterventions,
} = require('../_services/noShowInterventions');

const REST = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const BOOKING = { id: '33333333-3333-4333-8333-333333333333', customer_phone: '+5511999002121', ml_risk_score: 60 };

beforeEach(() => { mockRows = []; mockFailReads = false; });

test('a recommendation is saved with its restaurant and no action, outcome or value', async () => {
  const saved = await recordRecommendation({ restaurantId: REST, reservation: BOOKING, type: 'confirmation_call' });
  expect(saved.error).toBeNull();
  expect(mockRows).toEqual([expect.objectContaining({ restaurant_id: REST, reservation_id: BOOKING.id,
    customer_phone: BOOKING.customer_phone, intervention_type: 'confirmation_call', trigger_score: 60,
    action_taken: null, outcome: null, revenue_impact: null })]);
});

test('an action completes the open recommendation, with who and what', async () => {
  await recordRecommendation({ restaurantId: REST, reservation: BOOKING, type: 'confirmation_call' });
  const done = await recordAction({ restaurantId: REST, reservation: BOOKING, type: 'phone_call', by: 'Carlos', notes: 'Vai chegar 10 min depois' });
  expect(done.error).toBeNull();
  expect(mockRows).toHaveLength(1);
  expect(mockRows[0]).toMatchObject({ intervention_type: 'phone_call', action_taken: 'Carlos: Vai chegar 10 min depois' });
});

test('an action with no name and no note still counts as taken', async () => {
  await recordAction({ restaurantId: REST, reservation: BOOKING, type: 'phone_call' });
  expect(mockRows[0].action_taken).toBe('phone_call');
});

test('a second action is a second row, and the first one stays', async () => {
  await recordAction({ restaurantId: REST, reservation: BOOKING, type: 'automatic_reminder', by: 'system' });
  await recordAction({ restaurantId: REST, reservation: BOOKING, type: 'phone_call', by: 'Ana' });
  expect(mockRows.map(r => r.intervention_type)).toEqual(['automatic_reminder', 'phone_call']);
});

test('an outcome closes the last row of the booking instead of counting it twice', async () => {
  await recordAction({ restaurantId: REST, reservation: BOOKING, type: 'phone_call' });
  await recordOutcome({ restaurantId: REST, reservation: BOOKING, outcome: 'showed_up', actionTaken: true, valueSaved: 80 });
  expect(mockRows).toHaveLength(1);
  expect(mockRows[0]).toMatchObject({ outcome: 'showed_up', revenue_impact: 80, action_taken: 'phone_call' });
  expect(mockRows[0].resolved_at).toBeTruthy();
});

test('an outcome with no earlier row is saved as its own row', async () => {
  const saved = await recordOutcome({ restaurantId: REST, reservation: BOOKING, outcome: 'no_show', actionTaken: false, valueSaved: 0 });
  expect(saved.error).toBeNull();
  expect(mockRows[0]).toMatchObject({ restaurant_id: REST, intervention_type: 'none', action_taken: null, outcome: 'no_show' });
});

test('the list has only this restaurant, and a cost only for an action that was taken', async () => {
  await recordRecommendation({ restaurantId: OTHER, reservation: BOOKING, type: 'deposit_required' });
  await recordRecommendation({ restaurantId: REST, reservation: { ...BOOKING, ml_risk_score: 80 }, type: 'deposit_required' });
  await recordAction({ restaurantId: REST, reservation: { ...BOOKING, id: OTHER }, type: 'phone_call' });
  const list = await listInterventions(REST);
  expect(list).toHaveLength(2);
  expect(list.map(i => [i.ml_risk_level, i.action_taken, i.cost_of_intervention, i.value_saved]))
    .toEqual([['high', true, 3, 0], ['very-high', false, 0, 0]]);
});

test('a failed read of the list is an error, not an empty list', async () => {
  mockFailReads = true;
  await expect(listInterventions(REST)).rejects.toMatchObject({ message: 'connection lost' });
});

test('the dashboard marks a booking as handled only after an action', async () => {
  const second = { ...BOOKING, id: OTHER };
  await recordAction({ restaurantId: REST, reservation: BOOKING, type: 'phone_call' });
  await recordRecommendation({ restaurantId: REST, reservation: second, type: 'phone_call' });
  const out = await decorateInterventions(REST, [{ record_id: BOOKING.id }, { record_id: second.id }]);
  expect(out).toEqual([
    { record_id: BOOKING.id, intervention_taken: true, intervention_type: 'phone_call' },
    { record_id: second.id, intervention_taken: false, intervention_type: null },
  ]);
});

test('a failed read never hides the bookings from the dashboard', async () => {
  mockFailReads = true;
  expect(await decorateInterventions(REST, [{ record_id: BOOKING.id }])).toEqual([{ record_id: BOOKING.id }]);
});

describe('the risk level of a score', () => {
  const { riskLevelForScore } = require('../_services/mlRiskScoring');
  test.each([[0, 'low'], [24.9, 'low'], [25, 'medium'], [49.9, 'medium'], [50, 'high'], [74.9, 'high'], [75, 'very-high']])(
    '%s is %s', (score, level) => expect(riskLevelForScore(score)).toBe(level));
});
