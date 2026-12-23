/**
 * Google Places (New): o que a busca por texto e a ficha de um lugar têm em
 * comum. Mora em _lib porque dois handlers usam (scrape-restaurant e
 * place-suggest) e um handler nunca importa outro.
 */

// Campos de um lugar, sem prefixo. A busca por texto usa `places.<campo>`;
// a ficha (Place Details) usa o campo puro.
const PLACE_FIELDS = [
  'displayName',
  'formattedAddress',
  'nationalPhoneNumber',
  'internationalPhoneNumber',
  'rating',
  'userRatingCount',
  'priceLevel',
  'regularOpeningHours',
  'websiteUri',
  'types',
  'reviews',
  'editorialSummary',
  'googleMapsUri',
  'photos',
  'primaryType',
  'primaryTypeDisplayName',
];

/**
 * Parse Google Places opening hours into our business_hours format
 * @param {object} openingHours - Google Places regularOpeningHours
 * @returns {object|null} business_hours JSONB or null
 */
function parseBusinessHours(openingHours) {
  if (!openingHours?.periods) return null;

  const dayMap = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
  const hours = {};
  dayMap.forEach(d => { hours[d] = { open_time: null, close_time: null, is_open: false }; });

  for (const period of openingHours.periods) {
    const openDay = period.open?.day;
    const closeDay = period.close?.day;
    if (openDay == null) continue;

    const dayName = dayMap[openDay];
    if (!dayName) continue;

    const openHour = String(period.open?.hour ?? 0).padStart(2, '0');
    const openMin = String(period.open?.minute ?? 0).padStart(2, '0');
    const closeHour = String(period.close?.hour ?? 23).padStart(2, '0');
    const closeMin = String(period.close?.minute ?? 0).padStart(2, '0');

    hours[dayName] = {
      open_time: `${openHour}:${openMin}`,
      close_time: `${closeHour}:${closeMin}`,
      is_open: true,
    };
  }

  return hours;
}

/**
 * Infer cuisine type from Google Places types + primaryType
 * @param {string[]} types - Google Places type array
 * @param {string|null} primaryType - Primary type string
 * @returns {string} Cuisine type string
 */
function inferCuisineType(types, primaryType) {
  const all = [...(types || []), primaryType].filter(Boolean).map(t => t.toLowerCase());

  const cuisineMap = {
    italian_restaurant: 'Italian',
    japanese_restaurant: 'Japanese',
    sushi_restaurant: 'Japanese',
    ramen_restaurant: 'Japanese',
    mexican_restaurant: 'Mexican',
    steak_house: 'Steakhouse',
    chinese_restaurant: 'Chinese',
    indian_restaurant: 'Indian',
    thai_restaurant: 'Thai',
    french_restaurant: 'French',
    spanish_restaurant: 'Spanish',
    brazilian_restaurant: 'Brazilian',
    korean_restaurant: 'Korean',
    vietnamese_restaurant: 'Vietnamese',
    greek_restaurant: 'Greek',
    mediterranean_restaurant: 'Mediterranean',
    seafood_restaurant: 'Seafood',
    pizza_restaurant: 'Italian',
    hamburger_restaurant: 'American',
    american_restaurant: 'American',
    barbecue_restaurant: 'BBQ',
    cafe: 'Cafe',
    coffee_shop: 'Cafe',
    bar: 'Bar',
    fine_dining_restaurant: 'Fine Dining',
  };

  for (const t of all) {
    if (cuisineMap[t]) return cuisineMap[t];
  }

  // Fallback: check if any type contains known keywords
  const typeStr = all.join(' ');
  if (typeStr.includes('italian')) return 'Italian';
  if (typeStr.includes('japanese') || typeStr.includes('sushi')) return 'Japanese';
  if (typeStr.includes('mexican')) return 'Mexican';
  if (typeStr.includes('steak')) return 'Steakhouse';
  if (typeStr.includes('seafood')) return 'Seafood';
  if (typeStr.includes('cafe') || typeStr.includes('coffee')) return 'Cafe';

  return 'Restaurant';
}

/** País (ISO de 2 letras) e cidade, lidos de `addressComponents`. */
function readAddress(components) {
  const list = Array.isArray(components) ? components : [];
  const find = (type) => list.find((c) => Array.isArray(c.types) && c.types.includes(type));
  const country = find('country');
  const city = find('locality') || find('postal_town') || find('administrative_area_level_2');
  return {
    country_code: country?.shortText ? String(country.shortText).toUpperCase() : null,
    city: city?.longText || null,
  };
}

/** Um lugar do Google no formato que o demo e o onboarding já consomem. */
function mapPlace(place, fallbackName) {
  // 5 = máximo que o Places v1 devolve. O corte antigo em 3 deixava o
  // enriquecimento faminto: o Fasano saiu com UM prato no "Sua IA já foi
  // treinada" (verificado no funil em 24/ago) porque as 3 primeiras
  // avaliações mal citavam comida. O prompt de insights já aceita até 8
  // reviews com teto de 800 chars cada; o card do painel continua
  // exibindo só 3 (RealRestaurantCard corta na renderização).
  const topReviews = (place.reviews || []).slice(0, 5).map(review => ({
    text: review.text?.text || '',
    rating: review.rating,
    author: review.authorAttribution?.displayName || 'Anonymous',
    time: review.relativePublishTimeDescription || '',
  }));
  const { country_code, city } = readAddress(place.addressComponents);

  return {
    name: place.displayName?.text || fallbackName || '',
    address: place.formattedAddress || null,
    phone: place.internationalPhoneNumber || place.nationalPhoneNumber || null,
    rating: place.rating || null,
    review_count: place.userRatingCount || 0,
    price_level: place.priceLevel || null,
    cuisine_type: inferCuisineType(place.types, place.primaryType),
    website: place.websiteUri || null,
    google_maps_url: place.googleMapsUri || null,
    editorial_summary: place.editorialSummary?.text || null,
    business_hours: parseBusinessHours(place.regularOpeningHours),
    hours_text: place.regularOpeningHours?.weekdayDescriptions || null,
    top_reviews: topReviews,
    types: place.types || [],
    photo_ref: place.photos?.[0]?.name || null,
    // Só a ficha (Place Details) pede estes campos; na busca por texto ficam null.
    country_code,
    city,
    timezone: place.timeZone?.id || null,
  };
}

/**
 * Idioma dos textos vindos do Google (horários legíveis, resumo editorial,
 * avaliações). O mercado é o Brasil, então o padrão é pt-BR — inglês só quando
 * a interface estiver em inglês e pedir explicitamente.
 */
const IDIOMA_PADRAO = 'pt-BR';
const IDIOMAS_ACEITOS = new Set(['pt-BR', 'en', 'es']);
const idiomaDoPedido = (lang) => (IDIOMAS_ACEITOS.has(String(lang || '')) ? String(lang) : IDIOMA_PADRAO);

/**
 * País e fuso que chegam dentro de `scraped_data`. Quem manda é o navegador,
 * num endpoint público, então só passam depois de conferidos: país com duas
 * letras, fuso que o próprio Node reconhece. 'UTC' conta como "não sabemos".
 */
function localDaFicha(scraped) {
  const out = { country_code: null, timezone: null };
  if (!scraped || typeof scraped !== 'object') return out;
  if (typeof scraped.country_code === 'string' && /^[A-Za-z]{2}$/.test(scraped.country_code)) {
    out.country_code = scraped.country_code.toUpperCase();
  }
  const tz = scraped.timezone;
  if (typeof tz === 'string' && tz.length <= 64 && tz !== 'UTC') {
    try {
      new Intl.DateTimeFormat('en-US', { timeZone: tz });
      out.timezone = tz;
    } catch { /* fuso inválido: ignora */ }
  }
  return out;
}

module.exports = { PLACE_FIELDS, parseBusinessHours, inferCuisineType, readAddress, mapPlace, idiomaDoPedido, localDaFicha };
