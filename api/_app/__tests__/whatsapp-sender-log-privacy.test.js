'use strict';

// A guest's full phone number must never reach the logs. The secure logger
// masks values by key name only, so a number written into the message text
// went out whole (whatsapp-sender.js, found in the audit of 28/12/2026).
// This file uses the real logger and reads what it writes to the console.

const PHONE = '+5511987654321';
const DIGITS = PHONE.replace(/\D/g, '');
const mockTwilioCreate = jest.fn();
jest.mock('twilio', () => () => ({ messages: { create: (...args) => mockTwilioCreate(...args) } }));
jest.mock('../_lib/whatsapp-templates', () => ({ getTemplate: jest.fn() }));

const sender = require('../_lib/whatsapp-sender');
const originalFetch = global.fetch;
let written;

function capture() {
  written = [];
  for (const level of ['log', 'info', 'warn', 'error', 'debug']) {
    jest.spyOn(console, level).mockImplementation((...args) => {
      written.push(args.map(arg => (typeof arg === 'string' ? arg : JSON.stringify(arg))).join(' '));
    });
  }
}
const metaOk = () => Promise.resolve({ ok: true, status: 200, json: async () => ({ messages: [{ id: 'wamid.TEST' }] }) });

beforeEach(() => {
  process.env.WHATSAPP_PHONE_NUMBER_ID = 'test-phone-id';
  process.env.WHATSAPP_ACCESS_TOKEN = 'test-access-token';
  process.env.TWILIO_ACCOUNT_SID = 'ACtest';
  process.env.TWILIO_AUTH_TOKEN = 'test-auth';
  process.env.TWILIO_WHATSAPP_NUMBER = '+14155550000';
  global.fetch = jest.fn(metaOk);
  mockTwilioCreate.mockReset().mockResolvedValue({ sid: 'SMtest' });
  capture();
});
afterEach(() => {
  jest.restoreAllMocks();
  global.fetch = originalFetch;
  for (const key of ['WHATSAPP_PHONE_NUMBER_ID', 'WHATSAPP_ACCESS_TOKEN', 'TWILIO_ACCOUNT_SID', 'TWILIO_AUTH_TOKEN', 'TWILIO_WHATSAPP_NUMBER']) {
    delete process.env[key];
  }
});

function expectNoFullPhone() {
  expect(written.length).toBeGreaterThan(0);
  for (const line of written) {
    expect(line).not.toContain(PHONE);
    expect(line).not.toContain(DIGITS);
  }
}

test.each([
  ['a text by Meta', () => sender.sendWhatsAppMessage(PHONE, 'Olá')],
  ['a text by Twilio', () => sender.sendWhatsAppMessage(PHONE, 'Olá', { provider: 'twilio' })],
  ['a voice note', () => sender.sendWhatsAppAudioMessage(PHONE, 'https://example.test/a.ogg')],
  ['an image', () => sender.sendWhatsAppImageMessage(PHONE, 'https://example.test/a.png', 'foto')],
  ['a document', () => sender.sendWhatsAppDocumentMessage(PHONE, 'https://example.test/a.pdf')],
])('sending %s logs the send without the full phone number', async (_name, send) => {
  const result = await send();
  expect(result.success).toBe(true);
  expectNoFullPhone();
  // The log still says who, in masked form, so a send can be traced.
  expect(written.join('\n')).toMatch(/\+5\*\*\*21/);
});
