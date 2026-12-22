/**
 * Welcome Page - Smart Redirect
 *
 * After login, checks the user's onboarding status:
 * - Has restaurant_config → redirect to dashboard
 * - No restaurant_config → redirect to onboarding
 *
 * Shows a loading spinner while checking.
 */

import { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../contexts/AuthContext';
import { getOnboardingStatus } from '../lib/onboardingStatus';
import { dropPendingDemo, findTestFate, readPendingDemo, rememberPendingDemo } from '../lib/pendingDemo';
import TesteNaoGuardado from '../components/onboarding/TesteNaoGuardado';
import { parseBillingPlan, readBillingPlan, rememberBillingPlan, withBillingPlan } from '../lib/billingHandoff';

export default function Welcome() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { t } = useTranslation();
  const { user, loading: authLoading } = useAuth();
  const [checking, setChecking] = useState(true);
  // Falha na consulta do config: erro real em vez de segundo onboarding.
  const [lookupFailed, setLookupFailed] = useState(false);
  // The account has a restaurant and a test that is not it.
  const [notKept, setNotKept] = useState<{ token: string; name: string; panelHref: string } | null>(null);

  const noticeShown = useRef(false);

  useEffect(() => {
    // A renewed sign-in runs this again: the notice stays until the owner has read it.
    if (authLoading || noticeShown.current) return;

    if (!user) {
      navigate(withBillingPlan('/login', parseBillingPlan(params.get('plan'))), { replace: true });
      return;
    }

    // Did the user come from a test ("Ficar com ela")?
    // Read from URL params first (Google OAuth carry-through), then localStorage
    // fallback (email/password login, or returning post-onboarding).
    const selectedPlan = parseBillingPlan(params.get('plan'));
    if (selectedPlan) rememberBillingPlan(user.id, selectedPlan);
    const fromDemo = params.get('from') === 'demo';
    const urlToken = params.get('token');
    // The address is cleaned below, so a token that came only there is stored first.
    if (fromDemo && urlToken) rememberPendingDemo(urlToken);
    const demoToken = (fromDemo && urlToken) || readPendingDemo();
    // H8: honour the `next` param set by Login.tsx so an OAuth round-trip
    // returns the user to the page they originally tried to visit.
    const nextRaw = params.get('next');
    // Only allow same-origin paths (defends against open-redirect via `next`)
    const nextPath = nextRaw && nextRaw.startsWith('/') && !nextRaw.startsWith('//') && !nextRaw.includes('\\') ? nextRaw : null;

    // Clean up demo / next params from the URL immediately (before async work)
    if ((fromDemo && urlToken) || nextPath) {
      window.history.replaceState(window.history.state, '', withBillingPlan('/welcome', selectedPlan));
    }

    let cancelled = false;

    // Check if user has completed onboarding (has restaurant_config)
    const checkOnboardingStatus = async () => {
      try {
        const { restaurant, needs_recovery } = await getOnboardingStatus();
        if (cancelled) return;

        if (restaurant) {
          // Priority: a setup to finish, then `next=` (the page the user wanted).
          const destination = needs_recovery
            ? withBillingPlan('/onboarding', selectedPlan ?? readBillingPlan(user.id))
            : nextPath || (selectedPlan
              ? withBillingPlan('/subscription/manage', selectedPlan)
              : '/host-dashboard/simple');
          // One restaurant for each account. A pending test either already became
          // this one, and then there is nothing to say, or it was not kept.
          if (demoToken) {
            const fate = await findTestFate(demoToken);
            if (cancelled) return;
            if (fate.kind !== 'unknown') dropPendingDemo(demoToken);
            if (fate.kind === 'not_kept') {
              noticeShown.current = true;
              setNotKept({ token: demoToken, name: fate.name, panelHref: destination });
              return;
            }
          }
          navigate(destination, { replace: true });
        } else {
          // No restaurant config → needs onboarding.
          // A pending test stays in localStorage: the sheet there turns it into
          // the restaurant.
          navigate(withBillingPlan('/onboarding', selectedPlan ?? readBillingPlan(user.id)), { replace: true });
        }
      } catch (err) {
        // NÃO despejar em /onboarding (G3.3). Se a consulta falha para um dono
        // que JÁ tem restaurante, mandá-lo ao wizard fazia o submit cair no
        // branch de UPDATE silencioso e sobrescrever o restaurante vivo com o
        // conteúdo de um wizard novo. Um erro de rede não pode custar o
        // restaurante de ninguém: mostramos o erro e oferecemos tentar de
        // novo. (O backend também passou a barrar isso com 409.)
        if (cancelled) return;
        console.error('[Welcome] onboarding status lookup failed', err);
        setLookupFailed(true);
      } finally {
        if (!cancelled) setChecking(false);
      }
    };

    checkOnboardingStatus();
    return () => { cancelled = true; };
  }, [user, authLoading, navigate, params]);

  if (notKept) return <TesteNaoGuardado {...notKept} />;

  if (lookupFailed) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-4 px-6 text-center">
        <div className="font-serif text-2xl text-deep-charcoal">
          seatable<span className="text-burgundy">.</span>
        </div>
        <p role="alert" className="text-[15px] text-deep-charcoal max-w-sm">
          {t('welcome.lookupFailed')}
        </p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="px-6 py-2.5 bg-burgundy hover:bg-burgundy-dark text-white text-sm font-semibold rounded-[100px] transition-colors"
        >
          {t('welcome.lookupRetry')}
        </button>
      </div>
    );
  }

  // Show loading while checking
  if (authLoading || checking) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-4">
        <div className="font-serif text-2xl text-deep-charcoal opacity-50">
          seatable<span className="text-burgundy">.</span>
        </div>
        <div aria-hidden="true" className="animate-spin rounded-full h-8 w-8 border-2 border-border-gray border-t-burgundy"></div>
        <p role="status" className="text-sm text-stone-gray font-light">{t('common.settingUp')}</p>
      </div>
    );
  }

  return null;
}
