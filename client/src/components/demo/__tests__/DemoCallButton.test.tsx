import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';

type Opts = { sessionSource?: () => Promise<unknown> };
let captured: Opts = {};
vi.mock('../../voice/useVoiceAgent', () => ({
  useVoiceAgent: (o: Opts) => {
    captured = o;
    return { agentState: 'idle', error: null, transcript: [], start: vi.fn(), stop: vi.fn(), getInputVolume: () => 0, getOutputVolume: () => 0 };
  },
}));

import DemoCallButton from '../DemoCallButton';

const fetchMock = vi.fn();
beforeEach(() => { captured = {}; fetchMock.mockReset(); vi.stubGlobal('fetch', fetchMock); });

describe('DemoCallButton', () => {
  it('renders nothing without the flag', () => {
    render(<DemoCallButton demoToken="tok" enabled={false} lang="pt-BR" />);
    expect(screen.queryByTestId('talk-to-receptionist')).not.toBeInTheDocument();
  });

  it('renders nothing without a token', () => {
    render(<DemoCallButton enabled lang="pt-BR" />);
    expect(screen.queryByTestId('talk-to-receptionist')).not.toBeInTheDocument();
  });

  it('shows the button in the page language and fetches the session with plain fetch', async () => {
    render(<DemoCallButton demoToken="a b" enabled lang="es" />);
    expect(screen.getByRole('button', { name: 'Llamarla' })).toBeInTheDocument();
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ signed_url: 'wss://x' }) });
    await expect(captured.sessionSource!()).resolves.toEqual({ signed_url: 'wss://x' });
    expect(fetchMock.mock.calls[0][0]).toBe('/api/demo/voice-session?token=a%20b');
  });

  it.each([404, 429, 503])('rejects when the endpoint answers %i', async (status) => {
    render(<DemoCallButton demoToken="tok" enabled lang="en" />);
    fetchMock.mockResolvedValue({ ok: false, status });
    await expect(captured.sessionSource!()).rejects.toThrow(String(status));
  });
});
