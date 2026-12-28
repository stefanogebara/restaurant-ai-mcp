import { describe, it, expect } from 'vitest';
import { buildLiveRoom, assignTables, resolveRoom, wallClock } from '../liveRoom';
import type { ActiveParty, UpcomingReservation } from '../../types/host.types';

const TODAY = '2026-12-27';
const at = (h: number, m: number) => new Date(2026, 11, 27, h, m, 0, 0);

const tables = [
  { id: 'a', table_number: '1', capacity: 2 },
  { id: 'b', table_number: '2', capacity: 4 },
  { id: 'c', table_number: '3', capacity: 6 },
];

const booking = (id: string, time: string, extra: Partial<UpcomingReservation> = {}): UpcomingReservation => ({
  reservation_id: id, customer_name: id, customer_phone: '', party_size: 2,
  date: TODAY, time, reservation_time: `${TODAY}T${time}:00`, checked_in: false, status: 'confirmed', ...extra,
});

const party = (tableId: string, extra: Partial<ActiveParty> = {}): ActiveParty => ({
  service_id: `s-${tableId}`, customer_name: 'Helena', customer_phone: '', party_size: 2, tables: [tableId],
  seated_at: at(20, 0).toISOString(), estimated_departure: at(21, 30).toISOString(),
  time_elapsed_minutes: 32, time_remaining_minutes: 58, is_overdue: false, ...extra,
});

describe('buildLiveRoom', () => {
  it('reads a seated table from the clock: since when and for how long', () => {
    const room = buildLiveRoom({ tables, parties: [party('a')], bookings: [], now: at(20, 32), today: TODAY });
    expect(room.byId.a).toMatchObject({ state: 'seated', minutes: 32, time: '20:00' });
    expect(room.counts).toEqual({ seated: 1, soon: 0, late: 0, free: 2 });
  });

  it('marks a seated table as freeing up soon in its last 15 minutes, and when it ran over', () => {
    expect(buildLiveRoom({ tables, parties: [party('a')], bookings: [], now: at(21, 16), today: TODAY }).byId.a.state).toBe('soon');
    expect(buildLiveRoom({ tables, parties: [party('a')], bookings: [], now: at(21, 14), today: TODAY }).byId.a.state).toBe('seated');
    expect(buildLiveRoom({ tables, parties: [party('a')], bookings: [], now: at(22, 0), today: TODAY }).byId.a.state).toBe('soon');
  });

  it("falls back to the party's own counters when the seating time is not a real moment of today", () => {
    // A demo seed seated "at 20:00" looked at in the morning.
    const room = buildLiveRoom({ tables, parties: [party('a')], bookings: [], now: at(10, 0), today: TODAY });
    expect(room.byId.a).toMatchObject({ state: 'seated', minutes: 32 });
    expect(room.byId.a.time).toBeUndefined();
  });

  it('a booking is late from 6 to 90 minutes after its time, then it stops counting', () => {
    const b = [booking('r', '20:00', { table_ids: ['b'] })];
    const state = (h: number, m: number) => buildLiveRoom({ tables, parties: [], bookings: b, now: at(h, m), today: TODAY }).byId.b;
    expect(state(20, 5).state).toBe('free');
    expect(state(20, 12)).toMatchObject({ state: 'late', minutes: 12, time: '20:00' });
    expect(state(20, 12).booking?.reservation_id).toBe('r');
    expect(state(20, 35).state).toBe('late');
    // Past 35 minutes the product has marked it a no-show: the table is free again.
    expect(state(20, 36).state).toBe('free');
  });

  it('a seated table wins over a late booking for the same table', () => {
    const room = buildLiveRoom({
      tables, parties: [party('b')], bookings: [booking('r', '20:20', { table_ids: ['b'] })], now: at(20, 32), today: TODAY,
    });
    expect(room.byId.b.state).toBe('seated');
  });

  it('a free table says until when, from its next booking today', () => {
    const room = buildLiveRoom({
      tables, parties: [],
      bookings: [booking('late-night', '22:00', { table_ids: ['c'] }), booking('next', '20:45', { table_ids: ['c'] })],
      now: at(20, 32), today: TODAY,
    });
    expect(room.byId.c).toMatchObject({ state: 'free', time: '20:45' });
    expect(room.byId.c.next?.reservation_id).toBe('next');
    expect(room.byId.a).toMatchObject({ state: 'free' });
    expect(room.byId.a.time).toBeUndefined();
  });

  it('ignores cancelled, checked-in and other-day bookings', () => {
    const room = buildLiveRoom({
      tables, parties: [],
      bookings: [
        booking('x', '20:20', { table_ids: ['a'], status: 'cancelled' }),
        booking('y', '20:20', { table_ids: ['b'], checked_in: true }),
        booking('z', '20:20', { table_ids: ['c'], date: '2026-12-28' }),
      ],
      now: at(20, 32), today: TODAY,
    });
    expect(room.counts.late).toBe(0);
  });

  it('lists the arrivals still to come, soonest first, and opens on the late table', () => {
    const room = buildLiveRoom({
      tables, parties: [party('a')],
      bookings: [
        booking('nine', '21:00', { table_ids: ['c'] }),
        booking('late', '20:20', { table_ids: ['b'] }),
        booking('soon', '20:45'),
      ],
      now: at(20, 32), today: TODAY,
    });
    expect(room.upcoming.map((b) => b.reservation_id)).toEqual(['soon', 'nine']);
    expect(room.defaultId).toBe('b');
  });

  it('opens on the first table when nothing is happening, and on nothing when there are no tables', () => {
    expect(buildLiveRoom({ tables, parties: [], bookings: [], now: at(11, 0), today: TODAY }).defaultId).toBe('a');
    expect(buildLiveRoom({ tables: [], parties: [], bookings: [], now: at(11, 0), today: TODAY }).defaultId).toBeNull();
  });
});

describe('the day comes from the clock it is given', () => {
  it('reads "today" from `now`, not from the real date', () => {
    const room = buildLiveRoom({ tables, parties: [], bookings: [booking('r', '20:20', { table_ids: ['b'] })], now: at(20, 32) });
    expect(room.byId.b.state).toBe('late');
    const out = assignTables(tables, [booking('two', '21:00')], new Set(), at(20, 32));
    expect(out[0].table_ids).toEqual(['a']);
  });
});

describe('assignTables', () => {
  it('gives each booking the smallest table that fits', () => {
    const out = assignTables(tables, [booking('two', '20:00'), booking('five', '20:00', { party_size: 5 })], new Set(), at(12, 0), TODAY);
    expect(out.map((b) => b.table_ids)).toEqual([['a'], ['c']]);
  });

  it('does not put two bookings within two hours on the same table', () => {
    const out = assignTables(tables, [booking('one', '20:00'), booking('two', '21:00'), booking('three', '22:00')], new Set(), at(12, 0), TODAY);
    expect(out.map((b) => b.table_ids)).toEqual([['a'], ['b'], ['a']]);
  });

  it('keeps a table the booking already has, and blocks it for the others', () => {
    const out = assignTables(tables, [booking('has', '20:00', { table_ids: ['a'] }), booking('new', '20:30')], new Set(), at(12, 0), TODAY);
    expect(out.map((b) => b.table_ids)).toEqual([['a'], ['b']]);
  });

  it('does not seat a guest who is due now at an occupied table', () => {
    const out = assignTables(tables, [booking('due', '20:20'), booking('later', '22:30')], new Set(['a']), at(20, 32), TODAY);
    expect(out.map((b) => b.table_ids)).toEqual([['b'], ['a']]);
  });

  it('leaves a booking without a table when nothing fits', () => {
    const out = assignTables(tables, [booking('ten', '20:00', { party_size: 10 })], new Set(), at(12, 0), TODAY);
    expect(out[0].table_ids).toBeUndefined();
  });
});

describe("the restaurant's wall clock", () => {
  // 16:30 UTC on the 27th is 01:30 on the 28th in Tokyo. The machine that runs
  // the tests is in neither: the date and the hour both differ.
  const instant = new Date('2026-12-27T16:30:00Z');

  it('reads the hour and the day on the wall of the restaurant', () => {
    expect(wallClock(instant, 'Asia/Tokyo')).toEqual({ minutes: 90, date: '2026-12-28', hhmm: '01:30' });
    expect(wallClock(instant, 'America/Sao_Paulo')).toEqual({ minutes: 13 * 60 + 30, date: '2026-12-27', hhmm: '13:30' });
  });

  it('falls back to UTC for a zone it does not know, like the dashboard API', () => {
    expect(wallClock(instant, 'Not/AZone')).toEqual({ minutes: 16 * 60 + 30, date: '2026-12-27', hhmm: '16:30' });
  });

  it('a booking of the restaurant\'s today is late on its wall, wherever the host is', () => {
    const tokyo = booking('x', '01:20', { date: '2026-12-28', table_ids: ['a'] });
    const room = buildLiveRoom({ tables, parties: [], bookings: [tokyo], now: instant, timeZone: 'Asia/Tokyo' });
    expect(room.byId.a).toMatchObject({ state: 'late', minutes: 10, time: '01:20' });
    // The same instant read in São Paulo: the 28th has not started there.
    expect(buildLiveRoom({ tables, parties: [], bookings: [tokyo], now: instant, timeZone: 'America/Sao_Paulo' }).byId.a.state).toBe('free');
  });

  it('shows since when a table is seated on the same wall', () => {
    const p = party('a', { seated_at: '2026-12-27T15:50:00Z', estimated_departure: '2026-12-27T17:20:00Z' });
    const room = buildLiveRoom({ tables, parties: [p], bookings: [], now: instant, timeZone: 'Asia/Tokyo' });
    expect(room.byId.a).toMatchObject({ state: 'seated', minutes: 40, time: '00:50' });
  });

  it('plans tables on the same wall', () => {
    const due = booking('due', '01:40', { date: '2026-12-28', party_size: 2 });
    const [out] = assignTables(tables, [due], new Set(['a']), instant, undefined, 'Asia/Tokyo');
    // Due in 10 minutes and table 1 is occupied: the next table that fits.
    expect(out.table_ids).toEqual(['b']);
  });
});

describe('what the plain state cannot say', () => {
  it('a service nobody closed is not "seated for 300,000 minutes"', () => {
    const old = party('a', { seated_at: '2026-08-11T17:00:00Z', estimated_departure: '2026-08-11T18:45:00Z', is_overdue: true });
    const room = buildLiveRoom({ tables, parties: [old], bookings: [], now: at(20, 32), today: TODAY });
    expect(room.byId.a).toMatchObject({ state: 'soon', note: 'stale' });
    expect(room.byId.a.time).toBeUndefined();
  });

  it('a table the host marked occupied or being cleaned is not free, whatever is booked', () => {
    const marked = [
      { ...tables[0], status: 'Occupied' },
      { ...tables[1], status: 'being_cleaned' },
      { ...tables[2], status: 'Available' },
    ];
    const next = booking('n', '21:30', { table_ids: ['b'] });
    const room = buildLiveRoom({ tables: marked, parties: [], bookings: [next], now: at(20, 32), today: TODAY });
    expect(room.byId.a).toMatchObject({ state: 'seated', note: 'occupied' });
    expect(room.byId.b).toMatchObject({ state: 'free', note: 'cleaning' });
    expect(room.byId.b.time).toBeUndefined();
    expect(room.byId.c).toMatchObject({ state: 'free' });
    expect(room.counts).toEqual({ seated: 1, soon: 0, late: 0, free: 2 });
  });
});

describe('resolveRoom: the lists the server sends, in the shape the room reads', () => {
  const real = [
    { id: 'uuid-1', table_number: 1, capacity: 2, status: 'Occupied' },
    { id: 'uuid-2', table_number: 2, capacity: 2, status: 'Occupied' },
    { id: 'uuid-12', table_number: 12, capacity: 4, status: 'Available' },
    { id: 'uuid-13', table_number: 13, capacity: 4, status: 'Available' },
  ];

  it('a seated party names its tables by number: they become ids, and ids pass through', () => {
    const out = resolveRoom({
      tables: real,
      parties: [party('1'), party('uuid-12', { service_id: 's-2' }), party('99', { service_id: 's-3' })],
      bookings: [], now: at(20, 32), today: TODAY,
    });
    expect(out.parties.map((p) => p.tables)).toEqual([['uuid-1'], ['uuid-12'], ['99']]);
  });

  it('says which tables it suggested and which were already saved', () => {
    const saved = booking('saved', '21:00', { party_size: 4, table_ids: ['uuid-12'] });
    const open = booking('open', '21:10', { party_size: 4 });
    const out = resolveRoom({ tables: real, parties: [], bookings: [saved, open], now: at(20, 32), today: TODAY });
    expect(out.bookings.map((b) => b.table_ids)).toEqual([['uuid-12'], ['uuid-13']]);
    expect([...out.plannedIds]).toEqual(['open']);
  });

  it('does not send a guest who is due now to a table marked occupied by hand', () => {
    // Table 2 has no party on record, only the host's mark.
    const due = booking('due', '20:40', { party_size: 2 });
    const out = resolveRoom({ tables: real, parties: [party('1')], bookings: [due], now: at(20, 32), today: TODAY });
    expect(out.bookings[0].table_ids).toEqual(['uuid-12']);
  });
});
