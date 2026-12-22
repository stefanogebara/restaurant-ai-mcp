import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import Onboarding from '../Onboarding';
import { authFetch } from '../../services/api';

/** "Ficar com ela": the sheet of a visitor who has a test turns that test into the restaurant. */

vi.mock('../../contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'keeper', email: 'owner@example.com' } }) }));
vi.mock('../../contexts/ToastContext', () => ({ useToast: () => ({ error: vi.fn(), success: vi.fn() }) }));
vi.mock('../../lib/analytics', () => ({ trackOnboardingStepCompleted: vi.fn(), trackOnboardingCompleted: vi.fn() }));
vi.mock('../../services/api', () => ({ authFetch: vi.fn() }));
const api = vi.mocked(authFetch);
const originalFetch = globalThis.fetch;
afterAll(() => { globalThis.fetch = originalFetch; });

const TOKEN = '3f2b8c1e-9a4d-4e6f-8b7a-1c2d3e4f5a6b';
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const areas = [{ name: 'Garden', is_active: true, tables: [{ capacity: 6, count: 3, shape: 'round', is_joinable: false, is_fixed_seating: true }] }];
const draft = {
  restaurant_name: 'Casa Azul', restaurant_type: 'bistro', country: 'Brazil', country_code: 'BR', city: 'São Paulo',
  phone_number: '+5511999990000', email: 'contact@example.com', voz_preset: 'fast_efficient', areas,
  business_hours: DAYS.map(day => ({ day, is_open: true, open_time: '12:00', close_time: '23:00' })),
};
const restaurant = { restaurant_id: 'test-1', restaurant_name: 'Casa Azul', booking_url: '/book/casa-azul', voice_agent_id: null };
const setup = { restaurant: 'ok', whatsapp_registry: 'ok', voice_agent: 'ok', knowledge_base: 'ok', subscription: 'ok' };
const saved = () => Response.json({ success: true, restaurant, setup });
const steps = Object.fromEntries(Object.keys(setup).map(key => [key, { status: 'ok' }]));

type Answer = () => Response | Promise<Response>;
/** `has`: does the account have a restaurant when the page asks? */
const state = { has: false, promote: saved as Answer, complete: saved as Answer, session: 200 as number | 'down' };
const calls = (url: string) => api.mock.calls.filter(([asked]) => asked === url);
const body = (url: string, n = 0) => JSON.parse(String(calls(url)[n][1]?.body));
const pending = () => localStorage.getItem('pending_demo_token');

beforeEach(() => {
  localStorage.clear(); vi.clearAllMocks();
  Object.assign(state, { has: false, promote: saved, complete: saved, session: 200 });
  api.mockImplementation(async (url) => {
    if (url === '/api/demo/promote') return state.promote();
    if (url === '/api/onboarding/complete') return state.complete();
    if (url === '/api/onboarding/status') {
      return Response.json({ restaurant: state.has ? restaurant : null, steps: state.has ? steps : {}, needs_recovery: false });
    }
    return Response.json({ success: false });
  });
  globalThis.fetch = vi.fn(async () => {
    if (state.session === 'down') throw new TypeError('Failed to fetch');
    return Response.json(state.session === 200
      ? { success: true, restaurant: { restaurant_name: 'Casa Azul', city: 'São Paulo', country: 'BR', scraped_data: { name: 'Casa Azul' } } }
      : { error: 'x' }, { status: state.session });
  }) as unknown as typeof fetch;
});

async function open({ token = TOKEN as string | null, step = '1' } = {}) {
  localStorage.setItem('onboarding_step:keeper', step);
  localStorage.setItem('onboarding_data:keeper', JSON.stringify(draft));
  if (token) localStorage.setItem('pending_demo_token', token);
  render(
    <MemoryRouter initialEntries={['/onboarding']}>
      <Routes>
        <Route path="/onboarding" element={<Onboarding />} />
        <Route path="/host-dashboard/simple" element={<p>the panel</p>} />
      </Routes>
    </MemoryRouter>,
  );
  const button = await screen.findByRole('button', { name: step === '1' ? 'Colocar no ar' : 'Create My Restaurant' });
  await waitFor(() => expect(button).toBeEnabled());
  return button;
}
const press = async (options = {}) => { fireEvent.click(await open(options)); };

describe('with a pending test', () => {
  it('posts the confirmed sheet and layout to /api/demo/promote, never to convert or complete', async () => {
    await press();
    expect(await screen.findByRole('link', { name: 'Go to Dashboard' })).toBeVisible();
    expect(calls('/api/demo/promote')).toHaveLength(1);
    expect(body('/api/demo/promote')).toMatchObject({ demo_token: TOKEN, restaurant_name: 'Casa Azul', areas });
    expect(body('/api/demo/promote').business_hours).toHaveLength(7);
    expect(new Headers(calls('/api/demo/promote')[0][1]?.headers).get('Accept')).toBe('text/event-stream');
    expect(calls('/api/demo/convert')).toHaveLength(0);
    expect(calls('/api/onboarding/complete')).toHaveLength(0);
    expect(pending()).toBeNull();
  });

  it('the full form promotes too', async () => {
    await press({ step: '4' });
    await waitFor(() => expect(calls('/api/demo/promote')).toHaveLength(1));
    expect(calls('/api/onboarding/complete')).toHaveLength(0);
  });

  it('the full form does not show the booking window, buffer and site that the test keeps as they are', async () => {
    await open({ step: '4' });
    expect(screen.queryByText('Booking window')).not.toBeInTheDocument();
    expect(screen.queryByText('Buffer time')).not.toBeInTheDocument();
  });

  it('404 demo_not_found: one sign-up without the token', async () => {
    state.promote = () => Response.json({ error: 'Demo not found', code: 'demo_not_found' }, { status: 404 });
    await press();
    await waitFor(() => expect(calls('/api/onboarding/complete')).toHaveLength(1));
    expect(body('/api/onboarding/complete')).not.toHaveProperty('demo_token');
    expect(body('/api/onboarding/complete')).toMatchObject({ restaurant_name: 'Casa Azul', areas });
    expect(calls('/api/demo/promote')).toHaveLength(1);
    expect(pending()).toBeNull();
  });

  it('another 404 (an old server without the route) creates nothing and keeps the test', async () => {
    state.promote = () => new Response('Not found', { status: 404 });
    await press();
    expect(await screen.findByRole('alert')).toBeVisible();
    expect(calls('/api/onboarding/complete')).toHaveLength(0);
    expect(pending()).toBe(TOKEN);
  });

  it('409 after a double click (the test is already the restaurant): opens the panel', async () => {
    state.promote = () => { state.has = true; state.session = 404; return Response.json({ error: 'restaurant_already_exists', restaurant: { restaurant_id: 'test-1', slug: 'casa-azul' } }, { status: 409 }); };
    await press();
    expect(await screen.findByText('the panel')).toBeVisible();
    expect(pending()).toBeNull();
    expect(calls('/api/onboarding/complete')).toHaveLength(0);
  });

  it('409 with another restaurant: says that the test was not kept, with the ways on', async () => {
    state.promote = () => { state.has = true; return Response.json({ error: 'restaurant_already_exists', restaurant: { restaurant_id: 'other', slug: 'o' } }, { status: 409 }); };
    await press();
    expect(await screen.findByText(/was not kept/)).toBeVisible();
    expect(screen.getByRole('link', { name: 'Go to my panel' })).toHaveAttribute('href', '/host-dashboard/simple');
    expect(screen.getByRole('link', { name: 'See the test' })).toHaveAttribute('href', `/demo/${TOKEN}`);
    expect(pending()).toBeNull();
  });

  it('409 and the fate of the test cannot be read: opens the panel, and the token stays for Welcome to settle', async () => {
    state.promote = () => { state.has = true; state.session = 'down'; return Response.json({ error: 'restaurant_already_exists', restaurant: null }, { status: 409 }); };
    await press();
    expect(await screen.findByText('the panel')).toBeVisible();
    expect(pending()).toBe(TOKEN);
  });

  it('a lost connection after the save: one check, then the restaurant opens; no second post', async () => {
    state.promote = () => { state.has = true; throw new TypeError('Failed to fetch'); };
    await press();
    expect(await screen.findByRole('link', { name: 'Go to Dashboard' })).toBeVisible();
    expect(calls('/api/demo/promote')).toHaveLength(1);
    expect(calls('/api/onboarding/status')).toHaveLength(2); // on opening the page, and one check
    expect(calls('/api/onboarding/complete')).toHaveLength(0);
  });

  it.each([
    ['a lost connection before the save', () => { throw new TypeError('Failed to fetch'); }, 2],
    ['500', () => Response.json({ error: 'Could not keep the restaurant' }, { status: 500 }), 2],
    ['429', () => Response.json({ error: 'Too Many Requests', message: 'Wait a minute' }, { status: 429 }), 1],
    ['400', () => Response.json({ error: 'x', field: 'email', reason: 'invalid' }, { status: 400 }), 1],
  ] as Array<[string, Answer, number]>)('%s: the sheet stays, the token stays, and pressing again promotes', async (_name, answer, checks) => {
    state.promote = answer;
    await press();
    expect(await screen.findByRole('alert')).toBeVisible();
    expect(calls('/api/onboarding/status')).toHaveLength(checks);
    expect(calls('/api/onboarding/complete')).toHaveLength(0);
    expect(pending()).toBe(TOKEN);

    state.promote = saved;
    fireEvent.click(screen.getByRole('button', { name: 'Colocar no ar' }));
    expect(await screen.findByRole('link', { name: 'Go to Dashboard' })).toBeVisible();
    expect(calls('/api/demo/promote')).toHaveLength(2);
    expect(pending()).toBeNull();
  });

  it.each([
    ['lead_phone_required', /confirm the WhatsApp number/],
    ['lead_without_mobile', /no mobile number/],
    ['lead_code_required', /made for one specific restaurant/],
  ])('403 %s: the reason and "Create my own"; nothing is created and the test stays', async (code, reason) => {
    state.promote = () => Response.json({ error: 'x', code }, { status: 403 });
    await press();
    expect(await screen.findByText(reason)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Create my own' })).toBeVisible();
    expect(screen.getByRole('link', { name: 'Back to the test' })).toHaveAttribute('href', `/demo/${TOKEN}`);
    expect(calls('/api/onboarding/complete')).toHaveLength(0);
    expect(vi.mocked(globalThis.fetch).mock.calls.filter(([url]) => String(url).includes('/demo/create'))).toHaveLength(0);
    expect(pending()).toBe(TOKEN);

    // The sheet is still there, as it was filled in.
    fireEvent.click(screen.getByRole('button', { name: 'Back to my details' }));
    expect(await screen.findByRole('button', { name: 'Colocar no ar' })).toBeEnabled();
  });
});

it('without a pending test, sign-up is as before', async () => {
  await press({ token: null });
  await waitFor(() => expect(calls('/api/onboarding/complete')).toHaveLength(1));
  expect(calls('/api/demo/promote')).toHaveLength(0);
  expect(body('/api/onboarding/complete')).not.toHaveProperty('demo_token');
});
