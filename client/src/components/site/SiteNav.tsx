import { Link, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import ThiingsIcon from '../common/ThiingsIcon';
import Wordmark from './Wordmark';

/**
 * A barra de navegação pública: uma cápsula de vidro flutuante, a mesma em toda
 * página aberta ao visitante (início, planos, calculadora, termos, 404).
 *
 * - `tone="dark"` fica sobre foto ou vídeo (a página inicial, o 404).
 * - `tone="light"` é a "Floating navbar" do DESIGN.md, sobre o canvas creme.
 * - `lng` fixa o idioma: a página inicial só existe em português, então a barra
 *   dela não pode mudar de língua com o navegador do visitante.
 */
interface SiteNavProps {
  tone?: 'light' | 'dark';
  lng?: string;
  /** Mostra o seletor PT/EN/ES. Só nas páginas que têm as três línguas. */
  showLanguage?: boolean;
}

export const SITE_NAV_OFFSET = 'h-[80px]';

export default function SiteNav({ tone = 'light', lng, showLanguage = false }: SiteNavProps) {
  const { t, i18n } = useTranslation(undefined, lng ? { lng } : undefined);
  const { pathname } = useLocation();
  const dark = tone === 'dark';

  const shell = dark
    ? 'bg-[rgba(24,18,15,0.7)] shadow-[inset_0_1px_0_rgba(255,255,255,0.26),inset_0_0_0_1px_rgba(255,255,255,0.1),0_10px_30px_rgba(0,0,0,0.22)]'
    : 'border border-[rgba(28,25,23,0.06)] bg-white/70 shadow-[0_1px_2px_rgba(28,25,23,0.04),0_8px_24px_rgba(28,25,23,0.06)]';
  const link = dark
    ? 'text-warm-white/75 hover:bg-white/10 hover:text-warm-white'
    : 'text-stone-gray hover:bg-deep-charcoal/[0.05] hover:text-deep-charcoal';
  const linkBase = `hidden h-10 items-center rounded-full px-3.5 text-[14px] font-medium transition-colors md:inline-flex ${link}`;

  const current = i18n.language?.startsWith('pt') ? 'PT' : i18n.language?.startsWith('es') ? 'ES' : 'EN';
  const cycleLanguage = () => {
    const next = current === 'EN' ? 'pt-BR' : current === 'PT' ? 'es' : 'en';
    void i18n.changeLanguage(next);
  };

  // Na página inicial o "Produto" é uma âncora; nas outras, leva até ela.
  const productHref = pathname === '/' ? '#produto' : '/#produto';

  return (
    <nav
      aria-label={t('landing.nav.aria', 'Principal')}
      className={`fixed left-1/2 top-[calc(14px+env(safe-area-inset-top,0px))] z-50 flex h-[52px] max-w-[calc(100%-24px)] -translate-x-1/2 items-center gap-1 rounded-full py-1.5 pl-4 pr-1.5 backdrop-blur-[20px] backdrop-saturate-[170%] md:pl-5 ${shell}`}
    >
      <Link to="/" aria-label={t('landing.nav.home', 'Seatable, início')} className="mr-1.5 flex min-h-[44px] items-center md:mr-[18px]">
        <Wordmark tone={tone} className="text-[22px]" />
      </Link>
      <a href={productHref} className={linkBase}>{t('landing.nav.product', 'Produto')}</a>
      <Link to="/precos" className={linkBase}>{t('landing.nav.pricing', 'Planos')}</Link>
      <Link to="/login" className={linkBase}>{t('landing.nav.signIn', 'Entrar')}</Link>
      {showLanguage && (
        <button
          type="button"
          onClick={cycleLanguage}
          aria-label={t('common.toggleLanguage', 'Toggle language')}
          className={`${linkBase} gap-1.5`}
        >
          <ThiingsIcon name="globe" pxSize={15} />
          {current}
        </button>
      )}
      {/* Na própria página de criar a demo, o botão levaria a ela mesma. */}
      {pathname !== '/demo/setup' && (
      <Link
        to="/demo/setup"
        className="ml-2 inline-flex h-10 items-center whitespace-nowrap rounded-full bg-burgundy px-[18px] text-[14px] font-semibold text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.28)] transition-colors hover:bg-burgundy-dark"
      >
        {t('landing.nav.seeMyRestaurant', 'Ver meu restaurante')}
      </Link>
      )}
    </nav>
  );
}
