import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import i18n from '../../../i18n/config';
import ManagerPhonePanel from '../ManagerPhonePanel';

const { fetchMock } = vi.hoisted(() => ({ fetchMock: vi.fn() }));
vi.mock('../../../services/api', () => ({ authFetch: fetchMock }));

const OLD = { phone_masked: '+34 •••• 2963', verified: true, pending: null };
const PENDING = { ...OLD, pending: { code: '482913', phone_masked: '+55 •••• 4321', expires_at: '2099-01-01T00:00:00Z' } };
let server: { status: number; body: unknown };
let started: { status: number; body: unknown };
const sent = () => fetchMock.mock.calls.filter(([, init]) => init?.body).map(([, init]) => JSON.parse(init.body))
  .filter(body => body.action !== 'status');

beforeEach(() => {
  server = { status: 200, body: OLD };
  started = { status: 200, body: PENDING };
  fetchMock.mockReset().mockImplementation(async (url: string, init?: { body: string }) => {
    if (url === '/api/whatsapp-status') return { ok: true, status: 200, json: async () => ({ meta: { approved: true, phone_number: '+55 11 90000-1111' } }) };
    const { action } = JSON.parse(init!.body);
    if (action === 'start') { if (started.status === 200) server = started; }
    if (action === 'cancel') server = { status: 200, body: OLD };
    const answer = action === 'start' ? started : server;
    return { ok: answer.status === 200, status: answer.status, json: async () => answer.body };
  });
});
afterEach(async () => { vi.useRealTimers(); await i18n.changeLanguage('en'); });

function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}><ManagerPhonePanel /></QueryClientProvider>);
}
async function ask(phone = '+55 11 98765-4321') {
  await userEvent.click(await screen.findByRole('button', { name: 'Change number' }));
  await userEvent.type(screen.getByLabelText('New WhatsApp number'), phone);
  await userEvent.click(screen.getByRole('button', { name: 'Get the code' }));
}

describe('ManagerPhonePanel', () => {
  it('shows the current number masked, with its state', async () => {
    mount();
    expect(await screen.findByText('+34 •••• 2963')).toBeInTheDocument();
    expect(screen.getByText('Verified')).toHaveClass('text-emerald-700');
  });

  it('says when there is no number, or when it is not verified', async () => {
    server.body = { phone_masked: null, verified: false, pending: null };
    const { unmount } = mount();
    expect(await screen.findByRole('button', { name: 'Add number' })).toBeInTheDocument();
    unmount();
    server.body = { phone_masked: '+34 •••• 2963', verified: false, pending: null };
    mount();
    expect(await screen.findByText('Not verified')).toHaveClass('text-amber-700');
  });

  it('shows the code to send, and that the current number still works', async () => {
    mount();
    await ask();
    expect(sent()).toEqual([{ action: 'start', phone: '+5511987654321' }]);
    expect(await screen.findByText('482 913')).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: 'Open WhatsApp with the code' })).toHaveAttribute('href', 'https://wa.me/5511900001111?text=482913');
    expect(screen.getByText(/keeps receiving everything until/)).toBeInTheDocument();
  });

  it('refuses a number without the country code before asking the server', async () => {
    mount();
    await ask('11 98765-4321');
    expect(screen.getByRole('alert')).toHaveTextContent('country code');
    expect(sent()).toEqual([]);
  });

  it.each([
    [409, { code: 'manager_phone_taken' }, 'another restaurant'],
    [429, { retryAfter: 600 }, '10 min'],
    [500, {}, 'Try again'],
  ])('explains a refusal (%i)', async (status, body, text) => {
    started = { status, body };
    mount();
    await ask();
    expect(await screen.findByRole('alert')).toHaveTextContent(text);
  });

  it('confirms by itself when the code arrives', async () => {
    server.body = PENDING;
    vi.useFakeTimers({ shouldAdvanceTime: true });
    mount();
    await screen.findByText('482 913');
    server.body = { phone_masked: '+55 •••• 4321', verified: true, pending: null };
    await act(() => vi.advanceTimersByTimeAsync(3100));
    expect(await screen.findByText(/Number confirmed/)).toBeInTheDocument();
    expect(screen.getByText('+55 •••• 4321')).toBeInTheDocument();
  });

  it('says when the code expired, and the current number is still there', async () => {
    server.body = PENDING;
    vi.useFakeTimers({ shouldAdvanceTime: true });
    mount();
    await screen.findByText('482 913');
    server.body = OLD;
    await act(() => vi.advanceTimersByTimeAsync(3100));
    expect(await screen.findByText(/code expired/)).toBeInTheDocument();
    expect(screen.getByText('+34 •••• 2963')).toBeInTheDocument();
  });

  it('giving up goes back without calling it expired', async () => {
    server.body = PENDING;
    mount();
    await userEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
    expect(sent()).toEqual([{ action: 'cancel' }]);
    expect(await screen.findByRole('button', { name: 'Change number' })).toBeInTheDocument();
    expect(screen.queryByText(/code expired/)).not.toBeInTheDocument();
  });

  it('a failed load offers to try again', async () => {
    server = { status: 500, body: {} };
    mount();
    await screen.findByRole('alert');
    server = { status: 200, body: OLD };
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('+34 •••• 2963')).toBeInTheDocument();
  });

  it.each([['pt-BR', 'Mudar número'], ['es', 'Cambiar número']])('speaks %s', async (language, button) => {
    await i18n.changeLanguage(language);
    mount();
    expect(await screen.findByRole('button', { name: button })).toBeInTheDocument();
  });
});
