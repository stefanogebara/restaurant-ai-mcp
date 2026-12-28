import { describe, it, expect, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useCompleteService } from '../useCompleteService';
import { useSeatParty } from '../useSeatParty';
import { invalidateDashboards } from '../dashboardQueries';

vi.mock('../../services/api', () => ({
  hostAPI: {
    completeService: vi.fn().mockResolvedValue({ data: { success: true } }),
    seatParty: vi.fn().mockResolvedValue({ data: { success: true } }),
  },
}));

/**
 * The page the host uses reads ['dashboard']. An action on the room must mark
 * that data stale at once: with only ['hostDashboard'] refreshed, the plan kept
 * the guest "seated" for up to a minute after "Complete service".
 */
function setup() {
  const client = new QueryClient();
  const spy = vi.spyOn(client, 'invalidateQueries');
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const keys = () => spy.mock.calls.map(([arg]) => (arg as { queryKey: string[] }).queryKey[0]);
  return { client, wrapper, keys };
}

describe('room actions refresh the dashboard the host is looking at', () => {
  it('invalidateDashboards covers the current page and the older surfaces', () => {
    const { client, keys } = setup();
    invalidateDashboards(client);
    expect(keys()).toEqual(['dashboard', 'hostDashboard', 'simpleDashboard']);
  });

  it('completing a service refreshes ["dashboard"]', async () => {
    const { wrapper, keys } = setup();
    const { result } = renderHook(() => useCompleteService(), { wrapper });
    result.current.mutate({ serviceRecordId: 's1' });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(keys()).toContain('dashboard');
    expect(keys()).toContain('revenue-stats');
  });

  it('seating a party refreshes ["dashboard"]', async () => {
    const { wrapper, keys } = setup();
    const { result } = renderHook(() => useSeatParty(), { wrapper });
    result.current.mutate({ type: 'walk-in', customer_name: 'A', customer_phone: '', party_size: 2, table_ids: ['t1'] } as never);
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(keys()).toContain('dashboard');
  });
});
