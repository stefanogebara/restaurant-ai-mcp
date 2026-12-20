'use strict';
// R14 — the booking page's "reserve" step and voice booking accept what the
// booking rule accepts. Both ran a JavaScript copy of the rule
// (reservation-validator.validateReservation) before book_guest_reservation,
// and the page added its own party limit (max_party_size || 12). The copy read
// a service that closes after midnight as closing before it opens, and it
// applied a 90-day window when the restaurant set none.
//
// Restaurant A (as Casa del Sol, Madrid): open 13:00-00:30 every day, window
// 10 days, limit 6, two tables of 4. Restaurant B: open 12:00-23:00, no window
// and no party limit set, four tables of 4.
// For each case: the page's time list (GET availability), the page's reserve
// step (POST reserve), voice booking (tool-handlers.createReservation), and the
// truth (book_guest_reservation in a rolled-back transaction). The fixture is
// rebuilt before every booking attempt.
// Expected outcomes (written before running):
//   before the fix: A 21:00 and A 23:00 -> list yes, truth yes, page 400, voice TOO_LATE
//                   A 12:30 -> voice BEFORE_OPEN, not the rule's CLOSED
//                   B day+100 -> truth yes, page 400, voice TOO_FAR; B party 14 -> truth yes, page 400
//   after the fix:  every channel agrees with the truth in every case; a refusal
//                   is page 400 and the rule's own voice code
const h = require('./harness.cjs');
const { Client } = require('pg');
const portal = h.load('api/_app/portal.js');
const tools = h.load('api/_app/_lib/tool-handlers.js');
const T2 = '22222222-2222-4222-8222-222222222222';
const T3 = '33333333-3333-4333-8333-333333333333';
const T4 = '44444444-4444-4444-8444-444444444444';
const DAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
const CONFIGS = {
  A: { timezone: 'Europe/Madrid', settings: { advance_booking_days: 10, max_party_size: 6 }, tables: 2,
    hours: Object.fromEntries(DAYS.map(d => [d, { is_open: true, open_time: '13:00', close_time: '00:30' }])) },
  B: { timezone: 'America/Sao_Paulo', settings: {}, tables: 4,
    hours: Object.fromEntries(DAYS.map(d => [d, { is_open: true, open_time: '12:00', close_time: '23:00' }])) },
};
const RULE_CODE = { past_slot: 'PAST_DATE', too_soon: 'TOO_SOON', too_far: 'TOO_FAR', outside_hours: 'CLOSED',
  too_late: 'TOO_LATE', party_too_large: 'PARTY_TOO_LARGE' };
const localDay = (zone, n) => {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: zone }).format(new Date());
  const d = new Date(`${today}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10);
};

async function fixture(key) {
  const c = CONFIGS[key];
  await h.pool.query('ALTER TABLE restaurant.restaurant_config ADD COLUMN IF NOT EXISTS whatsapp_phone_number text');
  await h.pool.query('TRUNCATE public.reservations, public.tables, restaurant.restaurant_config CASCADE');
  await h.pool.query(`INSERT INTO restaurant.restaurant_config (id, business_hours, timezone, reservation_settings)
    VALUES ($1, $2::jsonb, $3, $4::jsonb)`, [h.R, JSON.stringify(c.hours), c.timezone, JSON.stringify(c.settings)]);
  const ids = [h.T1, T2, T3, T4].slice(0, c.tables);
  for (const [i, id] of ids.entries()) {
    await h.pool.query('INSERT INTO public.tables (id, table_number, capacity, restaurant_id) VALUES ($1, $2, 4, $3)', [id, i + 1, h.R]);
  }
}
const restaurantFor = key => ({ id: h.R, restaurant_name: `Casa ${key}`, business_hours: CONFIGS[key].hours,
  timezone: CONFIGS[key].timezone, reservation_settings: CONFIGS[key].settings, average_dining_duration_minutes: 90 });

const CASES = [
  { key: 'A', day: 1, time: '21:00', party: 2, label: 'A late close, 21:00' },
  { key: 'A', day: 1, time: '23:00', party: 2, label: 'A late close, 23:00 (last seating)' },
  { key: 'A', day: 1, time: '23:30', party: 2, label: 'A late close, 23:30 (after last seating)' },
  { key: 'A', day: 1, time: '12:30', party: 2, label: 'A before opening, 12:30' },
  { key: 'A', day: 1, time: '20:00', party: 7, label: 'A party 7 over limit 6' },
  { key: 'B', day: 100, time: '20:00', party: 2, label: 'B no window, day+100' },
  // Voice also checks that the tables combine for the party (canAccommodateParty),
  // a separate check by design: this case compares the list and the page only.
  { key: 'B', day: 1, time: '20:00', party: 14, label: 'B no party limit, party 14', noVoice: true },
];

(async () => {
  const probe = new Client({ host: process.env.AUDIT_SOCK, port: 55441, user: 'postgres', database: 'audit' }); await probe.connect();
  let n = 0;
  const truth = async (date, time, party) => {
    await probe.query('BEGIN');
    const { rows: [{ r }] } = await probe.query(`SELECT public.book_guest_reservation(p_restaurant_id => $1::uuid, p_source => 'online_portal',
      p_external_id => NULL, p_reservation_id => $2, p_date => $3::date, p_time => $4::time, p_party_size => $5,
      p_customer_name => 'Prova', p_customer_phone => '+5511900000000') AS r`, [h.R, `RES-R14-PROBE${String(++n).padStart(5, '0')}`, date, time, party]);
    await probe.query('ROLLBACK');
    return r.status;
  };
  const rows = [];
  let disagreements = 0;
  for (const [i, c] of CASES.entries()) {
    const date = localDay(CONFIGS[c.key].timezone, c.day);
    await fixture(c.key);
    const real = await truth(date, c.time, c.party);
    const list = await h.call(portal, { method: 'GET', query: { action: 'availability', restaurant_id: h.R, date, party_size: String(c.party) } });
    const listed = (list.body?.slots || []).find(s => s.time === c.time)?.available === true;
    await fixture(c.key);
    const page = await h.call(portal, { method: 'POST', query: { action: 'reserve' },
      body: { restaurant_id: h.R, customer_name: 'Pagina Prova', customer_phone: `+55119810000${String(i).padStart(2, '0')}`, party_size: c.party, date, time: c.time } });
    await fixture(c.key);
    const voice = c.noVoice ? null : await tools.createReservation(h.R, restaurantFor(c.key), { date, time: c.time, party_size: c.party,
      customer_name: 'Voz Prova', customer_phone: `+55119820000${String(i).padStart(2, '0')}` });
    const ok = real === 'created';
    // A refusal must be the rule's own: page 400 and the voice code the rule's
    // status maps to (slotRefusal), so a crash (500, error: true) never passes.
    const pageOk = ok ? page.statusCode === 201 : page.statusCode === 400;
    const voiceOk = !voice || (ok ? voice.success === true : voice.success === false && voice.error === RULE_CODE[real]);
    const agree = listed === ok && pageOk && voiceOk;
    if (!agree) disagreements++;
    rows.push({ case: c.label, truth: real, list: listed ? 'yes' : 'no', page: String(page.statusCode),
      voice: !voice ? 'n/a' : voice.success ? 'booked' : String(voice.error), agree: agree ? 'yes' : 'NO' });
  }
  await probe.end();
  console.table(rows);
  console.log(JSON.stringify({ cases: rows.length, disagreements, expected_after_fix: 0 }));
  await h.pool.end();
})().catch(e => { console.error(e); process.exit(2); });
