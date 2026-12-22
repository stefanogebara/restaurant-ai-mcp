import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import QuemFicaComEla from '../demo/QuemFicaComEla';
import CodigoDoLead from './CodigoDoLead';
import { WHATSAPP_DOOR_ID } from '../../lib/testWhatsApp';
import type { KeepRefusal } from '../../hooks/useDemoSession';
import type { LeadCodeHandlers } from '../../hooks/useLeadCode';
import type { ScrapedRestaurantData } from '../demo/RealRestaurantCard';

const COPY = {
  pt: {
    title: 'Ainda não dá para ficar com ela', codeTitle: 'Falta o restaurante confirmar',
    changed: 'O número de teste desta prévia mudou, então a confirmação anterior não vale mais.',
    back: 'Voltar aos meus dados', test: 'Voltar ao teste',
  },
  en: {
    title: 'You cannot keep her yet', codeTitle: 'The restaurant has to confirm',
    changed: 'The test number of this preview changed, so the earlier confirmation no longer counts.',
    back: 'Back to my details', test: 'Back to the test',
  },
  es: {
    title: 'Todavía no puedes quedarte con ella', codeTitle: 'Falta que el restaurante confirme',
    changed: 'El número de prueba de esta vista previa cambió, así que la confirmación anterior ya no vale.',
    back: 'Volver a mis datos', test: 'Volver a la prueba',
  },
} as const;

/** Why the test was not kept, and what already happened with it. */
export interface Refusal {
  reason: KeepRefusal;
  token: string;
  /** The page already went on by itself once, and was refused again. */
  again?: boolean;
  /** The owner chose something else on this page: a late yes promotes nothing. */
  stopped?: boolean;
  /** The test phone changed while the page waited for the lead's code. */
  phoneChanged?: boolean;
}

interface Props extends Refusal {
  name: string;
  city: string;
  country?: string;
  scrapedData?: ScrapedRestaurantData | null;
  expired?: boolean;
  leadCode: LeadCodeHandlers;
  onBack: () => void;
  /** "Create my own" or "Back to the test". */
  onLeave: () => void;
}

/**
 * POST /api/demo/promote answered 403: nothing was created, and the test and the
 * sheet are as they were. For `lead_code_required`, the lead's code comes first.
 */
export default function PromocaoRecusada({
  reason, token, again, stopped, phoneChanged, name, city, country, scrapedData, expired, leadCode, onBack, onLeave,
}: Props) {
  const { i18n } = useTranslation();
  const lang = i18n?.language || 'pt';
  const copy = COPY[lang.startsWith('es') ? 'es' : lang.startsWith('en') ? 'en' : 'pt'];
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus(); }, [reason]);
  const needsCode = reason === 'lead_code_required';
  const testHref = `/demo/${encodeURIComponent(token)}`;
  const link = 'inline-flex min-h-11 items-center text-sm text-stone-gray underline underline-offset-2 hover:text-deep-charcoal';
  return (
    <main className="mx-auto flex min-h-screen max-w-[620px] flex-col justify-center gap-6 px-6 py-12">
      <h1 ref={heading} tabIndex={-1} className="font-serif text-3xl text-deep-charcoal text-balance focus:outline-none">
        {needsCode ? copy.codeTitle : copy.title}
      </h1>
      {needsCode && <CodigoDoLead token={token} lang={lang} auto={!again && !stopped} stopped={stopped} {...leadCode} />}
      {phoneChanged && <p className="text-[15px] text-amber-800">{copy.changed}</p>}
      <QuemFicaComEla
        reason={reason} name={name} city={city} country={country} scrapedData={scrapedData} lang={lang} expired={expired}
        onCreateOwn={onLeave}
        onGoToDoor={() => window.location.assign(`${testHref}#${WHATSAPP_DOOR_ID}`)}
      />
      <div className="flex flex-wrap gap-x-6">
        <button type="button" onClick={onBack} className={link}>{copy.back}</button>
        <a href={testHref} onClick={onLeave} className={link}>{copy.test}</a>
      </div>
    </main>
  );
}
