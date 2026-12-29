'use strict';
// A1 — the booking page repeats the same booking after a lost response.
// Status on 28/12/2026: still open (needs a request key and a migration).
// Property P4 (repetition): one guest, one explicit booking, repeated because
// the answer never arrived, must leave ONE confirmed reservation.
// Fixture: São Paulo, open 18:00-23:00 every day, two tables of 4 (8 seats),
// date 7 days ahead, 20:00, party of 4.
// Oracle: rows counted directly in the table, and seats summed by hand.
// Expected if the property holds (written before running):
//   A1a  same request twice            -> 1 confirmed row, 4 seats held
//   A1b  a third identical request     -> not refused as "full" by its own copies
// Negative control (shows the count detects a duplicate and its absence):
//   A1c  the voice channel, same call key twice -> 1 row ('existing' on the 2nd)
const h = require('./harness.cjs');
const portal = h.load('api/_app/portal.js');
const T2 = '22222222-2222-4222-8222-222222222222';
const DAY = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
const hours = Object.fromEntries(['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday']
  .map(d => [d, { is_open: true, open_time: '18:00', close_time: '23:00' }]));
const body = { restaurant_id: h.R, customer_name: 'Lia Repete', customer_phone: '+5511955550101', party_size: 4, date: DAY, time: '20:00' };
const reserve = () => h.call(portal, { method: 'POST', query: { action: 'reserve' }, body: { ...body } });
const rows = async () => (await h.pool.query(
  `select count(*)::int n, coalesce(sum(party_size),0)::int seats, count(distinct reservation_id)::int codes
     from public.reservations where restaurant_id=$1 and customer_phone=$2 and status='confirmed'`, [h.R, body.customer_phone])).rows[0];

(async () => {
  await h.pool.query('ALTER TABLE restaurant.restaurant_config ADD COLUMN IF NOT EXISTS whatsapp_phone_number text');
  await h.pool.query('TRUNCATE public.reservations, public.tables, restaurant.restaurant_config CASCADE');
  await h.pool.query(`INSERT INTO restaurant.restaurant_config (id, business_hours, timezone) VALUES ($1,$2::jsonb,'America/Sao_Paulo')`, [h.R, JSON.stringify(hours)]);
  await h.pool.query(`INSERT INTO public.tables (id, table_number, capacity, restaurant_id, status) VALUES ($1,1,4,$3,'available'),($2,2,4,$3,'available')`, [h.T1, T2, h.R]);

  const out = [];
  const r1 = await reserve(); const r2 = await reserve(); const after2 = await rows();
  out.push({ case: 'A1a same request twice', expected: '1 row, 4 seats', http: `${r1.statusCode}, ${r2.statusCode}`,
    observed: `${after2.n} rows, ${after2.seats} seats, ${after2.codes} codes`, holds: after2.n === 1 });
  const r3 = await reserve(); const after3 = await rows();
  out.push({ case: 'A1b third identical request', expected: 'not "full" because of its own copies', http: String(r3.statusCode),
    observed: `${after3.n} rows; answer: ${r3.body?.code || r3.body?.message || 'ok'}`, holds: r3.statusCode < 400 && after3.n === 1 });

  // Negative control: the SQL rule with a retry key (the voice channel's shape).
  await h.pool.query(`delete from public.reservations where restaurant_id=$1`, [h.R]);
  const book = code => h.pool.query(`select public.book_guest_reservation($1,'voice_ai','voice:conv_audit_0001',$2,$3::date,'20:00'::time,4,'Lia Repete','+5511955550101') as r`, [h.R, code, DAY]);
  const v1 = (await book('RES-A1-VOICE-0001')).rows[0].r; const v2 = (await book('RES-A1-VOICE-0002')).rows[0].r; const afterV = await rows();
  out.push({ case: 'A1c control: voice key twice', expected: '1 row, 2nd is "existing"', http: `${v1.status}, ${v2.status}`,
    observed: `${afterV.n} rows, ${afterV.seats} seats`, holds: afterV.n === 1 && v2.status === 'existing' });
  console.table(out);
  await h.pool.end();
})().catch(e => { console.error('A1 ERROR', e.message); process.exit(1); });
