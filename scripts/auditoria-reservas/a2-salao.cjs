'use strict';
// A2 — the host's floor actions (real handlers from party-actions.js).
// Properties:
//   S1 one table, one active party: a second walk-in on an occupied table is refused.
//   S2 repetition: a repeated "complete service" changes nothing more.
//   S3 completing a service schedules NO feedback request (send-surveys owns the post-visit message).
// Fixture: one restaurant, tables 1 and 2 (4 seats each), both available.
// Oracle: rows read directly from service_records, tables, guest_feedback.
// Status on 28/12/2026: S2 and K3 hold after the completion fix. S1 and S1c hold
// after seat_walk_in. S3 was closed by removing the step: the send-surveys cron
// already sends the post-visit message, so S3 now expects 0 feedback rows.
//   S1c two walk-ins for table 2 sent at the same moment -> exactly one accepted, 1 active record
// Expected if the properties hold (written before running):
//   S1  seat A at table 1, seat B at table 1 -> B refused; 1 active record on table 1
//   S2  complete A; seat C at table 1; complete A again -> table 1 still 'occupied'
//   S3  complete A (phone present)            -> 0 guest_feedback rows
// Controls (show each check can see both outcomes):
//   K1  table 1 reads 'occupied' right after C is seated (before the replay)
//   K2  one feedback row inserted directly -> 1 row (the fixture table accepts rows, so 0 in S3 is real)
//   K3  complete with an unknown service id -> refused, no row changed
const h = require('./harness.cjs');
const T2 = '22222222-2222-4222-8222-222222222222';
const q = (sql, p) => h.pool.query(sql, p).then(r => r.rows);

(async () => {
  for (const col of ['shape text', 'is_fixed_seating boolean', 'position_x integer', 'position_y integer', 'width integer', 'height integer', 'rotation integer'])
    await q(`ALTER TABLE public.tables ADD COLUMN IF NOT EXISTS ${col}`);
  await q(`CREATE TABLE IF NOT EXISTS public.service_records (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), service_id text NOT NULL UNIQUE,
    reservation_id text, customer_name text NOT NULL, customer_phone text, party_size integer NOT NULL DEFAULT 2, table_ids text[],
    seated_at timestamptz DEFAULT now(), estimated_departure timestamptz, actual_departure timestamptz, special_requests text,
    status text NOT NULL DEFAULT 'active', restaurant_id uuid NOT NULL, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now(),
    total_bill numeric, survey_sent_at timestamptz)`);
  await q(`CREATE TABLE IF NOT EXISTS public.guest_feedback (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), restaurant_id uuid NOT NULL,
    reservation_id uuid, customer_phone text, customer_name text, rating integer, comment text, channel text DEFAULT 'whatsapp',
    status text DEFAULT 'pending', whatsapp_message_id text, sent_at timestamptz, answered_at timestamptz, created_at timestamptz DEFAULT now(), whatsapp_inbound_key text)`);
  await q('TRUNCATE public.service_records, public.guest_feedback, public.reservations, public.tables, restaurant.restaurant_config CASCADE');
  await q(`INSERT INTO restaurant.restaurant_config (id, business_hours, timezone) VALUES ($1,'{}'::jsonb,'America/Sao_Paulo')`, [h.R]);
  await q(`INSERT INTO public.tables (id, table_number, capacity, restaurant_id, status) VALUES ($1,1,4,$3,'available'),($2,2,4,$3,'available')`, [h.T1, T2, h.R]);

  const party = h.load('api/_app/_services/dashboard/party-actions.js');
  const as = (fn, body) => new Promise((resolve, reject) => {
    const res = { statusCode: 200, status(c) { this.statusCode = c; return this; }, json(o) { this.body = o; resolve(this); return this; } };
    Promise.resolve(fn({ method: 'POST', body, query: {}, headers: {}, user: { restaurant_id: h.R } }, res)).catch(reject);
  });
  const seat = (name, phone) => as(party.handleSeatParty, { type: 'walk-in', customer_name: name, customer_phone: phone, party_size: 2, table_ids: [h.T1] });
  const table1 = async () => (await q(`select status::text s from public.tables where id=$1`, [h.T1]))[0].s;
  const active1 = async () => (await q(`select count(*)::int n from public.service_records where restaurant_id=$1 and status='active' and '1' = any(table_ids)`, [h.R]))[0].n;
  const out = [];

  const a = await seat('Ana Salao', '+5511955550201'); const b = await seat('Bia Salao', '+5511955550202');
  out.push({ case: 'S1 two walk-ins, one table', expected: '2nd refused; 1 active on table 1', http: `${a.statusCode}, ${b.statusCode}`,
    observed: `${await active1()} active on table 1`, holds: b.statusCode >= 400 && await active1() === 1 });
  const aId = a.body?.service_record_id; const bId = b.body?.service_record_id;
  if (bId) await as(party.handleCompleteService, { service_record_id: bId });   // clear B so S2 starts from one party

  const c1 = await as(party.handleCompleteService, { service_record_id: aId });
  const fb = (await q(`select count(*)::int n from public.guest_feedback where restaurant_id=$1`, [h.R]))[0].n;
  out.push({ case: 'S3 no feedback row from completion', expected: '0 feedback rows', http: String(c1.statusCode), observed: `${fb} rows`, holds: fb === 0 });

  const c = await seat('Caio Salao', '+5511955550203');
  const k1 = await table1();
  out.push({ case: 'K1 control: table after seating C', expected: 'occupied', http: String(c.statusCode), observed: k1, holds: k1 === 'occupied' });
  const first = (await q(`select actual_departure d from public.service_records where service_id=$1`, [aId]))[0].d;
  const c2 = await as(party.handleCompleteService, { service_record_id: aId });
  const second = (await q(`select actual_departure d from public.service_records where service_id=$1`, [aId]))[0].d;
  const after = await table1();
  out.push({ case: 'S2 complete A repeated while C sits', expected: 'table 1 occupied; A unchanged', http: String(c2.statusCode),
    observed: `table 1 ${after}; C active: ${await active1()}; A departure ${String(first) === String(second) ? 'unchanged' : 'rewritten'}`, holds: after === 'occupied' && String(first) === String(second) });

  await q(`insert into public.guest_feedback (restaurant_id, customer_phone, customer_name, status) values ($1, '+5511955550201', 'Ana Salao', 'pending')`, [h.R]);
  const fb2 = (await q(`select count(*)::int n from public.guest_feedback where restaurant_id=$1`, [h.R]))[0].n;
  out.push({ case: 'K2 control: a row inserted directly', expected: '1 row', http: '-', observed: `${fb2} rows`, holds: fb2 === 1 });
  const before = (await q(`select count(*)::int n from public.service_records where status='completed'`))[0].n;
  const k3 = await as(party.handleCompleteService, { service_record_id: 'SVC-DOES-NOT-EXIST' });
  const afterK = (await q(`select count(*)::int n from public.service_records where status='completed'`))[0].n;
  out.push({ case: 'K3 control: unknown service id', expected: 'refused, nothing changed', http: String(k3.statusCode), observed: `completed ${before} -> ${afterK}`, holds: k3.statusCode >= 400 && before === afterK });
  const [p1, p2] = await Promise.all(['Duda Junta', 'Edu Junto'].map((n, i) => as(party.handleSeatParty,
    { type: 'walk-in', customer_name: n, customer_phone: `+551195555021${i}`, party_size: 2, table_ids: [T2] })));
  const on2 = (await q(`select count(*)::int n from public.service_records where restaurant_id=$1 and status='active' and '2' = any(table_ids)`, [h.R]))[0].n;
  const codes = [p1.statusCode, p2.statusCode].sort().join(', ');
  out.push({ case: 'S1c two walk-ins at the same moment', expected: 'one 200, one 409; 1 active on table 2', http: codes, observed: `${on2} active on table 2`, holds: codes === '200, 409' && on2 === 1 });
  console.table(out);
  await h.pool.end();
})().catch(e => { console.error('A2 ERROR', e.stack || e.message); process.exit(1); });
