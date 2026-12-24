'use strict';

/**
 * A IA não pode dizer "reserva confirmada" sem ter gravado a reserva.
 * Visto em produção em 20/12/2026, no chat do demo: o modelo respondeu
 * "Sua reserva foi confirmada!" depois do "sim" do cliente e nunca chamou
 * create_reservation. Nenhuma linha no banco, cliente achando que tinha mesa.
 */

const mockCreate = jest.fn();
const mockExecute = jest.fn();
let mockConfig;
jest.mock('../_lib/ai-client', () => ({
  getAI: () => ({ messages: { create: mockCreate } }), AI_MODEL: 'test', AI_MODEL_FAST: 'test-fast',
}));
jest.mock('../_lib/secure-logger', () => ({ createSecureLogger: () => ({ info() {}, warn() {}, error() {} }) }));
jest.mock('../_lib/supabase', () => ({ supabaseAdmin: {
  schema: () => ({ from: () => ({ select: () => ({ eq: () => ({ single: async () => ({ data: mockConfig }) }) }) }) }),
  from: () => ({ select: () => ({ eq: () => ({ limit: async () => ({ data: [] }), then: resolve => resolve({ data: [] }) }) }) }),
} }));
jest.mock('../_services/guestMemory', () => ({ buildGuestContext: async () => '' }));
jest.mock('../_lib/whatsapp-sessions', () => ({ getSessionByPhone: jest.fn() }));
jest.mock('../_services/whatsapp/handoff', () => ({ isHandoffEnabled: () => false }));
jest.mock('../_services/whatsapp/reservation-tools', () => ({
  RESERVATION_TOOLS: ['check_availability', 'lookup_reservation', 'create_reservation', 'modify_reservation', 'cancel_reservation']
    .map(name => ({ type: 'function', function: { name, parameters: { type: 'object' } } })),
  executeTool: (...args) => mockExecute(...args),
  getCurrentDateTime: () => ({ date: '2026-12-20', dayOfWeek: 'Sunday', formatted: '20 December 2026 20:00' }),
}));

const { processWithAI } = require('../_services/whatsapp/conversation');
const CODE = 'RES-20261220-LE4Q92aTJk4v';
const session = { sender_phone: '+5500368772880', restaurant: { id: 'tenant-a', language: 'pt' } };
const inbound = { providerMessageId: 'm-1', provider: 'web', receiver: 'web:tenant-a' };
const text = value => ({ content: [{ type: 'text', text: value }] });
const call = (name, input = {}) => ({ type: 'tool_use', id: `call-${name}`, name, input });
const tools = (...calls) => ({ content: calls });
const run = (message = 'Sim, pode confirmar a reserva', history = []) => processWithAI(message, session, history, inbound);

const FALSA = 'Perfeito! 🎉 Sua reserva foi confirmada!\n\n**Confirmação:** Cantina | 2 pessoas | Sexta, 25 de dezembro às 20h';
const CLAIM = /reserva[^.?\n]{0,60}confirmada|reservation[^.?\n]{0,60}confirmed/i;

beforeEach(() => {
  jest.resetAllMocks();
  mockConfig = { id: 'tenant-a', restaurant_name: 'Cantina', timezone: 'America/Sao_Paulo', agent_language: 'pt-BR' };
  mockExecute.mockResolvedValue({ success: true, reservation: { reservation_id: CODE } });
});

test('a confirmation with no create_reservation gets one corrective round, and the booking is then really made', async () => {
  mockCreate
    .mockResolvedValueOnce(text(FALSA))
    .mockResolvedValueOnce(tools(call('create_reservation', { date: '2026-12-25', time: '20:00', party_size: 2 })))
    .mockResolvedValueOnce(text(`Pronto! Sua reserva tá confirmada. Código ${CODE}`));
  const reply = await run();
  expect(mockExecute).toHaveBeenCalledTimes(1);
  expect(mockExecute.mock.calls[0][0]).toBe('create_reservation');
  expect(reply).toContain(CODE);
  // A rodada corretiva diz ao modelo o que faltou, sem repetir a resposta falsa ao cliente.
  const corretiva = JSON.stringify(mockCreate.mock.calls[1][0]);
  expect(corretiva).toMatch(/create_reservation/);
});

test('if the model still claims a booking it never made, the guest gets an honest answer', async () => {
  mockCreate.mockResolvedValue(text(FALSA));
  const reply = await run();
  expect(mockExecute).not.toHaveBeenCalled();
  expect(mockCreate).toHaveBeenCalledTimes(2); // a resposta e UMA rodada corretiva, nunca um laço
  expect(reply).not.toMatch(CLAIM);
  expect(reply).toMatch(/ainda não/i);
});

test('the corrective round never books twice', async () => {
  mockCreate
    .mockResolvedValueOnce(text(FALSA))
    .mockResolvedValueOnce(tools(call('create_reservation'), call('create_reservation')))
    .mockResolvedValue(text('Feito!'));
  await run();
  expect(mockExecute).toHaveBeenCalledTimes(1);
});

test('a real booking in this turn is left alone', async () => {
  mockCreate
    .mockResolvedValueOnce(tools(call('create_reservation')))
    .mockResolvedValueOnce(text(`Sua reserva está confirmada! Código ${CODE}`));
  const reply = await run();
  expect(mockCreate).toHaveBeenCalledTimes(2);
  expect(reply).toContain('confirmada');
});

test.each([
  ['the reminder button', '[BUTTON_ACTION: confirm_reservation id=abc]', [], null],
  ['a status reply after lookup_reservation', `Qual o status da ${CODE}?`, [], 'lookup_reservation'],
  ['small talk after a booking already made in this conversation', 'Obrigada!',
    [{ role: 'user', content: 'sim' }, { role: 'assistant', content: `Sua reserva está confirmada. Código ${CODE}` }], null],
])('%s may say "confirmada" with no create_reservation', async (_n, message, history, tool) => {
  const final = 'Sua reserva está confirmada, até sexta!';
  if (tool) mockCreate.mockResolvedValueOnce(tools(call(tool, { reservation_id: CODE })));
  mockCreate.mockResolvedValueOnce(text(final));
  const reply = await run(message, history);
  expect(reply).toBe(final);
  expect(mockCreate).toHaveBeenCalledTimes(tool ? 2 : 1);
});

// Seen in production on 22/12/2026: one real booking earlier in the chat switched
// the guard off, and the second one was announced with an invented code.
describe('a second booking in a chat that already holds a real code', () => {
  const history = [{ role: 'user', content: 'sim' }, { role: 'assistant', content: `Sua reserva está confirmada. Código ${CODE}` }];
  const INVENTADA = 'Excelente! Sua reserva está confirmada! 🎉 **Confirmação:** RES-20261222-7mK9nBqLpXvW';

  test('an invented code gets the corrective round, and the booking is really made', async () => {
    const real = 'RES-20261222-Hc1TmRZBacdN';
    mockCreate
      .mockResolvedValueOnce(text(INVENTADA))
      .mockResolvedValueOnce(tools(call('create_reservation')))
      .mockResolvedValueOnce(text(`Sua reserva está confirmada! Código ${real}`));
    const reply = await run('Sim, pode confirmar', history);
    expect(mockExecute).toHaveBeenCalledTimes(1);
    expect(reply).toContain(real);
  });

  test.each([INVENTADA, 'Sua reserva está confirmada!'])('a claim that survives the corrective round never reaches the guest: %s', async second => {
    mockCreate.mockResolvedValueOnce(text(INVENTADA)).mockResolvedValue(text(second));
    const reply = await run('Sim, pode confirmar', history);
    expect(reply).not.toMatch(CLAIM);
    expect(reply).toMatch(/ainda não/i);
  });

  test('an invented code is caught without the word "confirmada" too', async () => {
    mockCreate.mockResolvedValueOnce(text('Prontinho! Código RES-20261222-7mK9nBqLpXvW')).mockResolvedValue(text('Qual é o nome completo?'));
    expect(await run('Sim', history)).toBe('Qual é o nome completo?');
  });

  // Same day, live: after the readback of a new booking the model answered with
  // the code of the earlier one. The code is real, the booking is not.
  const READBACK = 'Ótimo! Temos mesa disponível. Confirma os detalhes?\n- **Data:** sábado, 26 de dezembro\n- **Horário:** 20h\n- **Pessoas:** 2';
  const comReadback = [...history, { role: 'user', content: 'Outra reserva, sábado 20h' }, { role: 'assistant', content: READBACK }];

  test.each([`Perfeito! Sua reserva está confirmada! Confirmação: ${CODE}`, 'Perfeito! Sua reserva está confirmada!'])(
    'a yes to a new readback is never answered with the older booking: %s', async falsa => {
      mockCreate.mockResolvedValue(text(falsa));
      const reply = await run('Sim, pode confirmar', comReadback);
      expect(mockCreate).toHaveBeenCalledTimes(2);
      expect(reply).not.toMatch(CLAIM);
      expect(reply).toMatch(/ainda não/i);
    });

  test('the correction also covers a change, so it never turns into a second booking', async () => {
    mockCreate.mockResolvedValue(text('Sua reserva está confirmada!'));
    await run('Sim', comReadback);
    expect(JSON.stringify(mockCreate.mock.calls[1][0])).toMatch(/modify_reservation/);
  });

  test('thanks after "anything else?" may still get "confirmada"', async () => {
    const final = 'Imagina! Sua reserva está confirmada para as 20h.';
    mockCreate.mockResolvedValueOnce(text(final));
    expect(await run('Não, obrigada!', [...history, { role: 'user', content: 'ok' },
      { role: 'assistant', content: 'Te esperamos às 20h! Posso ajudar em algo mais?' }])).toBe(final);
    expect(mockCreate).toHaveBeenCalledTimes(1);
  });

  test.each([
    ['the real code again', 'Qual o código?', `Seu código é **${CODE}**.`],
    ['an example of the format', 'Quero cancelar', 'Me manda o código? Ele é assim: RES-20261220-XXXX'],
  ])('%s is left alone', async (_n, message, final) => {
    mockCreate.mockResolvedValueOnce(text(final));
    // "Left alone" is about the words: Markdown bold still becomes WhatsApp bold.
    expect(await run(message, history)).toBe(final.replace(/\*\*/g, '*'));
    expect(mockCreate).toHaveBeenCalledTimes(1);
  });
});

test.each([
  'Tudo certo? Posso confirmar a reserva? ✅',
  'Qual é o seu nome completo?',
  'Sua reserva ainda não foi confirmada: falta o seu nome.',
  'Para a reserva ser confirmada, preciso do nome completo.',
  'A gente abre às 18h todos os dias.',
])('a reply that claims nothing is never touched: %s', async reply => {
  mockCreate.mockResolvedValueOnce(text(reply));
  expect(await run('oi')).toBe(reply);
  expect(mockCreate).toHaveBeenCalledTimes(1);
});

test('the same guard works in English', async () => {
  session.restaurant.language = 'en';
  mockConfig.agent_language = 'en';
  mockCreate.mockResolvedValue(text('Great! Your reservation is confirmed for Friday at 8pm.'));
  const reply = await run('Yes, book it');
  session.restaurant.language = 'pt';
  expect(reply).not.toMatch(CLAIM);
  expect(reply).toMatch(/not.*(booked|recorded)/i);
});

describe('the web chat never shows the stand-in phone', () => {
  const systemOf = () => JSON.stringify(mockCreate.mock.calls[0][0].system);
  test('a placeholder number is kept out of the prompt, and the model is told not to read a phone back', async () => {
    mockCreate.mockResolvedValue(text('Qual é o seu nome completo?'));
    await run('Quero uma mesa');
    expect(systemOf()).not.toContain('368772880');
    expect(systemOf()).toMatch(/no phone number on file/);
  });
  test('a real WhatsApp number is still given to the model', async () => {
    mockCreate.mockResolvedValue(text('Qual é o seu nome completo?'));
    await processWithAI('Quero uma mesa', { ...session, sender_phone: '+5511987654321' }, [], inbound);
    expect(systemOf()).toContain("Customer's WhatsApp: +5511987654321");
  });
});
