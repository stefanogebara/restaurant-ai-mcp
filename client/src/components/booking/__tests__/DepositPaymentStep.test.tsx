import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const confirmPayment = vi.fn();

vi.stubEnv('VITE_STRIPE_PUBLISHABLE_KEY', 'pk_test_placeholder');
vi.mock('@stripe/stripe-js', () => ({ loadStripe: () => Promise.resolve({}) }));
vi.mock('@stripe/react-stripe-js', () => ({
  Elements: ({ children }: { children: ReactNode }) => <>{children}</>,
  PaymentElement: () => <div data-testid="card-form" />,
  useStripe: () => ({ confirmPayment }),
  useElements: () => ({}),
}));

const { default: DepositPaymentStep } = await import('../DepositPaymentStep');

const EXPIRED = /This payment form expired\.\s*No hold was placed on your card\./;
const inMinutes = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString();

function renderStep(expiresAt: string, onCancel = vi.fn(), onSuccess = vi.fn()) {
  render(
    <DepositPaymentStep
      clientSecret="pi_test_secret_test"
      depositAmount={40}
      currency="brl"
      expiresAt={expiresAt}
      onSuccess={onSuccess}
      onCancel={onCancel}
    />,
  );
  return { onCancel, onSuccess };
}

beforeEach(() => { confirmPayment.mockReset(); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe('DepositPaymentStep, expired card form', () => {
  it('says the form expired and never asks Stripe when the quote is already past its time', () => {
    const { onCancel } = renderStep(inMinutes(-1));

    expect(screen.getByRole('alert')).toHaveTextContent(EXPIRED);
    expect(screen.queryByRole('button', { name: /Confirm & Hold/ })).toBeNull();
    expect(screen.queryByTestId('card-form')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Start again' }));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(confirmPayment).not.toHaveBeenCalled();
  });

  it('switches to the expired message when the time runs out while the guest is typing', () => {
    vi.useFakeTimers();
    renderStep(inMinutes(2));
    expect(screen.getByRole('button', { name: /Confirm & Hold/ })).toBeInTheDocument();

    act(() => { vi.advanceTimersByTime(2 * 60_000); });

    expect(screen.getByRole('alert')).toHaveTextContent(EXPIRED);
    expect(screen.queryByRole('button', { name: /Confirm & Hold/ })).toBeNull();
  });

  it('shows the expired message, not the card error, when Stripe says the payment was cancelled', async () => {
    confirmPayment.mockResolvedValue({
      error: { message: 'Ocorreu um erro de processamento.', payment_intent: { status: 'canceled' } },
    });
    renderStep(inMinutes(10));

    fireEvent.click(screen.getByRole('button', { name: /Confirm & Hold/ }));

    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(EXPIRED));
    expect(screen.queryByText('Ocorreu um erro de processamento.')).toBeNull();
  });

  it('still shows the card error from Stripe for a real card problem', async () => {
    confirmPayment.mockResolvedValue({
      error: { message: 'Your card was declined.', payment_intent: { status: 'requires_payment_method' } },
    });
    renderStep(inMinutes(10));

    fireEvent.click(screen.getByRole('button', { name: /Confirm & Hold/ }));

    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Your card was declined.'));
    expect(screen.getByRole('button', { name: /Confirm & Hold/ })).toBeInTheDocument();
  });

  it('calls onSuccess when the hold is placed in time', async () => {
    confirmPayment.mockResolvedValue({ paymentIntent: { status: 'requires_capture' } });
    const { onSuccess } = renderStep(inMinutes(10));

    fireEvent.click(screen.getByRole('button', { name: /Confirm & Hold/ }));

    await waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1));
  });
});
