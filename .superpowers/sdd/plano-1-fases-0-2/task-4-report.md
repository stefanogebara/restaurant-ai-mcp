# Task 4 report

## Implemented
- Migration `supabase/migrations/20261220120000_reservas_de_teste.sql` (idempotent): is_test/is_seed, demo_test_phone(+verified_at), SECURITY DEFINER trigger function `public.set_reservation_is_test()` (search_path '', revoked from public/anon/authenticated, granted to service_role), trigger `BEFORE INSERT OR UPDATE OF is_test, restaurant_id`, backfill, partial index. NOT APPLIED.
- `api/_app/_lib/test-mode.js`: isTestRestaurant (throws on DB error, no failure cache, 60 s cache), verifiedTestPhone, samePhone, guestSendAllowed ({allowed:false, reason:'unknown'} on DB error + one phone-free warning), guestEmailAllowed (false on error), placeholderPhone, _resetCache.
- `demo-seeds.js`: `is_seed: true` on all 9 rows; test added. `db/reservations.js` select list gets `is_test, is_seed`.
- `scripts/schema-snapshot.json`: added the 4 new columns (needed for audit:phantom-columns, because of the select-list change).
- `scripts/test-reserva-de-teste.cjs`: written, syntax-checked, NOT RUN (needs migration). Uses PG* env vars, one transaction, rolled back, prints "3 de 3".

## Tests
- `npx jest api/_app/__tests__/test-mode.test.js` 14/14; with demo-seeds 22/22.
- Full `npx jest --forceExit`: 396 suites passed, 6763 tests passed, 0 failed.
- `npm run audit:phantom-columns`: passes (29 known, unchanged).
- TDD note: I wrote the implementation before first running the tests, so there is no RED output.

## Concerns
- Deploy order: demo-seeds now inserts `is_seed` and db/reservations.js selects `is_test, is_seed`. Both fail on production until the migration is applied. Apply the migration before promoting this code.
- Script untested against a real database; column list for the reservations insert follows other scripts (test-reservation-mutations-rpc.cjs) and restaurant_config insert uses named columns plus is_demo.
- Step 6 (apply migration, run script, audit:migrations) not done, as instructed.

## Fix round 1
- Finding 1: new `api/_app/_lib/normalize-phone.js` exports the single `normalizePhone`; `reservationWhatsAppDelivery.js` and `test-mode.js` both import it (copy removed).
- Ruling 2: `guestSendAllowed` returns `{allowed:false, reason:'unknown'}` and `guestEmailAllowed` returns `false` when restaurantId is missing/not a non-empty string; `isTestRestaurant` still returns false. New test.each for undefined/null/''/42 (also checks no DB read).
- Command: `npx jest test-mode reservation-whatsapp-delivery reservation-whatsapp-webhook voice-reservation-source voice-reservation-idempotency sandbox-voice-create-boundaries --forceExit`
- Output: Test Suites: 6 passed, 6 total; Tests: 105 passed, 105 total.
