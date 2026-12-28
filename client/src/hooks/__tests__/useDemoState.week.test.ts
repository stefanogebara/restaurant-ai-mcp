import { describe, it, expect } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useDemoState } from '../useDemoState';
import { formatLocalDate } from '../../utils/timeFormatting';
import type { UpcomingReservation } from '../../types/host.types';

const inDays = (n: number) => formatLocalDate(new Date(Date.now() + n * 86_400_000));
const row = (id: string, days: number, extra: Partial<UpcomingReservation> = {}): UpcomingReservation => ({
  reservation_id: id, customer_name: id, customer_phone: '', party_size: 2,
  date: inDays(days), time: '20:00', reservation_time: `${inDays(days)} 20:00`, checked_in: false, ...extra,
});

describe('useDemoState — lista da semana (dia+2 a dia+7), como o painel real', () => {
  it('uma reserva de teste daqui a 3 dias cai em weekReservations, uma vez, com is_test', () => {
    const { result } = renderHook(() => useDemoState(undefined, {
      isTokenDemo: true,
      reservations: [row('hoje', 0), row('amanha', 1), row('R-TESTE', 3, { is_test: true }), row('longe', 12)],
    }));
    expect(result.current.weekReservations.map((r) => r.reservation_id)).toEqual(['R-TESTE']);
    expect(result.current.weekReservations[0].is_test).toBe(true);
    expect(result.current.todayReservations.map((r) => r.reservation_id)).toEqual(['hoje']);
    expect(result.current.tomorrowReservations.map((r) => r.reservation_id)).toEqual(['amanha']);
  });

  // When the lead's data arrives the hook sets the seated guests again. It
  // must set the same list, not a rebuilt one: a rebuilt one renders without end
  // (this froze the test above when the list was rebuilt on each pass).
  it('os clientes sentados são a mesma lista depois que os dados do lead chegam', () => {
    const data = { isTokenDemo: true, reservations: [row('hoje', 0)] };
    const { result, rerender } = renderHook(() => useDemoState(undefined, data));
    const first = result.current.activeParties;
    rerender();
    expect(result.current.activeParties).toBe(first);
    expect(first.length).toBeGreaterThan(0);
  });
});
