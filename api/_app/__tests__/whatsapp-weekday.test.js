'use strict';

// On 2026-12-22 the chat AI offered "sexta-feira, 27 de dezembro" and booked
// it: 27/12/2026 is a Sunday. The prompt only had today's date, so the model
// worked out the calendar itself. Now it gets the days, and the tools refuse a
// weekday that does not match the date.
const mockRpc = jest.fn();
jest.mock('../_lib/secure-logger', () => ({ createSecureLogger: () => ({ info() {}, warn() {}, error() {} }) }));
jest.mock('../_lib/supabase', () => ({
  supabaseAdmin: { rpc: (...args) => mockRpc(...args), from: jest.fn() },
  canAccommodateParty: jest.fn(async () => ({ success: true, can_accommodate: true, method: 'single', total_capacity: 4 })),
}));
jest.mock('../_lib/restaurant-registry', () => ({ getRestaurantByName: jest.fn(), getAllActiveRestaurants: jest.fn() }));
jest.mock('../_lib/usage-tracking', () => ({ trackUsage: jest.fn() }));
jest.mock('../_lib/whatsapp-sessions', () => ({ setSessionRestaurant: jest.fn() }));
jest.mock('../_services/whatsapp/message-sender', () => ({ sendTemplateMessage: jest.fn(), sendInteractiveButtonMessage: jest.fn() }));
jest.mock('../_lib/email', () => ({ sendReservationConfirmationEmail: jest.fn() }));
jest.mock('../_services/whatsapp/waitlist-handler', () => ({ addCustomerToQueue: jest.fn(), checkQueuePosition: jest.fn() }));

const { upcomingDaysPrompt } = require('../_lib/booking-weekday');
const { executeTool, RESERVATION_TOOLS } = require('../_services/whatsapp/reservation-tools');
const tenant = '11111111-1111-4111-8111-111111111111';
const session = { sender_phone: '15555550101', restaurant_id: tenant, restaurant: { id: tenant, timezone: 'UTC' } };
const SUNDAY = '2026-12-27';
const CODE = 'RES-20261222-AbCdEf012_-3';

beforeEach(() => {
  mockRpc.mockReset().mockImplementation(async (name, args) => ({
    data: name === 'check_guest_slots'
      ? { status: 'ok', slots: args.p_starts.map(s => ({ date: s.slice(0, 10), time: s.slice(11), status: 'ok', seats_available: 6 })) }
      : { success: true, changed: true, reservation: { id: 'row-1', reservation_id: CODE, restaurant_id: tenant, customer_phone: '+15555550101', customer_name: 'Ana',
          party_size: 2, date: SUNDAY, time: '20:00', status: 'confirmed', table_ids: [] } },
    error: null,
  }));
});

test('the prompt lists fourteen days in the language of the guest, across the year end', () => {
  const lines = upcomingDaysPrompt('2026-12-22', 'pt-BR').split('\n').filter(l => l.startsWith('- '));
  expect(lines).toHaveLength(14);
  expect(lines[0]).toBe('- terça-feira = 2026-12-22 (today)');
  expect(lines[1]).toBe('- quarta-feira = 2026-12-23 (tomorrow)');
  expect(lines[3]).toBe('- sexta-feira = 2026-12-25');
  expect(lines[13]).toBe('- segunda-feira = 2027-01-04');
  expect(upcomingDaysPrompt('2026-12-22', 'es')).toContain('- viernes = 2026-12-25');
  expect(upcomingDaysPrompt('2026-12-22', 'en_US')).toContain('- Friday = 2026-12-25');
});

test.each([
  ['check_availability', { date: SUNDAY, time: '20:00', party_size: 2, weekday: 'friday' }],
  ['create_reservation', { date: SUNDAY, time: '20:00', party_size: 2, weekday: 'friday', customer_name: 'Ana', customer_phone: 'x' }],
  ['modify_reservation', { reservation_id: CODE, new_date: SUNDAY, new_weekday: 'friday' }],
])('%s refuses a Friday that is a Sunday, names the right day, and writes nothing', async (tool, input) => {
  const result = await executeTool(tool, input, session);
  expect(result).toMatchObject({ success: false, reason: 'WEEKDAY_MISMATCH' });
  expect(result.error).toMatch(/2026-12-27 is a sunday, not a friday/);
  expect(result.error).toMatch(/2026-12-25/);
  expect(mockRpc).not.toHaveBeenCalled();
});

test('the right weekday passes, and the answer names the weekday', async () => {
  const result = await executeTool('check_availability', { date: SUNDAY, time: '20:00', party_size: 2, weekday: 'Sunday' }, session, { language: 'pt-BR' });
  expect(result).toMatchObject({ success: true, available: true, weekday: 'domingo' });
});

test('a call without a weekday still works and still names it', async () => {
  const result = await executeTool('modify_reservation', { reservation_id: CODE, new_date: SUNDAY }, session, { language: 'en' });
  expect(result).toMatchObject({ success: true, changed: true, weekday: 'Sunday' });
});

test('a change without a new date gets no weekday check', async () => {
  expect(await executeTool('modify_reservation', { reservation_id: CODE, new_time: '21:00', new_weekday: 'friday' }, session))
    .toMatchObject({ success: true });
});

test('an impossible date is left to the date checks of the tool', async () => {
  expect(await executeTool('check_availability', { date: '2026-02-30', time: '20:00', party_size: 2, weekday: 'friday' }, session))
    .toMatchObject({ success: false, error: 'Invalid date, time, or party size.' });
});

test('the model must send the weekday when it checks or books', () => {
  const params = name => RESERVATION_TOOLS.find(t => t.function.name === name).function.parameters;
  expect(params('check_availability').required).toContain('weekday');
  expect(params('create_reservation').required).toContain('weekday');
  expect(params('modify_reservation').properties.new_weekday.enum).toContain('friday');
});
