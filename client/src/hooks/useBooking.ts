import { useRef, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import type { RestaurantInfo, TimeSlot } from '../components/booking/BookingForm';
import reservationContract from '../../../shared/reservation-contract.js';
import type { ReservationCreateInput, ReservationSummary } from '../../../shared/reservation-contract.js';

const PORTAL_API = '/api/portal';
const { normalizeReservationCreateInput } = reservationContract;

// ─── Restaurant ───────────────────────────────────────────────────────────────

export function useRestaurantBySlug(slug: string | undefined) {
  return useQuery<RestaurantInfo>({
    queryKey: ['restaurant-booking', slug],
    queryFn: async () => {
      const res = await fetch(`${PORTAL_API}?action=restaurant&slug=${encodeURIComponent(slug!)}`);
      // EE.3 — check res.ok before parsing JSON. A 500 returning HTML
      // threw "Unexpected token <" instead of a meaningful error.
      if (!res.ok) throw new Error(`Restaurant lookup failed (${res.status})`);
      const data = await res.json();
      if (!data.success || !data.data) throw new Error('Restaurant not found');
      return data.data;
    },
    enabled: !!slug,
    staleTime: 10 * 60 * 1000,
    retry: false,
  });
}

// ─── Reservation detail ───────────────────────────────────────────────────────

export type ReservationData = ReservationSummary;

export function useReservationById(id: string | null, initialData?: ReservationData, freshCreation = false) {
  const queryClient = useQueryClient();
  // React Query prefers an existing query (including its error) to initialData.
  // Only an uncached, matching creation response can skip mount verification.
  const [freshCreationId] = useState(() => freshCreation && initialData?.id === id
    && !queryClient.getQueryState(['reservation', id]) ? id : null);
  const hasFreshCreationData = Boolean(freshCreation && freshCreationId === id && initialData?.id === id);
  const query = useQuery<ReservationData>({
    queryKey: ['reservation', id],
    queryFn: async () => {
      const res = await fetch(`${PORTAL_API}?action=reservation&id=${encodeURIComponent(id!)}`);
      // EE.3 — guard against non-OK HTML responses.
      if (!res.ok) throw new Error(`Reservation lookup failed (${res.status})`);
      const data = await res.json();
      if (!data.success || !data.reservation || data.reservation.id !== id) throw new Error('Reservation not found');
      return data.reservation;
    },
    enabled: !!id,
    initialData: initialData?.id === id ? initialData : undefined,
    staleTime: 0,
    // A creation response is already current. Every later mount/Back/reload
    // verifies the public summary; cached details alone cannot prove status.
    refetchOnMount: hasFreshCreationData ? false : 'always',
    retry: false,
  });
  return { ...query, hasFreshCreationData };
}

// ─── Availability ─────────────────────────────────────────────────────────────

export function useTimeSlots(restaurantId: string, date: string, partySize: number) {
  return useQuery<TimeSlot[]>({
    queryKey: ['time-slots', restaurantId, date, partySize],
    queryFn: async () => {
      const params = new URLSearchParams({
        action: 'availability',
        restaurant_id: restaurantId,
        date,
        party_size: String(partySize),
      });
      const res = await fetch(`${PORTAL_API}?${params}`);
      // EE.3 — throw on non-OK so the calling component can show an
      // error state instead of "no availability." Previously a 5xx was
      // indistinguishable from a real "no slots open" response.
      if (!res.ok) throw new Error(`Availability lookup failed (${res.status})`);
      const data = await res.json();
      return data.success && data.slots ? data.slots : [];
    },
    enabled: !!date && !!partySize,
    staleTime: 2 * 60 * 1000,
  });
}

// ─── Create reservation ───────────────────────────────────────────────────────

export type PortalReservationInput = ReservationCreateInput & { deposit_quote_id?: string };
type BookingError = Error & { code?: string };

// A v4 UUID. randomUUID needs a secure context and a recent browser; the
// fallback builds the same shape from getRandomValues, which every browser has.
function newRequestKey(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export function useCreateReservation() {
  // One key per booking. It is sent again when the answer is lost, so the
  // server returns the first booking instead of making a second one, and it
  // is replaced once a booking succeeds.
  const requestKey = useRef<string>(newRequestKey());
  return useMutation<{ reservation: ReservationData }, BookingError, PortalReservationInput>({
    onSuccess: () => { requestKey.current = newRequestKey(); },
    // A repeat of a booking that was later cancelled can never succeed with
    // the old key, so the next attempt is a new booking.
    onError: ({ code }) => { if (code === 'booking_cancelled') requestKey.current = newRequestKey(); },
    mutationFn: async (input) => {
      const payload = normalizeReservationCreateInput(input, { requireRestaurantId: true });
      const res = await fetch(`${PORTAL_API}?action=reserve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...payload, deposit_quote_id: input.deposit_quote_id, request_key: requestKey.current }),
      });
      const data = await res.json();
      if (!data.success) {
        throw Object.assign(new Error(data.error || data.message || 'Could not complete reservation'), { code: data.code });
      }
      return data;
    },
  });
}
