import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

// Mock child components to keep tests focused on DemoDashboard logic
vi.mock('../../components/dashboard/StatsBar', () => ({
  default: (props: Record<string, unknown>) => (
    <div data-testid="stats-bar" data-occupied={props.occupiedTables} data-total={props.totalTables} />
  ),
}));

vi.mock('../../components/dashboard/ReservationsList', () => ({
  default: () => <div data-testid="reservations-list" />,
}));

vi.mock('../../components/dashboard/ActivePartiesPanel', () => ({
  default: (props: { parties: unknown[] }) => (
    <div data-testid="active-parties">{props.parties.length} parties</div>
  ),
}));

// CustomerProfileDrawer transitively imports useAuth and needs AuthProvider.
// Mock it out since the DemoDashboard test isn't asserting drawer content.
vi.mock('../../components/dashboard/CustomerProfileDrawer', () => ({
  default: () => null,
}));

vi.mock('../../components/demo/DemoWaitlistPanel', () => ({
  default: (props: { entries: unknown[] }) => (
    <div data-testid="waitlist-panel">{props.entries.length} waiting</div>
  ),
}));

vi.mock('../../components/demo/DemoAIInsightsBar', () => ({
  default: () => <div data-testid="ai-insights-bar" />,
}));

// Only the ElevenLabs SDK is fake: the call state crosses the real button and hook.
const startSession = vi.hoisted(() => vi.fn());
vi.mock('@elevenlabs/react', () => ({
  useConversation: () => ({
    status: 'disconnected', startSession, endSession: async () => {}, isSpeaking: false,
    getInputVolume: () => 0, getOutputVolume: () => 0,
  }),
}));

const trackDemoFunnel = vi.hoisted(() => vi.fn());
vi.mock('../../lib/analytics', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/analytics')>()),
  trackDemoFunnel,
}));

/** A token demo whose session loads; jsdom has no scrollTo and the chat scrolls its own list. */
function stubTokenDemo(extra: Record<string, unknown> = {}) {
  Element.prototype.scrollTo = vi.fn();
  vi.stubGlobal('fetch', vi.fn(async () => ({
    ok: true,
    json: async () => ({ success: true, restaurant: { id: 'r-1', restaurant_name: 'Mocotó' }, daysLeft: 7, ...extra }),
  })));
}

function renderDemoDashboard(entry = '/demo') {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[entry]}>
        <Routes>
          <Route path="/demo" element={<DemoDashboard />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

// Import the page after mocks are in place
import DemoDashboard from '../DemoDashboard';

// Mock i18n to avoid async locale loading in tests
vi.mock('../../i18n/config', () => ({
  default: {
    language: 'pt-BR',
    changeLanguage: vi.fn(),
    hasResourceBundle: vi.fn(() => true),
    addResourceBundle: vi.fn(),
    on: vi.fn(),
    use: vi.fn(() => ({ use: vi.fn(() => ({ init: vi.fn() })) })),
  },
}));

describe('DemoDashboard', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    localStorage.removeItem('seatable-demo-lang');
    sessionStorage.clear();
    trackDemoFunnel.mockClear();
  });

  const originalScrollTo = Element.prototype.scrollTo;
  afterEach(() => {
    vi.unstubAllGlobals();
    Element.prototype.scrollTo = originalScrollTo;
  });

  it('renders the demo banner, restaurant name, and all panels', () => {
    renderDemoDashboard();

    // Demo banner (PT-BR default)
    expect(screen.getByText(/demo interativa/i)).toBeInTheDocument();

    // Restaurant name (PT-BR default)
    expect(screen.getByText('Cantina da Praça')).toBeInTheDocument();

    // All panels present
    expect(screen.getByTestId('stats-bar')).toBeInTheDocument();
    expect(screen.getByTestId('reservations-list')).toBeInTheDocument();
    expect(screen.getByTestId('active-parties')).toBeInTheDocument();
    expect(screen.getByTestId('waitlist-panel')).toBeInTheDocument();
  });

  it('has 2 active parties and 2 waitlist entries from seed data', () => {
    renderDemoDashboard();

    expect(screen.getByText('2 parties')).toBeInTheDocument();
    expect(screen.getByText('2 waiting')).toBeInTheDocument();
  });

  it('shows stats bar with correct seed table counts', () => {
    renderDemoDashboard();

    const statsBar = screen.getByTestId('stats-bar');
    // 2 occupied (t2, t5), 9 total tables
    expect(statsBar.getAttribute('data-occupied')).toBe('2');
    expect(statsBar.getAttribute('data-total')).toBe('9');
  });

  it('opens walk-in modal on button click', () => {
    renderDemoDashboard();

    // PT-BR default label
    const addButton = screen.getByText('Cliente sem reserva');
    fireEvent.click(addButton);

    expect(screen.getByRole('dialog', { name: /cliente sem reserva/i })).toBeInTheDocument();
  });

  it('shows no test door on a demo without a token', () => {
    renderDemoDashboard();

    expect(screen.queryByText('Teste agora')).not.toBeInTheDocument();
  });

  it('a token demo has the doors, and the chat door reopens the conversation', async () => {
    sessionStorage.setItem('seatable-conversa-vista:tok', '1');
    stubTokenDemo();
    renderDemoDashboard('/demo?token=tok');

    fireEvent.click(await screen.findByRole('button', { name: /Conversar por escrito/ }));

    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ligar para ela' })).toBeInTheDocument();
  });

  it('the exit popup stays hidden while a call is active, and shows after it', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true, value: { getUserMedia: async () => ({ getTracks: () => [] }) },
    });
    try {
      sessionStorage.setItem('seatable-conversa-vista:tok', '1');
      stubTokenDemo();
      startSession.mockReset().mockResolvedValue('conv');
      renderDemoDashboard('/demo?token=tok');
      const button = await screen.findByRole('button', { name: 'Ligar para ela' });
      await act(async () => { fireEvent.click(button); });
      const call = startSession.mock.calls[0][0] as { onConnect: () => void; onDisconnect: () => void };
      act(() => { call.onConnect(); });

      // The visitor moves the mouse out at the top, after the 5 s of grace.
      act(() => { vi.advanceTimersByTime(6000); });
      act(() => { document.dispatchEvent(new MouseEvent('mouseleave', { clientY: 0 })); });
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

      // Proves that the popup was asked for and only waited for the call.
      act(() => { call.onDisconnect(); });
      expect(screen.getByRole('dialog')).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
      Reflect.deleteProperty(navigator, 'mediaDevices');
    }
  });

  it('demo_dashboard_revealed is counted once when the chat is reopened', async () => {
    stubTokenDemo();
    renderDemoDashboard('/demo?token=tok');
    const reveals = () => trackDemoFunnel.mock.calls.filter(([p]) => p.step === 'demo_dashboard_revealed');

    fireEvent.click(await screen.findByRole('button', { name: /Pular e ver o painel/ }));
    expect(reveals()).toHaveLength(1);

    fireEvent.click(screen.getByRole('button', { name: /Conversar por escrito/ }));
    fireEvent.click(screen.getByRole('button', { name: /Pular e ver o painel/ }));
    expect(reveals()).toHaveLength(1);
  });

  it('a test the visitor may keep shows nothing about who keeps it', async () => {
    sessionStorage.setItem('seatable-conversa-vista:tok', '1');
    stubTokenDemo({ keep: { allowed: true } });
    renderDemoDashboard('/demo?token=tok');

    await screen.findByRole('button', { name: /Conversar por escrito/ });
    expect(screen.queryByRole('button', { name: 'Criar a minha' })).not.toBeInTheDocument();
  });

  it('a preview that needs the lead phone leads to the WhatsApp door', async () => {
    sessionStorage.setItem('seatable-conversa-vista:tok', '1');
    stubTokenDemo({ keep: { allowed: false, reason: 'lead_phone_required' } });
    Element.prototype.scrollIntoView = vi.fn();
    renderDemoDashboard('/demo?token=tok');

    fireEvent.click(await screen.findByRole('button', { name: 'Confirmar meu WhatsApp' }));
    expect(screen.getByLabelText('Seu número de WhatsApp')).toHaveFocus();
    expect(screen.getByRole('button', { name: 'Criar a minha' })).toBeInTheDocument();
  });

  it('a refused visitor sees no "keep your data" in the banner; the others do', async () => {
    sessionStorage.setItem('seatable-conversa-vista:tok', '1');
    stubTokenDemo({ daysLeft: 5, keep: { allowed: false, reason: 'lead_without_mobile' } });
    const { unmount } = renderDemoDashboard('/demo?token=tok');
    await screen.findByRole('button', { name: 'Criar a minha' });
    expect(screen.getByText(/dias restantes/)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Manter meus dados/ })).not.toBeInTheDocument();
    unmount();
    stubTokenDemo({ daysLeft: 5, keep: { allowed: true } });
    renderDemoDashboard('/demo?token=tok');
    expect(await screen.findByRole('link', { name: /Manter meus dados/ })).toBeInTheDocument();
  });

  it('coming from the sign-up to the WhatsApp door: no chat over it, and the focus is in the phone field', async () => {
    stubTokenDemo({ keep: { allowed: false, reason: 'lead_phone_required' } });
    Element.prototype.scrollIntoView = vi.fn();
    renderDemoDashboard('/demo?token=tok#porta-whatsapp');
    const phone = await screen.findByLabelText('Seu número de WhatsApp');
    expect(phone).toHaveFocus();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  describe('the lead verifies the phone while the page is open', () => {
    const refused = { keep: { allowed: false, reason: 'lead_phone_required' }, daysLeft: 5 };
    let session: object | null;
    let reads: number;
    beforeEach(() => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      sessionStorage.setItem('seatable-conversa-vista:tok', '1');
      Element.prototype.scrollIntoView = vi.fn();
      session = refused; reads = 0;
      vi.stubGlobal('fetch', vi.fn(async (url: string) => {
        if (url === '/api/demo-send-whatsapp') return Response.json({ success: true, data: { can_reply: true, code: '4821' } });
        reads += 1;
        if (!session) return Response.json({ error: 'x' }, { status: 500 });
        return Response.json({ success: true, restaurant: { id: 'r-1', restaurant_name: 'Mocotó' }, ...session });
      }));
    });
    afterEach(() => { vi.useRealTimers(); });
    const pass = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
    async function sendTest() {
      renderDemoDashboard('/demo?token=tok');
      fireEvent.change(await screen.findByLabelText('Seu número de WhatsApp'), { target: { value: '5511999998888' } });
      fireEvent.click(screen.getByRole('button', { name: 'Enviar' }));
      expect(await screen.findByText('4821')).toBeInTheDocument();
    }

    it('"Quem fica com ela" goes away without a reload, and nothing is asked any more', async () => {
      await sendTest();
      expect(screen.getByRole('region', { name: 'Quem fica com ela' })).toBeInTheDocument();
      session = { ...refused, keep: { allowed: true } };
      await pass(6000);
      expect(screen.queryByRole('region', { name: 'Quem fica com ela' })).not.toBeInTheDocument();
      const before = reads;
      await pass(60_000);
      expect(reads).toBe(before);
    });

    it('nothing is asked before a code is on the page, and not for more than 5 minutes', async () => {
      renderDemoDashboard('/demo?token=tok');
      await screen.findByLabelText('Seu número de WhatsApp');
      await pass(60_000);
      expect(reads).toBe(1);
      fireEvent.change(screen.getByLabelText('Seu número de WhatsApp'), { target: { value: '5511999998888' } });
      fireEvent.click(screen.getByRole('button', { name: 'Enviar' }));
      expect(await screen.findByText('4821')).toBeInTheDocument();
      await pass(6 * 60_000);
      const before = reads;
      expect(before).toBeGreaterThan(50);
      await pass(6 * 60_000);
      expect(reads).toBe(before);
    });

    it('a read that fails does not say that the demo was not found', async () => {
      await sendTest();
      session = null;
      await pass(6000);
      expect(screen.queryByRole('link', { name: /[Cc]riar (um )?novo demo/ })).not.toBeInTheDocument();
      expect(document.querySelector('.bg-amber-50')).toBeNull();
      expect(screen.getByText('4821')).toBeInTheDocument();
    });

    it('the message went to the wrong number: "Confirmar meu WhatsApp" still leads to a way to type another', async () => {
      await sendTest();
      fireEvent.click(screen.getByRole('button', { name: 'Confirmar meu WhatsApp' }));
      const other = screen.getByRole('button', { name: 'Usar outro número' });
      expect(other).toHaveFocus();
      fireEvent.click(other);
      expect(screen.getByLabelText('Seu número de WhatsApp')).toHaveFocus();
      expect(screen.queryByText('4821')).not.toBeInTheDocument();
    });
  });

  describe('an expired test', () => {
    const past = { reservation_id: 'R1', record_id: '1', customer_name: 'Ana do Teste', party_size: 4, date: '2026-01-02', time: '20:30', status: 'confirmed', is_test: true, is_seed: false };
    const example = { ...past, reservation_id: 'R2', record_id: '2', customer_name: 'Bruno Exemplo', is_seed: true };
    const expired = { expired: true, daysLeft: 0, keep: { allowed: true }, reservations: [example, past], tables: [] };

    it('says so in amber, closes the three tests, shows the past bookings, and "Ficar com ela" carries the token', async () => {
      stubTokenDemo(expired);
      renderDemoDashboard('/demo?token=tok');

      const notice = await screen.findByRole('region', { name: 'O teste terminou' });
      expect(notice.querySelector('.text-amber-800')).not.toBeNull();
      const keep = screen.getByRole('link', { name: 'Ficar com ela' });
      expect(keep).toHaveAttribute('href', '/login?from=demo&token=tok');
      expect(screen.getByRole('button', { name: /Conversar por escrito/ })).toBeDisabled();
      expect(screen.getByRole('button', { name: /Ligar para ela/ })).toBeDisabled();
      expect(screen.getByRole('button', { name: /Testar no seu WhatsApp/ })).toBeDisabled();
      expect(screen.queryByLabelText('Seu número de WhatsApp')).not.toBeInTheDocument();
      // The conversation of the first visit does not cover the page.
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

      const rows = screen.getByRole('region', { name: 'Reservas do teste' }).querySelectorAll('li');
      expect(rows).toHaveLength(2);
      expect(rows[0]).toHaveTextContent('Ana do Teste');
      expect(rows[0]).toHaveTextContent('20:30');
      // Its answers would be the ready-made ones, with invented numbers.
      expect(screen.queryByTestId('ai-insights-bar')).not.toBeInTheDocument();
      expect(screen.queryByText(/dias restantes/)).not.toBeInTheDocument();

      fireEvent.click(keep);
      expect(localStorage.getItem('pending_demo_token')).toBe('tok');
      localStorage.removeItem('pending_demo_token');
    });

    it('the WhatsApp view and the exit popup offer no test either', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      try {
        stubTokenDemo(expired);
        renderDemoDashboard('/demo?token=tok');
        await screen.findByRole('link', { name: 'Ficar com ela' });
        const inputs = screen.queryAllByRole('textbox').length;
        fireEvent.click(screen.getAllByRole('button', { name: /WhatsApp/ }).find((el) => !(el as HTMLButtonElement).disabled)!);
        expect(screen.queryAllByRole('textbox')).toHaveLength(inputs);
        act(() => { vi.advanceTimersByTime(6000); });
        act(() => { document.dispatchEvent(new MouseEvent('mouseleave', { clientY: 0 })); });
        expect(screen.getByRole('dialog')).toBeInTheDocument();
        expect(screen.queryByLabelText('Seu número de WhatsApp')).not.toBeInTheDocument();
        expect(screen.getByRole('dialog')).not.toHaveTextContent(/WhatsApp/);
      } finally { vi.useRealTimers(); }
    });

    it('a preview the visitor may not keep: only "Criar a minha", with no closed door to go to', async () => {
      stubTokenDemo({ ...expired, keep: { allowed: false, reason: 'lead_phone_required' } });
      renderDemoDashboard('/demo?token=tok');
      expect(await screen.findByRole('button', { name: 'Criar a minha' })).toBeInTheDocument();
      expect(screen.queryByRole('link', { name: 'Ficar com ela' })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Confirmar meu WhatsApp' })).not.toBeInTheDocument();
      expect(screen.queryByText(/confirme o WhatsApp/)).not.toBeInTheDocument();
    });
  });

  it('renders AI Insights Bar inline', () => {
    renderDemoDashboard();

    expect(screen.getByTestId('ai-insights-bar')).toBeInTheDocument();
  });
});
