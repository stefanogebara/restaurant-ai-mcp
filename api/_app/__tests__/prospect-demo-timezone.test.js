'use strict';

// The prospecting preview created its restaurant without a timezone, so the
// row took the column default 'UTC' and every booking rule on the preview ran
// 3 hours off for a São Paulo restaurant. Since 2026-11-12 the column has no
// default: every creation path must send the zone explicitly.

const mockLogs = [];
jest.mock('../_lib/secure-logger', () => {
  const log = (...args) => { mockLogs.push(args); };
  return { createSecureLogger: () => ({ info: log, warn: log, error: log, debug: log }) };
});

let mockLead;
const mockInsert = jest.fn(async () => ({ data: { id: 'previa-1' }, error: null }));
const mockTables = jest.fn(async () => ({ error: null }));
jest.mock('../_lib/supabase', () => ({
  supabaseAdmin: {
    from: jest.fn((name) => {
      if (name === 'tables') return { insert: (...a) => mockTables(...a) };
      const chain = { select: () => chain, eq: () => chain, maybeSingle: async () => ({ data: mockLead, error: null }) };
      return chain;
    }),
    schema: jest.fn(() => ({ from: () => ({ insert: (...a) => ({ select: () => ({ single: () => mockInsert(...a) }) }) }) })),
  },
}));

const originalProduct = process.env.PROSPECTING_PRODUCT;
beforeAll(() => { process.env.PROSPECTING_PRODUCT = 'seatable'; });
afterAll(() => {
  if (originalProduct === undefined) delete process.env.PROSPECTING_PRODUCT; else process.env.PROSPECTING_PRODUCT = originalProduct;
});
beforeEach(() => {
  mockInsert.mockClear();
  mockTables.mockClear();
  mockLogs.length = 0;
  global.fetch = jest.fn(async () => ({ ok: false, status: 404, json: async () => ({}) }));
});
afterEach(() => { delete global.fetch; });

const { criarPreviaDemo } = require('../_lib/prospecting/prospect-demo');

test.each([
  ['São Paulo', 'America/Sao_Paulo'],
  ['', 'America/Sao_Paulo'],
  ['Manaus', 'America/Manaus'],
])('a preview for a restaurant in "%s" is created in %s, never UTC', async (city, zone) => {
  mockLead = { id: 'lead-1', name: 'Bar do Teste', city, sector: 'bar', phone: '+5511900000000' };
  const result = await criarPreviaDemo('lead-1');
  expect(result.ok).toBe(true);
  expect(mockInsert).toHaveBeenCalledTimes(1);
  expect(mockInsert.mock.calls[0][0].timezone).toBe(zone);
  expect(mockInsert.mock.calls[0][0].agent_language).toBe('pt');
});

describe('what else a preview needs', () => {
  beforeEach(() => { mockLead = { id: 'lead-1', name: 'Bar do Teste', city: 'São Paulo', sector: 'bar', phone: '+5511987654321' }; });

  test('the same tables as a self-made test, so a booking finds room', async () => {
    expect((await criarPreviaDemo('lead-1')).ok).toBe(true);
    expect(mockTables.mock.calls).toEqual([[require('../_lib/demo-seeds').buildFakeTables('previa-1')]]);
  });

  test.each([['refused', async () => ({ error: { message: 'down' } })], ['thrown', async () => { throw new Error('down'); }]])(
    'the tables are not saved (%s): the link still works, and the log says so', async (_name, insert) => {
      mockTables.mockImplementationOnce(insert);
      expect(await criarPreviaDemo('lead-1')).toMatchObject({ ok: true, url: expect.stringContaining('/previa/') });
      expect(JSON.stringify(mockLogs)).toMatch(/mesas/);
    });

  test('the token opens the test: neither it nor the phone goes to the log', async () => {
    const { token } = await criarPreviaDemo('lead-1');
    expect(mockLogs.length).toBeGreaterThan(0);
    expect(JSON.stringify(mockLogs)).not.toContain(token);
    expect(JSON.stringify(mockLogs)).not.toContain(token.slice(0, 8));
    expect(JSON.stringify(mockLogs)).not.toContain('87654321');
  });
});
