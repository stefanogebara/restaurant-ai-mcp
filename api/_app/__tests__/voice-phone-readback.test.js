/**
 * The Fly voice server reads back the phone it will SAVE, not the one the AI heard.
 *
 * 27/11/2026, real Twilio call: the caller said "onze, nove nove nove zero zero,
 * dois um dois um". The AI read back "11-9990-2121", the caller said yes, and the
 * booking saved +5511999902121 — a different, valid mobile. The WhatsApp
 * confirmation (code and Confirm/Cancel buttons) went to a stranger.
 * The AI's own read-back is not what gets saved, so the server builds it.
 */
jest.mock('../_lib/tool-handlers', () => ({ createReservation: jest.fn() }));
jest.mock('../_lib/usage-tracking', () => ({ trackUsage: jest.fn() }));

const toolHandlers = require('../_lib/tool-handlers');
const { executeToolCall } = require('../_voice-server/tool-handler');
const { spellPhone, brazilianPhoneProblem } = require('../_voice-server/phone-readback');

const details = { customer_name: 'Marcos Teste', customer_phone: '11 99900 2121', date: '2026-11-28', time: '20:00', party_size: 2 };
const ctx = (session) => ({ restaurantId: 'r1', restaurantConfig: { language: 'pt-BR' }, callerNumber: '+551150283918', conversationId: 'c1', session });

beforeEach(() => {
  jest.clearAllMocks();
  toolHandlers.createReservation.mockResolvedValue({ success: true, reservation_id: 'RES-1', message: 'ok' });
});

describe('spellPhone', () => {
  it('spells a Brazilian mobile digit by digit in groups: DDD, 5, 4', () => {
    expect(spellPhone('+5511999002121', 'pt-BR')).toBe('onze… nove, nove, nove, zero, zero… dois, um, dois, um');
  });
  it('keeps the two numbers from the real call apart', () => {
    expect(spellPhone('+5511999902121', 'pt-BR')).not.toBe(spellPhone('+5511999002121', 'pt-BR'));
  });
  it('spells a landline as DDD, 4, 4', () => {
    expect(spellPhone('+551150283918', 'pt')).toBe('onze… cinco, zero, dois, oito… três, nove, um, oito');
  });
  it('spells a foreign number with its country code, in the restaurant language', () => {
    expect(spellPhone('+34639672963', 'es')).toBe('más tres cuatro… seis, tres, nueve… seis, siete, dos… nueve, seis, tres');
    expect(spellPhone('+14155552671', 'en')).toMatch(/^plus one… four, one, five/);
  });
});

describe('brazilianPhoneProblem', () => {
  it('accepts a mobile (9 + 8 digits) and a landline (8 digits starting 2-5)', () => {
    expect(brazilianPhoneProblem('+5511999002121')).toBeNull();
    expect(brazilianPhoneProblem('+551150283918')).toBeNull();
  });
  it('refuses a mobile with a missing digit and a number of the wrong length', () => {
    expect(brazilianPhoneProblem('+55119990212')).not.toBeNull(); // "11-9990-2121": 8 digits starting with 9
    expect(brazilianPhoneProblem('+55119999021210')).not.toBeNull();
  });
  it('does not judge foreign numbers', () => {
    expect(brazilianPhoneProblem('+34639672963')).toBeNull();
  });
});

describe('create_reservation on the Fly voice server', () => {
  it('the first call does not book: it returns the read-back of what will be saved', async () => {
    const session = {};
    const r = await executeToolCall('create_reservation', details, ctx(session));
    expect(toolHandlers.createReservation).not.toHaveBeenCalled();
    expect(r.success).toBe(false);
    expect(r.needs_confirmation).toBe(true);
    expect(r.read_back).toContain('Marcos Teste');
    expect(r.read_back).toContain('onze… nove, nove, nove, zero, zero… dois, um, dois, um');
  });

  it('books on the second call with confirmed: true and the same details, saving the read-back number', async () => {
    const session = {};
    await executeToolCall('create_reservation', details, ctx(session));
    const r = await executeToolCall('create_reservation', { ...details, confirmed: true }, ctx(session));
    expect(r.success).toBe(true);
    expect(toolHandlers.createReservation).toHaveBeenCalledTimes(1);
    expect(toolHandlers.createReservation.mock.calls[0][2].customer_phone).toBe('+5511999002121');
  });

  it('confirmed: true without a read-back first does not book', async () => {
    const r = await executeToolCall('create_reservation', { ...details, confirmed: true }, ctx({}));
    expect(toolHandlers.createReservation).not.toHaveBeenCalled();
    expect(r.needs_confirmation).toBe(true);
  });

  it('a different phone on the confirmed call needs a new read-back (the 27/11 case)', async () => {
    const session = {};
    await executeToolCall('create_reservation', details, ctx(session));
    const r = await executeToolCall('create_reservation', { ...details, customer_phone: '11 99990 2121', confirmed: true }, ctx(session));
    expect(toolHandlers.createReservation).not.toHaveBeenCalled();
    expect(r.read_back).toContain('nove, nove, nove, nove, zero');
  });

  it('a changed time or party size also needs a new read-back', async () => {
    const session = {};
    await executeToolCall('create_reservation', details, ctx(session));
    const r = await executeToolCall('create_reservation', { ...details, party_size: 3, confirmed: true }, ctx(session));
    expect(toolHandlers.createReservation).not.toHaveBeenCalled();
    expect(r.needs_confirmation).toBe(true);
  });

  it('a Brazilian mobile with a missing digit is refused: the AI must ask again', async () => {
    const session = {};
    const r = await executeToolCall('create_reservation', { ...details, customer_phone: '11 9990 2121' }, ctx(session));
    expect(r.success).toBe(false);
    expect(r.error).toBe('invalid_phone');
    expect(r.needs_confirmation).toBeUndefined();
    expect(toolHandlers.createReservation).not.toHaveBeenCalled();
  });

  it('without a session (older callers) it books as before', async () => {
    const r = await executeToolCall('create_reservation', details, ctx(undefined));
    expect(r.success).toBe(true);
    expect(toolHandlers.createReservation).toHaveBeenCalledTimes(1);
  });
});

describe('prompt and tool definition', () => {
  const { buildPersonaPrompt } = require('../_lib/persona-prompt-builder');
  const cfg = { restaurant_name: 'Cantina', agent_language: 'pt-BR', language: 'pt-BR' };

  it('the Fly prompt tells the AI to read the server read_back, not the number its own way', () => {
    const p = buildPersonaPrompt(cfg, { language: 'pt-BR', serverReadBack: true });
    expect(p).toContain('read_back');
    expect(p).toContain('confirmed: true');
    expect(p).not.toContain('Confirme o número repetindo');
    expect(p).not.toContain('Before create_reservation, read back');
  });

  it('the ElevenLabs prompt (no serverReadBack) keeps its own read-back rule', () => {
    const p = buildPersonaPrompt(cfg, { language: 'pt-BR' });
    expect(p).toContain('Before create_reservation, read back');
    expect(p).toContain('Confirme o número repetindo');
    expect(p).not.toContain('read_back');
  });

  it('the OpenAI Realtime create_reservation tool takes confirmed', () => {
    const Backend = require('../_voice-server/backends/openai-realtime');
    const tool = new Backend()._buildToolDefinitions().find((t) => t.name === 'create_reservation');
    expect(tool.parameters.properties.confirmed.type).toBe('boolean');
    expect(tool.parameters.required).not.toContain('confirmed');
  });
});

describe('a phone the server cannot read is never swapped for the caller ID', () => {
  // 28/11/2026, scripted call: the caller said "onze, nove nove nove zero zero,
  // dois um dois um" and the read-back said the line's own caller ID instead.
  it.each([['99900-2121'], ['onze nove nove nove zero zero dois um dois um']])(
    'unreadable %s is refused: the AI must ask again', async (phone) => {
      const r = await executeToolCall('create_reservation', { ...details, customer_phone: phone }, ctx({}));
      expect(r.error).toBe('invalid_phone');
      expect(r.read_back).toBeUndefined();
      expect(toolHandlers.createReservation).not.toHaveBeenCalled();
    });

  it('no phone at all falls back to the caller ID, and the read-back says so', async () => {
    const r = await executeToolCall('create_reservation', { ...details, customer_phone: '' }, ctx({}));
    expect(r.read_back).toContain('onze… cinco, zero, dois, oito… três, nove, um, oito');
  });

  it('a trunk 0 before the DDD is understood', () => {
    const { normalizePhone } = require('../_lib/voice-phone');
    expect(normalizePhone('011 99900 2121', '+551150283918')).toBe('+5511999002121');
  });
});
