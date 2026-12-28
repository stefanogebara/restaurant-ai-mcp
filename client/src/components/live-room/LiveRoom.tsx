import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { ActiveParty, Table, UpcomingReservation } from '../../types/host.types';
import FloorPlanView, { type FloorPlanLive } from '../host/FloorPlanView';
import { hasPositionData } from '../host/floorPlanHelpers';
import { buildLiveRoom, minutesOfDay, clock, type LiveState, type LiveTable } from '../../utils/liveRoom';

/**
 * The room, live: the restaurant's own floor plan with a glass label on each
 * table (seated, about to free up, late, free until) and a card for the table
 * the host taps. It is the product's version of the home page section
 * "O salão inteiro, ao vivo", fed by real lists instead of a photo.
 *
 * `parties[].tables` and `bookings[].table_ids` must hold table ids.
 */
interface LiveRoomProps {
  tables: Table[];
  parties: ActiveParty[];
  bookings: UpcomingReservation[];
  onCheckIn?: (booking: UpcomingReservation) => void;
  onComplete?: (party: ActiveParty) => void;
  /** Fixed clock, for tests. Without it the room follows the real time. */
  now?: Date;
  /** The restaurant's time zone. Without it the room reads the browser's clock (the demo). */
  timeZone?: string | null;
  /** Bookings whose table is a suggestion of the room, not a saved choice. */
  plannedIds?: Set<string>;
  /** The table's own actions (free it, mark it clean...). Adds a second button to the card. */
  onTableOptions?: (table: Table) => void;
  /** The service-mode night theme of the real dashboard. */
  night?: boolean;
  /** False when the page around the room already has a title for it. */
  heading?: boolean;
  className?: string;
}

const DOT: Record<LiveState, string> = {
  seated: 'bg-emerald-500',
  soon: 'bg-amber-500',
  late: 'bg-red-500',
  free: 'bg-transparent ring-1 ring-inset ring-stone-400',
};

const NEXT_SHOWN = 3;

export default function LiveRoom({ tables, parties, bookings, onCheckIn, onComplete, now: fixedNow, timeZone, plannedIds, onTableOptions, night = false, heading = true, className = '' }: LiveRoomProps) {
  const { t } = useTranslation();
  const [tick, setTick] = useState(() => new Date());
  useEffect(() => {
    if (fixedNow) return;
    const id = window.setInterval(() => setTick(new Date()), 30_000);
    return () => window.clearInterval(id);
  }, [fixedNow]);
  const now = fixedNow ?? tick;

  const room = useMemo(() => buildLiveRoom({ tables, parties, bookings, now, timeZone }), [tables, parties, bookings, now, timeZone]);
  const [pickedId, setPickedId] = useState<string | null>(null);
  // The host's pick wins while that table exists; before any pick, the room
  // opens on the table that most needs a look.
  const chosenId = pickedId && room.byId[pickedId] ? pickedId : room.defaultId;
  const chosen = chosenId ? room.byId[chosenId] : null;
  const chosenTable = chosenId ? tables.find((tb) => tb.id === chosenId) : undefined;

  const note = (lt: LiveTable): { text: string; short: string } | null => {
    if (lt.note === 'stale') return { text: t('liveRoom.label.stale'), short: t('liveRoom.label.staleShort') };
    if (lt.note === 'occupied') return { text: t('liveRoom.label.occupied'), short: t('liveRoom.label.occupied') };
    if (lt.note === 'cleaning') return { text: t('liveRoom.label.cleaning'), short: t('liveRoom.label.cleaningShort') };
    switch (lt.state) {
      case 'soon':
        return { text: t('liveRoom.label.soon'), short: t('liveRoom.label.soonShort') };
      case 'seated':
        return lt.time
          ? { text: t('liveRoom.label.seatedAt', { time: lt.time }), short: lt.time }
          : { text: t('liveRoom.label.seatedFor', { count: lt.minutes ?? 0 }), short: t('liveRoom.label.minutes', { count: lt.minutes ?? 0 }) };
      case 'late':
        return { text: t('liveRoom.label.late', { count: lt.minutes ?? 0 }), short: t('liveRoom.label.minutes', { count: lt.minutes ?? 0 }) };
      default:
        return lt.time
          ? { text: t('liveRoom.label.freeUntil', { time: lt.time }), short: t('liveRoom.label.untilShort', { time: lt.time }) }
          : null;
    }
  };

  const live: FloorPlanLive = useMemo(() => {
    const labels: FloorPlanLive['labels'] = {};
    room.tables.forEach((lt) => {
      const n = note(lt);
      if (n) labels[lt.tableId] = { state: lt.state, ...n };
    });
    return { labels, selectedId: chosenId };
    // `note` only reads `t`, which changes with the language.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room, chosenId, t]);

  const people = (count: number) => t('liveRoom.card.people', { count });
  const tableName = (id: string | undefined) => {
    const tb = id ? tables.find((x) => x.id === id) : undefined;
    return tb ? t('liveRoom.table', { n: tb.table_number }) : t('liveRoom.next.noTable');
  };
  // The floor plan's own names first, so the card agrees with the heading of
  // each area; then the wider list the demo's rooms need; then the raw name.
  const place = (loc: string | undefined) => (loc
    ? t(`floorPlan.location.${loc.toLowerCase()}`, { defaultValue: t(`liveRoom.location.${loc.toLowerCase()}`, loc) })
    : '');

  const chosenNote = chosen ? note(chosen) : null;
  const guest = chosen?.party ?? chosen?.booking;
  const who = guest
    ? guest.customer_name
    : chosen?.note === 'occupied' ? t('liveRoom.card.occupiedTitle')
    : chosen?.note === 'cleaning' ? t('liveRoom.card.cleaningTitle')
    : t('liveRoom.card.freeNow');
  const isPlanned = (b: UpcomingReservation | undefined) => !!b && !!plannedIds?.has(b.reservation_id);

  const lines: string[] = [];
  if (chosen?.note === 'stale') {
    lines.push(t('liveRoom.card.stale'));
  } else if (chosen?.note === 'occupied') {
    lines.push(t('liveRoom.card.occupied'));
  } else if (chosen?.note === 'cleaning') {
    lines.push(t('liveRoom.card.cleaning'));
  } else if (chosen?.party) {
    lines.push(chosen.time
      ? t((chosen.minutes ?? 0) < 1 ? 'liveRoom.card.seatedNow' : 'liveRoom.card.seated', { time: chosen.time, count: chosen.minutes ?? 0 })
      : t('liveRoom.card.seatedNoClock', { count: chosen.minutes ?? 0 }));
    if (chosen.state === 'soon') lines.push(t('liveRoom.card.soon'));
  } else if (chosen?.booking) {
    lines.push(t('liveRoom.card.late', { time: chosen.time, count: chosen.minutes ?? 0 }));
  }
  if (chosen?.next) {
    lines.push(t('liveRoom.card.next', {
      name: chosen.next.customer_name,
      people: people(chosen.next.party_size),
      time: clock(minutesOfDay(chosen.next.time) ?? 0),
    }));
  } else if (chosen && !chosen.booking) {
    lines.push(t('liveRoom.card.noNext'));
  }
  // The room gave this booking a table; nobody saved one. Say so.
  if (isPlanned(chosen?.booking) || isPlanned(chosen?.next)) lines.push(t('liveRoom.card.suggested'));

  const upcoming = room.upcoming.slice(0, NEXT_SHOWN);
  const busy = room.counts.seated + room.counts.soon;

  return (
    <section data-live-room className={`grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1fr)_300px] xl:items-start xl:gap-6 ${className}`}>
      <div className="min-w-0">
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          {heading ? (
            <div>
              <h2 className="font-serif text-2xl leading-tight text-deep-charcoal">{t('liveRoom.title')}</h2>
              <p className="mt-0.5 text-[13px] text-warm-stone">{t('liveRoom.hint')}</p>
            </div>
          ) : (
            <p className="text-[13px] text-warm-stone">{t('liveRoom.hint')}</p>
          )}
          {tables.length > 0 && (
            <p className="flex flex-wrap items-center gap-x-3.5 gap-y-1 text-[12px] text-warm-stone">
              <span className="inline-flex items-center gap-1.5"><i className={`h-1.5 w-1.5 rounded-full ${DOT.seated}`} />{t('liveRoom.summary.seated')} {busy}</span>
              <span className="inline-flex items-center gap-1.5"><i className={`h-1.5 w-1.5 rounded-full ${DOT.late}`} />{t('liveRoom.summary.late')} {room.counts.late}</span>
              <span className="inline-flex items-center gap-1.5"><i className={`h-1.5 w-1.5 rounded-full ${DOT.free}`} />{t('liveRoom.summary.free')} {room.counts.free}</span>
            </p>
          )}
        </div>
        <FloorPlanView
          tables={tables}
          activeParties={parties}
          onTableClick={(tb) => setPickedId(tb.id)}
          groupByLocation={hasPositionData(tables)}
          live={live}
          night={night}
        />
      </div>

      {chosen && (
        // Beside the room on a wide screen; under it, card and arrivals side by
        // side, on a tablet; stacked on a phone.
        <aside className="liquid-capsule grid grid-cols-1 gap-5 p-5 sm:max-xl:grid-cols-2" aria-label={t('liveRoom.title')}>
          <div data-live-card={chosen.state} aria-live="polite" key={chosen.tableId}>
            <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px] text-warm-stone">
              <i className={`h-2 w-2 flex-none rounded-full ${DOT[chosen.state]}`} />
              <b className="font-semibold text-deep-charcoal">{t('liveRoom.table', { n: chosen.tableNumber })}</b>
              {chosenNote && <span>{chosenNote.text}</span>}
            </p>
            <p className="mt-2.5 font-serif text-[26px] leading-[1.1] text-deep-charcoal break-words">{who}</p>
            <div className="mt-2 space-y-1 text-[14px] leading-snug text-stone-gray">
              {lines.map((line) => <p key={line}>{line}</p>)}
            </div>
            {chosenTable && (
              <p className="mt-2 text-[12px] text-warm-stone">
                {guest ? `${people(guest.party_size)} · ` : ''}
                {t('liveRoom.card.seats', { count: chosenTable.capacity })}
                {chosenTable.location ? ` · ${place(chosenTable.location)}` : ''}
              </p>
            )}
            {chosen.party && onComplete && (
              <button
                type="button"
                onClick={() => onComplete(chosen.party as ActiveParty)}
                className="mt-4 inline-flex min-h-[40px] w-full items-center justify-center rounded-full bg-burgundy px-5 text-sm font-semibold text-white transition-colors hover:bg-burgundy-dark"
              >
                {t('liveRoom.card.complete')}
              </button>
            )}
            {!chosen.party && chosen.booking && onCheckIn && (
              <button
                type="button"
                onClick={() => onCheckIn(chosen.booking as UpcomingReservation)}
                className="mt-4 inline-flex min-h-[40px] w-full items-center justify-center rounded-full bg-burgundy px-5 text-sm font-semibold text-white transition-colors hover:bg-burgundy-dark"
              >
                {t('liveRoom.card.checkIn')}
              </button>
            )}
            {chosenTable && onTableOptions && (
              <button
                type="button"
                onClick={() => onTableOptions(chosenTable)}
                className="mt-2 inline-flex min-h-[40px] w-full items-center justify-center rounded-full border border-glass-border-dark px-5 text-sm font-semibold text-deep-charcoal transition-colors hover:bg-soft-gray"
              >
                {t('liveRoom.card.options')}
              </button>
            )}
          </div>

          {/* Not on a phone: the bookings list sits right under the room there. */}
          <div className="hairline hidden border-t pt-4 sm:block sm:max-xl:border-l sm:max-xl:border-t-0 sm:max-xl:pl-5 sm:max-xl:pt-0">
            <p className="flex items-baseline justify-between text-[12px] text-warm-stone">
              <b className="font-sans text-[12px] font-semibold uppercase tracking-[0.14em] text-muted-stone">{t('liveRoom.next.title')}</b>
              {room.upcoming.length > 0 && <span>{t('liveRoom.next.of', { shown: upcoming.length, total: room.upcoming.length })}</span>}
            </p>
            {upcoming.length === 0 ? (
              <p className="mt-2 text-[13px] text-warm-stone">{t('liveRoom.next.none')}</p>
            ) : (
              <ul className="mt-2 space-y-1.5">
                {upcoming.map((b) => (
                  <li key={b.reservation_id} className="grid grid-cols-[44px_minmax(0,1fr)_auto] items-baseline gap-2 text-[13px]">
                    <span className="tabular-nums text-deep-charcoal">{clock(minutesOfDay(b.time) ?? 0)}</span>
                    <span className="truncate text-deep-charcoal">{b.customer_name}</span>
                    <span className="whitespace-nowrap text-warm-stone">{b.party_size} · {tableName(b.table_ids?.[0])}{isPlanned(b) && b.table_ids?.[0] ? '*' : ''}</span>
                  </li>
                ))}
              </ul>
            )}
            {upcoming.some((b) => isPlanned(b) && b.table_ids?.[0]) && (
              <p className="mt-2 text-[11px] text-warm-stone">* {t('liveRoom.next.suggested')}</p>
            )}
          </div>
        </aside>
      )}
    </section>
  );
}
