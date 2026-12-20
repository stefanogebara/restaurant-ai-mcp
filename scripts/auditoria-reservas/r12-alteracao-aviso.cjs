'use strict';
// R12 — a guest change follows the same slot rule as a new booking. Until
// 19/12/2026 mutate_guest_reservation kept its own copy of the slot checks,
// written before the one-hour notice (r11): a guest could not BOOK a time 30
// minutes away on any channel, but could MOVE an existing booking there on the
// booking link (customer portal), on WhatsApp and on Google.
//
// Each channel starts from the same booking: party of 4 on table 1, BASE
// (about 3 hours away). The restaurant's zone is a fixed offset chosen so that
// it is about 10:00 there now; open all day, tables of 4 and 4 (8 seats).
// Four changes, each from a fresh fixture:
//   soon:       move to a start 10-40 minutes away                (the notice)
//   later:      move to a start 100-130 minutes away              (must still work)
//   own seats:  move to BASE + 30 while another party of 4 sits on table 2 at
//               BASE. 8 seats: 4 others + this 4 fit only if the booking does
//               not count its own seats (a guard for the rule's exclusion).
//   party only: the booking already starts SOON; only the party goes 4 -> 3.
//               The notice is about a new start time, so this stays allowed.
// Expected outcomes (written before running):
//   before the fix: changed, changed, changed, changed           (on all three)
//   after the fix:  refused (too_soon), changed, changed, changed
const h = require('./harness.cjs');
process.env.GOOGLE_BOOKING_SECRET = 'audit-google-secret-0001';
const portal = h.load('api/_app/customer-reservation.js');
const whatsapp = h.load('api/_app/_services/whatsapp/reservation-tools.js');
const google = h.load('api/_app/google-booking/server.js');
const T2 = '22222222-2222-4222-8222-222222222222';
const OWN = 'a0000000-0000-4000-8000-000000000012';
const CODE = 'RES-20261219-R12OWNBOOKNG';
const PHONE = '+5511912120000';
const settings = { advance_booking_days: 10, max_party_size: 6 };
const hours = Object.fromEntries(['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday']
  .map(d => [d, { is_open: true, open_time: '00:00', close_time: '23:59' }]));

// A whole-hour offset that puts the local clock near 10:00 (Etc/GMT signs are inverted).
let offset = 10 - new Date().getUTCHours();
if (offset < -12) offset += 24;
if (offset > 14) offset -= 24;
const ZONE = offset === 0 ? 'Etc/GMT' : `Etc/GMT${offset > 0 ? '-' : '+'}${Math.abs(offset)}`;
const local = new Date(Date.now() + offset * 3600000);
const TODAY = local.toISOString().slice(0, 10);
const nowMinutes = local.getUTCHours() * 60 + local.getUTCMinutes();
let soonMinutes = Math.ceil((nowMinutes + 1) / 30) * 30;
if (soonMinutes - nowMinutes < 10) soonMinutes += 30;
const clock = m => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const SOON = clock(soonMinutes);
const LATER = clock(soonMinutes + 90);
const BASE = clock(soonMinutes + 180);
const SHIFTED = clock(soonMinutes + 210);

async function fixture(source, withNeighbour, start = BASE) {
  await h.pool.query('TRUNCATE public.reservations, public.tables, restaurant.restaurant_config CASCADE');
  await h.pool.query(`INSERT INTO restaurant.restaurant_config (id, business_hours, timezone, reservation_settings)
    VALUES ($1, $2::jsonb, $3, $4::jsonb)`, [h.R, JSON.stringify(hours), ZONE, JSON.stringify(settings)]);
  await h.pool.query(`INSERT INTO public.tables (id, table_number, capacity, restaurant_id) VALUES ($1,1,4,$3), ($2,2,4,$3)`, [h.T1, T2, h.R]);
  await h.pool.query(`INSERT INTO public.reservations (id, reservation_id, customer_name, customer_phone, party_size, date, time,
      status, table_ids, restaurant_id, source) VALUES ($1,$2,'Rita Prova',$3,4,$4::date,$5::time,'confirmed',ARRAY[$6]::text[],$7,$8)`,
    [OWN, CODE, PHONE, TODAY, start, h.T1, h.R, source]);
  if (withNeighbour) {
    await h.pool.query(`INSERT INTO public.reservations (reservation_id, customer_name, customer_phone, party_size, date, time,
        status, table_ids, restaurant_id, source) VALUES ('RES-20261219-R12NEIGHBOUR',
        'Vizinho Prova','+5511912129999',4,$1::date,$2::time,'confirmed',ARRAY[$3]::text[],$4,'voice')`, [TODAY, BASE, T2, h.R]);
  }
}

// change = { time } or { party }; the row tells whether it was saved.
async function outcome(start, change, answer) {
  const { rows: [row] } = await h.pool.query(
    `SELECT to_char(time,'HH24:MI') AS time, party_size FROM public.reservations WHERE id = $1`, [OWN]);
  const now = change.time ? row.time : row.party_size;
  const before = change.time ? start : 4;
  if (now === (change.time || change.party)) return 'changed';
  return now === before ? `refused(${answer})` : `unexpected(${now}; ${answer})`;
}

const channels = {
  'booking link': {
    source: 'online_portal',
    move: async ({ time, party }) => {
      const r = await h.call(portal, { method: 'POST', query: { action: 'modify' },
        body: { reservation_id: CODE, customer_phone: PHONE, time, party_size: party } });
      return `${r.statusCode} ${r.body?.code || ''}`.trim();
    },
  },
  WhatsApp: {
    source: 'whatsapp',
    move: async ({ time, party }) => {
      const r = await whatsapp.executeTool('modify_reservation', { reservation_id: CODE, new_time: time, new_party_size: party },
        { restaurant: { id: h.R }, sender_phone: PHONE });
      return r.success ? 'ok' : r.error?.code;
    },
  },
  Google: {
    source: 'google',
    move: async ({ time, party }) => {
      const booking = { booking_id: OWN, merchant_id: h.R };
      if (time) booking.start_time = `${TODAY}T${time}:00`;
      if (party) booking.party_size = party;
      const r = await h.call(google, { method: 'POST', query: { action: 'UpdateBooking' },
        headers: { authorization: `Bearer ${process.env.GOOGLE_BOOKING_SECRET}` }, body: { booking } });
      return r.body?.booking ? 'ok' : (r.body?.booking_failure?.description || `${r.statusCode}`);
    },
  },
};

(async () => {
  const out = [];
  for (const [name, channel] of Object.entries(channels)) {
    const row = { channel: name };
    for (const [label, start, change, neighbour] of [
      [`soon ${SOON}`, BASE, { time: SOON }, false],
      [`later ${LATER}`, BASE, { time: LATER }, false],
      [`own seats ${SHIFTED}`, BASE, { time: SHIFTED }, true],
      [`party only at ${SOON}`, SOON, { party: 3 }, false],
    ]) {
      await fixture(channel.source, neighbour, start);
      row[label] = await outcome(start, change, await channel.move(change));
    }
    out.push(row);
  }
  console.log(JSON.stringify({ zone: ZONE, local_now: clock(nowMinutes), booking: BASE,
    soon: `${SOON} (${soonMinutes - nowMinutes} min away)`, later: `${LATER} (${soonMinutes + 90 - nowMinutes} min away)` }));
  console.table(out);
  await h.pool.end();
})().catch(e => { console.error(e); process.exit(2); });
