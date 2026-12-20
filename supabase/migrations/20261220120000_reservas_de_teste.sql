-- Bookings of a test restaurant are marked as tests by the database.
--
-- A test restaurant is a restaurant_config row with is_demo = true. Bookings
-- reach public.reservations by plain inserts and by three SQL functions
-- (book_guest_reservation, book_whatsapp_reservation, book_portal_reservation).
-- A trigger marks them all, so no caller can forget the mark, set it, or clear it.
--
-- is_seed marks the sample bookings written when a test restaurant is created.
-- demo_test_phone is the phone a visitor typed to receive WhatsApp messages;
-- it counts only after demo_test_phone_verified_at is set (the visitor replied).

ALTER TABLE public.reservations
  ADD COLUMN IF NOT EXISTS is_test boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS is_seed boolean NOT NULL DEFAULT false;

ALTER TABLE restaurant.restaurant_config
  ADD COLUMN IF NOT EXISTS demo_test_phone text,
  ADD COLUMN IF NOT EXISTS demo_test_phone_verified_at timestamptz;

-- SECURITY DEFINER: some inserts run under a user JWT, and row-level security
-- on restaurant_config could hide is_demo from them. The empty search_path and
-- the qualified names keep the function safe. An unknown restaurant is not a test.
CREATE OR REPLACE FUNCTION public.set_reservation_is_test()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  NEW.is_test := COALESCE(
    (SELECT c.is_demo FROM restaurant.restaurant_config c WHERE c.id = NEW.restaurant_id),
    false
  );
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.set_reservation_is_test() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_reservation_is_test() TO service_role;

COMMENT ON FUNCTION public.set_reservation_is_test() IS
  'Sets reservations.is_test from the restaurant''s is_demo. A caller can neither set nor clear it.';

-- UPDATE OF: only a change to is_test or restaurant_id re-reads the restaurant.
-- Other updates do not rewrite the row.
DROP TRIGGER IF EXISTS reservations_set_is_test ON public.reservations;
CREATE TRIGGER reservations_set_is_test
  BEFORE INSERT OR UPDATE OF is_test, restaurant_id ON public.reservations
  FOR EACH ROW EXECUTE FUNCTION public.set_reservation_is_test();

-- Backfill: existing bookings of test restaurants. The trigger fires on this
-- update and sets the same value.
UPDATE public.reservations r
   SET is_test = true
  FROM restaurant.restaurant_config c
 WHERE c.id = r.restaurant_id AND c.is_demo = true AND r.is_test = false;

CREATE INDEX IF NOT EXISTS reservations_is_test_idx
  ON public.reservations (restaurant_id) WHERE is_test;
