import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import Welcome from '../Welcome';
import { authFetch } from '../../services/api';

let user = { id: 'u1' };
const signOut = vi.hoisted(() => vi.fn(async () => { localStorage.removeItem('pending_demo_token'); }));
vi.mock('../../contexts/AuthContext', () => ({ useAuth: () => ({ user, loading: false, signOut }) }));
vi.mock('../../services/api', () => ({ authFetch: vi.fn() }));
const api = vi.mocked(authFetch);

const TOKEN = '3f2b8c1e-9a4d-4e6f-8b7a-1c2d3e4f5a6b';
const pending = () => localStorage.getItem('pending_demo_token');
let hasRestaurant = true;
let session: () => Response;

beforeEach(() => {
  localStorage.clear(); vi.clearAllMocks();
  hasRestaurant = true;
  session = () => Response.json({ success: true, restaurant: { restaurant_name: 'Mocotó' } });
  api.mockImplementation(async () => Response.json({
    restaurant: hasRestaurant ? { restaurant_id: 'r', restaurant_name: 'Minha Casa', booking_url: null, voice_agent_id: null } : null,
    steps: {}, needs_recovery: false,
  }));
  vi.stubGlobal('fetch', vi.fn(async () => session()));
});
afterEach(() => { vi.unstubAllGlobals(); });

const Place = () => { const { pathname, search } = useLocation(); return <p>at {pathname}{search}</p>; };
const tree = (address: string) => (
  <MemoryRouter initialEntries={[address]}>
    <Routes><Route path="/welcome" element={<Welcome />} /><Route path="*" element={<Place />} /></Routes>
  </MemoryRouter>
);
const open = (address = '/welcome') => render(tree(address));
const converted = () => api.mock.calls.filter(([url]) => String(url).includes('/demo/convert'));

describe('Welcome with a pending test', () => {
  it('an owner who already has a restaurant sees that the test was not kept, once', async () => {
    localStorage.setItem('pending_demo_token', TOKEN);
    const page = open();
    expect(await screen.findByText(/The test of Mocotó was not kept/)).toBeVisible();
    expect(screen.getByRole('link', { name: 'Go to my panel' })).toHaveAttribute('href', '/host-dashboard/simple');
    expect(screen.getByRole('link', { name: 'See the test' })).toHaveAttribute('href', `/demo/${TOKEN}`);
    expect(converted()).toHaveLength(0);
    expect(pending()).toBeNull();

    page.unmount();
    open();
    expect(await screen.findByText('at /host-dashboard/simple')).toBeVisible();
  });

  it('from the notice, the owner can sign out and sign in with another account, and the test goes along', async () => {
    const assign = vi.fn();
    localStorage.setItem('pending_demo_token', TOKEN);
    open();
    const button = await screen.findByRole('button', { name: 'Sign out and use another account' });
    vi.stubGlobal('location', { ...window.location, assign });
    fireEvent.click(button);
    await waitFor(() => expect(assign).toHaveBeenCalledWith(`/login?from=demo&token=${TOKEN}`));
    expect(signOut).toHaveBeenCalledTimes(1);
    expect(pending()).toBe(TOKEN);
  });

  it('the notice stays when the sign-in is renewed', async () => {
    localStorage.setItem('pending_demo_token', TOKEN);
    const page = open();
    await screen.findByText(/was not kept/);
    user = { ...user };
    page.rerender(tree('/welcome'));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.getByText(/was not kept/)).toBeVisible();
  });

  it('the test already became this restaurant (404): straight to the panel, and nothing false is said', async () => {
    session = () => Response.json({ error: 'Demo not found', code: 'demo_not_found' }, { status: 404 });
    localStorage.setItem('pending_demo_token', TOKEN);
    open();
    expect(await screen.findByText('at /host-dashboard/simple')).toBeVisible();
    expect(pending()).toBeNull();
  });

  it.each([['a lost connection', () => { throw new TypeError('Failed to fetch'); }], ['500', () => Response.json({}, { status: 500 })], ['a 404 of another kind', () => new Response('Not found', { status: 404 })]])(
    '%s: straight to the panel, and the token stays for the next time', async (_name, answer) => {
      session = answer as () => Response;
      localStorage.setItem('pending_demo_token', TOKEN);
      open();
      expect(await screen.findByText('at /host-dashboard/simple')).toBeVisible();
      expect(pending()).toBe(TOKEN);
    });

  it('an owner without a restaurant goes to the sheet, and a token that came only in the address is kept', async () => {
    hasRestaurant = false;
    open(`/welcome?from=demo&token=${TOKEN}`);
    expect(await screen.findByText('at /onboarding')).toBeVisible();
    expect(pending()).toBe(TOKEN);
    expect(converted()).toHaveLength(0);
  });

  it('a status that cannot be read shows the error and keeps the token of the address', async () => {
    api.mockRejectedValue(new Error('down'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    open(`/welcome?from=demo&token=${TOKEN}`);
    await waitFor(() => expect(screen.getByRole('alert')).toBeVisible());
    expect(pending()).toBe(TOKEN);
  });

  it('without a pending test nothing is asked', async () => {
    open('/welcome?next=/host-dashboard/calls');
    expect(await screen.findByText('at /host-dashboard/calls')).toBeVisible();
    expect(fetch).not.toHaveBeenCalled();
  });
});
