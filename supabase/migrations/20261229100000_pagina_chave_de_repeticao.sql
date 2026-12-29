-- A página de reserva deixa de duplicar um pedido repetido.
--
-- Auditoria de 28/12/2026 (tasks/audit-2026-12-28.md, defeito F3): quando a
-- resposta se perdia e a página mandava o mesmo pedido de novo, nasciam duas
-- reservas, e a terceira tentativa era recusada como "lotado" pelas próprias
-- cópias. Voz, WhatsApp e Google já mandam uma chave de repetição; a página
-- era o único canal sem ela (a regra recusava qualquer chave da página).
--
-- 1. book_guest_reservation aceita a chave da página, no formato page:v1:<sha256>.
--    Só essa linha de validação muda; o resto é a definição de 15/11/2026.
-- 2. book_portal_reservation ganha p_request_key (opcional, no fim). Chamada
--    antiga, sem a chave, continua igual: o código velho segue funcionando
--    entre a migração e o deploy. O caminho com depósito não muda.

CREATE OR REPLACE FUNCTION public.book_guest_reservation(
  p_restaurant_id uuid,
  p_source text,
  p_external_id text,
  p_reservation_id text,
  p_date date,
  p_time time without time zone,
  p_party_size integer,
  p_customer_name text,
  p_customer_phone text,
  p_customer_email text DEFAULT NULL,
  p_special_requests text DEFAULT NULL,
  p_table_ids text[] DEFAULT NULL,
  p_notes text DEFAULT NULL,
  p_deposit_payment_intent_id text DEFAULT NULL,
  p_deposit_amount numeric DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_config restaurant.restaurant_config%ROWTYPE;
  v_existing public.reservations%ROWTYPE;
  v_created public.reservations%ROWTYPE;
  v_tables text[] := coalesce(p_table_ids, '{}'::text[]);
  v_table_count integer;
  v_table_seats integer;
  v_duration integer;
  v_start timestamp without time zone;
  v_slot jsonb;
BEGIN
  IF p_restaurant_id IS NULL
    OR p_source IS NULL OR p_source NOT IN ('whatsapp_ai', 'voice_ai', 'online_portal', 'google')
    -- Each channel's retry key: WhatsApp always has one, voice has one per
    -- verified call, Google one per idempotency_token (hashed, so its charset
    -- never matters), the booking page one per form submission (hashed with
    -- the booking's details by the server, so a reused key is another booking).
    OR (p_source = 'whatsapp_ai' AND (p_external_id IS NULL OR p_external_id !~ '^wa:v1:[0-9a-f]{64}$'))
    OR (p_source = 'voice_ai' AND p_external_id IS NOT NULL AND p_external_id !~ '^voice:[A-Za-z0-9_-]{6,128}$')
    OR (p_source = 'online_portal' AND p_external_id IS NOT NULL AND p_external_id !~ '^page:v1:[0-9a-f]{64}$')
    OR (p_source = 'google' AND p_external_id IS NOT NULL AND p_external_id !~ '^google:v1:[0-9a-f]{64}$')
    OR nullif(btrim(p_reservation_id), '') IS NULL OR length(p_reservation_id) > 120
    OR p_date IS NULL OR p_time IS NULL
    OR p_party_size IS NULL OR p_party_size < 1 OR p_party_size > 100
    OR nullif(btrim(p_customer_name), '') IS NULL OR length(p_customer_name) > 255
    OR nullif(btrim(p_customer_phone), '') IS NULL OR length(p_customer_phone) > 40
    OR length(coalesce(p_customer_email, '')) > 320
    OR length(coalesce(p_special_requests, '')) > 1000
    OR length(coalesce(p_notes, '')) > 500
    OR length(coalesce(p_deposit_payment_intent_id, '')) > 255
    OR p_deposit_amount < 0
    OR cardinality(v_tables) > 3
    OR array_position(v_tables, NULL) IS NOT NULL
    OR cardinality(v_tables) <> (SELECT count(DISTINCT id) FROM unnest(v_tables) AS ids(id))
  THEN
    RETURN jsonb_build_object('status', 'invalid_input');
  END IF;

  -- Serializes every guest booking for this restaurant (same lock order as
  -- mutate_guest_reservation: the restaurant row first).
  SELECT c.* INTO v_config
    FROM restaurant.restaurant_config AS c
   WHERE c.id = p_restaurant_id AND c.is_active = true
   FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'restaurant_unavailable');
  END IF;

  -- A replay of a committed intent is resolved *before* availability: the
  -- booking itself may have filled the final seats.
  IF p_external_id IS NOT NULL THEN
    SELECT r.* INTO v_existing
      FROM public.reservations AS r
     WHERE r.restaurant_id = p_restaurant_id
       AND r.source = p_source
       AND r.external_id = p_external_id
     LIMIT 1;
    IF FOUND THEN
      IF v_existing.status = 'cancelled' THEN
        RETURN jsonb_build_object('status', 'cancelled_intent', 'id', v_existing.id,
          'reservation_id', v_existing.reservation_id);
      END IF;
      RETURN jsonb_build_object('status', 'existing', 'id', v_existing.id, 'reservation_id', v_existing.reservation_id,
        'date', v_existing.date, 'time', to_char(v_existing.time, 'HH24:MI'),
        'party_size', v_existing.party_size, 'customer_name', v_existing.customer_name);
    END IF;
  END IF;

  -- WhatsApp only (unchanged): a guest can repeat the same request in another
  -- message. Return their active booking, but allow a new one after cancellation.
  IF p_source = 'whatsapp_ai' THEN
    SELECT r.* INTO v_existing
      FROM public.reservations AS r
     WHERE r.restaurant_id = p_restaurant_id
       AND r.source = 'whatsapp_ai'
       AND r.customer_phone = p_customer_phone
       AND r.date = p_date AND r.time = p_time
       AND r.party_size = p_party_size
       AND lower(btrim(r.customer_name)) = lower(btrim(p_customer_name))
       AND r.status IN ('confirmed', 'seated')
     ORDER BY r.created_at DESC NULLS LAST, r.id DESC
     LIMIT 1;
    IF FOUND THEN
      RETURN jsonb_build_object('status', 'existing', 'id', v_existing.id, 'reservation_id', v_existing.reservation_id,
        'date', v_existing.date, 'time', to_char(v_existing.time, 'HH24:MI'),
        'party_size', v_existing.party_size, 'customer_name', v_existing.customer_name);
    END IF;
  END IF;

  -- Hours, notice, window, party size and seats from every channel: the rule
  -- shared with check_guest_slots (Google availability), so a slot offered
  -- there is a slot this function accepts.
  v_slot := public.guest_slot_status(v_config, p_date, p_time, p_party_size);
  IF v_slot->>'status' <> 'ok' THEN
    RETURN v_slot;
  END IF;
  v_start := p_date + p_time;
  v_duration := greatest(30, least(coalesce(v_config.average_dining_duration_minutes, 90), 360));

  -- Tables the caller chose (voice) outside this lock. They must still exist,
  -- be active, seat the party and be free for the whole sitting; otherwise the
  -- caller chooses again with fresh data. Hold their metadata until commit.
  IF cardinality(v_tables) > 0 THEN
    PERFORM 1 FROM public.tables AS t
      WHERE t.restaurant_id = p_restaurant_id AND t.id::text = ANY(v_tables)
      ORDER BY t.id FOR SHARE;
    SELECT count(*)::integer, coalesce(sum(t.capacity), 0)::integer INTO v_table_count, v_table_seats
      FROM public.tables AS t
     WHERE t.restaurant_id = p_restaurant_id AND t.is_active = true
       AND t.capacity > 0 AND t.id::text = ANY(v_tables);
    IF v_table_count <> cardinality(v_tables) OR v_table_seats < p_party_size
      OR EXISTS (SELECT 1 FROM public.reservations AS r
        WHERE r.restaurant_id = p_restaurant_id
          AND lower(r.status) IN ('confirmed', 'seated', 'pending')
          AND r.date BETWEEN p_date - 1 AND p_date + 1
          AND (r.date + r.time) < v_start + v_duration * interval '1 minute'
          AND (r.date + r.time) + v_duration * interval '1 minute' > v_start
          AND r.table_ids::text[] && v_tables)
    THEN
      RETURN jsonb_build_object('status', 'table_taken');
    END IF;
  END IF;

  BEGIN
    INSERT INTO public.reservations (
      reservation_id, restaurant_id, external_id, source,
      date, time, party_size, customer_name, customer_phone,
      customer_email, special_requests, status, table_ids, notes,
      deposit_payment_intent_id, deposit_amount
    ) VALUES (
      p_reservation_id, p_restaurant_id, p_external_id, p_source,
      p_date, p_time, p_party_size, btrim(p_customer_name), p_customer_phone,
      nullif(btrim(p_customer_email), ''), p_special_requests, 'confirmed', p_table_ids, p_notes,
      nullif(btrim(p_deposit_payment_intent_id), ''), p_deposit_amount
    ) RETURNING * INTO v_created;
  EXCEPTION WHEN unique_violation THEN
    IF p_external_id IS NULL THEN RAISE; END IF;
    SELECT r.* INTO v_existing FROM public.reservations AS r
     WHERE r.restaurant_id = p_restaurant_id AND r.source = p_source
       AND r.external_id = p_external_id LIMIT 1;
    IF NOT FOUND THEN RAISE; END IF;
    RETURN jsonb_build_object('status', 'existing', 'id', v_existing.id, 'reservation_id', v_existing.reservation_id,
      'date', v_existing.date, 'time', to_char(v_existing.time, 'HH24:MI'),
      'party_size', v_existing.party_size, 'customer_name', v_existing.customer_name);
  END;

  RETURN jsonb_build_object('status', 'created', 'id', v_created.id, 'reservation_id', v_created.reservation_id,
    'date', v_created.date, 'time', to_char(v_created.time, 'HH24:MI'),
    'party_size', v_created.party_size, 'customer_name', v_created.customer_name,
    'reservation_status', v_created.status, 'table_ids', to_jsonb(v_created.table_ids));
END;
$$;

REVOKE ALL ON FUNCTION public.book_guest_reservation(
  uuid, text, text, text, date, time without time zone, integer, text, text, text, text, text[], text, text, numeric
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.book_guest_reservation(
  uuid, text, text, text, date, time without time zone, integer, text, text, text, text, text[], text, text, numeric
) TO service_role;

DROP FUNCTION public.book_portal_reservation(uuid,text,date,time,integer,text,text,text,text,uuid,text,text);

CREATE FUNCTION public.book_portal_reservation(
  p_restaurant_id uuid,
  p_reservation_id text,
  p_date date,
  p_time time,
  p_party_size integer,
  p_customer_name text,
  p_customer_phone text,
  p_customer_email text,
  p_special_requests text,
  p_quote_id uuid DEFAULT NULL,
  p_guest_fingerprint text DEFAULT NULL,
  p_authorized_intent text DEFAULT NULL,
  p_request_key text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_config restaurant.restaurant_config%ROWTYPE;
  v_quote public.public_booking_deposits%ROWTYPE;
  v_existing public.reservations%ROWTYPE;
  v_booking jsonb;
  v_status text;
BEGIN
  -- Same lock order as all guest booking functions. The nested booking call
  -- takes this lock again and uses the same transaction for the insert.
  SELECT * INTO v_config FROM restaurant.restaurant_config
   WHERE id = p_restaurant_id AND is_active AND onboarding_completed FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'restaurant_unavailable');
  END IF;

  IF p_quote_id IS NULL THEN
    IF v_config.deposit_config->'enabled' = 'true'::jsonb THEN
      RETURN jsonb_build_object('status', 'deposit_required');
    END IF;
    -- The retry key makes a repeated request return the first booking. The
    -- deposit path below needs none: its quote already does that.
    v_booking := public.book_guest_reservation(p_restaurant_id, 'online_portal', p_request_key,
      p_reservation_id, p_date, p_time, p_party_size, p_customer_name, p_customer_phone,
      p_customer_email, p_special_requests);
    IF v_booking->>'status' = 'existing' THEN
      v_booking := v_booking || jsonb_build_object('reservation_status',
        (SELECT r.status FROM public.reservations AS r
          WHERE r.id = (v_booking->>'id')::uuid AND r.restaurant_id = p_restaurant_id));
    END IF;
    RETURN v_booking;
  END IF;

  SELECT * INTO v_quote FROM public.public_booking_deposits
    WHERE id = p_quote_id AND restaurant_id = p_restaurant_id FOR UPDATE;
  IF NOT FOUND OR v_quote.booking_date IS DISTINCT FROM p_date
    OR v_quote.booking_time IS DISTINCT FROM p_time
    OR v_quote.party_size IS DISTINCT FROM p_party_size
    OR v_quote.guest_fingerprint IS DISTINCT FROM p_guest_fingerprint THEN
    RETURN jsonb_build_object('status', 'deposit_invalid');
  END IF;

  IF v_quote.state = 'attached' THEN
    SELECT * INTO v_existing FROM public.reservations
      WHERE id = v_quote.reservation_id AND restaurant_id = p_restaurant_id;
    IF NOT FOUND OR v_existing.status = 'cancelled' THEN
      RETURN jsonb_build_object('status', 'deposit_consumed');
    END IF;
    RETURN jsonb_build_object('status', 'existing', 'id', v_existing.id,
      'reservation_id', v_existing.reservation_id, 'date', v_existing.date,
      'time', to_char(v_existing.time, 'HH24:MI'), 'party_size', v_existing.party_size,
      'customer_name', v_existing.customer_name, 'reservation_status', v_existing.status);
  END IF;
  IF v_quote.state = 'release_pending' THEN
    RETURN jsonb_build_object('status', v_quote.refusal, 'release_intent', v_quote.intent_id);
  END IF;
  IF v_quote.state = 'released' THEN
    RETURN jsonb_build_object('status', 'deposit_closed');
  END IF;
  IF v_quote.intent_id IS DISTINCT FROM p_authorized_intent THEN
    RETURN jsonb_build_object('status', 'deposit_invalid');
  END IF;

  IF v_quote.expires_at <= clock_timestamp()
    OR v_quote.policy IS DISTINCT FROM v_config.deposit_config
    OR v_quote.country IS DISTINCT FROM v_config.country::text THEN
    v_booking := jsonb_build_object('status', 'deposit_quote_changed');
  ELSE
    v_booking := public.book_guest_reservation(p_restaurant_id, 'online_portal', NULL,
      p_reservation_id, p_date, p_time, p_party_size, p_customer_name, p_customer_phone,
      p_customer_email, p_special_requests, NULL, NULL, v_quote.intent_id, v_quote.amount_minor / 100.0);
  END IF;
  v_status := v_booking->>'status';
  IF v_status = 'created' THEN
    UPDATE public.reservations SET deposit_currency = v_quote.currency
      WHERE id = (v_booking->>'id')::uuid AND restaurant_id = p_restaurant_id;
    UPDATE public.public_booking_deposits
       SET state = 'attached', reservation_id = (v_booking->>'id')::uuid
     WHERE id = p_quote_id;
  ELSIF v_status IN ('deposit_quote_changed', 'unavailable', 'past_slot', 'too_soon',
      'too_far', 'outside_hours', 'too_late', 'party_too_large', 'invalid_input', 'timezone_unavailable') THEN
    UPDATE public.public_booking_deposits
      SET state = 'release_pending', refusal = v_status, cleanup_after = clock_timestamp()
      WHERE id = p_quote_id;
    v_booking := v_booking || jsonb_build_object('release_intent', v_quote.intent_id);
  END IF;
  RETURN v_booking;
END;
$$;

REVOKE ALL ON FUNCTION public.book_portal_reservation(uuid,text,date,time,integer,text,text,text,text,uuid,text,text,text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.book_portal_reservation(uuid,text,date,time,integer,text,text,text,text,uuid,text,text,text)
  TO service_role;
