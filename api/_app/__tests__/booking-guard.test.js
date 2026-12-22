'use strict';

/**
 * A chat answer is still being written when the owner confirms "Ficar com ela".
 * No test booking may appear in the real panel, on any of the three ways a test
 * books: web chat, own WhatsApp and voice.
 */

const RID = '11111111-1111-4111-8111-111111111111';
const mockState = {};
jest.mock('../_lib/secure-logger', () => ({
  createSecureLogger: () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn() }),
}));
jest.mock('../_lib/supabase', () => {
  const book = (name, args) => mockState.rpc(name, args);
  return {
    supabaseAdmin: {
      rpc: book,
      schema: () => ({ from: () => {
        const chain = {
          select: () => chain, eq: () => chain,
          maybeSingle: async () => { mockState.reads += 1; return mockState.isDemo.length > 1 ? mockState.isDemo.shift() : mockState.isDemo[0]; },
        };
        return chain;
      } }),
      from: (table) => ({
        delete: () => {
          const filters = {};
          const chain = {
            eq: (column, value) => { filters[column] = value; return chain; },
            then: (done) => { mockState.deleted.push([table, filters]); return Promise.resolve({ error: null }).then(done); },
          };
          return chain;
        },
      }),
    },
    canAccommodateParty: async () => ({ success: true, can_accommodate: true, table_ids: [] }),
    generateReservationId: () => 'RES-VOICE',
    bookGuestReservation: async (id, fields) => {
      const { data } = await book('book_guest_reservation', { id, ...fields });
      return { success: data.status === 'created', status: data.status, data };
    },
  };
});
jest.mock('../_lib/restaurant-registry', () => ({ getRestaurantByName: jest.fn(), getAllActiveRestaurants: jest.fn() }));
jest.mock('../_lib/usage-tracking', () => ({ trackUsage: jest.fn().mockResolvedValue() }));
jest.mock('../_lib/whatsapp-sessions', () => ({ setSessionRestaurant: jest.fn() }));
jest.mock('../_services/whatsapp/message-sender', () => ({
  sendTemplateMessage: jest.fn(), sendInteractiveButtonMessage: jest.fn().mockResolvedValue({ success: true }),
}));
jest.mock('../_lib/email', () => ({ sendReservationConfirmationEmail: jest.fn() }));
jest.mock('../_services/whatsapp/waitlist-handler', () => ({ addCustomerToQueue: jest.fn(), checkQueuePosition: jest.fn() }));

const { executeTool } = require('../_services/whatsapp/reservation-tools');
const { createReservation } = require('../_lib/tool-handlers');
const { trackUsage } = require('../_lib/usage-tracking');
const { sendInteractiveButtonMessage } = require('../_services/whatsapp/message-sender');
const { addCustomerToQueue } = require('../_services/whatsapp/waitlist-handler');
const { _resetCache, noteTestRestaurant } = require('../_lib/test-mode');

const TEST = { data: { is_demo: true }, error: null };
const REAL = { data: { is_demo: false }, error: null };
const DOWN = { data: null, error: { message: 'down' } };
const INPUT = { date: '2099-01-01', time: '19:00', party_size: 2, customer_name: 'Ana', customer_phone: '+5511999990000' };

const restaurant = { id: RID, restaurant_name: 'Cantina', language: 'pt', timezone: 'America/Sao_Paulo' };
const web = (tool = 'create_reservation') => executeTool(tool, INPUT,
  { id: 's1', sender_phone: '5500123456789', restaurant_id: RID, restaurant },
  { providerName: 'web', receiver: `web:${RID}`, messageId: 'aaaaaaaa-1111-4111-8111-111111111111' });
const whatsapp = (conversationId) => executeTool('create_reservation', INPUT,
  { id: 's1', sender_phone: '5511999990000', restaurant_id: RID, restaurant, conversation_id: conversationId },
  { providerName: 'meta', receiver: '123456789012345', messageId: 'wamid.A' });
const voice = (isDemo = true) => createReservation(RID, { ...restaurant, is_demo: isDemo, whatsapp_enabled: false }, INPUT);

const PATHS = [
  ['web chat', web, 'RES-PROPOSED'],
  ['own WhatsApp', () => whatsapp(`demo-${RID}:route:123`), 'RES-PROPOSED'],
  ['voice', voice, 'RES-VOICE'],
];

beforeEach(() => {
  jest.clearAllMocks();
  _resetCache();
  noteTestRestaurant(RID); // what every test path does at the start of a request
  Object.assign(mockState, {
    reads: 0, isDemo: [TEST], deleted: [],
    rpc: jest.fn(async (_name, args) => ({ data: { status: 'created', id: 'row-1', reservation_id: args.p_reservation_id || 'RES-VOICE' }, error: null })),
  });
});

describe.each(PATHS)('%s', (_name, book) => {
  test('still a test: books, and deletes nothing', async () => {
    expect((await book()).success).toBe(true);
    expect(mockState.reads).toBeGreaterThanOrEqual(2);
    expect(mockState.deleted).toEqual([]);
  });

  test('no longer a test before the write, against a cache that says it is: writes nothing', async () => {
    mockState.isDemo = [REAL];
    expect(await book()).toMatchObject({ success: false });
    expect(mockState.rpc).not.toHaveBeenCalled();
    expect(mockState.deleted).toEqual([]);
  });

  test('the read before the write fails: writes nothing', async () => {
    mockState.isDemo = [DOWN];
    expect(await book()).toMatchObject({ success: false });
    expect(mockState.rpc).not.toHaveBeenCalled();
  });

  test.each([['promoted during the write', REAL], ['the read after the write fails', DOWN]])(
    '%s: only the row just inserted goes, with no message and no usage', async (_case, after) => {
      mockState.isDemo = [TEST, after];
      expect(await book()).toMatchObject({ success: false });
      expect(mockState.deleted).toEqual([['reservations', { restaurant_id: RID, id: 'row-1' }]]);
      expect(trackUsage).not.toHaveBeenCalled();
      expect(sendInteractiveButtonMessage).not.toHaveBeenCalled();
    });

  test('a booking this request did not insert is never deleted', async () => {
    mockState.isDemo = [TEST, REAL];
    mockState.rpc.mockResolvedValue({ data: { status: 'existing', reservation_id: 'RES-OLD' }, error: null });
    expect(await book()).toMatchObject({ success: false });
    expect(mockState.deleted).toEqual([]);
  });
});

test('a restaurant loaded without is_demo (by phone or by agent) is a real call: no check', async () => {
  mockState.isDemo = [DOWN];
  expect((await createReservation(RID, { ...restaurant, whatsapp_enabled: false }, INPUT)).success).toBe(true);
  expect(mockState.reads).toBe(0);
});

test('a demo session of another restaurant is not a test of this one', async () => {
  mockState.isDemo = [REAL];
  _resetCache();
  expect(await whatsapp('demo-22222222-2222-4222-8222-222222222222:route:123')).toMatchObject({ success: true });
  expect(mockState.deleted).toEqual([]);
});

test('a real restaurant is not read again: its bookings do not depend on this check', async () => {
  mockState.isDemo = [DOWN];
  _resetCache();
  expect((await voice(false)).success).toBe(true);
  expect(mockState.reads).toBe(0);
  expect(await whatsapp('meta-1')).toMatchObject({ success: true });
  expect(mockState.deleted).toEqual([]);
});

test('waiting list from the web chat: the same rule', async () => {
  addCustomerToQueue.mockResolvedValue({ success: true, alreadyInQueue: false, waitlistId: 'WAIT-1' });
  expect((await web('join_waitlist')).success).toBe(true);
  mockState.isDemo = [TEST, REAL];
  expect((await web('join_waitlist')).success).toBe(false);
  expect(mockState.deleted).toEqual([['waitlist', { restaurant_id: RID, waitlist_id: 'WAIT-1' }]]);
  // Already in the queue: not a row of this request.
  addCustomerToQueue.mockResolvedValue({ success: true, alreadyInQueue: true });
  mockState.isDemo = [TEST, REAL];
  expect((await web('join_waitlist')).success).toBe(false);
  expect(mockState.deleted).toHaveLength(1);
  addCustomerToQueue.mockClear();
  mockState.isDemo = [REAL];
  expect((await web('join_waitlist')).success).toBe(false);
  expect(addCustomerToQueue).not.toHaveBeenCalled();
});
