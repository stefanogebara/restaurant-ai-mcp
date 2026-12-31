import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { loadStripe } from '@stripe/stripe-js';
import type { StripeElementLocale } from '@stripe/stripe-js';
import { Elements, PaymentElement, useStripe, useElements } from '@stripe/react-stripe-js';
import ThiingsIcon from '../common/ThiingsIcon';

const STRIPE_KEY = import.meta.env.VITE_STRIPE_PUBLISHABLE_KEY || '';
// Only initialise Stripe when a key is actually configured. loadStripe('')
// resolves to a broken instance that fails opaquely inside <Elements>.
const stripePromise = STRIPE_KEY ? loadStripe(STRIPE_KEY) : null;

interface DepositPaymentStepProps {
  clientSecret: string;
  depositAmount: number;
  currency: string;
  /** When the server stops honouring this quote. After it, Stripe refuses the card with a generic error. */
  expiresAt?: string;
  onSuccess: () => void;
  onCancel: () => void;
}

// Stop a little early: a hold placed in the last seconds could land after the
// server has already closed the quote, leaving a hold with no reservation.
const EXPIRY_MARGIN_MS = 30_000;
// setTimeout overflows past ~24.8 days and would fire at once.
const MAX_TIMER_MS = 2_000_000_000;

function msUntilExpiry(expiresAt?: string): number | null {
  if (!expiresAt) return null;
  const at = Date.parse(expiresAt);
  return Number.isNaN(at) ? null : at - EXPIRY_MARGIN_MS - Date.now();
}

function DepositForm({ depositAmount, currency, expiresAt, onSuccess, onCancel }: Omit<DepositPaymentStepProps, 'clientSecret'>) {
  const { t, i18n } = useTranslation();
  const stripe = useStripe();
  const elements = useElements();
  const [isProcessing, setIsProcessing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expired, setExpired] = useState(() => {
    const left = msUntilExpiry(expiresAt);
    return left !== null && left <= 0;
  });

  useEffect(() => {
    const left = msUntilExpiry(expiresAt);
    if (left === null) return;
    if (left <= 0) { setExpired(true); return; }
    const timer = setTimeout(() => setExpired(true), Math.min(left, MAX_TIMER_MS));
    return () => clearTimeout(timer);
  }, [expiresAt]);

  const handleSubmit = async () => {
    if (!stripe || !elements) return;
    const left = msUntilExpiry(expiresAt);
    if (left !== null && left <= 0) { setExpired(true); return; }

    setIsProcessing(true);
    setError(null);

    const { error: confirmError, paymentIntent } = await stripe.confirmPayment({
      elements,
      redirect: 'if_required',
    });

    if (confirmError) {
      // The server cancels an expired quote. Stripe then answers with a generic
      // processing error, which reads as a bad card. Say what really happened.
      if (confirmError.payment_intent?.status === 'canceled') {
        setExpired(true);
        setIsProcessing(false);
        return;
      }
      setError(confirmError.message || t('booking.deposit.paymentFailed'));
      setIsProcessing(false);
      return;
    }

    if (paymentIntent && paymentIntent.status === 'requires_capture') {
      onSuccess();
    } else {
      setError(t('booking.deposit.unexpectedStatus'));
      setIsProcessing(false);
    }
  };

  const formatted = new Intl.NumberFormat(i18n.language, { style: 'currency', currency }).format(depositAmount);

  if (expired) {
    return (
      <div className="space-y-5">
        <div className="bg-amber-500/[7%] border border-amber-500/25 rounded-2xl p-4" role="alert" aria-live="assertive">
          <p className="text-sm font-semibold text-deep-charcoal">{t('booking.deposit.expiredTitle')}</p>
          <p className="text-xs text-warm-stone mt-1">{t('booking.deposit.expiredBody')}</p>
        </div>
        <button
          type="button"
          onClick={onCancel}
          className="w-full py-3.5 bg-burgundy hover:bg-burgundy-dark text-white font-semibold rounded-[100px] text-sm transition-colors"
        >
          {t('booking.deposit.startAgain')}
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="bg-amber-500/[7%] border border-amber-500/25 rounded-2xl p-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-amber-500/[12%] flex items-center justify-center text-amber-700 flex-shrink-0">
            <ThiingsIcon name="credit-card" pxSize={18} />
          </div>
          <div>
            <p className="text-sm font-semibold text-deep-charcoal">{t('booking.deposit.heading')}</p>
            <p className="text-xs text-warm-stone">
              {t('booking.deposit.holdNotice', { amount: formatted })}
            </p>
          </div>
        </div>
      </div>

      <PaymentElement
        options={{
          layout: 'tabs',
        }}
      />

      {error && (
        // role="alert" + aria-live ensures screen readers announce
        // payment failures immediately. Without it, a blind user who
        // submitted a declined card would hear nothing — the visual
        // red banner is the only feedback the page currently provides.
        <div className="bg-red-600/10 border border-red-600/20 rounded-xl p-3" role="alert" aria-live="assertive">
          <p className="text-sm text-red-600">{error}</p>
        </div>
      )}

      <div className="flex gap-3">
        <button
          type="button"
          onClick={onCancel}
          disabled={isProcessing}
          className="flex-1 py-3.5 border border-glass-border-dark bg-white/60 backdrop-blur-glass-chip text-stone-gray font-medium rounded-[100px] text-sm hover:bg-white/85 hover:border-muted-stone transition-colors disabled:opacity-50"
        >
          {t('booking.deposit.back')}
        </button>
        <button
          type="button"
          onClick={handleSubmit}
          disabled={!stripe || !elements || isProcessing}
          className="flex-1 py-3.5 bg-burgundy hover:bg-burgundy-dark disabled:bg-border-gray disabled:text-muted-stone text-white font-semibold rounded-[100px] text-sm transition-colors flex items-center justify-center gap-2"
        >
          {isProcessing ? (
            <>
              <div aria-hidden="true" className="animate-spin rounded-full h-4 w-4 border-2 border-white/30 border-t-white" />
              {t('booking.deposit.processing')}
            </>
          ) : (
            t('booking.deposit.confirmAndHold', { amount: formatted })
          )}
        </button>
      </div>
    </div>
  );
}

export default function DepositPaymentStep({ clientSecret, depositAmount, currency, expiresAt, onSuccess, onCancel }: DepositPaymentStepProps) {
  const { t, i18n } = useTranslation();

  if (!clientSecret) return null;

  // Stripe key missing at build time — surface a clear message instead of
  // rendering a silently-broken <Elements> tree.
  if (!stripePromise) {
    console.error('[DepositPaymentStep] VITE_STRIPE_PUBLISHABLE_KEY is unset — cannot render payment form');
    return (
      <div className="bg-red-600/10 border border-red-600/20 rounded-xl p-3">
        <p className="text-sm text-red-600">{t('booking.deposit.unavailable')}</p>
        <button type="button" className="mt-2 min-h-[40px] text-sm font-medium text-deep-charcoal" onClick={onCancel}>
          {t('booking.deposit.back')}
        </button>
      </div>
    );
  }

  return (
    <Elements
      stripe={stripePromise}
      options={{
        clientSecret,
        // Localise Stripe's own field labels + validation errors.
        locale: i18n.language as StripeElementLocale,
        appearance: {
          theme: 'stripe',
          variables: {
            colorPrimary: '#9F1239', // burgundy (token do sistema)
            borderRadius: '10px',
          },
        },
      }}
    >
      <DepositForm depositAmount={depositAmount} currency={currency} expiresAt={expiresAt} onSuccess={onSuccess} onCancel={onCancel} />
    </Elements>
  );
}
