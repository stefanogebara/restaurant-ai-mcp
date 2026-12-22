/**
 * Who may keep a preview. test-mode is NOT mocked: the phone comparison is the
 * real samePhone.
 */
process.env.SUPABASE_URL = 'https://fake.supabase.co';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'fake-service-role-key';

const mockMaybeSingle = jest.fn();
const mockEq = jest.fn(() => ({ maybeSingle: mockMaybeSingle }));
const mockSelect = jest.fn(() => ({ eq: mockEq }));
const mockFrom = jest.fn(() => ({ select: mockSelect }));
jest.mock('../_lib/supabase', () => ({ supabaseAdmin: { from: mockFrom, schema: jest.fn() } }));

const mockWarn = jest.fn();
jest.mock('../_lib/secure-logger', () => ({
  createSecureLogger: () => ({ info: jest.fn(), warn: mockWarn, error: jest.fn() }),
}));

const { canKeep, isPreview } = require('../_lib/preview-owner');
const EXAMPLES = require('../../../scripts/_lib/preview-examples.json');

const LEAD_ID = '11111111-2222-3333-4444-555555555555';
const LEAD_PHONE = '+5511987654321';
const ALLOWED = { allowed: true };
const NEED_PHONE = { allowed: false, reason: 'lead_phone_required' };
const NO_MOBILE = { allowed: false, reason: 'lead_without_mobile' };

const selfMade = (extra = {}) => ({
  scraped_data: { name: 'Mocotó' },
  email: 'dono@mocoto.com.br',
  demo_contact_email: null,
  demo_test_phone: null,
  demo_test_phone_verified_at: null,
  ...extra,
});
const preview = (extra = {}) => selfMade({
  scraped_data: { name: 'Mocotó', prospect_lead_id: LEAD_ID },
  email: 'previa+11111111@seatable.one',
  demo_contact_email: 'previa+11111111@seatable.one',
  ...extra,
});
const verified = (phone) => ({ demo_test_phone: phone, demo_test_phone_verified_at: '2026-12-22T10:00:00Z' });
const leadHas = (whatsapp_phone) => mockMaybeSingle.mockResolvedValue({ data: { whatsapp_phone }, error: null });

beforeEach(() => {
  jest.clearAllMocks();
  leadHas(LEAD_PHONE);
});

// The SQL side of the same examples runs in scripts/prova-promocao.cjs.
test.each(EXAMPLES.map(({ name, preview: expected, row }) => [name, expected, row]))('is it a preview? %s: %p', (_name, expected, row) => {
  expect(isPreview({ scraped_data: null, email: 'dono@mocoto.com.br', demo_contact_email: null, ...row })).toBe(expected);
});

test('self-made: allowed, without reading any lead', async () => {
  expect(await canKeep(selfMade())).toEqual(ALLOWED);
  expect(await canKeep(selfMade({ scraped_data: null }))).toEqual(ALLOWED);
  expect(mockFrom).not.toHaveBeenCalled();
});

test.each([
  ['same number', LEAD_PHONE],
  ['without the ninth digit, as Meta may send it', '+551187654321'],
  ['typed without the plus sign', '5511987654321'],
])('preview + verified lead phone (%s): allowed', async (_label, phone) => {
  expect(await canKeep(preview(verified(phone)))).toEqual(ALLOWED);
  expect(mockFrom).toHaveBeenCalledWith('prospect_leads');
  expect(mockSelect).toHaveBeenCalledWith('whatsapp_phone');
  expect(mockEq).toHaveBeenCalledWith('id', LEAD_ID);
});

test('preview + lead phone stored without the ninth digit: allowed', async () => {
  leadHas('+551187654321');
  expect(await canKeep(preview(verified(LEAD_PHONE)))).toEqual(ALLOWED);
});

test('preview + lead phone typed but not verified: lead_phone_required', async () => {
  expect(await canKeep(preview({ demo_test_phone: LEAD_PHONE }))).toEqual(NEED_PHONE);
});

test.each([
  ['another number', '+5511911112222'],
  ['same last 8 digits, other area code', '+5521987654321'],
])('preview + another verified phone (%s): lead_phone_required', async (_label, phone) => {
  expect(await canKeep(preview(verified(phone)))).toEqual(NEED_PHONE);
});

test('lead missing or without whatsapp_phone: lead_without_mobile, verified or not', async () => {
  mockMaybeSingle.mockResolvedValue({ data: null, error: null });
  expect(await canKeep(preview(verified(LEAD_PHONE)))).toEqual(NO_MOBILE);
  leadHas(null);
  expect(await canKeep(preview(verified(LEAD_PHONE)))).toEqual(NO_MOBILE);
  expect(await canKeep(preview())).toEqual(NO_MOBILE);
});

test.each([
  ['email', { email: 'previa+11111111@seatable.one' }],
  ['demo_contact_email, after attach-contact changed email', { demo_contact_email: 'Previa+11111111@Seatable.one' }],
])('e-mail mark in %s without a lead id: lead_without_mobile', async (_label, extra) => {
  expect(await canKeep(selfMade({ ...extra, ...verified(LEAD_PHONE) }))).toEqual(NO_MOBILE);
  expect(mockFrom).not.toHaveBeenCalled();
});

test('lead id mark alone, after both e-mails were replaced, is still a preview', async () => {
  expect(await canKeep(preview({ email: 'x@y.com', demo_contact_email: 'x@y.com' }))).toEqual(NEED_PHONE);
});

// whatsapp_phone also holds landlines. samePhone drops the ninth digit, so the
// mobile (11) 9 3333-4444 would equal the landline (11) 3333-4444.
test.each([
  ['with the colliding verified mobile', verified('+5511933334444')],
  ['with no verified phone', {}],
])('landline lead %s: lead_without_mobile', async (_label, extra) => {
  leadHas('+551133334444');
  expect(await canKeep(preview(extra))).toEqual(NO_MOBILE);
});

// The other side of the same collision: a mobile whose eight digits start with
// 2 to 5 after the 9, and the landline that shares them.
test.each(['2', '3', '4', '5'])('lead mobile 9%s…: the verified landline is refused, the full mobile is allowed', async (first) => {
  leadHas(`+55119${first}3334444`);
  expect(await canKeep(preview(verified(`+5511${first}3334444`)))).toEqual(NEED_PHONE);
  expect(await canKeep(preview(verified(`+55119${first}3334444`)))).toEqual(ALLOWED);
});

test.each(['+551163334444', '+551193334444'])('old-form mobile %s + the same line with the ninth digit: allowed', async (old) => {
  leadHas(old);
  const withNinth = `${old.slice(0, 5)}9${old.slice(5)}`;
  expect(await canKeep(preview(verified(withNinth)))).toEqual(ALLOWED);
});

test.each([
  ['without the country code', '11987654321'],
  ['of another country', '+34612345678'],
  ['eight digits starting with 5', '+551153334444'],
  ['nine digits not starting with 9', '+5511833334444'],
])('lead number %s: lead_without_mobile', async (_label, phone) => {
  leadHas(phone);
  expect(await canKeep(preview(verified(phone)))).toEqual(NO_MOBILE);
});

test.each([
  ['a string', 'prospect_lead_id'],
  ['a number', 7],
  ['an array', []],
])('scraped_data that is %s: refused', async (_label, scraped_data) => {
  expect(await canKeep(selfMade({ scraped_data }))).toEqual(NEED_PHONE);
  expect(mockFrom).not.toHaveBeenCalled();
});

test('database error: refused, never allowed, and no personal data in the log', async () => {
  mockMaybeSingle.mockResolvedValue({ data: null, error: { message: `bad ${LEAD_ID} ${LEAD_PHONE}` } });
  expect(await canKeep(preview(verified(LEAD_PHONE)))).toEqual(NEED_PHONE);
  mockMaybeSingle.mockRejectedValue(new Error(`boom ${LEAD_PHONE}`));
  expect(await canKeep(preview(verified(LEAD_PHONE)))).toEqual(NEED_PHONE);
  expect(mockWarn).toHaveBeenCalledTimes(2);
  expect(JSON.stringify(mockWarn.mock.calls)).not.toMatch(/11111111|987654321/);
});

test.each([
  'scraped_data', 'email', 'demo_contact_email', 'demo_test_phone', 'demo_test_phone_verified_at',
])('a row read without the column %s is refused', async (column) => {
  const row = selfMade();
  delete row[column];
  expect(await canKeep(row)).toEqual(NEED_PHONE);
});

test('no row: refused', async () => {
  expect(await canKeep(null)).toEqual(NEED_PHONE);
});
