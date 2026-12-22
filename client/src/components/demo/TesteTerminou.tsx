import { Link } from 'react-router-dom';
import type { UpcomingReservation } from '../../types/host.types';

const COPY = {
  pt: {
    title: 'O teste terminou',
    body: 'A conversa, a ligação e o WhatsApp do teste estão fechados. O restaurante e as reservas continuam aqui.',
    keep: 'Ficar com ela', bookings: 'Reservas do teste', people: (n: number) => (n === 1 ? '1 pessoa' : `${n} pessoas`),
    example: 'exemplo', whatsapp: 'O teste no WhatsApp está fechado.', manager: 'A IA do gerente fechou junto com o teste.',
  },
  en: {
    title: 'The test is over',
    body: 'The chat, the call and the WhatsApp test are closed. The restaurant and its bookings are still here.',
    keep: 'Keep her', bookings: 'Bookings of the test', people: (n: number) => (n === 1 ? '1 person' : `${n} people`),
    example: 'example', whatsapp: 'The WhatsApp test is closed.', manager: 'The Manager AI closed with the test.',
  },
  es: {
    title: 'La prueba terminó',
    body: 'El chat, la llamada y el WhatsApp de la prueba están cerrados. El restaurante y las reservas siguen aquí.',
    keep: 'Quedarme con ella', bookings: 'Reservas de la prueba', people: (n: number) => (n === 1 ? '1 persona' : `${n} personas`),
    example: 'ejemplo', whatsapp: 'La prueba en WhatsApp está cerrada.', manager: 'La IA del gerente se cerró con la prueba.',
  },
} as const;
const copyFor = (lang: string) => COPY[lang.startsWith('es') ? 'es' : lang.startsWith('en') ? 'en' : 'pt'];

/** In place of a view that belongs to the test. */
export function ParteFechada({ lang, part }: { lang: string; part: 'whatsapp' | 'manager' }) {
  return <p className="text-[15px] text-amber-800">{copyFor(lang)[part]}</p>;
}

interface Props {
  lang: string;
  reservations: UpcomingReservation[];
  /** Null when the visitor may not keep this test: QuemFicaComEla gives the way on. */
  keepHref: string | null;
  onKeep: () => void;
}

/** Day 7 has passed: what is closed, what is still here, and how to keep it. */
export default function TesteTerminou({ lang, reservations, keepHref, onKeep }: Props) {
  const copy = copyFor(lang);
  // The panel's own list shows today and this week only; by now these are in the
  // past. The bookings the visitor made come before the examples.
  const rows = [...reservations].sort((a, b) => Number(Boolean(a.is_seed)) - Number(Boolean(b.is_seed)));
  return (
    <>
      <section aria-label={copy.title}>
        <h2 className="font-serif text-2xl text-deep-charcoal">{copy.title}</h2>
        <p className="mt-2 max-w-[62ch] text-[15px] text-amber-800">{copy.body}</p>
        {keepHref && (
          <Link
            to={keepHref}
            onClick={onKeep}
            className="mt-4 inline-flex min-h-11 items-center rounded-full bg-burgundy px-6 text-sm font-medium text-white hover:bg-burgundy-dark focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-deep-charcoal/50"
          >
            {copy.keep}
          </Link>
        )}
      </section>
      {rows.length > 0 && (
        <section aria-label={copy.bookings}>
          <p className="text-[12px] font-semibold uppercase tracking-[0.14em] text-muted-stone">{copy.bookings}</p>
          <ul className="mt-2">
            {rows.map((r) => (
              <li key={r.reservation_id} className="flex flex-wrap items-baseline justify-between gap-x-4 border-t hairline py-3 text-[15px]">
                <span className="text-deep-charcoal">
                  {r.customer_name}
                  {r.is_seed && <span className="ml-2 text-[13px] text-muted-stone">{copy.example}</span>}
                </span>
                <span className="text-stone-gray tabular-nums">
                  {r.date.split('-').reverse().slice(0, 2).join('/')} · {r.time.slice(0, 5)} · {copy.people(r.party_size)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
