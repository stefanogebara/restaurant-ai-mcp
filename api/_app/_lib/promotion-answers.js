'use strict';

/**
 * What /api/demo/promote and /api/demo/keep-code read and answer in the same way,
 * so the page handles one set of answers.
 */

const { findOwnerRestaurant } = require('../_services/onboardingRecovery');

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// demo_token is a uuid column: another shape cannot match a row and makes the database error.
const isToken = (token) => typeof token === 'string' && UUID_RE.test(token);

const demoNotFound = (res) => res.status(404).json({ error: 'Demo not found', code: 'demo_not_found' });

const ownerHasRestaurant = (res, existing) => res.status(409).json({
  error: 'restaurant_already_exists',
  message: 'Esta conta já tem um restaurante configurado.',
  restaurant: existing ? { restaurant_id: existing.id, slug: existing.slug } : null,
});

// The test is not there to promote. After a double click or a lost answer it is
// already this owner's restaurant, and the page must lead there.
async function answerWithoutTest(res, userId, ownerHasOne = false) {
  const existing = await findOwnerRestaurant(userId);
  return existing || ownerHasOne ? ownerHasRestaurant(res, existing) : demoNotFound(res);
}

const keepRefused = (res, code) => res.status(403).json({ error: 'Not allowed to keep this restaurant', code });

module.exports = { isToken, demoNotFound, ownerHasRestaurant, answerWithoutTest, keepRefused };
