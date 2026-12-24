/**
 * PostHog Analytics — Funnel Tracking
 *
 * Tracks the key conversion funnel:
 *   landing_page_viewed
 *     → cta_clicked
 *     → signup_started
 *     → onboarding_step_completed (×4)
 *     → onboarding_completed
 *     → first_reservation_created
 *
 * Only initializes in production when VITE_POSTHOG_KEY is set.
 * All track() calls are safe no-ops when PostHog is not initialized.
 */

import posthog from 'posthog-js';
import { redactDeep } from './redactDemoToken';

let posthogReady = false;

/** Redacts, or gives up the value: what cannot be redacted is not sent. */
function redactOrDrop<T>(value: T): T | null {
  try { return redactDeep(value); } catch { return null; }
}

/**
 * The first address of a visitor is stored and sent with the feature-flag request,
 * outside `before_send`. PostHog writes it once, so ours goes in first; a visitor
 * from before this filter has the old value replaced.
 */
function redactStoredAddresses(instance: Pick<typeof posthog, 'get_property' | 'register' | 'unregister'>): void {
  const first = instance.get_property('$initial_person_info') ?? { r: document.referrer || '$direct', u: window.location.href.slice(0, 1000) };
  instance.register({ $initial_person_info: redactOrDrop(first) ?? { r: '$direct', u: `${window.location.origin}/` } });
  for (const key of ['$initial_referrer_info', '$stored_person_properties']) {
    const stored = instance.get_property(key);
    if (!stored) continue;
    const clean = redactOrDrop(stored);
    if (clean) instance.register({ [key]: clean });
    else instance.unregister(key);
  }
}

export function initAnalytics(): void {
  const key = import.meta.env.VITE_POSTHOG_KEY;
  const host = import.meta.env.VITE_POSTHOG_HOST || 'https://app.posthog.com';

  if (!key) {
    console.log('PostHog not initialized (missing VITE_POSTHOG_KEY)');
    return;
  }

  try {
    posthog.init(key, {
      api_host: host,
      // No demo token leaves the browser: every event goes through here, session
      // recordings included.
      before_send: (event) => (event ? redactOrDrop(event) : event),
      loaded: redactStoredAddresses,
      // Capture SPA pageviews on route changes
      capture_pageview: true,
      capture_pageleave: true,
      // Autocapture clicks, inputs, form submissions for heatmaps
      autocapture: true,
      // Session recording — see exactly what users do
      session_recording: {
        maskAllInputs: true, // Mask form inputs (phone, email, name) for privacy
        maskTextSelector: '[data-mask]', // Custom mask selector
        // A compressed event is unreadable to before_send. The request itself is
        // still compressed.
        compress_events: false,
        // The recorder's own page addresses, and the requests it lists. A function
        // here turns off PostHog's own scrubbing of bodies, so none is recorded,
        // whatever the project's settings say.
        recordBody: false,
        recordHeaders: false,
        maskCapturedNetworkRequestFn: (request) => {
          try {
            return redactDeep({
              ...request, requestBody: undefined, responseBody: undefined, requestHeaders: undefined, responseHeaders: undefined,
            });
          } catch {
            return undefined;
          }
        },
      },
      // Respect privacy — mask sensitive text in recordings
      mask_all_text: false,
      persistence: 'localStorage',
      // Track time on page and scroll depth
      capture_performance: true,
    });
    posthogReady = true;
    console.log('PostHog analytics initialized');
  } catch {
    // PostHog failed to load (e.g. ad blocker) — silently degrade
    posthogReady = false;
  }
}

/** Safe capture — no-ops if PostHog failed to initialize */
function safeCapture(event: string, properties?: Record<string, unknown>): void {
  if (!posthogReady) return;
  try {
    posthog.capture(event, properties);
  } catch {
    // Silently ignore — PostHog may have been blocked mid-session
  }
}

// ─── User identification ─────────────────────────────────────────────────────

export function identifyUser(userId: string, props?: Record<string, unknown>): void {
  if (!posthogReady) return;
  try {
    posthog.identify(userId, redactDeep(props));
  } catch {
    // Silently ignore
  }
}

// ─── Typed event catalogue ───────────────────────────────────────────────────

export function trackLandingPageViewed(): void {
  safeCapture('landing_page_viewed');
}

export function trackCtaClicked(props: { cta: 'primary' | 'demo' | 'pricing_cta'; location: string }): void {
  safeCapture('cta_clicked', props);
}

export function trackPricingPlanClicked(props: { plan: string; price: number }): void {
  safeCapture('pricing_plan_clicked', props);
}

export function trackSignupStarted(props: { method: 'google' | 'apple' | 'email' }): void {
  safeCapture('signup_started', props);
}

export function trackOnboardingStepCompleted(props: { step: number; step_name: string }): void {
  safeCapture('onboarding_step_completed', props);
}

export function trackOnboardingCompleted(props: { plan: string; country: string; restaurant_type: string }): void {
  safeCapture('onboarding_completed', props);
  // Identify the user with their restaurant properties for cohort analysis
  if (!posthogReady) return;
  try {
    posthog.people?.set({
      plan: props.plan,
      country: props.country,
      restaurant_type: props.restaurant_type,
    });
  } catch {
    // Silently ignore
  }
}

export function trackFirstReservationCreated(): void {
  safeCapture('first_reservation_created');
}

// ─── Enriquecimento no onboarding ────────────────────────────────────────────
// O passo de contato passou a fazer duas apostas: achar a empresa no cadastro
// da Receita e conseguir o cardápio. Sem estes eventos, "o enricher ajuda?" só
// teria resposta por opinião — o funil por passo mostra QUE o dono desistiu,
// não se a pergunta que fizemos a ele valeu a pena.

/** Resultado da busca no índice da Receita, antes de qualquer escolha. */
export function trackCnpjLookup(props: { outcome: 'found' | 'not_found' | 'error'; candidates: number }): void {
  safeCapture('cnpj_lookup', props);
}

/**
 * O que o dono fez com o resultado. `partner_named` é a métrica que importa:
 * mede se "você é o Jorge ou a Keila?" de fato identifica o dono — a aposta
 * que nenhum concorrente faz.
 */
export function trackCnpjResolved(props: { action: 'confirmed' | 'skipped'; partner_named?: boolean }): void {
  safeCapture('cnpj_resolved', props);
}

/** Link de cardápio informado à mão. `is_pdf` separa os dois perfis de dono. */
export function trackMenuUrlProvided(props: { is_pdf: boolean; has_website: boolean }): void {
  safeCapture('menu_url_provided', props);
}

// ─── Phase 13 Landing Events ────────────────────────────────────────────────

export function trackPresetDemoClicked(props: { restaurant: string }): void {
  safeCapture('preset_demo_clicked', props);
}

export function trackWhatsAppTapped(): void {
  safeCapture('whatsapp_demo_tapped');
}

export function trackDemoSlideInAction(props: { action: 'cta' | 'dismiss' | 'later' }): void {
  safeCapture('demo_slidein_action', props);
}

export function trackHeadlineVariantViewed(props: { variant: string }): void {
  safeCapture('headline_variant_viewed', props);
}

export function trackVoiceWidgetInteracted(props: { action: 'started' | 'ended' | 'fallback_whatsapp' }): void {
  safeCapture('voice_widget_interacted', props);
}

export function trackShareClicked(props: { location: 'demo_dashboard' | 'landing' | 'post_demo'; channel: 'whatsapp' | 'copy_link' }): void {
  safeCapture('share_clicked', props);
}

export function trackDemoFunnel(props: { step: 'demo_started' | 'demo_interacted' | 'demo_share_clicked' | 'signup_started' | 'match_confirmed' | 'match_rejected' | 'suggestion_picked' | 'new_restaurant_path' | 'demo_chat_opened' | 'demo_chat_booking_confirmed' | 'demo_dashboard_revealed' | 'demo_contact_captured' | 'guide_offered' | 'guide_started' | 'guide_finished' | 'guide_dismissed' | 'guide_acted'; preset?: string }): void {
  safeCapture('demo_funnel', props);
}

export function trackDemoStarted(props: { source: string }): void {
  safeCapture('demo_started', props);
}

export function trackDemoCompleted(): void {
  safeCapture('demo_completed');
}
