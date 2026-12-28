import { describe, it, expect, vi, beforeAll, afterEach } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import LiveRoom from '../LiveRoom';
import { buildDemoLiveRoom } from '../../../hooks/useDemoLiveRoom';
import { aroundNow, partiesAroundNow, demoAnchor, DEMO_ANCHOR_KEY, DEMO_ANCHOR_MAX_MS } from '../../../hooks/useDemoState';
import { resolveRoom } from '../../../utils/liveRoom';
import type { Table } from '../../../types/host.types';
import type { DemoTable } from '../../../hooks/useDemoState';
import type { ActiveParty, UpcomingReservation } from '../../../types/host.types';

beforeAll(() => {
  if (!('ResizeObserver' in globalThis)) {
    (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
  }
});

const TODAY = '2026-12-27';
const NOW = new Date(2026, 11, 27, 20, 32, 0, 0);

const demoTables: DemoTable[] = [
  { id: 'd1', table_number: '1', capacity: 2, status: 'Occupied', location: 'Terrace' },
  { id: 'd2', table_number: '2', capacity: 2, status: 'Available', location: 'Terrace' },
  { id: 'd3', table_number: '3', capacity: 4, status: 'Reserved', location: 'Main Room' },
  { id: 'd4', table_number: '4', capacity: 6, status: 'Available', location: 'Main Room' },
];
const demoParties: ActiveParty[] = [{
  service_id: 's1', customer_name: 'Helena Prado', customer_phone: '', party_size: 2, tables: ['1'],
  seated_at: new Date(2026, 11, 27, 20, 0).toISOString(), estimated_departure: new Date(2026, 11, 27, 21, 30).toISOString(),
  time_elapsed_minutes: 32, time_remaining_minutes: 58, is_overdue: false,
}];
const booking = (id: string, name: string, time: string, party_size: number): UpcomingReservation => ({
  reservation_id: id, customer_name: name, customer_phone: '', party_size, date: TODAY, time,
  reservation_time: `${TODAY}T${time}:00`, checked_in: false, status: 'confirmed',
});
const demoBookings = [booking('late', 'Rafael Lima', '20:20', 4), booking('next', 'Camila Souza', '20:45', 6), booking('one', 'Bia', '21:15', 1)];

function setup(extra: Partial<React.ComponentProps<typeof LiveRoom>> = {}) {
  const data = buildDemoLiveRoom(demoTables, demoParties, demoBookings, NOW, TODAY);
  const utils = render(<LiveRoom {...data} now={NOW} {...extra} />);
  const card = () => utils.container.querySelector('[data-live-card]') as HTMLElement;
  const label = (state: string) => [...utils.container.querySelectorAll(`[data-live-label="${state}"]`)].map((n) => n.textContent);
  return { ...utils, card, label, data };
}

describe('the demo data, in the shape the room reads', () => {
  it('matches seated parties to tables by id, not by number', () => {
    const { parties, tables } = buildDemoLiveRoom(demoTables, demoParties, demoBookings, NOW, TODAY);
    expect(parties[0].tables).toEqual(['d1']);
    expect(tables.find((t) => t.id === 'd1')?.status).toBe('Occupied');
  });

  it('gives each booking of today a table, and marks as reserved the ones due within the hour', () => {
    const { bookings, tables } = buildDemoLiveRoom(demoTables, demoParties, demoBookings, NOW, TODAY);
    // The late guest skips the occupied table 1. The 21:15 guest can have it: it frees before.
    expect(bookings.map((b) => b.table_ids)).toEqual([['d3'], ['d4'], ['d1']]);
    expect(tables.map((t) => t.status)).toEqual(['Occupied', 'Available', 'Reserved', 'Reserved']);
  });

  it('ignores the seeded "Occupied" of a table nobody sits at', () => {
    const { tables } = buildDemoLiveRoom(demoTables, [], [], NOW, TODAY);
    expect(tables.every((t) => t.status === 'Available')).toBe(true);
  });
});

describe('seed bookings move next to the clock', () => {
  const seeds = [booking('a', 'A', '12:00', 2), booking('b', 'B', '13:00', 2), booking('c', 'C', '20:00', 2),
    { ...booking('t', 'T', '19:00', 2), date: '2026-12-28' }];

  it('one guest about 12 minutes late and one due in about 40, on five-minute marks', () => {
    const out = aroundNow(seeds, new Date(2026, 11, 27, 16, 3), TODAY);
    expect(out.map((b) => [b.reservation_id, b.time])).toEqual([['a', '15:50'], ['b', '16:45'], ['c', '20:00'], ['t', '19:00']]);
    expect(out[0].reservation_time).toBe(`${TODAY}T15:50:00`);
  });

  it('keeps the list in time order after the move', () => {
    const out = aroundNow(seeds, new Date(2026, 11, 27, 20, 30), TODAY);
    expect(out.map((b) => b.reservation_id)).toEqual(['c', 'a', 'b', 't']);
  });

  it('does nothing near midnight, where the time would fall on another day', () => {
    expect(aroundNow(seeds, new Date(2026, 11, 27, 0, 10), TODAY)).toBe(seeds);
    expect(aroundNow(seeds, new Date(2026, 11, 27, 23, 30), TODAY)).toBe(seeds);
  });
});

describe('seed parties move next to the clock', () => {
  it("sets the seating and leaving times from each party's own counters", () => {
    const at = new Date(2026, 11, 27, 11, 0);
    const [p] = partiesAroundNow(demoParties, at);
    expect(new Date(p.seated_at).getTime()).toBe(at.getTime() - 32 * 60_000);
    expect(new Date(p.estimated_departure).getTime()).toBe(at.getTime() + 58 * 60_000);
  });
});

describe('<LiveRoom />', () => {
  afterEach(() => { vi.useRealTimers(); });

  it('does not depend on the day the tests run', () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2031, 4, 2, 9, 0) });
    const { card, label } = setup();
    expect(card().dataset.liveCard).toBe('late');
    expect(label('free')).toEqual(['til 20:45free until 20:45']);
  });

  it('puts a label on each table that has something to say, in its state', () => {
    const { label } = setup();
    expect(label('seated')).toEqual(['20:00seated at 20:00']);
    expect(label('late')).toEqual(['12 min12 min late']);
    // Table 2 is free with nothing booked: it stays quiet, with no label.
    expect(label('free')).toEqual(['til 20:45free until 20:45']);
  });

  it('opens on the late table, with its guest and a check-in button', () => {
    const onCheckIn = vi.fn();
    const { card, container } = setup({ onCheckIn });
    expect(card().dataset.liveCard).toBe('late');
    expect(card()).toHaveTextContent('Table 3');
    expect(card()).toHaveTextContent('Rafael Lima');
    expect(card()).toHaveTextContent('Booked for 20:20. 12 min late.');
    expect(card()).toHaveTextContent('4 guests · 4 seats · Main room');
    expect(container.querySelector('[data-live-ring="late"]')).not.toBeNull();
    fireEvent.click(within(card()).getByRole('button', { name: 'Check in' }));
    expect(onCheckIn).toHaveBeenCalledWith(expect.objectContaining({ reservation_id: 'late', table_ids: ['d3'] }));
  });

  it('a tap on a seated table shows who sits there and completes the service', () => {
    const onComplete = vi.fn();
    const { card } = setup({ onComplete });
    fireEvent.click(screen.getByRole('button', { name: /^Table 1,/ }));
    expect(card().dataset.liveCard).toBe('seated');
    expect(card()).toHaveTextContent('Helena Prado');
    expect(card()).toHaveTextContent('Seated at 20:00, 32 min ago.');
    fireEvent.click(within(card()).getByRole('button', { name: 'Complete service' }));
    expect(onComplete).toHaveBeenCalledWith(expect.objectContaining({ service_id: 's1' }));
  });

  it('a free table says who comes next and has no action', () => {
    const { card } = setup({ onCheckIn: vi.fn(), onComplete: vi.fn() });
    fireEvent.click(screen.getByRole('button', { name: /^Table 4,/ }));
    expect(card()).toHaveTextContent('Free now');
    expect(card()).toHaveTextContent('Next at this table: Camila Souza, 6 guests, at 20:45.');
    expect(within(card()).queryByRole('button')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Table 2' }));
    expect(card()).toHaveTextContent('No more bookings for this table today.');
  });

  it('a seated table also says who has it next, with the singular for one guest', () => {
    const { card } = setup();
    fireEvent.click(screen.getByRole('button', { name: /^Table 1,/ }));
    expect(card()).toHaveTextContent('Next at this table: Bia, 1 guest, at 21:15.');
  });

  it('works from the keyboard: each table is a button that reports its state', () => {
    const { card } = setup();
    const table = screen.getByRole('button', { name: /^Table 4,/ });
    expect(table).toHaveAttribute('aria-pressed', 'false');
    fireEvent.keyDown(table, { key: 'Enter' });
    expect(table).toHaveAttribute('aria-pressed', 'true');
    expect(card()).toHaveTextContent('Table 4');
  });

  it('lists the next arrivals with their tables', () => {
    setup();
    const list = screen.getByRole('list');
    expect(list).toHaveTextContent('20:45Camila Souza6 · Table 4');
    expect(list).toHaveTextContent('21:15Bia1 · Table 1');
    expect(screen.getByText('2 of 2')).toBeInTheDocument();
  });

  it('with no bookings and nobody seated, opens on the first table and says the day is quiet', () => {
    const data = buildDemoLiveRoom(demoTables, [], [], NOW, TODAY);
    const { container } = render(<LiveRoom {...data} now={NOW} />);
    expect(container.querySelectorAll('[data-live-label]')).toHaveLength(0);
    expect(container.querySelector('[data-live-card]')).toHaveTextContent('No more bookings for this table today.');
    expect(screen.getByText('No more arrivals today.')).toBeInTheDocument();
  });

  it('with no tables, shows the empty floor plan and no card', () => {
    const { container } = render(<LiveRoom tables={[]} parties={[]} bookings={[]} now={NOW} />);
    expect(container.querySelector('[data-live-card]')).toBeNull();
    expect(container.querySelector('[role="button"]')).toBeNull();
    expect(screen.getByText('No tables configured')).toBeInTheDocument();
  });
});

describe('a reload does not move the demo guests', () => {
  const fakeStore = () => {
    const data = new Map<string, string>();
    return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => { data.set(k, v); }, data };
  };

  it('keeps the start of the visit for 20 minutes, then counts a new visit', () => {
    const store = fakeStore();
    const first = new Date(2026, 11, 27, 19, 0);
    expect(demoAnchor(first, store).getTime()).toBe(first.getTime());
    // A reload three minutes later: the same start, so the same "seated at".
    const reload = new Date(first.getTime() + 3 * 60_000);
    expect(demoAnchor(reload, store).getTime()).toBe(first.getTime());
    const [before] = partiesAroundNow(demoParties, demoAnchor(first, store));
    const [after] = partiesAroundNow(demoParties, demoAnchor(reload, store));
    expect(after.seated_at).toBe(before.seated_at);
    // Much later the visit is new and the room is set again.
    const later = new Date(first.getTime() + DEMO_ANCHOR_MAX_MS + 60_000);
    expect(demoAnchor(later, store).getTime()).toBe(later.getTime());
    expect(store.data.get(DEMO_ANCHOR_KEY)).toBe(String(later.getTime()));
  });

  it('ignores a saved start that is broken or in the future, and works with no storage', () => {
    const store = fakeStore();
    const now = new Date(2026, 11, 27, 19, 0);
    store.setItem(DEMO_ANCHOR_KEY, 'nonsense');
    expect(demoAnchor(now, store).getTime()).toBe(now.getTime());
    store.setItem(DEMO_ANCHOR_KEY, String(now.getTime() + 60_000));
    expect(demoAnchor(now, store).getTime()).toBe(now.getTime());
    expect(demoAnchor(now, null).getTime()).toBe(now.getTime());
  });
});

describe('<LiveRoom /> on the real dashboard', () => {
  // The lists as the server sends them: tables with ids and a status, a party
  // that names its table by number, bookings without a table.
  const realTables: Table[] = [
    { id: 'u1', table_number: 1, capacity: 2, status: 'Occupied' },
    { id: 'u2', table_number: 2, capacity: 2, status: 'Being Cleaned' },
    { id: 'u3', table_number: 3, capacity: 4, status: 'Available' },
    { id: 'u4', table_number: 4, capacity: 6, status: 'Occupied' },
  ].map((t) => ({
    ...t, location: 'Main', shape: 'square', is_fixed_seating: false, is_joinable: false, joinable_with: [],
    position_x: 0, position_y: 0, width: 1, height: 1, rotation: 0,
  } as unknown as Table));

  function real(extra: Partial<React.ComponentProps<typeof LiveRoom>> = {}) {
    const lists = resolveRoom({ tables: realTables, parties: demoParties, bookings: demoBookings, now: NOW, today: TODAY });
    const utils = render(<LiveRoom tables={realTables} parties={lists.parties} bookings={lists.bookings} plannedIds={lists.plannedIds} now={NOW} {...extra} />);
    const card = () => utils.container.querySelector('[data-live-card]') as HTMLElement;
    const labels = () => [...utils.container.querySelectorAll('[data-live-label]')].map((n) => n.textContent);
    return { ...utils, card, labels, lists };
  }

  it('finds the seated party by table number and respects a table marked by hand', () => {
    const { labels } = real();
    expect(labels()).toEqual(expect.arrayContaining(['20:00seated at 20:00', 'cleaningbeing cleaned', 'occupiedoccupied', '12 min12 min late']));
    // The table being cleaned is not offered as "free until".
    expect(labels().some((l) => /free until/.test(l || ''))).toBe(false);
  });

  it('says that a table is a suggestion when nobody saved one', () => {
    const { card } = real();
    expect(card().dataset.liveCard).toBe('late');
    expect(card()).toHaveTextContent('Rafael Lima');
    expect(card()).toHaveTextContent('The table is a suggestion: the booking has none saved yet.');
    expect(screen.getByText('* suggested table, none saved yet')).toBeInTheDocument();
  });

  it('explains a table that is occupied with no guest on record', () => {
    const { card } = real();
    fireEvent.click(screen.getByRole('button', { name: /^Table 4,/ }));
    expect(card()).toHaveTextContent('Occupied');
    expect(card()).toHaveTextContent('Marked occupied by hand. No guest on record.');
    expect(within(card()).queryByRole('button', { name: 'Complete service' })).toBeNull();
  });

  it("opens the table's own actions from the card", () => {
    const onTableOptions = vi.fn();
    const { card } = real({ onTableOptions });
    fireEvent.click(screen.getByRole('button', { name: /^Table 2,/ }));
    expect(card()).toHaveTextContent('Being cleaned');
    fireEvent.click(within(card()).getByRole('button', { name: 'Table options' }));
    expect(onTableOptions).toHaveBeenCalledWith(expect.objectContaining({ id: 'u2' }));
  });

  it('reads the clock of the restaurant, not of the laptop', () => {
    // 16:30 UTC on the 27th is 01:30 on the 28th in Tokyo.
    const instant = new Date('2026-12-27T16:30:00Z');
    const tokyo = [{ ...booking('t', 'Yuki Sato', '01:20', 2), date: '2026-12-28', table_ids: ['u3'] }];
    const { container } = render(<LiveRoom tables={realTables} parties={[]} bookings={tokyo} now={instant} timeZone="Asia/Tokyo" />);
    expect(container.querySelector('[data-live-label="late"]')).toHaveTextContent('10 min late');
    expect(container.querySelector('[data-live-card]')).toHaveTextContent('Booked for 01:20. 10 min late.');
  });

  it('drops its own title when the page has one, and turns its labels dark at night', () => {
    const { container } = real({ heading: false, night: true });
    expect(screen.queryByRole('heading', { name: 'The room, live' })).toBeNull();
    expect(container.querySelector('[data-live-label]')?.className).toContain('bg-stone-900/80');
  });

  it('a service nobody closed asks to be completed', () => {
    const old: ActiveParty = { ...demoParties[0], seated_at: '2026-08-11T17:00:00Z', estimated_departure: '2026-08-11T18:45:00Z', is_overdue: true };
    const lists = resolveRoom({ tables: realTables, parties: [old], bookings: [], now: NOW, today: TODAY });
    const { container } = render(<LiveRoom tables={realTables} parties={lists.parties} bookings={[]} now={NOW} onComplete={vi.fn()} />);
    expect(container.querySelector('[data-live-label="soon"]')).toHaveTextContent('open over 6 h');
    const card = container.querySelector('[data-live-card]') as HTMLElement;
    expect(card).toHaveTextContent('Seated more than 6 hours ago. Complete the service if the guests have left.');
    expect(within(card).getByRole('button', { name: 'Complete service' })).toBeInTheDocument();
  });
});
