'use strict';

// The words a guest can send to stop promotional WhatsApp messages, and what
// they are told back. The list itself: marketing-consent.test.js.

const mockHandleOptOut = jest.fn();
jest.mock('../_services/campaignService', () => ({ handleOptOut: (...a) => mockHandleOptOut(...a) }));
const mockOptIn = jest.fn();
jest.mock('../_lib/marketing-consent', () => ({ ...jest.requireActual('../_lib/marketing-consent'), recordMarketingOptIn: (...a) => mockOptIn(...a) }));
jest.mock('../_lib/db/clients', () => ({ supabaseAdmin: {} }));
jest.mock('../_services/pdfReportService', () => ({ sendWeeklyReportViaWhatsApp: jest.fn() }));
jest.mock('../_lib/supabase', () => ({ supabaseAdmin: {} }));
jest.mock('../_lib/secure-logger', () => ({
  createSecureLogger: () => ({ error: jest.fn(), info: jest.fn(), warn: jest.fn() }),
}));

const { handleKeyword, isOptOut, keywordText } = require('../_services/whatsapp/keyword-handler');
const session = { restaurant_id: '11111111-1111-4111-8111-111111111111' };
const FROM = '5511987654321';
const send = async (word, sess = session, context = {}) => {
  const sendText = jest.fn().mockResolvedValue({ entregue: true });
  const handled = await handleKeyword(word, FROM, sess, { sendText, ...context });
  return { handled, reply: sendText.mock.calls[0]?.[0], buttons: sendText.mock.calls[0]?.[2] };
};

beforeEach(() => { mockHandleOptOut.mockReset().mockResolvedValue(true); mockOptIn.mockReset().mockResolvedValue('restored'); });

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

describe('VOLTAR undoes SAIR', () => {
  test('the SAIR reply tells the guest the word that undoes it', async () => {
    expect((await send('SAIR')).reply).toMatch(/envie VOLTAR/);
    expect((await send('BAJA')).reply).toMatch(/envía ALTA/);
    expect((await send('STOP')).reply).toMatch(/send START/);
  });

  test('VOLTAR from a guest who opted out puts them back and answers in Portuguese', async () => {
    const { handled, reply } = await send('VOLTAR');
    expect(handled).toBe(true);
    expect(mockOptIn).toHaveBeenCalledWith(session.restaurant_id, FROM);
    expect(reply).toMatch(/voltou a receber/);
    expect(reply).toMatch(/SAIR/);
  });

  test('ALTA answers in Spanish, START and SUBSCRIBE in English', async () => {
    expect((await send('ALTA')).reply).toMatch(/vuelves a recibir/);
    expect((await send('START')).reply).toMatch(/get promotional messages from us again/);
    expect((await send('SUBSCRIBE')).reply).toMatch(/get promotional messages from us again/);
  });

  test('from a guest who never opted out, the word is an ordinary message: no reply here', async () => {
    mockOptIn.mockResolvedValue('not_opted_out');
    const { handled, reply } = await send('VOLTAR');
    expect(handled).toBe(false);
    expect(reply).toBeUndefined();
  });

  test('with no restaurant on the conversation it is an ordinary message', async () => {
    const { handled } = await send('VOLTAR', {});
    expect(handled).toBe(false);
    expect(mockOptIn).not.toHaveBeenCalled();
  });

  test('when the save fails, the guest is told so and not that they are back', async () => {
    mockOptIn.mockResolvedValue('failed');
    const { handled, reply } = await send('VOLTAR');
    expect(handled).toBe(true);
    expect(reply).toMatch(/Não conseguimos registrar/);
    expect(reply).not.toMatch(/voltou a receber/);
  });

  test.each(['VOLTAR AMANHA', 'QUERO VOLTAR', 'VOLTA'])('%s is not the word', async word => {
    expect((await send(word)).handled).toBe(false);
    expect(mockOptIn).not.toHaveBeenCalled();
  });
});

describe('buttons', () => {
  test('the SAIR reply carries a button that undoes it, in the language of the word', async () => {
    expect((await send('SAIR')).buttons).toEqual([{ id: 'kw_VOLTAR', title: 'Voltar a receber' }]);
    expect((await send('BAJA')).buttons).toEqual([{ id: 'kw_ALTA', title: 'Volver a recibir' }]);
    expect((await send('STOP')).buttons).toEqual([{ id: 'kw_START', title: 'Get them again' }]);
  });

  test('the VOLTAR reply carries a button that stops them again', async () => {
    expect((await send('VOLTAR')).buttons).toEqual([{ id: 'kw_SAIR', title: 'Sair das promoções' }]);
  });

  test('a reply that says the save failed carries no button', async () => {
    mockHandleOptOut.mockResolvedValue(false);
    expect((await send('SAIR')).buttons).toBeUndefined();
  });

  test('a tap on one of these buttons is read as its word, whatever the title says', () => {
    expect(keywordText('Sair das promoções', { id: 'kw_SAIR' })).toBe('SAIR');
    expect(keywordText('Voltar a receber', { id: 'kw_VOLTAR' })).toBe('VOLTAR');
    expect(keywordText('Volver a recibir', { id: 'kw_ALTA' })).toBe('ALTA');
  });

  test('any other button, or an id that names no opt word, is read by its text', () => {
    expect(keywordText('📅 Nova reserva', { id: 'action_make_reservation' })).toBe('📅 NOVA RESERVA');
    expect(keywordText('x', { id: 'kw_RELATORIO' })).toBe('X');
    expect(keywordText('  sair ', null)).toBe('SAIR');
    expect(keywordText(undefined, null)).toBe('');
  });
});
