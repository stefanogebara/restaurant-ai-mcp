import { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import DemoWhatsAppSim, { type DemoChatBooking } from './DemoWhatsAppSim';
import type { DemoStrings } from '../../hooks/useDemoLocale';

/**
 * Ato 1 do demo (plano Demo em Conversa, F2): no primeiro load de
 * /demo/:token o painel abre COBERTO por esta conversa. O dono fala com a
 * recepcionista IA dele como se fosse um cliente; quando ela fecha a
 * reserva, o overlay se despede e a reserva cai no painel — a promessa do
 * hero ("às 2 da manhã, sua IA atendeu") demonstrada ao vivo.
 *
 * O overlay nunca prende: "Pular e ver o painel" está sempre visível.
 * Depois do booking, a saída é convidada (não automática instantânea) para
 * o dono ler a confirmação da IA antes da transição.
 */

interface ConversaPrimeiroProps {
  restaurantName: string;
  lang: string;
  restaurantId?: string;
  presetKey?: string;
  /** Token do demo: o chat roda no motor real e a reserva é gravada. */
  demoToken?: string;
  /** Pede ao painel que busque o demo de novo (reserva gravada ou demo vencido). */
  onRefreshDemo?: () => void;
  t: DemoStrings;
  /** Chamado UMA vez, no fim: booking se a IA fechou reserva, null se pulou. */
  onDone: (booking: DemoChatBooking | null) => void;
}

export default function ConversaPrimeiro({
  restaurantName,
  lang,
  restaurantId,
  presetKey,
  demoToken,
  onRefreshDemo,
  t,
  onDone,
}: ConversaPrimeiroProps) {
  const [booking, setBooking] = useState<DemoChatBooking | null>(null);

  // Esc sai como o "Pular": o overlay nunca prende.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onDone(booking);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [booking, onDone]);

  // A reserva fechou: o botão que leva ao painel nasce abaixo do telefone, e
  // numa tela de notebook ficava fora da vista. Ele rola para a tela, o mínimo
  // necessário, para a confirmação que o dono está lendo não sair de cena. O
  // foco fica onde estava: quem segue digitando não fecha a conversa sem querer.
  //
  // A rolagem espera o bloco terminar de entrar (ele sobe 10 px ao aparecer) e
  // a resposta da IA terminar de crescer: medida ao vivo em 24/12, a rolagem
  // feita no instante da reserva deixava 16 px do botão cortados. Por isso ela
  // roda no fim da animação e de novo logo depois, e o botão pede uma folga.
  const verNoPainel = useRef<HTMLButtonElement>(null);
  const mostrarBotao = () => {
    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    verNoPainel.current?.scrollIntoView?.({ behavior: still ? 'auto' : 'smooth', block: 'nearest' });
  };
  useEffect(() => {
    if (!booking) return undefined;
    const depois = window.setTimeout(mostrarBotao, 600);
    return () => window.clearTimeout(depois);
  }, [booking]);

  return (
    <div
      className="fixed inset-0 z-[80] bg-black/45 backdrop-blur-sm overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label={t.convTitle}
    >
      {!booking && (
        <button
          type="button"
          onClick={() => onDone(null)}
          className="fixed top-4 right-4 z-[81] px-4 py-2 min-h-[40px] rounded-full bg-white/15 hover:bg-white/25 backdrop-blur-md border border-white/25 text-[13px] text-white transition-colors"
        >
          {t.convSkip}
        </button>
      )}
      <div className="min-h-full flex items-center justify-center p-4 pt-16 pb-10">
        <motion.div
          initial={{ opacity: 0, y: 24, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 0.4, ease: [0.23, 1, 0.32, 1] }}
          className="w-full max-w-md"
        >
          <div className="text-center mb-5">
            <p className="text-[11px] font-semibold tracking-[2px] uppercase text-white/70 mb-2">
              {t.convEyebrow}
            </p>
            <h2 className="font-serif text-[26px] leading-tight text-white text-balance">
              {t.convTitle}
            </h2>
          </div>

          <DemoWhatsAppSim
            restaurantName={restaurantName}
            lang={lang}
            restaurantId={restaurantId}
            presetKey={presetKey}
            demoToken={demoToken}
            onRefreshDemo={onRefreshDemo}
            onBooking={setBooking}
          />

          <AnimatePresence mode="wait">
            {booking ? (
              <motion.div
                key="booked"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                onAnimationComplete={mostrarBotao}
                className="mt-5 text-center"
              >
                <p className="text-sm text-emerald-300 font-medium mb-3">
                  ✓ {t.convBooked}
                </p>
                <button
                  ref={verNoPainel}
                  type="button"
                  onClick={() => onDone(booking)}
                  className="scroll-mb-8 px-8 py-3.5 bg-burgundy hover:bg-burgundy-dark text-white text-[15px] font-semibold rounded-full transition-colors shadow-lg"
                >
                  {t.convBookedCta}
                </button>
              </motion.div>
            ) : null}
          </AnimatePresence>
        </motion.div>
      </div>
    </div>
  );
}
