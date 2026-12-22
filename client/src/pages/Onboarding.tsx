/**
 * Restaurant Onboarding Wizard - 6-Step Flow
 *
 * 1. Restaurant Info    — name, type, location, language
 * 2. Contact & Hours   — phone, email, WhatsApp, business hours
 * 3. Tables & Settings — dining areas + booking settings (collapsed)
 * 4. Review & Launch   — summary with edit links, then submit (creates restaurant)
 * 5. Import History    — optional CSV upload of past customers (requires restaurant_id)
 * 6. Teach Your AI     — optional interview + document upload
 *
 * AI Learning, Voice Selection, and Team Setup have been moved
 * to post-onboarding settings to reduce friction.
 */

import { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useDocumentTitle } from '../hooks/useDocumentTitle';
import ThiingsIcon from '../components/common/ThiingsIcon';
import { useTranslation } from 'react-i18next';
import { useToast } from '../contexts/ToastContext';
import Step0Search from '../components/onboarding/Step0Search';
import Step1Welcome from '../components/onboarding/Step1Welcome';
import Step2Contact from '../components/onboarding/Step2Contact';
import Step3TablesAndSettings from '../components/onboarding/Step3TablesAndSettings';
import Step4Review from '../components/onboarding/Step4Review';
import Step5ImportHistory from '../components/onboarding/Step5ImportHistory';
import SheetCompletion from '../components/onboarding/folha/SheetCompletion';
import LaunchProgress from '../components/onboarding/folha/LaunchProgress';
import FindOnGoogle from '../components/onboarding/folha/FindOnGoogle';
import { readLaunchResponse, type LaunchSteps } from '../lib/onboardingLaunch';
import { getOnboardingStatus, retryOnboardingStep, type OnboardingStatus, type RetryStep } from '../lib/onboardingStatus';
import { getSheetCopy } from '../components/onboarding/folha/sheetCopy';
import { FolhaDeConfirmacao } from '../components/onboarding/folha/FolhaDeConfirmacao';
import { ORDEM_PADRAO } from '../lib/personaProposta';
import OnboardingSuccessModal from '../components/onboarding/OnboardingSuccessModal';
import OnboardingStepSidebar from '../components/onboarding/OnboardingStepSidebar';
import type { OnboardingData } from '../types/onboarding.types';
import { applyScrapedData, estimarPerfilPeloPorte, type ScrapedRestaurant } from '../lib/applyScrapedData';
import { mapDemoSessionToOnboarding } from '../lib/demoPrefill';
import { authFetch } from '../services/api';
import { useAuth } from '../contexts/AuthContext';
import { trackOnboardingStepCompleted, trackOnboardingCompleted } from '../lib/analytics';
import { parseBillingPlan, readBillingPlan, rememberBillingPlan, withBillingPlan } from '../lib/billingHandoff';
import { LS_CUSTOMER_EMAIL, LS_REFERRAL_CODE, LS_ONBOARDING_DATA, LS_ONBOARDING_STEP, lsOnboardingDataKey, lsOnboardingStepKey } from '../config/localStorageKeys';
import { dropPendingDemo, findTestFate, readPendingDemo, readTestSession, rememberPendingDemo } from '../lib/pendingDemo';
import { isKeepRefusal } from '../hooks/useDemoSession';
import type { ScrapedRestaurantData } from '../components/demo/RealRestaurantCard';
import PromocaoRecusada, { type Refusal } from '../components/onboarding/PromocaoRecusada';
import TesteNaoGuardado from '../components/onboarding/TesteNaoGuardado';
import { parseOnboardingError } from '../utils/onboardingErrorMessage';

import { STEP_NAME_KEYS, TOTAL_STEPS } from '../components/onboarding/passos';

type SheetEntry = 'manual' | 'google' | 'google-hours' | 'website' | 'website-hours';

function readSheetEntry(key: string): SheetEntry | null {
  try {
    const stored = localStorage.getItem(key);
    if (stored === 'manual' || stored === 'google' || stored === 'google-hours'
      || stored === 'website' || stored === 'website-hours') return stored;
  } catch { /* the search is still available */ }
  return null;
}

/** The test whose session filled in this sheet. The submit promotes this one and no other. */
interface SheetTest {
  token: string;
  status: 'loading' | 'failed' | 'ready';
  retry?: () => void;
  name?: string;
  scrapedData?: ScrapedRestaurantData | null;
  expired?: boolean;
  replacedDraft?: boolean;
}
const waitMark = (token: string, data: OnboardingData) => `${token}\n${JSON.stringify(data)}`;
/** The sheet as it was, for when the test turns out not to exist. */
interface SheetBefore { test: SheetTest | null; data: OnboardingData; step: number }

export default function Onboarding() {
  const { t, i18n } = useTranslation();
  const copy = getSheetCopy(i18n?.language);
  useDocumentTitle(t('pageTitles.onboarding'));
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { error: showError, success: showSuccessToast } = useToast();
  const { user, signOut } = useAuth();
  const planFromUrl = parseBillingPlan(searchParams.get('plan'));
  const userId = user?.id;
  const selectedPlan = planFromUrl ?? (userId ? readBillingPlan(userId) : null);
  const showSubscribeBanner = selectedPlan || searchParams.get('reason') === 'subscribe';
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [serverStatus, setServerStatus] = useState<OnboardingStatus>();
  const [statusUnavailable, setStatusUnavailable] = useState(false);
  // The server no longer accepts this sign-in (401): trying again cannot help.
  const [signInEnded, setSignInEnded] = useState(false);
  const [checking, setChecking] = useState(true);
  const [retrying, setRetrying] = useState<RetryStep | null>(null);
  // Previously this was a bare boolean — the user saw "Setup failed" with no
  // explanation, no detail, and no way to know what to do. Now we keep the
  // actual server-side message so it can be surfaced inline.
  const [submitError, setSubmitError] = useState<string | null>(null);
  // Estágio visível da criação (G3.1) e placar da instalação (G3.2).
  const [submitStage, setSubmitStage] = useState<string | null>(null);
  const [setupScorecard, setSetupScorecard] = useState<Record<string, string> | null>(null);
  const [showSuccessModal, setShowSuccessModal] = useState(false);
  const [sheetCompleted, setSheetCompleted] = useState(false);
  const [countdown, setCountdown] = useState(5);
  const [ownReferral, setOwnReferral] = useState<{ code: string; url: string } | null>(null);
  const [bookingUrl, setBookingUrl] = useState<string | null>(null);
  // Folha: o progresso real da criação (um evento por etapa) e o que a tela
  // final precisa para a ligação de teste.
  const [launchSteps, setLaunchSteps] = useState<LaunchSteps>({});
  const [voiceAgentId, setVoiceAgentId] = useState<string | null>(null);
  // If the server tells us *which* field is bad we can offer a one-click jump
  // back to the step that owns it instead of making the owner hunt for it.
  const [submitErrorJumpStep, setSubmitErrorJumpStep] = useState<number | null>(null);

  const customerEmail = user?.email || localStorage.getItem(LS_CUSTOMER_EMAIL) || '';

  const buildDefaultData = (): OnboardingData => ({
    customer_email: customerEmail,
    restaurant_id: '',
    plan: 'Starter',
    // Step 1
    restaurant_name: '',
    restaurant_type: '',
    city: '',
    country: '',
    // Step 2
    phone_number: '',
    email: '',
    website: '',
    business_hours: [
      { day: 'Monday', is_open: true, open_time: '12:00', close_time: '23:00' },
      { day: 'Tuesday', is_open: true, open_time: '12:00', close_time: '23:00' },
      { day: 'Wednesday', is_open: true, open_time: '12:00', close_time: '23:00' },
      { day: 'Thursday', is_open: true, open_time: '12:00', close_time: '23:00' },
      { day: 'Friday', is_open: true, open_time: '12:00', close_time: '23:30' },
      { day: 'Saturday', is_open: true, open_time: '12:00', close_time: '23:30' },
      { day: 'Sunday', is_open: true, open_time: '12:00', close_time: '22:00' },
    ],
    average_dining_duration: 90,
    // Step 3
    areas: [
      {
        name: t('onboarding.areaIndoor'),
        is_active: true,
        tables: [
          { capacity: 2, count: 0, shape: 'square', is_fixed_seating: false, is_joinable: true },
          { capacity: 4, count: 0, shape: 'square', is_fixed_seating: false, is_joinable: true },
          { capacity: 6, count: 0, shape: 'square', is_fixed_seating: false, is_joinable: true },
          { capacity: 8, count: 0, shape: 'square', is_fixed_seating: false, is_joinable: true },
        ],
      },
    ],
    advance_booking_days: 30,
    buffer_time: 15,
    cancellation_policy: t('onboarding.cancelFree2h'),
    special_notes: '',
    // Team setup moved to Settings post-onboarding
    team_members: [],
  });

  // Drafts are keyed by user id (ProtectedRoute guarantees `user` is resolved
  // before this page mounts) — see localStorageKeys.ts for why.
  const draftDataKey = lsOnboardingDataKey(user?.id ?? 'anon');
  const draftStepKey = lsOnboardingStepKey(user?.id ?? 'anon');

  // Restore in-progress onboarding from localStorage so "Save & Exit" and a
  // mid-wizard page refresh don't silently discard everything the user typed.
  // Only steps 1–4 are restored: those run *before* the restaurant exists.
  // Steps 5–6 are post-creation and optional — rehydrating a stale wizard
  // there risks a duplicate restaurant, so we fall back to a fresh start.
  const restoreOnboarding = (): { step: number; data: OnboardingData; fromDraft: boolean } => {
    const fresh = { step: 1, data: buildDefaultData(), fromDraft: false };
    try {
      // Migrate a pre-scoping draft (written under the global keys) into this
      // user's bucket, then remove the legacy keys so a future account on the
      // same browser can't pick it up.
      const legacyStep = localStorage.getItem(LS_ONBOARDING_STEP);
      const legacyData = localStorage.getItem(LS_ONBOARDING_DATA);
      if (legacyStep !== null || legacyData !== null) {
        if (localStorage.getItem(draftStepKey) === null && legacyStep !== null) {
          localStorage.setItem(draftStepKey, legacyStep);
        }
        if (localStorage.getItem(draftDataKey) === null && legacyData !== null) {
          localStorage.setItem(draftDataKey, legacyData);
        }
        localStorage.removeItem(LS_ONBOARDING_STEP);
        localStorage.removeItem(LS_ONBOARDING_DATA);
      }

      const savedStep = parseInt(localStorage.getItem(draftStepKey) || '', 10);
      if (!Number.isFinite(savedStep) || savedStep < 1 || savedStep > 4) return fresh;
      const savedRaw = localStorage.getItem(draftDataKey);
      if (!savedRaw) return fresh;
      const saved = JSON.parse(savedRaw) as Partial<OnboardingData>;
      // A persisted restaurant_id means the restaurant was already created —
      // never rehydrate into a pre-creation step in that case.
      if (saved.restaurant_id) return fresh;
      return { step: savedStep, fromDraft: true, data: { ...fresh.data, ...saved,
        voz_preset: ORDEM_PADRAO.some(preset => preset === saved.voz_preset) ? saved.voz_preset : undefined,
      } };
    } catch {
      return fresh;
    }
  };

  const [restored] = useState(restoreOnboarding);
  // The test this sheet belongs to. Its token travels with the draft, so a reload
  // keeps the tie, and the submit promotes this test and no other. The test chosen
  // last ("Ficar com ela") wins over a draft of another test, or of none.
  const draftDemoKey = `${draftDataKey}:demo`;
  const codeWaitKey = `${draftDataKey}:code`;
  const [start] = useState(() => {
    const tie = restored.fromDraft ? localStorage.getItem(draftDemoKey) : null;
    const token = readPendingDemo() ?? tie;
    const keepDraft = token !== null && token === tie;
    // The page was loaded again while it waited for the lead's code, and the sheet is
    // still the one that the owner confirmed: back to the code.
    const waitsForCode = keepDraft && sessionStorage.getItem(codeWaitKey) === waitMark(token, restored.data);
    return { token, keepDraft, waitsForCode };
  });
  const startsOver = start.token !== null && !start.keepDraft;
  const [currentStep, setCurrentStep] = useState(startsOver ? 1 : restored.step);

  // A folha é o caminho PADRÃO. O wizard continua existindo como alternativa
  // ("prefiro o formulário") em vez de morrer no primeiro dia: ele é o único
  // caminho para quem quer configurar mesas e áreas em detalhe, e desligá-lo
  // junto com a troca de fluxo somaria dois riscos num commit só.
  const [modo, setModo] = useState<'folha' | 'formulario'>(() => {
    // Escolha explícita do dono vence sempre.
    if (localStorage.getItem('onboarding_modo') === 'formulario') return 'formulario';
    // Rascunho em andamento também: quem parou no passo 4 ontem volta ONDE
    // parou, e não numa folha que não mostra aquele progresso. Trocar o fluxo
    // padrão não pode custar o trabalho de quem já estava no meio do antigo.
    if (!startsOver && restored.step > 1) return 'formulario';
    return 'folha';
  });
  // O prefill do demo trouxe substância (mais que só o nome)? Decide a copy
  // do banner do Passo 1 — ver G2.6.
  const prefillSubstancialRef = useRef(false);
  const [onboardingData, setOnboardingData] = useState<OnboardingData>(restored.data);
  const [test, setTest] = useState<SheetTest | null>(() => start.token ? { token: start.token, status: 'loading' } : null);
  // Another tab chose another test: nothing is sent until the owner decides.
  const [otherTest, setOtherTest] = useState<string | null>(null);
  const vozEscolhida = onboardingData.voz_preset ?? null;

  // Step 0 (Google Places discovery) — runs BEFORE step 1 for fresh signups.
  // Two ways it's bypassed:
  //   1. Demo→signup converts get scraped_data from the demo restaurant via
  //      the prefill effect below; we mark step 0 done so they jump straight
  //      to Step 1 with everything already filled in.
  //   2. Anyone resuming a wizard mid-flight from localStorage (restored.step
  //      > 1) clearly already moved past step 0; don't show it again.
  //
  // The skip button on Step 0 also flips this so a brand-new restaurant with
  // no Google presence can proceed.
  const sheetEntryKey = `${draftDataKey}:entry`;
  const [sheetEntry, setSheetEntry] = useState(() => readSheetEntry(sheetEntryKey));
  const [step0Done, setStep0Done] = useState(restored.step > 1 || Boolean(sheetEntry));
  const [hasPrefillFromScrape, setHasPrefillFromScrape] = useState(false);
  // The promotion was refused (403), or this account already has another restaurant (409).
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  const [notKept, setNotKept] = useState<{ token: string; name: string } | null>(null);
  // Foto e nota do Google para o topo da folha. Só exibição: não vai ao rascunho nem ao servidor.
  const [googleCard, setGoogleCard] = useState<{ photoRef?: string | null; rating?: number | null; reviews?: number | null } | null>(null);

  function rememberSheetEntry(entry: SheetEntry) {
    setSheetEntry(entry);
    try { localStorage.setItem(sheetEntryKey, entry); } catch { /* continue in this tab */ }
    setStep0Done(true);
  }

  function applyAndAdvancePastStep0(scraped: ScrapedRestaurant) {
    const imported = applyScrapedData(scraped);
    const source = scraped.source === 'website' ? 'website' : 'google';
    const hasHours = Boolean(imported.business_hours?.some(day => day.is_open));
    rememberSheetEntry(hasHours ? `${source}-hours` : source);
    setGoogleCard({ photoRef: scraped.photo_ref ?? null, rating: scraped.rating ?? null, reviews: scraped.review_count ?? null });
    setOnboardingData((prev) => ({
      ...prev,
      ...imported,
      // Porte estimado pelo Google (avaliações + faixa de preço) para o passo
      // de mesas chegar proposto. Um questionário já respondido pelo dono
      // (seat_count preenchido) SEMPRE vence a estimativa.
      profile_data: prev.profile_data?.seat_count
        ? prev.profile_data
        : { ...prev.profile_data, ...(estimarPerfilPeloPorte(scraped) ?? {}) },
    }));
    setHasPrefillFromScrape(true);
  }

  // Once onboarding completes we stop persisting — otherwise the persist
  // effect below immediately re-writes the localStorage keys that
  // completeOnboarding() just cleared, leaving stale data behind.
  const completedRef = useRef(false);
  const refreshSetup = useCallback(async (signal?: AbortSignal) => {
    try {
      const result = await getOnboardingStatus(signal);
      if (signal?.aborted) return;
      if (result.restaurant) completedRef.current = true;
      setServerStatus(result);
      setStatusUnavailable(false);
      setSignInEnded(false);
      return result;
    } catch (err) {
      if (signal?.aborted) return;
      setSignInEnded((err as { status?: number })?.status === 401);
      setStatusUnavailable(true);
    } finally {
      if (!signal?.aborted) setChecking(false);
    }
  }, []);

  useEffect(() => {
    if (!userId) return;
    const controller = new AbortController();
    void refreshSetup(controller.signal);
    return () => controller.abort();
  }, [userId, refreshSetup]);

  const inProgress = Object.values(serverStatus?.steps ?? {}).some(step => step?.status === 'working');
  useEffect(() => {
    if (!inProgress || retrying) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => { void refreshSetup(controller.signal); }, 8000);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [inProgress, retrying, refreshSetup, serverStatus]);

  async function retryStep(step: RetryStep) {
    const restaurantId = serverStatus?.restaurant?.restaurant_id;
    if (!restaurantId || retrying) return;
    setRetrying(step);
    try {
      setServerStatus(await retryOnboardingStep(restaurantId, step));
      setStatusUnavailable(false);
    } catch {
      // A lost reply may still have committed the attempt.
      await refreshSetup();
    } finally {
      setRetrying(null);
    }
  }

  // Fills in the sheet from a test. No answer means no sheet: with default hours in
  // it, the promotion would write them over the good ones of the test.
  const loadId = useRef(0);
  async function loadTest(token: string, keepDraft: boolean, before: SheetBefore) {
    const id = ++loadId.current;
    setOtherTest(null);
    setTest({ token, status: 'loading' });
    const session = await readTestSession(token);
    if (id !== loadId.current) return;
    if (session.kind === 'unknown') {
      setTest({ token, status: 'failed', retry: () => { void loadTest(token, keepDraft, before); } });
      return;
    }
    if (session.kind !== 'found') {
      dropPendingDemo(token);
      setTest(before.test);
      setOnboardingData(before.data);
      setCurrentStep(before.step);
      if (before.step > 1) setModo('formulario');
      return;
    }
    const { restaurant, expired } = session;
    const empty = buildDefaultData();
    const { updates, substancial } = mapDemoSessionToOnboarding(restaurant, empty);
    prefillSubstancialRef.current = substancial;
    if (!keepDraft) {
      setOnboardingData({ ...empty, ...updates });
      setCurrentStep(1);
      setSheetEntry(null);
      setGoogleCard(null);
      localStorage.removeItem(sheetEntryKey);
    }
    setTest({
      token, status: 'ready', expired,
      name: restaurant.restaurant_name ?? '',
      scrapedData: (restaurant.scraped_data ?? null) as ScrapedRestaurantData | null,
      replacedDraft: !keepDraft && Boolean(before.data.restaurant_name?.trim()),
    });
    // A test already went through the Google search, so the sheet skips it.
    setHasPrefillFromScrape(true);
    setStep0Done(true);
    // Also after a failed read and "Try again".
    if (start.waitsForCode && token === start.token && sessionStorage.getItem(codeWaitKey)) {
      setRefusal({ reason: 'lead_code_required', token });
    }
  }
  useEffect(() => {
    if (start.token) void loadTest(start.token, start.keepDraft, { test: null, data: restored.data, step: restored.step });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Persist progress so "Save & Exit" and accidental refreshes are recoverable
  // (restored on mount by restoreOnboarding). Stops once onboarding completes.
  useEffect(() => {
    // While a test loads, the saved draft is the only copy of the unfinished form.
    if (completedRef.current || !serverStatus || serverStatus.restaurant || (test && test.status !== 'ready')) return;
    localStorage.setItem(draftDataKey, JSON.stringify(onboardingData));
    localStorage.setItem(draftStepKey, currentStep.toString());
    if (test) localStorage.setItem(draftDemoKey, test.token);
    else localStorage.removeItem(draftDemoKey);
  }, [onboardingData, currentStep, draftDataKey, draftStepKey, draftDemoKey, serverStatus, test]);

  // The owner confirmed this sheet, and the page waits for the lead's code.
  useEffect(() => {
    if (refusal?.reason === 'lead_code_required' && !refusal.stopped) sessionStorage.setItem(codeWaitKey, waitMark(refusal.token, onboardingData));
  }, [refusal, onboardingData, codeWaitKey]);

  // Cross-tab sync — without this, opening /onboarding in two tabs lets the
  // user advance Tab B to Step 4, submit, and create the restaurant, while
  // Tab A still shows Step 2 stale state. If they then click Continue in
  // Tab A, they submit outdated data on top of the just-created restaurant.
  //
  // Listen to `storage` events (only fire in OTHER tabs of the same origin):
  //   - draft step key removed (means another tab completed) → banner
  //     "You finished onboarding in another tab — reload to continue."
  //   - draft step key advanced past this tab's step → banner
  //     "Onboarding continued in another tab. Reload to sync."
  // Show a single dismissible banner. Do NOT auto-overwrite the user's
  // typed state — they might be intentionally editing in this tab.
  const [staleReason, setStaleReason] = useState<'completed' | 'advanced' | null>(null);
  useEffect(() => {
    function handleStorage(e: StorageEvent) {
      if (e.key !== draftStepKey) return;
      // Onboarding completed elsewhere — both LS keys get removed.
      if (e.newValue === null) {
        setStaleReason('completed');
        return;
      }
      const otherStep = parseInt(e.newValue, 10);
      if (Number.isFinite(otherStep) && otherStep > currentStep) {
        setStaleReason('advanced');
      }
    }
    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, [currentStep, draftStepKey]);

  useEffect(() => {
    if (userId && planFromUrl) rememberBillingPlan(userId, planFromUrl);
  }, [userId, planFromUrl]);

  // Countdown redirect after onboarding success.
  // Lands the user IN their dashboard with the LaunchChecklist modal open
  // (?launch=1 triggers it in Dashboard.tsx) — not on a Stripe billing page.
  // The billing/upgrade nudge belongs inside the product, not as the first
  // post-setup screen. Use window.location.href (not navigate) so React
  // Query / context state are reset cleanly for the new restaurant.
  useEffect(() => {
    if (!showSuccessModal || selectedPlan) return;
    const interval = setInterval(() => {
      setCountdown((prev) => {
        if (prev <= 1) { clearInterval(interval); window.location.href = '/host-dashboard/simple?launch=1'; return 0; }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(interval);
  }, [showSuccessModal, selectedPlan]);

  const updateData = (updates: Partial<OnboardingData>) => {
    setOnboardingData((prev) => ({ ...prev, ...updates }));
  };

  const nextStep = () => {
    if (currentStep < TOTAL_STEPS) {
      trackOnboardingStepCompleted({ step: currentStep, step_name: t(STEP_NAME_KEYS[currentStep - 1]) });
      setCurrentStep(currentStep + 1);
    }
  };

  const prevStep = () => {
    if (currentStep > 1) setCurrentStep(currentStep - 1);
  };

  const goToStep = (step: number) => {
    if (step >= 1 && step <= TOTAL_STEPS) setCurrentStep(step);
  };

  // The draft is saved for this account. The sign-out forgets the pending test, so
  // it is put back after it.
  const signInAgain = async () => {
    const token = test?.token;
    await signOut();
    if (token) rememberPendingDemo(token);
    window.location.assign('/login');
  };

  const panelHref = selectedPlan ? withBillingPlan('/subscription/manage', selectedPlan) : '/host-dashboard/simple';

  // 409: the account has a restaurant. After a double click it is the test itself.
  const openExistingRestaurant = async (demoToken: string) => {
    const fate = await findTestFate(demoToken);
    // Not known: Welcome asks again at the next sign-in, and tells the owner then.
    if (fate.kind !== 'unknown') dropPendingDemo(demoToken);
    completedRef.current = true;
    for (const key of [draftDataKey, draftStepKey, draftDemoKey, sheetEntryKey]) localStorage.removeItem(key);
    if (fate.kind === 'not_kept') {
      setNotKept({ token: demoToken, name: fate.name });
      return;
    }
    const status = await refreshSetup();
    // A setup with a failed step stays on this page, where it can be repeated.
    if (status && !status.needs_recovery) navigate(panelHref, { replace: true });
  };

  // `afterCode`: the lead confirmed, and the sheet that the owner confirmed goes on.
  // `byItself`: with no press in between.
  const submitting = useRef(false);
  const completeOnboarding = async ({ afterCode = false, byItself = false } = {}) => {
    if (submitting.current || completedRef.current) return;
    submitting.current = true;
    setIsSubmitting(true);
    try {
      // Two tabs hear the lead's word at the same time: the second one waits, and then
      // finds that the test is already the restaurant.
      if (navigator.locks && test) await navigator.locks.request(`${draftDataKey}:submit`, () => submitSheet(afterCode, byItself));
      else await submitSheet(afterCode, byItself);
    } finally {
      submitting.current = false;
      setIsSubmitting(false);
    }
  };

  const closeRefusal = () => {
    sessionStorage.removeItem(codeWaitKey);
    setRefusal(null);
  };

  const leaveCode = () => {
    sessionStorage.removeItem(codeWaitKey);
    setRefusal((previous) => previous && { ...previous, stopped: true });
  };

  const submitSheet = async (afterCode: boolean, byItself: boolean) => {
    const demoToken = test?.token ?? null;
    const chosen = readPendingDemo();
    if (chosen && chosen !== demoToken) {
      setOtherTest(chosen);
      return;
    }
    setSubmitError(null);
    setLaunchSteps({});
    // Estágios otimistas cronometrados pelos tempos reais do backend (mesas
    // e config são rápidos; a recepcionista é uma chamada externa com teto de
    // 15s). Não é telemetria — é dizer ao dono o que está acontecendo em vez
    // de um spinner mudo por até 10 segundos.
    setSubmitStage(t('onboarding.stageCreating'));
    const estagios = [
      window.setTimeout(() => setSubmitStage(t('onboarding.stageTables')), 1500),
      window.setTimeout(() => setSubmitStage(t('onboarding.stageReceptionist')), 3500),
      window.setTimeout(() => setSubmitStage(t('onboarding.stageAlmost')), 12000),
    ];
    const limparEstagios = () => estagios.forEach((id) => window.clearTimeout(id));
    let mayHaveCreated = true;
    try {
      const post = (url: string, demoToken?: string) => authFetch(url, {
        method: 'POST',
        // A folha pede o progresso ao vivo (um evento por etapa, ver
        // lib/onboardingLaunch.ts); o formulário segue no JSON de sempre.
        headers: modo === 'folha'
          ? { 'Content-Type': 'application/json', Accept: 'text/event-stream' }
          : { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...onboardingData,
          // A única parte do perfil que a pesquisa não descobre — ver
          // api/_lib/persona-proposta.js.
          voz_preset: vozEscolhida || undefined,
          demo_token: demoToken,
        }),
      });

      // With a pending test, the sheet turns that same test into the restaurant.
      // Only an answer that is final lets go of the token (lib/pendingDemo.ts).
      if (demoToken && !chosen) {
        // The token left this browser: another tab may have finished with it.
        const status = await refreshSetup();
        if (!status || status.restaurant) return;
      }
      let response = await post(demoToken ? '/api/demo/promote' : '/api/onboarding/complete', demoToken ?? undefined);
      if (response.status === 401) {
        setSignInEnded(true);
        setStatusUnavailable(true);
        return;
      }
      if (demoToken && response.status === 409) {
        await openExistingRestaurant(demoToken);
        return;
      }
      if (demoToken && (response.status === 403 || response.status === 404)) {
        const answer = await response.clone().json().catch(() => null);
        if (response.status === 403 && isKeepRefusal(answer?.code)) {
          setRefusal({ reason: answer.code, token: demoToken, again: afterCode });
          return;
        }
        if (response.status === 404 && answer?.code === 'demo_not_found') {
          if (byItself) {
            // Nobody pressed anything: a sign-up without the test is the owner's choice.
            setSubmitError(copy.testGone);
            return;
          }
          // The test is gone, but not what the owner typed: a normal sign-up, once.
          dropPendingDemo(demoToken);
          setTest(null);
          response = await post('/api/onboarding/complete');
        }
      }

      // These answers are definitive. Every other failure can be checked against
      // the durable server receipt before offering another submit.
      mayHaveCreated = ![400, 403, 404, 422, 429].includes(response.status);
      const { ok, data } = await readLaunchResponse(response, (key, step) => {
        setLaunchSteps((prev) => ({ ...prev, [key]: step }));
      });

      if (!ok || data?.success !== true || !data.restaurant?.restaurant_id) {
        // Hand the structured response to parseOnboardingError so the user
        // gets a clean "Your phone number is required" instead of a
        // serialized "[object Object],[object Object]" or a raw Postgres
        // error like "22P02: invalid input value for enum restaurant_type".
        const parsed = parseOnboardingError(data, t);
        setSubmitErrorJumpStep(parsed.jumpToStep ?? null);
        throw new Error(parsed.message);
      }

      // M15: attach referral code BEFORE clearing localStorage. The previous
      // version cleared LS_REFERRAL_CODE in the same tick as a fire-and-forget
      // attach call — if the network request errored, the code was permanently
      // lost. Now we await the attach and only remove the LS key on success.
      const pendingReferralCode = localStorage.getItem(LS_REFERRAL_CODE);
      let referralAttached = false;
      if (pendingReferralCode) {
        try {
          const refRes = await authFetch('/api/referral?action=attach', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ referral_code: pendingReferralCode }),
          });
          // Backend can return 200 with {success: false, error: "..."} —
          // checking refRes.ok alone would have removed the localStorage key
          // and lost the referral credit. Inspect the payload too.
          if (refRes.ok) {
            const refBody = await refRes.json().catch(() => null);
            referralAttached = refBody?.success === true;
          }
        } catch (err) {
          // Network error — keep the code in localStorage so a later retry
          // doesn't lose the credit.
          console.error('[Onboarding] referral attach failed', err);
          referralAttached = false;
        }
      }

      // Placar da instalação: o que ficou pendente é mostrado no modal de
      // sucesso em vez de "Bem-vindo a bordo!" sobre instalação quebrada.
      if (data.setup && typeof data.setup === 'object') setSetupScorecard(data.setup);

      // Persist the restaurant_id so Step 5 can POST to /api/manager-documents
      if (data.restaurant?.restaurant_id) {
        setOnboardingData((prev) => ({ ...prev, restaurant_id: data.restaurant.restaurant_id }));
      }
      if (data.restaurant?.booking_url) {
        setBookingUrl(`https://seatable.one${data.restaurant.booking_url}`);
      }
      if (modo === 'folha') {
        setVoiceAgentId(typeof data.restaurant.voice_agent_id === 'string' ? data.restaurant.voice_agent_id : null);
      }

      // Mark complete BEFORE clearing storage so the persist effect doesn't
      // re-write the keys when the upcoming setCurrentStep(5)/setOnboardingData
      // calls re-trigger it.
      completedRef.current = true;
      localStorage.removeItem(draftDataKey);
      localStorage.removeItem(draftStepKey);
      localStorage.removeItem(draftDemoKey);
      localStorage.removeItem(sheetEntryKey);
      // Legacy unscoped keys — may still exist for pre-migration drafts.
      localStorage.removeItem(LS_ONBOARDING_DATA);
      localStorage.removeItem(LS_ONBOARDING_STEP);
      // Only remove referral code if it was successfully attached (or never present)
      if (!pendingReferralCode || referralAttached) {
        localStorage.removeItem(LS_REFERRAL_CODE);
      }

      trackOnboardingCompleted({
        plan: onboardingData.plan ?? 'unknown',
        country: onboardingData.country,
        restaurant_type: onboardingData.restaurant_type,
      });

      if (demoToken) dropPendingDemo(demoToken);

      // Fetch own referral code for share nudge (non-blocking)
      authFetch('/api/referral?action=code')
        .then((r) => r.json())
        .then((d) => {
          if (d.success && d.code) {
            setOwnReferral({ code: d.code, url: d.referral_url });
          }
        })
        .catch(() => { /* best-effort */ });

      // Advance to Step 5 (Import History); Step 6 is Teach Your AI and the
      // success modal fires after it.
      if (modo === 'folha' || Object.values(data.setup ?? {}).some(value => value !== 'ok')) {
        setSheetCompleted(true);
        void refreshSetup();
      } else setCurrentStep(5);
    } catch (err: unknown) {
      if (mayHaveCreated) {
        const recovered = await refreshSetup();
        if (recovered?.restaurant) {
          setSheetCompleted(true);
          return;
        }
      }
      const message = err instanceof Error
        ? err.message
        : t('onboarding.completeError', 'Failed to complete onboarding. Please try again.');
      showError(message);
      setSubmitError(message);
    } finally {
      limparEstagios();
      setSubmitStage(null);
    }
  };

  // The promotion keeps the test's booking rules, site and menu, so the form does
  // not show its own defaults for them.
  const keepsTest = test !== null;
  const progressPercent = (currentStep / TOTAL_STEPS) * 100;

  const subscribeBanner = showSubscribeBanner && (
    <p className="hairline text-deep-charcoal text-[13px] text-center py-2.5 px-4">
      {selectedPlan
        ? t('subscription.selectedPlan', { plan: t(`landing.pricing.${selectedPlan}.name`) })
        : t('onboarding.subscribeBanner')}
    </p>
  );

  if (notKept) return <TesteNaoGuardado {...notKept} panelHref={panelHref} />;
  if (refusal) {
    return (
      <PromocaoRecusada
        {...refusal}
        name={onboardingData.restaurant_name}
        city={onboardingData.city}
        country={onboardingData.country_code || onboardingData.country}
        scrapedData={test?.scrapedData}
        expired={test?.expired}
        leadCode={{
          onConfirmed: () => { closeRefusal(); void completeOnboarding({ afterCode: true, byItself: !refusal.again && !refusal.stopped }); },
          onRefused: (reason) => {
            sessionStorage.removeItem(codeWaitKey);
            setRefusal({ reason, token: refusal.token, phoneChanged: reason === 'lead_phone_required' });
          },
          onHasRestaurant: () => { void openExistingRestaurant(refusal.token).then(closeRefusal); },
          onGone: () => { closeRefusal(); setSubmitError(copy.testGone); },
          // The mark of the wait stays: after the sign-in, the code opens again.
          onSignedOut: () => { setRefusal(null); setSignInEnded(true); setStatusUnavailable(true); },
        }}
        onBack={closeRefusal}
        onLeave={leaveCode}
      />
    );
  }

  const existing = serverStatus?.restaurant;
  const haveServerReceipt = existing && Boolean(serverStatus?.steps.restaurant);
  if (sheetCompleted || haveServerReceipt) {
    const link = existing?.booking_url;
    const authoritativeSteps = haveServerReceipt ? serverStatus?.steps : undefined;
    return (
      <SheetCompletion setup={setupScorecard}
        bookingUrl={link ? `https://seatable.one${link}` : bookingUrl}
        steps={authoritativeSteps ?? launchSteps}
        agentId={haveServerReceipt ? existing.voice_agent_id : voiceAgentId}
        restaurantName={existing?.restaurant_name ?? onboardingData.restaurant_name}
        selectedPlan={selectedPlan} retrying={retrying} onRetry={retryStep}
        statusUnavailable={statusUnavailable} onRefresh={() => { void refreshSetup(); }} />
    );
  }

  if (modo === 'folha' && isSubmitting) {
    return <LaunchProgress name={onboardingData.restaurant_name} steps={launchSteps} />;
  }

  if (checking || statusUnavailable || existing) {
    return (
      <main className="mx-auto flex min-h-screen max-w-md flex-col items-center justify-center gap-4 px-6 text-center text-deep-charcoal">
        {checking ? <p role="status">{copy.statusLoading}</p> : statusUnavailable ? (
          <>
            <p role="alert">{signInEnded ? copy.sessionEnded : copy.statusUnavailable}</p>
            {signInEnded && (
              <button type="button" onClick={() => { void signInAgain(); }}
                className="inline-flex min-h-11 items-center rounded-full bg-burgundy px-6 text-sm font-medium text-white hover:bg-burgundy-dark">{copy.signInAgain}</button>
            )}
            <button type="button" className="min-h-11 text-burgundy underline"
              onClick={() => { setChecking(true); void refreshSetup(); }}>{copy.tryAgain}</button>
          </>
        ) : (
          <>
            <h1 className="font-serif text-3xl">{copy.savedTitle}</h1>
            <a href={panelHref} className="min-h-11 text-burgundy underline">
              {selectedPlan ? t('subscription.resumeCheckout', 'Resume checkout') : t('onboarding.goToDashboard', 'Go to Dashboard')}
            </a>
          </>
        )}
      </main>
    );
  }

  if (test && test.status !== 'ready') {
    return (
      <main className="mx-auto flex min-h-screen max-w-md flex-col items-center justify-center gap-4 px-6 text-center text-deep-charcoal">
        {test.status === 'loading' ? <p role="status">{copy.testLoading}</p> : (
          <>
            <p role="alert">{copy.testUnavailable}</p>
            <button type="button" className="min-h-11 text-burgundy underline" onClick={test.retry}>{copy.tryAgain}</button>
          </>
        )}
      </main>
    );
  }

  const testNotice = test && (
    <div className="mx-auto w-full max-w-[620px] px-6 pt-6 text-[14px]">
      {test.name && <p className="text-deep-charcoal">{copy.keepsTest.replace('{{name}}', test.name)}</p>}
      {test.replacedDraft && <p role="status" className="mt-1 text-amber-800">{copy.draftReplaced}</p>}
    </div>
  );
  const otherTestNotice = otherTest && (
    <div role="alert" className="fixed bottom-24 left-1/2 z-50 w-[min(92vw,460px)] -translate-x-1/2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-center text-[14px] text-amber-800">
      <p>{copy.otherTest}</p>
      <button type="button" className="min-h-11 underline underline-offset-2"
        onClick={() => { void loadTest(otherTest, false, { test, data: onboardingData, step: currentStep }); }}>
        {copy.loadOtherTest}
      </button>
    </div>
  );

  if (modo === 'folha' && !step0Done && !onboardingData.restaurant_name?.trim()) {
    return (
      <div className="min-h-screen flex flex-col">
        {subscribeBanner}
        <FindOnGoogle onFound={applyAndAdvancePastStep0} onSkip={() => rememberSheetEntry('manual')} />
      </div>
    );
  }

  if (modo === 'folha') {
    return (
      <div className="min-h-screen flex flex-col">
        {subscribeBanner}
        {testNotice}
        {otherTestNotice}
        <FolhaDeConfirmacao
          google={googleCard}
          data={onboardingData}
          updateData={updateData}
          vibeTags={onboardingData.vibe_tags}
          vozEscolhida={vozEscolhida}
          onEscolherVoz={preset => updateData({ voz_preset: preset })}
          onConcluir={() => { void completeOnboarding(); }}
          enviando={isSubmitting}
          origem={test ? 'demo' : sheetEntry?.startsWith('google') ? 'google'
            : sheetEntry?.startsWith('website') ? 'website' : 'manual'}
          origemDosHorarios={sheetEntry === 'google-hours' ? 'google'
            : sheetEntry === 'website-hours' ? 'website' : undefined}
        />
        <div className="text-center pb-28 -mt-24">
          <button
            type="button"
            onClick={() => { localStorage.setItem('onboarding_modo', 'formulario'); setModo('formulario'); }}
            className="text-[13px] text-muted-stone hover:text-stone-gray underline underline-offset-2 transition-colors"
          >
            {t('onboarding.folha.prefiroFormulario', 'Prefiro preencher o formulário completo')}
          </button>
        </div>
        {submitError && (
          <p role="alert" className="fixed bottom-20 left-1/2 -translate-x-1/2 text-[14px] text-red-700 bg-red-50 border border-red-200 px-4 py-2 rounded-xl">
            {submitError}
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col">
      {/* Subscribe redirect banner */}
      {subscribeBanner}
      {otherTestNotice}
      {/* Top Bar */}
      <header className="flex items-center justify-between px-6 sm:px-12 py-5 border-b border-glass-border-dark bg-glass-panel backdrop-blur-glass-nav">
        <div className="font-serif text-xl text-deep-charcoal">
          seatable<span className="text-burgundy">.</span>
        </div>
        <div className="flex items-center gap-4">
          {step0Done && (
            <span className="text-[13px] text-warm-stone">{t('onboarding.stepOf', { current: currentStep, total: TOTAL_STEPS })}</span>
          )}
          <button
            type="button"
            onClick={() => {
              // Confirm to the user that their progress was actually persisted
              // — the previous version navigated away silently and Maria
              // didn't know whether she'd just lost everything.
              // Note: steps 1-4 are persisted by the `useEffect` that mirrors
              // `onboardingData` to localStorage; we just surface that fact.
              showSuccessToast(
                currentStep >= 5
                  ? t('onboarding.saveExitDone', 'Your restaurant is live. Finish the optional steps from your dashboard whenever you like.')
                  : t('onboarding.saveExitProgress', 'Progress saved — come back any time to finish.')
              );
              // H1 fix: route an authenticated mid-onboarding owner to their dashboard,
              // not to the public marketing landing page (which is in EN by default).
              navigate(user ? '/host-dashboard/simple' : '/');
            }}
            className="text-[13px] text-burgundy font-medium hover:text-burgundy-dark transition-colors"
          >
            {t('onboarding.saveAndExit')}
          </button>
        </div>
      </header>

      {/* Progress Bar */}
      <div className="h-[3px] bg-border-gray">
        <div
          className="h-full bg-burgundy rounded-r-full transition-all duration-300"
          style={{ width: `${progressPercent}%` }}
        />
      </div>

      {/* Cross-tab staleness banner — fires when another tab advances or
          completes onboarding while this tab still shows older state.
          Reload syncs; Dismiss lets the user keep editing here (will
          overwrite the other tab's state on next save). */}
      {staleReason && (
        <div className="bg-amber-50 border-b border-amber-200 px-6 py-3 flex items-center justify-between gap-4 flex-wrap" role="status">
          <p className="text-[13px] text-amber-900 font-medium">
            {staleReason === 'completed'
              ? t('onboarding.staleCompleted', 'You finished onboarding in another tab — reload to continue to your dashboard.')
              : t('onboarding.staleAdvanced', 'Onboarding continued in another tab. Reload to sync your progress.')}
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-3 py-1.5 text-[12px] font-semibold bg-amber-600 hover:bg-amber-700 text-white rounded-lg transition-colors"
            >
              {t('onboarding.staleReload', 'Reload')}
            </button>
            <button
              type="button"
              onClick={() => setStaleReason(null)}
              className="px-3 py-1.5 text-[12px] font-medium text-amber-900 hover:bg-amber-100 rounded-lg transition-colors"
            >
              {t('onboarding.staleDismiss', 'Dismiss')}
            </button>
          </div>
        </div>
      )}

      {testNotice}

      {/* Step 0 — Google Places discovery, shown before the wizard for
          fresh signups. Demo converts (scraped_data already on file) and
          resumed-mid-wizard sessions bypass this via step0Done=true. */}
      {!step0Done && (
        <div className="flex-1 flex max-w-[640px] mx-auto w-full px-6 sm:px-12 py-12">
          <div className="flex-1">
            <Step0Search
              onPrefill={(scraped) => applyAndAdvancePastStep0(scraped)}
              onSkip={() => rememberSheetEntry('manual')}
            />
          </div>
        </div>
      )}

      {step0Done && (
        <>
      {/* Mobile Step Dots */}
      <div className="flex md:hidden items-center justify-center gap-2 py-3 border-b border-border-gray">
        {[1, 2, 3, 4, 5, 6].map((s) => (
          <div key={s} className={`rounded-full transition-all duration-300 ${
            s < currentStep    ? 'w-2 h-2 bg-burgundy'
            : s === currentStep ? 'w-6 h-2 bg-burgundy'
            : 'w-2 h-2 bg-border-gray'
          }`} />
        ))}
      </div>

      {/* Layout */}
      <div className="flex-1 flex max-w-[1000px] mx-auto w-full px-6 sm:px-12 py-12 gap-16">
        {/* Step Sidebar */}
        <OnboardingStepSidebar currentStep={currentStep} goToStep={goToStep} />

        {/* Form Content */}
        <div className="flex-1 max-w-[480px]">
          {currentStep === 1 && (test || hasPrefillFromScrape) && (
            <div className="mb-5 flex items-center gap-2.5 px-4 py-3 rounded-xl bg-burgundy/[0.06] border border-burgundy/20 text-[13px] text-burgundy font-medium">
              <ThiingsIcon name="sparkles" pxSize={15} />
              {test && prefillSubstancialRef.current
                ? t('onboarding.prefilledFromDemo')
                : test
                  ? t('onboarding.prefilledFromDemoThin')
                  : t('onboarding.prefilledStep1FromGoogle', 'Restaurant info pulled from Google Maps — confirm or edit below.')}
            </div>
          )}
          {currentStep === 1 && (
            <Step1Welcome
              data={onboardingData}
              updateData={updateData}
              onNext={nextStep}
            />
          )}
          {currentStep === 2 && (test || hasPrefillFromScrape) && (
            <div className="mb-5 flex items-center gap-2.5 px-4 py-3 rounded-xl bg-burgundy/[0.06] border border-burgundy/20 text-[13px] text-burgundy font-medium">
              <ThiingsIcon name="sparkles" pxSize={15} />
              {t('onboarding.prefilledStep2')}
            </div>
          )}
          {currentStep === 2 && (
            <Step2Contact
              keepsTest={keepsTest}
              data={onboardingData}
              updateData={updateData}
              onNext={nextStep}
              onBack={prevStep}
            />
          )}
          {currentStep === 3 && (
            <Step3TablesAndSettings
              keepsTest={keepsTest}
              data={onboardingData}
              updateData={updateData}
              onNext={nextStep}
              onBack={prevStep}
            />
          )}
          {currentStep === 4 && submitError && (
            <div className="mb-4 bg-red-50 border border-red-200 rounded-xl p-4 space-y-3">
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-red-800">{t('onboarding.setupFailed')}</p>
                  {/* The previous version showed the friendly "Setup failed"
                      banner with NO indication of what actually went wrong.
                      Maria would click Try Again, hit the same error, and
                      give up. Surface the server message inline. */}
                  <p className="mt-1 text-xs text-red-700 break-words whitespace-pre-wrap">{submitError}</p>
                </div>
                <div className="flex flex-col gap-2 flex-shrink-0">
                  {/* When the backend tells us WHICH step has the bad field,
                      offer a single-click jump. The user otherwise has to
                      mentally map "Your phone is invalid" → "that lives on
                      Step 2" → click Edit on the right Review row. */}
                  {submitErrorJumpStep && submitErrorJumpStep !== currentStep && (
                    <button
                      type="button"
                      onClick={() => {
                        const stepToVisit = submitErrorJumpStep;
                        setSubmitError(null);
                        setSubmitErrorJumpStep(null);
                        goToStep(stepToVisit);
                      }}
                      className="px-4 py-2 bg-white/70 backdrop-blur-glass-chip border border-red-300 text-red-700 text-sm font-medium rounded-lg hover:bg-red-50"
                    >
                      {t('onboarding.fixOnStep', 'Fix on step {{step}}', { step: submitErrorJumpStep })}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => { setSubmitError(null); setSubmitErrorJumpStep(null); void completeOnboarding(); }}
                    className="px-4 py-2 bg-red-600 text-white text-sm font-medium rounded-lg hover:bg-red-700"
                  >
                    {t('onboarding.tryAgain')}
                  </button>
                </div>
              </div>
              {/* Human escape hatch — if Try Again keeps failing, Maria needs
                  a path to a real person, not just "try again". */}
              <p className="text-xs text-red-700/80">
                {t('onboarding.setupFailedSupport', 'Still stuck?')}{' '}
                <a
                  href="mailto:hello@seatable.one?subject=Setup%20stuck"
                  className="font-semibold underline hover:no-underline"
                >
                  hello@seatable.one
                </a>{' '}
                {t('onboarding.setupFailedSupportSuffix', "— we'll get you set up in minutes.")}
              </p>
            </div>
          )}
          {currentStep === 4 && (
            <Step4Review
              keepsTest={keepsTest}
              data={onboardingData}
              updateData={updateData}
              onBack={prevStep}
              onComplete={() => { void completeOnboarding(); }}
              isSubmitting={isSubmitting}
              submitStage={submitStage}
              goToStep={goToStep}
            />
          )}
          {currentStep === 5 && (
            <Step5ImportHistory
              onNext={() => setShowSuccessModal(true)}
            />
          )}
        </div>
      </div>
        </>
      )}

      {/* Success Modal */}
      {showSuccessModal && (
        <OnboardingSuccessModal countdown={countdown} ownReferral={ownReferral} bookingUrl={bookingUrl} setup={setupScorecard} selectedPlan={selectedPlan} />
      )}
    </div>
  );
}
