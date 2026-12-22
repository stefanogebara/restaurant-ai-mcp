/**
 * POST /api/demo/keep-code: the code that lets a signed-in account keep a preview.
 *
 * Body: { demo_token, check? }. Without `check`, the account gets six digits, which
 * the lead sends from the WhatsApp that verified this demo (_lib/keep-proof.js).
 * With `check: true`, only whether that happened for THIS account; nothing is written.
 * No answer says that another account asked.
 *
 * The owner comes from the login. The expiry is not checked, as in demo-promote.js.
 * Never logs the token, the code, a phone or an e-mail.
 */
const { setInternalCors, handlePreflight } = require('./_lib/cors');
const { createSecureLogger } = require('./_lib/secure-logger');
const { verifyAuth } = require('./_lib/auth');
const { checkRateLimit } = require('./_lib/rate-limit');
const { canKeep, isPreview } = require('./_lib/preview-owner');
const { readKeepRow, isConfirmed, codeFor } = require('./_lib/keep-proof');
const { findOwnerRestaurant } = require('./_services/onboardingRecovery');
const { isToken, demoNotFound, ownerHasRestaurant, answerWithoutTest, keepRefused } = require('./_lib/promotion-answers');

const logger = createSecureLogger('DemoKeepCode');
const ATTEMPTS = 3;

module.exports = async (req, res) => {
  setInternalCors(req, res);
  if (handlePreflight(req, res)) return;
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const auth = await verifyAuth(req);
  if (auth.error) return res.status(auth.status).json({ error: auth.error });
  const userId = auth.user?.sub || auth.user?.id;
  if (!userId) return res.status(401).json({ error: 'Unauthorized' });

  const { demo_token: token, check } = req.body || {};
  if (check !== undefined && check !== true) return res.status(400).json({ error: 'check must be true or absent', code: 'invalid_request' });
  const limit = await checkRateLimit(userId, check ? 'demo_keep_code_check' : 'demo_keep_code');
  if (!limit.allowed) {
    res.setHeader('Retry-After', limit.resetSeconds);
    return res.status(429).json({ error: 'Too Many Requests', message: limit.message, retryAfter: limit.resetSeconds });
  }

  try {
    if (!isToken(token)) return demoNotFound(res);
    // Again when the row changed between the read and the write, as in a double click.
    for (let attempt = 0; attempt < ATTEMPTS; attempt += 1) {
      const row = await readKeepRow('demo_token', token);
      if (!row) return await answerWithoutTest(res, userId);
      if (!isPreview(row)) return res.status(400).json({ error: 'This restaurant needs no code', code: 'not_needed' });
      const existing = await findOwnerRestaurant(userId);
      if (existing) return ownerHasRestaurant(res, existing);
      const keep = await canKeep(row);
      if (!keep.allowed) return keepRefused(res, keep.reason);
      if (check) return res.status(200).json({ confirmed: isConfirmed(row, userId) });
      const answer = await codeFor(row, userId);
      if (answer) return res.status(200).json(answer);
    }
    throw new Error('The row kept changing');
  } catch (error) {
    logger.error('Keep code failed', { code: error?.code || 'unknown' });
    return res.status(500).json({ error: 'Could not get the code' });
  }
};
