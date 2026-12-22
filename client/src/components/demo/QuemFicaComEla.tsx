import { useEffect, useRef, useState } from 'react';
import type { ScrapedRestaurantData } from './RealRestaurantCard';
import type { KeepRefusal } from '../../hooks/useDemoSession';

const COPY = {
  pt: {
    title: 'Quem fica com ela',
    lead_phone_required: 'Esta prévia foi feita para um restaurante específico. Para ficar com ela, confirme o WhatsApp em que falamos com vocês. Ou crie a sua.',
    lead_without_mobile: 'Esta prévia foi feita para um restaurante específico e não temos um celular para confirmar que é você. Crie a sua para ficar com ela.',
    lead_code_required: 'Não é do restaurante desta prévia, ou não tem como usar esse WhatsApp? Crie a sua.',
    expired: 'Esta prévia foi feita para um restaurante específico e o teste terminou. Crie a sua para continuar.',
    whatsapp: 'Confirmar meu WhatsApp',
    own: 'Criar a minha',
    creating: 'Criando…',
    failed: 'Não conseguimos criar agora. Tente de novo.',
    limited: (min: number) => `Muitos testes criados a partir desta conexão. Tente de novo em ${min} ${min === 1 ? 'minuto' : 'minutos'}.`,
  },
  en: {
    title: 'Who keeps her',
    lead_phone_required: 'This preview was made for one specific restaurant. To keep her, confirm the WhatsApp number we reached you on. Or create your own.',
    lead_without_mobile: 'This preview was made for one specific restaurant and we have no mobile number to confirm it is you. Create your own to keep her.',
    lead_code_required: 'Not from the restaurant of this preview, or no way to use that WhatsApp? Create your own.',
    expired: 'This preview was made for one specific restaurant and the test is over. Create your own to continue.',
    whatsapp: 'Confirm my WhatsApp',
    own: 'Create my own',
    creating: 'Creating…',
    failed: 'We could not create it right now. Try again.',
    limited: (min: number) => `Too many tests created from this connection. Try again in ${min} minute${min === 1 ? '' : 's'}.`,
  },
  es: {
    title: 'Quién se queda con ella',
    lead_phone_required: 'Esta vista previa se hizo para un restaurante concreto. Para quedarte con ella, confirma el WhatsApp en el que te escribimos. O crea la tuya.',
    lead_without_mobile: 'Esta vista previa se hizo para un restaurante concreto y no tenemos un móvil para confirmar que eres tú. Crea la tuya para quedártela.',
    lead_code_required: '¿No eres del restaurante de esta vista previa, o no puedes usar ese WhatsApp? Crea la tuya.',
    expired: 'Esta vista previa se hizo para un restaurante concreto y la prueba terminó. Crea la tuya para continuar.',
    whatsapp: 'Confirmar mi WhatsApp',
    own: 'Crear la mía',
    creating: 'Creando…',
    failed: 'No pudimos crearla ahora. Inténtalo de nuevo.',
    limited: (min: number) => `Demasiadas pruebas creadas desde esta conexión. Vuelve a intentarlo en ${min} ${min === 1 ? 'minuto' : 'minutos'}.`,
  },
} as const;

interface Props {
  reason: KeepRefusal;
  name: string;
  city: string;
  country?: string;
  scrapedData?: ScrapedRestaurantData | null;
  lang: string;
  /** The test is over: its WhatsApp door is shut, so the phone cannot be confirmed any more. */
  expired?: boolean;
  onGoToDoor: () => void;
  /** "Create my own" was pressed, before the request. */
  onCreateOwn?: () => void;
}

const BUTTON = 'min-h-11 rounded-full px-5 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-deep-charcoal/50 aria-disabled:opacity-50';
// DESIGN.md: the primary CTA is a filled burgundy pill; the other one is outlined.
const PRIMARY = `${BUTTON} bg-burgundy text-white hover:bg-burgundy-dark`;
const SECONDARY = `${BUTTON} border border-deep-charcoal/40 bg-white text-deep-charcoal hover:bg-soft-gray`;

/** Shown when this test cannot become the visitor's: why, and the ways out. */
export default function QuemFicaComEla({ reason, name, city, country, scrapedData, lang, expired = false, onGoToDoor, onCreateOwn }: Props) {
  const copy = COPY[lang.startsWith('es') ? 'es' : lang.startsWith('en') ? 'en' : 'pt'];
  // Under the code step (PromocaoRecusada), which has the main button and still works on an expired test.
  const underCode = reason === 'lead_code_required';
  const canConfirmPhone = reason === 'lead_phone_required' && !expired;
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // State arrives too late to stop a double click.
  const inFlight = useRef(false);
  // "Back" from the new test: the browser may bring this page back as it was left.
  useEffect(() => {
    const unlock = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      inFlight.current = false;
      setCreating(false);
    };
    window.addEventListener('pageshow', unlock);
    return () => window.removeEventListener('pageshow', unlock);
  }, []);

  async function createOwn() {
    if (inFlight.current) return;
    inFlight.current = true;
    onCreateOwn?.();
    setCreating(true);
    setError(null);
    let message: string = copy.failed;
    try {
      const res = await fetch(`${import.meta.env.VITE_API_BASE_URL || '/api'}/demo/create`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          restaurant_name: name,
          city,
          country,
          cuisine_type: (scrapedData as { cuisine_type?: string } | null | undefined)?.cuisine_type ?? 'Restaurant',
          scraped_data: scrapedData,
          demo_language: lang,
          demo_timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        }),
      });
      const result = await res.json().catch(() => null);
      const url = String(result?.demo_url || '');
      if (res.ok && url.startsWith('/demo/')) {
        // A full load: nothing of this test carries into the new one. Stays locked.
        window.location.assign(url);
        return;
      }
      if (res.status === 429) message = copy.limited(Math.max(1, Math.ceil(Number(result?.retryAfter || 0) / 60)));
    } catch {
      // Network failure: the generic message.
    }
    setError(message);
    setCreating(false);
    inFlight.current = false;
  }

  return (
    <section aria-label={copy.title} className={underCode ? 'border-t hairline pt-6' : 'liquid-capsule p-6 sm:p-7'}>
      <p className="text-[12px] font-semibold uppercase tracking-[0.14em] text-muted-stone">{copy.title}</p>
      <p className={`mt-2 max-w-2xl text-[15px] ${underCode ? 'text-stone-gray' : 'text-amber-800'}`}>{copy[expired && !underCode ? 'expired' : reason]}</p>
      <div className="mt-4 flex flex-col gap-3 sm:flex-row">
        {canConfirmPhone && (
          <button
            type="button"
            onClick={onGoToDoor}
            className={PRIMARY}
          >
            {copy.whatsapp}
          </button>
        )}
        <button
          type="button"
          onClick={createOwn}
          aria-disabled={creating}
          className={canConfirmPhone || underCode ? SECONDARY : PRIMARY}
        >
          {creating ? copy.creating : copy.own}
        </button>
      </div>
      <p role="status" className="sr-only">{creating ? copy.creating : ''}</p>
      {error && <p role="alert" className="mt-3 text-sm text-amber-800">{error}</p>}
    </section>
  );
}
