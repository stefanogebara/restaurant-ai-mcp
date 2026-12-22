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

  it('renders AI Insights Bar inline', () => {
    renderDemoDashboard();

    expect(screen.getByTestId('ai-insights-bar')).toBeInTheDocument();
  });
});
