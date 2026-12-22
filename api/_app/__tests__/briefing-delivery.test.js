/**
 * O WhatsApp aceita o briefing (200 + msgId) e, segundos depois, avisa pelo
 * webhook que não entregou — é o que acontece fora da janela de 24h. Em
 * 21/12/2026 a nota de voz foi aceita às 23:00:33 e nunca chegou, sem rastro.
 * Contrato: o texto fica guardado antes do envio e vai por e-mail na falha.
 */
const ID = '11111111-2222-4333-8444-555555555555';

// Banco mínimo em memória: update/select com eq e in, o suficiente para que a
// reivindicação condicional (só um webhook manda o e-mail) seja exercitada.
var mockLinhas = [];
var mockConfig = null;
var mockErroBanco = null;
function mockTabela() {
  const filtros = [];
  let patch = null;
  const q = {
    update: (p) => { patch = p; return q; },
    select: () => q,
    eq: (c, v) => { filtros.push((l) => l[c] === v); return q; },
    lt: (c, v) => { filtros.push((l) => l[c] < v); return q; },
    in: (c, vs) => { filtros.push((l) => vs.includes(l[c])); return q; },
    executar: () => {
      if (mockErroBanco) return { data: null, error: mockErroBanco };
      const achadas = mockLinhas.filter((l) => filtros.every((f) => f(l)));
      if (patch) achadas.forEach((l) => Object.assign(l, patch));
      return { data: achadas[0] ? { ...achadas[0] } : null, error: null };
    },
    maybeSingle: async () => q.executar(),
    then: (ok, erro) => Promise.resolve(q.executar()).then(ok, erro),
  };
  return q;
}
var mockEmail = jest.fn();
var mockTexto = jest.fn();
var mockAudio = jest.fn();

jest.mock('../_lib/supabase', () => ({
  supabaseAdmin: {
    from: () => mockTabela(),
    schema: () => ({ from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: mockConfig, error: null }) }) }) }) }),
    storage: { from: () => ({
      upload: async () => ({ error: null }),
      createSignedUrl: async () => ({ data: { signedUrl: 'https://x/a.mp3' }, error: null }),
    }) },
  },
}));
jest.mock('../_lib/email', () => ({ sendBriefingEmail: (...a) => mockEmail(...a) }));
jest.mock('../_lib/whatsapp-sender', () => ({
  sendWhatsAppMessage: (...a) => mockTexto(...a),
  sendWhatsAppAudioMessage: (...a) => mockAudio(...a),
}));
jest.mock('../_lib/secure-logger', () => ({
  createSecureLogger: () => ({ error: jest.fn(), info: jest.fn(), warn: jest.fn() }),
}));

const { sendBriefing } = require('../_lib/briefing-sender');
const { applyBriefingReceipt } = require('../_services/briefingDelivery');

const recibo = (status, extra = {}) => ({
  id: 'wamid.1', status, biz_opaque_callback_data: `briefing:${ID}`, ...extra,
});
const falha24h = recibo('failed', { errors: [{ code: 131047, title: 'Re-engagement message' }] });

beforeEach(() => {
  jest.clearAllMocks();
  mockErroBanco = null;
  mockLinhas = [{
    id: ID, restaurant_id: 'r1', briefing_type: 'end_of_day',
    sent_date: new Date().toISOString().slice(0, 10), delivery_status: null, body: null,
  }];
  mockConfig = { restaurant_name: 'Cantina', email: 'dono@casa.com', agent_language: 'pt-BR', notification_preferences: {} };
  mockEmail.mockResolvedValue({ sent: true });
  mockTexto.mockResolvedValue({ success: true, messageId: 'wamid.t' });
  mockAudio.mockResolvedValue({ success: true, messageId: 'wamid.1' });
  global.fetch = jest.fn().mockResolvedValue({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) });
});

const enviar = (canal = 'voice_note') => sendBriefing('+34600000000', 'Noite boa.', canal, 'r1', 'end_of_day');

it('guarda o texto e manda o id do briefing junto da nota de voz', async () => {
  await enviar();
  expect(mockAudio).toHaveBeenCalledWith('+34600000000', 'https://x/a.mp3', { callbackData: `briefing:${ID}` });
  expect(mockLinhas[0]).toMatchObject({ body: 'Noite boa.', delivery_status: 'accepted', message_id: 'wamid.1' });
  expect(mockEmail).not.toHaveBeenCalled();
});

it('manda por e-mail quando o WhatsApp avisa que não entregou, e guarda o motivo', async () => {
  await enviar();
  await applyBriefingReceipt(falha24h);
  expect(mockEmail).toHaveBeenCalledWith(expect.objectContaining({
    to: 'dono@casa.com', text: 'Noite boa.', restaurantName: 'Cantina', briefingType: 'end_of_day', language: 'pt-BR',
  }));
  expect(mockLinhas[0]).toMatchObject({ delivery_status: 'failed', delivery_error_code: 131047, body: null });
  expect(mockLinhas[0].emailed_at).toBeTruthy();
});

it('o aviso de falha repetido não manda dois e-mails', async () => {
  await enviar();
  await Promise.all([applyBriefingReceipt(falha24h), applyBriefingReceipt(falha24h)]);
  expect(mockEmail).toHaveBeenCalledTimes(1);
});

it('a falha que chega antes de o envio terminar não é apagada pelo "aceito"', async () => {
  mockAudio.mockImplementation(async () => {
    await applyBriefingReceipt(falha24h);
    return { success: true, messageId: 'wamid.1' };
  });
  await enviar();
  expect(mockLinhas[0].delivery_status).toBe('failed');
  expect(mockEmail).toHaveBeenCalledTimes(1);
});

it('entregue: apaga o texto guardado e não manda e-mail', async () => {
  await enviar();
  await applyBriefingReceipt(recibo('delivered'));
  expect(mockLinhas[0]).toMatchObject({ delivery_status: 'delivered', body: null });
  expect(mockEmail).not.toHaveBeenCalled();
});

it('usa o e-mail próprio do briefing quando existe', async () => {
  mockConfig.notification_preferences = { briefing_email: 'gerente@casa.com' };
  await enviar();
  await applyBriefingReceipt(falha24h);
  expect(mockEmail).toHaveBeenCalledWith(expect.objectContaining({ to: 'gerente@casa.com' }));
});

it('se o e-mail falha, o texto continua guardado', async () => {
  mockEmail.mockResolvedValue({ sent: false, reason: 'x' });
  await enviar();
  await applyBriefingReceipt(falha24h);
  expect(mockLinhas[0]).toMatchObject({ delivery_status: 'failed', body: 'Noite boa.' });
  expect(mockLinhas[0].emailed_at).toBeFalsy();
});

it('áudio recusado na hora cai para texto; texto recusado cai para e-mail', async () => {
  mockAudio.mockResolvedValue({ success: false, error: 'recusado' });
  mockTexto.mockResolvedValue({ success: false, error: 'recusado', code: 131047 });
  await enviar();
  expect(mockTexto).toHaveBeenCalledTimes(1);
  expect(mockEmail).toHaveBeenCalledTimes(1);
  expect(mockLinhas[0].delivery_status).toBe('failed');
});

it('banco fora do ar não impede o envio', async () => {
  mockErroBanco = { message: 'column does not exist' };
  await enviar();
  expect(mockAudio).toHaveBeenCalledWith('+34600000000', 'https://x/a.mp3');
});

it('acha o briefing pelo id da mensagem quando a Meta não devolve o nosso id', async () => {
  await enviar();
  await applyBriefingReceipt({ id: 'wamid.1', status: 'failed', errors: [{ code: 131047 }] });
  expect(mockEmail).toHaveBeenCalledTimes(1);
  expect(mockLinhas[0].delivery_status).toBe('failed');
});

it('recibo sem o nosso id não derruba o webhook quando o banco falha', async () => {
  mockErroBanco = { message: 'column does not exist' };
  await expect(applyBriefingReceipt({ id: 'wamid.9', status: 'delivered' })).resolves.toBeUndefined();
});

it('apaga o texto de briefings com mais de 7 dias', async () => {
  mockLinhas.push({ id: 'velho', restaurant_id: 'r1', briefing_type: 'morning', sent_date: '2026-01-01', created_at: '2026-01-01T08:00:00Z', body: 'nome de cliente' });
  await enviar();
  expect(mockLinhas[1].body).toBeNull();
  expect(mockLinhas[0].body).toBe('Noite boa.');
});

it('ignora recibos que não são de briefing', async () => {
  await applyBriefingReceipt({ id: 'w', status: 'failed' });
  await applyBriefingReceipt({ id: 'w', status: 'failed', biz_opaque_callback_data: `reservation:${ID}` });
  await applyBriefingReceipt({ id: 'w', status: 'failed', biz_opaque_callback_data: 'briefing:nada' });
  expect(mockEmail).not.toHaveBeenCalled();
});
