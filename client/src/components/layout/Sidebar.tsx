import { Link, useLocation, useNavigate } from 'react-router-dom';
import ThiingsIcon from '../common/ThiingsIcon';
import { useState, useRef, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { useSidebar } from '../../contexts/SidebarContext';
import { useSubscription } from '../../hooks/useSubscription';
import { useAuth } from '../../contexts/AuthContext';
import { useRestaurantSettings } from '../../hooks/useRestaurantSettings';
import { usePermission } from '../../hooks/usePermission';
import { hasFeatureAccess, type PlanType } from '../../config/planFeatures';
import { ASK_AI_PATH, NAV_GROUPS, groupForPath } from './navGroups';
import { languageOptions, preloadAndSwitchLanguage } from '../../i18n/config';
import { LS_LANGUAGE } from '../../config/localStorageKeys';
import { useDialogLifecycle } from '../../hooks/useDialogLifecycle';

export default function Sidebar() {
  const location = useLocation();
  const navigate = useNavigate();
  const { isCollapsed, setIsCollapsed } = useSidebar();
  const subscription = useSubscription();
  const { user, signOut } = useAuth();
  const { can } = usePermission();
  const { i18n, t } = useTranslation();
  const isSubscriptionLoading = subscription.isLoading;
  const planType = (subscription.data?.subscription?.plan?.toLowerCase() ?? 'free') as PlanType;
  const [isMobileOpen, setIsMobileOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isLanguageOpen, setIsLanguageOpen] = useState(false);
  const settingsRef = useRef<HTMLDivElement>(null);
  const mobileDialogRef = useRef<HTMLDivElement>(null);
  useDialogLifecycle(mobileDialogRef, () => setIsMobileOpen(false), isMobileOpen);

  useEffect(() => {
    if (!isMobileOpen || typeof window.matchMedia !== 'function') return;
    const desktop = window.matchMedia('(min-width: 1024px)');
    const closeOnDesktop = () => { if (desktop.matches) setIsMobileOpen(false); };
    desktop.addEventListener('change', closeOnDesktop);
    closeOnDesktop();
    return () => desktop.removeEventListener('change', closeOnDesktop);
  }, [isMobileOpen]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (settingsRef.current && !settingsRef.current.contains(event.target as Node)) {
        setIsSettingsOpen(false);
        setIsLanguageOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleLanguageChange = async (langCode: string) => {
    await preloadAndSwitchLanguage(langCode);
    localStorage.setItem(LS_LANGUAGE, langCode);
    setIsLanguageOpen(false);
  };

  const handleLogout = async () => {
    try {
      await signOut();
      navigate('/');
    } catch (error) {
      console.error('Logout failed:', error);
    }
  };

  const currentLanguage = languageOptions.find(l => l.code === i18n.language) || languageOptions[0];

  const activeGroup = groupForPath(location.pathname)?.key;
  const onAskAI = location.pathname.startsWith(ASK_AI_PATH);
  const itemClass = (active: boolean) => `
    flex items-center gap-3 transition-all duration-150
    ${isCollapsed ? 'justify-center px-6 py-3' : 'px-6 py-3'}
    ${active
      ? 'text-deep-charcoal bg-deep-charcoal/[0.06] border-l-2 border-l-deep-charcoal font-medium'
      : 'text-warm-stone hover:text-deep-charcoal hover:bg-deep-charcoal/[0.04] border-l-2 border-l-transparent'
    }
  `;

  // Prefer the restaurant name (brand identity) over the auth email in the
  // sidebar — caught in 2026-05-17 audit: post-onboarding owners saw their
  // signup email instead of "Mocotó" right after the most emotional moment
  // of setup. Falls back to email-prefix while the config query is loading
  // or on routes that don't have an associated restaurant (e.g. /onboarding).
  const { data: restaurantSettings } = useRestaurantSettings();
  const restaurantName = restaurantSettings?.restaurant_name?.trim();
  const userName = restaurantName || user?.user_metadata?.full_name || user?.email?.split('@')[0] || 'User';
  const userEmail = user?.email || 'Not signed in';

  return (
    <>
      {/* Mobile Overlay */}
      {isMobileOpen && (
        <div
          className="lg:hidden fixed inset-0 bg-black/60 backdrop-blur-sm z-40"
          onClick={() => setIsMobileOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside
        id="dashboard-sidebar"
        className={`
          app-sidebar fixed top-0 left-0 h-full z-40 bg-warm-white lg:overflow-hidden
          lg:bg-white/60 lg:backdrop-blur-xl
          border-r border-deep-charcoal/[0.08]
          transition-[transform,width] duration-300 ease-in-out
          ${isCollapsed ? 'w-20' : 'w-[244px]'}
          ${isMobileOpen ? 'visible translate-x-0' : 'invisible -translate-x-full'}
          lg:visible lg:translate-x-0
        `}
      >
        <div ref={mobileDialogRef} tabIndex={-1} role={isMobileOpen ? 'dialog' : undefined}
          aria-modal={isMobileOpen ? true : undefined} aria-label={isMobileOpen ? t('common.more') : undefined}
          className="flex flex-col h-full focus:outline-none">
          {/* Logo */}
          <div className={`py-6 flex items-center ${isCollapsed ? 'flex-col gap-3 px-0' : 'justify-between px-6'}`}>
            {!isCollapsed ? (
              <h1 className="font-serif text-[22px] text-deep-charcoal tracking-tight">
                seatable<span className="text-burgundy">.</span>
              </h1>
            ) : (
              <h1 className="font-serif text-[22px] text-deep-charcoal tracking-tight mx-auto">
                S<span className="text-burgundy">.</span>
              </h1>
            )}
            <button
              onClick={() => setIsCollapsed(!isCollapsed)}
              aria-expanded={!isCollapsed}
              aria-label={isCollapsed ? "Expand sidebar" : "Collapse sidebar"}
              className="hidden lg:block p-1.5 hover:bg-deep-charcoal/[0.05] rounded-lg transition-colors text-warm-stone hover:text-deep-charcoal focus:outline-none focus:ring-2 focus:ring-deep-charcoal/30"
            >
              <span className={`inline-flex transition-transform ${isCollapsed ? 'rotate-180' : ''}`}>
                <ThiingsIcon name="chevron-left" pxSize={18} />
              </span>
            </button>
            <button
              type="button"
              onClick={() => setIsMobileOpen(false)}
              aria-label={t('common.closeMenu')}
              className="lg:hidden p-2 text-deep-charcoal rounded-lg focus:outline-none focus:ring-2 focus:ring-deep-charcoal/30"
            >
              <ThiingsIcon name="close" pxSize={20} />
            </button>
          </div>

          {/* Navigation */}
          <nav aria-label="Main navigation" className="flex-1 overflow-y-auto">
            {/* Ask the Manager AI: an action, not a place (menu of five, 2026-11-22). */}
            <div className={isCollapsed ? 'px-4 mb-5' : 'px-5 mb-6'}>
              <Link
                to={ASK_AI_PATH}
                onClick={() => setIsMobileOpen(false)}
                aria-current={onAskAI ? 'page' : undefined}
                title={isCollapsed ? t('navigation.askAI', 'Ask the AI') : undefined}
                aria-label={isCollapsed ? t('navigation.askAI', 'Ask the AI') : undefined}
                className={`flex items-center gap-2.5 rounded-full border transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-deep-charcoal/30 ${
                  isCollapsed ? 'justify-center p-3' : 'px-4 py-2.5'
                } ${onAskAI ? 'border-deep-charcoal/20 bg-deep-charcoal/[0.07] text-deep-charcoal' : 'border-deep-charcoal/10 bg-white/70 text-deep-charcoal/80 hover:bg-white hover:text-deep-charcoal'}`}
              >
                <ThiingsIcon name="message-circle" pxSize={16} />
                {!isCollapsed && <span className="text-sm">{t('navigation.askAI', 'Ask the AI')}</span>}
              </Link>
            </div>

            <div className="space-y-1">
              {NAV_GROUPS.map((group) => {
                const label = t(group.labelKey, group.label);
                const active = activeGroup === group.key;
                const hasAccess = !group.requiredFeature || hasFeatureAccess(planType, group.requiredFeature);
                const isLocked = isSubscriptionLoading ? false : !hasAccess;

                if (isLocked) {
                  // Audit BUG #10: a locked item leads to the plan page, never a dead end.
                  return (
                    <Link
                      key={group.key}
                      to="/subscription/manage"
                      onClick={() => setIsMobileOpen(false)}
                      className={`
                        w-full flex items-center gap-3 text-left transition-all duration-150
                        opacity-60 hover:opacity-100 hover:bg-deep-charcoal/[0.04] text-warm-stone hover:text-deep-charcoal
                        ${isCollapsed ? 'justify-center px-6 py-3' : 'px-6 py-3'}
                      `}
                      title={isCollapsed
                        ? `${label} - ${t('navigation.upgradeToUnlock', 'Upgrade to unlock')}`
                        : t('navigation.upgradePlanToUnlock', 'Upgrade to Professional plan to unlock')}
                      aria-label={`${label} - ${t('navigation.lockedFeature', 'Locked feature')}`}
                    >
                      <span className="w-1.5 h-1.5 rounded-full bg-current opacity-40 flex-shrink-0" />
                      {!isCollapsed && (
                        <span className="text-sm flex items-center gap-2">
                          {label}
                          <ThiingsIcon name="lock" pxSize={10} />
                        </span>
                      )}
                    </Link>
                  );
                }

                return (
                  <Link
                    key={group.key}
                    to={group.path}
                    onClick={() => setIsMobileOpen(false)}
                    aria-current={active ? 'page' : undefined}
                    aria-label={isCollapsed ? label : undefined}
                    className={itemClass(active)}
                    title={isCollapsed ? label : undefined}
                  >
                    <span className={`w-1.5 h-1.5 rounded-full flex-shrink-0 transition-colors ${active ? 'bg-deep-charcoal' : 'bg-current opacity-40'}`} />
                    {!isCollapsed && <span className="text-sm">{label}</span>}
                  </Link>
                );
              })}
            </div>
          </nav>

          {/* User Footer */}
          <div className="border-t border-deep-charcoal/[0.08]" ref={settingsRef}>
            <button
              onClick={() => setIsSettingsOpen(!isSettingsOpen)}
              className={`
                w-full p-5 flex items-center gap-2.5 hover:bg-deep-charcoal/[0.04] transition-all duration-200
                ${isCollapsed ? 'justify-center' : ''}
              `}
              title={isCollapsed ? userName : undefined}
            >
              {user?.user_metadata?.avatar_url ? (
                <img
                  src={user.user_metadata.avatar_url}
                  alt="Profile"
                  className="w-8 h-8 rounded-full flex-shrink-0"
                />
              ) : (
                <div className="w-8 h-8 rounded-full bg-gradient-to-br from-burgundy to-rose-700 flex-shrink-0" />
              )}
              {!isCollapsed && (
                <>
                  <div className="flex-1 min-w-0 text-left">
                    <p className="text-[13px] font-medium text-deep-charcoal/80 truncate">
                      {userName}
                    </p>
                    <p className="text-xs text-warm-stone truncate">
                      {userEmail}
                    </p>
                  </div>
                  <span className={`inline-flex transition-transform text-warm-stone ${isSettingsOpen ? '' : 'rotate-180'}`}>
                    <ThiingsIcon name="chevron-up" pxSize={14} />
                  </span>
                </>
              )}
            </button>

            {/* Settings Dropdown */}
            {isSettingsOpen && (
              <div className={`
                absolute bottom-20 bg-white border border-deep-charcoal/10 rounded-2xl shadow-[0_12px_32px_rgba(28,25,23,0.14)] overflow-hidden
                ${isCollapsed ? 'left-full ml-1 w-56' : 'left-4 right-4'}
              `}>
                {/* Language Selector */}
                <div className="relative">
                  <button
                    onClick={() => setIsLanguageOpen(!isLanguageOpen)}
                    className="w-full px-4 py-3 flex items-center gap-3 hover:bg-deep-charcoal/[0.05] transition-colors text-left text-deep-charcoal/80"
                  >
                    <ThiingsIcon name="globe" pxSize={16} />
                    <span className="flex-1 text-sm">{t('common.language')}</span>
                    <span className="text-sm text-warm-stone">{currentLanguage.flag} {currentLanguage.name}</span>
                  </button>

                  {isLanguageOpen && (
                    <div className="border-t border-deep-charcoal/[0.08] bg-soft-gray">
                      {languageOptions.map((lang) => (
                        <button
                          key={lang.code}
                          onClick={() => handleLanguageChange(lang.code)}
                          className={`
                            w-full px-4 py-2 flex items-center gap-3 hover:bg-deep-charcoal/[0.05] transition-colors text-left text-sm
                            ${i18n.language === lang.code ? 'bg-deep-charcoal/[0.06] text-deep-charcoal font-medium' : 'text-warm-stone'}
                          `}
                        >
                          <span className="text-lg">{lang.flag}</span>
                          <span>{lang.name}</span>
                          {i18n.language === lang.code && (
                            <ThiingsIcon name="green-check" pxSize={14} className="ml-auto text-emerald-600" />
                          )}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div className="border-t border-deep-charcoal/[0.08]" />

                {/* Restaurant Settings */}
                <Link
                  to="/host-dashboard/settings"
                  onClick={() => setIsSettingsOpen(false)}
                  className="w-full px-4 py-3 flex items-center gap-3 hover:bg-deep-charcoal/[0.05] transition-colors text-deep-charcoal/80"
                >
                  <ThiingsIcon name="settings" pxSize={16} />
                  <span className="text-sm">{t('navigation.restaurantSettings', 'Restaurant Settings')}</span>
                </Link>

                {/* Integrations */}
                <Link
                  to="/host-dashboard/integrations"
                  onClick={() => setIsSettingsOpen(false)}
                  className="w-full px-4 py-3 flex items-center gap-3 hover:bg-deep-charcoal/[0.05] transition-colors text-deep-charcoal/80"
                >
                  <ThiingsIcon name="link" pxSize={16} />
                  <span className="text-sm">{t('navigation.integrations', 'Integrations')}</span>
                </Link>

                {/* Subscription & Billing — owner only. Audit found this was
                    only reachable via the Manager-AI upsell link, leaving
                    paying customers with no in-app path to manage their plan,
                    view the trial expiry, or open the Stripe portal. */}
                {can('manageSubscription') && (
                  <Link
                    to="/subscription/manage"
                    onClick={() => setIsSettingsOpen(false)}
                    className="w-full px-4 py-3 flex items-center gap-3 hover:bg-deep-charcoal/[0.05] transition-colors text-deep-charcoal/80"
                  >
                    <ThiingsIcon name="credit-card" pxSize={16} />
                    <span className="text-sm">{t('navigation.subscription', 'Subscription & Billing')}</span>
                  </Link>
                )}

                <div className="border-t border-deep-charcoal/[0.08]" />

                {/* Logout */}
                <button
                  onClick={handleLogout}
                  className="w-full px-4 py-3 flex items-center gap-3 hover:bg-red-600/10 text-red-600 transition-colors"
                >
                  <ThiingsIcon name="logout" pxSize={16} />
                  <span className="text-sm">{t('common.signOut')}</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </aside>

      {/* Mobile Bottom Navigation Bar */}
      <nav
        className="app-sidebar lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-warm-white/95 backdrop-blur-xl border-t border-deep-charcoal/[0.08] safe-area-bottom"
        aria-label="Mobile navigation"
      >
        <div className="flex items-center justify-around px-2 py-1 pb-[max(0.25rem,env(safe-area-inset-bottom))]">
          {([
            { path: '/host-dashboard/simple', label: t('navigation.today', 'Today'), icon: 'layout-dashboard', active: activeGroup === 'today' },
            { path: '/host-dashboard/floor-plan', label: t('navigation.floor', 'Floor'), icon: 'table', active: activeGroup === 'floor' },
            { path: ASK_AI_PATH, label: t('navigation.askAIShort', 'Ask'), icon: 'message-circle', active: onAskAI },
            { path: '/host-dashboard/settings', label: t('navigation.settingsGroup', 'Settings'), icon: 'settings', active: activeGroup === 'settings' },
          ] as const).map((item) => (
            <Link
              key={item.path}
              to={item.path}
              aria-current={item.active ? 'page' : undefined}
              className={`flex flex-col items-center gap-0.5 px-3 py-2 rounded-lg transition-colors min-w-[60px] ${
                item.active ? 'text-deep-charcoal' : 'text-warm-stone active:text-deep-charcoal'
              }`}
            >
              <ThiingsIcon name={item.icon} pxSize={20} />
              <span className="text-[10px] font-medium leading-tight">{item.label}</span>
              {item.active && <span className="w-1 h-1 rounded-full bg-deep-charcoal" />}
            </Link>
          ))}
          <button
            type="button"
            onClick={() => setIsMobileOpen(true)}
            aria-controls="dashboard-sidebar"
            aria-expanded={isMobileOpen}
            className="flex flex-col items-center gap-0.5 px-3 py-2 rounded-lg transition-colors min-w-[60px] text-warm-stone active:text-deep-charcoal"
          >
            <ThiingsIcon name="menu" pxSize={20} />
            <span className="text-[10px] font-medium leading-tight">{t('common.more', 'More')}</span>
          </button>
        </div>
      </nav>
    </>
  );
}
