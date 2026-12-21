'use strict';
// R15 — the host's new booking (POST /api/reservations?action=create, the
// dashboard's "add reservation") follows the booking rule's hours. It ran a
// JavaScript copy of the rule (reservation-validator.validateReservation),
// which read a close after midnight as closing before opening (last seating
// "-1:00") and never looked at an overnight service opened the day before.
// The host is still the authority on the room: a full room does not refuse.
//
// Restaurant A (as Casa del Sol, Madrid): 13:00-00:30 every day, window 10
// days, limit 6, two tables of 4. Restaurant C: 18:00-03:00 every day, one
// table of 4. Restaurant B: 12:00-23:00, one table of 4, full at 20:00.
// Restaurant D (added 21/12/2026): 12:00-23:00 in a zone where it is now
// about 14:00, one table; the host takes a phone booking 30 minutes ahead
// (inside the guest's one-hour notice) and one 10 minutes in the past.
// Truth: check_host_slots (the rule without the guest's one-hour notice; until
// 21/12/2026 check_guest_slots), read only. The host must accept when the rule
// answers ok or unavailable (seats are the rule's last check, so unavailable
// means hours, notice, window and party limit all passed), refuse with 400
// otherwise, and refuse an impossible date or time with 400 (never a 500).
// Expected outcomes (written before running):
//   before the fix: A 21:00, A 23:00 and C 00:30 (next day) -> rule ok, host 400
//                   every other case agrees
//   after the fix:  every case agrees
const Module = require('module');
const h = require('./harness.cjs');

// The route signs in with Supabase; here the signed-in owner of restaurant R.
const harnessLoad = Module._load;
Module._load = function load(request, parent, isMain) {
  if (/(^|\/)_lib\/auth(\.js)?$/.test(request) && /reservations\.js$/.test(parent?.filename || '')) {
    return { verifyAuth: async () => ({ user: { id: 'host-audit', restaurant_id: h.R, timezone: CONFIGS[current].timezone, role: 'owner' } }) };
  }
  return harnessLoad.apply(this, arguments);
};
const host = h.load('api/_app/reservations.js');

const T2 = '22222222-2222-4222-8222-222222222222';
// A fixed-offset zone where the local clock now reads about 14:00.
function midAfternoonZone() {
  const k = ((14 - new Date().getUTCHours()) % 24 + 24) % 24;
  const offset = k > 12 ? k - 24 : k;
  return offset === 0 ? 'Etc/GMT' : `Etc/GMT${offset > 0 ? '-' : '+'}${Math.abs(offset)}`;
}
// The local date and HH:MM in a zone, n minutes from now.
const localAt = (zone, minutes) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit',
    day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(Date.now() + minutes * 60000))
    .map(x => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
};
const DAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
const every = (open, close) => Object.fromEntries(DAYS.map(d => [d, { is_open: true, open_time: open, close_time: close }]));
const CONFIGS = {
  A: { timezone: 'Europe/Madrid', settings: { advance_booking_days: 10, max_party_size: 6 }, tables: 2, hours: every('13:00', '00:30') },
  B: { timezone: 'America/Sao_Paulo', settings: {}, tables: 1, hours: every('12:00', '23:00'), full: '20:00' },
  C: { timezone: 'America/Sao_Paulo', settings: {}, tables: 1, hours: every('18:00', '03:00') },
  D: { timezone: midAfternoonZone(), settings: {}, tables: 1, hours: every('12:00', '23:00') },
};
let current = 'A';
const localDay = (zone, n) => {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: zone }).format(new Date());
  const d = new Date(`${today}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10);
};

async function fixture(key) {
  const c = CONFIGS[key];
  current = key;
  await h.pool.query('TRUNCATE public.reservations, public.tables, restaurant.restaurant_config CASCADE');
  await h.pool.query(`INSERT INTO restaurant.restaurant_config (id, business_hours, timezone, reservation_settings)
    VALUES ($1, $2::jsonb, $3, $4::jsonb)`, [h.R, JSON.stringify(c.hours), c.timezone, JSON.stringify(c.settings)]);
  for (const [i, id] of [h.T1, T2].slice(0, c.tables).entries()) {
    await h.pool.query('INSERT INTO public.tables (id, table_number, capacity, restaurant_id) VALUES ($1, $2, 4, $3)', [id, i + 1, h.R]);
  }
  if (c.full) {
    await h.pool.query(`INSERT INTO public.reservations (reservation_id, customer_name, customer_phone, party_size, date, time,
      status, restaurant_id, source) VALUES ('RES-R15-FULL00000001', 'Sala Cheia', '+5511900000001', 4, $1, $2, 'confirmed', $3, 'voice')`,
    [localDay(c.timezone, 1), c.full, h.R]);
  }
}

const CASES = [
  { key: 'A', day: 1, time: '21:00', party: 2, label: 'A closes 00:30, 21:00' },
  { key: 'A', day: 1, time: '23:00', party: 2, label: 'A closes 00:30, 23:00 (last seating)' },
  { key: 'A', day: 1, time: '23:30', party: 2, label: 'A closes 00:30, 23:30' },
  { key: 'A', day: 1, time: '12:30', party: 2, label: 'A before opening, 12:30' },
  { key: 'A', day: 1, time: '20:00', party: 7, label: 'A party 7 over limit 6' },
  { key: 'A', day: 11, time: '20:00', party: 2, label: 'A day+11, window 10' },
  { key: 'C', day: 2, time: '00:30', party: 2, label: 'C closes 03:00, 00:30 next day' },
  { key: 'C', day: 2, time: '02:00', party: 2, label: 'C closes 03:00, 02:00 next day' },
  { key: 'C', day: 1, time: '17:00', party: 2, label: 'C before opening, 17:00' },
  { key: 'B', day: 1, time: '20:00', party: 2, label: 'B room full at 20:00 (host decides)' },
  { key: 'D', soon: 30, party: 2, label: 'D 30 min ahead (phone booking)' },
  { key: 'D', soon: -10, party: 2, label: 'D 10 min in the past' },
  { key: 'B', date: '2026-13-01', time: '20:00', party: 2, label: 'impossible month', impossible: true },
  { key: 'B', date: '2026-02-30', time: '20:00', party: 2, label: 'impossible day', impossible: true },
  { key: 'B', day: 1, time: '25:99', party: 2, label: 'impossible clock time', impossible: true },
];

(async () => {
  const rows = [];
  let disagreements = 0;
  for (const [i, c] of CASES.entries()) {
    const at = c.soon != null ? localAt(CONFIGS[c.key].timezone, c.soon) : null;
    const date = at ? at.date : c.date || localDay(CONFIGS[c.key].timezone, c.day);
    if (at) c.time = at.time;
    await fixture(c.key);
    let rule = 'n/a';
    if (!c.impossible) {
      const { rows: [{ r }] } = await h.pool.query('SELECT public.check_host_slots($1::uuid, $2, ARRAY[$3]) AS r',
        [h.R, c.party, `${date}T${c.time}`]);
      rule = r.slots[0].status;
    }
    const accept = !c.impossible && (rule === 'ok' || rule === 'unavailable');
    const res = await h.call(host, { method: 'POST', query: { action: 'create' },
      headers: { 'x-forwarded-for': `198.51.100.${i + 1}` },
      body: { date, time: c.time, party_size: c.party, customer_name: 'Anfitriao Prova',
        customer_phone: `+55119830000${String(i).padStart(2, '0')}`, source: 'dashboard' } });
    const { rows: [{ n }] } = await h.pool.query(`SELECT count(*)::int AS n FROM public.reservations
      WHERE customer_name = 'Anfitriao Prova'`);
    const agree = accept ? (res.statusCode === 201 || res.statusCode === 200) && n === 1 : res.statusCode === 400 && n === 0;
    if (!agree) disagreements++;
    rows.push({ case: c.label, rule, host: String(res.statusCode), saved: n,
      message: String(res.body?.error || '').slice(0, 60), agree: agree ? 'yes' : 'NO' });
  }
  console.table(rows);
  console.log(JSON.stringify({ cases: rows.length, disagreements, expected_before_host_rule: 1, expected_after_fix: 0 }));
  await h.pool.end();
})().catch(e => { console.error(e); process.exit(2); });
