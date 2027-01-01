'use strict';

// The words a guest can send to stop promotional WhatsApp messages, and what
// they are told back. The list itself: marketing-consent.test.js.

const mockHandleOptOut = jest.fn();
jest.mock('../_services/campaignService', () => ({ handleOptOut: (...a) => mockHandleOptOut(...a) }));
jest.mock('../_services/pdfReportService', () => ({ sendWeeklyReportViaWhatsApp: jest.fn() }));
jest.mock('../_lib/supabase', () => ({ supabaseAdmin: {} }));
jest.mock('../_lib/secure-logger', () => ({
  createSecureLogger: () => ({ error: jest.fn(), info: jest.fn(), warn: jest.fn() }),
}));

const { handleKeyword, isOptOut } = require('../_services/whatsapp/keyword-handler');
const session = { restaurant_id: '11111111-1111-4111-8111-111111111111' };
const FROM = '5511987654321';
const send = async (word, sess = session, context = {}) => {
  const sendText = jest.fn().mockResolvedValue({ entregue: true });
  const handled = await handleKeyword(word, FROM, sess, { sendText, ...context });
  return { handled, reply: sendText.mock.calls[0]?.[0] };
};

beforeEach(() => { mockHandleOptOut.mockReset().mockResolvedValue(true); });

test.each(['SAIR', 'PARAR', 'STOP', 'UNSUBSCRIBE', 'BAJA'])('%s is an opt-out word', word => {
  expect(isOptOut(word)).toBe(true);
});

test.each(['CANCELAR', 'SAIR DA RESERVA', 'QUERO SAIR MAIS CEDO', 'SAIRA'])('%s is not an opt-out', word => {
  expect(isOptOut(word)).toBe(false);
});

test('SAIR saves the opt-out for this restaurant and this number, and answers in Portuguese', async () => {
  const { handled, reply } = await send('SAIR');
  expect(handled).toBe(true);
  expect(mockHandleOptOut).toHaveBeenCalledWith(session.restaurant_id, FROM);
  expect(reply).toMatch(/não vai mais receber mensagens promocionais/);
  expect(reply).toMatch(/reservas continuam/);
});

test('BAJA answers in Spanish and STOP in English', async () => {
  expect((await send('BAJA')).reply).toMatch(/ya no recibirás/);
  expect((await send('STOP')).reply).toMatch(/no longer get promotional/);
});

test('when the save fails, the guest is not told they are off the list', async () => {
  mockHandleOptOut.mockResolvedValue(false);
  const { handled, reply } = await send('SAIR');
  expect(handled).toBe(true);
  expect(reply).toMatch(/Não conseguimos registrar/);
  expect(reply).not.toMatch(/não vai mais receber/);
});

test('with no restaurant on the conversation nothing is saved, and the guest is told so', async () => {
  const { reply } = await send('SAIR', {});
  expect(mockHandleOptOut).not.toHaveBeenCalled();
  expect(reply).toMatch(/Não conseguimos registrar/);
});

test('when the opt-out must be saved and is not, the message is left for the next delivery', async () => {
  mockHandleOptOut.mockResolvedValue(false);
  await expect(send('SAIR', session, { optOutMustBeSaved: true })).rejects.toThrow('Opt-out was not saved');
});
