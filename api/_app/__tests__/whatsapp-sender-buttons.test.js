'use strict';

// A promotional message carries a button that opts the guest out, so they do
// not have to type the word. Twilio has no buttons: there the line of text
// that names the word goes instead.

const mockTwilioCreate = jest.fn();
jest.mock('twilio', () => () => ({ messages: { create: (...args) => mockTwilioCreate(...args) } }));
jest.mock('../_lib/whatsapp-templates', () => ({ getTemplate: jest.fn() }));
jest.mock('../_lib/secure-logger', () => ({
  createSecureLogger: () => ({ error: jest.fn(), info: jest.fn(), warn: jest.fn(), debug: jest.fn() }),
}));

const { sendWhatsAppMessage } = require('../_lib/whatsapp-sender');
const originalFetch = global.fetch;
const TO = '5511987654321';
const BUTTON = { id: 'kw_SAIR', title: 'Sair das promoções' };
const FOOTER = 'Para não receber mais mensagens como esta, responda SAIR.';
const sent = () => JSON.parse(global.fetch.mock.calls[0][1].body);

beforeEach(() => {
  process.env.WHATSAPP_PHONE_NUMBER_ID = '123456789';
  process.env.WHATSAPP_ACCESS_TOKEN = 'test-access-token';
  process.env.TWILIO_ACCOUNT_SID = 'ACtest';
  process.env.TWILIO_AUTH_TOKEN = 'test-auth';
  process.env.TWILIO_WHATSAPP_NUMBER = '+14155550000';
  global.fetch = jest.fn(() => Promise.resolve({ ok: true, status: 200, json: async () => ({ messages: [{ id: 'wamid.TEST' }] }) }));
  mockTwilioCreate.mockReset().mockResolvedValue({ sid: 'SMtest' });
});
afterEach(() => {
  global.fetch = originalFetch;
  for (const key of ['WHATSAPP_PHONE_NUMBER_ID', 'WHATSAPP_ACCESS_TOKEN', 'TWILIO_ACCOUNT_SID', 'TWILIO_AUTH_TOKEN', 'TWILIO_WHATSAPP_NUMBER']) delete process.env[key];
});

test('on Meta the message goes with the button and without the line of text', async () => {
  const result = await sendWhatsAppMessage(TO, 'Olá Ana!', { buttons: [BUTTON], fallbackFooter: FOOTER });
  expect(result.success).toBe(true);
  expect(global.fetch).toHaveBeenCalledTimes(1);
  expect(sent()).toMatchObject({
    to: TO, type: 'interactive',
    interactive: { type: 'button', body: { text: 'Olá Ana!' },
      action: { buttons: [{ type: 'reply', reply: { id: 'kw_SAIR', title: 'Sair das promoções' } }] } },
  });
  expect(sent().text).toBeUndefined();
});

test('a message with no buttons is the same plain text as before', async () => {
  await sendWhatsAppMessage(TO, 'Olá Ana!');
  expect(sent()).toMatchObject({ type: 'text', text: { body: 'Olá Ana!' } });
  expect(sent().interactive).toBeUndefined();
});

test('a body too long for a button message goes as text with the line', async () => {
  const long = 'a'.repeat(1025);
  await sendWhatsAppMessage(TO, long, { buttons: [BUTTON], fallbackFooter: FOOTER });
  expect(sent()).toMatchObject({ type: 'text', text: { body: `${long}\n\n${FOOTER}` } });
});

test('on Twilio the line of text goes in place of the button', async () => {
  await sendWhatsAppMessage(TO, 'Olá Ana!', { provider: 'twilio', buttons: [BUTTON], fallbackFooter: FOOTER });
  expect(global.fetch).not.toHaveBeenCalled();
  expect(mockTwilioCreate.mock.calls[0][0].body).toBe(`Olá Ana!\n\n${FOOTER}`);
});

test('a refused button message is reported as a failure and is not sent twice', async () => {
  global.fetch.mockResolvedValueOnce({ ok: false, status: 400, json: async () => ({ error: { message: 'no', code: 131047 } }) });
  const result = await sendWhatsAppMessage(TO, 'Olá Ana!', { buttons: [BUTTON], fallbackFooter: FOOTER });
  expect(result).toMatchObject({ success: false, code: 131047 });
  expect(global.fetch).toHaveBeenCalledTimes(1);
});
