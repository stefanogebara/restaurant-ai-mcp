'use strict';

/**
 * Is the test of this restaurant_config row over? After `demo_expires_at` the page
 * still shows the restaurant and its bookings, and the owner may keep it, but the
 * call, the chat and WhatsApp are closed. A row with no date counts as over, as in
 * the queries that ask for `demo_expires_at > now()`.
 */
const isDemoOver = (row) => !(Date.parse(row?.demo_expires_at) > Date.now());

module.exports = { isDemoOver };
