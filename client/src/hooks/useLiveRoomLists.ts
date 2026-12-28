import { useEffect, useMemo, useState } from 'react';
import type { ActiveParty, Table, UpcomingReservation } from '../types/host.types';
import { resolveRoom } from '../utils/liveRoom';

/**
 * The real dashboard's lists in the shape <LiveRoom /> reads.
 *
 * The server names a seated party's tables by number and sends most bookings
 * without a table; `resolveRoom` closes both gaps. `timeZone` is the
 * restaurant's: "today" and "now" are read on its wall, not on the laptop of
 * a host who is travelling.
 */
export function useLiveRoomLists(
  tables: Table[],
  parties: ActiveParty[],
  bookings: UpcomingReservation[],
  timeZone?: string | null,
) {
  // The plan follows the clock (a guest due now is not sent to an occupied
  // table), so it is redone each minute on a page left open.
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(id);
  }, []);
  return useMemo(
    () => resolveRoom({ tables, parties, bookings, now, timeZone }),
    [tables, parties, bookings, now, timeZone],
  );
}
