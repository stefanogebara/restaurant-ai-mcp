import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import ThiingsIcon from '../common/ThiingsIcon';
import DemoCallButton from './DemoCallButton';
import TestarNoMeuWhatsApp from './TestarNoMeuWhatsApp';
import { getSheetCopy } from '../onboarding/folha/sheetCopy';
import { WHATSAPP_DOOR_ID } from '../../lib/testWhatsApp';

const COPY = {
  pt: {
    title: 'Teste agora',
    chat: 'Conversar por escrito',
    chatHint: 'Peça uma mesa como um cliente faria.',
    whatsapp: 'Testar no seu WhatsApp',
    closed: 'O teste terminou. Fique com ela para continuar.',
  },
  en: {
    title: 'Try her now',
    chat: 'Chat in writing',
    chatHint: 'Ask for a table the way a guest would.',
    whatsapp: 'Test on your WhatsApp',
    closed: 'The test is over. Keep her to continue.',
  },
  es: {
    title: 'Pruébala ahora',
    chat: 'Conversar por escrito',
    chatHint: 'Pide una mesa como lo haría un cliente.',
    whatsapp: 'Probar en tu WhatsApp',
    closed: 'La prueba terminó. Quédate con ella para continuar.',
  },
} as const;

interface Props {
  demoToken?: string;
  restaurantId?: string;
  restaurantName: string;
  lang: string;
  /** The test is over: the doors stay on screen, shut, with the reason. */
  closed: boolean;
  onOpenChat: () => void;
  /** True while a call connects or runs, so the page puts nothing over the hang-up button. */
  onCallActiveChange?: (active: boolean) => void;
}

function Door({ icon, title, hint, onClick }: {
  icon: 'message-circle' | 'phone-call' | 'phone';
  title: string;
  hint?: string;
  onClick?: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={!onClick}
      className="liquid-capsule flex min-h-[112px] w-full items-center gap-5 p-6 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-deep-charcoal/50 disabled:cursor-not-allowed disabled:opacity-50 sm:p-7"
    >
      <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-deep-charcoal text-white">
        <ThiingsIcon name={icon} pxSize={24} />
      </span>
      <span className="min-w-0">
        <span className="block text-[17px] text-deep-charcoal">{title}</span>
        {hint && <span className="mt-0.5 block text-[14px] text-muted-stone">{hint}</span>}
      </span>
    </button>
  );
}

/** The three ways to try the receptionist of a test restaurant. */
export default function TesteAgora({ demoToken, restaurantId, restaurantName, lang, closed, onOpenChat, onCallActiveChange }: Props) {
  const queryClient = useQueryClient();
  // The full-screen chat would cover the hang-up button of a live call.
  const [calling, setCalling] = useState(false);
  if (!demoToken) return null;
  const copy = COPY[lang.startsWith('es') ? 'es' : lang.startsWith('en') ? 'en' : 'pt'];

  return (
    <section aria-label={copy.title}>
      <p className="text-[12px] font-semibold uppercase tracking-[0.14em] text-muted-stone">{copy.title}</p>
      {closed && <p className="mt-2 text-[15px] text-amber-800">{copy.closed}</p>}
      <div className="mt-3 grid gap-4 xl:grid-cols-3">
        <Door icon="message-circle" title={copy.chat} hint={copy.chatHint} onClick={closed || calling ? undefined : onOpenChat} />
        {closed ? (
          <>
            <Door icon="phone-call" title={getSheetCopy(lang).callCta} />
            <Door icon="phone" title={copy.whatsapp} />
          </>
        ) : (
          <>
            <div className="min-w-0 [&>section]:mt-0 [&>section]:flex [&>section]:h-full [&>section]:flex-col [&>section]:justify-center">
              {/* A booking made on the call shows up on the panel. */}
              <DemoCallButton
                demoToken={demoToken}
                lang={lang}
                onActiveChange={(active) => { setCalling(active); onCallActiveChange?.(active); }}
                onEnded={() => { void queryClient.invalidateQueries({ queryKey: ['demo-session', demoToken] }); }}
              />
            </div>
            <div id={WHATSAPP_DOOR_ID} className="min-w-0 [&>div]:h-full [&_button]:min-h-11 [&_input]:min-h-11">
              <TestarNoMeuWhatsApp
                demoToken={demoToken}
                restaurantId={restaurantId}
                restaurantName={restaurantName}
                lang={lang}
                capsule
              />
            </div>
          </>
        )}
      </div>
    </section>
  );
}
