'use strict';

// Live test on 2026-11-12, 16:26 in São Paulo (Thursday): a guest asked the
// Trattoria E2E Teste agent for "tomorrow, Friday 13 November". The agent had
// never been told today's date, sent 2023-11-14, got "in the past" back, tried
// other days of 2023, and the guest left without a booking.
// Two fixes: the prompt states today's date (ElevenLabs fills it in), and a
// date refusal names today in the restaurant's zone so the agent can recover.

jest.mock('../_lib/secure-logger', () => ({
  createSecureLogger: () => ({ info: jest.fn(), debug: jest.fn(), warn: jest.fn(), error: jest.fn() }),
}));
// Availability asks the booking rule (check_guest_slots); here it answers past_slot.
// Creation books through book_guest_reservation; here it answers per test.
jest.mock('../_lib/supabase', () => ({
  getReservations: jest.fn(), canAccommodateParty: jest.fn(async () => ({ can_accommodate: true, table_ids: [] })),
  bookGuestReservation: jest.fn(), generateReservationId: jest.fn(() => 'RES-20261112-PROVA0000001'),
  supabaseAdmin: { rpc: jest.fn(async (_, args) => ({ data: { status: 'ok', slots: args.p_starts.map(start => ({
    date: start.slice(0, 10), time: start.slice(11), status: 'past_slot' })) }, error: null })) },
}));
jest.mock('../_lib/db/tables', () => ({ getAllTables: jest.fn() }));

const { restaurantTodayHint } = require('../_lib/timezone');
const { bookGuestReservation } = require('../_lib/supabase');
const { checkAvailability, createReservation } = require('../_lib/tool-handlers');
const { buildPersonaPrompt } = require('../_lib/persona-prompt-builder');

const LIVE_TEST = new Date('2026-11-12T19:26:00Z');
const trattoria = {
  id: 'ecac1531', restaurant_name: 'Trattoria E2E Teste', timezone: 'America/Sao_Paulo', agent_language: 'pt',
  business_hours: Object.fromEntries(['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday']
    .map(day => [day, { is_open: true, open_time: '12:00', close_time: '23:00' }])),
};

afterEach(() => { jest.useRealTimers(); });

describe('restaurantTodayHint', () => {
  test('names the weekday, date and time in the restaurant zone', () => {
    expect(restaurantTodayHint('America/Sao_Paulo', LIVE_TEST))
      .toBe('Today at the restaurant is Thursday, 2026-11-12, 16:26 (America/Sao_Paulo). '
        + 'A date said without a year is the next such date from today. Always send the full year.');
  });

  test('uses the restaurant day, not the UTC day, near midnight', () => {
    // 02:30 UTC on the 13th is still 23:30 on Thursday the 12th in São Paulo.
    expect(restaurantTodayHint('America/Sao_Paulo', new Date('2026-11-13T02:30:00Z'))).toMatch(/Thursday, 2026-11-12, 23:30/);
    expect(restaurantTodayHint('Europe/Rome', new Date('2026-11-12T23:30:00Z'))).toMatch(/Friday, 2026-11-13, 00:30/);
  });

  test('an invalid or missing zone falls back to UTC instead of throwing', () => {
    expect(restaurantTodayHint('Mars/Olympus', LIVE_TEST)).toMatch(/Thursday, 2026-11-12, 19:26 \(UTC\)/);
    expect(restaurantTodayHint(undefined, LIVE_TEST)).toMatch(/\(UTC\)/);
  });
});

describe('date refusals name today', () => {
  beforeEach(() => { jest.useFakeTimers({ now: LIVE_TEST }); });

  // Since 20/12/2026 creation leaves dates to the booking rule (r14); its
  // refusal still names today.
  const guest = { customer_name: 'Prova', customer_phone: '+5511900000000' };

  beforeEach(() => { bookGuestReservation.mockReset(); });

  test('create: the guessed 2023 date is refused with today in São Paulo, before any booking', async () => {
    const result = await createReservation(trattoria.id, trattoria, { date: '2023-11-14', time: '19:30', party_size: 2, ...guest });
    expect(bookGuestReservation).not.toHaveBeenCalled();
    expect(result).toMatchObject({ success: false, error: 'PAST_DATE' });
    expect(result.message).toMatch(/^The requested date and time is in the past\. Today at the restaurant is Thursday, 2026-11-12, 16:26/);
  });

  test('create: a date beyond the booking window also names today', async () => {
    bookGuestReservation.mockResolvedValueOnce({ success: false, status: 'too_far', data: { status: 'too_far' } });
    const withWindow = { ...trattoria, reservation_settings: { advance_booking_days: 30 } };
    const result = await createReservation(trattoria.id, withWindow, { date: '2027-11-13', time: '19:30', party_size: 2, ...guest });
    expect(result).toMatchObject({ success: false, error: 'TOO_FAR' });
    expect(result.message).toMatch(/^Reservations can only be made up to 30 days in advance\. Today at the restaurant is Thursday, 2026-11-12/);
  });

  test('availability: the guessed 2023 date is refused with today in São Paulo', async () => {
    const result = await checkAvailability(trattoria.id, trattoria, { date: '2023-11-13', time: '19:30', party_size: 2 });
    expect(result).toMatchObject({ success: false, available: false, error: 'PAST_DATE' });
    expect(result.message).toMatch(/Today at the restaurant is Thursday, 2026-11-12, 16:26 \(America\/Sao_Paulo\)/);
  });
});

describe('the ElevenLabs prompt states the date', () => {
  test('a voice prompt carries the date variables and the date rules', () => {
    const prompt = buildPersonaPrompt(trattoria, { channel: 'voice' });
    expect(prompt).toContain('Today is {{system__time_date}} in the restaurant\'s time zone ({{system__timezone}})');
    expect(prompt).toContain('Never guess the year');
    expect(prompt.indexOf('Current date:')).toBeLessThan(prompt.indexOf('Available tools:'));
  });

  test('the tool lines match what the tools do since the audit', () => {
    const prompt = buildPersonaPrompt(trattoria, { channel: 'voice' });
    expect(prompt).toContain('lookup_reservation: Find an existing booking. Needs the complete confirmation code');
    expect(prompt).toContain('Changes and cancellations are not done by phone');
    expect(prompt).not.toMatch(/by phone, name, or ID/);
  });

  test('our own voice server (no channel) never gets ElevenLabs placeholders', () => {
    expect(buildPersonaPrompt(trattoria, { language: 'pt' })).not.toContain('{{system__');
  });

  test('an owner override on ElevenLabs still gets the date section', () => {
    const prompt = buildPersonaPrompt({ ...trattoria, persona_prompt_override: 'Custom persona.' }, { channel: 'voice' });
    expect(prompt.startsWith('Custom persona.')).toBe(true);
    expect(prompt).toContain('{{system__time_date}}');
    expect(buildPersonaPrompt({ ...trattoria, persona_prompt_override: 'Custom persona.' })).toBe('Custom persona.');
  });
});

// 2026-11-16 (Stefano's decision): the speaking style the owner picks in
// onboarding ("Do bairro", "Direta", "Animada", "Sobria") reached the WhatsApp
// assistant but not the phone agent's instructions.
describe('the owner-chosen speaking style reaches the phone agent', () => {
  const neighborhood = { humor_type: 'warm', communication_style: 'casual', language_tone: 'warm', personality_traits: ['friendly', 'welcoming'] };

  test('a voice prompt carries the chosen style, phrased for a phone call', () => {
    const prompt = buildPersonaPrompt({ ...trattoria, ai_personality: neighborhood }, { channel: 'voice' });
    expect(prompt).toContain("Owner's chosen speaking style");
    expect(prompt).toContain('Be casual and relaxed, like talking with a friend');
    expect(prompt).toContain('Personality traits: friendly, welcoming');
    expect(prompt).not.toContain('texting');
  });

  test('no saved style, no style section', () => {
    expect(buildPersonaPrompt(trattoria, { channel: 'voice' })).not.toContain("Owner's chosen speaking style");
  });

  test('every path that rebuilds the voice prompt reads ai_personality', () => {
    const { CONFIG_COLUMNS } = require('../_lib/elevenlabs-language-sync');
    expect(CONFIG_COLUMNS.split(',').map(c => c.trim())).toContain('ai_personality');
    const fs = require('fs');
    const read = f => fs.readFileSync(require.resolve(f), 'utf8');
    expect(read('../_services/voiceAgentService')).toMatch(/select\('[^']*ai_personality/);
    expect(read('../_services/elevenlabsAgentService')).toMatch(/\.select\('id, restaurant_name[^']*ai_personality/);
  });
});
