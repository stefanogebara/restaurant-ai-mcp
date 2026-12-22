'use strict';

/**
 * "Testar no MEU WhatsApp" — as DEFESAS são o contrato principal.
 *
 * Este endpoint envia WhatsApp para um número que o visitante digita, e cada
 * envio custa dinheiro. Duas coisas podem dar errado e são diferentes:
 * incomodar terceiros (digitar o telefone de outra pessoa, repetidamente) e
 * gerar custo (script disparando testes vira fatura). Os testes abaixo prendem
 * as duas, e prendem principalmente a ORDEM: nenhuma checagem cara ou paga
 * roda antes das baratas.
 */

jest.mock('../_lib/secure-logger', () => ({
  createSecureLogger: () => mockLogger,
}));
jest.mock('../_lib/cors', () => ({ setInternalCors: jest.fn(), handlePreflight: jest.fn() }));
jest.mock('../_lib/supabase', () => ({ supabaseAdmin: { schema: () => mockQuery } }));
jest.mock('../_lib/rate-limit', () => ({
  checkRateLimit: (...a) => mockCheckRateLimit(...a),
  getClientId: () => 'ip-teste',
}));
jest.mock('../_lib/whatsapp-sender', () => ({
  isWhatsAppConfigured: () => mockConfigurado(),
  sendTemplateMessage: (...a) => mockSendTemplate(...a),
}));
jest.mock('../_lib/whatsapp-meta-templates', () => ({
  fetchApprovedMetaTestTemplates: () => mockAprovados(),
  buildMetaTemplateAttempts: (...a) => mockTentativas(...a),
  isTemplateTranslationMissing: (r) => /132001/.test(String(r?.error || '')),
}));

// Só o vínculo (que escreve) é trocado. A leitura da sessão é a de verdade, sobre
// um banco central falso que aplica os filtros e anota qualquer escrita.
jest.mock('../_lib/demo-whatsapp-link', () => ({
  ...jest.requireActual('../_lib/demo-whatsapp-link'),
  vincularTelefoneAoDemo: (...a) => mockVincular(...a),
}));
jest.mock('../_lib/central-supabase', () => ({
  isCentralConfigured: () => true,
  centralSupabase: { from: () => mockCentral() },
}));
jest.mock('../_lib/restaurant-registry', () => ({
  getAllActiveRestaurants: async () => mockAtivos,
  registerTestRestaurant: (...a) => mockRegistrar(...a),
}));

const mockAtivos = [{ id: 'casa', restaurant_name: 'Casa', whatsapp_phone_number_id: null }];
const mockRegistrar = jest.fn();
const mockEscritas = [];
let mockSessao = null;
let mockErroDeLeitura = null;
const mockCentral = () => {
  const filtros = [];
  const escrever = (tipo) => () => { mockEscritas.push(tipo); return q; };
  const q = {
    select: () => q, order: () => q, limit: () => q,
    eq: (k, v) => { filtros.push((r) => r[k] === v); return q; },
    gt: (k, v) => { filtros.push((r) => r[k] > v); return q; },
    insert: escrever('insert'), update: escrever('update'), upsert: escrever('upsert'), delete: escrever('delete'),
    single: async () => {
      if (mockErroDeLeitura) return { data: null, error: mockErroDeLeitura };
      return mockSessao && filtros.every((f) => f(mockSessao))
        ? { data: mockSessao, error: null } : { data: null, error: { code: 'PGRST116' } };
    },
  };
  return q;
};

const mockVincular = jest.fn();
const TOKEN = 'aaaaaaaa-1111-4111-8111-111111111111';
const mockLogger = { info: jest.fn(), warn: jest.fn(), error: jest.fn() };
const mockCheckRateLimit = jest.fn();
const mockSendTemplate = jest.fn();
const mockConfigurado = jest.fn();
const mockAprovados = jest.fn();
const mockTentativas = jest.fn();
let mockDemoRow = { id: 'demo-1', restaurant_name: 'Mocotó', agent_language: 'pt-BR', demo_expires_at: '2099-01-01T00:00:00Z' };
let mockFreshRow = null; // what the row holds when the endpoint re-reads it at the end
let mockReads = 0;
const mockUpdates = [];
const mockAllFilters = [];
const mockUpdateFilters = [];
const mockQuery = {
  from: () => mockQuery, select: () => mockQuery,
  eq: (k, v) => { mockQuery._filters.push([k, v]); mockAllFilters.push([k, v]); return mockQuery; },
  _filters: [],
  is: (k, v) => { mockQuery._filters.push([k, v]); return mockQuery; },
  data: null, // rows a conditional write returns
  update: (campos) => {
    mockUpdates.push(campos);
    mockQuery._filters = [];
    mockUpdateFilters.push(mockQuery._filters);
    return mockQuery;
  },
  maybeSingle: async () => {
    mockReads += 1;
    return { data: mockReads > 1 && mockFreshRow ? mockFreshRow : mockDemoRow };
  },
};

// O handler chama-se `demo-send-whatsapp` e NÃO `demo-whatsapp-test`: a regra
// `*-test.js` do .gitignore (feita para scripts de teste ad-hoc) engolia o
// arquivo, e ele saiu de fora do commit sem aviso — o botão chamaria um
// endpoint que não existe em produção.
const handler = require('../demo-send-whatsapp');

/** Resposta fake com captura de status/corpo. */
function fakeRes() {
  const res = {
    statusCode: null, body: null, headers: {},
    setHeader(k, v) { this.headers[k] = v; },
    status(c) { this.statusCode = c; return this; },
    json(b) { this.body = b; return this; },
    end() { return this; },
  };
  return res;
}

const LIBERADO = { allowed: true, limit: 1, remaining: 1, resetSeconds: 60, message: '' };
const BLOQUEADO = (msg) => ({ allowed: false, limit: 1, remaining: 0, resetSeconds: 3600, message: msg });

beforeEach(() => {
  jest.clearAllMocks();
  mockUpdates.length = 0;
  mockUpdateFilters.length = 0;
  mockFreshRow = null;
  mockReads = 0;
  mockQuery.data = [{ id: 'demo-1' }];
  mockVincular.mockResolvedValue({ vinculado: true });
  mockDemoRow = { id: 'demo-1', restaurant_name: 'Mocotó', agent_language: 'pt-BR', demo_expires_at: '2099-01-01T00:00:00Z' };
  mockCheckRateLimit.mockResolvedValue(LIBERADO);
  mockConfigurado.mockReturnValue(true);
  mockAprovados.mockResolvedValue([{ name: 'seatable_feedback_request', language: 'pt_BR', status: 'APPROVED' }]);
  mockTentativas.mockReturnValue([
    { templateName: 'seatable_feedback_request', language: 'pt_BR', bodyParameters: ['there', 'Mocotó'] },
  ]);
  mockSendTemplate.mockResolvedValue({ success: true, messageId: 'wamid.X' });
});

describe('validação do número — antes de qualquer gasto', () => {
  test.each([
    ['vazio', ''],
    ['curto', '119999'],
    ['longo demais', '5511999998888777666'],
    ['começando com zero', '011999998888'],
    ['só letras', 'abcdefghij'],
    ['nulo', null],
  ])('recusa número %s sem enviar nada', async (_rotulo, phone) => {
    const res = fakeRes();
    await handler({ method: 'POST', body: { phone, token: TOKEN } }, res);

    expect(res.statusCode).toBe(400);
    expect(res.body.code).toBe('INVALID_PHONE');
    expect(mockSendTemplate).not.toHaveBeenCalled();
    // Número inválido nem consome cota — senão errar de digitação gastaria
    // o limite do visitante.
    expect(mockCheckRateLimit).not.toHaveBeenCalled();
  });

  test('aceita número válido com máscara e DDI', async () => {
    const res = fakeRes();
    await handler({ method: 'POST', body: { phone: '+55 (11) 99999-8888', token: TOKEN } }, res);
    expect(res.statusCode).toBe(200);
    expect(mockSendTemplate).toHaveBeenCalledWith('5511999998888', 'seatable_feedback_request', 'pt_BR', expect.anything());
  });
});

describe('as três defesas', () => {
  test('limite POR NÚMERO bloqueia — protege quem não pediu nada', async () => {
    mockCheckRateLimit.mockResolvedValueOnce(BLOQUEADO('já enviamos'));
    const res = fakeRes();
    await handler({ method: 'POST', body: { phone: '5511999998888', token: TOKEN } }, res);

    expect(res.statusCode).toBe(429);
    expect(res.body.code).toBe('PHONE_COOLDOWN');
    expect(mockSendTemplate).not.toHaveBeenCalled();
  });

  test('o limite por número é checado ANTES do de IP', async () => {
    // Ordem importa: o limite que protege terceiros é o mais rígido e não pode
    // ficar atrás de outro que um atacante consiga contornar.
    await handler({ method: 'POST', body: { phone: '5511999998888', token: TOKEN } }, fakeRes());
    const chaves = mockCheckRateLimit.mock.calls.map(([, tipo]) => tipo);
    expect(chaves.indexOf('demo_wa_test_phone')).toBeLessThan(chaves.indexOf('demo_wa_test_ip'));
  });

  test('limite por IP bloqueia quem varia o número de destino', async () => {
    mockCheckRateLimit
      .mockResolvedValueOnce(LIBERADO)
      .mockResolvedValueOnce(BLOQUEADO('limite da conexão'));
    const res = fakeRes();
    await handler({ method: 'POST', body: { phone: '5511999998888', token: TOKEN } }, res);

    expect(res.statusCode).toBe(429);
    expect(res.body.code).toBe('IP_LIMIT');
    expect(mockSendTemplate).not.toHaveBeenCalled();
  });

  test('teto GLOBAL bloqueia e REGISTRA — é o limite que protege a fatura', async () => {
    mockCheckRateLimit
      .mockResolvedValueOnce(LIBERADO)
      .mockResolvedValueOnce(LIBERADO)
      .mockResolvedValueOnce(BLOQUEADO('indisponível'));
    const res = fakeRes();
    await handler({ method: 'POST', body: { phone: '5511999998888', token: TOKEN } }, res);

    expect(res.statusCode).toBe(503);
    expect(res.body.code).toBe('GLOBAL_LIMIT');
    expect(mockSendTemplate).not.toHaveBeenCalled();
    // Teto estourado pode ser ataque em curso: alguém precisa OLHAR.
    expect(mockLogger.error).toHaveBeenCalled();
  });

  test('a resposta não revela se o número já havia testado antes', async () => {
    // Senão o endpoint vira oráculo: "este telefone já usou o produto?".
    mockCheckRateLimit.mockResolvedValueOnce(BLOQUEADO('Já enviamos um teste para esse número.'));
    const res = fakeRes();
    await handler({ method: 'POST', body: { phone: '5511999998888', token: TOKEN } }, res);

    const corpo = JSON.stringify(res.body).toLowerCase();
    expect(corpo).not.toMatch(/outra pessoa|other user|já cadastrad|existing/);
  });
});

describe('envio', () => {
  test('does not send when the restaurant language has no approved diagnostic', async () => {
    mockTentativas.mockReturnValue([]);
    const res = fakeRes();
    await handler({ method: 'POST', body: { phone: '5511999998888', token: TOKEN } }, res);

    expect(res.statusCode).toBe(409);
    expect(res.body.code).toBe('TEST_TEMPLATE_UNAVAILABLE');
    expect(mockSendTemplate).not.toHaveBeenCalled();
  });

  test('provedor não configurado devolve 503 e deixa rastro', async () => {
    mockConfigurado.mockReturnValue(false);
    const res = fakeRes();
    await handler({ method: 'POST', body: { phone: '5511999998888', token: TOKEN } }, res);

    expect(res.statusCode).toBe(503);
    expect(res.body.code).toBe('PROVIDER_UNAVAILABLE');
    expect(mockLogger.error).toHaveBeenCalled();
  });

  test('erro 132001 tenta o próximo idioma; outro erro para na hora', async () => {
    mockTentativas.mockReturnValue([
      { templateName: 't', language: 'pt_BR', bodyParameters: [] },
      { templateName: 't', language: 'pt', bodyParameters: [] },
    ]);
    mockSendTemplate
      .mockResolvedValueOnce({ success: false, error: '132001 does not exist in the translation' })
      .mockResolvedValueOnce({ success: true, messageId: 'wamid.Y' });

    const res = fakeRes();
    await handler({ method: 'POST', body: { phone: '5511999998888', token: TOKEN } }, res);

    expect(mockSendTemplate).toHaveBeenCalledTimes(2);
    expect(res.statusCode).toBe(200);
  });

  test('erro que não é de tradução não insiste — insistir só queima cota', async () => {
    mockTentativas.mockReturnValue([
      { templateName: 't', language: 'pt_BR', bodyParameters: [] },
      { templateName: 't', language: 'pt', bodyParameters: [] },
    ]);
    mockSendTemplate.mockResolvedValue({ success: false, error: 'template reprovado' });

    const res = fakeRes();
    await handler({ method: 'POST', body: { phone: '5511999998888', token: TOKEN } }, res);

    expect(mockSendTemplate).toHaveBeenCalledTimes(1);
    expect(res.statusCode).toBe(502);
    expect(res.body.code).toBe('SEND_FAILED');
  });

  test('falha de entrega é registrada com o que o suporte precisa', async () => {
    // Template reprovado na Meta é invisível do nosso lado: sem este log o dono
    // clica, nada chega, e não há o que investigar.
    mockSendTemplate.mockResolvedValue({ success: false, error: 'template not found' });
    await handler({ method: 'POST', body: { phone: '5511999998888', token: TOKEN } }, fakeRes());

    const registrado = JSON.stringify(mockLogger.error.mock.calls);
    expect(registrado).toMatch(/template not found/);
    expect(registrado).toMatch(/aprovados_na_conta/);
  });
});

describe('privacidade e método', () => {
  test('o número não volta inteiro na resposta nem vai inteiro para o log', async () => {
    const res = fakeRes();
    await handler({ method: 'POST', body: { phone: '5511999998888', token: TOKEN } }, res);

    expect(JSON.stringify(res.body)).not.toContain('5511999998888');
    expect(JSON.stringify(mockLogger.info.mock.calls)).not.toContain('5511999998888');
  });

  test('GET não envia nada', async () => {
    const res = fakeRes();
    await handler({ method: 'GET', body: {} }, res);
    expect(res.statusCode).toBe(405);
    expect(mockSendTemplate).not.toHaveBeenCalled();
  });
});

describe('telefone do teste: só vale depois que responde', () => {
  const enviar = async (phone) => {
    const res = fakeRes();
    await handler({ method: 'POST', body: { phone, restaurant_id: 'demo-1', token: TOKEN } }, res);
    return res;
  };

  const SEM_CONFIRMACAO = { demo_keep_owner: null, demo_keep_code: null, demo_keep_confirmed_at: null };

  test('enviar guarda o telefone digitado como não verificado, filtrado por id e is_demo', async () => {
    const res = await enviar('+55 11 99999-8888');
    expect(res.statusCode).toBe(200);
    expect(res.body.data.verified).toBe(false);
    expect(res.body.data.code).toMatch(/^\d{4}$/);
    expect(mockUpdates).toEqual([{ demo_test_phone: '5511999998888', demo_test_phone_verified_at: null,
      demo_test_code: res.body.data.code, ...SEM_CONFIRMACAO }]);
    expect(mockUpdateFilters[0]).toEqual([['id', 'demo-1'], ['is_demo', true]]);
  });

  // A confirmação do lead vale para o número que a mandou: sai junto com ele.
  test('outro número limpa a verificação e a confirmação do lead, junto com o telefone', async () => {
    mockDemoRow = { ...mockDemoRow, demo_test_phone: '5511999998888',
      demo_test_phone_verified_at: '2026-12-20T10:00:00Z' };
    const res = await enviar('5521988887777');
    expect(res.body.data.verified).toBe(false);
    expect(mockUpdates).toEqual([{ demo_test_phone: '5521988887777', demo_test_phone_verified_at: null,
      demo_test_code: res.body.data.code, ...SEM_CONFIRMACAO }]);
  });

  test('reenviar ao MESMO número verificado mantém a verificação e não grava nada', async () => {
    mockDemoRow = { ...mockDemoRow, demo_test_phone: '+5511999998888',
      demo_test_phone_verified_at: '2026-12-20T10:00:00Z' };
    mockFreshRow = mockDemoRow;
    const res = await enviar('5511999998888');
    expect(res.body.data.verified).toBe(true);
    expect(res.body.data).not.toHaveProperty('code');
    expect(mockUpdates).toHaveLength(0);
  });

  test('mesmo número sem o nono dígito conta como o mesmo telefone', async () => {
    mockDemoRow = { ...mockDemoRow, demo_test_phone: '551199998888',
      demo_test_phone_verified_at: '2026-12-20T10:00:00Z' };
    mockFreshRow = mockDemoRow;
    const res = await enviar('5511999998888');
    expect(res.body.data.verified).toBe(true);
    expect(mockUpdates).toHaveLength(0);
  });

  test('corrida: o número S foi trocado por V (que respondeu) durante o envio — S termina sem verificação', async () => {
    mockDemoRow = { ...mockDemoRow, demo_test_phone: '5511999998888', demo_test_phone_verified_at: null };
    mockFreshRow = { ...mockDemoRow, demo_test_phone: '5521988887777',
      demo_test_phone_verified_at: '2026-12-20T10:05:00Z' };
    const res = await enviar('5511999998888');
    expect(res.body.data.verified).toBe(false);
    expect(res.body.data).not.toHaveProperty('code'); // nem o código do outro
    expect(mockUpdates).toHaveLength(0); // nenhuma escrita do telefone sozinho
  });

  test('o mesmo telefone ainda não verificado mantém o código', async () => {
    mockDemoRow = { ...mockDemoRow, demo_test_phone: '5511999998888', demo_test_phone_verified_at: null,
      demo_test_code: '0042' };
    const res = await enviar('5511999998888');
    expect(res.body.data.code).toBe('0042');
    expect(mockUpdates).toHaveLength(0);
  });

  test('telefone guardado antes dos códigos ganha um, sem pisar em outro pedido', async () => {
    mockDemoRow = { ...mockDemoRow, demo_test_phone: '5511999998888', demo_test_phone_verified_at: null,
      demo_test_code: null };
    const res = await enviar('5511999998888');
    expect(mockUpdates).toEqual([{ demo_test_code: res.body.data.code }]);
    expect(res.body.data.code).toMatch(/^\d{4}$/);
    expect(mockUpdateFilters[0]).toEqual([['id', 'demo-1'], ['is_demo', true],
      ['demo_test_phone', '5511999998888'], ['demo_test_phone_verified_at', null], ['demo_test_code', null]]);
  });

  test('se a linha mudou antes da escrita, nenhum código é mostrado', async () => {
    mockDemoRow = { ...mockDemoRow, demo_test_phone: '5511999998888', demo_test_phone_verified_at: null };
    mockQuery.data = [];
    const res = await enviar('5511999998888');
    expect(res.body.data).not.toHaveProperty('code');
  });

  test('número novo: se a escrita não pegou nenhuma linha, nenhum código é mostrado', async () => {
    mockQuery.data = [];
    const res = await enviar('5511999998888');
    expect(res.body.data).not.toHaveProperty('code');
  });

  test('se o telefone não foi gravado, a página não promete conversa', async () => {
    mockQuery.data = [];
    const res = await enviar('5511999998888');
    expect(res.statusCode).toBe(200);
    expect(res.body.data.can_reply).toBe(false);
  });

  test('um código NOVO também não vai no log nem na mensagem', async () => {
    const crypto = require('crypto');
    const sorteio = jest.spyOn(crypto, 'randomInt').mockReturnValue(7319);
    const res = await enviar('5511999998888');
    sorteio.mockRestore();
    expect(res.body.data.code).toBe('7319');
    expect(res.body.data.can_reply).toBe(true);
    expect(JSON.stringify(Object.values(mockLogger).map(f => f.mock.calls))).not.toContain('7319');
    expect(JSON.stringify(mockSendTemplate.mock.calls)).not.toContain('7319');
  });

  test('o código não vai no log nem na mensagem de WhatsApp', async () => {
    mockDemoRow = { ...mockDemoRow, demo_test_phone: '5511999998888', demo_test_phone_verified_at: null,
      demo_test_code: '7319' };
    const res = await enviar('5511999998888');
    expect(res.body.data.code).toBe('7319');
    expect(JSON.stringify(Object.values(mockLogger).map(f => f.mock.calls))).not.toContain('7319');
    expect(JSON.stringify(mockSendTemplate.mock.calls)).not.toContain('7319');
  });
});

describe('o demo vem do token secreto', () => {
  const BODY = { phone: '5511999998888' };

  test.each([
    ['sem token', {}],
    ['token vazio', { token: '' }],
    ['token que não é texto', { token: 123 }],
  ])('%s: 404, nada enviado, nada gravado, nenhum limite gasto', async (_r, extra) => {
    const res = fakeRes();
    await handler({ method: 'POST', body: { ...BODY, restaurant_id: 'demo-1', ...extra } }, res);
    expect(res.statusCode).toBe(404);
    expect(res.body.code).toBe('DEMO_NOT_FOUND');
    expect(mockSendTemplate).not.toHaveBeenCalled();
    expect(mockUpdates).toHaveLength(0);
    expect(mockCheckRateLimit).not.toHaveBeenCalled();
  });

  test('token errado para um id real: 404 com o mesmo corpo, nada enviado nem gravado', async () => {
    mockDemoRow = null; // nenhuma linha com este token
    const res = fakeRes();
    await handler({ method: 'POST', body: { ...BODY, restaurant_id: 'demo-1', token: 'errado' } }, res);
    expect(res.statusCode).toBe(404);
    const semToken = fakeRes();
    await handler({ method: 'POST', body: { ...BODY } }, semToken);
    expect(res.body).toEqual(semToken.body);
    expect(mockSendTemplate).not.toHaveBeenCalled();
    expect(mockUpdates).toHaveLength(0);
  });

  test('a consulta usa demo_token e is_demo, nunca só o id', async () => {
    mockAllFilters.length = 0;
    await handler({ method: 'POST', body: { ...BODY, token: TOKEN } }, fakeRes());
    expect(mockAllFilters).toEqual(expect.arrayContaining([['demo_token', TOKEN], ['is_demo', true]]));
  });

  test('restaurant_id diferente do dono do token: 404', async () => {
    const res = fakeRes();
    await handler({ method: 'POST', body: { ...BODY, restaurant_id: 'outro-id', token: TOKEN } }, res);
    expect(res.statusCode).toBe(404);
    expect(mockSendTemplate).not.toHaveBeenCalled();
    expect(mockUpdates).toHaveLength(0);
  });

  test.each([['vencido', new Date(Date.now() - 1000).toISOString()], ['sem data de validade', null]])('demo %s: 404', async (_nome, demo_expires_at) => {
    mockDemoRow = { ...mockDemoRow, demo_expires_at };
    const res = fakeRes();
    await handler({ method: 'POST', body: { ...BODY, token: TOKEN } }, res);
    expect(res.statusCode).toBe(404);
    expect(mockSendTemplate).not.toHaveBeenCalled();
  });

  test('token certo (com ou sem restaurant_id igual): envia como antes', async () => {
    const a = fakeRes();
    await handler({ method: 'POST', body: { ...BODY, token: TOKEN } }, a);
    expect(a.statusCode).toBe(200);
    const b = fakeRes();
    await handler({ method: 'POST', body: { ...BODY, restaurant_id: 'demo-1', token: TOKEN } }, b);
    expect(b.statusCode).toBe(200);
    expect(mockSendTemplate).toHaveBeenCalledTimes(2);
  });
});

describe('número em espera: o código volta só para quem já o tinha neste demo', () => {
  const { inboundIdentity, resolveReceiver, demoConversationId } = require('../_lib/channels/receiver-identity');
  const RECEIVER = '99999999999';
  const anterior = process.env.WHATSAPP_PHONE_NUMBER_ID;
  const guardado = { id: 'demo-1', restaurant_name: 'Mocotó', agent_language: 'pt-BR', demo_expires_at: '2099-01-01T00:00:00Z',
    demo_test_phone: '5511999998888', demo_test_phone_verified_at: null, demo_test_code: '0042' };
  const comoHoje = { success: false, code: 'PHONE_COOLDOWN', error: 'já enviamos', retryAfter: 3600 };
  const sessao = (demoId = 'demo-1', validaPorMs = 60000) => {
    const scope = inboundIdentity('meta', RECEIVER, '5511999998888');
    return { sender_phone: '+5511999998888', inbound_provider: scope.provider, inbound_receiver: scope.receiver,
      restaurant_id: demoId, conversation_id: demoConversationId(demoId, resolveReceiver(scope, mockAtivos)),
      expires_at: new Date(Date.now() + validaPorMs).toISOString() };
  };
  beforeEach(() => {
    process.env.WHATSAPP_PHONE_NUMBER_ID = RECEIVER;
    mockEscritas.length = 0;
    mockErroDeLeitura = null;
    mockDemoRow = guardado;
    mockSessao = sessao();
  });
  afterAll(() => {
    if (anterior === undefined) delete process.env.WHATSAPP_PHONE_NUMBER_ID;
    else process.env.WHATSAPP_PHONE_NUMBER_ID = anterior;
  });

  const pedir = async (phone = '5511999998888') => {
    mockCheckRateLimit.mockResolvedValueOnce(BLOQUEADO('já enviamos'));
    const res = fakeRes();
    await handler({ method: 'POST', body: { phone, token: TOKEN } }, res);
    expect(res.statusCode).toBe(429);
    expect(mockSendTemplate).not.toHaveBeenCalled();
    // Este caminho só lê: nem o restaurante, nem a sessão, nem o registro.
    expect(mockUpdates).toHaveLength(0);
    expect(mockEscritas).toEqual([]);
    expect(mockRegistrar).not.toHaveBeenCalled();
    expect(mockVincular).not.toHaveBeenCalled();
    return res;
  };

  test('sessão viva neste demo: devolve o código guardado', async () => {
    const res = await pedir();
    expect(res.body).toEqual({ ...comoHoje, data: { code: '0042' } });
    expect(JSON.stringify(Object.values(mockLogger).map(f => f.mock.calls))).not.toContain('0042');
  });

  test.each([
    ['sessão em outro demo', () => { mockSessao = sessao('demo-do-lead'); }],
    ['sessão sem a marca deste vínculo', () => { mockSessao = { ...sessao(), conversation_id: 'meta-1' }; }],
    ['sessão vencida', () => { mockSessao = sessao('demo-1', -1000); }],
    ['nenhuma sessão', () => { mockSessao = null; }],
    ['erro ao ler a sessão', () => { mockErroDeLeitura = { code: '500', message: 'boom' }; }],
    ['telefone já verificado', () => { mockDemoRow = { ...guardado, demo_test_phone_verified_at: '2026-12-20T10:00:00Z' }; }],
    ['sem código guardado', () => { mockDemoRow = { ...guardado, demo_test_code: null }; }],
    ['demo sem telefone', () => { mockDemoRow = { ...guardado, demo_test_phone: null }; }],
  ])('%s: a resposta é a de hoje', async (_r, preparar) => {
    preparar();
    const res = await pedir();
    expect(res.body).toEqual(comoHoje);
  });

  test('outro número: a resposta é a de hoje', async () => {
    const res = await pedir('5521988887777');
    expect(res.body).toEqual(comoHoje);
  });
});
