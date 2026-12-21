'use strict';
// R17 — the host's "notes" action (POST /api/host-dashboard?action=update-reservation).
// It looked up the booking with a bare string (findReservation takes
// { reservation_id }), so no filter applied and it picked the restaurant's
// first-sorted booking; updateReservation copies none of the eight notes
// fields, and the columns do not exist in production. The route answered 200
// "updated", saved nothing, and bumped updated_at on another booking.
// Its only caller, ReservationsCalendar, is not rendered by any page.
//
// Fixture: booking A tomorrow 20:00, booking B in five days 20:00, both
// confirmed. The host saves a note on A.
// Expected before the fix: 200 "updated", A untouched, B's updated_at moved.
// Expected after the fix (the action removed): the route refuses it (400) and
// neither booking changes.
const Module = require('module');
const h = require('./harness.cjs');

const harnessLoad = Module._load;
Module._load = function load(request, parent, isMain) {
  const from = parent?.filename || '';
  if (/(^|\/)_lib\/auth(\.js)?$/.test(request) && /host-dashboard\.js$/.test(from)) {
    return { verifyAuth: async () => ({ user: { id: 'host-audit', restaurant_id: h.R, timezone: 'UTC', role: 'owner' } }) };
  }
  if (/(^|\/)_lib\/subscription-middleware(\.js)?$/.test(request) && /host-dashboard\.js$/.test(from)) {
    return { softCheckSubscription: async () => false };
  }
  return harnessLoad.apply(this, arguments);
};
const dashboard = h.load('api/_app/host-dashboard.js');

const day = n => { const d = new Date(); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const A = 'RES-R17-A00000000001'; const B = 'RES-R17-B00000000001';
const STAMP = '2026-01-01T00:00:00Z';

(async () => {
  await h.pool.query('TRUNCATE public.reservations, public.tables, restaurant.restaurant_config CASCADE');
  await h.pool.query(`INSERT INTO restaurant.restaurant_config (id, business_hours, timezone) VALUES ($1, '{}'::jsonb, 'UTC')`, [h.R]);
  for (const [code, date] of [[A, day(1)], [B, day(5)]]) {
    await h.pool.query(`INSERT INTO public.reservations (reservation_id, customer_name, customer_phone, party_size, date, time,
      status, restaurant_id, source, updated_at) VALUES ($1, 'Prova', '+5511900000001', 2, $2, '20:00', 'confirmed', $3, 'voice', $4)`,
    [code, date, h.R, STAMP]);
  }
  const res = await h.call(dashboard, { method: 'POST', query: { action: 'update-reservation' },
    headers: { 'x-forwarded-for': '198.51.100.71' },
    body: { reservation_id: A, internal_notes: 'mesa perto da janela', dietary_restrictions: ['vegetarian'] } });
  const { rows } = await h.pool.query(`SELECT reservation_id, updated_at <> $1::timestamptz AS touched
    FROM public.reservations ORDER BY reservation_id`, [STAMP]);
  const touched = Object.fromEntries(rows.map(r => [r.reservation_id, r.touched]));
  const { rows: cols } = await h.pool.query(`SELECT count(*)::int AS n FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'reservations' AND column_name IN ('internal_notes', 'dietary_restrictions')`);
  const result = {
    status: res.statusCode,
    message: String(res.body?.message || res.body?.error || '').slice(0, 60),
    target_A_touched: touched[A],
    other_B_touched: touched[B],
    notes_columns: cols[0].n,
  };
  console.table([result]);
  const removed = res.statusCode === 400 && !touched[A] && !touched[B];
  const brokenAsBefore = res.statusCode === 200 && !touched[A] && touched[B];
  console.log(JSON.stringify({ broken_as_before: brokenAsBefore, removed, expected_after_fix: 'removed' }));
  await h.pool.end();
})().catch(e => { console.error(e); process.exit(2); });
