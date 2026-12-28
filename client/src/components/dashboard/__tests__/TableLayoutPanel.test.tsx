import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import TableLayoutPanel from '../TableLayoutPanel';
import { resolveRoom } from '../../../utils/liveRoom';
import type { ActiveParty, Table, UpcomingReservation } from '../../../types/host.types';

/**
 * The real dashboard's room: the panel keeps its own tools (the table's
 * actions, the grid view) and draws the live room in the floor plan view.
 */
beforeAll(() => {
  if (!('ResizeObserver' in globalThis)) {
    (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
  }
});
// The panel has no clock of its own to inject: the room inside reads the real
// time, so the tests set it. Only `Date` is faked; timers stay real.
beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 27, 20, 32) });
});
afterEach(() => { vi.useRealTimers(); });

const TODAY = '2026-12-27';
const NOW = new Date(2026, 11, 27, 20, 32);

const tables: Table[] = [
  { id: 'u1', table_number: 1, capacity: 2, status: 'Occupied' },
  { id: 'u2', table_number: 2, capacity: 4, status: 'Available' },
].map((t) => ({
  ...t, location: 'Main', shape: 'square', is_fixed_seating: false, is_joinable: false, joinable_with: [],
  position_x: 0, position_y: 0, width: 1, height: 1, rotation: 0,
} as unknown as Table));

// As the server sends them: the party names its table by number.
const parties: ActiveParty[] = [{
  service_id: 's1', customer_name: 'Helena Prado', customer_phone: '', party_size: 2, tables: ['1'],
  seated_at: new Date(2026, 11, 27, 20, 0).toISOString(), estimated_departure: new Date(2026, 11, 27, 21, 30).toISOString(),
  time_elapsed_minutes: 32, time_remaining_minutes: 58, is_overdue: false,
}];
const bookings: UpcomingReservation[] = [{
  reservation_id: 'late', customer_name: 'Rafael Lima', customer_phone: '', party_size: 4, date: TODAY, time: '20:20',
  reservation_time: `${TODAY} 20:20`, checked_in: false, status: 'confirmed',
}];

function setup() {
  const onCheckIn = vi.fn();
  const onComplete = vi.fn();
  const room = resolveRoom({ tables, parties, bookings, now: NOW, today: TODAY });
  const utils = render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <TableLayoutPanel tables={tables} activeParties={parties} onRefresh={() => {}} refreshMode="periodic"
          live={{ ...room, onCheckIn, onComplete }} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  const card = () => utils.container.querySelector('[data-live-card]') as HTMLElement;
  return { ...utils, card, onCheckIn, onComplete };
}

describe('<TableLayoutPanel /> with the live room', () => {
  it('draws the live room in the floor plan view, under the panel\'s own title', () => {
    const { container } = setup();
    expect(container.querySelector('[data-live-room]')).not.toBeNull();
    expect(screen.queryByRole('heading', { name: 'The room, live' })).toBeNull();
  });

  it('a tap on a table opens its card, not the actions; "Table options" opens the actions', () => {
    const { card } = setup();
    fireEvent.click(screen.getByRole('button', { name: /^Table 1,/ }));
    expect(card()).toHaveTextContent('Helena Prado');
    // The actions modal is closed until the host asks for it.
    expect(screen.queryByText('Edit in Floor Plan')).toBeNull();
    fireEvent.click(within(card()).getByRole('button', { name: 'Table options' }));
    expect(screen.getByText('Edit in Floor Plan')).toBeInTheDocument();
  });

  it('passes complete service and check-in up to the page', () => {
    const { card, onComplete, onCheckIn } = setup();
    fireEvent.click(screen.getByRole('button', { name: /^Table 1,/ }));
    fireEvent.click(within(card()).getByRole('button', { name: 'Complete service' }));
    expect(onComplete).toHaveBeenCalledWith(expect.objectContaining({ service_id: 's1' }));
    fireEvent.click(screen.getByRole('button', { name: /^Table 2,/ }));
    fireEvent.click(within(card()).getByRole('button', { name: 'Check in' }));
    expect(onCheckIn).toHaveBeenCalledWith(expect.objectContaining({ reservation_id: 'late' }));
  });

  it('the grid view still works and has no live room', () => {
    const { container } = setup();
    fireEvent.click(screen.getByRole('button', { name: 'Grid View' }));
    expect(container.querySelector('[data-live-room]')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Floor Plan View' }));
    expect(container.querySelector('[data-live-room]')).not.toBeNull();
  });
});
