'use strict';

/** The sales chat of a test restaurant closes on day 7, like the other chats of the test. */

const mockRow = { value: null };
jest.mock('../_lib/supabase', () => {
  const query = { select: () => query, eq: () => query, maybeSingle: async () => ({ data: mockRow.value, error: null }) };
  return { supabaseAdmin: { schema: () => ({ from: () => query }) } };
});
jest.mock('../_lib/secure-logger', () => ({ createSecureLogger: () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn() }) }));
jest.mock('../_lib/cors', () => ({ setInternalCors: jest.fn(), handlePreflight: () => false }));
jest.mock('../_lib/rate-limit', () => ({ checkAndApplyRateLimit: jest.fn(async () => false) }));
const mockAI = jest.fn(() => { throw new Error('no AI in this test'); });
jest.mock('../_lib/ai-client', () => ({ getAI: (...a) => mockAI(...a) }));

const handler = require('../demo-conversation');
const call = async (body) => {
  const res = { statusCode: null, body: null, chunks: [] };
  Object.assign(res, {
    setHeader: () => res, status: (code) => { res.statusCode = code; return res; }, json: (data) => { res.body = data; return res; },
    writeHead: (code) => { res.statusCode = code; res.headersSent = true; return res; }, write: (chunk) => { res.chunks.push(chunk); return true; }, end: () => res,
  });
  await handler({ method: 'POST', headers: {}, body: { message: 'oi', ...body } }, res);
  return res;
};
const row = (demo_expires_at) => ({ id: 'demo-1', restaurant_name: 'Demo', demo_expires_at });
beforeEach(() => { jest.clearAllMocks(); });

test.each([['expired', '2026-01-01T00:00:00Z'], ['without a date', null]])('a test %s: 404 and no AI', async (_name, date) => {
  mockRow.value = row(date);
  for (const body of [{ demo_token: 'tok' }, { restaurant_id: 'demo-1' }]) {
    const res = await call(body);
    expect(res.statusCode).toBe(404);
    expect(res.body).toMatchObject({ code: 'demo_expired' });
  }
  expect(mockAI).not.toHaveBeenCalled();
});

test('a conversation that began before the end closes with the test', async () => {
  mockRow.value = row(new Date(Date.now() + 60000).toISOString());
  const first = await call({ demo_token: 'tok' });
  expect(first.statusCode).toBe(200);
  const session_id = JSON.parse(first.chunks[0].slice(6)).session_id;
  mockAI.mockClear();
  jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 120000);
  const next = await call({ session_id });
  Date.now.mockRestore();
  expect(next.statusCode).toBe(404);
  expect(mockAI).not.toHaveBeenCalled();
});
