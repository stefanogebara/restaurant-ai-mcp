/**
 * Sugestões enquanto o dono digita o nome do restaurante.
 *
 * POST /api/place-suggest
 *   { input, session, lang }      → { suggestions: [{ place_id, name, detail }] }
 *   { place_id, session, lang }   → { result: <mesmo formato do scrape-restaurant> }
 *
 * As duas chamadas levam o MESMO `session` (um id que o navegador cria por
 * busca). É isso que faz o Google cobrar a busca inteira como uma sessão em
 * vez de cobrar cada tecla: as sugestões ficam dentro da ficha que fecha a
 * sessão. Sem o id, cada sugestão é cobrada à parte.
 *
 * Público (sem login), como o scrape-restaurant: é a primeira tela do demo.
 */

const { createSecureLogger } = require('./_lib/secure-logger');
const { setInternalCors, handlePreflight } = require('./_lib/cors');
const { checkAndApplyRateLimit } = require('./_lib/rate-limit');
const { PLACE_FIELDS, mapPlace, idiomaDoPedido } = require('./_lib/google-places');

const logger = createSecureLogger('PlaceSuggest');

const AUTOCOMPLETE_URL = 'https://places.googleapis.com/v1/places:autocomplete';
const DETAILS_URL = 'https://places.googleapis.com/v1/places/';

/** A ficha pede o que a busca por texto pede, mais país, cidade e fuso. */
const DETAILS_MASK = [...PLACE_FIELDS, 'addressComponents', 'timeZone'].join(',');

/**
 * Só lugares onde se come ou bebe, filtrados AQUI pelos `types` de cada
 * sugestão. O filtro do próprio Google (`includedPrimaryTypes`) compara só o
 * tipo principal, e a documentação não garante que `restaurant` cubra
 * `pizza_restaurant`: a Bráz poderia sumir da lista.
 */
const TIPOS_DE_COMIDA = new Set([
  'restaurant', 'food', 'cafe', 'coffee_shop', 'bar', 'pub', 'wine_bar', 'bakery',
  'meal_takeaway', 'meal_delivery', 'steak_house', 'ice_cream_shop', 'food_court',
]);
const ehLugarDeComer = (types) => Array.isArray(types)
  && types.some((t) => TIPOS_DE_COMIDA.has(t) || /_restaurant$/.test(t));

/** Listas de tipos para o segundo pedido (o Google aceita até cinco por vez). */
const SEGUNDA_TENTATIVA = [
  ['restaurant', 'cafe', 'bar', 'bakery', 'meal_takeaway'],
  ['food'],
];

const MIN_LETRAS = 3;
const MAX_LETRAS = 80;
const MAX_SUGESTOES = 5;
const SESSION_RE = /^[A-Za-z0-9_-]{16,36}$/;
const PLACE_ID_RE = /^[A-Za-z0-9_-]{10,200}$/;

/**
 * Onde o visitante está, pelos cabeçalhos que a Vercel já põe em todo pedido
 * (de graça). Serve só para o Google pôr os lugares próximos primeiro: quem
 * digita "Bráz" em São Paulo quer a Bráz de São Paulo. Não restringe nada.
 */
function vizinhanca(req) {
  const h = req.headers || {};
  const pais = String(h['x-vercel-ip-country'] || '').toLowerCase();
  const lat = Number(h['x-vercel-ip-latitude']);
  const lng = Number(h['x-vercel-ip-longitude']);
  const bias = {};
  if (/^[a-z]{2}$/.test(pais)) bias.regionCode = pais;
  if (Number.isFinite(lat) && Number.isFinite(lng) && (lat !== 0 || lng !== 0)
    && Math.abs(lat) <= 90 && Math.abs(lng) <= 180) {
    bias.locationBias = { circle: { center: { latitude: lat, longitude: lng }, radius: 50000 } };
  }
  return bias;
}

async function chamarGoogle(url, options) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timeout);
  }
}

async function sugerir({ req, res, apiKey, input, session, idioma }) {
  const texto = input.trim();
  // Menos de três letras não chega ao Google: não identifica nada e só gasta.
  if (texto.length < MIN_LETRAS) return res.status(200).json({ suggestions: [] });
  if (texto.length > MAX_LETRAS) return res.status(400).json({ error: 'input too long' });

  // Primeiro pedido sem filtro do Google: é o que sabemos que traz pizzarias
  // e afins. O filtro de "lugar de comer" é nosso, pelos `types`.
  const pedir = async (tipos) => {
    const response = await chamarGoogle(AUTOCOMPLETE_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': apiKey },
      body: JSON.stringify({
        input: texto,
        languageCode: idioma,
        sessionToken: session,
        ...(tipos ? { includedPrimaryTypes: tipos } : {}),
        ...vizinhanca(req),
      }),
    });
    if (!response.ok) {
      const body = await response.text().catch(() => '');
      logger.error('Autocomplete error:', { status: response.status, tipos: tipos || null, body: body.slice(0, 300) });
      return null;
    }
    const data = await response.json();
    return (data.suggestions || []).map((s) => s.placePrediction).filter((p) => p && p.placeId);
  };

  const previsoes = await pedir(null);
  if (!previsoes) return res.status(502).json({ error: 'Suggestions unavailable' });

  // Se o Google um dia mandar as sugestões sem `types`, o filtro não pode
  // esvaziar a lista em silêncio: nesse caso mostramos tudo e avisamos no log.
  const temTipos = previsoes.some((p) => Array.isArray(p.types) && p.types.length > 0);
  if (previsoes.length > 0 && !temTipos) logger.warn('Autocomplete predictions came without types; filter skipped');
  let filtradas = temTipos ? previsoes.filter((p) => ehLugarDeComer(p.types)) : previsoes;
  logger.info('Suggestions:', { returned: previsoes.length, kept: filtradas.length });

  // "Fasano" (23/dez, produção): o Google mandou cinco respostas e nenhuma era
  // lugar de comer (hotel, rua, marca), então a lista ficava vazia. Só nesse
  // caso pedimos de novo, agora com o filtro de tipos do próprio Google, uma
  // lista de tipos por vez até alguma trazer resultado.
  if (previsoes.length > 0 && filtradas.length === 0) {
    for (const tipos of SEGUNDA_TENTATIVA) {
      const outras = await pedir(tipos);
      logger.info('Suggestions, second try:', { tipos: tipos.join(','), returned: outras ? outras.length : null });
      if (outras && outras.length > 0) { filtradas = outras; break; }
    }
  }

  const suggestions = filtradas
    .slice(0, MAX_SUGESTOES)
    .map((p) => ({
      place_id: p.placeId,
      name: p.structuredFormat?.mainText?.text || p.text?.text || '',
      detail: p.structuredFormat?.secondaryText?.text || '',
    }))
    .filter((s) => s.name);

  return res.status(200).json({ suggestions });
}

async function ficha({ res, apiKey, placeId, session, idioma }) {
  const url = `${DETAILS_URL}${encodeURIComponent(placeId)}?languageCode=${encodeURIComponent(idioma)}`
    + `&sessionToken=${encodeURIComponent(session)}`;
  const response = await chamarGoogle(url, {
    method: 'GET',
    headers: { 'X-Goog-Api-Key': apiKey, 'X-Goog-FieldMask': DETAILS_MASK },
  });

  if (response.status === 404) return res.status(404).json({ error: 'Place not found' });
  if (!response.ok) {
    const body = await response.text().catch(() => '');
    logger.error('Place details error:', { status: response.status, body: body.slice(0, 300) });
    return res.status(502).json({ error: 'Restaurant lookup failed' });
  }

  const place = await response.json();
  return res.status(200).json({ result: mapPlace(place, '') });
}

module.exports = async function handler(req, res) {
  setInternalCors(req, res);
  if (handlePreflight(req, res)) return;

  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const { input, place_id: placeId, session, lang } = req.body || {};
  const querFicha = typeof placeId === 'string' && placeId.length > 0;

  // Dois limites: digitar é barato e frequente; a ficha é a chamada cara e
  // fica no mesmo limite apertado da busca antiga.
  const rateLimited = await checkAndApplyRateLimit(req, res, querFicha ? 'demo-create' : 'place-suggest');
  if (rateLimited) return;

  // Sem id de sessão válido o Google cobraria cada tecla: recusamos.
  if (typeof session !== 'string' || !SESSION_RE.test(session)) {
    return res.status(400).json({ error: 'Missing or invalid session' });
  }
  if (querFicha && !PLACE_ID_RE.test(placeId)) {
    return res.status(400).json({ error: 'Invalid place_id' });
  }
  if (!querFicha && typeof input !== 'string') {
    return res.status(400).json({ error: 'Missing required field: input' });
  }

  const apiKey = process.env.GOOGLE_PLACES_API_KEY;
  if (!apiKey) {
    logger.error('GOOGLE_PLACES_API_KEY not configured');
    return res.status(503).json({ error: 'Restaurant search temporarily unavailable' });
  }

  const idioma = idiomaDoPedido(lang);
  try {
    if (querFicha) return await ficha({ res, apiKey, placeId, session, idioma });
    return await sugerir({ req, res, apiKey, input, session, idioma });
  } catch (error) {
    if (error.name === 'AbortError') {
      logger.warn('Google Places request timed out');
      return res.status(504).json({ error: 'Search timed out' });
    }
    logger.error('PlaceSuggest error:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
};

module.exports.vizinhanca = vizinhanca;
module.exports.ehLugarDeComer = ehLugarDeComer;
