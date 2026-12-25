import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import SiteNav from '../components/site/SiteNav';

/**
 * O 404 fala a língua da página inicial: a mesa vazia depois do serviço, o título
 * em serif sobre a foto escura, a mesma barra de navegação. "Esta mesa está vazia"
 * é o título; "Página não encontrada" fica no rótulo acima, para quem precisa do sinal.
 */
export default function NotFound() {
  const { t } = useTranslation();
  const chip =
    'inline-flex min-h-[40px] items-center rounded-[46px] border border-white/15 bg-white/[0.08] px-3.5 text-[13px] text-warm-white/85 backdrop-blur-md transition-colors hover:bg-white/15';

  return (
    <div className="relative min-h-[100svh] overflow-hidden bg-[#0a0908] text-warm-white">
      <SiteNav tone="dark" />

      <img
        src="/images/landing-glass/close-3.jpg"
        alt=""
        className="absolute inset-x-0 bottom-0 h-[40%] w-full object-cover object-[74%_50%] md:inset-y-0 md:left-auto md:right-0 md:h-full md:w-[78%] md:object-[100%_50%]"
      />
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-[linear-gradient(180deg,#0a0908_0%,#0a0908_60%,rgba(10,9,8,0)_74%,rgba(8,6,5,0.5)_100%)] md:bg-[linear-gradient(90deg,rgba(8,6,5,0.94)_0%,rgba(8,6,5,0.7)_42%,rgba(8,6,5,0)_72%)]"
      />

      <main className="relative z-10 mx-auto flex min-h-[100svh] max-w-[1440px] flex-col justify-start px-6 pt-32 sm:px-16 md:justify-center md:pt-0">
        <p className="text-[12px] font-semibold uppercase tracking-[0.14em] text-warm-white/60">
          404 · {t('notFound.title')}
        </p>
        <h1 className="mt-4 max-w-[12ch] font-serif text-[clamp(2.8rem,6vw,5.4rem)] leading-[0.98] tracking-[-0.02em]">
          {t('notFound.preTitle', 'Esta mesa está vazia')}.
        </h1>
        <p className="mt-5 max-w-[420px] text-[17px] leading-relaxed text-warm-white/75">
          {t('notFound.description')}
        </p>

        <div className="mt-9 flex flex-wrap gap-3">
          <Link
            to="/"
            className="inline-flex h-[52px] items-center rounded-full bg-burgundy px-7 text-[15px] font-semibold text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.28)] transition-colors hover:bg-burgundy-dark"
          >
            {t('notFound.goHome')}
          </Link>
          <button
            type="button"
            onClick={() => {
              // history.back() não faz nada para quem chegou por link externo ou
              // aba nova: nesse caso volta para o início.
              if (window.history.length > 1) window.history.back();
              else window.location.href = '/';
            }}
            className="inline-flex h-[52px] items-center rounded-full border border-white/20 px-7 text-[15px] font-medium text-warm-white/85 transition-colors hover:bg-white/10"
          >
            {t('notFound.goBack')}
          </button>
        </div>

        <div className="mt-8 flex flex-wrap items-center gap-2">
          <span className="basis-full text-[13px] text-warm-white/55 sm:mr-1 sm:basis-auto">{t('notFound.suggestionsLabel', 'Procurando algo?')}</span>
          <Link to="/host-dashboard/simple" className={chip}>{t('notFound.suggestDashboard', 'Painel')}</Link>
          <Link to="/host-dashboard/settings" className={chip}>{t('notFound.suggestSettings', 'Configurações')}</Link>
          <Link to="/login" className={chip}>{t('notFound.suggestSignIn', 'Entrar')}</Link>
        </div>
      </main>

      <footer className="absolute inset-x-0 bottom-0 z-10 px-6 pb-6 sm:px-16">
        <p className="text-[13px] text-warm-white/50">{t('notFound.copyright')}</p>
      </footer>
    </div>
  );
}
