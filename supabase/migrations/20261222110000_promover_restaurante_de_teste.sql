-- "Ficar com ela": a test restaurant becomes the real restaurant of a logged-in
-- owner. The same row stays; there is no second restaurant and no copy step.
--
-- Everything is one transaction: the test data goes, the example tables are
-- replaced, the confirmed fields are written, the owner is set and the setup
-- steps of the sign-up are created. An error leaves the test as it was.
--
-- demo_test_code is the four-digit code the page shows. The visitor sends it
-- from their WhatsApp, and that proves the phone (api/_app/demo-send-whatsapp.js).
--
-- A preview is a test restaurant that we made for a sales lead. Only the account
-- that the lead confirmed can keep it (api/_app/_lib/keep-proof.js):
--   demo_keep_owner         the account that asked last
--   demo_keep_code          the four digits it was shown, until the lead sends them
--   demo_keep_confirmed_at  when the lead sent them from the verified WhatsApp
--
-- Apply this before the deploy of the code that reads these four columns
-- (demo-send-whatsapp.js, demo-keep-code.js, _lib/test-mode.js and
-- _lib/keep-proof.js in api/_app).
--
-- To undo (it does not turn a promoted restaurant back into a test), first
-- revert that code and deploy. Then run:
--   DROP FUNCTION public.promote_test_restaurant(uuid, uuid, text, jsonb, jsonb);
--   ALTER TABLE restaurant.restaurant_config DROP COLUMN demo_test_code,
--     DROP COLUMN demo_keep_owner, DROP COLUMN demo_keep_code, DROP COLUMN demo_keep_confirmed_at;
BEGIN;
SET LOCAL lock_timeout = '5s';

ALTER TABLE restaurant.restaurant_config
  ADD COLUMN IF NOT EXISTS demo_test_code text,
  ADD COLUMN IF NOT EXISTS demo_keep_owner uuid,
  ADD COLUMN IF NOT EXISTS demo_keep_code text,
  ADD COLUMN IF NOT EXISTS demo_keep_confirmed_at timestamptz;

-- Returns {"status": "promoted", "restaurant_id": …}, or changes nothing and
-- returns {"status": "owner_has_restaurant"}, {"status": "not_found"} or, for a
-- preview whose lead did not confirm p_owner, {"status": "lead_code_required"}.
-- The expiry of the test is not checked: a visitor may come back on day 8.
--
-- The lists of deleted and kept tables are explained and checked in
-- scripts/prova-promocao.cjs. A new table with a restaurant key must enter one.
CREATE FUNCTION public.promote_test_restaurant(
  p_token uuid, p_owner uuid, p_customer_email text, p_patch jsonb, p_tables jsonb
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
  v_id uuid;
  v_country text;
  v_preview boolean;
  v_confirmed boolean;
  v_columns text;
BEGIN
  IF p_token IS NULL OR p_owner IS NULL OR p_customer_email IS NULL THEN
    RAISE EXCEPTION 'Missing promotion identity';
  END IF;
  -- The example tables are deleted below, and a restaurant without tables
  -- cannot take a booking.
  IF p_tables IS NULL OR jsonb_typeof(p_tables) <> 'array' OR p_tables = '[]' THEN
    RAISE EXCEPTION 'Missing tables';
  END IF;
  SELECT string_agg(key, ', ' ORDER BY key) INTO v_columns
    FROM jsonb_object_keys(COALESCE(p_patch, '{}')) AS key
   WHERE key <> ALL (ARRAY[
     'restaurant_name', 'restaurant_type', 'slug', 'city', 'country', 'timezone', 'phone', 'email',
     'business_hours', 'table_configuration', 'agent_language', 'ai_config', 'ai_personality',
     'metric_profile', 'restaurant_profile', 'voice_id'
   ]);
  IF v_columns IS NOT NULL THEN
    RAISE EXCEPTION 'Field not allowed in a promotion: %', v_columns;
  END IF;

  -- The same lock as create_onboarding_restaurant: one owner, one restaurant.
  PERFORM pg_advisory_xact_lock(hashtextextended(p_owner::text, 119));
  IF EXISTS (SELECT 1 FROM restaurant.restaurant_config WHERE user_id = p_owner) THEN
    RETURN jsonb_build_object('status', 'owner_has_restaurant');
  END IF;

  -- A second call for this test waits here, then finds no token.
  -- "Is a preview" is the rule of isPreview in api/_app/_lib/preview-owner.js:
  -- change both. scripts/_lib/preview-examples.json tests both with the same rows.
  SELECT id,
         COALESCE(scraped_data->>'prospect_lead_id', '') <> ''
           OR COALESCE(email, '') ~* '^\s*previa\+[^@]*@seatable\.one\s*$'
           OR COALESCE(demo_contact_email, '') ~* '^\s*previa\+[^@]*@seatable\.one\s*$',
         COALESCE(demo_keep_owner = p_owner AND demo_keep_confirmed_at IS NOT NULL, false)
    INTO v_id, v_preview, v_confirmed
    FROM restaurant.restaurant_config
    WHERE demo_token = p_token AND is_demo FOR UPDATE;
  IF v_id IS NULL THEN
    RETURN jsonb_build_object('status', 'not_found');
  END IF;
  IF v_preview AND NOT v_confirmed THEN
    RETURN jsonb_build_object('status', 'lead_code_required');
  END IF;

  -- 1. Delete the test data, before the change of is_demo: the is_test trigger
  -- of the bookings does not run when is_demo changes. Only by keys of this
  -- restaurant, never by phone or e-mail: a guest can be in many restaurants.
  -- keypad_reservation_actions is not here: its CHECK accepts one restaurant,
  -- the sandbox, and service_role may not delete from it.

  -- guest_feedback points to the booking and blocks its delete.
  DELETE FROM public.guest_feedback WHERE restaurant_id = v_id;
  -- The code writes ml_interventions with the booking and no restaurant_id.
  -- This goes before the bookings: their delete would set reservation_id to
  -- NULL and leave the row with no link to the restaurant.
  DELETE FROM public.ml_interventions
    WHERE restaurant_id = v_id
       OR reservation_id IN (SELECT r.id FROM public.reservations AS r WHERE r.restaurant_id = v_id);
  DELETE FROM public.reservation_whatsapp_messages WHERE restaurant_id = v_id;
  DELETE FROM public.customer_push_subscriptions WHERE restaurant_id = v_id;
  DELETE FROM public.upsell_messages_log WHERE restaurant_id = v_id;
  DELETE FROM restaurant.survey_responses WHERE restaurant_id = v_id;
  DELETE FROM public.reservations WHERE restaurant_id = v_id;

  DELETE FROM public.service_records WHERE restaurant_id = v_id;
  DELETE FROM public.waitlist WHERE restaurant_id = v_id;
  DELETE FROM public.usage_tracking WHERE restaurant_id = v_id;
  DELETE FROM public.guest_memories WHERE restaurant_id = v_id;
  DELETE FROM public.manager_conversations WHERE restaurant_id = v_id;
  DELETE FROM public.manager_alerts_log WHERE restaurant_id = v_id;
  DELETE FROM public.briefings_log WHERE restaurant_id = v_id;
  -- This table comes from 20261222100000, which may never reach this database.
  -- PL/pgSQL plans a statement when it first runs it, so a missing table is
  -- not an error while the test is false.
  IF to_regclass('public.manager_whatsapp_messages') IS NOT NULL THEN
    DELETE FROM public.manager_whatsapp_messages WHERE restaurant_id = v_id;
  END IF;
  DELETE FROM public.whatsapp_test_messages WHERE restaurant_id = v_id;
  DELETE FROM public.whatsapp_inbound_replies WHERE restaurant_id = v_id;
  DELETE FROM public.customer_consent WHERE restaurant_id = v_id;
  DELETE FROM public.campaign_recipients WHERE restaurant_id = v_id;
  DELETE FROM public.revenue_records WHERE restaurant_id = v_id;
  -- A summary of the bookings. A scheduled job writes it again from real ones.
  DELETE FROM public.restaurant_wiki_pages WHERE restaurant_id = v_id;
  DELETE FROM restaurant.customer_ltv WHERE restaurant_id = v_id;
  DELETE FROM restaurant.customer_notes WHERE restaurant_id = v_id;
  DELETE FROM restaurant.ai_generation_events WHERE restaurant_id = v_id;
  DELETE FROM restaurant.proactive_comms_queue WHERE restaurant_id = v_id;

  -- The flags of a voice log hang on the log and have no restaurant key.
  DELETE FROM public.conversation_flags WHERE conversation_id IN (
    SELECT a.id FROM public.agent_conversations AS a WHERE a.restaurant_info_id = v_id
  );
  DELETE FROM public.agent_conversations WHERE restaurant_info_id = v_id;

  -- A web chat session has no restaurant_id, only its receiver. Sessions go
  -- before the registry row: a foreign key may set their restaurant_id to NULL.
  DELETE FROM public.whatsapp_sessions
    WHERE restaurant_id = v_id OR inbound_receiver = 'web:' || v_id::text;
  -- The WhatsApp test leaves an inactive registry row, and the setup step does
  -- ON CONFLICT DO NOTHING: the real restaurant would stay unreachable.
  DELETE FROM public.restaurant_registry WHERE id = v_id;

  -- 2. The confirmed layout replaces the example tables.
  DELETE FROM public.tables WHERE restaurant_id = v_id;
  INSERT INTO public.tables (
    restaurant_id, table_number, capacity, location, status, is_active,
    current_service_id, is_fixed, shape, is_joinable, is_fixed_seating
  )
  SELECT v_id, table_number, capacity, location, status, is_active,
         current_service_id, is_fixed, shape, is_joinable, is_fixed_seating
  FROM jsonb_populate_recordset(NULL::public.tables, p_tables);

  -- 3. The confirmed fields. The names were checked against the list above.
  SELECT string_agg(format('%I', key), ', ' ORDER BY key) INTO v_columns
    FROM jsonb_object_keys(COALESCE(p_patch, '{}')) AS key;
  IF v_columns IS NOT NULL THEN
    EXECUTE format(
      'UPDATE restaurant.restaurant_config SET (%1$s) = (SELECT %1$s FROM jsonb_populate_record(NULL::restaurant.restaurant_config, $1)) WHERE id = $2',
      v_columns
    ) USING p_patch, v_id;
  END IF;

  -- 4. The test becomes real.
  UPDATE restaurant.restaurant_config
     SET user_id = p_owner, is_demo = false, is_active = true, onboarding_completed = true,
         demo_converted_at = now(), demo_token = NULL, demo_expires_at = NULL,
         demo_test_phone = NULL, demo_test_phone_verified_at = NULL, demo_test_code = NULL,
         demo_keep_owner = NULL, demo_keep_code = NULL, demo_keep_confirmed_at = NULL,
         demo_contact_email = NULL, demo_contact_name = NULL
   WHERE id = v_id
  RETURNING country INTO v_country;

  -- 5. The same setup steps as create_onboarding_restaurant. The country is the
  -- row's: the patch may leave it out, and it decides the first plan.
  INSERT INTO public.onboarding_setup_steps (restaurant_id, step, initial_free, customer_email)
  SELECT v_id, step,
    CASE WHEN step = 'subscription' THEN v_country = 'BR' END,
    CASE WHEN step = 'subscription' THEN p_customer_email END
  FROM unnest(ARRAY['whatsapp_registry', 'voice_agent', 'knowledge_base', 'subscription']) AS step;

  RETURN jsonb_build_object('status', 'promoted', 'restaurant_id', v_id);
END;
$$;

REVOKE ALL ON FUNCTION public.promote_test_restaurant(uuid, uuid, text, jsonb, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.promote_test_restaurant(uuid, uuid, text, jsonb, jsonb) TO service_role;

COMMIT;
