'use strict';
// R16 — the host's change to a booking (POST /api/reservations?action=modify,
// the dashboard's "edit reservation") follows the booking rule, as the host's
// new booking does since r15. It checked only the shape of the input: a
// booking could be moved to 03:00 when the restaurant is closed, past the
// booking window, or grown past the party limit, and an impossible date or
// time (2026-02-30, 25:99) reached the database.
//
// Restaurant A (as Casa del Sol, Madrid): 13:00-00:30 every day, window 10
// days, limit 6, two tables of 4. Booking X: tomorrow 20:00, 2 guests.
// Booking Y: tomorrow 21:00, 8 guests (the room is full at 21:00). Booking N:
// starts in 30 minutes, 2 guests (inside the one-hour notice).
// A new start (date or time changes) must follow the rule. Truth since
// 21/12/2026: check_host_slots, the rule without the guest's one-hour notice
// (before, check_guest_slots, and the late-guest move was refused):
// ok or unavailable accept (the host decides on the room), anything else is a
// 400 and nothing changes. A party change at the same start follows only the
// party limit: the start is not new, so hours and notice do not apply, as in a
// guest's own change (mutate_guest_reservation). Other changes never ask.
// Expected outcomes (written before running):
//   before the fix: 03:00, 23:30, day+11 and party 7 -> 200 and saved;
//                   2026-02-30 and 25:99 -> 500; the other cases agree
//   after the fix:  every case agrees
const Module = require('module');
const h = require('./harness.cjs');

const harnessLoad = Module._load;
Module._load = function load(request, parent, isMain) {
  if (/(^|\/)_lib\/auth(\.js)?$/.test(request) && /reservations\.js$/.test(parent?.filename || '')) {
    return { verifyAuth: async () => ({ user: { id: 'host-audit', restaurant_id: h.R, timezone: ZONE, role: 'owner' } }) };
  }
  return harnessLoad.apply(this, arguments);
};
const host = h.load('api/_app/reservations.js');

const ZONE = 'Europe/Madrid';
const T2 = '22222222-2222-4222-8222-222222222222';
const DAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
const HOURS = Object.fromEntries(DAYS.map(d => [d, { is_open: true, open_time: '13:00', close_time: '00:30' }]));
const localDay = n => {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: ZONE }).format(new Date());
  const d = new Date(`${today}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10);
};
// The local wall clock 30 minutes from now, as date and HH:MM.
const soon = () => {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: ZONE, year: 'numeric', month: '2-digit',
    day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(Date.now() + 30 * 60000))
    .map(p => [p.type, p.value]));
  return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` };
};
const X = 'RES-R16-X00000000001'; const Y = 'RES-R16-Y00000000001'; const N = 'RES-R16-N00000000001';

async function fixture() {
  await h.pool.query('TRUNCATE public.reservations, public.tables, restaurant.restaurant_config CASCADE');
  await h.pool.query(`INSERT INTO restaurant.restaurant_config (id, business_hours, timezone, reservation_settings)
    VALUES ($1, $2::jsonb, $3, $4::jsonb)`, [h.R, JSON.stringify(HOURS), ZONE, JSON.stringify({ advance_booking_days: 10, max_party_size: 6 })]);
  for (const [i, id] of [h.T1, T2].entries()) {
    await h.pool.query('INSERT INTO public.tables (id, table_number, capacity, restaurant_id) VALUES ($1, $2, 4, $3)', [id, i + 1, h.R]);
  }
  const s = soon();
  for (const [code, date, time, party] of [[X, localDay(1), '20:00', 2], [Y, localDay(1), '21:00', 8], [N, s.date, s.time, 2]]) {
    await h.pool.query(`INSERT INTO public.reservations (reservation_id, customer_name, customer_phone, party_size, date, time,
      status, restaurant_id, source) VALUES ($1, 'Prova', '+5511900000001', $2, $3, $4, 'confirmed', $5, 'voice')`,
    [code, party, date, time, h.R]);
  }
}
const row = async code => (await h.pool.query(`SELECT date::text, to_char(time, 'HH24:MI') AS time, party_size,
  coalesce(special_requests, '') AS notes FROM public.reservations WHERE reservation_id = $1`, [code])).rows[0];

const CASES = [
  { label: 'X to 03:00 (closed)', id: X, change: () => ({ time: '03:00' }) },
  { label: 'X to 23:30 (after last seating)', id: X, change: () => ({ time: '23:30' }) },
  { label: 'X to 23:00 (last seating)', id: X, change: () => ({ time: '23:00' }) },
  { label: 'X to day+11 (window 10)', id: X, change: () => ({ date: localDay(11) }) },
  { label: 'X to 21:00, room full (host decides)', id: X, change: () => ({ time: '21:00' }) },
  { label: 'X party 7, same start (limit 6)', id: X, change: () => ({ party_size: 7 }), partyOnly: true },
  { label: 'X party 5, same start', id: X, change: () => ({ party_size: 5 }), partyOnly: true },
  { label: 'N notes only, starts in 30 min', id: N, change: () => ({ special_requests: 'janela' }), noRule: true },
  // A late guest: the host moves a booking that starts in 30 minutes by 15
  // minutes. The new start is inside the guest's one-hour notice; the host is
  // free of it since 21/12/2026 (check_host_slots), so the move is accepted.
  { label: 'N moved +15 min (guest running late)', id: N,
    change: b => ({ time: new Date(Date.parse(`2000-01-01T${b.time}:00Z`) + 15 * 60000).toISOString().slice(11, 16) }) },
  { label: 'N same date and time resent, notes', id: N, change: b => ({ date: b.date, time: b.time, special_requests: 'janela' }), noRule: true },
  { label: 'X to 2026-02-30 (impossible)', id: X, change: () => ({ date: '2026-02-30' }), impossible: true },
  { label: 'X to 25:99 (impossible)', id: X, change: () => ({ time: '25:99' }), impossible: true },
];

(async () => {
  const rows = [];
  let disagreements = 0;
  for (const [i, c] of CASES.entries()) {
    await fixture();
    const before = await row(c.id);
    const change = c.change(before);
    let rule = 'n/a';
    if (c.partyOnly) {
      rule = change.party_size > 6 ? 'party_too_large' : 'ok';
    } else if (!c.noRule && !c.impossible) {
      const start = `${change.date || before.date}T${change.time || before.time}`;
      const { rows: [{ r }] } = await h.pool.query('SELECT public.check_host_slots($1::uuid, $2, ARRAY[$3]) AS r',
        [h.R, change.party_size || before.party_size, start]);
      rule = r.slots[0].status;
    }
    const accept = !c.impossible && (c.noRule || rule === 'ok' || rule === 'unavailable');
    const res = await h.call(host, { method: 'POST', query: { action: 'modify' },
      headers: { 'x-forwarded-for': `198.51.100.${i + 1}` }, body: { reservation_id: c.id, ...change } });
    const after = await row(c.id);
    const changed = JSON.stringify(after) !== JSON.stringify(before);
    const agree = accept ? res.statusCode === 200 && changed : res.statusCode === 400 && !changed;
    if (!agree) disagreements++;
    rows.push({ case: c.label, rule, host: String(res.statusCode), changed: changed ? 'yes' : 'no',
      message: String(res.body?.error || '').slice(0, 55), agree: agree ? 'yes' : 'NO' });
  }
  console.table(rows);
  console.log(JSON.stringify({ cases: rows.length, disagreements, expected_before_host_rule: 1, expected_after_fix: 0 }));
  await h.pool.end();
})().catch(e => { console.error(e); process.exit(2); });
