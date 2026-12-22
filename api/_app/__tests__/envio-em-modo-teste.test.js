'use strict';

/**
 * No message leaves a test restaurant to anyone but the visitor's verified phone.
 *
 * Part 1: the voice booking (tool-handlers.createReservation) against a policy
 *         that behaves like test-mode.js (test-mode.js itself: test-mode.test.js).
 * Part 2: a static guard. Every file under api/_app that sends to a guest must
 *         ask test-mode.js, or sit in an allow-list with the reason it is not a
 *         guest send. A new sender added without either fails this test.
 *
 * The booking page, the other bookings, the crons and the services have their
 * "test restaurant gets nothing, real restaurant still gets it" tests next to
 * each handler's own tests: portal.test.js, reservations.test.js,
 * waitlist.test.js, cron-send-surveys.test.js, send-reminders.test.js,
 * envio-em-modo-teste-servicos.test.js, ...
 */

const fs = require('fs');
const path = require('path');

// ---------------------------------------------------------------------------
// Part 1 — voice booking
// ---------------------------------------------------------------------------
const TEST_RESTAURANT = 'test-restaurant';
const REAL_RESTAURANT = 'real-restaurant';
const VERIFIED = '+5511999002121';
let mockVerified = VERIFIED;
let mockUnknown = false;

const mockSend = jest.fn(async () => ({ success: true, messageId: 'wamid-1' }));
const mockCreate = jest.fn(async (restaurantId, fields) => ({
  success: true, status: 'created', data: { ...fields, id: `row-${restaurantId}`, status: 'confirmed' },
}));

jest.mock('../_lib/test-mode', () => {
  const actual = jest.requireActual('../_lib/test-mode');
  return {
    guestSendAllowed: async (restaurantId, to) => {
      if (mockUnknown) return { allowed: false, reason: 'unknown' };
      if (restaurantId !== 'test-restaurant') return { allowed: true };
      return actual.samePhone(mockVerified, to) ? { allowed: true } : { allowed: false, reason: 'test_mode' };
    },
    guestEmailAllowed: async (restaurantId) => restaurantId !== 'test-restaurant',
  };
});
jest.mock('../_lib/supabase', () => ({
  supabaseAdmin: {
    from: (table) => {
      const query = {
        select: () => query,
        eq: () => query,
        // The call has no earlier booking; its binding says the guard is on.
        maybeSingle: async () => ({
          data: table === 'agent_conversations' ? { metadata: { voice_booking_guard: 'external_id_v1' } } : null,
          error: null,
        }),
      };
      return query;
    },
  },
  getReservations: jest.fn(async () => ({ success: true, data: { records: [] } })),
  canAccommodateParty: jest.fn(async () => ({ can_accommodate: true, table_ids: ['table-1'] })),
  bookGuestReservation: (...args) => mockCreate(...args),
  generateReservationId: jest.fn(() => 'RES-1'),
}));
jest.mock('../_lib/whatsapp-sender', () => ({ sendTemplateMessage: (...args) => mockSend(...args) }));
jest.mock('../_services/reservationWhatsAppDelivery', () => ({
  beginConfirmation: jest.fn(async () => ({ id: 'tracking' })),
  finishConfirmation: jest.fn(async () => {}),
}));
const mockLoggerInfo = jest.fn();
jest.mock('../_lib/secure-logger', () => ({
  createSecureLogger: () => ({ info: (...a) => mockLoggerInfo(...a), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }),
}));

const { createReservation } = require('../_lib/tool-handlers');

const restaurant = { restaurant_name: 'Cantina', agent_language: 'pt', whatsapp_enabled: true };
const booking = (phone) => ({ date: '2027-11-10', time: '19:00', party_size: 2, customer_name: 'Visitante', customer_phone: phone });
const context = { conversationId: 'conv_test_123456' };

describe('voice booking', () => {
  beforeEach(() => { jest.clearAllMocks(); mockVerified = VERIFIED; mockUnknown = false; });

  test('voice booking in a test restaurant: no WhatsApp template to an unverified number', async () => {
    const result = await createReservation(TEST_RESTAURANT, restaurant, booking('+5511888001111'), context);
    expect(result.success).toBe(true);
    expect(mockSend).not.toHaveBeenCalled();
    expect(result.test_mode).toBe(true);
    // The spoken reply must not promise a WhatsApp message that will not come:
    // it is the "WhatsApp not accepted" wording, not the one of a sent message.
    const sent = await createReservation(REAL_RESTAURANT, restaurant, booking('+5511888001111'), context);
    expect(result.message).not.toBe(sent.message);
    expect(result.message).toMatch(/guarde o dia e hor/i);
    expect(mockLoggerInfo).toHaveBeenCalledWith('Test mode: guest send suppressed');
  });

  test('voice booking in a test restaurant with no verified phone at all: nothing is sent', async () => {
    mockVerified = null;
    const result = await createReservation(TEST_RESTAURANT, restaurant, booking(VERIFIED), context);
    expect(result.success).toBe(true);
    expect(mockSend).not.toHaveBeenCalled();
    expect(result.test_mode).toBe(true);
  });

  test('voice booking in a test restaurant: template IS sent to the verified phone', async () => {
    const result = await createReservation(TEST_RESTAURANT, restaurant, booking('+55 11 99900-2121'), context);
    expect(result.success).toBe(true);
    expect(mockSend).toHaveBeenCalledTimes(1);
    expect(result.test_mode).toBeUndefined();
  });

  test('real restaurant: sends exactly as before', async () => {
    const result = await createReservation(REAL_RESTAURANT, restaurant, booking('+5511888001111'), context);
    expect(result.success).toBe(true);
    expect(mockSend).toHaveBeenCalledTimes(1);
    expect(result.test_mode).toBeUndefined();
  });

  test('a failed test-mode check sends nothing but is not reported as test mode', async () => {
    mockUnknown = true;
    const result = await createReservation(REAL_RESTAURANT, restaurant, booking('+5511888001111'), context);
    expect(result.success).toBe(true);
    expect(mockSend).not.toHaveBeenCalled();
    expect(result.test_mode).toBeUndefined();
    expect(mockLoggerInfo).not.toHaveBeenCalledWith('Test mode: guest send suppressed');
  });

  test('a suppressed send never fails the booking', async () => {
    const result = await createReservation(TEST_RESTAURANT, restaurant, booking('+5511888001111'), context);
    expect(result.success).toBe(true);
    expect(result.reservation_id).toBeDefined();
  });

  test('the owner opt-out still wins: whatsapp_enabled false sends nothing and is not a test-mode event', async () => {
    const result = await createReservation(REAL_RESTAURANT, { ...restaurant, whatsapp_enabled: false }, booking('+5511888001111'), context);
    expect(mockSend).not.toHaveBeenCalled();
    expect(result.test_mode).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// Part 2 — static guard
// ---------------------------------------------------------------------------
const APP_ROOT = path.join(__dirname, '..');

// Calls that put a message in front of a person.
const SEND_CALL = new RegExp(
  '\\b(?:sendTemplateMessage|sendWhatsAppMessage|sendWhatsAppAudioMessage|sendWhatsAppImageMessage|' +
  'sendWhatsAppDocumentMessage|sendReservationConfirmation|sendInteractive(?:List|Button)Message|' +
  'sendVoiceNote|send\\w*Email|sendCampaignEmail|sendNewBookingAlert\\w*|sendSMS\\w*|sendReply\\w*)\\s*\\(' +
  '|\\.emails\\.send\\s*\\(',
  'g',
);
const TWILIO_SEND = /\.messages\.create\s*\(/;

// Files that send but are NOT a guest send. Each needs a written reason.
const ALLOW = {
  // --- the low-level senders: they do not know the restaurant; their callers ask test-mode.js
  '_lib/whatsapp-sender.js': 'low-level sender; callers ask test-mode.js',
  '_lib/whatsapp/message-sender.js': 'low-level sender; callers ask test-mode.js',
  '_lib/email.js': 'low-level sender; callers ask test-mode.js',
  '_services/campaignEmailTemplates.js': 'low-level e-mail sender; its only caller, automatedCampaignService, asks guestEmailAllowed',
  '_services/whatsapp/voice-note-trigger.js': 'thin wrapper; voice-note-sender.js asks guestSendAllowed',
  // --- the AI answering the person who wrote in
  '_lib/channels/meta-adapter.js': 'channel adapter: the reply goes back to the sender who wrote in',
  // --- messages to the restaurant owner or manager
  '_crons/health-alert.js': 'cron health alert to the platform owner phone; no restaurant, so a test restaurant cannot trigger it',
  '_crons/manager-alerts.js': 'alert to the manager; runs only for restaurants with manager_whatsapp_verified = true, which only a logged-in owner can set, so a test visitor cannot trigger it',
  '_crons/manager-briefings.js': 'briefing to the manager; runs only when manager_whatsapp_verified is true (set by a logged-in owner), so a test visitor cannot trigger it',
  '_crons/monitor-meta-token-expiry.js': 'alert to the platform owner phone about the platform token; no restaurant involved',
  '_lib/briefing-sender.js': 'delivers manager briefings; its callers only use verified manager phones',
  '_services/managerMessageDelivery.js': 'briefings and alerts to the restaurant manager, WhatsApp then e-mail; never a guest',
  '_crons/analytics-briefing.js': 'site report to the owner who switched it on; never a guest',
  '_services/pdfReportService.js': 'report to the manager phone; report-pdf.js requires manager_whatsapp_verified and a logged-in owner',
  'manager-whatsapp.js': 'answers the verified manager who wrote in (lookup by manager_whatsapp_verified), not a guest path',
  'manager-whatsapp-verify.js': 'verification code to the manager phone being verified',
  'team-members.js': 'invite sent by a logged-in owner to a staff member; no guest-reachable path',
  // --- internal transactional mail to the account owner
  'stripe-webhook.js': 'receipts and trial mail to the paying account owner, triggered by Stripe; a test restaurant has no subscription',
  'demo/index.js': 'welcome e-mail to the person who created the demo',
  'contact.js': 'contact form alert to the Seatable team',
  'resend-inbound.js': 'forwards mail received at hello@ to the platform owner (HELLO_FORWARD_TO); the recipient never comes from the message',
  // --- demo and prospecting
  '_crons/demo-nurture.js': 'sales nurture to the demo creator about the demo itself, not a message the restaurant sends to a guest',
  'demo-send-whatsapp.js': 'the one first test template to the number the demo visitor typed',
  '_crons/prospect-founder-email.js': 'prospecting system',
  '_crons/prospect-handoff-digest.js': 'prospecting system',
  'prospect-admin.js': 'prospecting system',
  'racha-notify.js': 'notifications to the founder and to restaurant owners about the prospecting pipeline',
};
const ALLOW_PREFIXES = {
  '_lib/prospecting/': 'prospecting and outbound sales system',
};

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === '__tests__' || entry.name === 'node_modules') continue;
      walk(full, out);
    } else if (entry.name.endsWith('.js')) {
      out.push(full);
    }
  }
  return out;
}

function stripComments(src) {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .filter(line => !/^\s*(\/\/|\*)/.test(line))
    .join('\n');
}

function sendsToSomeone(code) {
  SEND_CALL.lastIndex = 0;
  let match;
  while ((match = SEND_CALL.exec(code))) {
    const lineStart = code.lastIndexOf('\n', match.index) + 1;
    const lineEnd = code.indexOf('\n', match.index);
    const line = code.slice(lineStart, lineEnd === -1 ? undefined : lineEnd);
    const isDefinition = /\bfunction\s+\w+\s*\(/.test(line) && !/\b(await|return)\b/.test(line);
    const isMethodDefinition = /^\s*(async\s+)?\w+\s*\([^)]*\)\s*\{\s*$/.test(line);
    if (!isDefinition && !isMethodDefinition) return true;
  }
  return /twilio/i.test(code) && TWILIO_SEND.test(code);
}

describe('static guard: every guest send asks test-mode.js', () => {
  const files = walk(APP_ROOT).map(file => ({
    rel: path.relative(APP_ROOT, file).split(path.sep).join('/'),
    code: stripComments(fs.readFileSync(file, 'utf8')),
  }));
  const allowed = rel => ALLOW[rel] || Object.entries(ALLOW_PREFIXES).find(([prefix]) => rel.startsWith(prefix))?.[1];
  const senders = files.filter(f => sendsToSomeone(f.code));

  test('the scan finds the senders it is meant to find (the guard is not blind)', () => {
    const names = senders.map(f => f.rel);
    for (const expected of ['portal.js', 'reservations.js', '_lib/tool-handlers.js', '_crons/send-surveys.js', '_lib/whatsapp-sender.js']) {
      expect(names).toContain(expected);
    }
  });

  test('every file that sends to a guest asks guestSendAllowed or guestEmailAllowed, or is allow-listed with a reason', () => {
    const unguarded = senders
      .filter(f => !/guestSendAllowed|guestEmailAllowed|guestEmailDecision/.test(f.code))
      .filter(f => !allowed(f.rel))
      .map(f => f.rel);
    expect(unguarded).toEqual([]);
  });

  test('every allow-list entry names a file that exists and has a written reason', () => {
    const existing = new Set(files.map(f => f.rel));
    for (const [rel, reason] of Object.entries(ALLOW)) {
      expect(existing.has(rel)).toBe(true);
      expect(typeof reason).toBe('string');
      expect(reason.length).toBeGreaterThan(10);
    }
  });

  test('a guarded file is not also allow-listed (the allow-list does not hide a guard that was removed)', () => {
    const doubled = senders
      .filter(f => /guestSendAllowed|guestEmailAllowed|guestEmailDecision/.test(f.code) && ALLOW[f.rel])
      .map(f => f.rel);
    expect(doubled).toEqual([]);
  });
});
