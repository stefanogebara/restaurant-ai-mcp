import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { onTestCodeShown } from '../lib/testWhatsApp';
import type { Table, UpcomingReservation } from '../types/host.types';
import type { ScrapedRestaurantData } from '../components/demo/RealRestaurantCard';

interface DemoRestaurant {
  id: string;
  restaurant_name: string;
  restaurant_type: string;
  city: string;
  country: string;
  demo_expires_at: string;
  demo_token: string;
  business_hours: Record<string, unknown>;
  max_party_size: number;
  slug?: string;
  // Full Google Places scrape payload persisted at demo creation. Drives the
  // "wow card" on the dashboard even after refresh (where router state is lost)
  // and powers richer onboarding pre-fill on conversion.
  scraped_data?: ScrapedRestaurantData | null;
}

/**
 * Why this test cannot become the visitor's. The session gives the first two; the
 * promotion (403) also asks for the lead's code.
 */
export const KEEP_REFUSALS = ['lead_phone_required', 'lead_without_mobile', 'lead_code_required'] as const;
export type KeepRefusal = typeof KEEP_REFUSALS[number];
export const isKeepRefusal = (code: unknown): code is KeepRefusal => (KEEP_REFUSALS as readonly unknown[]).includes(code);

export interface DemoSession {
  restaurant: DemoRestaurant;
  tables: Table[];
  reservations: UpcomingReservation[];
  daysLeft: number;
  /** Day 7 has passed: the restaurant and its bookings still load, the tests are closed. */
  expired?: boolean;
  keep?: { allowed: true } | { allowed: false; reason: KeepRefusal };
}

const PHONE_WATCH = 5 * 60_000;

/**
 * `watchTestPhone`: once the four digits that verify the test phone are on the page,
 * the lead sends them from WhatsApp and nothing tells this page. So the session of a
 * refused visitor is read again: every 5 seconds in sight for 5 minutes, and on
 * coming back to the page.
 */
export function useDemoSession(token: string | undefined, { watchTestPhone = false } = {}) {
  const [testCodeShownAt, setTestCodeShownAt] = useState(0);
  useEffect(() => (watchTestPhone ? onTestCodeShown(() => setTestCodeShownAt(Date.now())) : undefined), [watchTestPhone]);
  const waitsForPhone = (session: DemoSession | undefined) => testCodeShownAt > 0 && !session?.expired
    && session?.keep?.allowed === false && session.keep.reason === 'lead_phone_required';
  return useQuery<DemoSession>({
    queryKey: ['demo-session', token],
    queryFn: async () => {
      const apiBase = import.meta.env.VITE_API_BASE_URL || '/api';
      const res = await fetch(`${apiBase}/demo/session?token=${encodeURIComponent(token!)}`);
      const data = await res.json();
      if (!data.success) throw new Error('This demo does not exist or could not be read.');
      return data;
    },
    enabled: !!token,
    staleTime: Infinity,
    refetchInterval: ({ state }) => (waitsForPhone(state.data) && Date.now() - testCodeShownAt < PHONE_WATCH ? 5000 : false),
    refetchOnWindowFocus: ({ state }) => (waitsForPhone(state.data) ? 'always' : false),
    retry: false,
  });
}
