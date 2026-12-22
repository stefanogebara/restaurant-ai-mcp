import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import PreviaPage from '../PreviaPage';

vi.mock('../../lib/analytics', () => ({ trackWhatsAppTapped: vi.fn() }));
const expired = vi.hoisted(() => ({ now: false }));
vi.mock('../../hooks/useDemoSession', () => ({
  useDemoSession: (token?: string) => ({
    data: token ? { expired: expired.now, restaurant: { scraped_data: { name: 'Casa do Zé', rating: 4.5, review_count: 10 } } } : undefined,
    isLoading: false,
    isError: false,
  }),
}));
vi.mock('../../components/previa/PreviaBlindSpots', () => ({ default: () => null }));

const renderizar = (path: string) => render(
  <MemoryRouter initialEntries={[path]}>
    <Routes>
      <Route path="/previa" element={<PreviaPage />} />
      <Route path="/previa/:token" element={<PreviaPage />} />
    </Routes>
  </MemoryRouter>,
);

beforeEach(() => {
  vi.restoreAllMocks();
  expired.now = false;
  window.HTMLElement.prototype.scrollTo = vi.fn();
});

describe('PreviaPage: "Ver no seu próprio WhatsApp"', () => {
  it('prévia com token mostra o box e o envio leva o token', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(() => Promise.resolve({
      ok: true, json: () => Promise.resolve({ success: true, data: { can_reply: false } }),
    } as Response));
    renderizar('/previa/tok-da-previa');

    const campo = await screen.findByLabelText(/seu número/i);
    await userEvent.type(campo, '5511999998888');
    await userEvent.click(within(campo.closest('div')!.parentElement!).getByRole('button', { name: /^enviar$/i }));

    await waitFor(() => expect(fetchSpy.mock.calls.some(([u]) => u === '/api/demo-send-whatsapp')).toBe(true));
    const call = fetchSpy.mock.calls.find(([u]) => u === '/api/demo-send-whatsapp')!;
    expect(JSON.parse((call[1] as RequestInit).body as string).token).toBe('tok-da-previa');
  });

  it('prévia sem token (exemplo interno / prévia fixa) não mostra o box', () => {
    renderizar('/previa');
    expect(screen.queryByLabelText(/seu número/i)).not.toBeInTheDocument();
  });
});

describe('PreviaPage: "Testar e ficar com ela"', () => {
  it('one quiet link under the main button, to the test page; the main button stays', () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}'));
    renderizar('/previa/tok-da-previa');
    const link = screen.getByRole('link', { name: 'Testar e ficar com ela' });
    expect(link).toHaveAttribute('href', '/demo/tok-da-previa');
    expect(link).toHaveClass('min-h-11', 'underline');
    expect(link).not.toHaveClass('bg-burgundy');
    const main = screen.getByRole('link', { name: /Me chama aqui/ });
    expect(main).toHaveAttribute('href', expect.stringMatching(/^https:\/\/wa\.me\//));
    expect(main.compareDocumentPosition(link) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('the internal example has no test to open', () => {
    renderizar('/previa');
    expect(screen.queryByRole('link', { name: 'Testar e ficar com ela' })).not.toBeInTheDocument();
  });
});

describe('PreviaPage: an expired preview now loads', () => {
  it('still says that the link expired, opens no chat, and leads to the test page', () => {
    expired.now = true;
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}'));
    renderizar('/previa/tok-da-previa');
    expect(screen.getByText('Esse link expirou')).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ver o que ficou do teste' })).toHaveAttribute('href', '/demo/tok-da-previa');
    // Olímpia is not told that the lead saw the preview.
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
