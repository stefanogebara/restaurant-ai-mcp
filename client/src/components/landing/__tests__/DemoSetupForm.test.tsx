/**
 * DemoSetupForm — gate-free entry contract (plano Demo em Conversa, F1)
 *
 * Locks three behaviors of the redesigned funnel entry:
 *
 *   1. NO EMAIL GATE — onSubmit fires with only {restaurant_name, city,
 *      scraped_data}; there is no email input anywhere in the form.
 *   2. NO AUTO-SELECT — a single Google result is never assumed to be the
 *      owner's restaurant (Text Search fuzzy-matched a real, different
 *      restaurant for a nonexistent query in production). Selection is an
 *      explicit tap, and creation requires the "É este o seu restaurante?"
 *      confirmation.
 *   3. MANUAL ESCAPE — search error and zero-results states both surface a
 *      working "create anyway" path with scraped_data: null, so a new
 *      restaurant that isn't on Google can't dead-end the funnel.
 */

import { describe, it, expect, vi, beforeEach, afterEach, beforeAll } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import i18n from '../../../i18n/config';
import DemoSetupForm from '../DemoSetupForm';

// Force EN for the whole file so placeholder/regex matchers stay locale-stable.
// Without this we inherit whatever the test setup picked (PT in CI today).
beforeAll(async () => {
  await i18n.changeLanguage('en');
});

// Silence the analytics module — it ships its own side effects on import.
vi.mock('../../../lib/analytics', () => ({
  trackDemoStarted: vi.fn(),
  trackDemoFunnel: vi.fn(),
}));

const RESULT = {
  name: 'Empório Quintal da Vovó',
  address: 'R. Caramuru, 208 - Vila Maristela',
  phone: '+55 18 99744-0280',
  rating: 4.7,
  review_count: 461,
  cuisine_type: 'Brazilian',
  website: null,
  google_maps_url: null,
  editorial_summary: null,
  business_hours: null,
  hours_text: null,
  top_reviews: [],
};

function fillSearch(name: string, city: string) {
  fireEvent.change(screen.getByPlaceholderText(/restaurant name/i), {
    target: { value: name },
  });
  fireEvent.change(screen.getByPlaceholderText(/city/i), {
    target: { value: city },
  });
  fireEvent.click(screen.getByRole('button', { name: /find it/i }));
}

describe('DemoSetupForm — gate-free entry', () => {
  const onSubmit = vi.fn();

  beforeEach(() => {
    onSubmit.mockClear();
    vi.stubGlobal('fetch', vi.fn());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('renders no email input at any point in the flow', async () => {
    (globalThis.fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      ok: true,
      json: async () => ({ success: true, results: [RESULT] }),
    });

    render(<DemoSetupForm onSubmit={onSubmit} isSubmitting={false} submitError={null} />);
    fillSearch('Quintal', 'Pres. Prudente');
    await screen.findByText(RESULT.name);

    expect(document.querySelector('input[type="email"]')).toBeNull();
  });

  it('offers a new restaurant before any Google search and waits for name and city', async () => {
    render(<DemoSetupForm onSubmit={onSubmit} isSubmitting={false} submitError={null} />);

    fireEvent.click(screen.getByRole('button', { name: /new restaurant/i }));
    const create = screen.getByRole('button', { name: /create receptionist/i });
    expect(create).toBeDisabled();
    expect(globalThis.fetch).not.toHaveBeenCalled();

    fireEvent.change(screen.getByPlaceholderText(/restaurant name/i), { target: { value: 'New House' } });
    fireEvent.change(screen.getByPlaceholderText(/city/i), { target: { value: 'Madrid' } });
    expect(create).toBeEnabled();
    fireEvent.click(create);

    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith({
      restaurant_name: 'New House', city: 'Madrid', scraped_data: null,
      manual: { cuisine_type: null, open_time: '12:00', close_time: '23:00', vibe_tags: [] },
    }));
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });

  it('keeps typed identity when switching between the two paths', () => {
    render(<DemoSetupForm onSubmit={onSubmit} isSubmitting={false} submitError={null} />);
    fireEvent.change(screen.getByPlaceholderText(/restaurant name/i), { target: { value: 'Casa Nova' } });
    fireEvent.change(screen.getByPlaceholderText(/city/i), { target: { value: 'Lisbon' } });

    fireEvent.click(screen.getByRole('button', { name: /new restaurant/i }));
    fireEvent.click(screen.getByRole('button', { name: /already open/i }));

    expect(screen.getByPlaceholderText(/restaurant name/i)).toHaveValue('Casa Nova');
    expect(screen.getByPlaceholderText(/city/i)).toHaveValue('Lisbon');
    expect(screen.getByRole('button', { name: /find it/i })).toBeEnabled();
  });

  it('submits the new restaurant with Enter after its required fields are filled', async () => {
    render(<DemoSetupForm onSubmit={onSubmit} isSubmitting={false} submitError={null} />);
    fireEvent.click(screen.getByRole('button', { name: /new restaurant/i }));
    fireEvent.change(screen.getByPlaceholderText(/restaurant name/i), { target: { value: 'Casa Nova' } });
    fireEvent.change(screen.getByPlaceholderText(/city/i), { target: { value: 'Lisbon' } });

    fireEvent.submit(screen.getByRole('button', { name: /create receptionist/i }).closest('form')!);

    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({
      restaurant_name: 'Casa Nova', city: 'Lisbon', scraped_data: null,
    })));
  });

  it('does NOT auto-select a single result; confirmation requires an explicit tap', async () => {
    (globalThis.fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      ok: true,
      json: async () => ({ success: true, results: [RESULT] }),
    });

    render(<DemoSetupForm onSubmit={onSubmit} isSubmitting={false} submitError={null} />);
    // The production incident: a NONEXISTENT restaurant fuzzy-matched a real
    // one as the single result. The form must show it as a choice, not as
    // "your restaurant".
    fillSearch('Cantinho da Vó Zilda', 'Pres. Prudente');

    await screen.findByText(RESULT.name);
    expect(screen.queryByText(/is this your restaurant/i)).toBeNull();

    fireEvent.click(screen.getByText(RESULT.name));
    await screen.findByText(/is this your restaurant/i);

    fireEvent.click(screen.getByRole('button', { name: /yes, that's it/i }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit).toHaveBeenCalledWith({
      restaurant_name: RESULT.name,
      city: 'Pres. Prudente',
      scraped_data: RESULT,
    });
  });

  it('search ERROR leads to the new-restaurant path with sane defaults', async () => {
    // Backend returns an error — production sees this when Google Places
    // is rate-limited or down. Form must NOT trap the user on the search step.
    (globalThis.fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      ok: false,
      json: async () => ({ success: false, error: 'Search failed' }),
    });

    render(<DemoSetupForm onSubmit={onSubmit} isSubmitting={false} submitError={null} />);
    fillSearch('Obscure Diner', 'Nowhere');

    const continueBtn = await screen.findByRole('button', { name: /continue without search/i });
    fireEvent.click(continueBtn);

    // Everything in the 3-question step is optional — the submit works
    // immediately with defaults.
    fireEvent.click(await screen.findByRole('button', { name: /create receptionist/i }));

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit).toHaveBeenCalledWith({
      restaurant_name: 'Obscure Diner',
      city: 'Nowhere',
      scraped_data: null,
      manual: { cuisine_type: null, open_time: '12:00', close_time: '23:00', vibe_tags: [] },
    });
  });

  it('ZERO RESULTS shows the 3 questions and forwards the owner answers', async () => {
    // Common for new places not yet on Google Maps — the exact audience the
    // "restaurante novo" path serves.
    (globalThis.fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      ok: true,
      json: async () => ({ success: true, results: [] }),
    });

    render(<DemoSetupForm onSubmit={onSubmit} isSubmitting={false} submitError={null} />);
    fillSearch('Brand New Place', 'Anytown');

    fireEvent.click(await screen.findByText(/personalize \(optional\)/i));
    fireEvent.click(screen.getByRole('button', { name: 'Brazilian' }));
    fireEvent.click(screen.getByRole('button', { name: 'Romantic' }));
    fireEvent.click(screen.getByRole('button', { name: 'Upscale' }));
    fireEvent.click(screen.getByRole('button', { name: /create receptionist/i }));

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit).toHaveBeenCalledWith({
      restaurant_name: 'Brand New Place',
      city: 'Anytown',
      scraped_data: null,
      manual: {
        cuisine_type: 'Brazilian',
        open_time: '12:00',
        close_time: '23:00',
        vibe_tags: ['romantic', 'upscale'],
      },
    });
  });
});

/**
 * Sugestões ao digitar. O que estes testes travam é a conta do Google e a
 * regra antiga de nunca presumir o restaurante:
 *   - nada é pedido com menos de três letras;
 *   - a ficha (a chamada paga) só sai num clique ou Enter, com o MESMO id de
 *     sessão das sugestões, e nunca ao andar pela lista com as setas;
 *   - a escolha ainda passa pelo "É este o seu restaurante?" e vai direto
 *     como scraped_data, sem uma segunda busca;
 *   - se as sugestões falharem, nome, cidade e Buscar continuam funcionando.
 */
describe('DemoSetupForm — sugestões ao digitar', () => {
  const onSubmit = vi.fn();
  const FICHA = { ...RESULT, name: 'Bráz Pizzaria - Pinheiros', city: 'São Paulo', country_code: 'BR', timezone: 'America/Sao_Paulo' };
  type Call = { input?: string; place_id?: string; session: string };
  let calls: Call[];

  beforeEach(() => {
    onSubmit.mockClear();
    calls = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: { body: string }) => {
      if (!String(url).endsWith('/api/place-suggest')) throw new Error(`unexpected call: ${url}`);
      const body = JSON.parse(init.body) as Call;
      calls.push(body);
      return {
        ok: true,
        json: async () => (body.place_id
          ? { result: FICHA }
          : { suggestions: [
              { place_id: 'place-braz-pinheiros', name: 'Bráz Pizzaria', detail: 'Pinheiros, São Paulo' },
              { place_id: 'place-braz-moema', name: 'Bráz Pizzaria', detail: 'Moema, São Paulo' },
            ] }),
      };
    }));
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  const typeName = (value: string) =>
    fireEvent.change(screen.getByPlaceholderText(/restaurant name/i), { target: { value } });

  it('asks nothing under three letters', async () => {
    render(<DemoSetupForm onSubmit={onSubmit} isSubmitting={false} submitError={null} />);
    typeName('Br');
    await new Promise((r) => setTimeout(r, 450));
    expect(globalThis.fetch).not.toHaveBeenCalled();
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('a pick fetches the details once, in the same session, and still asks for confirmation', async () => {
    render(<DemoSetupForm onSubmit={onSubmit} isSubmitting={false} submitError={null} />);
    typeName('Bráz Pizz');
    const options = await screen.findAllByRole('option');
    expect(options).toHaveLength(2);
    expect(screen.getByText(/powered by google/i)).toBeInTheDocument();

    // Andar pela lista não pede a ficha.
    const input = screen.getByPlaceholderText(/restaurant name/i);
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    expect(calls.filter((c) => c.place_id)).toHaveLength(0);
    expect(input).toHaveAttribute('aria-activedescendant', 'place-suggestion-1');

    // Esc fecha a lista sem pedir nada; voltar a digitar abre de novo.
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(screen.queryByRole('listbox')).toBeNull();
    typeName('Bráz Pizza');
    await screen.findAllByRole('option');
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    fireEvent.keyDown(input, { key: 'ArrowDown' });

    fireEvent.keyDown(input, { key: 'Enter' });
    await screen.findByText(/is this your restaurant/i);
    expect(screen.getByText(/time zone: america\/sao paulo/i)).toBeInTheDocument();
    const details = calls.filter((c) => c.place_id);
    expect(details).toEqual([expect.objectContaining({ place_id: 'place-braz-moema' })]);
    expect(details[0].session).toBe(calls[0].session);
    expect(calls.every((c) => c.session === calls[0].session)).toBe(true);
    expect(onSubmit).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: /yes, that's it/i }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit).toHaveBeenCalledWith({
      restaurant_name: FICHA.name, city: 'São Paulo', scraped_data: FICHA, manual: undefined,
    });
    // Nenhuma busca por texto depois da escolha: seria cobrada de novo.
    expect((globalThis.fetch as ReturnType<typeof vi.fn>).mock.calls.every(([url]) => String(url).endsWith('/api/place-suggest'))).toBe(true);
  });

  it('a name typed on the home page opens with its suggestions', async () => {
    render(<DemoSetupForm onSubmit={onSubmit} isSubmitting={false} submitError={null} initialName="Bráz Pizzaria" />);
    expect(screen.getByPlaceholderText(/restaurant name/i)).toHaveValue('Bráz Pizzaria');
    expect(await screen.findAllByRole('option')).toHaveLength(2);
  });

  it('a place without a city asks for it before the demo can be created', async () => {
    (globalThis.fetch as ReturnType<typeof vi.fn>).mockImplementation(async (_url: string, init: { body: string }) => {
      const body = JSON.parse(init.body) as Call;
      return { ok: true, json: async () => (body.place_id ? { result: { ...FICHA, city: null } } : { suggestions: [{ place_id: 'place-sem-cidade', name: 'Bráz', detail: '' }] }) };
    });
    render(<DemoSetupForm onSubmit={onSubmit} isSubmitting={false} submitError={null} />);
    typeName('Bráz');
    fireEvent.click((await screen.findByRole('option')).querySelector('button')!);
    const confirm = await screen.findByRole('button', { name: /yes, that's it/i });
    expect(confirm).toBeDisabled();
    fireEvent.change(screen.getByPlaceholderText(/city/i), { target: { value: 'Santos' } });
    // Digitar a cidade que faltava não desfaz a escolha.
    expect(confirm).toBeEnabled();
    fireEvent.click(confirm);
    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ city: 'Santos', restaurant_name: FICHA.name })));
  });

  it('when suggestions fail, name, city and Find it still work', async () => {
    (globalThis.fetch as ReturnType<typeof vi.fn>).mockImplementation(async (url: string) => (
      String(url).endsWith('/api/place-suggest')
        ? { ok: false, json: async () => ({ error: 'x' }) }
        : { ok: true, json: async () => ({ success: true, results: [RESULT] }) }
    ));
    render(<DemoSetupForm onSubmit={onSubmit} isSubmitting={false} submitError={null} />);
    typeName('Quintal da Vovó');
    await waitFor(() => expect(globalThis.fetch).toHaveBeenCalled());
    expect(screen.queryByRole('listbox')).toBeNull();
    fireEvent.change(screen.getByPlaceholderText(/city/i), { target: { value: 'Pres. Prudente' } });
    fireEvent.click(screen.getByRole('button', { name: /find it/i }));
    expect(await screen.findByText(RESULT.name)).toBeInTheDocument();
  });
});
