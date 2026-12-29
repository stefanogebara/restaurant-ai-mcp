/**
 * Where a restaurant takes a deposit, voice and WhatsApp do not book: the
 * deposit is taken on the booking page, so they give the page's address.
 * Owner's decision of 29/12/2026 (tasks/audit-2026-12-28.md, deposit rules).
 */
const PAGE = {
  success: false, available: false, error: 'DEPOSIT_BOOKING_PAGE',
  booking_url: 'https://seatable.one/book/cantina', link_sent: false, message: 'Book on the page.',
};
const mockDepositBookingPage = jest.fn();
const mockBookGuestReservation = jest.fn(async () => ({ success: true, status: 'created', data: { id: 'row' } }));
const mockCheckGuestSlots = jest.fn(async () => ({ ok: true, slots: [{ status: 'ok', time: '19:00', seats_available: 8 }] }));
const mockRpc = jest.fn(async () => ({ data: { status: 'created', reservation_id: 'RES-1' }, error: null }));

jest.mock('../_lib/deposit-rules', () => ({
  ...jest.requireActual('../_lib/deposit-rules'),
  depositBookingPage: (...args) => mockDepositBookingPage(...args),
}));
jest.mock('../_lib/supabase', () => ({
  supabaseAdmin: { rpc: (...args) => mockRpc(...args) },
  getReservations: jest.fn(async () => ({ success: true, data: { records: [] } })),
  canAccommodateParty: jest.fn(async () => ({ can_accommodate: true, table_ids: ['t1'] })),
  bookGuestReservation: (...args) => mockBookGuestReservation(...args),
  generateReservationId: jest.fn(() => 'RES-1'),
}));
jest.mock('../_lib/guest-slots', () => ({
  ...jest.requireActual('../_lib/guest-slots'),
  checkGuestSlots: (...args) => mockCheckGuestSlots(...args),
}));
jest.mock('../_lib/secure-logger', () => ({
  createSecureLogger: () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }),
}));

const { checkAvailability, createReservation } = require('../_lib/tool-handlers');
const { executeTool } = require('../_services/whatsapp/reservation-tools');

const day = new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10);
const RESTAURANT = { id: 'rest-1', restaurant_name: 'Cantina', timezone: 'UTC' };
const booking = { date: day, time: '19:00', party_size: 2, customer_name: 'Ana Teste', customer_phone: '+12025550123' };
const session = { restaurant: RESTAURANT, restaurant_id: 'rest-1', sender_phone: '+12025550123' };

beforeEach(() => {
  jest.clearAllMocks();
  mockDepositBookingPage.mockResolvedValue(PAGE);
});

describe('voice at a deposit restaurant', () => {
  test('availability gives the page and asks the rule nothing', async () => {
    const answer = await checkAvailability('rest-1', RESTAURANT, booking);
    expect(answer).toEqual(PAGE);
    expect(mockDepositBookingPage).toHaveBeenCalledWith('rest-1', 'voice');
    expect(mockCheckGuestSlots).not.toHaveBeenCalled();
  });

  test('booking gives the page and saves nothing', async () => {
    const answer = await createReservation('rest-1', RESTAURANT, booking);
    expect(answer).toEqual(PAGE);
    expect(mockBookGuestReservation).not.toHaveBeenCalled();
  });

  test('a restaurant with no deposit books as before', async () => {
    mockDepositBookingPage.mockResolvedValue(null);
    await createReservation('rest-1', RESTAURANT, booking);
    expect(mockBookGuestReservation).toHaveBeenCalledTimes(1);
  });
});

describe('WhatsApp at a deposit restaurant', () => {
  test('availability gives the page and asks the rule nothing', async () => {
    const answer = await executeTool('check_availability', booking, session);
    expect(answer).toEqual(PAGE);
    expect(mockDepositBookingPage).toHaveBeenCalledWith('rest-1', 'whatsapp');
    expect(mockCheckGuestSlots).not.toHaveBeenCalled();
  });

  test('booking gives the page and saves nothing', async () => {
    const answer = await executeTool('create_reservation', booking, session);
    expect(answer).toEqual(PAGE);
    expect(mockRpc).not.toHaveBeenCalled();
  });
});
