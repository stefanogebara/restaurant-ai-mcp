import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StrictMode } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import Onboarding from '../Onboarding';
import { authFetch } from '../../services/api';

/** "Ficar com ela": the sheet of a visitor who has a test turns that test into the restaurant. */

const signOut = vi.hoisted(() => vi.fn(async () => { localStorage.removeItem('pending_demo_token'); }));
vi.mock('../../contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'keeper', email: 'owner@example.com' }, signOut }) }));
vi.mock('../../contexts/ToastContext', () => ({ useToast: () => ({ error: vi.fn(), success: vi.fn() }) }));
vi.mock('../../lib/analytics', () => ({ trackOnboardingStepCompleted: vi.fn(), trackOnboardingCompleted: vi.fn() }));
vi.mock('../../services/api', () => ({ authFetch: vi.fn() }));
const api = vi.mocked(authFetch);
const originalFetch = globalThis.fetch;
afterAll(() => { globalThis.fetch = originalFetch; });

const TOKEN = '3f2b8c1e-9a4d-4e6f-8b7a-1c2d3e4f5a6b';
const OTHER = '99999999-9a4d-4e6f-8b7a-1c2d3e4f5a6b';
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
const showCode = () => Response.json({ code: '482913', confirmed: false });
const notYet = () => Response.json({ confirmed: false });
const yes = () => Response.json({ confirmed: true });
const state = {
  has: false, status: 200, promote: saved as Answer, complete: saved as Answer, session: 200 as number | 'down',
  code: showCode as Answer, check: notYet as Answer,
};
const calls = (url: string) => api.mock.calls.filter(([asked]) => asked === url);
const body = (url: string, n = 0) => JSON.parse(String(calls(url)[n][1]?.body));
const pending = () => localStorage.getItem('pending_demo_token');

beforeEach(() => {
  localStorage.clear(); sessionStorage.clear(); vi.clearAllMocks();
  Object.assign(state, { has: false, status: 200, promote: saved, complete: saved, session: 200, code: showCode, check: notYet });
  api.mockImplementation(async (url, init) => {
    if (url === '/api/demo/keep-code') return JSON.parse(String(init?.body)).check ? state.check() : state.code();
    if (url === '/api/demo/promote') return state.promote();
    if (url === '/api/onboarding/complete') return state.complete();
    if (url === '/api/onboarding/status') {
      if (state.status !== 200) return Response.json({ error: 'x' }, { status: state.status });
      return Response.json({ restaurant: state.has ? restaurant : null, steps: state.has ? steps : {}, needs_recovery: false });
    }
    return Response.json({ success: false });
  });
  globalThis.fetch = vi.fn(async (url: string) => {
    if (state.session === 'down') throw new TypeError('Failed to fetch');
    if (state.session === 404) return Response.json({ error: 'Demo not found', code: 'demo_not_found' }, { status: 404 });
    const name = String(url).includes(OTHER) ? 'Outra Casa' : 'Mocotó';
    return Response.json(state.session === 200
      ? { success: true, restaurant: { restaurant_name: name, city: 'Recife', country: 'BR', business_hours: { Monday: { is_open: true, open_time: '18:00', close_time: '22:00' } }, scraped_data: { name } } }
      : { error: 'x' }, { status: state.session });
  }) as unknown as typeof fetch;
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); Reflect.deleteProperty(navigator, 'locks'); });

/** `token`: the test last chosen. `tie`: the test that filled in the saved draft. */
type Start = { token?: string | null; tie?: string | null; step?: string; saved?: object | null };
function visit({ token = TOKEN, tie = TOKEN, step = '1', saved: savedDraft = draft }: Start = {}) {
  if (savedDraft) {
    localStorage.setItem('onboarding_step:keeper', step);
    localStorage.setItem('onboarding_data:keeper', JSON.stringify(savedDraft));
    if (tie) localStorage.setItem('onboarding_data:keeper:demo', tie);
  }
  if (token) localStorage.setItem('pending_demo_token', token);
  return render(
    <MemoryRouter initialEntries={['/onboarding']}>
      <Routes>
        <Route path="/onboarding" element={<Onboarding />} />
        <Route path="/host-dashboard/simple" element={<p>the panel</p>} />
      </Routes>
    </MemoryRouter>,
  );
}
async function open(start: Start = {}) {
  visit(start);
  const button = await screen.findByRole('button', { name: start.step === '4' ? 'Create My Restaurant' : 'Colocar no ar' });
  await waitFor(() => expect(button).toBeEnabled());
  return button;
}
const press = async (start: Start = {}) => { fireEvent.click(await open(start)); };
const savedDraft = () => JSON.parse(localStorage.getItem('onboarding_data:keeper') ?? 'null');
const posts = () => [...calls('/api/demo/promote'), ...calls('/api/onboarding/complete')];

describe('the sheet and the test that filled it in', () => {
  it('names the test that will be kept, and a draft of the same test stays as the owner left it', async () => {
    await open({ step: '4' });
    expect(screen.getByText(/keeps the test of Mocotó/)).toBeVisible();
    expect(screen.queryByText(/was replaced/)).not.toBeInTheDocument();
    expect(savedDraft()).toMatchObject({ restaurant_name: 'Casa Azul', city: 'São Paulo', areas });
  });

  it.each([['of no test', null], ['of another test', OTHER]])('a draft %s gives way to the pending test, and the page says so', async (_name, tie) => {
    visit({ step: '4', tie });
    expect(await screen.findByText(/was replaced with the details of this test/)).toBeVisible();
    expect(screen.getByText(/keeps the test of Mocotó/)).toBeVisible();
    // The sheet, not step 4 of the old form, and nothing of the old draft in it.
    const button = screen.getByRole('button', { name: 'Colocar no ar' });
    await waitFor(() => expect(savedDraft()).toMatchObject({ restaurant_name: 'Mocotó', city: 'Recife' }));
    expect(button).toBeDisabled();
    expect(savedDraft().business_hours[0]).toMatchObject({ day: 'Monday', open_time: '18:00' });
    expect(JSON.stringify(savedDraft())).not.toMatch(/Garden|contact@example|999990000/);
    expect(localStorage.getItem('onboarding_data:keeper:demo')).toBe(TOKEN);
  });

  it('without an unfinished form nothing is said about one', async () => {
    visit({ saved: null });
    expect(await screen.findByText(/keeps the test of Mocotó/)).toBeVisible();
    expect(screen.queryByText(/was replaced/)).not.toBeInTheDocument();
  });

  it('another test chosen in another tab: nothing is sent, and the owner can load that one', async () => {
    const button = await open();
    localStorage.setItem('pending_demo_token', OTHER);
    fireEvent.click(button);
    expect(await screen.findByText(/Another test was chosen in another tab/)).toBeVisible();
    expect(posts()).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Load that test' }));
    expect(await screen.findByText(/keeps the test of Outra Casa/)).toBeVisible();
    expect(screen.queryByText(/Another test was chosen/)).not.toBeInTheDocument();
    await waitFor(() => expect(savedDraft()).toMatchObject({ restaurant_name: 'Outra Casa' }));
    expect(localStorage.getItem('onboarding_data:keeper:demo')).toBe(OTHER);
    expect(posts()).toHaveLength(0);
  });

  it('that other test no longer exists: the sheet is as it was, and keeps its own test', async () => {
    const button = await open();
    localStorage.setItem('pending_demo_token', OTHER);
    fireEvent.click(button);
    state.session = 404;
    fireEvent.click(await screen.findByRole('button', { name: 'Load that test' }));
    expect(await screen.findByText(/keeps the test of Mocotó/)).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Colocar no ar' }));
    await waitFor(() => expect(calls('/api/demo/promote')).toHaveLength(1));
    expect(body('/api/demo/promote')).toMatchObject({ demo_token: TOKEN, restaurant_name: 'Casa Azul' });
  });

  it('a sheet without a test is not sent for a test chosen in another tab', async () => {
    const button = await open({ token: null, tie: null });
    localStorage.setItem('pending_demo_token', TOKEN);
    fireEvent.click(button);
    expect(await screen.findByText(/Another test was chosen in another tab/)).toBeVisible();
    expect(posts()).toHaveLength(0);
  });

  it('another tab finished: one check, the restaurant opens, and nothing is sent', async () => {
    const button = await open();
    localStorage.removeItem('pending_demo_token');
    state.has = true;
    fireEvent.click(button);
    expect(await screen.findByRole('link', { name: 'Go to Dashboard' })).toBeVisible();
    expect(posts()).toHaveLength(0);
  });

  it('the token is gone and that check fails: nothing is sent', async () => {
    const button = await open();
    localStorage.removeItem('pending_demo_token');
    state.status = 500;
    fireEvent.click(button);
    expect(await screen.findByText(/couldn’t check your saved setup/)).toBeVisible();
    expect(posts()).toHaveLength(0);
  });

  it('the token is gone and there is no restaurant: still promotes the test of the sheet', async () => {
    const button = await open();
    localStorage.removeItem('pending_demo_token');
    fireEvent.click(button);
    await waitFor(() => expect(calls('/api/demo/promote')).toHaveLength(1));
    expect(body('/api/demo/promote').demo_token).toBe(TOKEN);
    expect(calls('/api/onboarding/complete')).toHaveLength(0);
  });

  it('after a new sign-in without the pending token, the draft still knows its test', async () => {
    await press({ token: null });
    await waitFor(() => expect(calls('/api/demo/promote')).toHaveLength(1));
    expect(body('/api/demo/promote').demo_token).toBe(TOKEN);
  });

  it.each([['429', 429], ['500', 500], ['a lost connection', 'down']] as Array<[string, number | 'down']>)(
    'the test cannot be loaded (%s): no sheet, nothing lost, and "Try again" loads it', async (_name, session) => {
      state.session = session;
      visit({ tie: null });
      expect(await screen.findByText(/couldn’t load your test/)).toBeVisible();
      expect(screen.queryByRole('button', { name: 'Colocar no ar' })).not.toBeInTheDocument();
      expect(savedDraft()).toMatchObject({ restaurant_name: 'Casa Azul' });
      expect(pending()).toBe(TOKEN);
      state.session = 200;
      fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
      expect(await screen.findByText(/keeps the test of Mocotó/)).toBeVisible();
    });

  it('a 404 that does not say demo_not_found is no answer about the test', async () => {
    globalThis.fetch = vi.fn(async () => new Response('Not found', { status: 404 })) as unknown as typeof fetch;
    visit();
    expect(await screen.findByText(/couldn’t load your test/)).toBeVisible();
    expect(pending()).toBe(TOKEN);
  });

  it('the test no longer exists: the normal sign-up, with the unfinished form as it was', async () => {
    state.session = 404;
    await press({ tie: null });
    await waitFor(() => expect(calls('/api/onboarding/complete')).toHaveLength(1));
    expect(body('/api/onboarding/complete')).toMatchObject({ restaurant_name: 'Casa Azul', areas });
    expect(calls('/api/demo/promote')).toHaveLength(0);
    expect(pending()).toBeNull();
  });
});

describe('the sign-in expired', () => {
  const assign = vi.fn();
  beforeEach(() => { vi.stubGlobal('location', { ...window.location, assign }); });

  it('401 at the press: a way to the sign-in that keeps the sheet and the test', async () => {
    state.promote = () => { state.status = 401; return Response.json({ error: 'Unauthorized' }, { status: 401 }); };
    await press();
    fireEvent.click(await screen.findByRole('button', { name: 'Sign in again' }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith('/login'));
    expect(signOut).toHaveBeenCalledTimes(1);
    expect(pending()).toBe(TOKEN);
    expect(savedDraft()).toMatchObject({ restaurant_name: 'Casa Azul', areas });
    expect(localStorage.getItem('onboarding_data:keeper:demo')).toBe(TOKEN);
  });

  it('401 on opening the page: the same way', async () => {
    state.status = 401;
    visit();
    expect(await screen.findByRole('button', { name: 'Sign in again' })).toBeVisible();
    expect(pending()).toBe(TOKEN);
  });

  it('another failure of the check offers no sign-in', async () => {
    state.status = 500;
    visit();
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Sign in again' })).not.toBeInTheDocument();
  });
});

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

  it('the full form of the same test promotes too', async () => {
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

  it('403 for an expired test: the closed WhatsApp door is not offered', async () => {
    globalThis.fetch = vi.fn(async () => Response.json({ success: true, expired: true, restaurant: { restaurant_name: 'Mocotó' } })) as unknown as typeof fetch;
    state.promote = () => Response.json({ error: 'x', code: 'lead_phone_required' }, { status: 403 });
    await press();
    expect(await screen.findByRole('button', { name: 'Create my own' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Confirm my WhatsApp' })).not.toBeInTheDocument();
  });
});

describe('403 lead_code_required: the lead says which account keeps the preview', () => {
  const refused = () => Response.json({ error: 'x', code: 'lead_code_required' }, { status: 403 });
  /** The server's own rule: no promotion before the lead's word. */
  const untilConfirmed = (then: Answer = saved) => {
    let confirmed = false;
    state.promote = () => (confirmed ? then() : refused());
    return () => { confirmed = true; state.check = yes; };
  };
  const codes = () => calls('/api/demo/keep-code').map(([, init]) => JSON.parse(String(init?.body)));
  async function toCode(start: Start = {}) {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await press(start);
    expect(await screen.findByText('482 913')).toBeVisible();
  }
  const pass = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

  it('opens the code, with the focus on its heading, and still a way for who is not that restaurant', async () => {
    untilConfirmed();
    await toCode();
    const heading = screen.getByRole('heading', { level: 1, name: 'The restaurant has to confirm' });
    expect(heading).toHaveFocus();
    expect(screen.getByText(/made for one specific restaurant/)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Create my own' })).toBeVisible();
    expect(screen.getByRole('link', { name: 'Back to the test' })).toHaveAttribute('href', `/demo/${TOKEN}`);
    expect(pending()).toBe(TOKEN);
  });

  it('nothing is promoted without the lead\'s word', async () => {
    untilConfirmed();
    await toCode();
    await pass(6 * 60_000);
    expect(calls('/api/demo/promote')).toHaveLength(1);
    expect(calls('/api/onboarding/complete')).toHaveLength(0);
  });

  it.each([['the sheet', '1'], ['the full form', '4']])('confirmed: promotes the same answers of %s, once, with no second click', async (_name, step) => {
    const confirm = untilConfirmed();
    await toCode({ step });
    confirm();
    await pass(10_000);
    await waitFor(() => expect(pending()).toBeNull());
    await pass(60_000);
    expect(calls('/api/demo/promote')).toHaveLength(2);
    expect(body('/api/demo/promote', 1)).toEqual(body('/api/demo/promote', 0));
    expect(calls('/api/onboarding/complete')).toHaveLength(0);
  });

  it('under React double effects: one code, one promotion', async () => {
    const confirm = untilConfirmed();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    localStorage.setItem('onboarding_step:keeper', '1');
    localStorage.setItem('onboarding_data:keeper', JSON.stringify(draft));
    localStorage.setItem('onboarding_data:keeper:demo', TOKEN);
    localStorage.setItem('pending_demo_token', TOKEN);
    render(<StrictMode><MemoryRouter initialEntries={['/onboarding']}><Onboarding /></MemoryRouter></StrictMode>);
    fireEvent.click(await screen.findByRole('button', { name: 'Colocar no ar' }));
    expect(await screen.findByText('482 913')).toBeVisible();
    expect(codes().filter((b) => !b.check)).toHaveLength(1);
    confirm();
    await pass(10_000);
    await waitFor(() => expect(pending()).toBeNull());
    await pass(60_000);
    expect(calls('/api/demo/promote')).toHaveLength(2);
  });

  it('back to the sheet while a check is open: its late yes promotes nothing', async () => {
    untilConfirmed();
    await toCode();
    let resolve!: (r: Response) => void;
    state.check = () => new Promise((done) => { resolve = done; });
    await pass(3000);
    fireEvent.click(screen.getByRole('button', { name: 'Back to my details' }));
    resolve(yes());
    await pass(60_000);
    expect(calls('/api/demo/promote')).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Colocar no ar' })).toBeEnabled();
  });

  it('confirmed, and refused again (another account asked): one automatic try, then the owner decides', async () => {
    state.promote = refused;
    await toCode();
    state.code = yes; state.check = yes;
    await pass(10_000);
    expect(await screen.findByRole('button', { name: 'Keep her' })).toBeVisible();
    await pass(5 * 60_000);
    expect(calls('/api/demo/promote')).toHaveLength(2);
    state.promote = saved;
    fireEvent.click(screen.getByRole('button', { name: 'Keep her' }));
    await waitFor(() => expect(pending()).toBeNull());
    expect(calls('/api/demo/promote')).toHaveLength(3);
  });

  it('the promotion fails after the confirmation: the sheet comes back with the reason, and pressing promotes', async () => {
    const confirm = untilConfirmed(() => (calls('/api/demo/promote').length > 2 ? saved() : Response.json({ error: 'x' }, { status: 500 })));
    await toCode();
    confirm();
    await pass(10_000);
    expect(await screen.findByRole('alert')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Colocar no ar' }));
    await waitFor(() => expect(pending()).toBeNull());
    expect(calls('/api/demo/promote')).toHaveLength(3);
  });

  it('a reload during the wait: the same sheet, and the code step opens again', async () => {
    const confirm = untilConfirmed();
    await toCode();
    cleanup();
    visit({ saved: null, token: null });
    expect(await screen.findByText('482 913')).toBeVisible();
    expect(calls('/api/demo/promote')).toHaveLength(1);
    confirm();
    await pass(10_000);
    await waitFor(() => expect(pending()).toBeNull());
    expect(body('/api/demo/promote', 1)).toEqual(body('/api/demo/promote', 0));
  });

  it('a reload whose session cannot be read: "Try again" opens the code step again', async () => {
    const confirm = untilConfirmed();
    await toCode();
    cleanup();
    state.session = 500;
    visit({ saved: null, token: null });
    const again = await screen.findByRole('button', { name: 'Try again' });
    state.session = 200;
    fireEvent.click(again);
    expect(await screen.findByText('482 913')).toBeVisible();
    confirm();
    await pass(10_000);
    await waitFor(() => expect(pending()).toBeNull());
  });

  it('"Create my own" is a change of mind: a late yes promotes nothing, also after a reload', async () => {
    const assign = vi.fn();
    vi.stubGlobal('location', { ...window.location, assign });
    const confirm = untilConfirmed();
    await toCode();
    let resolve!: (r: Response) => void;
    state.check = () => new Promise((done) => { resolve = done; });
    await pass(3000);
    fireEvent.click(screen.getByRole('button', { name: 'Create my own' }));
    resolve(yes());
    confirm();
    await pass(60_000);
    expect(calls('/api/demo/promote')).toHaveLength(1);
    // The new test could not be created: this page still has a next step, by hand.
    fireEvent.click(screen.getByRole('button', { name: 'I sent it' }));
    await pass(10_000);
    expect(screen.getByRole('button', { name: 'Keep her' })).toBeVisible();
    expect(calls('/api/demo/promote')).toHaveLength(1);
    cleanup();
    visit({ saved: null, token: null });
    expect(await screen.findByRole('button', { name: 'Colocar no ar' })).toBeVisible();
    await pass(10_000);
    expect(calls('/api/demo/promote')).toHaveLength(1);
  });

  it('"Create my own" right after the yes, before the page goes on: promotes nothing', async () => {
    const confirm = untilConfirmed();
    await toCode();
    confirm();
    await pass(3000);
    expect(screen.getByText(/Confirmed on WhatsApp/)).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Create my own' }));
    await pass(60_000);
    expect(calls('/api/demo/promote')).toHaveLength(1);
  });

  it('"Back to the test" ends the wait too', async () => {
    const confirm = untilConfirmed();
    await toCode();
    const link = screen.getByRole('link', { name: 'Back to the test' });
    link.addEventListener('click', (event) => event.preventDefault());
    fireEvent.click(link);
    confirm();
    await pass(60_000);
    expect(calls('/api/demo/promote')).toHaveLength(1);
    expect(Object.keys(sessionStorage)).toHaveLength(0);
  });

  it('the test is gone at the automatic promotion: the sheet with its text, and no sign-up; the press then signs up', async () => {
    const confirm = untilConfirmed(() => Response.json({ error: 'x', code: 'demo_not_found' }, { status: 404 }));
    await toCode();
    confirm();
    await pass(10_000);
    expect(await screen.findByRole('alert')).toHaveTextContent(/no longer exists/);
    expect(calls('/api/onboarding/complete')).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Colocar no ar' }));
    await waitFor(() => expect(calls('/api/onboarding/complete')).toHaveLength(1));
    expect(body('/api/onboarding/complete')).not.toHaveProperty('demo_token');
  });

  it('the test is gone when the owner presses "Keep her": a normal sign-up, as with any press', async () => {
    const confirm = untilConfirmed(() => Response.json({ error: 'x', code: 'demo_not_found' }, { status: 404 }));
    await toCode();
    fireEvent.click(screen.getByRole('button', { name: 'Create my own' }));
    confirm();
    fireEvent.click(await screen.findByRole('button', { name: 'I sent it' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Keep her' }));
    await waitFor(() => expect(calls('/api/onboarding/complete')).toHaveLength(1));
    expect(body('/api/onboarding/complete')).not.toHaveProperty('demo_token');
  });

  it('a reload after the draft was changed in another tab: the sheet, for the owner to confirm again', async () => {
    untilConfirmed();
    await toCode();
    cleanup();
    localStorage.setItem('onboarding_data:keeper', JSON.stringify({ ...savedDraft(), restaurant_name: 'Outro Nome' }));
    visit({ saved: null, token: null });
    expect(await screen.findByRole('button', { name: 'Colocar no ar' })).toBeVisible();
    await pass(10_000);
    expect(calls('/api/demo/promote')).toHaveLength(1);
  });

  it('a reload after going back to the sheet shows the sheet', async () => {
    untilConfirmed();
    await toCode();
    fireEvent.click(screen.getByRole('button', { name: 'Back to my details' }));
    cleanup();
    visit({ saved: null, token: null });
    expect(await screen.findByRole('button', { name: 'Colocar no ar' })).toBeVisible();
    expect(screen.queryByText('482 913')).not.toBeInTheDocument();
  });

  it('two open tabs, confirmed at the same time: one promotes, the other opens the restaurant', async () => {
    // The browser's own lock between tabs, in small: the next one runs when the last one ends.
    let queue: Promise<unknown> = Promise.resolve();
    const request = vi.fn((_name: string, run: () => Promise<unknown>) => { const mine = queue.then(run); queue = mine.catch(() => {}); return mine; });
    Object.defineProperty(navigator, 'locks', { configurable: true, value: { request } });
    // As slow as the real one, so the second tab asks while it runs.
    const confirm = untilConfirmed(() => new Promise((done) => { setTimeout(() => { state.has = true; done(saved()); }, 4000); }));
    await toCode();
    visit({ saved: null, token: null });
    await waitFor(() => expect(screen.getAllByText('482 913')).toHaveLength(2));
    confirm();
    await pass(10_000);
    await waitFor(() => expect(pending()).toBeNull());
    await pass(10_000);
    expect(screen.queryByText('482 913')).not.toBeInTheDocument();
    expect(calls('/api/demo/promote')).toHaveLength(2); // the refusal, and one promotion
  });

  it('the other tab finished: the open one is told by the check, and opens the panel', async () => {
    untilConfirmed();
    await toCode();
    state.has = true; state.session = 404;
    state.check = () => Response.json({ error: 'restaurant_already_exists', restaurant: { restaurant_id: 'test-1', slug: 'x' } }, { status: 409 });
    await pass(3000);
    expect(await screen.findByText('the panel')).toBeVisible();
    expect(calls('/api/demo/promote')).toHaveLength(1);
  });

  it('409, and the account has another restaurant: says that the test was not kept', async () => {
    untilConfirmed();
    await toCode();
    state.has = true;
    state.check = () => Response.json({ error: 'restaurant_already_exists', restaurant: null }, { status: 409 });
    await pass(3000);
    expect(await screen.findByText(/was not kept/)).toBeVisible();
  });

  it('the test number changed: says so, and leads to the WhatsApp door', async () => {
    const assign = vi.fn();
    vi.stubGlobal('location', { ...window.location, assign });
    untilConfirmed();
    await toCode();
    state.check = () => Response.json({ error: 'x', code: 'lead_phone_required' }, { status: 403 });
    await pass(3000);
    expect(await screen.findByText(/test number of this preview changed/)).toBeVisible();
    expect(screen.getByRole('heading', { level: 1 })).toHaveFocus();
    fireEvent.click(screen.getByRole('button', { name: 'Confirm my WhatsApp' }));
    expect(assign).toHaveBeenCalledWith(`/demo/${TOKEN}#porta-whatsapp`);
  });

  it('the test is gone: back to the sheet with a next step, and nothing is created by itself', async () => {
    untilConfirmed();
    await toCode();
    state.check = () => Response.json({ error: 'x', code: 'demo_not_found' }, { status: 404 });
    await pass(3000);
    expect(await screen.findByRole('alert')).toHaveTextContent(/no longer exists/);
    expect(screen.getByRole('button', { name: 'Colocar no ar' })).toBeEnabled();
    expect(calls('/api/onboarding/complete')).toHaveLength(0);
  });

  it('401 during the wait: the sign-in, with the sheet and the test kept', async () => {
    untilConfirmed();
    await toCode();
    state.check = () => Response.json({ error: 'Unauthorized' }, { status: 401 });
    await pass(3000);
    expect(await screen.findByRole('button', { name: 'Sign in again' })).toBeVisible();
    expect(pending()).toBe(TOKEN);
    expect(savedDraft()).toMatchObject({ restaurant_name: 'Casa Azul', areas });
  });

  it('an expired test whose lead verified in time can still be kept', async () => {
    globalThis.fetch = vi.fn(async () => Response.json({ success: true, expired: true, restaurant: { restaurant_name: 'Mocotó' } })) as unknown as typeof fetch;
    untilConfirmed();
    await toCode();
    expect(screen.getByRole('link', { name: 'Open WhatsApp with the code' })).toBeVisible();
    expect(screen.queryByText(/the test is over/)).not.toBeInTheDocument();
  });
});

it('without a pending test, sign-up is as before', async () => {
  await press({ token: null, tie: null });
  await waitFor(() => expect(calls('/api/onboarding/complete')).toHaveLength(1));
  expect(calls('/api/demo/promote')).toHaveLength(0);
  expect(body('/api/onboarding/complete')).not.toHaveProperty('demo_token');
});
