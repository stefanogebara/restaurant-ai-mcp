const mockFrom = jest.fn();
const mockSchema = jest.fn();
const mockSend = jest.fn();
const mockDeliver = jest.fn();
const mockUpload = jest.fn();

jest.mock('../_lib/supabase', () => ({
  supabaseAdmin: {
    from: mockFrom, schema: mockSchema,
    storage: { from: () => ({
      upload: mockUpload,
      createSignedUrl: async () => ({ data: { signedUrl: 'https://example.com/signed.pdf' } }),
    }) },
  },
}));
jest.mock('../_lib/whatsapp-sender', () => ({ sendWhatsAppDocumentMessage: mockSend }));
jest.mock('../_services/managerMessageDelivery', () => ({ deliverToManager: mockDeliver }));
jest.mock('../_lib/secure-logger', () => ({
  createSecureLogger: () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn() }),
}));

const {
  resolveReportRange, buildReport, reportText, drawReport,
  sendWeeklyReportViaWhatsApp, deliverWeeklyReport,
} = require('../_services/pdfReportService');

const { PDFDocument } = require('pdf-lib');
const generateText = async (...args) => reportText(await buildReport(...args));

function query(data, error = null) {
  const result = { data, error };
  const builder = {
    select: jest.fn().mockReturnThis(), eq: jest.fn().mockReturnThis(),
    gte: jest.fn().mockReturnThis(), lte: jest.fn().mockReturnThis(),
    lt: jest.fn().mockReturnThis(), maybeSingle: jest.fn().mockResolvedValue(result),
    then: (resolve, reject) => Promise.resolve(result).then(resolve, reject),
  };
  return builder;
}

beforeEach(() => {
  jest.clearAllMocks();
  mockUpload.mockResolvedValue({ error: null });
  const config = query({ restaurant_name: 'Casa <Nova>', country: 'BR', timezone: 'America/Sao_Paulo' });
  mockSchema.mockReturnValue({ from: () => config });
  mockFrom.mockImplementation(table => {
    if (table === 'reservations') return query([
      { date: '2026-10-12', status: 'confirmed', party_size: 2 },
      { date: '2026-10-12', status: 'no_show', party_size: 4 },
    ]);
    if (table === 'service_records') return query([
      { seated_at: '2026-10-12T14:00:00Z', status: 'completed', party_size: 2, total_bill: 120 },
      { seated_at: '2026-10-12T01:00:00Z', status: 'completed', party_size: 3, total_bill: 300 },
    ]);
    throw new Error(`Unexpected table ${table}`);
  });
});

test('defaults to seven completed days in the restaurant time zone', () => {
  expect(resolveReportRange(undefined, 'America/Sao_Paulo', new Date('2026-10-12T01:00:00Z')))
    .toEqual({ start: '2026-10-04', end: '2026-10-10' });
});

test.each([
  { start_date: '2026-10-12', end_date: undefined },
  { start_date: '2026-02-30', end_date: '2026-03-02' },
  { start_date: '2026-10-13', end_date: '2026-10-12' },
  { start_date: '2026-01-01', end_date: '2026-10-12' },
])('rejects incomplete, impossible, inverted or oversized periods', range => {
  expect(() => resolveReportRange(range, 'UTC')).toThrow(RangeError);
});

test('renders only the chosen local-calendar period, and invents no rating', async () => {
  const text = await generateText('restaurant-1', 'pt-BR', {
    start_date: '2026-10-12', end_date: '2026-10-12',
  });
  expect(text).toContain('Casa <Nova>');
  expect(text).toContain('R$');
  expect(text).toContain('120,00');
  expect(text).toContain('Não compareceram');
  expect(text).not.toContain('300,00');
  expect(text).not.toContain('4.5');
});

test('does not invent zero revenue when completed services have no recorded bill', async () => {
  mockFrom.mockImplementation(table => table === 'reservations' ? query([]) : query([
    { seated_at: '2026-10-12T14:00:00Z', status: 'completed', party_size: 2, total_bill: null },
  ]));
  const text = await generateText('restaurant-1', 'pt-BR', {
    start_date: '2026-10-12', end_date: '2026-10-12',
  });
  expect(text).toContain('Sem contas registradas');
  expect(text).not.toContain('0,00');
});

test('does not mislabel an unsupported country as euros or reais', async () => {
  const config = query({ restaurant_name: 'New House', country: 'MX', timezone: 'UTC' });
  mockSchema.mockReturnValue({ from: () => config });
  const text = await generateText('restaurant-1', 'pt-BR', {
    start_date: '2026-10-12', end_date: '2026-10-12',
  });
  expect(text).toContain('moeda não confirmada');
  expect(text).not.toContain('R$');
});

test('does not infer currency from interface language when restaurant country is missing', async () => {
  mockSchema.mockReturnValue({ from: () => query({ restaurant_name: 'New House', timezone: 'UTC' }) });
  const text = await generateText('restaurant-1', 'pt-BR', {
    start_date: '2026-10-12', end_date: '2026-10-12',
  });
  expect(text).toContain('moeda não confirmada');
  expect(text).not.toContain('R$');
});

test('does not turn a failed reservations query into a zero-activity report', async () => {
  mockFrom.mockImplementation(table => table === 'reservations'
    ? query(null, { message: 'DB down' })
    : query([]));
  await expect(generateText('restaurant-1', 'en', {
    start_date: '2026-10-12', end_date: '2026-10-12',
  })).rejects.toThrow('Report data unavailable');
});

const RANGE = { start_date: '2026-10-12', end_date: '2026-10-12' };

test('draws a readable PDF even when the name has characters the fonts lack', async () => {
  mockSchema.mockReturnValue({ from: () => query({ restaurant_name: 'Açaí 🍇 da Praça 寿司', country: 'BR', timezone: 'UTC' }) });
  const pdf = await drawReport(await buildReport('restaurant-1', 'pt-BR', RANGE));
  expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
  const parsed = await PDFDocument.load(pdf);
  expect(parsed.getPageCount()).toBe(1);
  expect(parsed.getTitle()).toBe('Relatório do período — Açaí  da Praça ');
});

test('a 31-day report continues on a second page', async () => {
  const pdf = await drawReport(await buildReport('restaurant-1', 'es', { start_date: '2026-10-01', end_date: '2026-10-31' }));
  expect((await PDFDocument.load(pdf)).getPageCount()).toBe(2);
});

test('the scheduled report goes through tracked delivery with its numbers as text', async () => {
  mockSend.mockResolvedValue({ success: true, messageId: 'wamid.1' });
  mockDeliver.mockImplementation(({ send }) => send({ callbackData: 'manager:row' }));
  await expect(deliverWeeklyReport('restaurant-1', '+5511999000000', 'pt-BR', RANGE))
    .resolves.toMatchObject({ success: true, messageId: 'wamid.1' });
  const { kind, body } = mockDeliver.mock.calls[0][0];
  expect(kind).toBe('weekly_report');
  expect(body).toContain('• Pessoas atendidas: 2');
  expect(mockSend).toHaveBeenCalledWith('+5511999000000', 'https://example.com/signed.pdf',
    expect.any(String), 'seatable-report.pdf', { callbackData: 'manager:row' });
});

test('a failed PDF is reported to the delivery ladder, so the text can still go by e-mail', async () => {
  mockUpload.mockResolvedValue({ error: { message: 'storage down' } });
  mockDeliver.mockImplementation(({ send }) => send({}));
  await expect(deliverWeeklyReport('restaurant-1', '+5511999000000', 'pt-BR', RANGE))
    .resolves.toMatchObject({ success: false });
  expect(mockSend).not.toHaveBeenCalled();
});

test('unavailable data sends nothing at all', async () => {
  mockFrom.mockImplementation(() => query(null, { message: 'DB down' }));
  await expect(deliverWeeklyReport('restaurant-1', '+5511999000000')).resolves.toMatchObject({ success: false, emailed: false });
  expect(mockDeliver).not.toHaveBeenCalled();
});
