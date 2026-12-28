import type { ActiveParty, UpcomingReservation } from '../types/host.types';
import { formatLocalDate } from './timeFormatting';

/**
 * The live room: what each table is doing right now.
 *
 * Pure on purpose. The demo dashboard and the real dashboard feed it the same
 * three lists (tables, seated parties, today's bookings) and both draw the
 * result with <LiveRoom />. Tables are matched by id: `party.tables` and
 * `booking.table_ids` must hold table ids.
 */

export type LiveState = 'seated' | 'soon' | 'late' | 'free';

export interface LiveRoomTableInput {
  id: string;
  table_number: string | number;
  capacity: number;
  /** The table's own status. A host can mark a table occupied or being cleaned by hand. */
  status?: string;
}

export interface LiveTable {
  tableId: string;
  tableNumber: string;
  state: LiveState;
  /** seated / soon: minutes at the table. late: minutes late. */
  minutes?: number;
  /** seated / soon: seated since. late: booked for. free: free until. "HH:MM". */
  time?: string;
  /**
   * What the plain state cannot say:
   *  - stale: seated for more than six hours, the service was never closed;
   *  - occupied: marked occupied by hand, no party on record;
   *  - cleaning: being cleaned, so not free yet.
   */
  note?: 'stale' | 'occupied' | 'cleaning';
  party?: ActiveParty;
  /** The booking that is late for this table. */
  booking?: UpcomingReservation;
  /** The next booking today for this table. */
  next?: UpcomingReservation;
}

export interface LiveRoomResult {
  tables: LiveTable[];
  byId: Record<string, LiveTable>;
  /** Today's bookings still to arrive, soonest first. */
  upcoming: UpcomingReservation[];
  /** The table to show first: a late one, then one about to free up, then a seated one. */
  defaultId: string | null;
  counts: Record<LiveState, number>;
}

/** A booking counts as late from this many minutes after its time... */
export const LATE_AFTER_MIN = 5;
/**
 * ...until this many. The product marks a booking a no-show 20 minutes after
 * its time, in a job that runs every 15: 35 is the longest a late booking can
 * stay open. After that the table is free again.
 */
export const LATE_UNTIL_MIN = 35;
/** A seated table "frees up soon" in its last minutes, or when it ran over. */
export const SOON_WITHIN_MIN = 15;
const SEATED_CLOCK_MAX_MIN = 6 * 60;

const INACTIVE = new Set(['cancelled', 'canceled', 'no_show', 'no-show', 'completed', 'seated']);

export function minutesOfDay(hhmm: string | undefined): number | null {
  const m = /^(\d{1,2}):(\d{2})/.exec(hhmm || '');
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return h * 60 + min;
}

const pad = (n: number) => String(n).padStart(2, '0');
export const clock = (minutes: number) => `${pad(Math.floor(minutes / 60) % 24)}:${pad(minutes % 60)}`;

export interface WallClock {
  /** Minutes since midnight on the wall of the room. */
  minutes: number;
  /** "YYYY-MM-DD" on the wall of the room. */
  date: string;
  /** "HH:MM" on the wall of the room. */
  hhmm: string;
}

/**
 * What the clock on the wall of the room shows at an instant.
 *
 * With a time zone it is the restaurant's wall, wherever the host's laptop
 * is: bookings are stored as that wall's date and hour. Without one it is the
 * browser's clock (the demo has no restaurant yet). An unknown zone falls back
 * to UTC, the same fallback the dashboard API uses.
 */
export function wallClock(at: Date, timeZone?: string | null): WallClock {
  if (!timeZone) {
    const minutes = at.getHours() * 60 + at.getMinutes();
    return { minutes, date: formatLocalDate(at), hhmm: clock(minutes) };
  }
  const options: Intl.DateTimeFormatOptions = {
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  };
  let formatter: Intl.DateTimeFormat;
  try {
    formatter = new Intl.DateTimeFormat('en-CA', { ...options, timeZone });
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    formatter = new Intl.DateTimeFormat('en-CA', { ...options, timeZone: 'UTC' });
  }
  const part = (type: string) => formatter.formatToParts(at).find((x) => x.type === type)?.value ?? '00';
  const minutes = Number(part('hour')) * 60 + Number(part('minute'));
  return { minutes, date: `${part('year')}-${part('month')}-${part('day')}`, hhmm: clock(minutes) };
}

const norm = (status: string | undefined) => (status || '').toLowerCase().replace(/_/g, ' ');

function isActive(b: UpcomingReservation): boolean {
  return !b.checked_in && !INACTIVE.has((b.status || '').toLowerCase());
}

interface Args {
  tables: LiveRoomTableInput[];
  parties: ActiveParty[];
  bookings: UpcomingReservation[];
  now?: Date;
  /** Date "YYYY-MM-DD" of the room. Defaults to the day of `now` on the room's wall. */
  today?: string;
  /** The restaurant's time zone. Without it the room reads the browser's clock. */
  timeZone?: string | null;
}

export function buildLiveRoom({ tables, parties, bookings, now = new Date(), today, timeZone }: Args): LiveRoomResult {
  const wall = wallClock(now, timeZone);
  const nowMin = wall.minutes;
  today = today ?? wall.date;

  const todays = bookings
    .filter((b) => b.date === today && isActive(b))
    .map((b) => ({ b, at: minutesOfDay(b.time) }))
    .filter((x): x is { b: UpcomingReservation; at: number } => x.at !== null)
    .sort((a, z) => a.at - z.at);

  const partyByTable = new Map<string, ActiveParty>();
  parties.forEach((p) => (p.tables || []).forEach((id) => partyByTable.set(String(id), p)));

  const result: LiveTable[] = tables.map((table) => {
    const mine = todays.filter((x) => (x.b.table_ids || []).map(String).includes(table.id));
    const late = mine.find((x) => nowMin - x.at > LATE_AFTER_MIN && nowMin - x.at <= LATE_UNTIL_MIN);
    const next = mine.find((x) => x.at >= nowMin - LATE_AFTER_MIN && x !== late);
    const base = { tableId: table.id, tableNumber: String(table.table_number), next: next?.b };

    const party = partyByTable.get(table.id);
    if (party) {
      // The seed data of a demo can carry a seating time that is not a real
      // moment of today (a fixed evening hour seen in the morning). Trust the
      // clock only when it is plausible, else use the party's own counters.
      const sinceMs = party.seated_at ? now.getTime() - new Date(party.seated_at).getTime() : NaN;
      const since = Number.isFinite(sinceMs) ? Math.round(sinceMs / 60_000) : NaN;
      const plausible = since >= 0 && since <= SEATED_CLOCK_MAX_MIN;
      // A real service that nobody closed: seated yesterday, or months ago.
      // "Seated for 302,400 min" helps nobody; the room says it is still open.
      if (since > SEATED_CLOCK_MAX_MIN) {
        return { ...base, state: 'soon', note: 'stale', minutes: since, party };
      }
      const seatedAt = plausible ? new Date(party.seated_at) : null;
      const leftMs = plausible && party.estimated_departure
        ? new Date(party.estimated_departure).getTime() - now.getTime()
        : NaN;
      const left = Number.isFinite(leftMs) ? Math.round(leftMs / 60_000) : party.time_remaining_minutes;
      const soon = party.is_overdue || (typeof left === 'number' && left <= SOON_WITHIN_MIN);
      return {
        ...base,
        state: soon ? 'soon' : 'seated',
        minutes: plausible ? since : party.time_elapsed_minutes,
        time: seatedAt ? wallClock(seatedAt, timeZone).hhmm : undefined,
        party,
      };
    }
    // The host's own word on the table comes before any booking: a table
    // marked occupied or being cleaned is not "free until 20:00".
    const status = norm(table.status);
    if (status === 'occupied') return { ...base, state: 'seated', note: 'occupied' };
    if (status === 'being cleaned') return { ...base, state: 'free', note: 'cleaning' };
    if (late) {
      return { ...base, state: 'late', minutes: nowMin - late.at, time: clock(late.at), booking: late.b };
    }
    return { ...base, state: 'free', time: next ? clock(next.at) : undefined };
  });

  const byId: Record<string, LiveTable> = {};
  const counts: Record<LiveState, number> = { seated: 0, soon: 0, late: 0, free: 0 };
  result.forEach((t) => { byId[t.tableId] = t; counts[t.state] += 1; });

  const first = (s: LiveState) => result.find((t) => t.state === s)?.tableId;
  return {
    tables: result,
    byId,
    upcoming: todays.filter((x) => x.at > nowMin).map((x) => x.b),
    defaultId: first('late') ?? first('soon') ?? first('seated') ?? result[0]?.tableId ?? null,
    counts,
  };
}

/**
 * Gives a table to each of today's bookings that has none, the way a host
 * would: the smallest table that fits, not taken by another booking within
 * two hours, and not occupied if the guest is due now. A booking that fits
 * nowhere stays without a table.
 */
export function assignTables(
  tables: LiveRoomTableInput[],
  bookings: UpcomingReservation[],
  occupiedIds: Set<string>,
  now: Date = new Date(),
  today?: string,
  timeZone?: string | null,
): UpcomingReservation[] {
  const wall = wallClock(now, timeZone);
  const nowMin = wall.minutes;
  today = today ?? wall.date;
  const bySize = [...tables].sort(
    (a, z) => a.capacity - z.capacity || Number(a.table_number) - Number(z.table_number),
  );
  const claims = new Map<string, number[]>();
  const ids = new Set(tables.map((t) => t.id));
  const todays = bookings
    .filter((b) => b.date === today && isActive(b) && minutesOfDay(b.time) !== null)
    .sort((a, z) => (minutesOfDay(a.time) as number) - (minutesOfDay(z.time) as number));

  const given = new Map<string, string>();
  // Bookings that already name a table keep it and block it for the others.
  todays.forEach((b) => {
    const own = (b.table_ids || []).map(String).filter((id) => ids.has(id));
    own.forEach((id) => claims.set(id, [...(claims.get(id) || []), minutesOfDay(b.time) as number]));
  });
  todays.forEach((b) => {
    if ((b.table_ids || []).some((id) => ids.has(String(id)))) return;
    const at = minutesOfDay(b.time) as number;
    const dueNow = at <= nowMin + 30;
    const table = bySize.find((t) =>
      t.capacity >= b.party_size &&
      !(dueNow && occupiedIds.has(t.id)) &&
      !(claims.get(t.id) || []).some((other) => Math.abs(other - at) < 120),
    );
    if (!table) return;
    claims.set(table.id, [...(claims.get(table.id) || []), at]);
    given.set(b.reservation_id, table.id);
  });

  return bookings.map((b) => (given.has(b.reservation_id) ? { ...b, table_ids: [given.get(b.reservation_id) as string] } : b));
}

/**
 * Closes the two gaps between the lists the server sends and what the room
 * reads, for the demo and for the real dashboard alike:
 *  - a seated party names its tables by number ("12"), the room matches by id;
 *  - most bookings have no table yet: each one gets the table a host would
 *    give it (see `assignTables`). Those are a plan, not a saved choice, and
 *    their ids come back in `plannedIds` so the room can say "suggested".
 */
export function resolveRoom<T extends LiveRoomTableInput>({ tables, parties, bookings, now = new Date(), today, timeZone }: {
  tables: T[];
  parties: ActiveParty[];
  bookings: UpcomingReservation[];
  now?: Date;
  today?: string;
  timeZone?: string | null;
}): { parties: ActiveParty[]; bookings: UpcomingReservation[]; plannedIds: Set<string>; occupiedIds: Set<string> } {
  const ids = new Set(tables.map((t) => t.id));
  const idByNumber = new Map(tables.map((t) => [String(t.table_number), t.id]));
  const resolved = parties.map((p) => ({
    ...p,
    tables: (p.tables || []).map((ref) => (ids.has(String(ref)) ? String(ref) : idByNumber.get(String(ref)) ?? String(ref))),
  }));
  const occupiedIds = new Set(resolved.flatMap((p) => p.tables));
  // Occupied or being cleaned by hand: no guest due now is sent there either.
  tables.forEach((t) => { if (['occupied', 'being cleaned'].includes(norm(t.status))) occupiedIds.add(t.id); });

  const planned = assignTables(tables, bookings, occupiedIds, now, today, timeZone);
  const plannedIds = new Set<string>();
  planned.forEach((b, i) => { if (b !== bookings[i]) plannedIds.add(b.reservation_id); });
  return { parties: resolved, bookings: planned, plannedIds, occupiedIds };
}
