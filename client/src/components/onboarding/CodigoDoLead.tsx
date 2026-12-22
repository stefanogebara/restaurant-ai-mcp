import { useLeadCode, type LeadCodeHandlers, type LeadCodeNote } from '../../hooks/useLeadCode';

const minutesOr = (seconds: number, second: [string, string], minute: [string, string]) => {
  const [n, [one, many]] = seconds < 60 ? [seconds, second] as const : [Math.ceil(seconds / 60), minute] as const;
  return `${n} ${n === 1 ? one : many}`;
};

const COPY = {
  pt: {
    why: 'Esta prévia foi feita para um restaurante específico. É ele quem diz qual conta fica com ela.',
    send: (number: string | null) => `Mande este código, do WhatsApp em que falamos com o restaurante, ${number ? `para o número da Seatable: ${number}.` : 'na conversa do teste com a Seatable.'}`,
    which: 'Este código tem seis números e libera a prévia para esta conta. Não é o de quatro números, que só confirma o telefone do teste.',
    label: 'Código desta conta', open: 'Abrir o WhatsApp com o código',
    other: 'Esse WhatsApp está com outra pessoa do restaurante? Mostre o código a ela.',
    again: 'Mostrar meu código de novo', sent: 'Já enviei', retry: 'Tentar de novo', keep: 'Ficar com ela',
    loading: 'Buscando o seu código…',
    waiting: 'Esperando o código chegar. Esta página segue sozinha.',
    waitingStill: 'Esperando o código chegar. Depois, toque em “Ficar com ela”.',
    waited: 'O código ainda não chegou. Depois de mandar, toque em “Já enviei”.',
    confirmed: 'Confirmado pelo WhatsApp. Agora a prévia vira o restaurante desta conta.',
    confirmedStill: 'Confirmado pelo WhatsApp. Toque em “Ficar com ela” para continuar.',
    same: 'O código é o mesmo. Ele continua valendo.',
    replaced: 'Este é um código novo. O anterior não vale mais.',
    not_yet: 'O código ainda não chegou. Confira se ele saiu do WhatsApp em que falamos com o restaurante, ou mostre o código de novo.',
    code_free: 'Já dá para pedir o código. Toque em “Tentar de novo”.',
    code_failed: 'Não conseguimos buscar o código agora. Tente de novo.',
    check_failed: 'Não conseguimos conferir agora. Vamos tentar de novo.',
    check_failed_waited: 'Não conseguimos conferir agora. Toque em “Já enviei” de novo.',
    code_limited: (when: string) => `Você pediu o código muitas vezes. Tente de novo em ${when}.`,
    check_limited: (when: string) => `Foram muitas consultas seguidas. Dá para conferir de novo em ${when}.`,
    when: (s: number) => minutesOr(s, ['segundo', 'segundos'], ['minuto', 'minutos']),
  },
  en: {
    why: 'This preview was made for one specific restaurant. It says which account keeps her.',
    send: (number: string | null) => `Send this code, from the WhatsApp number we reached the restaurant on, ${number ? `to the Seatable number: ${number}.` : 'in the test chat with Seatable.'}`,
    which: 'This code has six digits and gives the preview to this account. It is not the four-digit one, which only confirms the test phone.',
    label: 'Code of this account', open: 'Open WhatsApp with the code',
    other: 'Does someone else at the restaurant have that WhatsApp? Show them the code.',
    again: 'Show my code again', sent: 'I sent it', retry: 'Try again', keep: 'Keep her',
    loading: 'Getting your code…',
    waiting: 'Waiting for the code. This page goes on by itself.',
    waitingStill: 'Waiting for the code. After that, press “Keep her”.',
    waited: 'The code has not arrived yet. After you send it, press “I sent it”.',
    confirmed: 'Confirmed on WhatsApp. The preview now becomes the restaurant of this account.',
    confirmedStill: 'Confirmed on WhatsApp. Press “Keep her” to continue.',
    same: 'The code is the same. It still works.',
    replaced: 'This is a new code. The one before no longer works.',
    not_yet: 'The code has not arrived yet. Check that it was sent from the WhatsApp number we reached the restaurant on, or show the code again.',
    code_free: 'You can ask for the code now. Press “Try again”.',
    code_failed: 'We could not get the code right now. Try again.',
    check_failed: 'We could not check right now. We will try again.',
    check_failed_waited: 'We could not check right now. Press “I sent it” again.',
    code_limited: (when: string) => `You asked for the code many times. Try again in ${when}.`,
    check_limited: (when: string) => `Too many checks in a row. You can check again in ${when}.`,
    when: (s: number) => minutesOr(s, ['second', 'seconds'], ['minute', 'minutes']),
  },
  es: {
    why: 'Esta vista previa se hizo para un restaurante concreto. Es él quien dice qué cuenta se queda con ella.',
    send: (number: string | null) => `Envía este código, desde el WhatsApp en el que hablamos con el restaurante, ${number ? `al número de Seatable: ${number}.` : 'en el chat de la prueba con Seatable.'}`,
    which: 'Este código tiene seis números y da la vista previa a esta cuenta. No es el de cuatro números, que solo confirma el teléfono de la prueba.',
    label: 'Código de esta cuenta', open: 'Abrir WhatsApp con el código',
    other: '¿Ese WhatsApp lo tiene otra persona del restaurante? Muéstrale el código.',
    again: 'Mostrar mi código otra vez', sent: 'Ya lo envié', retry: 'Intentar de nuevo', keep: 'Quedarme con ella',
    loading: 'Buscando tu código…',
    waiting: 'Esperando el código. Esta página sigue sola.',
    waitingStill: 'Esperando el código. Después, toca «Quedarme con ella».',
    waited: 'El código todavía no llegó. Después de enviarlo, toca «Ya lo envié».',
    confirmed: 'Confirmado por WhatsApp. Ahora la vista previa pasa a ser el restaurante de esta cuenta.',
    confirmedStill: 'Confirmado por WhatsApp. Toca «Quedarme con ella» para continuar.',
    same: 'El código es el mismo. Sigue valiendo.',
    replaced: 'Este es un código nuevo. El anterior ya no vale.',
    not_yet: 'El código todavía no llegó. Comprueba que salió del WhatsApp en el que hablamos con el restaurante, o muestra el código otra vez.',
    code_free: 'Ya puedes pedir el código. Toca «Intentar de nuevo».',
    code_failed: 'No pudimos buscar el código ahora. Inténtalo de nuevo.',
    check_failed: 'No pudimos comprobarlo ahora. Vamos a intentarlo de nuevo.',
    check_failed_waited: 'No pudimos comprobarlo ahora. Toca «Ya lo envié» otra vez.',
    code_limited: (when: string) => `Pediste el código muchas veces. Inténtalo de nuevo en ${when}.`,
    check_limited: (when: string) => `Demasiadas consultas seguidas. Puedes comprobarlo de nuevo en ${when}.`,
    when: (s: number) => minutesOr(s, ['segundo', 'segundos'], ['minuto', 'minutos']),
  },
};
type Copy = typeof COPY.pt;

function noteText(copy: Copy, note: LeadCodeNote, waited: boolean): string {
  if (waited && note.kind === 'check_failed') return copy.check_failed_waited;
  // The answer stays, and so does the next step: the page no longer asks by itself.
  if (waited && (note.kind === 'same' || note.kind === 'replaced' || note.kind === 'code_limited')) {
    return `${noteText(copy, note, false)} ${copy.waited}`;
  }
  if (note.kind === 'code_limited' || note.kind === 'check_limited') {
    return copy[note.kind](copy.when(Math.max(1, Math.ceil((note.until - Date.now()) / 1000))));
  }
  return copy[note.kind];
}

const BUTTON = 'inline-flex min-h-11 items-center justify-center rounded-full px-6 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-deep-charcoal/50';
const PRIMARY = `${BUTTON} bg-burgundy text-white hover:bg-burgundy-dark`;
const SECONDARY = `${BUTTON} border border-deep-charcoal/40 bg-white text-deep-charcoal hover:bg-soft-gray`;

interface Props extends LeadCodeHandlers {
  token: string;
  lang: string;
  /** False after one automatic promotion was refused: the owner then presses the button. */
  auto: boolean;
  /** The owner chose something else: the wait ends until they ask for the code again. */
  stopped?: boolean;
}

/** The code step of a preview: the lead sends these six digits, and this account may keep it. */
export default function CodigoDoLead({ token, lang, auto, stopped = false, ...handlers }: Props) {
  const copy: Copy = COPY[lang.startsWith('es') ? 'es' : lang.startsWith('en') ? 'en' : 'pt'];
  const { code, note, confirmed, waited, number, showAgain, checkNow } = useLeadCode(token, auto, stopped, handlers);
  const problem = note !== null && !['same', 'replaced', 'code_free'].includes(note.kind);
  const status = confirmed ? (auto ? copy.confirmed : copy.confirmedStill)
    : note ? noteText(copy, note, waited)
      : !code ? copy.loading : waited ? copy.waited : auto ? copy.waiting : copy.waitingStill;
  return (
    <div className="flex flex-col gap-5 text-[15px] text-deep-charcoal">
      <p>{copy.why}</p>
      {code && !confirmed && (
        <>
          <p>{copy.send(number)}</p>
          {/* Out of session recordings and of the capture of clicks: ph-no-capture
              (PostHog), data-sentry-block (Sentry). Every copy of the code stays in here,
              the address of the link too. */}
          <div data-sentry-block className="ph-no-capture liquid-capsule flex flex-col items-start gap-4 p-6 sm:p-7">
            <p className="text-[12px] font-semibold uppercase tracking-[0.14em] text-muted-stone">{copy.label}</p>
            <p className="font-mono">
              <span aria-hidden="true" className="select-all whitespace-nowrap text-5xl tabular-nums">{`${code.slice(0, 3)} ${code.slice(3)}`}</span>
              <span className="sr-only">{code.split('').join(' ')}</span>
            </p>
            <a
              href={`https://wa.me/${number?.replace(/\D/g, '') ?? ''}?text=${code}`}
              target="_blank"
              rel="noopener noreferrer"
              className={PRIMARY}
            >
              {copy.open}
            </a>
          </div>
          <p className="text-sm text-stone-gray">{copy.which} {copy.other}</p>
        </>
      )}
      <p role="status" className={confirmed ? 'text-emerald-700' : problem || waited ? 'text-amber-800' : 'text-stone-gray'}>{status}</p>
      <div className="flex flex-wrap gap-3 empty:hidden">
        {confirmed && !auto && <button type="button" onClick={handlers.onConfirmed} className={PRIMARY}>{copy.keep}</button>}
        {!confirmed && code && waited && <button type="button" onClick={checkNow} className={SECONDARY}>{copy.sent}</button>}
        {!confirmed && (code || note) && (
          <button type="button" onClick={showAgain} className={code ? SECONDARY : PRIMARY}>{code ? copy.again : copy.retry}</button>
        )}
      </div>
    </div>
  );
}
