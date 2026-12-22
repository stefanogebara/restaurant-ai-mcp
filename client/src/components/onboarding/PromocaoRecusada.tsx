import { useTranslation } from 'react-i18next';
import QuemFicaComEla from '../demo/QuemFicaComEla';
import type { KeepRefusal } from '../../hooks/useDemoSession';
import type { ScrapedRestaurantData } from '../demo/RealRestaurantCard';

const COPY = {
  pt: { title: 'Ainda não dá para ficar com ela', back: 'Voltar aos meus dados', test: 'Voltar ao teste' },
  en: { title: 'You cannot keep her yet', back: 'Back to my details', test: 'Back to the test' },
  es: { title: 'Todavía no puedes quedarte con ella', back: 'Volver a mis datos', test: 'Volver a la prueba' },
} as const;

interface Props {
  reason: KeepRefusal;
  token: string;
  name: string;
  city: string;
  country?: string;
  scrapedData?: ScrapedRestaurantData | null;
  expired?: boolean;
  onBack: () => void;
}

/**
 * POST /api/demo/promote answered 403: nothing was created, and the test and the
 * sheet are as they were. The code step of a lead (`lead_code_required`) belongs
 * here, in place of QuemFicaComEla for that reason.
 */
export default function PromocaoRecusada({ reason, token, name, city, country, scrapedData, expired, onBack }: Props) {
  const { i18n } = useTranslation();
  const lang = i18n?.language || 'pt';
  const copy = COPY[lang.startsWith('es') ? 'es' : lang.startsWith('en') ? 'en' : 'pt'];
  const testHref = `/demo/${encodeURIComponent(token)}`;
  const link = 'inline-flex min-h-11 items-center text-sm text-stone-gray underline underline-offset-2 hover:text-deep-charcoal';
  return (
    <main className="mx-auto flex min-h-screen max-w-[620px] flex-col justify-center gap-6 px-6 py-12">
      <h1 className="font-serif text-3xl text-deep-charcoal text-balance">{copy.title}</h1>
      <QuemFicaComEla
        reason={reason} name={name} city={city} country={country} scrapedData={scrapedData} lang={lang} expired={expired}
        onGoToDoor={() => window.location.assign(testHref)}
      />
      <div className="flex flex-wrap gap-x-6">
        <button type="button" onClick={onBack} className={link}>{copy.back}</button>
        <a href={testHref} className={link}>{copy.test}</a>
      </div>
    </main>
  );
}
