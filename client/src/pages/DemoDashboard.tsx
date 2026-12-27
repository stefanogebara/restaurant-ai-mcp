import { useState, useMemo, useRef, useEffect } from 'react';
import { Link, useSearchParams, useParams, useLocation } from 'react-router-dom';
import { motion } from 'framer-motion';
import { useQueryClient } from '@tanstack/react-query';
import DemoSlideIn from '../landing/components/DemoSlideIn';
import DemoSidebar from '../components/demo/DemoSidebar';
import LiveRoom from '../components/live-room/LiveRoom';
import DemoWhatsAppSim, { type DemoChatBooking } from '../components/demo/DemoWhatsAppSim';
import ConversaPrimeiro from '../components/demo/ConversaPrimeiro';
import CapturaPosAha from '../components/demo/CapturaPosAha';
import TesteAgora from '../components/demo/TesteAgora';
import GuiaOlimpia from '../components/demo/GuiaOlimpia';
import QuemFicaComEla from '../components/demo/QuemFicaComEla';
import TesteTerminou, { ParteFechada } from '../components/demo/TesteTerminou';
import TestarNoMeuWhatsApp from '../components/demo/TestarNoMeuWhatsApp';
import DemoAnalyticsPanel from '../components/demo/DemoAnalyticsPanel';
import DemoRestaurantInfoCard from '../components/demo/DemoRestaurantInfoCard';
import RealRestaurantCard, { type ScrapedRestaurantData } from '../components/demo/RealRestaurantCard';
import AIKnowsCard from '../components/demo/AIKnowsCard';
import ThiingsIcon from '../components/common/ThiingsIcon';
import StatsBar from '../components/dashboard/StatsBar';
import ReservationsList from '../components/dashboard/ReservationsList';
import ActivePartiesPanel from '../components/dashboard/ActivePartiesPanel';
import DemoWaitlistPanel from '../components/demo/DemoWaitlistPanel';
import DemoAIInsightsBar from '../components/demo/DemoAIInsightsBar';
import CustomerProfileDrawer from '../components/dashboard/CustomerProfileDrawer';
import { useDemoState } from '../hooks/useDemoState';
import { useDemoLocale } from '../hooks/useDemoLocale';
import { useDemoLiveRoom } from '../hooks/useDemoLiveRoom';
import { useDemoSession } from '../hooks/useDemoSession';
import { useExitIntent } from '../hooks/useExitIntent';
import { DEMO_PRESETS } from '../data/demoPresets';
import { trackDemoFunnel } from '../lib/analytics';
import { WHATSAPP_DOOR_ID } from '../lib/testWhatsApp';
import { LS_PENDING_DEMO_TOKEN } from '../config/localStorageKeys';
import type { UpcomingReservation, ActiveParty } from '../types/host.types';

// Map DB table rows to the shape useDemoState expects
function mapApiTables(apiTables: Array<{ id: string; table_number: number; capacity: number; status: string; location: string }>) {
  return apiTables.map(t => ({
    id: t.id,
    table_number: String(t.table_number),
    capacity: t.capacity,
    status: (t.status === 'occupied' ? 'Occupied' : t.status === 'reserved' ? 'Reserved' : 'Available') as 'Available' | 'Occupied' | 'Reserved',
    location: t.location ? t.location.charAt(0).toUpperCase() + t.location.slice(1) : 'Indoor',
  }));
}

/**
 * Rótulo do tipo de restaurante.
 *
 * Este mapa estava meio traduzido: 'Italiana', 'Japonesa' e 'Mexicana' em
 * português, mas 'Fine Dining', 'Casual Dining', 'Fast Casual' e 'Steakhouse'
 * em inglês. Resultado visto em produção (27/jul/2026): o painel do Mocotó
 * abria com "Mocotó Bar e Restaurante — Casual Dining · São Paulo", em inglês,
 * na primeira linha que o dono lê depois de criar o demo.
 */
const CUISINE_DISPLAY: Record<string, string> = {
  fine_dining: 'Alta gastronomia', casual_dining: 'Restaurante casual',
  fast_casual: 'Casual rápido', cafe: 'Café', bar: 'Bar',
  steakhouse: 'Churrascaria', italian: 'Italiana',
  japanese: 'Japonesa', mexican: 'Mexicana', other: 'Restaurante',
};

export default function DemoDashboard() {
  const [searchParams] = useSearchParams();
  const { token: pathToken } = useParams<{ token?: string }>();
  const location = useLocation();
  // Real Google Places data — first checked from router state (fastest, set
  // when arriving from /demo/setup) then falls back to the persisted JSONB
  // column returned by the session API. This means the wow card survives
  // page refreshes and deep-links from email.
  const stateScrapedData = (location.state as { scraped_data?: ScrapedRestaurantData } | null)?.scraped_data ?? null;
  const presetKey = searchParams.get('preset') || undefined;
  const demoToken = searchParams.get('token') || pathToken || undefined;
  const isEmbed = searchParams.get('embed') === 'true';

  // EVERY conversion CTA on this page must use this pair. A bare `/login`
  // drops the demo token, so Login.tsx never stashes it and Onboarding.tsx
  // silently loses the prefill (hours / phone / website / cuisine) after the
  // Google OAuth round-trip. The exit popup and footer CTA shipped with bare
  // `/login` for weeks while only the wow card carried the token.
  const conversionHref = demoToken
    ? `/login?from=demo&token=${encodeURIComponent(demoToken)}`
    : '/login';
  // Defense in depth: write the token straight to localStorage so even if a
  // future routing change strips the query params (open-redirect guard, OAuth
  // provider rewrite, adblock, someone middle-clicking the link...), the
  // prefill still fires. Login.tsx overwrites this when it sees a fresh token.
  const stashDemoToken = () => {
    if (demoToken) {
      try { localStorage.setItem(LS_PENDING_DEMO_TOKEN, demoToken); } catch { /* private mode */ }
    }
  };

  // Fetch personalized demo from API when token is present
  const { data: tokenSession, isLoading: tokenLoading, isError: tokenError } = useDemoSession(demoToken, { watchTestPhone: true });
  const queryClient = useQueryClient();
  // O chat gravou uma reserva (ou o demo venceu): busca a sessão de novo. A lista
  // mostra a linha gravada, com a etiqueta "teste", sem recarregar a página; um
  // demo que venceu mostra as portas fechadas e "Ficar com ela".
  const refreshDemo = () => {
    void queryClient.invalidateQueries({ queryKey: ['demo-session', demoToken] });
  };

  // Composite resolver. Three sources of truth in order of freshness:
  //   1. Router state — set by /demo/setup → /demo/<token> navigate.
  //      Contains raw Google Places scrape ONLY (menu + insights are added
  //      later by the LLM enrichment running inline in /api/demo/create).
  //   2. DB-persisted scraped_data from the session API — includes the
  //      enrichment fields (menu, insights, enriched_at, ai_voice_notes...).
  //   3. null — the wow card hides entirely.
  //
  // The previous resolver picked state-OR-db (state always wins when present)
  // which meant the AIKnowsCard never rendered on the post-create landing:
  // state had the base scrape but no enrichment, so the menu/insights props
  // came through undefined and the card returned null. We now MERGE — state
  // is the base, DB's enrichment fields layer on top when present.
  const dbScrapedData = tokenSession?.restaurant?.scraped_data ?? null;
  const realScrapedData = stateScrapedData
    ? {
        ...stateScrapedData,
        // Pull enrichment from DB if it exists, regardless of whether the
        // state version had it. This is safe because DB enrichment only
        // ever ADDS info; the base Google Places fields are identical.
        ...(dbScrapedData?.menu       ? { menu: dbScrapedData.menu }       : {}),
        ...(dbScrapedData?.insights   ? { insights: dbScrapedData.insights } : {}),
        ...(dbScrapedData?.enriched_at ? { enriched_at: dbScrapedData.enriched_at } : {}),
      }
    : dbScrapedData;

  // Build override data from API response
  const overrideData = useMemo(() => {
    if (!tokenSession) return undefined;
    return {
      tables: tokenSession.tables ? mapApiTables(tokenSession.tables as never[]) : undefined,
      reservations: tokenSession.reservations || undefined,
      isTokenDemo: true,
    };
  }, [tokenSession]);

  const demo = useDemoState(presetKey, overrideData);
  const { t, dateLocale, lang, setLang, showLangPopup, dismissPopup } = useDemoLocale();
  // The live room: the demo's lists in the shape the product's room reads.
  const liveRoom = useDemoLiveRoom(demo.tables, demo.activeParties, demo.todayReservations);
  const presetInfo = presetKey ? DEMO_PRESETS[presetKey]?.info : undefined;

  // Override restaurant identity when using token-based demo
  const restaurantName = tokenSession?.restaurant?.restaurant_name || t.restaurantName;
  const cuisineLabel = tokenSession?.restaurant?.restaurant_type
    ? (CUISINE_DISPLAY[tokenSession.restaurant.restaurant_type] || tokenSession.restaurant.restaurant_type)
    : t.cuisine;
  const neighborhoodLabel = tokenSession?.restaurant?.city || t.neighborhood;

  const expired = tokenSession?.expired === true;
  const refused = tokenSession?.keep?.allowed === false;
  const hasTrackedInteraction = useRef(false);

  const [showWalkInModal, setShowWalkInModal] = useState(false);
  const [activeView, setActiveView] = useState<'dashboard' | 'tables' | 'whatsapp' | 'manager-ai' | 'analytics'>('dashboard');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(isEmbed);
  const [selectedCustomer, setSelectedCustomer] = useState<UpcomingReservation | null>(null);
  const { showPopup: showExitPopup, dismiss: dismissExitPopup } = useExitIntent();

  // ---- Ato 1: conversa como primeiro contato (Demo em Conversa, F2) ----
  // Uma vez por token, por sessão, o painel abre COBERTO pela conversa com a
  // recepcionista IA. Só demos por token (a IA real precisa do restaurant_id
  // do banco) e nunca no embed da landing.
  const conversaKey = demoToken ? `seatable-conversa-vista:${demoToken}` : null;
  const [showConversa, setShowConversa] = useState(false);
  const [callActive, setCallActive] = useState(false);
  const [chatBooking, setChatBooking] = useState<DemoChatBooking | null>(null);

  // From the sign-up, a lead comes to confirm the phone: no chat over that door.
  const [toWhatsAppDoor] = useState(location.hash === `#${WHATSAPP_DOOR_ID}`);
  useEffect(() => {
    if (toWhatsAppDoor || !conversaKey || isEmbed || expired || !tokenSession?.restaurant?.id) return;
    let vista: string | null = null;
    try { vista = sessionStorage.getItem(conversaKey); } catch { /* private mode */ }
    if (!vista) {
      setShowConversa(true);
      trackDemoFunnel({ step: 'demo_chat_opened', preset: presetKey });
    }
  }, [toWhatsAppDoor, conversaKey, isEmbed, expired, tokenSession?.restaurant?.id, presetKey]);

  // ---- Olímpia: o passeio roteirizado, oferecido uma vez por token ----
  // Aparece quando a conversa de abertura termina, como um convite pequeno
  // no pé da tela. Nunca cobre a conversa, uma ligação ou outra aba do painel.
  const guiaKey = demoToken ? `seatable-guia-vista:${demoToken}` : null;
  const [showGuia, setShowGuia] = useState(false);
  const offerGuia = () => {
    if (!guiaKey || isEmbed || expired) return;
    try {
      if (sessionStorage.getItem(guiaKey)) return;
      sessionStorage.setItem(guiaKey, '1');
    } catch { /* private mode: oferece mesmo assim, uma vez por carga */ }
    setActiveView('dashboard');
    setShowGuia(true);
  };

  // Quando o dono assume (reabre a conversa, liga, troca de aba), ela sai de vez.
  // É o melhor fim do passeio, então fica registrado: sem o evento, ele seria
  // igual a uma aba fechada.
  useEffect(() => {
    if (!showGuia || !(showConversa || callActive || activeView !== 'dashboard')) return;
    setShowGuia(false);
    trackDemoFunnel({ step: 'guide_acted', preset: presetKey });
  }, [showGuia, showConversa, callActive, activeView, presetKey]);

  const handleConversaDone = (booking: DemoChatBooking | null) => {
    // The chat door reopens the conversation: the panel is only "revealed" once.
    let reopened = false;
    try {
      if (conversaKey) {
        reopened = sessionStorage.getItem(conversaKey) === '1';
        sessionStorage.setItem(conversaKey, '1');
      }
    } catch { /* private mode */ }
    setShowConversa(false);
    if (booking) {
      // O payoff: a reserva que a IA acabou de fechar entra no estado local
      // (badge WhatsApp na lista) E ganha um card de destaque acima da lista
      // — visível mesmo quando a data reservada cai fora das abas Hoje/Amanhã.
      // Chat por token grava a reserva de verdade e o painel a busca de novo;
      // a linha local só entra se a busca ainda não trouxe a gravada.
      const jaNoPainel = booking.reservation_id
        && demo.reservations.some((r) => r.reservation_id === booking.reservation_id);
      if (!jaNoPainel) demo.addChatReservation(booking);
      setChatBooking(booking);
      trackDemoFunnel({ step: 'demo_chat_booking_confirmed', preset: presetKey });
    }
    if (!reopened) {
      trackDemoFunnel({ step: 'demo_dashboard_revealed', preset: presetKey });
      offerGuia();
    }
  };

  // The booking card points to the WhatsApp door instead of repeating its form.
  const goToWhatsAppDoor = () => {
    const door = document.getElementById(WHATSAPP_DOOR_ID);
    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    door?.scrollIntoView({ behavior: still ? 'auto' : 'smooth', block: 'center' });
    // The phone field; once a message was sent, "Usar outro número" is there instead.
    door?.querySelector<HTMLElement>('input, button')?.focus({ preventScroll: true });
  };
  useEffect(() => {
    if (toWhatsAppDoor && tokenSession?.restaurant?.id) goToWhatsAppDoor();
  }, [toWhatsAppDoor, tokenSession?.restaurant?.id]);

  // Walk-in form state
  const [walkInForm, setWalkInForm] = useState({
    customer_name: '',
    customer_phone: '',
    party_size: '',
  });

  const dayName = new Date().toLocaleDateString(dateLocale, { weekday: 'long' });
  const dateStr = new Date().toLocaleDateString(dateLocale, { day: 'numeric', month: 'short' });

  // ---- Handlers ----
  const handleCancelReservation = (reservation: UpcomingReservation) => {
    demo.cancelReservation(reservation.reservation_id);
  };

  const handleCheckIn = (reservation: UpcomingReservation) => {
    // The room already shows this guest at a table: seat them there, so the
    // list and the room agree. Without one, the first free table that fits.
    const planned = liveRoom.bookings.find((b) => b.reservation_id === reservation.reservation_id)?.table_ids ?? [];
    const available =
      demo.tables.find((tbl) => planned.includes(tbl.id) && tbl.status !== 'Occupied') ??
      demo.tables.find((tbl) => tbl.status === 'Available' && tbl.capacity >= reservation.party_size);
    if (available) {
      demo.seatParty({
        customer_name: reservation.customer_name,
        party_size: reservation.party_size,
        tableId: available.id,
        reservationId: reservation.reservation_id,
      });
    } else {
      demo.checkIn(reservation.reservation_id);
    }
  };

  const handleCompleteService = (party: ActiveParty, billAmount?: number) => {
    demo.completeService(party.service_id, billAmount);
  };

  const handleSeatFromWaitlist = (waitlistId: string) => {
    demo.seatFromWaitlist(waitlistId);
  };

  const handleWalkInSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const success = demo.addWalkIn({
      customer_name: walkInForm.customer_name,
      customer_phone: walkInForm.customer_phone,
      party_size: parseInt(walkInForm.party_size) || 2,
    });
    if (success) {
      setWalkInForm({ customer_name: '', customer_phone: '', party_size: '' });
      setShowWalkInModal(false);
    }
  };

  return (
    <div className="min-h-screen">
      <DemoSidebar
        lang={lang}
        conversionHref={conversionHref}
        onConversionClick={() => {
          trackDemoFunnel({ step: 'signup_started', preset: presetKey });
          stashDemoToken();
        }}
        activeView={activeView}
        onNavigate={(v) => {
          setActiveView(v as typeof activeView);
          if (!hasTrackedInteraction.current) {
            hasTrackedInteraction.current = true;
            trackDemoFunnel({ step: 'demo_interacted', preset: presetKey });
          }
        }}
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed(c => !c)}
      />

      {/* Language Popup */}
      {!isEmbed && showLangPopup && (
        <div className="fixed inset-0 bg-black/40 backdrop-blur-sm flex items-center justify-center z-[60] p-4">
          <div className="glass-modal p-6 max-w-sm w-full text-center animate-in fade-in zoom-in-95 duration-200">
            <div className="w-12 h-12 rounded-2xl bg-burgundy/10 flex items-center justify-center mx-auto mb-4">
              <ThiingsIcon name="globe" pxSize={24} className="text-burgundy" />
            </div>
            <h3 className="text-lg text-deep-charcoal mb-1">
              {t.langPopupTitle}
            </h3>
            <p className="text-sm text-stone-gray mb-5">
              {t.langPopupDesc}
            </p>
            <div className="flex flex-col gap-2.5">
              <button
                type="button"
                onClick={() => setLang('en')}
                className="w-full px-4 py-3 bg-burgundy hover:bg-burgundy-dark text-white font-semibold rounded-xl transition-colors text-sm"
              >
                {t.langSwitchYes}
              </button>
              <button
                type="button"
                onClick={dismissPopup}
                className="w-full px-4 py-3 border border-border-gray text-stone-gray font-medium rounded-xl hover:bg-soft-gray transition-colors text-sm"
              >
                {t.langKeepEn}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Demo Banner — hidden in embed mode */}
      {!isEmbed && (
        <div className={`bg-stone-gray text-white ${sidebarCollapsed ? 'lg:ml-20' : 'lg:ml-[244px]'} transition-all duration-300`}>
          <div className="max-w-7xl mx-auto pl-16 pr-4 sm:px-6 md:px-8 py-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0 flex items-center gap-3">
              <div className="hidden sm:flex w-6 h-6 rounded-full bg-white/20 items-center justify-center">
                <ThiingsIcon name="sparkles" pxSize={12} className="text-white" />
              </div>
              <p className="text-xs sm:text-sm leading-relaxed font-medium">
                <span className="sm:hidden">{t.bannerMobile}</span>
                <span className="hidden sm:inline">{t.banner}</span>
                {/* Urgência honesta (F3): daysLeft vem da API de sessão e
                    nunca foi mostrado — o DemoBanner que faria isso era dead
                    code. O CTA carrega o token (prefill do onboarding). */}
                {typeof tokenSession?.daysLeft === 'number' && tokenSession.daysLeft > 0 && (
                  <span className="block sm:inline text-white/80">
                    <span className="hidden sm:inline">{' · '}</span>{tokenSession.daysLeft} {t.daysLeftSuffix}
                    {!refused && (
                      <>
                        {' · '}
                        <Link to={conversionHref} onClick={stashDemoToken} data-guia="ficar" className="underline underline-offset-2 hover:text-white py-[13px] sm:py-0">
                          {t.keepData}
                        </Link>
                      </>
                    )}
                  </span>
                )}
              </p>
            </div>
            <div className="flex items-center justify-end gap-4 sm:gap-3">
              <button
                type="button"
                onClick={() => setLang(lang === 'en' ? 'es' : lang === 'es' ? 'pt-BR' : 'en')}
                className="text-xs font-medium text-white/70 hover:text-white transition-colors flex items-center gap-1.5 min-h-[40px] min-w-[40px] justify-center sm:min-h-0 sm:min-w-0"
                aria-label={t.toggleLanguage}
              >
                <ThiingsIcon name="globe" pxSize={12} className="text-white/70" />
                {lang === 'en' ? 'EN' : lang === 'es' ? 'ES' : 'PT'}
              </button>
              <Link
                to="/"
                className="whitespace-nowrap text-xs font-semibold text-white/80 hover:text-white underline underline-offset-2 transition-colors inline-flex items-center min-h-[40px] sm:min-h-0"
              >
                {t.backToHome}
              </Link>
            </div>
          </div>
        </div>
      )}

      {/* Loading state for token-based demos */}
      {demoToken && tokenLoading && (
        <div className="flex items-center justify-center h-[60vh]">
          <div className="text-center space-y-3">
            <div className="w-8 h-8 border-2 border-burgundy border-t-transparent rounded-full animate-spin mx-auto" />
            <p className="text-warm-stone text-sm">{t.loadingDemo}</p>
          </div>
        </div>
      )}

      {/* Unknown demo token (an expired one loads) — the previous version silently fell back
          to the default preset, so a user with a broken link saw a generic
          demo and never knew their personalised one had failed to load. */}
      {demoToken && tokenError && !tokenLoading && !tokenSession && (
        <div className={`${sidebarCollapsed ? 'lg:ml-20' : 'lg:ml-[244px]'} px-4 sm:px-8 pt-4 transition-all duration-300`}>
          <div className="max-w-7xl mx-auto bg-amber-50 border border-amber-200 rounded-xl px-5 py-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <div>
              <p className="text-sm font-semibold text-amber-900">{t.tokenErrorTitle}</p>
              <p className="text-xs text-amber-800 mt-0.5">{t.tokenErrorBody}</p>
            </div>
            <Link
              to="/demo/setup"
              className="px-4 py-2 bg-burgundy hover:bg-burgundy-dark text-white text-sm font-semibold rounded-lg transition-colors whitespace-nowrap"
            >
              {t.createNewDemo}
            </Link>
          </div>
        </div>
      )}

      {/* Page content */}
      <div className={`max-w-7xl mx-auto px-4 sm:px-8 py-8 pb-24 sm:pb-8 space-y-8 ${sidebarCollapsed ? 'lg:ml-20' : 'lg:ml-[244px]'} transition-all duration-300 ${demoToken && tokenLoading ? 'hidden' : ''}`}>
        {expired && tokenSession && (
          <TesteTerminou
            lang={lang}
            reservations={tokenSession.reservations ?? []}
            keepHref={tokenSession.keep?.allowed === false ? null : conversionHref}
            onKeep={() => {
              trackDemoFunnel({ step: 'signup_started', preset: presetKey });
              stashDemoToken();
            }}
          />
        )}

        {/* The three doors of the test. Outside the views, so a call survives a change of view.
            Shown on the dashboard only (24/12): on the other views it pushed the view's own
            content to y=319 on a laptop and past the first screen on a phone. It stays
            mounted, and stays visible while a call is on, so the caller can still hang up. */}
        {tokenSession?.restaurant?.id && (
          <div data-guia="portas" className={activeView === 'dashboard' || callActive ? undefined : 'hidden'}>
            <TesteAgora
              demoToken={demoToken}
              restaurantId={tokenSession.restaurant.id}
              restaurantName={restaurantName}
              lang={lang}
              closed={expired}
              onOpenChat={() => setShowConversa(true)}
              onCallActiveChange={setCallActive}
            />
          </div>
        )}

        {/* A preview made for a lead: only that lead may keep it. */}
        {tokenSession?.keep?.allowed === false && (
          <QuemFicaComEla
            reason={tokenSession.keep.reason}
            name={tokenSession.restaurant.restaurant_name}
            city={tokenSession.restaurant.city}
            country={tokenSession.restaurant.country}
            scrapedData={tokenSession.restaurant.scraped_data}
            lang={lang}
            expired={expired}
            onGoToDoor={goToWhatsAppDoor}
          />
        )}

        {/* View: Tables Grid */}
        {activeView === 'tables' && (
          <>
            <div className="flex justify-end sm:hidden">
              <button
                type="button"
                onClick={() => setShowWalkInModal(true)}
                className="flex items-center gap-2 px-5 py-2.5 bg-burgundy hover:bg-burgundy-dark text-white rounded-full text-sm font-semibold transition-colors"
              >
                <ThiingsIcon name="plus" pxSize={14} />
                {t.addWalkIn}
              </button>
            </div>
            <LiveRoom
              tables={liveRoom.tables}
              parties={liveRoom.parties}
              bookings={liveRoom.bookings}
              onCheckIn={handleCheckIn}
              onComplete={handleCompleteService}
            />
          </>
        )}

        {/* View: WhatsApp Simulator */}
        {activeView === 'whatsapp' && expired && <ParteFechada lang={lang} part="whatsapp" />}
        {activeView === 'whatsapp' && !expired && (
          <DemoWhatsAppSim
            restaurantName={restaurantName}
            lang={lang}
            restaurantId={tokenSession?.restaurant?.id}
            presetKey={presetKey}
            demoToken={demoToken}
            onRefreshDemo={refreshDemo}
          />
        )}

        {/* View: Manager AI — full-page chat */}
        {activeView === 'manager-ai' && expired && <ParteFechada lang={lang} part="manager" />}
        {activeView === 'manager-ai' && !expired && (
          <div className="space-y-4">
            <div>
              <h1 className="font-serif text-[22px] text-stone-900 tracking-tight">{restaurantName}</h1>
              <p className="text-stone-500 text-[13px] mt-0.5">
                {lang === 'es' ? 'IA del Gerente' : lang === 'pt-BR' ? 'IA do Gerente' : 'Manager AI'}
              </p>
            </div>
            <DemoAIInsightsBar
              tall
              restaurantName={restaurantName}
              restaurantId={tokenSession?.restaurant?.id}
              occupiedTables={demo.stats.occupiedTables}
              totalTables={demo.stats.totalTables}
              reservationsToday={demo.stats.reservationsToday}
              waitlistCount={demo.stats.waitlistCount}
              totalGuests={demo.stats.totalGuests}
              completedCount={demo.stats.completedCount}
              totalRevenue={demo.stats.totalRevenue}
              lang={lang}
              presetKey={presetKey}
            />
          </div>
        )}

        {/* View: Analytics */}
        {activeView === 'analytics' && (
          <DemoAnalyticsPanel
            restaurantName={restaurantName}
            lang={lang}
            presetKey={presetKey}
          />
        )}

        {/* View: Dashboard (default) */}
        {activeView !== 'tables' && activeView !== 'whatsapp' && activeView !== 'manager-ai' && activeView !== 'analytics' && (<>
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-1">
          <div>
            <div className="flex items-baseline gap-2">
              <h1 className="font-serif text-[22px] text-deep-charcoal tracking-tight">
                {restaurantName}
              </h1>
              <span className="text-muted-stone text-sm font-light">
                &mdash; {cuisineLabel} &middot; {neighborhoodLabel}
              </span>
            </div>
            <p className="text-warm-stone text-[13px] mt-0.5">{dayName}, {dateStr}</p>
          </div>

          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => setShowWalkInModal(true)}
              className="flex items-center gap-2 px-5 py-2.5 bg-burgundy hover:bg-burgundy-dark text-white rounded-lg text-sm font-semibold transition-all"
            >
              <ThiingsIcon name="plus" pxSize={14} />
              {t.addWalkIn}
            </button>
          </div>
        </div>

        {/* Stats Row */}
        <div data-guia="numeros">
        <StatsBar
          occupiedTables={demo.stats.occupiedTables}
          totalTables={demo.stats.totalTables}
          reservationsToday={demo.stats.reservationsToday}
          seatedReservations={demo.stats.seatedReservations}
          waitlistCount={demo.stats.waitlistCount}
          activeParties={demo.stats.activeParties}
          totalGuests={demo.stats.totalGuests}
          predictedRevenue={demo.stats.totalRevenue > 0 ? demo.stats.totalRevenue : undefined}
          isLoading={false}
        />
        </div>

        {/* The room, live (27/12, Stefano's call): the home page promises "O salão
            inteiro, ao vivo", so the dashboard a lead lands on opens with it.
            It is not a guide target: the Olímpia guide keeps its own order. */}
        <LiveRoom
          tables={liveRoom.tables}
          parties={liveRoom.parties}
          bookings={liveRoom.bookings}
          onCheckIn={handleCheckIn}
          onComplete={handleCompleteService}
        />

        {/* Main content, directly under the numbers (26/12, Stefano's call): the
            reservations sat at y=2165 on a laptop and y=3648 on a phone, below
            the AI cards. The cards and the manager chat now follow it. */}
        <div className="grid grid-cols-1 lg:grid-cols-[1fr_400px] gap-8">
          {/* Left Column: Reservations — spans all right-column rows */}
          <div className="space-y-6 lg:row-span-2">
            {/* Payoff do Ato 1: a reserva que a recepcionista IA acabou de
                fechar na conversa. Card próprio (não só a linha na lista)
                porque a data reservada pode cair fora das abas Hoje/Amanhã. */}
            {chatBooking && (
              <motion.div
                initial={{ opacity: 0, y: -12, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                transition={{ duration: 0.45, ease: [0.23, 1, 0.32, 1] }}
                data-guia="reservas"
                className="liquid-capsule px-6 py-4 flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold tracking-wide uppercase text-emerald-700 mb-1">
                    {t.payoffTitle}
                  </p>
                  <p className="text-sm font-semibold text-deep-charcoal truncate">
                    {chatBooking.name}
                    <span className="font-normal text-stone-gray"> · {chatBooking.date.split('-').reverse().slice(0, 2).join('/')} · {chatBooking.time} · {chatBooking.party_size}p</span>
                  </p>
                </div>
                <span className="flex-shrink-0 inline-flex items-center gap-1 px-2 py-1 rounded-full bg-green-50 text-green-700 text-[11px] font-medium">
                  {t.viaWhatsAppNow}
                </span>
              </motion.div>
            )}
            {/* Captura DEPOIS do aha (F3): só aparece quando a IA acabou de
                fechar uma reserva na frente do dono. */}
            {chatBooking && demoToken && !expired && (
              <CapturaPosAha
                demoToken={demoToken}
                restaurantId={tokenSession?.restaurant?.id}
                restaurantName={restaurantName}
                lang={lang}
                t={t}
                onGoToDoor={tokenSession?.restaurant?.id ? goToWhatsAppDoor : undefined}
              />
            )}
            {/* Alvo do passeio só quando há reserva de hoje para mostrar: sobre uma
                lista vazia, "vira reserva aqui" apontaria para o nada. */}
            <div data-guia={!chatBooking && demo.todayReservations.length > 0 ? 'reservas' : undefined}>
            <ReservationsList
              todayReservations={demo.todayReservations}
              tomorrowReservations={demo.tomorrowReservations}
              weekReservations={demo.weekReservations}
              onCheckIn={handleCheckIn}
              onCancel={handleCancelReservation}
              onIntervention={() => {}}
              onCustomerClick={setSelectedCustomer}
              isLoading={false}
              language={lang as 'en' | 'es' | 'pt-BR'}
            />
            </div>
          </div>

          {/* Right Column: Waitlist */}
          <div>
            <DemoWaitlistPanel
              entries={demo.waitlist}
              onSeat={handleSeatFromWaitlist}
              lang={lang}
            />
          </div>

          {/* Right Column: Active Parties */}
          <div>
            <ActivePartiesPanel
              parties={demo.activeParties}
              onCompleteService={handleCompleteService}
              isLoading={false}
            />
          </div>

        </div>

        {/* Real Google Places data card — only for users who came through
            /demo/setup with a real scrape. Falls back to preset info for
            users hitting hardcoded preset URLs (e.g. /demo?preset=italian). */}
        {realScrapedData?.manual ? (
          /* Demo manual (restaurante novo, F4): nada de espelho vazio do
             Google — o card celebra o que o dono acabou de configurar. */
          <div data-guia="configurou" className="liquid-capsule p-6">
            <p className="text-[11px] font-semibold tracking-wide uppercase text-emerald-700 mb-1.5">
              {t.manualCardTitle}
            </p>
            <p className="text-sm text-stone-gray leading-relaxed">{t.manualCardBody}</p>
          </div>
        ) : realScrapedData ? (
          <>
            {/* Ordem invertida na F2 (Demo em Conversa): a síntese ("o que a
                IA já sabe") vem ANTES da foto/dados crus — é a única parte
                que o dono ainda não conhece do próprio restaurante. O card
                de dados do Google vira material de apoio, reenquadrado como
                "o que a sua IA usou para te responder". */}
            <div data-guia="conhece" className="empty:hidden">
              <AIKnowsCard menu={realScrapedData.menu} insights={realScrapedData.insights} />
            </div>
            <RealRestaurantCard
              data={realScrapedData}
              conversionHref={conversionHref}
              onConversionClick={() => {
                trackDemoFunnel({ step: 'signup_started', preset: presetKey });
                stashDemoToken();
              }}
            />
          </>
        ) : presetInfo && (
          <DemoRestaurantInfoCard info={presetInfo} lang={lang} />
        )}

        {/* AI Insights Bar. Closed with the test: offline, it answers with invented numbers. */}
        {!expired && (
          <DemoAIInsightsBar
            restaurantName={restaurantName}
            restaurantId={tokenSession?.restaurant?.id}
            occupiedTables={demo.stats.occupiedTables}
            totalTables={demo.stats.totalTables}
            reservationsToday={demo.stats.reservationsToday}
            waitlistCount={demo.stats.waitlistCount}
            totalGuests={demo.stats.totalGuests}
            completedCount={demo.stats.completedCount}
            totalRevenue={demo.stats.totalRevenue}
            lang={lang}
            presetKey={presetKey}
          />
        )}

        {/* Footer CTA — hidden inside embed (landing page has its own CTA below the iframe) */}
        {!isEmbed && (
          <div className="bg-deep-charcoal rounded-[24px] p-8 flex flex-col md:flex-row items-center justify-between gap-6">
            <div>
              <h2 className="text-white text-2xl font-serif mb-2">{t.readyToGoLive}</h2>
              <p className="text-stone-400 text-sm">{t.setupYourOwn}</p>
            </div>
            <Link
              to={conversionHref}
              onClick={() => {
                trackDemoFunnel({ step: 'signup_started', preset: presetKey });
                stashDemoToken();
              }}
              className="px-8 py-3.5 bg-burgundy text-white rounded-full font-bold text-sm hover:bg-burgundy-dark transition-all"
            >
              {t.getStartedFree}
            </Link>
          </div>
        )}
      </>)}
      </div>

      {/* FAB: Add Walk-in. Tables view only: on the dashboard it repeated the header
          button and sat on top of "Seat" and of the closing call to action. */}
      {activeView === 'tables' && (
        <button
          type="button"
          onClick={() => setShowWalkInModal(true)}
          aria-label={t.addWalkIn}
          className="hidden sm:flex fixed bottom-6 right-6 z-50 w-14 h-14 bg-deep-charcoal hover:bg-charcoal-dark hover:scale-105 active:scale-95 text-white rounded-full shadow-xl shadow-black/20 transition-all duration-200 items-center justify-center"
        >
          <ThiingsIcon name="plus" pxSize={24} />
        </button>
      )}

      {/* Exit Intent Popup */}
      {/* Ato 1 — conversa em tela cheia sobre o painel (primeiro load por token) */}
      {showConversa && !expired && tokenSession?.restaurant?.id && (
        <ConversaPrimeiro
          restaurantName={restaurantName}
          lang={lang}
          restaurantId={tokenSession.restaurant.id}
          demoToken={demoToken}
          onRefreshDemo={refreshDemo}
          t={t}
          onDone={handleConversaDone}
        />
      )}

      {/* Olímpia: só no painel principal, e dá passagem a qualquer outra janela. */}
      {showGuia && !expired && (
        <GuiaOlimpia
          restaurantName={restaurantName}
          lang={lang}
          fezReserva={!!chatBooking}
          pausada={showLangPopup || showExitPopup || showWalkInModal || !!selectedCustomer}
          onClose={() => setShowGuia(false)}
          onEvent={(step) => trackDemoFunnel({ step, preset: presetKey })}
        />
      )}

      {!isEmbed && showExitPopup && !showConversa && !callActive && (
        <div
          className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center z-[70] p-4"
          onClick={(e) => { if (e.target === e.currentTarget) dismissExitPopup(); }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={t.exitTitle}
            className="glass-modal p-6 max-w-sm w-full text-center animate-in fade-in zoom-in-95 duration-200"
          >
            <div className="w-14 h-14 rounded-2xl bg-burgundy/10 flex items-center justify-center mx-auto mb-4">
              <ThiingsIcon name="star" pxSize={28} className="text-burgundy" />
            </div>
            <h3 className="text-lg text-deep-charcoal mb-2">
              {t.exitTitle}
            </h3>
            <p className="text-sm text-stone-gray mb-6 leading-relaxed">
              {demoToken && !expired ? t.exitCaptureMessage : t.exitMessage}
            </p>
            {/* 12A-4 como especificado (F3, decisão D2): em demos por token o
                exit-intent oferece a captura de WhatsApp — o produto no
                telefone do dono — com o trial como saída secundária. Presets
                não têm restaurante no banco, então mantêm só o trial. */}
            {demoToken && !expired && (
              <div className="mb-4 text-left">
                <TestarNoMeuWhatsApp
                  demoToken={demoToken}
                  restaurantId={tokenSession?.restaurant?.id}
                  restaurantName={restaurantName}
                  lang={lang}
                />
              </div>
            )}
            <div className="flex flex-col gap-2.5">
              <Link
                to={conversionHref}
                onClick={() => {
                  trackDemoFunnel({ step: 'signup_started', preset: presetKey });
                  stashDemoToken();
                }}
                className="w-full px-4 py-3 bg-burgundy hover:bg-burgundy-dark text-white font-semibold rounded-xl transition-colors text-sm flex items-center justify-center gap-2"
              >
                <ThiingsIcon name="star" pxSize={16} className="text-white" />
                {t.exitTrialCTA}
              </Link>
              <button
                type="button"
                onClick={dismissExitPopup}
                className="w-full px-4 py-3 border border-border-gray text-stone-gray font-medium rounded-xl hover:bg-soft-gray transition-colors text-sm"
              >
                {t.exitContinue}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Walk-In Modal */}
      {showWalkInModal && (
        <div
          className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center z-50 p-4"
          onClick={(e) => { if (e.target === e.currentTarget) setShowWalkInModal(false); }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={t.walkInTitle}
            className="glass-modal p-6 max-w-md w-full"
          >
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg text-deep-charcoal">{t.walkInTitle}</h2>
              <button
                type="button"
                onClick={() => setShowWalkInModal(false)}
                aria-label={t.close}
                className="w-8 h-8 flex items-center justify-center rounded-full hover:bg-soft-gray text-muted-stone hover:text-deep-charcoal transition-colors"
              >
                <ThiingsIcon name="close" pxSize={16} />
              </button>
            </div>

            <form onSubmit={handleWalkInSubmit} className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-deep-charcoal mb-1">
                  {t.guestName} *
                </label>
                <input
                  type="text"
                  required
                  value={walkInForm.customer_name}
                  onChange={(e) => setWalkInForm({ ...walkInForm, customer_name: e.target.value })}
                  placeholder={t.namePlaceholder}
                  className="w-full px-4 py-2.5 bg-soft-gray border border-glass-border-input rounded-xl text-deep-charcoal placeholder-muted-stone focus:outline-none focus:ring-2 focus:ring-burgundy focus:border-transparent"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-deep-charcoal mb-1">
                  {t.phone}
                </label>
                <input
                  type="tel"
                  value={walkInForm.customer_phone}
                  onChange={(e) => setWalkInForm({ ...walkInForm, customer_phone: e.target.value })}
                  placeholder={t.phonePlaceholder}
                  className="w-full px-4 py-2.5 bg-soft-gray border border-glass-border-input rounded-xl text-deep-charcoal placeholder-muted-stone focus:outline-none focus:ring-2 focus:ring-burgundy focus:border-transparent"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-deep-charcoal mb-1">
                  {t.partySize} *
                </label>
                <input
                  type="number"
                  required
                  min="1"
                  max="20"
                  value={walkInForm.party_size}
                  onChange={(e) => setWalkInForm({ ...walkInForm, party_size: e.target.value })}
                  placeholder="2"
                  className="w-full px-4 py-2.5 bg-soft-gray border border-glass-border-input rounded-xl text-deep-charcoal placeholder-muted-stone focus:outline-none focus:ring-2 focus:ring-burgundy focus:border-transparent"
                />
              </div>

              <div className="flex gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setShowWalkInModal(false)}
                  className="flex-1 px-4 py-3 border border-border-gray text-stone-gray font-medium rounded-xl hover:bg-soft-gray transition-colors"
                >
                  {t.cancel}
                </button>
                <button
                  type="submit"
                  className="flex-1 px-4 py-3 bg-burgundy text-white font-medium rounded-xl hover:bg-burgundy-dark transition-colors"
                >
                  {t.seatGuest}
                </button>
              </div>

              {demo.tables.filter((tbl) => tbl.status === 'Available').length === 0 && (
                <p className="text-xs text-amber-600 text-center">
                  {t.noTablesAvailable}
                </p>
              )}
            </form>
          </div>
        </div>
      )}

      {/* Conversion nudge — appears after 60s (hidden for personalized outreach demos and embed mode) */}
      {!demoToken && !isEmbed && <DemoSlideIn />}

      {/* Customer Profile Drawer */}
      <CustomerProfileDrawer
        reservation={selectedCustomer}
        onClose={() => setSelectedCustomer(null)}
      />
    </div>
  );
}
