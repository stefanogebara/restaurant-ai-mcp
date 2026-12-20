-- Guest changes follow the one slot rule, with the one-hour notice.
--
-- mutate_guest_reservation (guest changes on the booking link, WhatsApp and
-- Google) kept its own copy of the slot checks, written before the notice of
-- 20261116120000. On 19/12/2026 a guest could not book a time 30 minutes away
-- on any channel, but could move an existing booking there on all three.
-- Repro: scripts/auditoria-reservas/r12-alteracao-aviso.cjs.
--
-- guest_slot_rule is the rule with two more inputs: a booking whose own seats
-- are left out of the seat count (the booking being changed), and whether the
-- notice applies. guest_slot_status keeps its signature and grants and calls
-- it (book_guest_reservation, book_whatsapp_reservation and check_guest_slots
-- are unchanged). mutate_guest_reservation calls guest_slot_rule in place of
-- its copy; the notice applies when the date or time changes, so a party
-- change at the same start is still checked for seats, hours and limits only.
-- Its other checks (ownership, status, the retry exit, the booking's tables)
-- are unchanged. Service role only.
CREATE FUNCTION public.guest_slot_rule(
  p_config restaurant.restaurant_config,
  p_date date,
  p_time time without time zone,
  p_party_size integer,
  p_exclude_id uuid,
  p_notice boolean
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_capacity integer;
  v_reserved integer;
  v_duration integer;
  v_start timestamp without time zone;
  v_day date;
  v_hours jsonb;
  v_periods jsonb;
  v_period jsonb;
  v_open_text text;
  v_close_text text;
  v_open timestamp without time zone;
  v_close timestamp without time zone;
  v_inside boolean := false;
  v_admitted boolean := false;
BEGIN
  -- Date and time are wall times in the restaurant's zone. An unknown zone
  -- makes AT TIME ZONE raise; reading pg_timezone_names instead cost ~20 ms a
  -- call (it lists every zone), too slow for a 500-slot availability check.
  IF p_config.timezone IS NULL THEN
    RETURN jsonb_build_object('status', 'timezone_unavailable');
  END IF;
  BEGIN
    PERFORM now() AT TIME ZONE p_config.timezone;
  EXCEPTION WHEN invalid_parameter_value THEN
    RETURN jsonb_build_object('status', 'timezone_unavailable');
  END;
  v_start := p_date + p_time;
  IF v_start < (now() AT TIME ZONE p_config.timezone) THEN
    RETURN jsonb_build_object('status', 'past_slot');
  END IF;
  -- One hour of notice before a new start, on every guest channel. A missing
  -- p_notice means the notice applies.
  IF coalesce(p_notice, true) AND v_start < (now() AT TIME ZONE p_config.timezone) + interval '60 minutes' THEN
    RETURN jsonb_build_object('status', 'too_soon');
  END IF;
  IF coalesce(p_config.reservation_settings->>'advance_booking_days', '') ~ '^[0-9]{1,5}$'
    AND p_date > (now() AT TIME ZONE p_config.timezone)::date
      + (p_config.reservation_settings->>'advance_booking_days')::integer
  THEN
    RETURN jsonb_build_object('status', 'too_far');
  END IF;

  -- This day's service, plus an overnight service opened yesterday. Each split
  -- service period is checked on its own; the last seating is 90 minutes
  -- before close (the rule of the JavaScript validator).
  FOR v_day IN SELECT p_date UNION ALL SELECT p_date - 1 LOOP
    v_hours := NULL;
    IF jsonb_typeof(p_config.business_hours) = 'array' THEN
      SELECT value INTO v_hours FROM jsonb_array_elements(p_config.business_hours) AS value
        WHERE lower(value->>'day') = lower(btrim(to_char(v_day, 'Day'))) LIMIT 1;
    ELSE
      v_hours := p_config.business_hours -> lower(btrim(to_char(v_day, 'Day')));
    END IF;
    IF jsonb_typeof(v_hours) IS DISTINCT FROM 'object'
      OR coalesce(v_hours->>'is_open', v_hours->>'isOpen', 'true') = 'false' THEN CONTINUE; END IF;
    v_periods := CASE WHEN jsonb_typeof(v_hours->'periods') = 'array'
      THEN v_hours->'periods' ELSE jsonb_build_array(v_hours) END;
    FOR v_period IN SELECT value FROM jsonb_array_elements(v_periods) AS value LOOP
      v_open_text := coalesce(v_period->>'open_time', v_period->>'open');
      v_close_text := coalesce(v_period->>'close_time', v_period->>'close');
      IF coalesce(v_open_text, '') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
        OR coalesce(v_close_text, '') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' THEN CONTINUE; END IF;
      v_open := v_day + v_open_text::time; v_close := v_day + v_close_text::time;
      IF v_close <= v_open THEN v_close := v_close + interval '1 day'; END IF;
      IF v_start >= v_open AND v_start < v_close THEN v_inside := true; END IF;
      IF v_start >= v_open AND v_start + interval '90 minutes' <= v_close THEN v_admitted := true; EXIT; END IF;
    END LOOP;
    IF v_admitted THEN EXIT; END IF;
  END LOOP;
  IF NOT v_admitted THEN
    RETURN jsonb_build_object('status', CASE WHEN v_inside THEN 'too_late' ELSE 'outside_hours' END);
  END IF;

  IF coalesce(p_config.reservation_settings->>'max_party_size', '') ~ '^[0-9]{1,5}$'
    AND p_party_size > (p_config.reservation_settings->>'max_party_size')::integer
  THEN
    RETURN jsonb_build_object('status', 'party_too_large');
  END IF;

  -- Aggregate seats: every seat-holding booking from every channel, with or
  -- without a table, overlapping the sitting (previous, same and next day),
  -- except the booking being changed: its own seats are not in the way.
  SELECT coalesce(sum(t.capacity), 0)::integer INTO v_capacity
    FROM public.tables AS t
   WHERE t.restaurant_id = p_config.id AND t.is_active = true;
  v_duration := greatest(30, least(coalesce(p_config.average_dining_duration_minutes, 90), 360));
  SELECT coalesce(sum(r.party_size), 0)::integer INTO v_reserved
    FROM public.reservations AS r
   WHERE r.restaurant_id = p_config.id
     AND r.id IS DISTINCT FROM p_exclude_id
     AND lower(r.status) IN ('confirmed', 'seated', 'pending')
     AND r.date BETWEEN p_date - 1 AND p_date + 1
     AND (r.date + r.time) < v_start + v_duration * interval '1 minute'
     AND (r.date + r.time) + v_duration * interval '1 minute' > v_start;
  IF v_capacity <= 0 OR v_reserved + p_party_size > v_capacity THEN
    RETURN jsonb_build_object('status', 'unavailable',
      'seats_available', greatest(0, v_capacity - v_reserved));
  END IF;
  RETURN jsonb_build_object('status', 'ok', 'seats_available', v_capacity - v_reserved);
END;
$$;

REVOKE ALL ON FUNCTION public.guest_slot_rule(restaurant.restaurant_config, date, time without time zone, integer, uuid, boolean)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.guest_slot_rule(restaurant.restaurant_config, date, time without time zone, integer, uuid, boolean)
  TO service_role;

-- A new booking: every seat counts and the notice applies.
CREATE OR REPLACE FUNCTION public.guest_slot_status(
  p_config restaurant.restaurant_config,
  p_date date,
  p_time time without time zone,
  p_party_size integer
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  RETURN public.guest_slot_rule(p_config, p_date, p_time, p_party_size, NULL, true);
END;
$$;

REVOKE ALL ON FUNCTION public.guest_slot_status(restaurant.restaurant_config, date, time without time zone, integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.guest_slot_status(restaurant.restaurant_config, date, time without time zone, integer)
  TO service_role;

CREATE OR REPLACE FUNCTION public.mutate_guest_reservation(
  p_restaurant_id uuid, p_customer_phone text, p_reservation_id text,
  p_action text, p_changes jsonb DEFAULT '{}'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_config restaurant.restaurant_config%ROWTYPE;
  v_row public.reservations%ROWTYPE;
  v_error text;
  v_changed boolean := false;
  v_date date;
  v_time time without time zone;
  v_party integer;
  v_start timestamp without time zone;
  v_slot jsonb;
  v_duration integer;
  v_assigned_count integer;
  v_assigned_capacity bigint;
  v_assigned_tables jsonb;
  v_table jsonb;
  v_previous_table jsonb;
  v_pair_valid boolean;
BEGIN
  <<work>>
  BEGIN
    IF p_restaurant_id IS NULL OR p_customer_phone IS NULL
      OR p_customer_phone !~ '^[1-9][0-9]{7,14}$'
      OR nullif(p_reservation_id, '') IS NULL OR length(p_reservation_id) > 120
      OR p_reservation_id ~ '[[:space:]]'
    THEN v_error := 'verification_failed'; EXIT work; END IF;
    -- Check type separately: planner evaluation order must not allow
    -- jsonb_object_keys to throw for a scalar or array from a direct caller.
    IF jsonb_typeof(p_changes) IS DISTINCT FROM 'object' THEN
      v_error := 'invalid_input'; EXIT work;
    END IF;
    IF p_action IS NULL OR p_action NOT IN ('verify', 'modify', 'cancel')
      OR EXISTS (SELECT 1 FROM jsonb_object_keys(p_changes) AS k(key)
        WHERE k.key NOT IN ('date', 'time', 'party_size'))
      OR (p_action <> 'modify' AND p_changes <> '{}'::jsonb)
      OR (p_action = 'modify' AND p_changes = '{}'::jsonb)
    THEN v_error := 'invalid_input'; EXIT work; END IF;

    SELECT c.* INTO v_config FROM restaurant.restaurant_config c
      WHERE c.id = p_restaurant_id AND c.is_active = true FOR UPDATE;
    IF NOT FOUND THEN v_error := 'restaurant_unavailable'; EXIT work; END IF;

    BEGIN
      SELECT r.* INTO STRICT v_row FROM public.reservations r
        WHERE r.restaurant_id = p_restaurant_id AND r.reservation_id = p_reservation_id
          AND length(r.customer_phone) <= 40 AND r.customer_phone ~ '^\+?[0-9 ().-]+$'
          AND regexp_replace(r.customer_phone, '[^0-9]', '', 'g') = p_customer_phone
        FOR UPDATE;
    EXCEPTION WHEN no_data_found OR too_many_rows THEN
      v_error := 'verification_failed'; EXIT work;
    END;
    IF p_action = 'verify' THEN EXIT work; END IF;
    IF p_action = 'cancel' AND lower(v_row.status) = 'cancelled' THEN EXIT work; END IF;
    IF v_row.status IS NULL OR lower(v_row.status) NOT IN ('confirmed', 'pending') THEN
      v_error := 'invalid_status'; EXIT work;
    END IF;
    IF p_action = 'cancel' THEN
      UPDATE public.reservations SET status = 'cancelled', table_ids = '{}'
        WHERE id = v_row.id AND restaurant_id = p_restaurant_id RETURNING * INTO v_row;
      v_changed := true; EXIT work;
    END IF;

    v_date := v_row.date; v_time := v_row.time; v_party := v_row.party_size;
    IF p_changes ? 'date' THEN
      IF jsonb_typeof(p_changes->'date') IS DISTINCT FROM 'string'
        OR (p_changes->>'date') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
      THEN v_error := 'invalid_date'; EXIT work; END IF;
      BEGIN v_date := (p_changes->>'date')::date;
      EXCEPTION WHEN invalid_datetime_format OR datetime_field_overflow THEN
        v_error := 'invalid_date'; EXIT work;
      END;
    END IF;
    IF p_changes ? 'time' THEN
      IF jsonb_typeof(p_changes->'time') IS DISTINCT FROM 'string'
        OR length(p_changes->>'time') <> 5
        OR (p_changes->>'time') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
      THEN v_error := 'invalid_time'; EXIT work; END IF;
      v_time := (p_changes->>'time')::time;
    END IF;
    IF p_changes ? 'party_size' THEN
      IF jsonb_typeof(p_changes->'party_size') NOT IN ('number', 'string')
        OR coalesce(p_changes->>'party_size', '') !~ '^[0-9]{1,3}$'
      THEN v_error := 'invalid_party_size'; EXIT work; END IF;
      v_party := (p_changes->>'party_size')::integer;
      IF v_party < 1 OR v_party > 100 THEN
        v_error := 'invalid_party_size'; EXIT work;
      END IF;
    END IF;
    IF v_date IS NULL OR v_time IS NULL OR v_party IS NULL OR v_party < 1 OR v_party > 100 THEN
      v_error := 'invalid_input'; EXIT work;
    END IF;
    -- A retry of the committed change is a read-only success, even if the
    -- booking now occupies the last seats or its start time has since passed.
    IF v_date = v_row.date AND v_time = v_row.time AND v_party = v_row.party_size THEN EXIT work; END IF;
    -- The one slot rule, as for a new booking, without this booking's own
    -- seats. The one-hour notice applies only to a new start: a party change
    -- at the same date and time is checked for seats, hours and limits only.
    v_slot := public.guest_slot_rule(v_config, v_date, v_time, v_party, v_row.id,
      v_date IS DISTINCT FROM v_row.date OR v_time IS DISTINCT FROM v_row.time);
    IF v_slot->>'status' IS DISTINCT FROM 'ok' THEN
      v_error := coalesce(v_slot->>'status', 'unavailable'); EXIT work;
    END IF;
    v_start := v_date + v_time;
    v_duration := greatest(30, least(coalesce(v_config.average_dining_duration_minutes, 90), 360));

    -- Existing native bookings carry physical table assignments. Keep the
    -- exact assignment only when it remains usable; aggregate spare seats do
    -- not prove that these tables fit or are free. No new assignment is chosen.
    IF coalesce(cardinality(v_row.table_ids), 0) > 0 THEN
      IF cardinality(v_row.table_ids) > 3 OR cardinality(v_row.table_ids) <> (
        SELECT count(DISTINCT id) FROM unnest(v_row.table_ids) AS ids(id)
      ) THEN v_error := 'unavailable'; EXIT work; END IF;
      -- Hold table metadata stable until commit, in deterministic ID order.
      -- Independent voice creation does not take this or the restaurant lock.
      PERFORM 1 FROM public.tables t WHERE t.restaurant_id = p_restaurant_id
        AND t.id::text = ANY(v_row.table_ids::text[]) ORDER BY t.id FOR SHARE;
      SELECT count(*), coalesce(sum(t.capacity), 0), jsonb_agg(jsonb_build_object(
        'id', t.id::text, 'is_fixed', coalesce(t.is_fixed, false),
        'adjacent_tables', coalesce(to_jsonb(t.adjacent_tables), '[]'::jsonb),
        'combination_group', t.combination_group,
        'location', coalesce(nullif(t.location, ''), 'Main'))
        ORDER BY array_position(v_row.table_ids::text[], t.id::text))
      INTO v_assigned_count, v_assigned_capacity, v_assigned_tables
      FROM public.tables t WHERE t.restaurant_id = p_restaurant_id AND t.is_active = true
        AND t.capacity > 0 AND t.id::text = ANY(v_row.table_ids::text[]);
      IF v_assigned_count <> cardinality(v_row.table_ids) OR v_assigned_capacity < v_party THEN
        v_error := 'unavailable'; EXIT work;
      END IF;
      -- Match db/tables.js canCombineTables: fixed tables cannot combine;
      -- explicit adjacency wins, then two explicit groups, then location.
      -- Preserve original table order, including the native three-table chain.
      IF v_assigned_count > 1 THEN
        FOR v_table IN SELECT value FROM jsonb_array_elements(v_assigned_tables) LOOP
          IF (v_table->>'is_fixed')::boolean THEN v_error := 'unavailable'; EXIT work; END IF;
          IF v_previous_table IS NOT NULL THEN
            IF jsonb_array_length(v_previous_table->'adjacent_tables') > 0
              OR jsonb_array_length(v_table->'adjacent_tables') > 0 THEN
              v_pair_valid := (v_previous_table->'adjacent_tables') ? (v_table->>'id')
                OR (v_table->'adjacent_tables') ? (v_previous_table->>'id');
            ELSIF nullif(v_previous_table->>'combination_group', '') IS NOT NULL
              AND nullif(v_table->>'combination_group', '') IS NOT NULL THEN
              v_pair_valid := v_previous_table->>'combination_group' = v_table->>'combination_group';
            ELSE
              v_pair_valid := v_previous_table->>'location' = v_table->>'location';
            END IF;
            IF NOT v_pair_valid THEN v_error := 'unavailable'; EXIT work; END IF;
          END IF;
          v_previous_table := v_table;
        END LOOP;
      END IF;
      IF EXISTS (SELECT 1 FROM public.reservations r
        WHERE r.restaurant_id = p_restaurant_id AND r.id <> v_row.id
          AND lower(r.status) IN ('confirmed', 'seated', 'pending')
          AND r.date BETWEEN v_date - 1 AND v_date + 1
          AND (r.date + r.time) < v_start + v_duration * interval '1 minute'
          AND (r.date + r.time) + v_duration * interval '1 minute' > v_start
          AND r.table_ids::text[] && v_row.table_ids::text[]
      ) THEN v_error := 'unavailable'; EXIT work; END IF;
    END IF;

    -- Retain identity, guest data, and the validated original assignment.
    -- Previously unassigned bookings remain under aggregate-seat admission.
    UPDATE public.reservations SET date = v_date, time = v_time, party_size = v_party
      WHERE id = v_row.id AND restaurant_id = p_restaurant_id RETURNING * INTO v_row;
    v_changed := true;
  END work;

  IF v_error IS NOT NULL THEN
    RETURN jsonb_build_object('success', false, 'changed', false, 'reservation', NULL,
      'error', jsonb_build_object('code', v_error));
  END IF;
  RETURN jsonb_build_object('success', true, 'changed', v_changed, 'error', NULL, 'reservation', jsonb_build_object(
    'id', v_row.id, 'reservation_id', v_row.reservation_id, 'restaurant_id', v_row.restaurant_id,
    'customer_name', v_row.customer_name, 'customer_phone', v_row.customer_phone,
    'date', v_row.date, 'time', to_char(v_row.time, 'HH24:MI'), 'party_size', v_row.party_size,
    'status', v_row.status, 'table_ids', coalesce(to_jsonb(v_row.table_ids), '[]'::jsonb),
    'special_requests', v_row.special_requests));
END;
$$;

REVOKE ALL ON FUNCTION public.mutate_guest_reservation(uuid, text, text, text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mutate_guest_reservation(uuid, text, text, text, jsonb) TO service_role;
