import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

/**
 * Olímpia, o passeio roteirizado pelo painel do demo.
 *
 * Passos fixos, com legenda e um foco de luz no elemento de que ela fala. Não
 * usa IA nem voz: o roteiro é este arquivo. Regras que não se negociam:
 *
 *  - Ela oferece, não impõe: começa como um convite pequeno no pé da tela.
 *  - "Vou explorar sozinho" está sempre à vista, e Esc fecha.
 *  - Nunca bloqueia o produto: o foco de luz não captura cliques, o painel
 *    por baixo continua funcionando.
 *  - Dá passagem: com outra janela aberta (`pausada`), ela some e solta o
 *    teclado, e volta no mesmo passo quando a janela fecha.
 *  - Legenda sempre em texto (muitos donos assistem sem som).
 *  - Com "reduzir movimento" ligado, nada desliza: o foco pula de lugar.
 *
 * Cada passo aponta para um elemento marcado com `data-guia="<alvo>"`. Um
 * passo cujo alvo não está na tela é pulado, então o roteiro nunca aponta para
 * o vazio nem diz o que não é verdade: um demo sem ficha do Google marca
 * `configurou` no lugar de `conhece`, e a lista de reservas só é alvo quando
 * tem reserva para mostrar.
 */

export type GuiaLang = 'pt-BR' | 'en' | 'es';
/** `guide_acted` vem do painel: o dono largou o passeio para usar o produto. */
export type GuiaEvento = 'guide_offered' | 'guide_started' | 'guide_finished' | 'guide_dismissed';

interface Passo {
  alvo: string;
  fala: (ctx: { nome: string; fezReserva: boolean }) => string;
}

interface Textos {
  convite: (nome: string) => string;
  mostrar: string;
  sozinho: string;
  proximo: string;
  voltar: string;
  concluir: string;
  de: string;
  rotulo: string;
  passos: Passo[];
}

const TEXTOS: Record<GuiaLang, Textos> = {
  'pt-BR': {
    convite: (nome) => `Sou a Olímpia. Posso mostrar o painel do ${nome} em um minuto?`,
    mostrar: 'Mostrar',
    sozinho: 'Vou explorar sozinho',
    proximo: 'Próximo',
    voltar: 'Voltar',
    concluir: 'Concluir',
    de: 'de',
    rotulo: 'Passeio com a Olímpia',
    passos: [
      { alvo: 'conhece', fala: ({ nome }) => `Eu já li o ${nome}: horários, cozinha e o que os clientes elogiam. É com isso que respondo, não com frases prontas.` },
      { alvo: 'configurou', fala: () => 'O que você acabou de configurar já está comigo. É com isso que respondo ao seu primeiro cliente.' },
      { alvo: 'reservas', fala: ({ fezReserva }) => (fezReserva
        ? 'A reserva que você acabou de fazer comigo já está aqui. Toda conversa termina assim, sem ninguém digitar nada.'
        : 'Cada conversa no WhatsApp ou no telefone vira uma reserva aqui, sem ninguém digitar nada.') },
      { alvo: 'numeros', fala: () => 'O dia em uma linha: reservas, mesas livres, quem está para chegar e quem já está na casa.' },
      { alvo: 'portas', fala: () => 'Agora é com você. Escreva como um cliente, ligue para mim, ou receba uma mensagem no seu próprio WhatsApp.' },
      { alvo: 'ficar', fala: () => 'Gostou? Fique comigo: o mesmo restaurante, as mesmas configurações, 14 dias grátis.' },
    ],
  },
  en: {
    convite: (nome) => `I'm Olímpia. May I show you ${nome}'s panel in one minute?`,
    mostrar: 'Show me',
    sozinho: "I'll explore alone",
    proximo: 'Next',
    voltar: 'Back',
    concluir: 'Done',
    de: 'of',
    rotulo: 'Tour with Olímpia',
    passos: [
      { alvo: 'conhece', fala: ({ nome }) => `I already read ${nome}: hours, kitchen and what guests praise. That is what I answer with, not canned lines.` },
      { alvo: 'configurou', fala: () => 'What you just set up is already with me. That is what I answer your first guest with.' },
      { alvo: 'reservas', fala: ({ fezReserva }) => (fezReserva
        ? 'The booking you just made with me is already here. Every conversation ends like this, with nobody typing it in.'
        : 'Every conversation on WhatsApp or the phone becomes a booking here, with nobody typing it in.') },
      { alvo: 'numeros', fala: () => 'The day in one line: bookings, free tables, who is about to arrive and who is already seated.' },
      { alvo: 'portas', fala: () => 'Now you try. Write like a guest, call me, or get a message on your own WhatsApp.' },
      { alvo: 'ficar', fala: () => 'Like it? Keep me: the same restaurant, the same settings, 14 days free.' },
    ],
  },
  es: {
    convite: (nome) => `Soy Olímpia. ¿Te muestro el panel de ${nome} en un minuto?`,
    mostrar: 'Mostrar',
    sozinho: 'Prefiero explorar solo',
    proximo: 'Siguiente',
    voltar: 'Atrás',
    concluir: 'Terminar',
    de: 'de',
    rotulo: 'Recorrido con Olímpia',
    passos: [
      { alvo: 'conhece', fala: ({ nome }) => `Ya leí ${nome}: horarios, cocina y lo que elogian los clientes. Con eso respondo, no con frases hechas.` },
      { alvo: 'configurou', fala: () => 'Lo que acabas de configurar ya está conmigo. Con eso respondo a tu primer cliente.' },
      { alvo: 'reservas', fala: ({ fezReserva }) => (fezReserva
        ? 'La reserva que acabas de hacer conmigo ya está aquí. Toda conversación termina así, sin que nadie escriba nada.'
        : 'Cada conversación por WhatsApp o teléfono se convierte en una reserva aquí, sin que nadie escriba nada.') },
      { alvo: 'numeros', fala: () => 'El día en una línea: reservas, mesas libres, quién está por llegar y quién ya está en la sala.' },
      { alvo: 'portas', fala: () => 'Ahora te toca. Escribe como un cliente, llámame o recibe un mensaje en tu propio WhatsApp.' },
      { alvo: 'ficar', fala: () => '¿Te gustó? Quédate conmigo: el mismo restaurante, la misma configuración, 14 días gratis.' },
    ],
  },
};

/** O alvo conta só se ocupa espaço: um card que não renderizou nada é pulado. */
const alvoNaTela = (alvo: string): HTMLElement | null => {
  for (const el of Array.from(document.querySelectorAll<HTMLElement>(`[data-guia="${alvo}"]`))) {
    if (el.getClientRects().length > 0 && el.getBoundingClientRect().height > 0) return el;
  }
  return null;
};

const semMovimento = (): boolean =>
  typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;

interface Caixa { top: number; left: number; width: number; height: number }

interface GuiaOlimpiaProps {
  restaurantName: string;
  lang: string;
  /** A conversa de abertura terminou numa reserva: a fala do passo muda. */
  fezReserva: boolean;
  /** Outra janela está aberta: ela sai da tela, sem perder o passo. */
  pausada?: boolean;
  /** Fecha de vez (concluiu, dispensou ou Esc). */
  onClose: () => void;
  onEvent?: (evento: GuiaEvento) => void;
}

export default function GuiaOlimpia({ restaurantName, lang, fezReserva, pausada = false, onClose, onEvent }: GuiaOlimpiaProps) {
  const t = TEXTOS[(lang as GuiaLang) in TEXTOS ? (lang as GuiaLang) : 'pt-BR'];
  const [fase, setFase] = useState<'convite' | 'passeio'>('convite');
  const [indice, setIndice] = useState(0);
  const [caixa, setCaixa] = useState<Caixa | null>(null);
  const botaoPrincipal = useRef<HTMLButtonElement>(null);
  const capsula = useRef<HTMLDivElement>(null);
  const still = useMemo(semMovimento, []);

  // Só os passos cujo alvo existe nesta tela, decididos quando o passeio começa.
  const [passos, setPassos] = useState<Passo[]>([]);

  // O convite conta uma vez, e só quando ela de fato aparece na tela.
  const ofereceu = useRef(false);
  useEffect(() => {
    if (pausada || ofereceu.current) return;
    ofereceu.current = true;
    onEvent?.('guide_offered');
  }, [pausada]); // eslint-disable-line react-hooks/exhaustive-deps

  const dispensar = useCallback(() => {
    onEvent?.('guide_dismissed');
    onClose();
  }, [onEvent, onClose]);

  const comecar = () => {
    const existentes = t.passos.filter((p) => alvoNaTela(p.alvo));
    if (existentes.length === 0) { onClose(); return; }
    setPassos(existentes);
    setIndice(0);
    setFase('passeio');
    onEvent?.('guide_started');
  };

  const passo = fase === 'passeio' ? passos[indice] : undefined;
  const ultimo = indice === passos.length - 1;

  const avancar = useCallback(() => {
    if (ultimo) { onEvent?.('guide_finished'); onClose(); return; }
    setIndice((i) => i + 1);
  }, [ultimo, onEvent, onClose]);
  const voltar = useCallback(() => setIndice((i) => Math.max(0, i - 1)), []);

  // Esc fecha em qualquer fase; as setas andam pelo passeio.
  useEffect(() => {
    if (pausada) return undefined;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); dispensar(); return; }
      if (fase !== 'passeio') return;
      const emCampo = (e.target as HTMLElement | null)?.closest?.('input, textarea, select, [contenteditable="true"]');
      if (emCampo) return;
      if (e.key === 'ArrowRight') avancar();
      if (e.key === 'ArrowLeft') voltar();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [pausada, fase, dispensar, avancar, voltar]);

  // O foco de luz acompanha o alvo: ao trocar de passo, rolar ou redimensionar.
  useLayoutEffect(() => {
    if (pausada || !passo) { setCaixa(null); return undefined; }
    const el = alvoNaTela(passo.alvo);
    if (!el) { setCaixa(null); return undefined; }
    // Ela ocupa o pé da tela: o alvo fica centrado no espaço acima dela. Um
    // alvo mais alto que esse espaço encosta no topo, para o começo aparecer.
    const r0 = el.getBoundingClientRect();
    const livre = capsula.current?.getBoundingClientRect().top ?? window.innerHeight - 160;
    const margem = Math.max(24, (livre - r0.height) / 2);
    window.scrollBy({ top: r0.top - margem, behavior: still ? 'auto' : 'smooth' });

    let frame = 0;
    const medir = () => {
      const r = el.getBoundingClientRect();
      setCaixa((atual) => (atual && atual.top === r.top && atual.left === r.left && atual.width === r.width && atual.height === r.height
        ? atual
        : { top: r.top, left: r.left, width: r.width, height: r.height }));
    };
    const agendar = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(medir); };
    medir();
    window.addEventListener('scroll', agendar, true);
    window.addEventListener('resize', agendar);
    // A rolagem suave leva alguns quadros; mede de novo quando ela assenta.
    const depois = window.setTimeout(medir, 450);
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(depois);
      window.removeEventListener('scroll', agendar, true);
      window.removeEventListener('resize', agendar);
    };
  }, [passo, still, pausada]);

  // A cada passo o teclado cai no botão principal: Enter avança.
  useEffect(() => {
    if (!pausada) botaoPrincipal.current?.focus({ preventScroll: true });
  }, [fase, indice, pausada]);

  if (pausada) return null;

  const folga = 8;
  return (
    <>
      {/* Foco de luz: uma moldura transparente com uma sombra enorme em volta.
          Não captura cliques, então o painel por baixo continua vivo. */}
      {caixa && (
        <div
          aria-hidden="true"
          data-testid="guia-foco"
          className="pointer-events-none fixed z-[60] rounded-[28px]"
          style={{
            top: caixa.top - folga,
            left: caixa.left - folga,
            width: caixa.width + folga * 2,
            height: caixa.height + folga * 2,
            boxShadow: '0 0 0 9999px rgba(28, 25, 23, 0.42), 0 0 0 2px rgba(255, 255, 255, 0.85)',
            transition: still ? 'none' : 'top 320ms cubic-bezier(0.23, 1, 0.32, 1), left 320ms cubic-bezier(0.23, 1, 0.32, 1), width 320ms cubic-bezier(0.23, 1, 0.32, 1), height 320ms cubic-bezier(0.23, 1, 0.32, 1)',
          }}
        />
      )}

      <div
        ref={capsula}
        role="dialog"
        aria-label={t.rotulo}
        data-testid="guia-olimpia"
        className="liquid-capsule fixed bottom-4 sm:bottom-6 left-1/2 lg:left-[calc(50%+122px)] z-[65] w-[min(92vw,560px)] -translate-x-1/2 px-5 py-4"
      >
        <div className="flex items-start gap-3">
          <span aria-hidden="true" className="mt-0.5 flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full bg-deep-charcoal font-serif text-[17px] text-white">O</span>
          <div className="min-w-0 flex-1">
            <p aria-live="polite" className="text-[15px] leading-snug text-deep-charcoal">
              {passo ? passo.fala({ nome: restaurantName, fezReserva }) : t.convite(restaurantName)}
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
              {fase === 'convite' ? (
                <button ref={botaoPrincipal} type="button" onClick={comecar} className="min-h-10 rounded-full bg-burgundy px-5 text-sm font-semibold text-white transition-colors hover:bg-burgundy-dark">
                  {t.mostrar}
                </button>
              ) : (
                <>
                  <button ref={botaoPrincipal} type="button" onClick={avancar} className="min-h-10 rounded-full bg-burgundy px-5 text-sm font-semibold text-white transition-colors hover:bg-burgundy-dark">
                    {ultimo ? t.concluir : t.proximo}
                  </button>
                  {indice > 0 && (
                    <button type="button" onClick={voltar} className="min-h-10 rounded-full border border-deep-charcoal/[0.12] px-4 text-sm font-medium text-deep-charcoal transition-colors hover:bg-deep-charcoal/[0.04]">
                      {t.voltar}
                    </button>
                  )}
                  <span className="text-xs tabular-nums text-muted-stone">{indice + 1} {t.de} {passos.length}</span>
                </>
              )}
              <button type="button" onClick={dispensar} className="ml-auto min-h-10 px-2 text-sm text-stone-gray underline underline-offset-2 transition-colors hover:text-deep-charcoal">
                {t.sozinho}
              </button>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
