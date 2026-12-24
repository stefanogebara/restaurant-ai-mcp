import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { ManagerPhoneError, useChangeManagerPhone, useManagerPhone, useSeatableNumber } from '../../hooks/useManagerPhone';
import { validateFullPhoneNumber } from '../common/PhoneInput';

const BUTTON = 'inline-flex min-h-11 items-center justify-center rounded-full px-5 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-deep-charcoal/50 disabled:opacity-40';
const PRIMARY = `${BUTTON} bg-burgundy text-white hover:bg-burgundy-dark`;
const SECONDARY = `${BUTTON} border border-deep-charcoal/40 bg-white text-deep-charcoal hover:bg-soft-gray`;

/** Um número não quebra no meio: espaço e hífen que não separam linha. */
const oneLine = (phone: string) => phone.replace(/ /g, '\u00a0').replace(/-/g, '\u2011');

/**
 * O WhatsApp que recebe briefings, alertas e o relatório. Para trocar, o dono
 * manda um código do número novo; até ele chegar, o número atual continua valendo.
 */
export default function ManagerPhonePanel() {
  const { t } = useTranslation();
  const { data, isLoading, isError, refetch } = useManagerPhone();
  const change = useChangeManagerPhone();
  const pending = data?.pending ?? null;
  const seatable = useSeatableNumber(pending !== null);
  const [editing, setEditing] = useState(false);
  const [phone, setPhone] = useState('');
  const [invalid, setInvalid] = useState(false);
  const [outcome, setOutcome] = useState<'confirmed' | 'expired' | null>(null);
  const waitingFor = useRef<string | null>(null);

  // O pedido sumiu sem o dono desistir: ou o código chegou, ou venceu.
  useEffect(() => {
    if (!data) return;
    if (data.pending) {
      waitingFor.current = data.pending.phone_masked;
      setOutcome(null);
    } else if (waitingFor.current) {
      setOutcome(data.verified && data.phone_masked === waitingFor.current ? 'confirmed' : 'expired');
      waitingFor.current = null;
    }
  }, [data]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const typed = phone.replace(/[^\d+]/g, '');
    const ok = validateFullPhoneNumber(typed);
    setInvalid(!ok);
    if (!ok || change.isPending) return;
    change.mutate({ action: 'start', phone: typed }, { onSuccess: () => { setEditing(false); setPhone(''); } });
  };
  const cancel = () => {
    waitingFor.current = null; // desistir não é "o código venceu"
    change.mutate({ action: 'cancel' }, { onError: () => { waitingFor.current = pending?.phone_masked ?? null; } });
  };

  const problem = change.error instanceof ManagerPhoneError ? change.error : null;
  const problemText = invalid ? t('settings.managerPhone.invalid')
    : change.isError ? t(`settings.managerPhone.${problem?.reason ?? 'failed'}`, { minutes: problem?.minutes }) : null;

  return (
    <section aria-labelledby="manager_phone_title" className="max-w-xl space-y-3">
      <div>
        <p id="manager_phone_title" className="text-sm font-medium text-deep-charcoal">{t('settings.managerPhone.title')}</p>
        <p className="text-xs text-warm-stone">{t('settings.managerPhone.description')}</p>
      </div>

      {isLoading && <p role="status" className="text-sm text-warm-stone">{t('common.loading')}</p>}
      {isError && !data && (
        <div role="alert" className="flex flex-wrap items-center gap-3 text-sm text-red-700">
          {t('settings.managerPhone.loadFailed')}
          <button type="button" onClick={() => void refetch()} className={SECONDARY}>{t('settings.managerPhone.retry')}</button>
        </div>
      )}

      {data && (
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-[15px] tabular-nums text-deep-charcoal">{data.phone_masked ?? t('settings.managerPhone.none')}</span>
          {data.phone_masked && (
            <span className={`rounded-full px-3 py-1 text-xs ${data.verified ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}`}>
              {t(data.verified ? 'settings.managerPhone.verified' : 'settings.managerPhone.unverified')}
            </span>
          )}
          {!pending && !editing && (
            <button type="button" onClick={() => { setOutcome(null); change.reset(); setInvalid(false); setEditing(true); }} className={SECONDARY}>
              {t(data.phone_masked ? 'settings.managerPhone.change' : 'settings.managerPhone.add')}
            </button>
          )}
        </div>
      )}

      {data && !pending && editing && (
        <form onSubmit={submit} noValidate className="space-y-3">
          <div className="max-w-xs">
            <label htmlFor="manager_phone_new" className="mb-1 block text-sm text-deep-charcoal">{t('settings.managerPhone.newLabel')}</label>
            <input
              id="manager_phone_new"
              type="tel"
              autoComplete="tel"
              autoFocus
              value={phone}
              onChange={event => { setPhone(event.target.value); setInvalid(false); }}
              placeholder="+55 11 91234-5678"
              aria-invalid={invalid}
              aria-describedby="manager_phone_help"
              className="w-full rounded-xl border border-glass-border-input bg-white/60 px-3 py-2 text-base text-deep-charcoal focus:border-burgundy focus:outline-none focus:ring-2 focus:ring-burgundy/30 sm:text-sm"
            />
          </div>
          <p id="manager_phone_help" className="text-xs text-warm-stone">{t('settings.managerPhone.help')}</p>
          <div className="flex flex-wrap gap-3">
            <button type="submit" disabled={!phone.trim() || change.isPending} className={PRIMARY}>{t('settings.managerPhone.getCode')}</button>
            <button type="button" onClick={() => { setEditing(false); setPhone(''); setInvalid(false); change.reset(); }} className={SECONDARY}>{t('common.cancel')}</button>
          </div>
        </form>
      )}

      {pending && (
        <div className="space-y-3">
          <p className="text-sm text-deep-charcoal">
            {seatable
              ? t('settings.managerPhone.send', { phone: oneLine(pending.phone_masked), seatable: oneLine(seatable) })
              : t('settings.managerPhone.sendNoNumber', { phone: oneLine(pending.phone_masked) })}
          </p>
          {/* Fora das gravações de sessão: o código e o link com ele. */}
          <div data-sentry-block className="ph-no-capture liquid-capsule flex flex-col items-start gap-4 p-6">
            <p className="font-mono">
              <span aria-hidden="true" className="select-all whitespace-nowrap text-4xl tabular-nums text-deep-charcoal">{`${pending.code.slice(0, 3)} ${pending.code.slice(3)}`}</span>
              <span className="sr-only">{pending.code.split('').join(' ')}</span>
            </p>
            <a href={`https://wa.me/${seatable?.replace(/\D/g, '') ?? ''}?text=${pending.code}`} target="_blank" rel="noopener noreferrer" className={PRIMARY}>
              {t('settings.managerPhone.open')}
            </a>
          </div>
          <p role="status" className="text-sm text-warm-stone">
            {t('settings.managerPhone.waiting')} {data?.verified && t('settings.managerPhone.stillActive')}
          </p>
          <button type="button" onClick={cancel} disabled={change.isPending} className={SECONDARY}>{t('common.cancel')}</button>
        </div>
      )}

      {problemText && <p role="alert" className="text-sm text-red-700">{problemText}</p>}
      {outcome && !editing && (
        <p role="status" className={`text-sm ${outcome === 'confirmed' ? 'text-emerald-700' : 'text-amber-700'}`}>
          {t(`settings.managerPhone.${outcome}`)}
        </p>
      )}
    </section>
  );
}
