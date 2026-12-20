/**
 * A marca da Seatable: "seatable" em Instrument Serif com o ponto em burgundy.
 * É a mesma da sidebar, do login e da reserva pública; toda página nova usa este
 * componente em vez de reescrever a marca à mão.
 */
interface WordmarkProps {
  /** `dark` é a marca sobre fundo escuro (foto, modo serviço). */
  tone?: 'light' | 'dark';
  className?: string;
}

export default function Wordmark({ tone = 'light', className = '' }: WordmarkProps) {
  const ink = tone === 'dark' ? 'text-warm-white' : 'text-deep-charcoal';
  return (
    <span className={`font-serif text-[24px] leading-none tracking-tight ${ink} ${className}`}>
      seatable<span className="text-burgundy">.</span>
    </span>
  );
}
