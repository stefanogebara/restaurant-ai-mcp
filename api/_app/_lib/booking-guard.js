'use strict';

/**
 * A test booking must not land in a real panel. "Ficar com ela" can turn the test
 * restaurant into a real one while an answer is still being written.
 *
 * Only for a request that began in a test. `write` runs only if a fresh read still
 * says "test". It inserts one row and returns { inserted, ... }: the column and
 * value that identify a row this request inserted, or null. A booking locks the
 * restaurant row, as the promotion does, so a read after it sees the final state; if
 * the test ended, that one row is deleted.
 *
 * Returns null when the test ended or could not be confirmed.
 */

const { supabaseAdmin } = require('./supabase');
const { isTestRestaurant } = require('./test-mode');
const { createSecureLogger } = require('./secure-logger');

const logger = createSecureLogger('TestBookingGuard');

// A read error is not "still a test".
const stillTest = (restaurantId) => isTestRestaurant(restaurantId, { fresh: true }).catch(() => false);

async function writeInTest(restaurantId, table, write) {
  if (!(await stillTest(restaurantId))) return null;
  const result = await write();
  if (await stillTest(restaurantId)) return result;
  if (result.inserted) {
    const [column, value] = result.inserted;
    const { error } = await supabaseAdmin.from(table).delete().eq('restaurant_id', restaurantId).eq(column, value);
    if (error) logger.error('A test row could not be deleted after the promotion', { restaurantId, table, code: error.code });
  }
  return null;
}

const TEST_ENDED = 'This test has ended, so nothing was saved. Tell the guest that no booking was made.';

module.exports = { writeInTest, TEST_ENDED };
