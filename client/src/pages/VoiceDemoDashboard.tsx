import { motion, AnimatePresence } from 'framer-motion';
import { useTranslation } from 'react-i18next';

export interface MockReservation {
  id: string;
  name: string;
  time: string;
  size: number;
  status: 'confirmed' | 'cancelled';
  isNew?: boolean;
}

interface VoiceDemoDashboardProps {
  reservations: MockReservation[];
  className?: string;
}

const BASE_RESERVATIONS: MockReservation[] = [
  { id: 'base-1', name: 'Giovanni B.', time: '12:00', size: 4, status: 'confirmed' },
  { id: 'base-2', name: 'Sophia M.', time: '13:00', size: 2, status: 'confirmed' },
  { id: 'base-3', name: 'Alessandro R.', time: '19:30', size: 6, status: 'confirmed' },
  { id: 'base-4', name: 'Luca T.', time: '20:00', size: 3, status: 'confirmed' },
];

export default function VoiceDemoDashboard({
  reservations,
  className = '',
}: VoiceDemoDashboardProps) {
  const { t, i18n } = useTranslation();

  const allReservations = [...reservations, ...BASE_RESERVATIONS];
  const confirmedCount = allReservations.filter((r) => r.status === 'confirmed').length;
  const totalGuests = allReservations
    .filter((r) => r.status === 'confirmed')
    .reduce((sum, r) => sum + r.size, 0);

  const stats = [
    { label: t('landing.voiceDemo.tables', 'Tables'), value: `${Math.min(confirmedCount, 8)}/8` },
    { label: t('landing.voiceDemo.today', 'Today'), value: String(confirmedCount) },
    { label: t('landing.voiceDemo.waitlist', 'Waitlist'), value: '1' },
    { label: t('landing.voiceDemo.guests', 'Guests'), value: String(totalGuests) },
  ];

  // Um objeto só: o painel em vidro escuro e quente, como a barra do site.
  // Sem moldura de navegador (bolinhas de janela, barra de endereço): o design
  // system não tem esse cromo. Números direto no vidro, separados por linhas
  // finas, como no painel de verdade. "Confirmada" é estado, então é esmeralda;
  // burgundy fica só para ação.
  const statusPill = (status: MockReservation['status']) =>
    status === 'confirmed'
      ? 'bg-emerald-400/15 text-emerald-300'
      : 'bg-red-500/15 text-red-300';

  const Row = ({ r }: { r: MockReservation }) => (
    <div className="flex items-center justify-between py-2.5 border-b border-white/[0.07] last:border-0">
      <div>
        <div className="text-[13px] text-warm-white/90">{r.name}</div>
        <div className="text-[11px] text-warm-white/40 tabular-nums">
          {r.time} · {t('landing.voiceDemo.people', { count: r.size, defaultValue: '{{count}} pessoas' })}
        </div>
      </div>
      <span className={`rounded-full px-2 py-0.5 text-[10.5px] font-medium ${statusPill(r.status)}`}>
        {t(`landing.voiceDemo.${r.status}`, r.status)}
      </span>
    </div>
  );

  return (
    <div className={`w-full max-w-[420px] select-none ${className}`} aria-hidden="true">
      <div className="rounded-[26px] bg-[rgba(24,18,15,0.72)] px-6 py-5 backdrop-blur-xl shadow-[inset_0_1px_0_rgba(255,255,255,0.16),inset_0_0_0_1px_rgba(255,255,255,0.08),0_24px_60px_rgba(0,0,0,0.45)]">
        <div className="flex items-start justify-between">
          <div>
            <div className="font-serif text-[22px] leading-none text-warm-white">
              {t('landing.voiceDemo.dashboard', 'Dashboard')}
            </div>
            <div className="mt-1.5 text-[11px] text-warm-white/40">
              {t('landing.voiceDemo.today', 'Today')} · {new Date().toLocaleDateString(
                i18n.language === 'pt-BR' ? 'pt-BR' : i18n.language === 'es' ? 'es-ES' : 'en-US',
                { day: 'numeric', month: 'long' }
              )}
            </div>
          </div>
          <div className="flex items-center gap-1.5 pt-0.5">
            <span className="relative flex h-1.5 w-1.5">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60 motion-reduce:animate-none" />
              <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-emerald-400" />
            </span>
            <span className="text-[11px] text-emerald-300/80">{t('landing.voiceDemo.aiActive', 'AI Active')}</span>
          </div>
        </div>

        <div className="mt-5 grid grid-cols-4 border-y border-white/[0.08]">
          {stats.map((s, i) => (
            <div key={s.label} className={`py-3 ${i > 0 ? 'border-l border-white/[0.08] pl-3' : ''}`}>
              <div className="text-[9.5px] uppercase tracking-[0.14em] text-warm-white/40">{s.label}</div>
              <AnimatePresence mode="wait">
                <motion.div
                  key={s.value}
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.3 }}
                  className="mt-1 font-serif text-[26px] leading-none text-warm-white tabular-nums"
                >
                  {s.value}
                </motion.div>
              </AnimatePresence>
            </div>
          ))}
        </div>

        <div className="mt-4 text-[10.5px] uppercase tracking-[0.14em] text-warm-white/45">
          {t('landing.voiceDemo.todaysReservations', "Today's Reservations")}
        </div>
        <div className="mt-1 max-h-[260px] overflow-hidden">
          <AnimatePresence>
            {reservations.map((r) => (
              <motion.div
                key={r.id}
                initial={{ opacity: 0, height: 0, y: -10 }}
                animate={{ opacity: 1, height: 'auto', y: 0 }}
                exit={{ opacity: 0, height: 0 }}
                transition={{ duration: 0.5, ease: 'easeOut' }}
                className="overflow-hidden"
              >
                <motion.div
                  initial={{ backgroundColor: r.status === 'cancelled' ? 'rgba(239,68,68,0.14)' : 'rgba(16,185,129,0.14)' }}
                  animate={{ backgroundColor: 'rgba(255,255,255,0)' }}
                  transition={{ duration: 2, delay: 0.5 }}
                  className="-mx-2 rounded-lg px-2"
                >
                  <Row r={r} />
                </motion.div>
              </motion.div>
            ))}
          </AnimatePresence>
          {BASE_RESERVATIONS.map((r) => <Row key={r.id} r={r} />)}
        </div>
      </div>
    </div>
  );
}
