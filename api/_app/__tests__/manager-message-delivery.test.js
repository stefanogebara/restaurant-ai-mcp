// Tabela falsa em memória com o mínimo do cliente do Supabase: insert, e update
// condicional (.eq/.in) que devolve as linhas mudadas, como o Postgres faz.
let mockRows;
let mockConfig;
let mockUser;
let mockDbDown;
const mockEmail = jest.fn();
const mockTemplate = jest.fn();
const mockGetUser = jest.fn(async () => ({ data: { user: mockUser }, error: null }));

function mockTable() {
  const filters = [];
  let patch = null;
  let inserted = null;
  const run = () => {
    if (mockDbDown) return { data: null, error: { message: 'db down' } };
    if (inserted) { mockRows.push(inserted); return { data: { id: inserted.id }, error: null }; }
    const hit = mockRows.filter(r => filters.every(f => f(r)));
    hit.forEach(r => Object.assign(r, patch));
    return { data: hit.map(r => ({ ...r })), error: null };
  };
  const q = {
    insert: (row) => { inserted = { id: `00000000-0000-4000-8000-00000000000${mockRows.length + 1}`, status: 'requested', email_status: 'none', error_code: null, ...row }; return q; },
    update: (p) => { patch = p; return q; },
    eq: (c, v) => { filters.push(r => r[c] === v); return q; },
    lt: (c, v) => { filters.push(r => r[c] != null && r[c] < v); return q; },
    not: (c, _op, v) => { filters.push(r => r[c] !== v); return q; },
    is: (c, v) => { filters.push(r => r[c] === v); return q; },
    in: (c, vs) => { filters.push(r => vs.includes(r[c])); return q; },
    select: () => q,
    single: async () => run(),
    then: (ok, bad) => Promise.resolve(run()).then(ok, bad),
  };
  return q;
}
jest.mock('../_lib/supabase', () => ({
  supabaseAdmin: {
    from: () => mockTable(),
    schema: () => ({ from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: mockConfig, error: null }) }) }) }) }),
    auth: { admin: { getUserById: (...a) => mockGetUser(...a) } },
  },
}));
jest.mock('../_lib/email', () => ({ sendManagerFallbackEmail: (...a) => mockEmail(...a) }));
jest.mock('../_lib/whatsapp-sender', () => ({ sendTemplateMessage: (...a) => mockTemplate(...a) }));
jest.mock('../_lib/secure-logger', () => ({ createSecureLogger: () => ({ error: jest.fn(), info: jest.fn(), warn: jest.fn() }) }));

const { deliverToManager, applyManagerReceipt, applyManagerEmailFailure } = require('../_services/managerMessageDelivery');

const accepted = jest.fn(async () => ({ success: true, messageId: 'wamid.1' }));
const deliver = (send = accepted) => deliverToManager({ restaurantId: 'r1', kind: 'end_of_day', body: 'Resumo', send });
const windowClosed = (over = {}) => ({ id: 'wamid.1', status: 'failed', errors: [{ code: 131047, title: 'Re-engagement message' }], ...over });

beforeEach(() => {
  jest.clearAllMocks();
  mockRows = [];
  mockDbDown = false;
  mockEmail.mockResolvedValue(true);
  mockTemplate.mockResolvedValue({ success: false, error: 'no template', errorCode: 132001 });
  mockConfig = { user_id: 'u1', restaurant_name: 'Cantina', agent_language: 'pt-BR', notification_preferences: { briefing_email: 'dono@exemplo.com' } };
  mockUser = null;
});

test('accepted by Meta: tracked, no e-mail', async () => {
  const r = await deliver();
  expect(r).toMatchObject({ success: true, emailed: false });
  expect(accepted).toHaveBeenCalledWith({ callbackData: `manager:${mockRows[0].id}` });
  expect(mockRows[0]).toMatchObject({ status: 'accepted', provider_message_id: 'wamid.1' });
  expect(mockEmail).not.toHaveBeenCalled();
});

test('accepted and then not delivered: the briefing goes by e-mail, once', async () => {
  await deliver();
  const receipt = windowClosed({ biz_opaque_callback_data: `manager:${mockRows[0].id}` });
  await applyManagerReceipt(receipt);
  await applyManagerReceipt(receipt);
  expect(mockEmail).toHaveBeenCalledTimes(1);
  expect(mockEmail).toHaveBeenCalledWith(expect.objectContaining({ to: 'dono@exemplo.com', body: 'Resumo', kind: 'end_of_day', windowClosed: true }));
  expect(mockRows[0]).toMatchObject({ status: 'failed', error_code: 131047, email_status: 'sent', body: null });
});

test('receipt without our label is found by the message id', async () => {
  await deliver();
  await applyManagerReceipt(windowClosed());
  expect(mockEmail).toHaveBeenCalledTimes(1);
});

test('failure that arrives before the send call returns is not undone', async () => {
  await deliver(async ({ callbackData }) => {
    await applyManagerReceipt(windowClosed({ biz_opaque_callback_data: callbackData }));
    return { success: true, messageId: 'wamid.1' };
  });
  expect(mockRows[0].status).toBe('failed');
  expect(mockEmail).toHaveBeenCalledTimes(1);
});

test('refused at once: e-mail immediately', async () => {
  const r = await deliver(async () => ({ success: false, error: 'bad token', code: 190 }));
  expect(r).toMatchObject({ success: false, emailed: true });
  expect(mockEmail).toHaveBeenCalledWith(expect.objectContaining({ windowClosed: false }));
});

test('delivered: the text with guest names is erased', async () => {
  await deliver();
  await applyManagerReceipt({ id: 'wamid.1', status: 'delivered' });
  expect(mockRows[0]).toMatchObject({ status: 'delivered', body: null });
});

test('a password login is never used as an address, because nobody proved it', async () => {
  mockConfig.notification_preferences = {};
  mockUser = { email: 'cantina@seatable.io', identities: [{ provider: 'email', identity_data: { email: 'cantina@seatable.io' } }] };
  await deliver(async () => ({ success: false, error: 'x' }));
  expect(mockEmail).not.toHaveBeenCalled();
  expect(mockRows[0]).toMatchObject({ email_status: 'no_address', body: null });
});

test('a Google login is used when no address was chosen', async () => {
  mockConfig.notification_preferences = {};
  mockUser = { identities: [{ provider: 'google', identity_data: { email: 'dona@gmail.com' } }] };
  await deliver(async () => ({ success: false, error: 'x' }));
  expect(mockEmail).toHaveBeenCalledWith(expect.objectContaining({ to: 'dona@gmail.com' }));
});

test('a text that got no receipt is erased after 7 days, and a newer one stays', async () => {
  const daysAgo = n => new Date(Date.now() - n * 86400000).toISOString();
  mockRows.push(
    { id: 'old', restaurant_id: 'r2', status: 'accepted', email_status: 'none', body: 'Maria, mesa 4', created_at: daysAgo(8) },
    { id: 'new', restaurant_id: 'r2', status: 'accepted', email_status: 'none', body: 'Ana, mesa 2', created_at: daysAgo(6) },
  );
  await deliver();
  expect(mockRows[0].body).toBeNull();
  expect(mockRows[1].body).toBe('Ana, mesa 2');
  expect(mockRows[2]).toMatchObject({ status: 'accepted', body: 'Resumo' });
});

test('a failure that arrives after the text was erased sends no empty e-mail', async () => {
  await deliver();
  mockRows[0].body = null;
  await applyManagerReceipt(windowClosed());
  expect(mockEmail).not.toHaveBeenCalled();
  expect(mockRows[0]).toMatchObject({ status: 'failed', email_status: 'failed' });
});

test('no tracking table: the message still goes out', async () => {
  mockDbDown = true;
  const r = await deliver();
  expect(r.success).toBe(true);
  expect(accepted).toHaveBeenCalledWith({});
});

test('receipts of other messages do not touch the database or block the webhook', async () => {
  mockDbDown = true;
  await expect(applyManagerReceipt(windowClosed({ biz_opaque_callback_data: 'reservation:abc' }))).resolves.toBeUndefined();
  await expect(applyManagerReceipt(windowClosed())).resolves.toBeUndefined();
});

test('database down on our own receipt asks Meta to retry', async () => {
  mockDbDown = true;
  await expect(applyManagerReceipt(windowClosed({ biz_opaque_callback_data: 'manager:00000000-0000-4000-8000-000000000001' }))).rejects.toThrow('db down');
});

describe('Resend accepted the e-mail and later says it did not arrive', () => {
  const refused = async () => ({ success: false, error: 'x' });
  const bounced = (id, type = 'email.bounced') => applyManagerEmailFailure({ type, data: { tags: { manager_message: id } } });

  test('the e-mail carries the id of its row', async () => {
    await deliver(refused);
    expect(mockEmail).toHaveBeenCalledWith(expect.objectContaining({ messageId: mockRows[0].id }));
  });

  test.each(['email.bounced', 'email.suppressed', 'email.failed'])('%s: the row says failed, not sent', async (type) => {
    await deliver(refused);
    expect(mockRows[0].email_status).toBe('sent');
    expect(await bounced(mockRows[0].id, type)).toBe(true);
    expect(mockRows[0].email_status).toBe('failed');
  });

  test('a failure that arrives before we save "sent" is not undone, and the text is erased', async () => {
    mockEmail.mockImplementation(async ({ messageId }) => { await bounced(messageId); return true; });
    await deliver(refused);
    expect(mockRows[0]).toMatchObject({ email_status: 'failed', body: null });
  });

  test('a repeated WhatsApp receipt does not e-mail the dead address again', async () => {
    await deliver();
    await applyManagerReceipt(windowClosed());
    await bounced(mockRows[0].id);
    await applyManagerReceipt(windowClosed());
    expect(mockEmail).toHaveBeenCalledTimes(1);
    expect(mockRows[0].email_status).toBe('failed');
  });

  test.each([
    ['another event', { type: 'email.delivered', data: { tags: { manager_message: '00000000-0000-4000-8000-000000000001' } } }],
    ['an e-mail without our label', { type: 'email.bounced', data: { to: ['x@twinme.me'] } }],
    ['a label that is not an id', { type: 'email.bounced', data: { tags: { manager_message: 'x' } } }],
    ['no body', undefined],
  ])('%s does not touch the database', async (_n, event) => {
    mockDbDown = true;
    await expect(applyManagerEmailFailure(event)).resolves.toBe(false);
  });

  test('database down asks Resend to retry', async () => {
    mockDbDown = true;
    await expect(bounced('00000000-0000-4000-8000-000000000001')).rejects.toThrow('db down');
  });
});

describe('the 24-hour window is closed: the same text goes inside an approved template', () => {
  const first = () => windowClosed({ recipient_id: '5511', biz_opaque_callback_data: `manager:${mockRows[0].id}` });
  const ofTemplate = (over) => ({ id: 'wamid.2', biz_opaque_callback_data: `manager:${mockRows[0].id}:template`, ...over });
  beforeEach(() => mockTemplate.mockResolvedValue({ success: true, messageId: 'wamid.2' }));

  test('sent once to the same person, with no e-mail, even if the receipt repeats', async () => {
    await deliver();
    await applyManagerReceipt(first());
    await applyManagerReceipt(first());
    expect(mockTemplate).toHaveBeenCalledTimes(1);
    expect(mockTemplate).toHaveBeenCalledWith('5511', 'analytics_report', 'pt_BR', ['Resumo'], { callbackData: `manager:${mockRows[0].id}:template` });
    expect(mockEmail).not.toHaveBeenCalled();
    expect(mockRows[0]).toMatchObject({ status: 'requested', provider_message_id: 'wamid.2', body: 'Resumo' });
  });

  test('template delivered: the row says delivered and the text is erased', async () => {
    await deliver();
    await applyManagerReceipt(first());
    await applyManagerReceipt(ofTemplate({ status: 'delivered' }));
    expect(mockRows[0]).toMatchObject({ status: 'delivered', error_code: 131047, body: null });
    expect(mockEmail).not.toHaveBeenCalled();
  });

  test.each([131047, 131049])('template not delivered (%i): e-mail, and no second template', async (code) => {
    await deliver();
    await applyManagerReceipt(first());
    await applyManagerReceipt(ofTemplate({ status: 'failed', errors: [{ code }] }));
    expect(mockTemplate).toHaveBeenCalledTimes(1);
    expect(mockEmail).toHaveBeenCalledTimes(1);
    expect(mockRows[0]).toMatchObject({ status: 'failed', email_status: 'sent' });
  });

  test('receipts without our label work the same way', async () => {
    await deliver();
    await applyManagerReceipt(windowClosed({ recipient_id: '5511' }));
    await applyManagerReceipt({ id: 'wamid.2', status: 'failed', errors: [{ code: 131047 }] });
    expect(mockTemplate).toHaveBeenCalledTimes(1);
    expect(mockEmail).toHaveBeenCalledTimes(1);
  });

  test('a receipt that arrives before the first send returns still leads to one template', async () => {
    await deliver(async () => { await applyManagerReceipt(first()); return { success: true, messageId: 'wamid.1' }; });
    expect(mockTemplate).toHaveBeenCalledTimes(1);
    await applyManagerReceipt(ofTemplate({ status: 'delivered' }));
    expect(mockRows[0].status).toBe('delivered');
  });

  test.each(['es', 'en'])('a restaurant in %s gets the e-mail, not Portuguese', async (language) => {
    mockConfig.agent_language = language;
    await deliver();
    await applyManagerReceipt(first());
    expect(mockTemplate).not.toHaveBeenCalled();
    expect(mockEmail).toHaveBeenCalledTimes(1);
  });

  test('database down right after the template is refused: the repeated receipt still sends the e-mail', async () => {
    mockTemplate.mockImplementation(async () => { mockDbDown = true; return { success: false, errorCode: 132015 }; });
    await deliver();
    await expect(applyManagerReceipt(first())).rejects.toThrow('db down');
    mockDbDown = false;
    await applyManagerReceipt(first());
    expect(mockTemplate).toHaveBeenCalledTimes(1);
    expect(mockEmail).toHaveBeenCalledTimes(1);
  });

  test('another failure does not use the template', async () => {
    await deliver();
    await applyManagerReceipt({ ...first(), errors: [{ code: 131026 }] });
    expect(mockTemplate).not.toHaveBeenCalled();
    expect(mockEmail).toHaveBeenCalledTimes(1);
  });

  const long = 'palavra '.repeat(200).trim();
  const deliverLong = () => deliverToManager({ restaurantId: 'r1', kind: 'end_of_day', body: long, send: accepted });

  test('a long text is shortened only after Meta refuses the whole one', async () => {
    mockTemplate.mockResolvedValueOnce({ success: false, errorCode: 100 });
    await deliverLong();
    await applyManagerReceipt(first());
    expect(mockTemplate.mock.calls.map(c => c[3][0].length)).toEqual([long.length, expect.any(Number)]);
    expect(mockTemplate.mock.calls[1][3][0].length).toBeLessThanOrEqual(900);
    expect(mockEmail).not.toHaveBeenCalled();
  });

  test('no answer from Meta may mean it arrived, so the template is not repeated', async () => {
    mockTemplate.mockResolvedValue({ success: false, ambiguo: true, error: 'timeout' });
    await deliverLong();
    await applyManagerReceipt(first());
    expect(mockTemplate).toHaveBeenCalledTimes(1);
    expect(mockEmail).toHaveBeenCalledTimes(1);
  });
});
