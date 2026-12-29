/**
 * Unified Dashboard - Nordic Clean Design
 *
 * Layout:
 *   Header (title, date, controls)
 *   Metrics Row (4 metrics with border-bottom, gap-12)
 *   Reservations Table (upcoming)
 *   Grid 12 cols: Floor Plan (7) + Waitlist/Active (5)
 *   Additional widgets below
 *
 * All panels are extracted into standalone components.
 * Sidebar (DashboardLayout) is completely unchanged.
 */

import { useAuth } from '../contexts/AuthContext';
import { useState, useMemo, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useDocumentTitle } from '../hooks/useDocumentTitle';
import { useTranslation } from 'react-i18next';
import { useDashboardData } from '../hooks/useDashboardData';
import { useRealtimeDashboard } from '../hooks/useRealtimeSubscription';
import { useWaitlistEntries, countActiveWaitlist } from '../hooks/useWaitlistEntries';
import { useCompleteService } from '../hooks/useCompleteService';
import { usePlanInfo } from '../hooks/useSubscription';
import DashboardLayout from '../components/layout/DashboardLayout';
import TableLayoutPanel from '../components/dashboard/TableLayoutPanel';
import TableTimeline from '../components/dashboard/TableTimeline';
import { useServiceMode } from '../hooks/useServiceMode';
import { useLiveRoomLists } from '../hooks/useLiveRoomLists';
import ReservationsList from '../components/dashboard/ReservationsList';
import CancelledReservationDeposits from '../components/dashboard/CancelledReservationDeposits';
import NoShowReservationDeposits from '../components/dashboard/NoShowReservationDeposits';
import CustomerProfileDrawer from '../components/dashboard/CustomerProfileDrawer';
import ActivePartiesPanel from '../components/dashboard/ActivePartiesPanel';
import WaitlistPanel from '../components/host/WaitlistPanel';
import ManagerNotesPanel from '../components/dashboard/ManagerNotesPanel';
import StaffingForecastWidget from '../components/dashboard/StaffingForecastWidget';
import StripeConnectStatusBadge from '../components/dashboard/StripeConnectStatusBadge';
import StripeConnectNudgeBanner from '../components/dashboard/StripeConnectNudgeBanner';
import RevenueStatsWidget from '../components/dashboard/RevenueStatsWidget';
import RevenueByPartySizeWidget from '../components/dashboard/RevenueByPartySizeWidget';
import ProactiveCommsPanel from '../components/dashboard/ProactiveCommsPanel';
// FeedbackWidget removed — dead feature
import WalkInModal from '../components/host/WalkInModal';
import SeatPartyModal from '../components/host/SeatPartyModal';
import CheckInModal from '../components/host/CheckInModal';
import QuickInterventionModal from '../components/host/QuickInterventionModal';
import AddReservationModal from '../components/host/AddReservationModal';
import EditReservationModal from '../components/host/EditReservationModal';
import CancelReservationDialog from '../components/host/CancelReservationDialog';
import DepositRequestModal from '../components/dashboard/DepositRequestModal';
import type { UpcomingReservation, ActiveParty, SeatModalData } from '../types/host.types';
import { trackFirstReservationCreated } from '../lib/analytics';
import { useRevenueStats } from '../hooks/useRevenueStats';
import ThiingsIcon from '../components/common/ThiingsIcon';
import { LS_FIRST_RESERVATION_TRACKED, LS_LAUNCH_CHECKLIST_DONE } from '../config/localStorageKeys';
import LaunchChecklistModal from '../components/dashboard/LaunchChecklistModal';
import MountWhenNear from '../components/common/MountWhenNear';
import { getDashboardDateContext } from '../utils/dashboardReservationDays';

function maybeTrackFirstReservation() {
  if (!localStorage.getItem(LS_FIRST_RESERVATION_TRACKED)) {
    trackFirstReservationCreated();
    localStorage.setItem(LS_FIRST_RESERVATION_TRACKED, '1');
  }
}

export default function Dashboard() {
  const { t, i18n } = useTranslation();
  useDocumentTitle(t('pageTitles.dashboard'));
  const { role } = useAuth();
  const navigate = useNavigate();

  // Launch checklist: show after first subscription
  const [showLaunchChecklist, setShowLaunchChecklist] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('launch') === '1' && !localStorage.getItem(LS_LAUNCH_CHECKLIST_DONE);
  });

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('launch') === '1') {
      window.history.replaceState({}, '', window.location.pathname);
    }
  }, []);

  // ---- Modal state ----
  const [showWalkInModal, setShowWalkInModal] = useState(false);
  const [showSeatModal, setShowSeatModal] = useState(false);
  const [showCheckInModal, setShowCheckInModal] = useState(false);
  const [selectedParty, setSelectedParty] = useState<SeatModalData | null>(null);
  const [selectedReservation, setSelectedReservation] = useState<UpcomingReservation | null>(null);
  const [interventionReservation, setInterventionReservation] = useState<UpcomingReservation | null>(null);
  const [showAddReservation, setShowAddReservation] = useState(false);
  const [editReservation, setEditReservation] = useState<UpcomingReservation | null>(null);
  const [cancelReservation, setCancelReservation] = useState<UpcomingReservation | null>(null);
  // Phase AA.5: deposit-suggest chip → request modal.
  const [depositRequestReservation, setDepositRequestReservation] = useState<UpcomingReservation | null>(null);
  // O perfil do cliente na hora de sentar. O drawer, /api/guest-context e
  // /api/ltv já existiam e estavam ligados SÓ na DemoDashboard — o prospect
  // via na demo o que o restaurante pagante não tinha. Aqui, diferente da
  // demo, a sessão é autenticada, então as duas queries do drawer de fato
  // rodam e trazem memórias, preferências e churn real.
  const [selectedCustomer, setSelectedCustomer] = useState<UpcomingReservation | null>(null);
  const [showInsightsWidgets, setShowInsightsWidgets] = useState(false);

  // ---- Data fetching ----
  // Foreground polling remains reliable even when Realtime is unavailable.
  const { data: dashboardData, refetch, isLoading, isError } = useDashboardData();
  const waitlistQuery = useWaitlistEntries();

  // ---- Data extraction ----
  const tables = dashboardData?.data?.tables || [];
  const reservations: UpcomingReservation[] = dashboardData?.data?.upcoming_reservations || [];
  const activeParties: ActiveParty[] = dashboardData?.data?.active_parties || [];
  const restaurantSlug: string = dashboardData?.data?.slug || '';
  const restaurantId: string | undefined = dashboardData?.data?.restaurant_id;
  const restaurantTimezone: string | undefined = dashboardData?.data?.timezone;

  // Realtime accelerates refresh when the database publishes tenant-safe events.
  // The polling fallback above does not depend on this subscription.
  useRealtimeDashboard(restaurantId);

  // Reservation dates belong to the restaurant, even when its host is travelling.
  const { today, tomorrow, weekEnd, now, timeZone, hour: restaurantHour } = getDashboardDateContext(restaurantTimezone);
  // Day+2..Day+7 so a restaurant sees any booking made up to a week ahead.
  // Before: anything past tomorrow was invisible on the dashboard — caught
  // by an E2E that booked 2 days out and had the reservation vanish.
  const todayReservations = reservations.filter((r) => r.date === today);
  const tomorrowReservations = reservations.filter((r) => r.date === tomorrow);
  const weekReservations = reservations.filter((r) => r.date > tomorrow && r.date <= weekEnd);

  // The live room reads the restaurant's wall clock, like the days above.
  const liveRoom = useLiveRoomLists(tables, activeParties, reservations, timeZone);

  // Revenue stats (used by ReservationsList for per-reservation predictions).
  // No upcoming bookings, nothing to price: skip the call on load.
  const { data: revenueStats } = useRevenueStats({ enabled: reservations.length > 0 });
  const avgSpendPerCover = revenueStats?.avg_spend_per_cover;

  const occupiedTables = tables.filter((t: { status: string }) => t.status === 'Occupied').length;
  const totalTables = tables.length;
  const availableTables = tables.filter((t: { status: string }) => t.status === 'Available');
  // A table saved for a booking reads Reserved near its time and is kept
  // away from walk-ins. The booking it is saved for can still take it.
  const tablesForCheckIn = (reservation: UpcomingReservation | null) => {
    const own = new Set((reservation?.table_ids || []).map(String));
    return own.size === 0
      ? availableTables
      : tables.filter((t: { id: string; status: string }) => t.status === 'Available' || (t.status === 'Reserved' && own.has(t.id)));
  };

  // ---- Mutations ----
  const completeService = useCompleteService();

  // ---- Handlers ----
  const handleWalkInSuccess = (partyData: SeatModalData) => {
    maybeTrackFirstReservation();
    setSelectedParty(partyData);
    setShowWalkInModal(false);
    setShowSeatModal(true);
  };

  const handleCheckIn = (reservation: UpcomingReservation) => {
    setSelectedReservation(reservation);
    setShowCheckInModal(true);
  };

  const handleCheckInSuccess = (reservationData: SeatModalData) => {
    setSelectedReservation(reservationData as unknown as UpcomingReservation);
    setShowCheckInModal(false);
    setShowSeatModal(true);
  };

  const handleCompleteService = (party: ActiveParty, totalBill?: number) => {
    completeService.mutate({ serviceRecordId: party.service_id, totalBill });
  };

  const handleSeatFromWaitlist = (entry: { customer_name: string; customer_phone: string; party_size: number; special_requests?: string; id: string }) => {
    setSelectedParty({
      type: 'waitlist',
      customer_name: entry.customer_name,
      customer_phone: entry.customer_phone,
      party_size: entry.party_size,
      table_ids: [],
      special_requests: entry.special_requests,
      waitlist_entry_id: entry.id,
    });
    setShowSeatModal(true);
  };

  // ---- Modo Serviço (Palco à noite) ----
  const { isNight, toggle: toggleServiceMode } = useServiceMode();

  // ---- Subscription / trial ----
  const { isTrial, trialEnd, isActive, status: subStatus } = usePlanInfo();

  const trialDaysLeft = useMemo(() => {
    if (!isTrial || !trialEnd) return null;
    const end = new Date(trialEnd);
    const now = new Date();
    const diff = Math.ceil((end.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
    return Math.max(0, diff);
  }, [isTrial, trialEnd]);

  // ---- Date display ----
  const dateLocale = i18n.language === 'pt-BR' ? 'pt-BR' : i18n.language === 'es' ? 'es-ES' : 'en-US';
  const fullDateStr = now.toLocaleDateString(dateLocale, { timeZone, weekday: 'long', month: 'long', day: 'numeric' });

  // ---- Short date for header ----

  // ---- Computed metrics ----
  const waitlistCount = waitlistQuery.data && !waitlistQuery.data.plan_gated
    ? countActiveWaitlist(waitlistQuery.data.waitlist)
    : null;
  const guestsExpected = todayReservations.reduce((sum, r) => sum + (r.party_size || 0), 0);

  // ---- Progressive disclosure: detect if dashboard is mostly empty (new user) ----
  const hasReservations = todayReservations.length > 0 || tomorrowReservations.length > 0;
  const hasActiveParties = activeParties.length > 0;
  const isDashboardEmpty = !hasReservations && !hasActiveParties && waitlistCount === 0;
  // Unknown is not empty, and not full either. While the dashboard or the
  // waitlist is still loading, waitlistCount is null, so isDashboardEmpty was
  // false and the five lower widgets mounted and fired their calls, then
  // folded away a moment later (measured 2026-11-21: 5 of the 10 load calls).
  // A failed waitlist call counts as known, so the section never stays hidden.
  const emptinessKnown = !isLoading && (waitlistQuery.data !== undefined || Boolean(waitlistQuery.isError));

  // ---- Error state ----
  if (isError && !isLoading && !dashboardData) {
    return (
      <DashboardLayout>
        <div className="flex flex-col items-center justify-center min-h-[60vh] p-6">
          <div className="bg-red-50 border-2 border-red-200 rounded-2xl p-8 max-w-md text-center">
            <div className="w-16 h-16 bg-red-100 rounded-full flex items-center justify-center mx-auto mb-4">
              <ThiingsIcon name="alert-circle" pxSize={32} className="text-red-600" />
            </div>
            <h3 className="text-lg text-red-900 mb-2">{t('dashboard.errorTitle')}</h3>
            <p className="text-sm text-red-700 mb-4">{t('errors.serverError')}</p>
            <button
              onClick={() => refetch()}
              className="px-6 py-3 bg-red-600 hover:bg-red-700 text-white font-semibold rounded-xl transition-colors"
            >
              {t('common.retry')}
            </button>
          </div>
        </div>
      </DashboardLayout>
    );
  }

  return (
    <DashboardLayout>
      <div className={`dashboard page-frame min-h-screen${isNight ? ' service-mode' : ''}`}>
        <div className="max-w-[1240px]">

          {/* ---- Stripe Connect Adoption Nudge ---- */}
          <StripeConnectNudgeBanner />

          {/* ---- Payment Failure Banner ---- */}
          {subStatus === 'past_due' && (
            <div className="bg-red-50 border border-red-300 rounded-xl px-4 sm:px-5 py-3 sm:py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-3 mb-6 sm:mb-8">
              <p className="text-sm text-red-800 flex-1 min-w-0">
                <span className="font-semibold">{t('dashboard.paymentFailed', 'Payment failed')}</span>
                {' — '}
                {t('dashboard.paymentFailedHint', 'Please update your payment method to keep your subscription active.')}
              </p>
              <a
                href="/subscription/manage"
                className="text-sm font-semibold text-red-700 hover:text-red-900 bg-red-100 hover:bg-red-200 px-4 py-1.5 rounded-xl whitespace-nowrap transition-colors"
              >
                {t('dashboard.updatePayment', 'Update Payment')}
              </a>
            </div>
          )}

          {/* ---- Trial Banner ---- */}
          {/* The audit found the previous amber-on-amber strip read as a
              passive note rather than a time-bounded prompt. Promote the
              countdown into a glanceable widget: large day count + bold
              "Atualizar" pill, with urgency colours (burgundy when ≤2 days
              left, amber otherwise). The whole row remains a single banner —
              not a card — so it doesn't compete with the page header below. */}
          {isTrial && isActive && trialDaysLeft !== null && (() => {
            const urgent = trialDaysLeft <= 2;
            return (
              <div
                className={`rounded-xl px-4 sm:px-5 py-3 sm:py-3.5 flex items-center gap-3 mb-6 sm:mb-8 ${
                  urgent
                    ? 'bg-burgundy/5 border border-burgundy/30'
                    : 'bg-amber-50 border border-amber-200'
                }`}
                role="status"
                aria-live="polite"
              >
                {/* Countdown badge — the headline number */}
                <div
                  className={`flex-shrink-0 flex flex-col items-center justify-center w-14 h-14 rounded-lg ${
                    urgent ? 'bg-burgundy text-white' : 'bg-amber-100 text-amber-900'
                  }`}
                  aria-hidden="true"
                >
                  <span className="text-xl font-bold leading-none">{trialDaysLeft}</span>
                  <span className="text-[10px] uppercase tracking-wider mt-0.5 font-semibold">
                    {trialDaysLeft === 1
                      ? t('dashboard.trialDayUnit', 'dia')
                      : t('dashboard.trialDaysUnit', 'dias')}
                  </span>
                </div>
                <div className="flex-1 min-w-0">
                  <p className={`text-sm font-semibold ${urgent ? 'text-burgundy-dark' : 'text-amber-900'}`}>
                    {trialDaysLeft === 0
                      ? t('dashboard.trialExpiresToday')
                      : t('dashboard.trialHeadline', 'Teste Gratuito termina em breve')}
                  </p>
                  <p className={`text-xs mt-0.5 ${urgent ? 'text-burgundy/80' : 'text-amber-700'}`}>
                    {t('dashboard.trialUpgradeHint')}
                  </p>
                </div>
                <a
                  href="/subscription/manage"
                  className={`flex-shrink-0 inline-flex items-center px-4 py-2 rounded-lg text-sm font-semibold transition-colors ${
                    urgent
                      ? 'bg-burgundy hover:bg-burgundy-dark text-white'
                      : 'bg-amber-700 hover:bg-amber-800 text-white'
                  }`}
                >
                  {t('dashboard.viewPlans')}
                </a>
              </div>
            );
          })()}

          {/* ---- Header Section ---- */}
          <header className="flex flex-col sm:flex-row sm:justify-between sm:items-start mb-8 sm:mb-14 gap-3 sm:gap-4">
            <div>
              {/* Greeting line — Bom dia / boa tarde / boa noite. Audit found
                  the dashboard read as "task-oriented, no warmth" — a
                  hospitality product should at least say hello. Time-of-day
                  bucketed in 4-hour windows; matches typical Brazilian usage
                  (early morning still gets "Bom dia"). Drops the optional
                  first-name slot when the auth display name isn't set. */}
              <p className="text-sm text-muted-stone mb-0.5">
                {(() => {
                  const hour = restaurantHour;
                  const greetingKey = hour < 12
                    ? 'dashboard.greetingMorning'
                    : hour < 18
                      ? 'dashboard.greetingAfternoon'
                      : 'dashboard.greetingEvening';
                  const fallback = hour < 12 ? 'Bom dia' : hour < 18 ? 'Boa tarde' : 'Boa noite';
                  return `${t(greetingKey, fallback)} 👋`;
                })()}
              </p>
              <h1 className="font-serif text-3xl sm:text-4xl tracking-tight text-deep-charcoal">
                {t('dashboard.overview')}
              </h1>
              <div className="flex items-center gap-2 mt-1 flex-wrap">
                <p className="text-[12px] sm:text-[13px] text-muted-stone font-mono uppercase tracking-widest">
                  {fullDateStr}
                </p>
                <StripeConnectStatusBadge />
              </div>
            </div>
            <div className="flex items-center gap-2 sm:gap-3">
              {/* Modo Serviço — automático às 18h, toggle manual aqui. O selo
                  mostra POR QUE a tela escureceu; de dia é só o ícone de lua. */}
              <button
                type="button"
                onClick={toggleServiceMode}
                aria-pressed={isNight}
                aria-label={t('dashboard.serviceMode', 'Modo Serviço')}
                className={`inline-flex items-center gap-2 min-h-[36px] px-3 py-2 rounded-[100px] border text-[11px] font-mono uppercase tracking-[0.12em] transition-colors ${
                  isNight
                    ? 'border-white/20 text-white/70 hover:text-white'
                    : 'border-border-gray text-muted-stone hover:text-deep-charcoal hover:bg-soft-gray'
                }`}
              >
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
                  <path d="M21 13.2A8.5 8.5 0 0 1 10.8 3a8.5 8.5 0 1 0 10.2 10.2z" />
                </svg>
                {isNight && <span>{t('dashboard.serviceMode', 'Modo Serviço')}</span>}
              </button>
              <button
                onClick={() => navigate('/host-dashboard/reports')}
                className="px-3 sm:px-4 py-2 border border-border-gray rounded-lg text-[12px] sm:text-[13px] font-medium bg-transparent hover:bg-soft-gray transition-colors text-deep-charcoal"
              >
                {t('dashboard.reports', 'Reports')}
              </button>
              <button
                onClick={() => setShowWalkInModal(true)}
                className="hidden sm:inline-flex px-4 py-2 bg-burgundy hover:bg-burgundy-dark text-white border border-burgundy rounded-lg text-[13px] font-medium transition-colors"
              >
                {t('dashboard.addWalkIn')}
              </button>
            </div>
          </header>

          {/* ---- Metrics Row ---- */}
          {/* Liquid Glass v2: métricas SEM card — faixa direta no canvas,
              delimitada por fios de tinta, números em serif. */}
          {isLoading ? (
            <section className="grid grid-cols-2 sm:grid-cols-4 gap-6 sm:gap-12 border-y hairline py-7 sm:py-9 mb-10 sm:mb-16">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i}>
                  <div className="h-9 w-16 bg-border-gray rounded animate-pulse mb-3" />
                  <div className="h-3 w-20 bg-border-gray rounded animate-pulse" />
                </div>
              ))}
            </section>
          ) : (
            <section className="grid grid-cols-2 sm:grid-cols-4 gap-6 sm:gap-12 border-y hairline py-7 sm:py-9 mb-10 sm:mb-16">
              {/* Reservations */}
              <div>
                <p className="font-serif text-[30px] sm:text-[38px] leading-none text-deep-charcoal tabular-nums">{todayReservations.length}</p>
                <p className="text-[12px] uppercase tracking-[0.05em] text-muted-stone mt-3">
                  {t('dashboard.stats.reservations', 'Reservations')}
                </p>
              </div>
              {/* Guests Expected */}
              <div>
                <p className="font-serif text-[30px] sm:text-[38px] leading-none text-deep-charcoal tabular-nums">{guestsExpected}</p>
                <p className="text-[12px] uppercase tracking-[0.05em] text-muted-stone mt-3">
                  {t('dashboard.stats.guests', 'Guests')}
                </p>
              </div>
              {/* Capacity */}
              <div>
                <p className="font-serif text-[30px] sm:text-[38px] leading-none text-deep-charcoal tabular-nums">
                  {occupiedTables}/{totalTables}
                </p>
                <p className="text-[12px] uppercase tracking-[0.05em] text-muted-stone mt-3">
                  {t('dashboard.stats.capacity', 'Tables Available')}
                </p>
              </div>
              {/* Waitlist */}
              <div>
                <p className="font-serif text-[30px] sm:text-[38px] leading-none text-deep-charcoal tabular-nums">{waitlistCount ?? '—'}</p>
                <p className="text-[12px] uppercase tracking-[0.05em] text-muted-stone mt-3">
                  {t('waitlist.title', 'Waitlist')}
                </p>
              </div>
            </section>
          )}

          {/* ---- Welcome Guide for New Users ---- */}
          {isDashboardEmpty && !isLoading && (
            <div className={`rounded-xl border px-4 sm:px-6 py-4 sm:py-5 mb-8 sm:mb-12 ${isNight ? 'border-amber-400/25 bg-amber-400/[0.08]' : 'bg-[#FFF7ED] border-amber-200'}`}>
              <h3 className={`text-sm mb-1 ${isNight ? 'text-amber-200' : 'text-amber-900'}`}>
                {t('dashboard.welcomeGuide.title', 'Your dashboard is ready!')}
              </h3>
              <p className={`text-sm ${isNight ? 'text-amber-100/70' : 'text-amber-800'}`}>
                {t('dashboard.welcomeGuide.description', 'Reservations, waitlist, and activity will appear here as your restaurant starts receiving guests. Add a walk-in or create a reservation to get started.')}
              </p>
            </div>
          )}

          {/* ---- Reservations Section ----
              Above the dining room since 2026-11-21 (audit of 16/11): during
              service the next arrivals are what the host looks for first; the
              floor plan used to push them two screens down. */}
          <section className="mb-12 sm:mb-20">
            <ReservationsList
              refreshMode="periodic"
              todayReservations={todayReservations}
              tomorrowReservations={tomorrowReservations}
              weekReservations={weekReservations}
              onCheckIn={handleCheckIn}
              onIntervention={(r) => setInterventionReservation(r)}
              onAdd={() => setShowAddReservation(true)}
              onEdit={(r) => setEditReservation(r)}
              onCancel={(r) => setCancelReservation(r)}
              onRequestDeposit={(r) => setDepositRequestReservation(r)}
              canReleaseDeposit={role === 'owner' || role === 'manager'}
              onDepositAction={() => { void refetch(); }}
              onCustomerClick={(r) => setSelectedCustomer(r)}
              avgSpendPerCover={avgSpendPerCover}
              byPartySize={revenueStats?.by_party_size}
              isLoading={isLoading}
              language={i18n.language === 'es' ? 'es' : 'en'}
              tables={tables}
            />
            <NoShowReservationDeposits
              deposits={dashboardData?.data?.no_show_reservation_deposits}
              onDepositAction={() => { void refetch(); }}
            />
            <CancelledReservationDeposits
              deposits={dashboardData?.data?.cancelled_reservation_deposits}
              onDepositAction={() => { void refetch(); }}
            />
          </section>

          {/* ---- O Palco: a planta do salão é a estrela da página ----
              Redesign 2026-08-24 (candidato "Palco + Modo Serviço" do canvas):
              o salão sobe para logo abaixo das métricas, em largura total,
              como único objeto de vidro da página. Mesas ilustradas (pratos =
              convidados sentados); à noite as ocupadas brilham. */}
          <section className="glass-panel mb-8 sm:mb-10">
            <TableLayoutPanel
              refreshMode="periodic"
              tables={tables}
              activeParties={activeParties}
              onRefresh={refetch}
              isLoading={isLoading}
              night={isNight}
              live={{
                ...liveRoom,
                timeZone,
                // A suggested table is the room's idea, not the host's: check-in
                // starts from the booking as the server sent it.
                onCheckIn: (b) => handleCheckIn(reservations.find((r) => r.reservation_id === b.reservation_id) ?? b),
                onComplete: (party) => handleCompleteService(party),
              }}
            />
          </section>

          {/* ---- A régua: essa mesa libera a tempo? ---- */}
          <div className="mb-12 sm:mb-20">
            <TableTimeline
              tables={tables}
              // Parties with their tables as ids: the server names them by number,
              // and the timeline matches rows by id.
              activeParties={liveRoom.parties}
              todayReservations={todayReservations}
              night={isNight}
            />
          </div>

          {/* ---- Fila + Na casa agora — listas no canvas, sem cards ---- */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 sm:gap-8">
            <section className="border-t hairline pt-2">
              <WaitlistPanel onSeatNow={handleSeatFromWaitlist} timeZone={restaurantTimezone} />
            </section>

            <section className="border-t hairline pt-2">
              <ActivePartiesPanel
                parties={activeParties}
                onCompleteService={handleCompleteService}
                isLoading={isLoading}
              />
            </section>
          </div>

          <div className="mt-10 sm:mt-16 mb-8 sm:mb-12" />

          {/* ---- Additional Widgets (progressive disclosure for new users) ---- */}
          {!emptinessKnown && !showInsightsWidgets ? null : isDashboardEmpty && !showInsightsWidgets ? (
            <div className="text-center py-6">
              <button
                type="button"
                onClick={() => setShowInsightsWidgets(true)}
                className="text-sm text-muted-stone hover:text-deep-charcoal transition-colors inline-flex items-center gap-2"
              >
                <ThiingsIcon name="chevron-down" pxSize={14} />
                {t('dashboard.showInsights', 'Show analytics & insights')}
              </button>
            </div>
          ) : (
            // Below the fold: each widget fetches its own data, so they mount
            // only when the host scrolls near them.
            <MountWhenNear>
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 sm:gap-8">
                <ManagerNotesPanel />
                <RevenueByPartySizeWidget />
              </div>
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 sm:gap-8 mt-6 sm:mt-8">
                <StaffingForecastWidget />
                <RevenueStatsWidget />
              </div>
              <div className="mt-6 sm:mt-8">
                <ProactiveCommsPanel />
              </div>
            </MountWhenNear>
          )}

        </div>

        {/* ---- FAB: Add Walk-in ---- */}
        <button
          onClick={() => setShowWalkInModal(true)}
          aria-label={t('dashboard.addWalkIn', 'Add walk-in')}
          className="fixed bottom-24 sm:bottom-6 right-4 sm:right-6 z-50 w-14 h-14 bg-burgundy hover:bg-burgundy-dark active:scale-95 text-white rounded-full shadow-xl shadow-black/20 transition-all duration-200 flex items-center justify-center"
        >
          <ThiingsIcon name="plus" pxSize={24} />
        </button>

      </div>

      {/* ---- Modals ---- */}
      {showWalkInModal && (
        <WalkInModal
          isOpen={showWalkInModal}
          onClose={() => setShowWalkInModal(false)}
          onSuccess={handleWalkInSuccess}
          availableTables={availableTables}
        />
      )}

      {showCheckInModal && selectedReservation && (
        <CheckInModal
          isOpen={showCheckInModal}
          reservation={selectedReservation}
          onClose={() => {
            setShowCheckInModal(false);
            setSelectedReservation(null);
          }}
          onSuccess={handleCheckInSuccess}
          availableTables={tablesForCheckIn(selectedReservation)}
        />
      )}

      {showSeatModal && (selectedParty || selectedReservation) && (
        <SeatPartyModal
          isOpen={showSeatModal}
          data={(selectedParty || selectedReservation) as SeatModalData | null}
          onClose={() => {
            setShowSeatModal(false);
            setSelectedParty(null);
            setSelectedReservation(null);
            refetch();
          }}
        />
      )}

      {interventionReservation && (
        <QuickInterventionModal
          reservation={interventionReservation}
          isOpen={!!interventionReservation}
          onClose={() => setInterventionReservation(null)}
          onSuccess={() => {
            setInterventionReservation(null);
            refetch();
          }}
          language={i18n.language === 'es' ? 'es' : 'en'}
        />
      )}

      {showAddReservation && (
        <AddReservationModal
          isOpen={showAddReservation}
          onClose={() => setShowAddReservation(false)}
        />
      )}

      {editReservation && (
        <EditReservationModal
          isOpen={!!editReservation}
          reservation={editReservation}
          onClose={() => setEditReservation(null)}
        />
      )}

      {cancelReservation && (
        <CancelReservationDialog
          isOpen={!!cancelReservation}
          reservation={cancelReservation}
          onClose={() => setCancelReservation(null)}
        />
      )}

      <DepositRequestModal
        open={!!depositRequestReservation}
        reservation={depositRequestReservation}
        onClose={() => setDepositRequestReservation(null)}
        onLinkGenerated={() => refetch()}
      />

      <CustomerProfileDrawer
        reservation={selectedCustomer}
        onClose={() => setSelectedCustomer(null)}
      />

      {showLaunchChecklist && (
        <LaunchChecklistModal
          bookingSlug={restaurantSlug}
          onDismiss={() => setShowLaunchChecklist(false)}
        />
      )}

    </DashboardLayout>
  );
}
