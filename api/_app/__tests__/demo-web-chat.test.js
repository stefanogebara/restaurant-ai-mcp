'use strict';

/**
 * Chat web do demo no motor real. Prende: 404 (token desconhecido, vencido, de
 * restaurante real), remetente = telefone verificado ou fictício (nunca da
 * requisição), contexto web/web + message_id no motor, reserva devolvida,
 * idempotência por message_id, limite diário e a identidade web.
 */

jest.mock('../_lib/secure-logger', () => ({
  createSecureLogger: () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn() }),
}));
jest.mock('../_lib/cors', () => ({
  setInternalCors: jest.fn(),
  handlePreflight: jest.fn().mockReturnValue(false),
}));
jest.mock('../_lib/rate-limit', () => ({ checkAndApplyRateLimit: jest.fn().mockResolvedValue(false) }));
jest.mock('../_lib/redis-client', () => ({ createRedisClient: jest.fn().mockReturnValue(null) }));
jest.mock('../_lib/test-mode', () => ({
  verifiedTestPhone: jest.fn(),
  noteTestRestaurant: jest.fn(),
  placeholderPhone: jest.requireActual('../_lib/test-mode').placeholderPhone,
}));
jest.mock('../_lib/whatsapp-sender', () => ({ sendWhatsAppMessage: jest.fn(), sendTemplateMessage: jest.fn() }));
jest.mock('../_lib/whatsapp-sessions', () => ({
  getOrCreateSession: jest.fn(),
  setSessionRestaurant: jest.fn(),
  updateSessionConversationHistory: jest.fn().mockResolvedValue(true),
}));
jest.mock('../_services/whatsapp/conversation', () => ({
  processWithAI: jest.fn(),
  cleanHistoryForStorage: (h) => h,
}));

const mockQuery = { eqCalls: [], gtCalls: [], reservationEq: [] };
jest.mock('../_lib/supabase', () => ({
  supabaseAdmin: {
    schema: () => ({
      from: () => {
        const chain = {
          select: () => chain,
          eq: (col, val) => { mockQuery.eqCalls.push([col, val]); return chain; },
          gt: (col, val) => { mockQuery.gtCalls.push([col, val]); return chain; },
          maybeSingle: async () => {
            const linha = global.__linha;
            const ok = mockQuery.gtCalls.every(([col, val]) => linha && linha[col] != null && linha[col] > val);
            return { data: ok ? linha : null, error: null };
          },
        };
        return chain;
      },
    }),
    from: (table) => {
      mockQuery.reservationEq = [];
      const chain = {
        select: () => chain,
        eq: (col, val) => { mockQuery.reservationEq.push([table, col, val]); return chain; },
        maybeSingle: async () => ({ data: global.__reservas.get(mockQuery.reservationEq.find(([, c]) => c === 'external_id')?.[2]) || null, error: null }),
      };
      return chain;
    },
  },
}));

const { sendWhatsAppMessage } = require('../_lib/whatsapp-sender');
const { checkAndApplyRateLimit } = require('../_lib/rate-limit');
const { verifiedTestPhone, placeholderPhone, noteTestRestaurant } = require('../_lib/test-mode');
const { getOrCreateSession, setSessionRestaurant } = require('../_lib/whatsapp-sessions');
const { processWithAI } = require('../_services/whatsapp/conversation');
const { bookingExternalId } = require('../_services/whatsapp/booking-intent');
const { inboundIdentity } = require('../_lib/channels/receiver-identity');
const handler = require('../demo-web-chat');

const FUTURO = new Date(Date.now() + 86400000).toISOString();
const PASSADO = new Date(Date.now() - 86400000).toISOString();
const RID = 'aaaaaaaa-1111-4222-8333-bbbbbbbbbbbb';
const RID_B = 'cccccccc-1111-4222-8333-dddddddddddd';
const RECEIVER = `web:${RID}`;
const MSG = '11111111-2222-4333-8444-555555555555';

function chamar(body = {}, method = 'POST') {
  const res = {
    statusCode: 200, body: undefined,
    status(c) { this.statusCode = c; return this; },
    json(b) { this.body = b; return this; },
    setHeader: jest.fn(),
  };
  return handler({ method, body: { token: 'aaaaaaaa-1111-4111-8111-111111111111', message: 'Quero uma mesa', message_id: MSG, ...body }, headers: {} }, res).then(() => res);
}

const RESERVA = { reservation_id: 'ABC123', date: '2026-12-25', time: '20:00', party_size: 2, customer_name: 'Ana' };

beforeEach(() => {
  jest.clearAllMocks();
  handler._reset(null);
  global.__linha = { id: RID, is_demo: true, demo_token: 'aaaaaaaa-1111-4111-8111-111111111111', demo_expires_at: FUTURO, restaurant_name: 'Cantina', agent_language: 'pt-BR', timezone: 'America/Sao_Paulo' };
  global.__reservas = new Map();
  mockQuery.eqCalls = []; mockQuery.gtCalls = []; mockQuery.reservationEq = [];
  verifiedTestPhone.mockResolvedValue(null);
  getOrCreateSession.mockImplementation(async (phone) => ({ id: 's1', sender_phone: phone, restaurant_id: RID, conversation_history: [] }));
  processWithAI.mockResolvedValue('Reservado!');
});

test('404 for an unknown, expired, or real-restaurant token', async () => {
  global.__linha = null; // restaurante real ou desconhecido: is_demo = true não acha linha
  expect((await chamar()).statusCode).toBe(404);
  expect(mockQuery.eqCalls).toEqual(expect.arrayContaining([['demo_token', 'aaaaaaaa-1111-4111-8111-111111111111'], ['is_demo', true]]));
  global.__linha = { id: RID, is_demo: true, demo_token: 'aaaaaaaa-1111-4111-8111-111111111111', demo_expires_at: PASSADO };
  expect((await chamar()).statusCode).toBe(404);
  expect((await chamar({ token: undefined })).statusCode).toBe(404);
  expect(processWithAI).not.toHaveBeenCalled();
  expect(getOrCreateSession).not.toHaveBeenCalled();
});

test('validates method, message and message_id', async () => {
  expect((await chamar({}, 'GET')).statusCode).toBe(405);
  expect((await chamar({ message: '' })).statusCode).toBe(400);
  expect((await chamar({ message: 'x'.repeat(501) })).statusCode).toBe(400);
  expect((await chamar({ message_id: 'nao-e-uuid' })).statusCode).toBe(400);
  expect((await chamar({ message_id: undefined })).statusCode).toBe(400);
  expect(processWithAI).not.toHaveBeenCalled();
});

test('seeds the test-restaurant cache with the resolved id, only for an is_demo row, and only after the lookup succeeded', async () => {
  await chamar();
  expect(noteTestRestaurant).toHaveBeenCalledWith(RID);
  noteTestRestaurant.mockClear();
  global.__linha = null; // unknown / real restaurant: the lookup finds no demo row
  expect((await chamar()).statusCode).toBe(404);
  expect(noteTestRestaurant).not.toHaveBeenCalled();
});

test('a row that is not is_demo = true never seeds the cache', async () => {
  global.__linha = { ...global.__linha, is_demo: false };
  await chamar();
  expect(noteTestRestaurant).not.toHaveBeenCalled();
});

test('uses the placeholder phone when no phone is verified', async () => {
  const res = await chamar();
  expect(res.statusCode).toBe(200);
  expect(getOrCreateSession).toHaveBeenCalledWith(placeholderPhone('aaaaaaaa-1111-4111-8111-111111111111'), `web:${RID}`, expect.objectContaining({ provider: 'web', receiver: RECEIVER }));
});

test('uses the verified phone when there is one, and ignores a phone in the request', async () => {
  verifiedTestPhone.mockResolvedValue('+5511987654321');
  await chamar({ phone: '+5511900000000', sender_phone: '+5511900000000' });
  expect(getOrCreateSession.mock.calls[0][0]).toBe('+5511987654321');
});

test('passes provider web, receiver web:<restaurant id> and the client message id to the engine', async () => {
  await chamar();
  const [text, session, history, ctx] = processWithAI.mock.calls[0];
  expect(text).toBe('Quero uma mesa');
  expect(session.inbound_provider).toBe('web');
  expect(session.inbound_receiver).toBe(RECEIVER);
  expect(session.restaurant.id).toBe(RID);
  expect(session.restaurant).not.toHaveProperty('demo_token');
  expect(history).toEqual([]);
  expect(ctx).toMatchObject({ providerName: 'web', receiver: RECEIVER, messageId: MSG, timezone: 'America/Sao_Paulo', language: 'pt' });
});

test('never writes restaurant_id on the session row (it has a foreign key to the registry, where a test restaurant is not)', async () => {
  getOrCreateSession.mockResolvedValue({ id: 's1', sender_phone: '+5500', restaurant_id: null, conversation_history: [] });
  expect((await chamar()).statusCode).toBe(200);
  expect(setSessionRestaurant).not.toHaveBeenCalled();
  expect(processWithAI.mock.calls[0][1].restaurant.id).toBe(RID);
});

test('a token that is not a UUID is a 404 and never reaches the database', async () => {
  for (const token of ['nao-existe', 'tok', '', 42, null]) {
    expect((await chamar({ token })).statusCode).toBe(404);
  }
  expect(processWithAI).not.toHaveBeenCalled();
});

test('returns the booking the engine created for this message, with the notice for the placeholder', async () => {
  const ctx = { providerName: 'web', receiver: RECEIVER, messageId: MSG };
  processWithAI.mockImplementation(async () => { global.__reservas.set(bookingExternalId(ctx, RID), RESERVA); return 'Reservado!'; });
  const res = await chamar();
  expect(res.body).toEqual({ reply: 'Reservado!', booking: RESERVA, test_mode_notice: 'Em produção, a confirmação iria para o WhatsApp do cliente.' });
  expect(mockQuery.reservationEq).toEqual(expect.arrayContaining([['reservations', 'restaurant_id', RID]]));
});

test('the notice is always set with a booking (placeholder or verified phone), null without one, and the language follows the restaurant', async () => {
  const ctx = { providerName: 'web', receiver: RECEIVER, messageId: MSG };
  expect((await chamar()).body).toEqual({ reply: 'Reservado!', booking: null, test_mode_notice: null });
  processWithAI.mockImplementation(async () => { global.__reservas.set(bookingExternalId(ctx, RID), RESERVA); return 'ok'; });
  verifiedTestPhone.mockResolvedValue('+5511987654321');
  expect((await chamar()).body.test_mode_notice).toBe('Em produção, a confirmação iria para o WhatsApp do cliente.');
  expect(sendWhatsAppMessage).not.toHaveBeenCalled();
  verifiedTestPhone.mockResolvedValue(null);
  global.__reservas.clear();
  global.__linha.agent_language = 'es';
  expect((await chamar()).body.test_mode_notice).toMatch(/producción/);
  global.__reservas.clear();
  global.__linha.agent_language = 'en-US';
  expect((await chamar()).body.test_mode_notice).toMatch(/In production/);
});

test('our notice follows the language of the page the visitor reads, not the restaurant, and ignores an unknown one', async () => {
  const ctx = { providerName: 'web', receiver: RECEIVER, messageId: MSG };
  processWithAI.mockImplementation(async () => { global.__reservas.set(bookingExternalId(ctx, RID), RESERVA); return 'ok'; });
  // The restaurant is Portuguese; the visitor reads the demo in English.
  expect((await chamar({ lang: 'en' })).body.test_mode_notice).toMatch(/In production/);
  global.__reservas.clear();
  expect((await chamar({ lang: 'es-ES' })).body.test_mode_notice).toMatch(/producción/);
  global.__reservas.clear();
  expect((await chamar({ lang: 'fr' })).body.test_mode_notice).toMatch(/Em produção/);
  // The engine still gets the restaurant's language.
  expect(processWithAI.mock.calls[0][3].language).toBe('pt');
});

test('the same message_id twice yields one booking and one engine call', async () => {
  const ctx = { providerName: 'web', receiver: RECEIVER, messageId: MSG };
  processWithAI.mockImplementation(async () => { global.__reservas.set(bookingExternalId(ctx, RID), RESERVA); return 'Reservado!'; });
  const first = await chamar();
  const second = await chamar();
  expect(processWithAI).toHaveBeenCalledTimes(1);
  expect(second.body.booking).toEqual(first.body.booking);
  expect(second.body.reply).toMatch(/Já registrei/);
  // outro message_id é outro pedido
  await chamar({ message_id: '99999999-2222-4333-8444-555555555555' });
  expect(processWithAI).toHaveBeenCalledTimes(2);
});

test('429 after 150 messages in a day for one token, in memory', async () => {
  for (let i = 0; i < 150; i++) expect((await chamar()).statusCode).toBe(200);
  expect((await chamar()).statusCode).toBe(429);
  global.__linha = { ...global.__linha, demo_token: 'bbbbbbbb-2222-4222-8222-222222222222' };
  expect((await chamar({ token: 'bbbbbbbb-2222-4222-8222-222222222222' })).statusCode).toBe(200);
});

test('daily counter in Redis is keyed by a hash of the token; Redis failure allows the message', async () => {
  const fake = { set: jest.fn().mockResolvedValue('OK'), incr: jest.fn().mockResolvedValue(1) };
  handler._reset(fake);
  expect((await chamar()).statusCode).toBe(200);
  expect(fake.incr.mock.calls[0][0]).not.toContain('aaaaaaaa-1111-4111-8111-111111111111');
  expect(fake.incr.mock.calls[0][0]).toMatch(/^demo-web-chat:day:[0-9a-f]{64}$/);
  expect(fake.set).toHaveBeenCalledWith(fake.incr.mock.calls[0][0], 0, { nx: true, ex: 86400 });
  fake.incr.mockResolvedValue(151);
  expect((await chamar()).statusCode).toBe(429);
  fake.incr.mockRejectedValue(new Error('redis down'));
  expect((await chamar()).statusCode).toBe(200);
});

test('minute rate limit stops the request before any lookup', async () => {
  checkAndApplyRateLimit.mockImplementationOnce(async (req, res) => { res.status(429).json({}); return true; });
  expect((await chamar()).statusCode).toBe(429);
  expect(processWithAI).not.toHaveBeenCalled();
});

test('the counter always gets its TTL first: a failing incr leaves a key that already expires', async () => {
  const fake = { set: jest.fn().mockResolvedValue('OK'), incr: jest.fn().mockRejectedValue(new Error('boom')) };
  handler._reset(fake);
  expect((await chamar()).statusCode).toBe(200);
  expect(fake.set.mock.invocationCallOrder[0]).toBeLessThan(fake.incr.mock.invocationCallOrder[0]);
  expect(fake.set.mock.calls[0][2]).toEqual({ nx: true, ex: 86400 });
});

test('two test restaurants with the same phone get different scopes and never share history', async () => {
  verifiedTestPhone.mockResolvedValue('+5511987654321');
  const rows = new Map();
  getOrCreateSession.mockImplementation(async (phone, conv, scope) => {
    const k = `${scope.provider}|${scope.receiver}|${phone}`;
    if (!rows.has(k)) rows.set(k, { id: k, sender_phone: phone, restaurant_id: null, conversation_history: [] });
    return rows.get(k);
  });
  setSessionRestaurant.mockImplementation(async (id, rid) => { const r = [...rows.values()].find(x => x.id === id); r.restaurant_id = rid; return r; });
  const { updateSessionConversationHistory } = require('../_lib/whatsapp-sessions');
  updateSessionConversationHistory.mockImplementation(async (id, h) => { rows.get(id).conversation_history = h; return true; });
  processWithAI.mockResolvedValue('oi');
  await chamar();
  global.__linha = { ...global.__linha, id: RID_B };
  await chamar({ message_id: '99999999-2222-4333-8444-555555555555' });
  expect(getOrCreateSession.mock.calls[0][2].receiver).toBe(`web:${RID}`);
  expect(getOrCreateSession.mock.calls[1][2].receiver).toBe(`web:${RID_B}`);
  expect(rows.size).toBe(2);
  expect(processWithAI.mock.calls[1][2]).toEqual([]); // B não vê o histórico de A
});

test('a session of another restaurant is never used: empty history', async () => {
  const { updateSessionConversationHistory } = require('../_lib/whatsapp-sessions');
  getOrCreateSession.mockResolvedValue({ id: 's9', sender_phone: '+5500', restaurant_id: RID_B, conversation_history: [{ role: 'user', content: 'segredo de B' }] });
  setSessionRestaurant.mockResolvedValue({ id: 's9', sender_phone: '+5500', restaurant_id: RID, conversation_history: [{ role: 'user', content: 'segredo de B' }] });
  expect((await chamar()).statusCode).toBe(200);
  expect(setSessionRestaurant).not.toHaveBeenCalled();
  expect(processWithAI.mock.calls[0][2]).toEqual([]);
  expect(updateSessionConversationHistory.mock.calls[0][2]).toEqual({}); // sobrescreve, não mescla
  expect(JSON.stringify(updateSessionConversationHistory.mock.calls[0][1])).not.toContain('segredo');
});

test('inboundIdentity accepts web + web:<uuid> and rejects everything else', () => {
  const ok = `web:${RID}`;
  expect(inboundIdentity('web', ok, '+5500123456789')).toMatchObject({ provider: 'web', receiver: ok, senderPhone: '+5500123456789' });
  expect(inboundIdentity('web', 'web', '+5500123456789')).toBeNull();
  expect(inboundIdentity('web', 'web:not-a-uuid', '+5500123456789')).toBeNull();
  expect(inboundIdentity('web', `web:${RID.toUpperCase()}`, '+5500123456789')).toBeNull();
  expect(inboundIdentity('web', `web:${RID}x`, '+5500123456789')).toBeNull();
  expect(inboundIdentity('web', `Web:${RID}`, '+5500123456789')).toBeNull();
  expect(inboundIdentity('web', '', '+5500123456789')).toBeNull();
});
