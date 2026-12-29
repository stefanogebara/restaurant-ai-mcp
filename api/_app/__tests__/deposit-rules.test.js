const { DEPOSIT_ADVANCE_DAYS, depositOn, pageAdvanceDays, beyondDepositWindow, bookingPageUrl } = require('../_lib/deposit-rules');

const on = { deposit_config: { enabled: true, type: 'flat', amount: 20 }, timezone: 'America/Sao_Paulo', reservation_settings: { advance_booking_days: 30 } };
const off = { ...on, deposit_config: { enabled: false } };
// 23:30 on 29 December in São Paulo is already 30 December in UTC.
const NOW = new Date('2026-12-30T02:30:00Z');

describe('deposit rules', () => {
  it('knows when a restaurant takes a deposit', () => {
    expect(depositOn(on)).toBe(true);
    expect(depositOn(off)).toBe(false);
    expect(depositOn({})).toBe(false);
    expect(depositOn(null)).toBe(false);
    expect(depositOn({ deposit_config: { enabled: 'true' } })).toBe(false);
  });

  it('shortens the page window only where a deposit is on', () => {
    expect(pageAdvanceDays(on)).toBe(DEPOSIT_ADVANCE_DAYS);
    expect(pageAdvanceDays(off)).toBe(30);
    expect(pageAdvanceDays({ deposit_config: { enabled: false } })).toBe(30);
    // A restaurant that already books closer than the hold lasts keeps its own number.
    expect(pageAdvanceDays({ ...on, reservation_settings: { advance_booking_days: 3 } })).toBe(3);
  });

  it('counts the window from the restaurant\'s own day, not the UTC day', () => {
    // Local today is 29 December, so the last day is 29 + DEPOSIT_ADVANCE_DAYS.
    const last = new Date(Date.UTC(2026, 11, 29 + DEPOSIT_ADVANCE_DAYS)).toISOString().slice(0, 10);
    const next = new Date(Date.UTC(2026, 11, 30 + DEPOSIT_ADVANCE_DAYS)).toISOString().slice(0, 10);
    expect(beyondDepositWindow(on, last, NOW)).toBe(false);
    expect(beyondDepositWindow(on, next, NOW)).toBe(true);
    expect(beyondDepositWindow(on, '2026-12-29', NOW)).toBe(false);
  });

  it('never limits a restaurant with no deposit', () => {
    expect(beyondDepositWindow(off, '2027-01-25', NOW)).toBe(false);
  });

  it('falls back to UTC for a broken time zone instead of throwing', () => {
    expect(beyondDepositWindow({ ...on, timezone: 'Not/AZone' }, '2027-03-01', NOW)).toBe(true);
  });

  it('builds the public booking page address', () => {
    expect(bookingPageUrl('brasa-alma')).toBe('https://seatable.one/book/brasa-alma');
    expect(bookingPageUrl('')).toBeNull();
    expect(bookingPageUrl(null)).toBeNull();
  });
});

describe('depositBookingPage: fresh read at booking time', () => {
  let row;
  let failure;
  beforeEach(() => {
    jest.resetModules();
    row = { deposit_config: { enabled: true, type: 'flat', amount: 20 }, slug: 'cantina' };
    failure = null;
    const chain = { select: () => chain, eq: () => chain, maybeSingle: async () => {
      if (failure === 'throw') throw new Error('network');
      return failure ? { data: null, error: { message: failure } } : { data: row, error: null };
    } };
    jest.doMock('../_lib/db/clients', () => ({ supabaseAdmin: { schema: () => ({ from: () => chain }) } }));
    jest.doMock('../_lib/secure-logger', () => ({ createSecureLogger: () => ({ warn: jest.fn(), info: jest.fn(), error: jest.fn() }) }));
  });
  const page = (...args) => require('../_lib/deposit-rules').depositBookingPage(...args);

  it('sends the guest to the page, and never says a link was sent', async () => {
    const answer = await page('rest-1', 'voice');
    expect(answer).toMatchObject({
      success: false, available: false, error: 'DEPOSIT_BOOKING_PAGE',
      booking_url: 'https://seatable.one/book/cantina', link_sent: false,
    });
    expect(answer.message).toContain('https://seatable.one/book/cantina');
    expect(answer.message).toMatch(/no message (was|has been) sent/i);
  });

  it('on WhatsApp the reply itself carries the link', async () => {
    const answer = await page('rest-1', 'whatsapp');
    expect(answer.message).toContain('https://seatable.one/book/cantina');
    expect(answer.message).toMatch(/in your reply/i);
  });

  it('is null where no deposit is on', async () => {
    row = { deposit_config: { enabled: false }, slug: 'cantina' };
    expect(await page('rest-1', 'voice')).toBeNull();
    row = null;
    expect(await page('rest-1', 'voice')).toBeNull();
  });

  it('still refuses when the restaurant has no page address', async () => {
    row = { deposit_config: { enabled: true, type: 'flat', amount: 20 }, slug: null };
    const answer = await page('rest-1', 'whatsapp');
    expect(answer).toMatchObject({ success: false, error: 'DEPOSIT_BOOKING_PAGE', booking_url: null });
  });

  it('lets the booking go on when the read fails, instead of stopping every restaurant', async () => {
    failure = 'boom';
    expect(await page('rest-1', 'voice')).toBeNull();
    failure = 'throw';
    expect(await page('rest-1', 'voice')).toBeNull();
  });
});
