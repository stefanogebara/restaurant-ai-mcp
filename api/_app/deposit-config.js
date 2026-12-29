const { supabaseAdmin } = require('./_lib/supabase');
const { verifyAuth } = require('./_lib/auth');
const { setInternalCors, handlePreflight } = require('./_lib/cors');
const { checkAndApplyRateLimit } = require('./_lib/rate-limit');
const { createSecureLogger } = require('./_lib/secure-logger');
const { inlineCheckSubscription } = require('./_lib/subscription-middleware');
const { triggerKbSync } = require('./_lib/kb-sync-trigger');

const logger = createSecureLogger('DepositConfig');

module.exports = async (req, res) => {
  setInternalCors(req, res);
  if (handlePreflight(req, res)) return;

  const rateLimited = await checkAndApplyRateLimit(req, res, 'api');
  if (rateLimited) return;

  const authResult = await verifyAuth(req, { required: true });
  if (authResult.error) {
    return res.status(authResult.status || 401).json({
      success: false,
      error: authResult.error,
    });
  }
  req.user = authResult.user;
  const restaurantId = req.user.restaurant_id;

  if (!restaurantId) {
    return res.status(400).json({ success: false, error: 'No restaurant associated with account' });
  }

  // Subscription check
  const subBlocked = await inlineCheckSubscription(restaurantId, res);
  if (subBlocked) return;

  try {
    if (req.method === 'GET') {
      return await handleGet(restaurantId, res);
    }
    if (req.method === 'PATCH') {
      // The deposit is the restaurant's money policy: same rule as charging one.
      if (req.user.role !== 'owner') {
        return res.status(403).json({ success: false, code: 'owner_required', error: 'Only the restaurant owner can change the deposit.' });
      }
      return await handlePatch(restaurantId, req, res);
    }
    return res.status(405).json({ success: false, error: 'Method not allowed' });
  } catch (error) {
    logger.error('Deposit config error:', error.message);
    return res.status(500).json({ success: false, error: 'Internal error' });
  }
};

async function handleGet(restaurantId, res) {
  const { data, error } = await supabaseAdmin
    .schema('restaurant')
    .from('restaurant_config')
    .select('deposit_config')
    .eq('id', restaurantId)
    .single();

  if (error) {
    return res.status(500).json({ success: false, error: 'Failed to fetch deposit config' });
  }

  return res.status(200).json({
    success: true,
    deposit_config: data.deposit_config || { enabled: false },
  });
}

async function handlePatch(restaurantId, req, res) {
  const { enabled, type, amount, currency } = req.body || {};

  // Validate
  if (typeof enabled !== 'boolean') {
    return res.status(400).json({ success: false, error: 'enabled must be a boolean' });
  }

  if (enabled) {
    if (!type || !['flat', 'per_person'].includes(type)) {
      return res.status(400).json({ success: false, error: 'type must be "flat" or "per_person"' });
    }
    const parsedAmount = parseFloat(amount);
    if (isNaN(parsedAmount) || parsedAmount < 1 || parsedAmount > 500) {
      return res.status(400).json({ success: false, error: 'amount must be between 1 and 500' });
    }
  }

  // Optional currency override — restaurant can pick e.g. 'usd' even if
  // their country defaults to BRL (think: Argentinian beachfront place
  // billing US tourists). Validated against a shortlist of currencies
  // the platform actually supports end-to-end.
  let normalisedCurrency;
  if (currency !== undefined && currency !== null && currency !== '') {
    if (typeof currency !== 'string' || !/^[a-z]{3}$/i.test(currency)) {
      return res.status(400).json({ success: false, error: 'currency must be a 3-letter ISO code' });
    }
    const code = currency.toLowerCase();
    if (!['usd', 'eur', 'brl', 'gbp', 'cad', 'aud', 'mxn'].includes(code)) {
      return res.status(400).json({
        success: false,
        error: 'currency must be one of: usd, eur, brl, gbp, cad, aud, mxn',
      });
    }
    normalisedCurrency = code;
  }

  // Read existing config so that disabling doesn't wipe type/amount
  const { data: existing } = await supabaseAdmin
    .schema('restaurant')
    .from('restaurant_config')
    .select('deposit_config')
    .eq('id', restaurantId)
    .single();

  const currentConfig = existing?.deposit_config || { enabled: false, type: 'flat', amount: 0 };

  const config = enabled
    ? {
        ...currentConfig,
        enabled: true,
        type,
        amount: parseFloat(amount),
        ...(normalisedCurrency ? { currency: normalisedCurrency } : {}),
      }
    : { ...currentConfig, enabled: false };

  const { error } = await supabaseAdmin
    .schema('restaurant')
    .from('restaurant_config')
    .update({ deposit_config: config })
    .eq('id', restaurantId);

  if (error) {
    return res.status(500).json({ success: false, error: 'Failed to update deposit config' });
  }

  logger.info('deposit_config updated', { restaurantId, enabled });

  // Sync KB so the voice agent can quote current deposit policy on calls.
  const kbSync = await triggerKbSync(restaurantId, { reason: 'deposit_config' });

  return res.status(200).json({
    success: true,
    deposit_config: config,
    kb_synced: kbSync.success,
  });
}
