-- The host asks the one slot rule without the one-hour notice.
--
-- Since 20/12/2026 the host's new booking and the host's change to a booking
-- (POST /api/reservations, action create and modify) ask the slot rule that
-- every guest channel asks, through check_guest_slots. That rule includes the
-- guest's one-hour notice, so the host could not book a guest who calls 30
-- minutes ahead, nor push a late guest's booking by 15 minutes.
-- Repro: scripts/auditoria-reservas/r16-anfitriao-alteracao.cjs (case "guest
-- running late") and r15-anfitriao-pos-meia-noite.cjs (case "30 minutes ahead").
-- Decision of 21/12/2026: the host is free of the notice; every other check
-- stays (past, window, hours per service period, party limit, seats).
--
-- check_host_slots is check_guest_slots with the notice off: the same input
-- checks and answers, and guest_slot_rule(config, date, time, party, NULL,
-- false) in place of guest_slot_status. check_guest_slots and every guest
-- channel are unchanged. Read only. Service role only (the API checks the
-- host's login and restaurant before it asks).
CREATE FUNCTION public.check_host_slots(
  p_restaurant_id uuid,
  p_party_size integer,
  p_starts text[]
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_config restaurant.restaurant_config%ROWTYPE;
  v_start text;
  v_date date;
  v_slots jsonb := '[]'::jsonb;
BEGIN
  IF p_restaurant_id IS NULL OR p_party_size IS NULL OR p_party_size < 1 OR p_party_size > 100
    OR p_starts IS NULL OR cardinality(p_starts) > 2000
  THEN
    RETURN jsonb_build_object('status', 'invalid_input');
  END IF;

  SELECT c.* INTO v_config
    FROM restaurant.restaurant_config AS c
   WHERE c.id = p_restaurant_id AND c.is_active = true;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'restaurant_unavailable');
  END IF;

  FOREACH v_start IN ARRAY p_starts LOOP
    v_date := NULL;
    IF v_start ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T([01][0-9]|2[0-3]):[0-5][0-9]$' THEN
      BEGIN
        v_date := left(v_start, 10)::date;
      EXCEPTION WHEN invalid_datetime_format OR datetime_field_overflow THEN
        v_date := NULL;
      END;
    END IF;
    IF v_date IS NULL THEN
      v_slots := v_slots || jsonb_build_array(jsonb_build_object('start', v_start, 'status', 'invalid_input'));
      CONTINUE;
    END IF;
    v_slots := v_slots || jsonb_build_array(
      public.guest_slot_rule(v_config, v_date, right(v_start, 5)::time, p_party_size, NULL, false)
        || jsonb_build_object('date', v_date, 'time', right(v_start, 5)));
  END LOOP;

  RETURN jsonb_build_object('status', 'ok', 'slots', v_slots);
END;
$$;
REVOKE ALL ON FUNCTION public.check_host_slots(uuid, integer, text[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.check_host_slots(uuid, integer, text[]) TO service_role;
