'use strict';
// A3 — ownership of floor actions, and the waitlist's table search.
// Expected if the properties hold (written before running):
//   S4  restaurant B's host completes restaurant A's service -> refused; A's record still active, table still occupied
//   W1  check-walk-in for 2 guests with table 2 free          -> at least one table offered
// Controls: K4 restaurant A's own host completes the same service -> 200, record completed
//           K5 the table list itself reports table 2 as free (the fixture has a free table)
const h = require('./harness.cjs');
const T2 = '22222222-2222-4222-8222-222222222222'; const B = '99999999-9999-4999-8999-999999999999';
const q = (sql, p) => h.pool.query(sql, p).then(r => r.rows);
(async () => {
  await q('TRUNCATE public.service_records, public.guest_feedback, public.reservations, public.tables, restaurant.restaurant_config CASCADE');
  await q(`INSERT INTO restaurant.restaurant_config (id, business_hours, timezone) VALUES ($1,'{}'::jsonb,'America/Sao_Paulo'),($2,'{}'::jsonb,'America/Sao_Paulo')`, [h.R, B]);
  await q(`INSERT INTO public.tables (id, table_number, capacity, restaurant_id, status) VALUES ($1,1,4,$3,'available'),($2,2,4,$3,'available')`, [h.T1, T2, h.R]);
  const party = h.load('api/_app/_services/dashboard/party-actions.js');
  const db = h.load('api/_app/_lib/db/tables.js');
  const as = (rid, fn, body) => new Promise((resolve, reject) => {
    const res = { statusCode: 200, status(c) { this.statusCode = c; return this; }, json(o) { this.body = o; resolve(this); return this; } };
    Promise.resolve(fn({ method: 'POST', body, query: {}, headers: {}, user: { restaurant_id: rid } }, res)).catch(reject);
  });
  const out = [];
  const a = await as(h.R, party.handleSeatParty, { type: 'walk-in', customer_name: 'Ana Dona', customer_phone: '+5511955550301', party_size: 2, table_ids: [h.T1] });
  const id = a.body.service_record_id;
  const state = async () => { const s = (await q(`select status from public.service_records where service_id=$1`, [id]))[0].status; const t = (await q(`select status::text s from public.tables where id=$1`, [h.T1]))[0].s; return `${s}/${t}`; };
  const x = await as(B, party.handleCompleteService, { service_record_id: id });
  const sx = await state();
  out.push({ case: 'S4 other restaurant completes A', expected: 'refused; active/occupied', http: String(x.statusCode), observed: sx, holds: x.statusCode >= 400 && sx === 'active/occupied' });
  const w = await as(h.R, party.handleCheckWalkIn, { party_size: 2 });
  const all = await db.getAllTables(h.R);
  const free = all.tables.filter(t => String(t.status).toLowerCase() === 'available').map(t => t.table_number);
  out.push({ case: 'K5 control: free tables in the list', expected: 'table 2', http: '-', observed: `free: ${free.join(',')} (status text "${all.tables[1].status}")`, holds: free.includes(2) });
  const offered = JSON.stringify(w.body).slice(0, 150);
  out.push({ case: 'W1 check-walk-in, table 2 free', expected: 'a table offered', http: String(w.statusCode), observed: offered, holds: /"table_number":2|"tables":\[\{/.test(JSON.stringify(w.body)) });
  const k = await as(h.R, party.handleCompleteService, { service_record_id: id });
  const sk = await state();
  out.push({ case: 'K4 control: own host completes A', expected: '200; completed/available', http: String(k.statusCode), observed: sk, holds: k.statusCode === 200 && sk === 'completed/available' });
  console.table(out);
  await h.pool.end();
})().catch(e => { console.error('A3 ERROR', e.stack || e.message); process.exit(1); });
