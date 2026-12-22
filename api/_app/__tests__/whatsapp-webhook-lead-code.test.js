'use strict';

/**
 * A lead may send the six-digit code to the number Olímpia writes from. That
 * traffic never enters the restaurant pipeline, so the webhook reads the code first.
 * Everything else sent to that number goes on to the prospecting handler untouched.
 */

const { Readable } = require('stream');

const mockLogs = [];
const mockLog = (...args) => { mockLogs.push(args); };
jest.mock('../_lib/secure-logger', () => ({ createSecureLogger: () => ({ info: mockLog, warn: mockLog, error: mockLog, debug: mockLog }) }));
const mockSchema = jest.fn(() => { throw new Error('no read expected'); });
jest.mock('../_lib/supabase', () => ({ supabaseAdmin: { schema: (...a) => mockSchema(...a), from: (...a) => mockSchema(...a) } }));
const mockConfirm = jest.fn();
jest.mock('../_lib/keep-proof', () => ({ confirmKeepOnReply: (...a) => mockConfirm(...a) }));
const mockSend = jest.fn();
jest.mock('../_lib/channels/meta-adapter', () => ({ MetaAdapter: jest.fn(() => ({
  providerName: 'meta', verifySignature: async () => true, sendMessage: (...a) => mockSend(...a),
  shouldHandle: async () => ({ handle: false }),
})) }));
const mockSeen = new Set();
const mockClaim = jest.fn(async (id) => { if (mockSeen.has(id)) return true; mockSeen.add(id); return false; });
jest.mock('../_lib/rate-limit', () => ({ rejectOversizedBody: () => false, isMessageDuplicate: (...a) => mockClaim(...a) }));
const mockOlimpia = jest.fn();
// The real handler drops a message whose id was already claimed.
const mockInbound = jest.fn(async (_adapter, req) => {
  const message = req.body.entry[0].changes[0].value.messages[0];
  if (!(await mockClaim(message.id, 86400))) mockOlimpia(message);
});
jest.mock('../_lib/prospecting/prospect-inbound', () => ({ handleProspectInbound: (...a) => mockInbound(...a) }));
for (const [path, name] of [['reservationWhatsAppDelivery', 'applyConfirmationReceipt'], ['managerMessageDelivery', 'applyManagerReceipt'],
  ['campaignService', 'updateDeliveryStatus'], ['whatsappTestMessageService', 'updateWhatsAppTestMessageStatus']]) {
  jest.doMock(`../_services/${path}`, () => ({ [name]: jest.fn(async () => {}) }));
}

const handler = require('../whatsapp-webhook');
const NUMBER = '333333333333333';
const LEAD = '5511987654321';
const text = (body, id = 'wamid.1') => ({ from: LEAD, id, type: 'text', text: { body } });
async function receive(message, receiver = NUMBER) {
  const body = { entry: [{ changes: [{ field: 'messages', value: { metadata: { phone_number_id: receiver }, messages: [message] } }] }] };
  const req = Object.assign(Readable.from([Buffer.from(JSON.stringify(body))]), { method: 'POST', headers: {}, body });
  const res = { headersSent: false, setHeader: jest.fn() };
  res.status = jest.fn(() => res); res.json = jest.fn(() => res);
  await handler(req, res);
  return res.status.mock.calls[0][0];
}
// Like the real one: the code confirms once.
const theCode = (language = 'pt-BR') => mockConfirm.mockImplementationOnce(async () => ({ language }));

const before = process.env.PROSPECTING_PHONE_NUMBER_ID;
beforeEach(() => {
  jest.clearAllMocks(); mockSeen.clear(); mockLogs.length = 0;
  process.env.PROSPECTING_PHONE_NUMBER_ID = NUMBER;
  mockConfirm.mockReset().mockResolvedValue(null);
  mockSend.mockReset().mockResolvedValue({ success: true });
});
afterAll(() => { if (before === undefined) delete process.env.PROSPECTING_PHONE_NUMBER_ID; else process.env.PROSPECTING_PHONE_NUMBER_ID = before; });

test.each([
  ['pt-BR', 'Pronto, código confirmado. A conta que mostrou este código já pode ficar com o restaurante.'],
  ['es', 'Listo, código confirmado. La cuenta que mostró este código ya puede quedarse con el restaurante.'],
  [null, 'Pronto, código confirmado. A conta que mostrou este código já pode ficar com o restaurante.'],
])('the code confirms, and the answer (%s) leaves through the same number; Olímpia does not reply', async (language, answer) => {
  theCode(language);
  expect(await receive(text('482 913'))).toBe(200);
  expect(mockConfirm).toHaveBeenCalledWith(LEAD, '482 913');
  expect(mockSend.mock.calls).toEqual([[LEAD, answer, { provider: 'meta', receiver: NUMBER }]]);
  expect(mockInbound).not.toHaveBeenCalled();
});

test('a repeated delivery of the code: no second answer, and nothing for Olímpia to reply to', async () => {
  theCode();
  await receive(text('482913'));
  await receive(text('482913'));
  expect(mockSend).toHaveBeenCalledTimes(1);
  expect(mockOlimpia).not.toHaveBeenCalled();
});

test.each([['refused', async () => ({ success: false, error: 'no' })], ['thrown', async () => { throw new Error('net'); }]])(
  'the answer is not sent (%s): 200, because the code is spent, and no code or phone in the log', async (_name, send) => {
    theCode();
    mockSend.mockImplementation(send);
    expect(await receive(text('482913'))).toBe(200);
    expect(mockOlimpia).not.toHaveBeenCalled();
    expect(mockLogs.length).toBeGreaterThan(0);
    expect(JSON.stringify(mockLogs)).not.toMatch(/482913|87654321/);
  });

test.each([
  ['a normal text', text('quero saber mais')],
  ['six digits that confirm nothing', text('700000')],
  ['an audio', { from: LEAD, id: 'wamid.1', type: 'audio', audio: { id: 'a1' } }],
])('%s goes to the prospecting handler as before: not claimed first, not answered here, no read', async (_name, message) => {
  mockConfirm.mockImplementation(jest.requireActual('../_lib/keep-proof').confirmKeepOnReply);
  if (message.text?.body === '700000') mockConfirm.mockResolvedValue(null);
  expect(await receive(message)).toBe(200);
  expect(mockInbound).toHaveBeenCalledTimes(1);
  expect(mockOlimpia).toHaveBeenCalledWith(message);
  expect(mockSend).not.toHaveBeenCalled();
  expect(mockSchema).not.toHaveBeenCalled();
});

test('another number: the code is not read here', async () => {
  await receive(text('482913'), '444444444444444');
  expect(mockConfirm).not.toHaveBeenCalled();
});
