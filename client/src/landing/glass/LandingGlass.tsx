/**
 * Landing em Liquid Glass (dezembro de 2026) — a página inicial, rota `/`.
 *
 * A página conta uma noite de serviço. O herói é um filme de três planos; depois dele o
 * ritmo alterna: tela calma de texto, cena pesada de foto. Fora do herói, do salão e do
 * fechamento, a foto mora numa moldura sobre a tela clara — a dose de imagem é essa.
 *
 * Vidro: o mesmo motor do TwinMe (src/vendor/liquid-glass, MIT), só no que flutua sobre
 * foto. Efeitos da libraries.dev só onde há trabalho de verdade: o orbe enquanto a IA
 * responde, a voz na ligação, o feixe no único campo da página.
 */
import { useEffect, useRef, useState, type FormEvent, type ReactNode, type RefObject } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { BorderBeam } from 'border-beam';
import { ThinkingOrb } from 'thinking-orbs';
import { VoiceBeam } from 'voice-glow';
import ThiingsIcon from '../../components/common/ThiingsIcon';
import SiteNav from '../../components/site/SiteNav';
import { GlassLayer, GlassStyles, type GlassOptics } from '../../vendor/liquid-glass/glass-layer';
import './landing-glass.css';

function useMedia(query: string) {
  const [on, setOn] = useState(() => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(query).matches);
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return undefined;
    const list = window.matchMedia(query);
    const seen = () => setOn(list.matches);
    seen();
    list.addEventListener('change', seen);
    return () => list.removeEventListener('change', seen);
  }, [query]);
  return on;
}

/** Verdadeiro desde a primeira vez que o elemento entra na tela. */
function useSeen<T extends Element>(ref: RefObject<T | null>, amount = 0.35) {
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || seen) return undefined;
    if (typeof IntersectionObserver !== 'function') { setSeen(true); return undefined; }
    const io = new IntersectionObserver(([entry]) => { if (entry.isIntersecting) setSeen(true); }, { threshold: amount });
    io.observe(el);
    return () => io.disconnect();
  }, [ref, seen, amount]);
  return seen;
}

type Look = 'panel' | 'pill';
const TINT = '#1e1612';
const LOOKS: Record<Look, { tint: number; blur: number; optics: GlassOptics }> = {
  panel: {
    tint: 0.4,
    blur: 6,
    optics: { tintColor: TINT, bendMode: 'edge', refraction: 0.9, bendDepth: 0.5, dispersion: 0.15, saturation: 1.7, rim: 0.6, rimWidth: 0.7, fresnel: 0.3, inner: 0.3, reflection: 0.9, caustic: 0, mirror: 0, cursorLight: false, shadow: 1.2 },
  },
  pill: {
    tint: 0.4,
    blur: 3,
    optics: { tintColor: TINT, bendMode: 'bezel', rimShine: 0.5, rim: 0, rimWidth: 0.7, fresnel: 0.3, inner: 0.4, reflection: 1.2, caustic: 0, saturation: 1.8, mirror: 0, cursorLight: false, bendDepth: 0.5, refraction: 2.4, dispersion: 0.4, zoom: 1.03, shadow: 1.4 },
  },
};

/** A camada de vidro líquido de uma peça. Sem WebGL2 a peça fica com o vidro de CSS. */
function Glass({ look = 'panel', live = false }: { look?: Look; live?: boolean }) {
  const solid = useMedia('(prefers-reduced-transparency: reduce), (prefers-contrast: more)');
  if (solid) return null;
  const { tint, blur, optics } = LOOKS[look];
  return (
    <span className="lgx-layer" data-glass-host="" aria-hidden="true">
      <GlassLayer material="clear" tint={tint} blur={blur} optics={optics} live={live} swell={false} pull={false} except=".lgx-glass" />
    </span>
  );
}

/** Um bloco de texto que sobe ao entrar na tela. Nunca em volta de vidro: o motor leria o meio do caminho. */
function Rise({ children, className = '' }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const seen = useSeen(ref, 0.3);
  return <div ref={ref} className={`lgx-rise ${className}`} data-in={seen ? '' : undefined}>{children}</div>;
}

/* ------------------------------------------------------------------ herói */

/** Os tempos da peça do herói, em ms: cada fase dura isto antes da próxima. */
const BEATS = [900, 1700, 2100, 6200];

function HeroCard() {
  const still = useMedia('(prefers-reduced-motion: reduce)');
  const [phase, setPhase] = useState(0);
  useEffect(() => {
    if (still) { setPhase(3); return undefined; }
    const id = window.setTimeout(() => setPhase((p) => (p >= 3 ? 0 : p + 1)), BEATS[phase]);
    return () => window.clearTimeout(id);
  }, [phase, still]);

  return (
    <div className="lgx-live lgx-glass" aria-label="Uma reserva chegando pelo WhatsApp">
      {/* O filme muda de plano: aqui o vidro lê o que há atrás dele a cada quadro. */}
      <Glass live />
      <div className="lgx-cap"><span className="lgx-dot" /><b>WhatsApp</b><span>respondido em 4 s</span></div>
      <div className="lgx-thread" aria-live="off">
        {phase >= 1 && <p className="lgx-msg lgx-msg--guest">Boa noite! Mesa para 2 no sábado, às 21h?</p>}
        {phase === 2 && (
          <span className="lgx-typing"><ThinkingOrb state="composing" size={20} theme="dark" />Seatable respondendo</span>
        )}
        {phase >= 3 && (
          <p className="lgx-msg lgx-msg--ai">
            Reservado, Marina. Mesa 12, no terraço.
            <small><ThiingsIcon name="check" pxSize={13} />Sábado, 21h · 2 pessoas</small>
          </p>
        )}
      </div>
      <div className="lgx-tally">
        <div><b>{phase >= 3 ? 42 : 41}</b>reservas hoje</div>
        <div><b>0</b>ligações perdidas</div>
      </div>
    </div>
  );
}

function Hero() {
  const still = useMedia('(prefers-reduced-motion: reduce)');
  const [playing, setPlaying] = useState(false);
  return (
    <section className="lgx-scene lgx-hero">
      <div className="lgx-ground">
        <img src="/images/landing-glass/film.jpg" alt="" fetchPriority="high" />
        {!still && (
          <video src="/videos/landing-glass-film-2.mp4" autoPlay muted loop playsInline preload="auto" data-on={playing ? '' : undefined} onPlaying={() => setPlaying(true)} />
        )}
      </div>
      <div className="lgx-veil" />
      <div className="lgx-body">
        <div className="lgx-lead">
          <h1>Nenhuma reserva sem resposta.</h1>
          <p className="lgx-sub">A IA da Seatable atende o WhatsApp e o telefone do seu restaurante e senta cada cliente na mesa certa.</p>
          <div className="lgx-act">
            <Link to="/demo/setup" className="lgx-cta">Ver com o meu restaurante<ThiingsIcon name="arrow-right" pxSize={16} /></Link>
            <p className="lgx-fine">14 dias grátis, sem cartão</p>
          </div>
        </div>
        <HeroCard />
      </div>
    </section>
  );
}

/* ------------------------------------------------------------- a pergunta */

const QUESTION = 'Sexta, 20h. O salão está cheio, o telefone toca, o WhatsApp não para.'.split(' ');
const ANSWER = 'Quem responde?'.split(' ');

/** Tela calma: uma frase que acende palavra por palavra conforme a rolagem. */
function Interlude() {
  const ref = useRef<HTMLElement>(null);
  const still = useMedia('(prefers-reduced-motion: reduce)');
  const total = QUESTION.length + ANSWER.length;
  const [lit, setLit] = useState(0);
  useEffect(() => {
    if (still) { setLit(total); return undefined; }
    let frame = 0;
    const read = () => {
      frame = 0;
      const el = ref.current;
      if (!el) return;
      const box = el.getBoundingClientRect();
      const span = window.innerHeight * 0.55;
      const p = Math.min(1, Math.max(0, (window.innerHeight * 0.86 - box.top) / span));
      setLit(Math.round(p * total));
    };
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(read); };
    read();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => { window.removeEventListener('scroll', onScroll); window.removeEventListener('resize', onScroll); cancelAnimationFrame(frame); };
  }, [still, total]);
  return (
    <section className="lgx-calm lgx-ask-scene" ref={ref}>
      <p className="lgx-say">
        {QUESTION.map((word, i) => <span key={i} data-on={i < lit ? '' : undefined}>{word} </span>)}
        <em>{ANSWER.map((word, i) => <span key={i} data-on={QUESTION.length + i < lit ? '' : undefined}>{word} </span>)}</em>
      </p>
    </section>
  );
}

/* --------------------------------------------------------------- WhatsApp */

type Msg = { who: 'guest' | 'ai'; text: string; ok?: string };
const FIRST: { ask: string; reply: Msg } = {
  ask: 'Oi! Tem mesa para 4 hoje, às 20h30?',
  reply: { who: 'ai', text: 'Tem sim, Helena. Mesa 8, perto da janela, às 20h30.', ok: 'Reserva confirmada' },
};
const ASKS: Array<{ ask: string; reply: Msg }> = [
  { ask: 'Dá para mudar para as 21h?', reply: { who: 'ai', text: 'Feito. Sua mesa 8 agora é às 21h.', ok: 'Reserva alterada' } },
  { ask: 'Tem opção vegana?', reply: { who: 'ai', text: 'Temos. O risoto de cogumelos e a moqueca de banana-da-terra são veganos.' } },
  { ask: 'Posso levar meu cachorro?', reply: { who: 'ai', text: 'Pode! As mesas do terraço aceitam pets. Quer que eu mude a sua para lá?' } },
];
const THINK = 2000;

function ChatScene() {
  const ref = useRef<HTMLDivElement>(null);
  const seen = useSeen(ref, 0.45);
  const still = useMedia('(prefers-reduced-motion: reduce)');
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [thinking, setThinking] = useState(false);
  const [used, setUsed] = useState<number[]>([]);
  const timer = useRef(0);

  const say = (ask: string, reply: Msg) => {
    setMsgs((list) => [...list, { who: 'guest', text: ask }]);
    setThinking(true);
    timer.current = window.setTimeout(() => {
      setMsgs((list) => [...list, reply]);
      setThinking(false);
    }, still ? 0 : THINK);
  };
  useEffect(() => {
    if (!seen) return undefined;
    const id = window.setTimeout(() => say(FIRST.ask, FIRST.reply), still ? 0 : 500);
    return () => { window.clearTimeout(id); window.clearTimeout(timer.current); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seen]);

  return (
    <section className="lgx-calm lgx-chap" id="produto" data-hour="18h12">
      <Rise className="lgx-words">
        <span className="lgx-hour">18h12</span>
        <h2>Responde no WhatsApp em segundos.</h2>
        <p>Reserva, muda, tira dúvida. No tom da sua casa, a qualquer hora.</p>
        <div className="lgx-try">
          <span>Pergunte você:</span>
          {ASKS.map((item, i) => (
            <button key={item.ask} type="button" className="lgx-chip" disabled={thinking || msgs.length === 0 || used.includes(i)}
              onClick={() => {
                setUsed((list) => [...list, i]);
                say(item.ask, item.reply);
                const box = ref.current?.getBoundingClientRect();
                if (box && box.bottom > window.innerHeight) ref.current?.scrollIntoView({ block: 'end', behavior: still ? 'auto' : 'smooth' });
              }}>
              {item.ask}
            </button>
          ))}
        </div>
      </Rise>
      <div className="lgx-frame lgx-frame--tall" ref={ref}>
        <img src="/images/landing-glass/reader-3.jpg" alt="" loading="lazy" />
        <div className="lgx-chat lgx-glass" aria-label="Conversa no WhatsApp">
          <Glass />
          <div className="lgx-cap"><span className="lgx-dot" /><b>WhatsApp</b><span>Helena</span></div>
          <div className="lgx-thread" aria-live="polite">
            {msgs.slice(-4).map((m, i) => (
              <p key={`${msgs.length}-${i}-${m.text}`} className={`lgx-msg lgx-msg--${m.who}`}>
                {m.text}
                {m.ok && <small><ThiingsIcon name="check" pxSize={13} />{m.ok}</small>}
              </p>
            ))}
            {thinking && <span className="lgx-typing"><ThinkingOrb state="composing" size={20} theme="dark" />Seatable respondendo</span>}
          </div>
        </div>
      </div>
    </section>
  );
}

/* --------------------------------------------------------------- telefone */

const CALL: Array<{ who: 'Cliente' | 'Seatable'; text: string; at: string; hold: number }> = [
  { who: 'Cliente', text: 'Queria uma mesa para dois, amanhã às nove.', at: '00:04', hold: 2800 },
  { who: 'Seatable', text: 'Tenho a mesa 3, às 21h. Em nome de quem?', at: '00:09', hold: 2800 },
  { who: 'Cliente', text: 'Bruno.', at: '00:12', hold: 1600 },
];

function CallScene() {
  const ref = useRef<HTMLDivElement>(null);
  const seen = useSeen(ref, 0.5);
  const still = useMedia('(prefers-reduced-motion: reduce)');
  /* 0 tocando, 1 a 3 as falas, 4 reservado. */
  const [step, setStep] = useState(0);
  const stepRef = useRef(0);
  stepRef.current = step;
  useEffect(() => {
    if (!seen) return undefined;
    if (still) { setStep(4); return undefined; }
    if (step >= 4) return undefined;
    const id = window.setTimeout(() => setStep((s) => s + 1), step === 0 ? 1400 : CALL[step - 1].hold);
    return () => window.clearTimeout(id);
  }, [seen, step, still]);

  /* A voz de quem fala: um envelope de fala, lido a cada quadro pela VoiceBeam. */
  const level = () => {
    const s = stepRef.current;
    if (s < 1 || s > 3) return 0;
    const t = performance.now() / 1000;
    return Math.min(1, Math.abs(Math.sin(t * 6.1)) * (0.45 + 0.55 * Math.abs(Math.sin(t * 1.7))));
  };
  const live = step >= 1 && step <= 3;

  return (
    <section className="lgx-calm lgx-talk" data-hour="20h05">
      <div className="lgx-frame lgx-frame--square" ref={ref}>
        <img src="/images/landing-glass/caller.jpg" alt="" loading="lazy" />
        <div className="lgx-callwrap">
          <VoiceBeam level={level} theme="dark" colorVariant="sunset" active={!still && live}>
            <div className="lgx-call lgx-glass" aria-label="Ligação atendida pela IA">
              <Glass look="pill" />
              <span className="lgx-round" data-live={live ? '' : undefined}><ThiingsIcon name="phone" pxSize={16} /></span>
              <b>{step === 0 ? 'Telefone tocando' : step >= 4 ? 'Ligação encerrada' : 'Seatable atendeu'}</b>
              <time>{step === 0 ? '1º toque' : step >= 4 ? '00:14' : CALL[step - 1].at}</time>
            </div>
          </VoiceBeam>
        </div>
      </div>
      <div className="lgx-words">
        <Rise>
          <span className="lgx-hour">20h05</span>
          <h2>Atende o telefone no primeiro toque.</h2>
        </Rise>
        <ul className="lgx-script" aria-live="polite">
          {CALL.map((line, i) => (
            <li key={line.text} data-who={line.who === 'Seatable' ? 'ai' : 'guest'} data-on={step > i ? '' : undefined}><span>{line.who}</span>{line.text}</li>
          ))}
          <li className="lgx-booked" data-on={step >= 4 ? '' : undefined}><ThiingsIcon name="check" pxSize={18} />Reservado. Mesa 3, amanhã às 21h.</li>
        </ul>
        <button type="button" className="lgx-chip" disabled={step < 4 || still} onClick={() => setStep(0)}>Ver de novo</button>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ salão */

type PinState = 'ok' | 'warn' | 'late' | 'free';
// x/y são o centro da pílula, em % da foto: sempre na borda de baixo da toalha da sua mesa.
// tx/ty são o centro da toalha: ali fica o anel da mesa escolhida, que amarra a pílula à mesa.
const PINS: Array<{ x: number; y: number; tx: number; ty: number; state: PinState; table: string; note: string; who: string; more: string }> = [
  { x: 83, y: 31, tx: 83.3, ty: 20.8, state: 'ok', table: 'Mesa 8', note: 'sentou às 20h32', who: 'Helena · 4 pessoas', more: 'Reservou pelo WhatsApp às 18h12. Faltam três chegar.' },
  { x: 77, y: 57, tx: 77.4, ty: 44, state: 'late', table: 'Mesa 5', note: '12 min atrasado', who: 'Rafael · 4 pessoas', more: 'A Seatable já perguntou se ele ainda vem.' },
  { x: 49.6, y: 27.5, tx: 49.8, ty: 17.1, state: 'warn', table: 'Mesa 6', note: 'pediu a conta', who: 'Casal Prado · 2 pessoas', more: 'Deve liberar em uns 10 minutos.' },
  { x: 49.6, y: 56, tx: 49.6, ty: 42.7, state: 'free', table: 'Mesa 11', note: 'livre até 20h45', who: 'Livre agora', more: 'Camila S., 6 pessoas, chega às 20h45.' },
];
const NEXT = [
  { time: '20h45', guest: 'Camila S.', detail: '6 · Mesa 11' },
  { time: '21h00', guest: 'João A.', detail: '3 · Mesa 2' },
  { time: '21h15', guest: 'Bia e Theo', detail: '2 · Mesa 9' },
];

function Room() {
  const [pick, setPick] = useState(1);
  const chosen = PINS[pick];
  return (
    <section className="lgx-scene lgx-room" id="salao" data-hour="20h32">
      <div className="lgx-photo-wrap"><div className="lgx-photo">
        <img src="/images/landing-glass/room-2.jpg" alt="" loading="lazy" />
        <span className="lgx-ring" data-state={chosen.state} key={`ring-${chosen.table}`} aria-hidden="true"
          style={{ left: `${chosen.tx}%`, top: `${chosen.ty}%` }} />
        {PINS.map((pin, i) => (
          <button key={pin.table} type="button" className="lgx-pin lgx-glass" data-state={pin.state}
            aria-pressed={pick === i} onClick={() => setPick(i)} style={{ left: `${pin.x}%`, top: `${pin.y}%` }}>
            <Glass look="pill" />
            <i /><b>{pin.table}</b><span>{pin.note}</span>
          </button>
        ))}
      </div></div>
      <div className="lgx-veil" />
      <div className="lgx-body">
        <div className="lgx-title">
          <span className="lgx-hour">20h32</span>
          <h2>O salão inteiro, ao vivo.</h2>
          <p>Quem chegou, quem atrasou, qual mesa gira primeiro. Toque numa mesa.</p>
        </div>
        <aside className="lgx-rail lgx-glass" aria-label="Mesa escolhida e próximas reservas">
          <Glass />
          <div className="lgx-picked" data-state={chosen.state} aria-live="polite" key={chosen.table}>
            <div className="lgx-cap"><i /><b>{chosen.table}</b><span>{chosen.note}</span></div>
            <strong>{chosen.who}</strong>
            <p>{chosen.more}</p>
          </div>
          <div className="lgx-cap lgx-cap--next"><b>A seguir</b><span>3 de 12</span></div>
          <ul>
            {NEXT.map((r) => <li key={r.time}><span>{r.time}</span><span>{r.guest}</span><span>{r.detail}</span></li>)}
          </ul>
        </aside>
      </div>
    </section>
  );
}

/* ---------------------------------------------------------------- gerente */

function Manager() {
  return (
    <section className="lgx-calm lgx-morning" data-hour="08h00">
      <Rise className="lgx-words">
        <div>
          <span className="lgx-hour">08h00</span>
          <h2>E um gerente que nunca dorme.</h2>
        </div>
        <p>Toda manhã, o resumo do dia no seu WhatsApp. Pergunte o que quiser sobre a casa.</p>
      </Rise>
      <div className="lgx-frame lgx-frame--strip">
        <img src="/images/landing-glass/opening-2.jpg" alt="" loading="lazy" />
        <div className="lgx-brief lgx-glass">
          <Glass />
          <div className="lgx-cap"><span className="lgx-dot" /><b>Seatable</b><span>08h00</span></div>
          <p>Bom dia. Hoje são 42 reservas. Duas têm risco de faltar, já pedi confirmação. Sexta pede mais um garçom.</p>
          <ul>
            <li><i />Receita prevista: R$ 18,4 mil</li>
            <li><i />Escala da semana</li>
            <li><i />Risco de no-show</li>
          </ul>
        </div>
      </div>
    </section>
  );
}

/* --------------------------------------------------------------- fechamento */

function Closing() {
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const send = (event: FormEvent) => {
    event.preventDefault();
    navigate('/demo/setup', { state: { restaurantName: name.trim() } });
  };
  return (
    <section className="lgx-scene lgx-close">
      <div className="lgx-ground"><img src="/images/landing-glass/close-3.jpg" alt="" loading="lazy" /></div>
      <div className="lgx-veil" />
      <div className="lgx-body">
        <div className="lgx-end">
          <h2>Veja com o seu restaurante.</h2>
          <div className="lgx-askwrap">
            <BorderBeam size="pulse-outside" colorVariant="gold" theme="dark">
              <form className="lgx-ask" onSubmit={send}>
                <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Nome do seu restaurante" aria-label="Nome do seu restaurante" autoComplete="organization" />
                <button type="submit" className="lgx-cta">Montar minha prévia</button>
              </form>
            </BorderBeam>
          </div>
          <p className="lgx-fine">Pronto em dois minutos. 14 dias grátis, sem cartão.</p>
        </div>
        <footer className="lgx-foot">
          <span>© 2026 Seatable</span>
          <Link to="/precos">Planos</Link>
          <Link to="/login">Entrar</Link>
          <Link to="/privacy">Privacidade</Link>
          <Link to="/terms">Termos</Link>
          <a href="mailto:hello@seatable.one">hello@seatable.one</a>
        </footer>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------- a espinha */

const HOURS = ['18h12', '20h05', '20h32', '08h00'];

/** As horas da noite, fixas na margem: mostram onde a história está e levam a cada capítulo. */
function Spine() {
  const [now, setNow] = useState<string | null>(null);
  useEffect(() => {
    if (typeof IntersectionObserver !== 'function') return undefined;
    const inView = new Set<string>();
    const io = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        const hour = (entry.target as HTMLElement).dataset.hour ?? '';
        if (entry.isIntersecting) inView.add(hour); else inView.delete(hour);
      }
      setNow(HOURS.filter((h) => inView.has(h)).pop() ?? null);
    }, { rootMargin: '-45% 0px -45% 0px' });
    document.querySelectorAll('.lgx [data-hour]').forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, []);
  const go = (hour: string) => document.querySelector(`.lgx [data-hour="${hour}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  return (
    <div className="lgx-spine" data-on={now ? '' : undefined} data-glass-skip="" role="group" aria-label="Uma noite, hora a hora">
      {HOURS.map((hour) => (
        <button key={hour} type="button" aria-current={now === hour ? 'step' : undefined} tabIndex={now ? 0 : -1} onClick={() => go(hour)}>{hour}<i /></button>
      ))}
    </div>
  );
}

export default function LandingGlass() {
  // Quem chega de outra página por "/#produto" precisa ser levado até a seção:
  // o navegador procura a âncora antes de o React desenhar a página.
  useEffect(() => {
    const id = window.location.hash.slice(1);
    if (!id) return;
    const frame = requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView());
    return () => cancelAnimationFrame(frame);
  }, []);

  return (
    <div className="lgx">
      <GlassStyles />
      <SiteNav tone="dark" lng="pt-BR" />
      <Spine />
      <main>
        <Hero />
        <Interlude />
        <ChatScene />
        <CallScene />
        <Room />
        <Manager />
        <Closing />
      </main>
    </div>
  );
}
