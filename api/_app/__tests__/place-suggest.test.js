/**
 * POST /api/place-suggest: sugestões enquanto o dono digita, e a ficha do
 * lugar escolhido. O que estes testes travam é o que custa dinheiro ou
 * confiança: o id de sessão nas duas chamadas (sem ele o Google cobra cada
 * tecla), nada de Google com menos de três letras, só lugares de comer na
 * lista, e país e fuso conferidos antes de virarem um restaurante.
 */

jest.mock('../_lib/secure-logger', () => ({
  createSecureLogger: () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn() }),
}));
jest.mock('../_lib/cors', () => ({ setInternalCors: jest.fn(), handlePreflight: jest.fn(() => false) }));
const mockLimit = jest.fn(() => false);
jest.mock('../_lib/rate-limit', () => ({ checkAndApplyRateLimit: (...a) => mockLimit(...a) }));

const handler = require('../place-suggest');
const { localDaFicha, mapPlace } = require('../_lib/google-places');

const SESSION = 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d';

function createRes() {
  const res = {
    statusCode: null, body: null,
    status(code) { res.statusCode = code; return res; },
    json(data) { res.body = data; return res; },
    setHeader() {}, end() { return res; },
  };
  return res;
}
const post = (body, headers = {}) => ({ method: 'POST', body, headers });
const googleOk = (payload) => jest.fn(async () => ({ ok: true, status: 200, json: async () => payload, text: async () => '' }));
const prediction = (placeId, main, secondary, types) => ({
  placePrediction: { placeId, types, structuredFormat: { mainText: { text: main }, secondaryText: { text: secondary } } },
});

describe('POST /api/place-suggest', () => {
  const originalFetch = global.fetch;
  const originalKey = process.env.GOOGLE_PLACES_API_KEY;
  beforeEach(() => { process.env.GOOGLE_PLACES_API_KEY = 'test-key'; mockLimit.mockClear(); });
  afterEach(() => {
    global.fetch = originalFetch;
    if (originalKey === undefined) delete process.env.GOOGLE_PLACES_API_KEY; else process.env.GOOGLE_PLACES_API_KEY = originalKey;
  });

  test('menos de três letras não chega ao Google', async () => {
    global.fetch = jest.fn();
    const res = createRes();
    await handler(post({ input: 'Br', session: SESSION }), res);
    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ suggestions: [] });
    expect(global.fetch).not.toHaveBeenCalled();
  });

  test('sem id de sessão válido o pedido é recusado, porque cada tecla seria cobrada', async () => {
    global.fetch = jest.fn();
    for (const session of [undefined, '', 'curto', 'tem espaço dentro 1234567', 42]) {
      const res = createRes();
      await handler(post({ input: 'Bráz Pizzaria', session }), res);
      expect(res.statusCode).toBe(400);
    }
    expect(global.fetch).not.toHaveBeenCalled();
  });

  test('a sugestão leva o id de sessão, o idioma e a vizinhança do visitante', async () => {
    global.fetch = googleOk({ suggestions: [] });
    await handler(post({ input: '  Bráz Pizz ', session: SESSION, lang: 'pt-BR' }, {
      'x-vercel-ip-country': 'BR', 'x-vercel-ip-latitude': '-23.55', 'x-vercel-ip-longitude': '-46.63',
    }), createRes());
    const [url, options] = global.fetch.mock.calls[0];
    expect(url).toBe('https://places.googleapis.com/v1/places:autocomplete');
    const sent = JSON.parse(options.body);
    expect(sent).toMatchObject({ input: 'Bráz Pizz', sessionToken: SESSION, languageCode: 'pt-BR', regionCode: 'br' });
    expect(sent.locationBias.circle.center).toEqual({ latitude: -23.55, longitude: -46.63 });
    expect(mockLimit.mock.calls[0][2]).toBe('place-suggest');
  });

  test('sem cabeçalhos de lugar, nenhuma vizinhança inventada', async () => {
    global.fetch = googleOk({ suggestions: [] });
    await handler(post({ input: 'Mocotó', session: SESSION }), createRes());
    const sent = JSON.parse(global.fetch.mock.calls[0][1].body);
    expect(sent.locationBias).toBeUndefined();
    expect(sent.regionCode).toBeUndefined();
  });

  test('só lugares de comer entram na lista, e uma pizzaria é um deles', async () => {
    global.fetch = googleOk({ suggestions: [
      prediction('place-braz-0001', 'Bráz Pizzaria', 'Pinheiros, São Paulo', ['pizza_restaurant', 'establishment']),
      prediction('place-rua-00002', 'Rua Bráz Cubas', 'São Paulo', ['route', 'geocode']),
      prediction('place-loja-0003', 'Bráz Elettrica', 'São Paulo', ['store', 'establishment']),
      prediction('place-cafe-0004', 'Café Bráz', 'Santos', ['cafe', 'food']),
      { queryPrediction: { text: { text: 'braz' } } },
    ] });
    const res = createRes();
    await handler(post({ input: 'Bráz', session: SESSION }), res);
    expect(res.body.suggestions).toEqual([
      { place_id: 'place-braz-0001', name: 'Bráz Pizzaria', detail: 'Pinheiros, São Paulo' },
      { place_id: 'place-cafe-0004', name: 'Café Bráz', detail: 'Santos' },
    ]);
  });

  test('quando nenhuma resposta é lugar de comer, pede de novo só lugares de comer', async () => {
    const semComida = { suggestions: [
      prediction('place-hotel-001', 'Hotel Fasano', 'São Paulo', ['hotel', 'lodging']),
      prediction('place-rua-00002', 'Rua Fasano', 'São Paulo', ['route']),
    ] };
    const comComida = { suggestions: [prediction('place-fasano-01', 'Fasano', 'Jardins, São Paulo', ['italian_restaurant'])] };
    global.fetch = jest.fn()
      .mockResolvedValueOnce({ ok: true, status: 200, json: async () => semComida })
      .mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ suggestions: [] }) })
      .mockResolvedValueOnce({ ok: true, status: 200, json: async () => comComida });
    const res = createRes();
    await handler(post({ input: 'Fasano', session: SESSION }), res);
    expect(res.body.suggestions).toEqual([{ place_id: 'place-fasano-01', name: 'Fasano', detail: 'Jardins, São Paulo' }]);
    const bodies = global.fetch.mock.calls.map(([, o]) => JSON.parse(o.body));
    expect(bodies[0].includedPrimaryTypes).toBeUndefined();
    expect(bodies[1].includedPrimaryTypes).toContain('restaurant');
    expect(bodies[2].includedPrimaryTypes).toEqual(['food']);
    // Todos na mesma sessão, para não virar cobrança à parte de outra busca.
    expect(bodies.every((b) => b.sessionToken === SESSION)).toBe(true);
  });

  test('uma busca que já trouxe lugares de comer não pede de novo', async () => {
    global.fetch = googleOk({ suggestions: [prediction('place-braz-0001', 'Bráz Pizzaria', 'São Paulo', ['pizza_restaurant'])] });
    await handler(post({ input: 'Bráz', session: SESSION }), createRes());
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  test('se o segundo pedido falhar, a lista fica vazia, sem erro', async () => {
    global.fetch = jest.fn()
      .mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ suggestions: [prediction('place-rua-00002', 'Rua Fasano', 'SP', ['route'])] }) })
      .mockResolvedValue({ ok: false, status: 400, text: async () => 'invalid type', json: async () => ({}) });
    const res = createRes();
    await handler(post({ input: 'Fasano', session: SESSION }), res);
    expect(res.statusCode).toBe(200);
    expect(res.body.suggestions).toEqual([]);
  });

  test('se o Google mandar as sugestões sem tipos, a lista não some', async () => {
    global.fetch = googleOk({ suggestions: [prediction('place-braz-0001', 'Bráz Pizzaria', 'São Paulo', undefined)] });
    const res = createRes();
    await handler(post({ input: 'Bráz', session: SESSION }), res);
    expect(res.body.suggestions).toHaveLength(1);
  });

  test('a ficha fecha a sessão com o mesmo id e devolve país, cidade e fuso', async () => {
    global.fetch = googleOk({
      displayName: { text: 'Casa Lucio' }, formattedAddress: 'C. de la Cava Baja, 35, Madrid',
      internationalPhoneNumber: '+34 913 65 32 52', types: ['spanish_restaurant', 'restaurant'], primaryType: 'spanish_restaurant',
      timeZone: { id: 'Europe/Madrid' },
      addressComponents: [
        { longText: 'Madrid', shortText: 'Madrid', types: ['locality', 'political'] },
        { longText: 'Espanha', shortText: 'ES', types: ['country', 'political'] },
      ],
    });
    const res = createRes();
    await handler(post({ place_id: 'ChIJ_casa_lucio_01', session: SESSION, lang: 'es' }), res);
    const [url, options] = global.fetch.mock.calls[0];
    expect(url).toContain('/v1/places/ChIJ_casa_lucio_01?');
    expect(url).toContain(`sessionToken=${SESSION}`);
    expect(url).toContain('languageCode=es');
    expect(options.headers['X-Goog-FieldMask']).toContain('timeZone');
    expect(options.headers['X-Goog-FieldMask']).toContain('addressComponents');
    expect(options.headers['X-Goog-FieldMask']).not.toContain('places.');
    expect(res.body.result).toMatchObject({
      name: 'Casa Lucio', city: 'Madrid', country_code: 'ES', timezone: 'Europe/Madrid', cuisine_type: 'Spanish',
    });
    // A chamada paga fica no limite apertado, não no de digitação.
    expect(mockLimit.mock.calls[0][2]).toBe('demo-create');
  });

  test('um place_id fora do formato não vira URL do Google', async () => {
    global.fetch = jest.fn();
    const res = createRes();
    await handler(post({ place_id: '../../v1/outra?x=1', session: SESSION }), res);
    expect(res.statusCode).toBe(400);
    expect(global.fetch).not.toHaveBeenCalled();
  });

  test('erro do Google na ficha é 502, não "lugar não encontrado"', async () => {
    global.fetch = jest.fn(async () => ({ ok: false, status: 400, text: async () => 'bad field mask', json: async () => ({}) }));
    const res = createRes();
    await handler(post({ place_id: 'ChIJ_casa_lucio_01', session: SESSION }), res);
    expect(res.statusCode).toBe(502);
  });

  test('sem a chave do Google, 503', async () => {
    delete process.env.GOOGLE_PLACES_API_KEY;
    const res = createRes();
    await handler(post({ input: 'Mocotó', session: SESSION }), res);
    expect(res.statusCode).toBe(503);
  });
});

describe('país e fuso da ficha, conferidos antes de criar o restaurante', () => {
  test('um restaurante fora do Brasil fica no próprio país e fuso', () => {
    expect(localDaFicha({ country_code: 'es', timezone: 'Europe/Madrid' })).toEqual({ country_code: 'ES', timezone: 'Europe/Madrid' });
  });
  test.each([
    [{ country_code: 'Spain', timezone: 'Marte/Olympus' }],
    [{ country_code: 34, timezone: 'UTC' }],
    [{ timezone: 'x'.repeat(80) }],
    [null],
    ['texto'],
  ])('valor inventado pelo cliente não passa: %j', (scraped) => {
    expect(localDaFicha(scraped)).toEqual({ country_code: null, timezone: null });
  });
  test('a busca por texto continua sem país nem fuso, e nada quebra', () => {
    expect(mapPlace({ displayName: { text: 'Mocotó' } }, 'x')).toMatchObject({ name: 'Mocotó', country_code: null, city: null, timezone: null });
  });
});
