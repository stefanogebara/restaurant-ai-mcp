'use strict';

// The host asks check_host_slots (the slot rule without the guest's one-hour
// notice, decided 21/12/2026); every guest channel keeps check_guest_slots.
// Live behaviour against Postgres: scripts/auditoria-reservas/r15 and r16.
const mockRpc = jest.fn();
jest.mock('../_lib/supabase', () => ({ supabaseAdmin: { rpc: (...args) => mockRpc(...args) } }));

const { checkGuestSlots, checkHostSlots } = require('../_lib/guest-slots');
const R = '0761e937-6eec-44be-b1d7-34b4209c7f30';
const answer = { status: 'ok', slots: [{ date: '2026-12-22', time: '20:00', status: 'ok' }] };

beforeEach(() => { mockRpc.mockReset(); mockRpc.mockResolvedValue({ data: answer, error: null }); });

test.each([
  ['checkGuestSlots', checkGuestSlots, 'check_guest_slots'],
  ['checkHostSlots', checkHostSlots, 'check_host_slots'],
])('%s asks %s with the same arguments and answer shape', async (_, ask, fn) => {
  const result = await ask(R, 2, ['2026-12-22T20:00']);
  expect(mockRpc).toHaveBeenCalledWith(fn, { p_restaurant_id: R, p_party_size: 2, p_starts: ['2026-12-22T20:00'] });
  expect(result).toEqual({ ok: true, status: 'ok', slots: answer.slots });
});

test('the host rule failing is reported as an error, not as ok', async () => {
  mockRpc.mockResolvedValue({ data: null, error: { message: 'function public.check_host_slots does not exist' } });
  expect(await checkHostSlots(R, 2, ['2026-12-22T20:00'])).toEqual({ ok: false, status: 'error', slots: [] });
});
