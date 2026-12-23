/**
 * O que chega em hello@seatable.one é reencaminhado para HELLO_FORWARD_TO.
 * O corpo do webhook não é confiável: só o id é usado, e a mensagem é lida
 * de volta na Resend antes de qualquer envio.
 */
const mockSend = jest.fn();
jest.mock('resend', () => ({ Resend: jest.fn(() => ({ emails: { send: mockSend } })) }));
jest.mock('../_lib/rate-limit', () => ({ checkAndApplyRateLimit: jest.fn(async () => false) }));
const mockFalha = jest.fn();
jest.mock('../_services/managerMessageDelivery', () => ({
  EMAIL_FAILURES: ['email.bounced', 'email.suppressed', 'email.failed'],
  applyManagerEmailFailure: (...a) => mockFalha(...a),
}));

const { checkAndApplyRateLimit } = require('../_lib/rate-limit');
const handler = require('../resend-inbound');

const ID = '37e4414c-5e25-4dbc-a071-43552a4bd53b';
const EMAIL = {
  id: ID, to: ['hello@seatable.one'], cc: [], from: 'Ana <ana@exemplo.com>', reply_to: [],
  subject: 'Quero conhecer', html: '<p>Oi</p>', text: 'Oi', attachments: [],
  authentication: { dmarc: 'pass' },
};

let respostas;
const env = { ...process.env };

function chamar(body, method = 'POST') {
  const res = { statusCode: 200, setHeader: jest.fn(), status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; return this; } };
  return handler({ method, body, headers: {} }, res).then(() => res);
}
const evento = (id = ID, campos = { to: ['hello@seatable.one'] }) => ({ type: 'email.received', data: { email_id: id, ...campos } });

beforeEach(() => {
  jest.clearAllMocks();
  mockFalha.mockResolvedValue(false);
  process.env.RESEND_API_KEY = 're_envio';
  process.env.RESEND_INBOUND_API_KEY = 're_leitura';
  process.env.HELLO_FORWARD_TO = 'dono@exemplo.com';
  respostas = { email: { status: 200, body: EMAIL }, anexos: { status: 200, body: { data: [] } } };
  mockSend.mockResolvedValue({ data: { id: 'x' }, error: null });
  global.fetch = jest.fn(async (url) => {
    const r = String(url).includes('/attachments') ? respostas.anexos : respostas.email;
    return { ok: r.status < 300, status: r.status, json: async () => r.body };
  });
});
afterAll(() => { process.env = env; });

test('reencaminha hello@ e a resposta volta para quem escreveu', async () => {
  const res = await chamar(evento());
  expect(res.statusCode).toBe(200);
  expect(global.fetch.mock.calls[0][0]).toContain(`/emails/receiving/${ID}`);
  expect(global.fetch.mock.calls[0][1].headers.Authorization).toBe('Bearer re_leitura');
  const [msg, opts] = mockSend.mock.calls[0];
  expect(msg).toMatchObject({
    from: 'Ana via Seatable <hello@seatable.one>', to: 'dono@exemplo.com',
    replyTo: ['Ana <ana@exemplo.com>'], subject: 'Quero conhecer', html: '<p>Oi</p>', text: 'Oi',
  });
  expect(opts).toEqual({ idempotencyKey: `hello-forward/${ID}` });
});

test('usa o conteúdo lido na Resend, nunca o do webhook', async () => {
  await chamar({ type: 'email.received', data: { email_id: ID, subject: 'FORJADO', to: ['hello@seatable.one'] } });
  expect(mockSend.mock.calls[0][0].subject).toBe('Quero conhecer');
});

test('id que a Resend não conhece não envia nada', async () => {
  respostas.email = { status: 404, body: {} };
  const res = await chamar(evento());
  expect(res.statusCode).toBe(200);
  expect(mockSend).not.toHaveBeenCalled();
});

test.each([['id fora do formato', evento('../domains')], ['outro evento', { type: 'email.sent', data: { email_id: ID } }], ['sem corpo', undefined]])(
  '%s é ignorado sem consultar a Resend', async (_n, body) => {
    const res = await chamar(body);
    expect(res.statusCode).toBe(200);
    expect(global.fetch).not.toHaveBeenCalled();
  });

// A conta da Resend é dividida com o TwinMe: este webhook também é avisado do
// e-mail de lá, que não pode nem ser aberto aqui.
test.each(['r-abc@in.twinme.me', 'info@seatable.one'])('mensagem para %s nem chega a ser lida', async (to) => {
  const res = await chamar(evento(ID, { to: [to] }));
  expect(res.statusCode).toBe(200);
  expect(global.fetch).not.toHaveBeenCalled();
});

test('webhook que mente sobre o destinatário não reencaminha', async () => {
  respostas.email.body = { ...EMAIL, to: ['r-abc@in.twinme.me'] };
  await chamar(evento());
  expect(mockSend).not.toHaveBeenCalled();
});

test.each([['cópia', { to: ['x@y.com'], cc: ['Seatable <Hello@Seatable.one>'] }], ['cópia oculta', { to: ['x@y.com'], received_for: ['hello@seatable.one'] }]])(
  'hello@ em %s também é reencaminhado', async (_n, campos) => {
    respostas.email.body = { ...EMAIL, ...campos };
    await chamar(evento(ID, campos));
    expect(mockSend).toHaveBeenCalledTimes(1);
  });

test('leva os anexos, inclusive a imagem no corpo', async () => {
  respostas.email.body = { ...EMAIL, attachments: [{ id: 'a' }] };
  respostas.anexos.body = { data: [{ filename: 'logo.png', content_type: 'image/png', content_id: 'img1', download_url: 'https://cdn/x' }] };
  await chamar(evento());
  expect(mockSend.mock.calls[0][0].attachments).toEqual([{ filename: 'logo.png', path: 'https://cdn/x', contentType: 'image/png', contentId: 'img1' }]);
});

test('remetente que falha na verificação chega marcado', async () => {
  respostas.email.body = { ...EMAIL, authentication: { dmarc: 'fail' } };
  await chamar(evento());
  expect(mockSend.mock.calls[0][0].subject).toBe('[remetente não verificado] Quero conhecer');
});

test('nome do remetente não injeta outro endereço', async () => {
  respostas.email.body = { ...EMAIL, from: '"Mal, <x@y.com>\r\nBcc: z" <ana@exemplo.com>' };
  await chamar(evento());
  expect(mockSend.mock.calls[0][0].from).toMatch(/^[^<>,"\r\n]* via Seatable <hello@seatable\.one>$/);
});

test.each([
  ['a leitura falha', () => { respostas.email = { status: 401, body: {} }; }],
  ['os anexos falham', () => { respostas.email.body = { ...EMAIL, attachments: [{ id: 'a' }] }; respostas.anexos.status = 500; }],
  ['o envio é recusado', () => { mockSend.mockResolvedValue({ data: null, error: { message: 'cota' } }); }],
  ['a rede cai', () => { global.fetch = jest.fn(async () => { throw new Error('rede'); }); }],
])('devolve 500 quando %s, para a Resend tentar de novo', async (_n, quebrar) => {
  quebrar();
  expect((await chamar(evento())).statusCode).toBe(500);
});

test.each(['RESEND_API_KEY', 'RESEND_INBOUND_API_KEY', 'HELLO_FORWARD_TO'])('sem %s devolve 503', async (nome) => {
  delete process.env[nome];
  expect((await chamar(evento())).statusCode).toBe(503);
});

test('destino dentro do próprio domínio é recusado, para não girar em círculo', async () => {
  process.env.HELLO_FORWARD_TO = 'hello@seatable.one';
  expect((await chamar(evento())).statusCode).toBe(503);
  expect(mockSend).not.toHaveBeenCalled();
});

test('GET é 405 e o limite por IP vale', async () => {
  expect((await chamar(undefined, 'GET')).statusCode).toBe(405);
  checkAndApplyRateLimit.mockResolvedValueOnce(true);
  await chamar(evento());
  expect(global.fetch).not.toHaveBeenCalled();
});

describe('e-mail nosso que a Resend não entregou', () => {
  const falha = { type: 'email.suppressed', data: { email_id: ID, tags: { manager_message: ID } } };

  test('vai para o registro do gerente, mesmo sem a configuração de hello@', async () => {
    delete process.env.HELLO_FORWARD_TO;
    mockFalha.mockResolvedValue(true);
    const res = await chamar(falha);
    expect(mockFalha).toHaveBeenCalledWith(falha);
    expect(res).toMatchObject({ statusCode: 200, body: { recorded: true } });
    expect(global.fetch).not.toHaveBeenCalled();
  });

  test('de outro app da conta é ignorado', async () => {
    expect(await chamar({ type: 'email.bounced', data: {} })).toMatchObject({ statusCode: 200, body: { recorded: false } });
  });

  test('banco fora devolve 500, para a Resend tentar de novo', async () => {
    mockFalha.mockRejectedValue(new Error('db down'));
    expect((await chamar(falha)).statusCode).toBe(500);
  });
});
