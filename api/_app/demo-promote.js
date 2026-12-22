/**
 * POST /api/demo/promote: "Ficar com ela".
 *
 * The visitor's test restaurant becomes the real restaurant of the signed-in
 * owner: the same row, the same id. Body: the body of /api/onboarding/complete,
 * with `demo_token`. Success is the same JSON or live progress as sign-up.
 *
 * public.promote_test_restaurant does the whole change in one transaction, so an
 * error leaves the test as it was. The owner comes from the login, never from the
 * body. The expiry is not checked: a visitor may come back on day 8.
 *
 * Never logs the token, a phone, an e-mail or the text of a database error: the
 * text of a refused write holds the whole row.
 */
const crypto = require('crypto');
const { supabaseAdmin } = require('./_lib/supabase');
const { setInternalCors, handlePreflight } = require('./_lib/cors');
const { createSecureLogger } = require('./_lib/secure-logger');
const { verifyAuth } = require('./_lib/auth');
const { checkAndApplyRateLimit } = require('./_lib/rate-limit');
const { canKeep, isPreview } = require('./_lib/preview-owner');
const { isPlaceholderPhone, forgetTestRestaurant } = require('./_lib/test-mode');
const { validateElevenLabsVoiceId } = require('./_lib/validation');
const { findOwnerRestaurant, runSetupStep } = require('./_services/onboardingRecovery');
const { parseOnboardingInput, buildTables, generateUniqueSlug, setupProgress, runSetupSteps } = require('./_lib/onboarding-input');
const { buildPromotionPatch } = require('./_lib/promotion-patch');

const logger = createSecureLogger('DemoPromote');

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// The valid_email CHECK of restaurant_config, stricter than the sign-up form.
const DATABASE_EMAIL_RE = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;
const WEEK = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const SHAPES = ['round', 'square']; // the check_shape rule of public.tables
const MAX_TABLES = 500;

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const isList = (value) => Array.isArray(value) && value.every(isObject);
const between = (value, min, max) => Number.isInteger(value) && value >= min && value <= max;

const given = (value) => value !== undefined && value !== null;
const isOptional = (value, check) => value === undefined || check(value);
const isBoolean = (value) => typeof value === 'boolean';

// Without areas, buildTables gives the default tables of sign-up.
function areasError(areas) {
  if (!given(areas)) return null;
  if (!isList(areas) || !areas.every((area) => isList(area.tables ?? []))) return 'invalid list of areas';
  if (!areas.every(({ name }) => typeof name === 'string' && name.trim() && name.length <= 100)) return 'invalid area name';
  const tables = areas.flatMap((area) => area.tables ?? []);
  const valid = tables.every(({ capacity, count, shape, is_fixed, is_joinable, is_fixed_seating }) => (
    between(capacity, 1, 100) && between(count, 0, MAX_TABLES) && isOptional(shape, (value) => SHAPES.includes(value))
    && [is_fixed, is_joinable, is_fixed_seating].every((value) => isOptional(value, isBoolean))));
  return valid && tables.reduce((sum, { count }) => sum + count, 0) <= MAX_TABLES ? null : 'invalid tables';
}

// parseOnboardingInput replaces hours it cannot use with a default week. Here that
// would overwrite the good hours of the row, so they are refused.
function hoursError(hours) {
  if (!given(hours)) return null;
  if (!isList(hours)) return 'invalid list of days';
  const days = hours.map(({ day }) => String(day).toLowerCase());
  if (days.length !== 7 || !WEEK.every((day) => days.includes(day))) return 'all seven days are required';
  const open = hours.filter(({ is_open }) => is_open);
  if (open.length === 0) return 'at least one open day is required';
  return open.every((day) => TIME_RE.test(day.open_time) && TIME_RE.test(day.close_time)) ? null : 'times must be HH:MM';
}

// The rule of the voice agent service. 'default' is what sign-up saves for no choice.
const voiceError = (voice) => (!voice ? null : validateElevenLabsVoiceId(voice).error || null);

// The checks of sign-up, plus what would otherwise fail inside the database.
function readSheet(body) {
  const shape = [
    ['business_hours', hoursError(body.business_hours)], ['areas', areasError(body.areas)],
    ['selected_voice_id', voiceError(body.selected_voice_id)],
  ].filter(([, reason]) => reason);
  if (shape.length > 0) return { errors: shape.map(([field, reason]) => ({ field, reason })) };

  const parsed = parseOnboardingInput(body);
  if (parsed.errors) return parsed;
  const { input } = parsed;
  const errors = [];
  if (input.email.length > 255 || !DATABASE_EMAIL_RE.test(input.email)) errors.push({ field: 'email', reason: 'invalid email format' });
  if (isPlaceholderPhone(`+${input.phone_number.replace(/\D/g, '')}`)) {
    errors.push({ field: 'phone_number', reason: 'placeholder demo phone is not a real contact number' });
  }
  if (typeof body.city === 'string' && body.city.trim().length > 100) errors.push({ field: 'city', reason: 'must be 100 characters or less' });
  if (errors.length > 0) return { errors };
  // parseOnboardingInput fills missing hours with a default week. The test
  // restaurant already has hours, so nothing sent means nothing changed.
  return { input: { ...body, ...input, businessHours: given(body.business_hours) ? input.businessHours : undefined } };
}

async function readRow(token) {
  const { data, error } = await supabaseAdmin
    .schema('restaurant')
    .from('restaurant_config')
    .select('id, restaurant_type, city, country, timezone, agent_language, ai_config, metric_profile, restaurant_profile, scraped_data, email, demo_contact_email, demo_test_phone, demo_test_phone_verified_at')
    .eq('demo_token', token)
    .eq('is_demo', true)
    .maybeSingle();
  if (error) throw error;
  return data;
}

async function newSlug(name) {
  const slug = await generateUniqueSlug(name, supabaseAdmin);
  // A name without Latin letters or digits leaves nothing to build an address from.
  return /^[a-z0-9]/.test(slug) ? slug : generateUniqueSlug('restaurante', supabaseAdmin);
}

const isSlugTaken = ({ code, message, details }) => code === '23505' && /slug/.test(`${message} ${details}`);

// One more try after a deadlock, and one more with another slug. Both errors undo
// the whole transaction. After any other error nobody knows, so there is no retry.
async function promote(args) {
  const retried = new Set();
  for (;;) {
    const { data, error } = await supabaseAdmin.rpc('promote_test_restaurant', args);
    if (!error) return data?.status;
    const reason = error.code === '40P01' ? 'deadlock' : isSlugTaken(error) ? 'slug' : null;
    if (!reason || retried.has(reason)) throw error;
    retried.add(reason);
    if (reason === 'slug') {
      args.p_patch.slug = `${args.p_patch.slug.slice(0, 40)}-${crypto.randomBytes(3).toString('hex')}`;
    }
  }
}

// The restaurant is already the owner's: a step that throws is a failed step, which
// the recovery screen can repeat, and never "could not keep the restaurant".
async function setupStep(config, step) {
  try {
    return await runSetupStep(config, step);
  } catch {
    logger.error('Setup step failed after the promotion', { step, restaurantId: config.id });
    return { status: 'failed' };
  }
}

// The test is not there to promote. After a double click or a lost answer it is
// already this owner's restaurant, and the page must lead there.
async function answerWithoutTest(res, userId, ownerHasOne = false) {
  const existing = await findOwnerRestaurant(userId);
  if (!existing && !ownerHasOne) return res.status(404).json({ error: 'Demo not found', code: 'demo_not_found' });
  return res.status(409).json({
    error: 'restaurant_already_exists',
    message: 'Esta conta já tem um restaurante configurado.',
    restaurant: existing ? { restaurant_id: existing.id, slug: existing.slug } : null,
  });
}

module.exports = async (req, res) => {
  setInternalCors(req, res);
  if (handlePreflight(req, res)) return;
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  if (await checkAndApplyRateLimit(req, res, 'demo_promote')) return;

  const auth = await verifyAuth(req);
  if (auth.error) return res.status(auth.status).json({ error: auth.error });
  const userId = auth.user?.sub || auth.user?.id;
  if (!userId) return res.status(401).json({ error: 'Unauthorized' });

  const progress = setupProgress(req, res);
  try {
    const body = isObject(req.body) ? req.body : {};
    const token = body.demo_token;
    // demo_token is a uuid column: another shape cannot match a row and makes the database error.
    if (typeof token !== 'string' || !UUID_RE.test(token)) {
      return res.status(404).json({ error: 'Demo not found', code: 'demo_not_found' });
    }

    const { errors, input } = readSheet({ ...body, customer_email: auth.user.email || body.customer_email });
    if (errors) {
      const [first] = errors;
      return res.status(400).json({ error: `Invalid ${first.field}: ${first.reason}`, ...first, details: errors });
    }

    const row = await readRow(token);
    if (!row) return await answerWithoutTest(res, userId);

    const keep = await canKeep(row);
    if (!keep.allowed) return res.status(403).json({ error: 'Not allowed to keep this restaurant', code: keep.reason });
    // A preview needs a proof tied to this account, and that step does not exist yet.
    if (isPreview(row)) return res.status(403).json({ error: 'Not allowed to keep this restaurant', code: 'lead_code_required' });

    const tables = buildTables(input.areas);
    const patch = buildPromotionPatch(row, { ...input, tables, slug: await newSlug(input.restaurant_name) });
    const status = await promote({
      p_token: token, p_owner: userId, p_customer_email: input.customer_email, p_patch: patch, p_tables: tables,
    });
    if (status === 'owner_has_restaurant') return await answerWithoutTest(res, userId, true);
    if (status === 'not_found') return await answerWithoutTest(res, userId);
    if (status !== 'promoted') throw new Error('Unknown promotion status');

    forgetTestRestaurant(row.id);
    logger.info('Test restaurant promoted', { restaurantId: row.id });

    const bookingUrl = `/book/${patch.slug}`;
    progress.step('restaurant', 'ok', {
      restaurant_id: row.id, booking_url: bookingUrl,
      tables: tables.length, seats: tables.reduce((sum, { capacity }) => sum + capacity, 0),
    });
    const { setup, voiceAgentId, trialEnd } = await runSetupSteps({
      restaurantId: row.id, userId, language: patch.agent_language, progress, runStep: setupStep,
    });
    return progress.finish({
      success: true,
      restaurant: {
        restaurant_id: row.id,
        restaurant_name: patch.restaurant_name,
        slug: patch.slug,
        booking_url: bookingUrl,
        record_id: row.id,
        tables_created: tables.length,
        ai_config_saved: true,
        trial_active: setup.subscription === 'ok',
        trial_end: trialEnd,
        voice_agent_id: voiceAgentId,
      },
      setup,
    });
  } catch (error) {
    logger.error('Promotion failed', { code: error?.code || 'unknown' });
    if (progress.open) return progress.fail('Could not finish setup in this connection');
    return res.status(500).json({ error: 'Could not keep the restaurant' });
  }
};
