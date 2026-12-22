import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import QuemFicaComEla from '../QuemFicaComEla';

const scraped = { name: 'Mocotó', phone: '+55 11 3333-4444', source: 'prospect_previa' };
const assign = vi.fn();

function setup(props: Partial<React.ComponentProps<typeof QuemFicaComEla>> = {}) {
  vi.stubGlobal('location', { ...window.location, assign });
  const onGoToDoor = vi.fn();
  render(
    <QuemFicaComEla
      reason="lead_phone_required" name="Mocotó" city="São Paulo" country="BR"
      scrapedData={scraped as never} lang="pt-BR" onGoToDoor={onGoToDoor} {...props}
    />,
  );
  return { onGoToDoor };
}
const reply = (status: number, body: unknown) =>
  vi.fn<(url: string, init?: RequestInit) => Promise<unknown>>(async () => ({ ok: status < 400, status, json: async () => body }));
const create = () => screen.getByRole('button', { name: 'Criar a minha' });
const click = async (el: HTMLElement) => { await act(async () => { fireEvent.click(el); }); };

afterEach(() => { vi.unstubAllGlobals(); assign.mockReset(); });

describe('QuemFicaComEla', () => {
  it('lead_phone_required: the reason, the WhatsApp door and "Criar a minha"', () => {
    const { onGoToDoor } = setup();
    expect(screen.getByText(/confirme o WhatsApp/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar meu WhatsApp' }));
    expect(onGoToDoor).toHaveBeenCalledTimes(1);
    expect(create()).toHaveClass('min-h-11', 'border-deep-charcoal/40');
  });

  it('lead_without_mobile: its own reason and only "Criar a minha"', () => {
    setup({ reason: 'lead_without_mobile' });
    expect(screen.getByText(/não temos um celular/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Confirmar meu WhatsApp' })).not.toBeInTheDocument();
    // The only action: DESIGN.md's primary CTA, a filled burgundy pill.
    expect(create()).toHaveClass('bg-burgundy', 'text-white', 'rounded-full');
  });

  it.each([false, true])('lead_code_required (expired: %s): the quiet way out under the code, for who is not that restaurant', (expired) => {
    setup({ reason: 'lead_code_required', expired });
    expect(screen.getByText(/Não é do restaurante/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Confirmar meu WhatsApp' })).not.toBeInTheDocument();
    // The code step has the main button of that screen.
    expect(create()).not.toHaveClass('bg-burgundy');
  });

  it('expired: the WhatsApp door is shut, so it is not offered', () => {
    setup({ expired: true });
    expect(screen.queryByText(/confirme o WhatsApp/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Confirmar meu WhatsApp' })).not.toBeInTheDocument();
    expect(create()).toHaveClass('bg-burgundy');
  });

  it.each([['en', 'Create my own'], ['es', 'Crear la mía']])('speaks %s', (lang, label) => {
    setup({ lang });
    expect(screen.getByRole('button', { name: label })).toBeInTheDocument();
  });

  it('writes to the reader as "tú" in Spanish', () => {
    setup({ lang: 'es' });
    expect(screen.getByText(/en el que te escribimos/)).toBeInTheDocument();
  });

  it('posts the same name, city and scraped data, and opens the new test', async () => {
    const fetchMock = reply(201, { success: true, demo_url: '/demo/new-token?lang=pt-BR' });
    vi.stubGlobal('fetch', fetchMock);
    setup();
    await click(create());

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('/api/demo/create');
    expect(init?.method).toBe('POST');
    expect(JSON.parse(String(init?.body))).toMatchObject({
      restaurant_name: 'Mocotó', city: 'São Paulo', country: 'BR', scraped_data: scraped,
      demo_language: 'pt-BR', cuisine_type: 'Restaurant',
    });
    expect(assign).toHaveBeenCalledWith('/demo/new-token?lang=pt-BR');
  });

  it('a double click creates one test only', async () => {
    let answer: (v: unknown) => void = () => {};
    const fetchMock = vi.fn(() => new Promise((resolve) => { answer = resolve; }));
    vi.stubGlobal('fetch', fetchMock);
    setup();
    const button = create();
    // Both clicks before React paints the disabled state.
    act(() => { button.click(); button.click(); });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const busy = screen.getByRole('button', { name: 'Criando…' });
    // Still in the tab order: the focus of who pressed it is not lost.
    expect(busy).toHaveAttribute('aria-disabled', 'true');
    expect(busy).toBeEnabled();
    expect(screen.getByRole('status')).toHaveTextContent('Criando…');

    await act(async () => { answer({ ok: true, status: 201, json: async () => ({ demo_url: '/demo/x' }) }); });
    // Still locked while the browser leaves the page.
    fireEvent.click(screen.getByRole('button', { name: 'Criando…' }));
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('"back" from the new test (page kept by the browser): the button works again', async () => {
    const fetchMock = reply(201, { demo_url: '/demo/x' });
    vi.stubGlobal('fetch', fetchMock);
    setup();
    await click(create());
    const shown = (persisted: boolean) => act(() => { window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted })); });
    shown(false);
    expect(screen.getByRole('button', { name: 'Criando…' })).toBeInTheDocument();
    shown(true);
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
    await click(create());
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['rate limit', reply(429, { error: 'Too Many Requests', retryAfter: 600 }), /Tente de novo em 10 minutos/],
    ['server error', reply(500, { error: 'Failed to create demo restaurant' }), /Não conseguimos criar/],
    ['no network', vi.fn(async () => { throw new Error('offline'); }), /Não conseguimos criar/],
    ['address of another site', reply(201, { demo_url: '//evil.example/x' }), /Não conseguimos criar/],
  ])('%s: a message, and the button works again', async (_label, fetchMock, message) => {
    vi.stubGlobal('fetch', fetchMock);
    setup();
    await click(create());
    expect(screen.getByRole('alert')).toHaveTextContent(message);
    expect(assign).not.toHaveBeenCalled();
    expect(create()).toHaveAttribute('aria-disabled', 'false');
  });
});
