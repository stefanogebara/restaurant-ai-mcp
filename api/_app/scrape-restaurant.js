/**
 * Restaurant Scraper API
 *
 * POST /api/scrape-restaurant
 * Body: { query: "restaurant name", city: "city", country?: "country" }
 *
 * Returns Google Places data: name, address, phone, hours, cuisine, rating,
 * review_count, top_reviews, website, google_maps_url.
 *
 * Public endpoint (no auth) — used by demo setup flow.
 * Rate-limited: 5 requests/minute per IP.
 */

const { createSecureLogger } = require('./_lib/secure-logger');
const { setInternalCors, handlePreflight } = require('./_lib/cors');
const { checkAndApplyRateLimit } = require('./_lib/rate-limit');
const { PLACE_FIELDS, mapPlace, idiomaDoPedido } = require('./_lib/google-places');

const logger = createSecureLogger('ScrapeRestaurant');

const TEXT_SEARCH_MASK = PLACE_FIELDS.map((f) => `places.${f}`).join(',');

module.exports = async function handler(req, res) {
  setInternalCors(req, res);
  if (handlePreflight(req, res)) return;

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  // Rate limit: strict tier (Google Places API has cost/quota)
  const rateLimited = await checkAndApplyRateLimit(req, res, 'demo-create');
  if (rateLimited) return;

  const { query, city, country, lang } = req.body || {};

  if (!query || typeof query !== 'string' || !query.trim()) {
    return res.status(400).json({ error: 'Missing required field: query' });
  }
  if (query.trim().length > 100) {
    return res.status(400).json({ error: 'query must be 100 characters or less' });
  }
  if (!city || typeof city !== 'string' || !city.trim()) {
    return res.status(400).json({ error: 'Missing required field: city' });
  }
  if (city.trim().length > 100) {
    return res.status(400).json({ error: 'city must be 100 characters or less' });
  }

  const apiKey = process.env.GOOGLE_PLACES_API_KEY;
  if (!apiKey) {
    logger.error('GOOGLE_PLACES_API_KEY not configured');
    return res.status(503).json({ error: 'Restaurant search temporarily unavailable' });
  }

  // IDIOMA DO RESULTADO — este era o momento em que o demo perdia credibilidade.
  //
  // A chamada fixava `languageCode: 'en'`, então o dono de um restaurante
  // brasileiro, numa página em português que promete "usamos os dados reais do
  // seu restaurante", via o próprio restaurante assim:
  //
  //   Monday: 12:00 – 10:00 PM
  //   "A contemporary, art-themed Northeastern restaurant..."
  //
  // Dias da semana em inglês e relógio de 12h com AM/PM, num país que usa 24h.
  // Verificado ao vivo em 27/jul/2026 com o Mocotó, em produção.
  //
  // Seguro trocar: `parseBusinessHours` lê `periods` (dia e hora numéricos) e
  // `inferCuisineType` lê `types`/`primaryType`, que são enums — nenhum dos dois
  // depende do idioma. Só muda o que é texto para humano.
  const idioma = idiomaDoPedido(lang);

  try {
    const searchQuery = `${query.trim()} restaurant ${city.trim()} ${(country || '').trim()}`.trim();
    const url = 'https://places.googleapis.com/v1/places:searchText';

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);

    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': apiKey,
        'X-Goog-FieldMask': TEXT_SEARCH_MASK,
      },
      body: JSON.stringify({
        textQuery: searchQuery,
        maxResultCount: 3,
        languageCode: idioma,
      }),
      signal: controller.signal,
    });
    clearTimeout(timeout);

    if (!response.ok) {
      const errorText = await response.text().catch(() => '');
      logger.error('Google Places API error:', { status: response.status, body: errorText });
      return res.status(502).json({ error: 'Restaurant search failed' });
    }

    const data = await response.json();
    const places = data.places || [];

    if (places.length === 0) {
      return res.status(404).json({ error: 'No restaurants found', results: [] });
    }

    // Map results to our format
    const results = places.map((place) => mapPlace(place, query.trim()));

    logger.info('Scrape success:', { query: searchQuery, results: results.length });
    return res.status(200).json({ results });

  } catch (error) {
    if (error.name === 'AbortError') {
      logger.warn('Google Places request timed out');
      return res.status(504).json({ error: 'Search timed out' });
    }
    logger.error('Scrape error:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
};
