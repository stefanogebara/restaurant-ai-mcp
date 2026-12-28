import type { QueryClient } from '@tanstack/react-query';

/**
 * The dashboard's data lives under more than one query key: the current page
 * reads ['dashboard'], older surfaces read ['hostDashboard'] and
 * ['simpleDashboard']. An action that changes the room (seat, complete a
 * service, change a table) must refresh all of them. Refreshing only
 * ['hostDashboard'] left the current page as it was until its next poll, up
 * to a minute later: the host pressed "Complete service" and nothing moved.
 */
export const DASHBOARD_QUERY_KEYS = ['dashboard', 'hostDashboard', 'simpleDashboard'] as const;

export function invalidateDashboards(queryClient: QueryClient): void {
  for (const key of DASHBOARD_QUERY_KEYS) {
    void queryClient.invalidateQueries({ queryKey: [key] });
  }
}
