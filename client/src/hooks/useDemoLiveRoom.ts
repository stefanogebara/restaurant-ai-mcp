import { useEffect, useMemo, useState } from 'react';
import type { ActiveParty, Table, TableShape, UpcomingReservation } from '../types/host.types';
import type { DemoTable } from './useDemoState';
import { resolveRoom, minutesOfDay, LATE_UNTIL_MIN } from '../utils/liveRoom';
import { formatLocalDate } from '../utils/timeFormatting';

/**
 * Turns the demo's lists into what <LiveRoom /> reads.
 *
 * Three gaps between the demo data and the product data are closed here:
 *  - a demo table has no shape and no position: the shape comes from its size
 *    and the floor plan lays the room out by itself;
 *  - a demo party names its tables by number, the room matches by id;
 *  - a demo booking has no table: each one gets the smallest free table that
 *    fits, the same rule the demo already uses when the host checks a guest in.
 */
const shapeFor = (capacity: number): TableShape => (capacity <= 2 ? 'round' : capacity <= 4 ? 'square' : 'rectangle');

/** A table reads as reserved when its guest is late or due within the hour. */
const RESERVED_WITHIN_MIN = 60;

export function buildDemoLiveRoom(
  demoTables: DemoTable[],
  demoParties: ActiveParty[],
  todayBookings: UpcomingReservation[],
  now: Date = new Date(),
  today: string = formatLocalDate(now),
): { tables: Table[]; parties: ActiveParty[]; bookings: UpcomingReservation[] } {
  // A demo table's status is not passed on: here only a seated party makes a
  // table occupied, the way the demo always worked.
  const bare = demoTables.map((t) => ({ id: t.id, table_number: t.table_number, capacity: t.capacity }));
  const { parties, bookings, occupiedIds: occupied } = resolveRoom({ tables: bare, parties: demoParties, bookings: todayBookings, now, today });

  const nowMin = now.getHours() * 60 + now.getMinutes();
  const reserved = new Set<string>();
  bookings.forEach((b) => {
    const at = minutesOfDay(b.time);
    if (b.date !== today || b.checked_in || at === null || (b.status || '').toLowerCase() === 'cancelled') return;
    if (at - nowMin <= RESERVED_WITHIN_MIN && nowMin - at <= LATE_UNTIL_MIN) (b.table_ids || []).forEach((id) => reserved.add(id));
  });

  const tables: Table[] = demoTables.map((t) => ({
    id: t.id,
    table_number: (Number.isFinite(Number(t.table_number)) ? Number(t.table_number) : t.table_number) as number,
    capacity: t.capacity,
    location: t.location,
    status: occupied.has(t.id) ? 'Occupied' : reserved.has(t.id) ? 'Reserved' : 'Available',
    shape: shapeFor(t.capacity),
    is_fixed_seating: false,
    is_joinable: false,
    joinable_with: [],
    position_x: 0,
    position_y: 0,
    width: 1,
    height: 1,
    rotation: 0,
  }));

  return { tables, parties, bookings };
}

export function useDemoLiveRoom(demoTables: DemoTable[], demoParties: ActiveParty[], todayBookings: UpcomingReservation[]) {
  // The room's labels follow the clock, so the tables given to bookings and
  // the "reserved" outline must follow it too, on a page left open.
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(id);
  }, []);
  return useMemo(() => buildDemoLiveRoom(demoTables, demoParties, todayBookings, now), [demoTables, demoParties, todayBookings, now]);
}
