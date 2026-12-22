#!/usr/bin/env node
'use strict';

// Proves public.promote_test_restaurant on a real database.
//
//   PGHOST=… node scripts/prova-promocao.cjs         run the proof
//   node scripts/prova-promocao.cjs --sql            print the single-connection proof
//   node scripts/prova-promocao.cjs --schema         print one read-only query that
//                                                    needs no function: run it BEFORE
//                                                    the migration
//
// The proof is ONE `DO` block. It makes its own four restaurants, touches
// no other row, and ALWAYS ends in an error, also when every check passes
// ("PROVA OK: …"). An error undoes the whole statement, so nothing stays,
// whatever client runs it. A result other than "PROVA OK" is a failure.
//
// On a local server the script then makes a throwaway copy of the database for
// the checks that need committed rows: two calls at the same time, and a
// database without public.manager_whatsapp_messages. It drops the copy.
// A disposable local schema: scripts/_lib/prova-promocao-schema.sql.
const { randomBytes, randomUUID } = require('node:crypto');
// The same rows run through isPreview in api/_app/__tests__/preview-owner.test.js.
const PREVIEW_EXAMPLES = require('./_lib/preview-examples.json');

// ── The two lists. A table with a restaurant key must be in one of them. ─────
//
// `row` is a row of the test restaurant and `mine` finds it again. $R is the
// restaurant id, $B/$C the booking's id and code, $K a campaign, $V a voice log.
// All the restaurants use the same guest phone, so a delete by phone would show.
// Columns that the database requires and `row` omits get a value by type.
const PHONE = '+5511999002121';
const byRestaurant = "restaurant_id::text = '$R'";
const DELETE = [
  ['public.restaurant_registry', { id: '$R', restaurant_name: 'Prova', is_active: false }, "id::text = '$R'"],
  ['public.reservations', { id: '$B', restaurant_id: '$R', reservation_id: '$C', customer_name: 'Prova', customer_phone: PHONE,
    date: '2099-01-01', time: '19:00', party_size: 2, status: 'confirmed' }],
  ['public.guest_feedback', { restaurant_id: '$R', reservation_id: '$B', customer_phone: PHONE, status: 'pending', channel: 'whatsapp' }],
  ['public.service_records', { restaurant_id: '$R', reservation_id: '$C', customer_name: 'Prova', customer_phone: PHONE, party_size: 2, status: 'active' }],
  ['public.waitlist', { restaurant_id: '$R', customer_name: 'Prova', customer_phone: PHONE, party_size: 2 }],
  ['public.usage_tracking', { restaurant_id: '$R', metric_type: 'ai_call', period: '2099-01-01', count: 1 }],
  ['public.guest_memories', { restaurant_id: '$R', guest_phone: PHONE, memory_type: 'preference', content: 'Prova', importance: 5, source_type: 'conversation' }],
  ['public.manager_conversations', { restaurant_id: '$R', role: 'manager', content: 'Prova', channel: 'app' }],
  ['public.manager_alerts_log', { restaurant_id: '$R', alert_type: 'low_covers' }],
  ['public.briefings_log', { restaurant_id: '$R', briefing_type: 'morning' }],
  ['public.manager_whatsapp_messages', { restaurant_id: '$R', kind: 'briefing', body: 'Prova' }, byRestaurant, { optional: true }],
  ['public.reservation_whatsapp_messages', { restaurant_id: '$R', reservation_id: '$B', recipient_phone: PHONE, sender_id: 'prova' }],
  ['public.ml_interventions', { restaurant_id: '$R', intervention_type: 'confirmation_call', ml_risk_level: 'high', ml_risk_score: 80 }],
  // As the code writes it: linked by the booking only. `notes` finds the row
  // even after a delete of the booking sets reservation_id to NULL.
  ['public.ml_interventions', { reservation_id: '$B', notes: 'prova-$B', intervention_type: 'confirmation_call', ml_risk_level: 'high', ml_risk_score: 80 }, "notes = 'prova-$B'"],
  ['public.customer_push_subscriptions', { restaurant_id: '$R', reservation_id: '$B', subscription: {} }],
  ['public.whatsapp_test_messages', { restaurant_id: '$R', recipient_phone: PHONE }],
  ['public.whatsapp_inbound_replies', { restaurant_id: '$R', reply_text: 'Prova', purpose: 'feedback' }],
  ['public.upsell_messages_log', { restaurant_id: '$R', reservation_id: '$C', customer_phone: PHONE }],
  ['public.customer_consent', { restaurant_id: '$R', customer_phone: PHONE, consent_type: 'marketing', opted_in: false }],
  ['public.campaign_recipients', { restaurant_id: '$R', campaign_id: '$K', customer_phone: PHONE, status: 'pending' }],
  ['public.revenue_records', { restaurant_id: '$R', customer_phone: PHONE, customer_name: 'Prova', pos_provider: 'manual', currency: 'BRL' }],
  ['public.restaurant_wiki_pages', { restaurant_id: '$R', slug: 'overview', title: 'Prova', content: 'Prova' }],
  ['public.whatsapp_sessions', { sender_phone: PHONE, restaurant_id: '$R', inbound_provider: 'meta', inbound_receiver: 'prova-$R' },
    "restaurant_id::text = '$R' OR inbound_receiver = 'web:$R'"],
  // A web chat session: no restaurant_id, the receiver is the only link.
  ['public.whatsapp_sessions', { sender_phone: 'web-prova', inbound_provider: 'web', inbound_receiver: 'web:$R' }, "inbound_receiver = 'web:$R'"],
  ['public.agent_conversations', { id: '$V', restaurant_info_id: '$R', caller_phone: PHONE }, "restaurant_info_id::text = '$R'"],
  // No restaurant key of its own: it hangs on the voice log.
  ['public.conversation_flags', { conversation_id: '$V', flag_type: 'tool_error', severity: 'low' }, "conversation_id::text = '$V'"],
  ['restaurant.customer_ltv', { restaurant_id: '$R', customer_id: PHONE, customer_phone: PHONE }],
  ['restaurant.customer_notes', { restaurant_id: '$R', customer_id: PHONE, content: 'Prova' }],
  ['restaurant.survey_responses', { restaurant_id: '$R', reservation_id: '$B', customer_phone: PHONE, rating: 5 }],
  ['restaurant.ai_generation_events', { restaurant_id: '$R', kind: 'image', provider: 'openai', model: 'prova', cost_cents: 0 }],
  ['restaurant.proactive_comms_queue', { restaurant_id: '$R', type: 'occasion', customer_phone: PHONE, suggested_action: 'Prova' }],
].map(([table, row, mine = byRestaurant, extra = {}]) => ({ table, row, mine, ...extra }));

const KEEP = [
  // The restaurant itself: knowledge about it, and what the function writes.
  'public.manager_memory', 'restaurant.learning_interviews', 'public.restaurant_intelligence',
  'restaurant.restaurant_intelligence', 'public.tables', 'public.onboarding_setup_steps',
  // Only a logged-in owner or a real provider fills these.
  ...['subscriptions', 'pos_menu_items', 'waha_events', 'stripe_deposit_routing_events', 'public_booking_deposits',
    'hosted_reservation_deposits', 'referrals'].map(name => `public.${name}`),
  ...['coupons', 'events', 'event_bookings', 'restaurant_members', 'voice_ab_tests', 'voice_experiments',
    'retention_campaigns', 'campaign_automations', 'campaign_templates', 'automation_send_log', 'api_keys',
    'webhook_subscriptions', 'pos_connections', 'stripe_connect_accounts', 'instagram_video_jobs',
    'scheduled_instagram_posts', 'instagram_connections', 'whatsapp_sessions', 'reservations'].map(name => `restaurant.${name}`),
  // Its CHECK accepts one restaurant, the sandbox, and service_role has no
  // DELETE on it. The proof checks that a test restaurant still cannot enter.
  'public.keypad_reservation_actions',
];

const text = value => `'${String(value).replace(/'/g, "''")}'`;
const json = value => `${text(JSON.stringify(value))}::jsonb`;
const list = values => `ARRAY[${values.map(text).join(',')}]::text[]`;

const HOURS = Object.fromEntries(['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday']
  .map(day => [day, { is_open: true, open_time: '09:00', close_time: '23:00' }]));
// Self-made. Its keep columns say "another account, not confirmed": they must not matter.
const restaurantRow = extra => ({
  restaurant_name: 'Prova de promocao', restaurant_type: 'bar', ai_config: {}, city: 'São Paulo', country: 'BR', phone: 'N/A', agent_language: 'pt-BR',
  timezone: 'America/Sao_Paulo', business_hours: HOURS, is_demo: true, is_active: false, onboarding_completed: false,
  reservation_settings: { max_party_size: 8 }, scraped_data: { prova: true },
  menu_url: 'https://example.test/cardapio', website: 'https://example.test',
  demo_test_phone: '5511999002121', demo_test_phone_verified_at: '2026-12-21T12:00:00Z', demo_test_code: '0042',
  demo_contact_email: 'prova@example.test', demo_contact_name: 'Prova',
  demo_keep_owner: '00000000-0000-4000-8000-000000000001', demo_keep_code: '482913', ...extra,
});
// Made by us for a lead.
const PREVIEW = { scraped_data: { prova: true, prospect_lead_id: 'prova' }, demo_keep_owner: null, demo_keep_code: null };
// No two columns hold the same values, so a swap of two columns shows.
const TABLES = [
  { table_number: 1, capacity: 4, location: 'Prova A', status: 'available', is_active: true, current_service_id: null,
    is_fixed: false, shape: 'square', is_joinable: true, is_fixed_seating: false },
  { table_number: 2, capacity: 2, location: 'Prova B', status: 'occupied', is_active: true, current_service_id: null,
    is_fixed: true, shape: 'round', is_joinable: false, is_fixed_seating: false },
  { table_number: 3, capacity: 6, location: 'Prova C', status: 'available', is_active: false, current_service_id: null,
    is_fixed: false, shape: 'square', is_joinable: false, is_fixed_seating: true },
];
const PATCH = {
  restaurant_name: 'Casa Promovida', email: 'dono@example.test', phone: '+5511999002122', restaurant_type: 'italian',
  voice_id: 'vozEscolhida1',
  business_hours: { ...HOURS, monday: { is_open: false }, sunday: { is_open: true, open_time: '12:00', close_time: '16:00' } },
  ai_config: { prova: true, phone: { status: 'pending', number: null }, idiomas: ['pt-BR', 'en'] },
};

// Inserts p_row. Unknown keys are ignored; required columns that are missing
// get a value by type, because production has columns this repository never
// declared. The error names the table.
const seedFunction = schema => `CREATE FUNCTION ${schema}.semear(p_table text, p_row jsonb) RETURNS void LANGUAGE plpgsql AS $semear$
DECLARE
  v_cols text;
  v_row jsonb := p_row;
  c record;
BEGIN
  FOR c IN
    SELECT a.attname, a.atttypmod, t.typtype, t.typcategory, t.typname, t.oid AS typoid
      FROM pg_attribute a JOIN pg_type t ON t.oid = a.atttypid
     WHERE a.attrelid = p_table::regclass AND a.attnum > 0 AND NOT a.attisdropped
       AND a.attnotnull AND NOT a.atthasdef AND a.attidentity = '' AND NOT p_row ? a.attname
  LOOP
    v_row := v_row || jsonb_build_object(c.attname, CASE
      WHEN c.typtype = 'e' THEN to_jsonb((SELECT enumlabel FROM pg_enum WHERE enumtypid = c.typoid ORDER BY enumsortorder LIMIT 1))
      WHEN c.typname = 'uuid' THEN to_jsonb(gen_random_uuid())
      WHEN c.typname IN ('json', 'jsonb') THEN '{}'::jsonb
      WHEN c.typname = 'time' THEN '"19:00"'::jsonb
      WHEN c.typcategory = 'D' THEN to_jsonb(now())
      WHEN c.typcategory = 'S' THEN to_jsonb(left('prova-' || gen_random_uuid(), CASE WHEN c.atttypmod > 4 THEN c.atttypmod - 4 ELSE 60 END))
      WHEN c.typcategory = 'N' THEN '1'::jsonb
      WHEN c.typcategory = 'B' THEN 'false'::jsonb
      WHEN c.typcategory = 'A' THEN '[]'::jsonb
    END);
  END LOOP;
  SELECT string_agg(quote_ident(attname), ', ') INTO v_cols FROM pg_attribute
   WHERE attrelid = p_table::regclass AND attnum > 0 AND NOT attisdropped AND attgenerated = '' AND v_row ? attname;
  EXECUTE format('INSERT INTO %1$s (%2$s) SELECT %2$s FROM jsonb_populate_record(NULL::%1$s, $1)', p_table::regclass, v_cols) USING v_row;
EXCEPTION WHEN OTHERS THEN
  RAISE EXCEPTION 'linha de prova em %: %', p_table, SQLERRM USING ERRCODE = SQLSTATE;
END;
$semear$`;

function proofSql() {
  const seeds = json(DELETE.map(({ table, row, optional = false }) => ({ table, row, optional })));
  const places = json([...DELETE.map(({ table, mine, optional = false }) => ({ table, mine, optional, gone: true })),
    { table: 'public.tables', mine: byRestaurant }, { table: 'public.manager_memory', mine: byRestaurant },
    { table: 'restaurant.restaurant_config', mine: "id::text = '$R'" }]);
  return `-- Prova de public.promote_test_restaurant (scripts/prova-promocao.cjs --sql).
-- Um só comando, que termina SEMPRE em erro: nada fica gravado.
-- Passou: a mensagem começa com "PROVA OK". Qualquer outra é falha.
DO $prova$
DECLARE
  v_role text := current_setting('role');
  v_a jsonb; v_b jsonb; v_c jsonb;    -- os marcadores $R, $B… de cada restaurante
  v_token_a uuid := gen_random_uuid(); v_token_b uuid := gen_random_uuid(); v_token_c uuid := gen_random_uuid();
  v_owner_a uuid := gen_random_uuid(); v_owner_b uuid := gen_random_uuid(); v_demo_b uuid := gen_random_uuid();
  v_before_a jsonb; v_before_b jsonb; v_before_c jsonb; v_now jsonb;
  v_d uuid := gen_random_uuid(); v_token_d uuid := gen_random_uuid(); v_owner_d uuid := gen_random_uuid(); -- D: a prévia
  v_config jsonb; v_config_before jsonb; v_result jsonb; v_other jsonb;
  v_tables jsonb := ${json(TABLES)};
  v_patch jsonb := ${json(PATCH)} || jsonb_build_object('slug', 'prova-' || gen_random_uuid());
  v_deletes text[] := ${list([...new Set(DELETE.map(item => item.table))])};
  v_keeps text[] := ${list(KEEP)};
  v_seed jsonb; v_key text; v_error text; v_found text; v_ok boolean; v_failed integer := 0; v_lines text := '';
  v_checks jsonb := '[]';
BEGIN
  PERFORM set_config('lock_timeout', '5s', true);

  EXECUTE $f$ ${seedFunction('pg_temp')} $f$;
  -- Troca os marcadores de um restaurante.
  EXECUTE $f$ CREATE FUNCTION pg_temp.trocar(p_text text, p_ids jsonb) RETURNS text LANGUAGE sql AS $t$
    SELECT replace(replace(replace(replace(replace(p_text, '$R', p_ids->>'R'), '$B', p_ids->>'B'), '$C', p_ids->>'C'),
      '$K', p_ids->>'K'), '$V', p_ids->>'V') $t$ $f$;
  -- As linhas de um restaurante, tabela por tabela: {"tabela": [linhas]}.
  EXECUTE $f$ CREATE FUNCTION pg_temp.foto(p_ids jsonb) RETURNS jsonb LANGUAGE plpgsql AS $t$
    DECLARE v_place jsonb; v_rows jsonb; v_all jsonb := '{}';
    BEGIN
      FOR v_place IN SELECT value FROM jsonb_array_elements(${places}) LOOP
        CONTINUE WHEN (v_place->>'optional')::boolean AND to_regclass(v_place->>'table') IS NULL;
        EXECUTE format('SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY to_jsonb(x)::text), ''[]'') FROM %s x WHERE %s',
          (v_place->>'table')::regclass, pg_temp.trocar(v_place->>'mine', p_ids)) INTO v_rows;
        v_all := v_all || jsonb_build_object((v_place->>'table') || ' [' || (v_place->>'mine') || ']', v_rows);
      END LOOP;
      RETURN v_all;
    END $t$ $f$;
  -- Chama como a API chama: com o papel service_role e os direitos dele.
  EXECUTE $f$ CREATE FUNCTION pg_temp.promover(p_token uuid, p_owner uuid, p_patch jsonb, p_tables jsonb) RETURNS jsonb LANGUAGE plpgsql AS $t$
    DECLARE v_role text := current_setting('role'); v_out jsonb;
    BEGIN
      PERFORM set_config('role', 'service_role', true);
      v_out := public.promote_test_restaurant(p_token, p_owner, 'dono@example.test', p_patch, p_tables);
      PERFORM set_config('role', v_role, true);
      RETURN v_out;
    END $t$ $f$;

  -- ── Dois restaurantes de teste (B já venceu) e C: real, mas ainda com um código de teste (token). ──
  SELECT jsonb_build_object('R', gen_random_uuid(), 'B', gen_random_uuid(), 'C', 'PROVA-' || gen_random_uuid(),
    'K', gen_random_uuid(), 'V', gen_random_uuid()) INTO v_a;
  SELECT jsonb_build_object('R', gen_random_uuid(), 'B', gen_random_uuid(), 'C', 'PROVA-' || gen_random_uuid(),
    'K', gen_random_uuid(), 'V', gen_random_uuid()) INTO v_b;
  SELECT jsonb_build_object('R', gen_random_uuid(), 'B', gen_random_uuid(), 'C', 'PROVA-' || gen_random_uuid(),
    'K', gen_random_uuid(), 'V', gen_random_uuid()) INTO v_c;
  PERFORM pg_temp.semear('restaurant.restaurant_config', ${json(restaurantRow())} || jsonb_build_object(
    'id', v_a->>'R', 'user_id', gen_random_uuid(), 'demo_token', v_token_a, 'demo_expires_at', now() + interval '5 days',
    'slug', 'prova-' || (v_a->>'R'), 'email', 'prova+' || left(v_a->>'R', 8) || '@example.test'));
  PERFORM pg_temp.semear('restaurant.restaurant_config', ${json(restaurantRow())} || jsonb_build_object(
    'id', v_b->>'R', 'user_id', v_demo_b, 'demo_token', v_token_b, 'demo_expires_at', now() - interval '20 days',
    'slug', 'prova-' || (v_b->>'R'), 'email', 'prova+' || left(v_b->>'R', 8) || '@example.test'));
  PERFORM pg_temp.semear('restaurant.restaurant_config', ${json(restaurantRow({ is_demo: false, is_active: true, onboarding_completed: true }))} || jsonb_build_object(
    'id', v_c->>'R', 'user_id', gen_random_uuid(), 'demo_token', v_token_c, 'demo_expires_at', now() + interval '5 days',
    'slug', 'prova-' || (v_c->>'R'), 'email', 'prova+' || left(v_c->>'R', 8) || '@example.test'));
  FOREACH v_other IN ARRAY ARRAY[v_a, v_b, v_c] LOOP
    PERFORM pg_temp.semear('restaurant.retention_campaigns', jsonb_build_object('id', v_other->>'K', 'restaurant_id', v_other->>'R',
      'customer_id', 'segment:prova', 'campaign_type', 'win_back', 'message', 'Prova', 'channel', 'whatsapp', 'status', 'active'));
    PERFORM pg_temp.semear('public.tables', jsonb_build_object('restaurant_id', v_other->>'R', 'table_number', 1, 'capacity', 2));
    PERFORM pg_temp.semear('public.manager_memory', jsonb_build_object('restaurant_id', v_other->>'R', 'type', 'fact',
      'category', 'general', 'content', 'Prova', 'source', 'system'));
    FOR v_seed IN SELECT value FROM jsonb_array_elements(${seeds}) LOOP
      CONTINUE WHEN (v_seed->>'optional')::boolean AND to_regclass(v_seed->>'table') IS NULL;
      PERFORM pg_temp.semear(v_seed->>'table', pg_temp.trocar(v_seed->>'row', v_other)::jsonb);
    END LOOP;
  END LOOP;
  v_before_a := pg_temp.foto(v_a);
  v_before_b := pg_temp.foto(v_b);
  v_before_c := pg_temp.foto(v_c);
  SELECT string_agg(key, ', ') INTO v_found FROM (SELECT * FROM jsonb_each(v_before_a) UNION ALL SELECT * FROM jsonb_each(v_before_b)
    UNION ALL SELECT * FROM jsonb_each(v_before_c)) x
   WHERE value = '[]';
  v_checks := v_checks || jsonb_build_object('n', 'before: A, B and C have a row in every table', 'ok', v_found IS NULL, 'd', v_found);

  -- ── Recusas: nada muda ──
  v_result := pg_temp.promover(v_token_a, v_demo_b, v_patch, v_tables);
  v_checks := v_checks || jsonb_build_object('n', 'an owner who already has a restaurant: owner_has_restaurant, A unchanged',
    'ok', v_result = '{"status":"owner_has_restaurant"}' AND pg_temp.foto(v_a) = v_before_a, 'd', v_result);

  FOREACH v_key IN ARRAY ARRAY['user_id', 'scraped_data'] LOOP
    v_error := 'nenhum erro';
    BEGIN
      PERFORM pg_temp.promover(v_token_a, v_owner_a, v_patch || jsonb_build_object(v_key, NULL), v_tables);
    EXCEPTION WHEN OTHERS THEN v_error := SQLERRM;
    END;
    v_checks := v_checks || jsonb_build_object('n', format('a patch with "%s" raises an error, A unchanged', v_key),
      'ok', v_error LIKE 'Field not allowed%' || v_key || '%' AND pg_temp.foto(v_a) = v_before_a, 'd', v_error);
  END LOOP;

  FOREACH v_other IN ARRAY ARRAY[NULL, 'null', '{}', '[]']::jsonb[] LOOP
    v_error := 'nenhum erro';
    BEGIN
      PERFORM pg_temp.promover(v_token_a, v_owner_a, v_patch, v_other);
    EXCEPTION WHEN OTHERS THEN v_error := SQLERRM;
    END;
    v_checks := v_checks || jsonb_build_object('n', format('tables = %s raises an error, A unchanged', coalesce(v_other::text, 'NULL')),
      'ok', v_error LIKE 'Missing tables%' AND pg_temp.foto(v_a) = v_before_a, 'd', v_error);
  END LOOP;

  v_result := pg_temp.promover(gen_random_uuid(), v_owner_a, v_patch, v_tables);
  v_checks := v_checks || jsonb_build_object('n', 'an unknown token: not_found', 'ok', v_result = '{"status":"not_found"}', 'd', v_result);

  -- Só is_demo protege um restaurante real que ainda tem um token.
  v_result := pg_temp.promover(v_token_c, gen_random_uuid(), v_patch || jsonb_build_object('slug', 'prova-' || gen_random_uuid()), v_tables);
  v_now := pg_temp.foto(v_c);
  SELECT string_agg(k, ', ') INTO v_found FROM jsonb_object_keys(v_before_c) k WHERE v_now->k IS DISTINCT FROM v_before_c->k;
  v_checks := v_checks || jsonb_build_object('n', 'a real restaurant (is_demo false) that still holds a token: not_found, C unchanged',
    'ok', v_result = '{"status":"not_found"}' AND v_found IS NULL, 'd', jsonb_build_array(v_result, v_found));

  -- ── Promove A. O pedaço (patch) não traz o país: ele vem da linha (BR). ──
  SELECT to_jsonb(c) INTO v_config_before FROM restaurant.restaurant_config c WHERE id = (v_a->>'R')::uuid;
  v_result := pg_temp.promover(v_token_a, v_owner_a, v_patch, v_tables);
  SELECT to_jsonb(c) INTO v_config FROM restaurant.restaurant_config c WHERE id = (v_a->>'R')::uuid;
  v_now := pg_temp.foto(v_a);
  v_checks := v_checks || jsonb_build_object('n', 'promoted: same id, is_demo false, owner set, token empty',
    'ok', v_result = jsonb_build_object('status', 'promoted', 'restaurant_id', v_a->>'R')
      AND v_config @> jsonb_build_object('is_demo', false, 'is_active', true, 'onboarding_completed', true, 'user_id', v_owner_a,
        'demo_token', NULL, 'demo_expires_at', NULL, 'demo_test_phone', NULL, 'demo_test_phone_verified_at', NULL,
        'demo_test_code', NULL, 'demo_keep_owner', NULL, 'demo_keep_code', NULL, 'demo_keep_confirmed_at', NULL, 'demo_contact_email', NULL, 'demo_contact_name', NULL)
      AND v_config->>'demo_converted_at' IS NOT NULL, 'd', v_result);

  -- Muda só o que devia mudar: o que o patch traz e as colunas da promoção.
  SELECT string_agg(k, ', ') INTO v_found FROM jsonb_object_keys(v_config) k
   WHERE v_config->k IS DISTINCT FROM v_config_before->k AND NOT v_patch ? k
     AND k <> ALL (ARRAY['user_id', 'is_demo', 'is_active', 'onboarding_completed', 'demo_converted_at', 'demo_token', 'demo_expires_at',
       'demo_test_phone', 'demo_test_phone_verified_at', 'demo_test_code', 'demo_keep_owner', 'demo_keep_code', 'demo_contact_email', 'demo_contact_name', 'updated_at']);
  v_checks := v_checks || jsonb_build_object('n', 'scraped_data, reservation_settings, menu_url and website of A unchanged',
    'ok', v_config->'scraped_data' = v_config_before->'scraped_data' AND v_config->'reservation_settings' = v_config_before->'reservation_settings'
      AND v_config->>'menu_url' = 'https://example.test/cardapio' AND v_config->>'website' = 'https://example.test');
  v_checks := v_checks || jsonb_build_object('n', 'no column of A outside the patch and the promotion changed', 'ok', v_found IS NULL, 'd', v_found);
  SELECT string_agg(key, ', ') INTO v_found FROM jsonb_each(v_patch) WHERE v_config->key IS DISTINCT FROM value;
  v_checks := v_checks || jsonb_build_object('n', 'every field of the patch is saved as given, with restaurant_type, business_hours and ai_config',
    'ok', v_found IS NULL, 'd', v_found);
  -- As 10 colunas de cada mesa. Fica só o que o banco cria sozinho de fora.
  SELECT jsonb_agg((SELECT jsonb_object_agg(k, to_jsonb(t)->k) FROM jsonb_object_keys(v_tables->0) k) ORDER BY t.table_number) INTO v_other
    FROM public.tables t WHERE t.restaurant_id = (v_a->>'R')::uuid;
  v_checks := v_checks || jsonb_build_object('n', 'the example tables of A are replaced by the ones given, in all 10 columns',
    'ok', v_other = v_tables, 'd', v_other);

  -- ── O que ficou e o que saiu ──
  SELECT string_agg(k, ', ') INTO v_found FROM jsonb_object_keys(v_now) k
   WHERE v_now->k <> '[]' AND k NOT LIKE 'public.tables %' AND k NOT LIKE 'public.manager_memory %' AND k NOT LIKE 'restaurant.restaurant_config %';
  v_key := 'public.manager_memory [' || ${text(byRestaurant)} || ']';
  v_checks := v_checks || jsonb_build_object('n', 'no table of the DELETE list holds a row of A; manager_memory of A is still there',
    'ok', v_found IS NULL AND v_now->v_key = v_before_a->v_key, 'd', v_found);
  v_checks := v_checks || jsonb_build_object('n', 'no web chat session, voice log or registry row of A',
    'ok', NOT EXISTS (SELECT 1 FROM public.whatsapp_sessions WHERE restaurant_id::text = v_a->>'R' OR inbound_receiver IN ('web:' || (v_a->>'R'), 'prova-' || (v_a->>'R')))
      AND NOT EXISTS (SELECT 1 FROM public.agent_conversations WHERE restaurant_info_id::text = v_a->>'R' OR id::text = v_a->>'V')
      AND NOT EXISTS (SELECT 1 FROM public.restaurant_registry WHERE id::text = v_a->>'R'));
  v_now := pg_temp.foto(v_b);
  SELECT string_agg(k, ', ') INTO v_found FROM jsonb_object_keys(v_before_b) k WHERE v_now->k IS DISTINCT FROM v_before_b->k;
  v_checks := v_checks || jsonb_build_object('n', 'every row of B is still there', 'ok', v_found IS NULL, 'd', v_found);

  -- ── Segunda chamada ──
  v_result := pg_temp.promover(v_token_a, v_owner_b, v_patch, v_tables);
  v_other := pg_temp.promover(v_token_a, v_owner_a, v_patch, v_tables);
  v_checks := v_checks || jsonb_build_object('n', 'a second call with the same token: not_found, still one row',
    'ok', v_result = '{"status":"not_found"}' AND (SELECT count(*) = 1 FROM restaurant.restaurant_config WHERE user_id = v_owner_a)
      AND NOT EXISTS (SELECT 1 FROM restaurant.restaurant_config WHERE user_id = v_owner_b), 'd', v_result);
  v_checks := v_checks || jsonb_build_object('n', 'a second call by the SAME owner: owner_has_restaurant, still one row',
    'ok', v_other = '{"status":"owner_has_restaurant"}' AND (SELECT count(*) = 1 FROM restaurant.restaurant_config WHERE user_id = v_owner_a), 'd', v_other);

  -- ── As etapas do cadastro ──
  v_checks := v_checks || jsonb_build_object('n', 'the four setup steps are pending, with the plan of the country on the row',
    'ok', (SELECT count(*) = 4 AND count(DISTINCT step) = 4 AND bool_and(state = 'pending')
        AND bool_and(initial_free IS NOT DISTINCT FROM CASE WHEN step = 'subscription' THEN true END)
        AND bool_and(customer_email IS NOT DISTINCT FROM CASE WHEN step = 'subscription' THEN 'dono@example.test' END)
      FROM public.onboarding_setup_steps WHERE restaurant_id = (v_a->>'R')::uuid));
  PERFORM set_config('role', 'service_role', true);
  v_result := public.apply_onboarding_database_step((v_a->>'R')::uuid, 'whatsapp_registry');
  v_other := public.apply_onboarding_database_step((v_a->>'R')::uuid, 'subscription');
  PERFORM set_config('role', v_role, true);
  v_checks := v_checks || jsonb_build_object('n', 'apply_onboarding_database_step works on A for both database steps, and the registry row is active',
    'ok', v_result->>'status' = 'ok' AND v_other->>'status' = 'ok' AND v_other->'subscription'->>'plan_name' = 'Free'
      AND EXISTS (SELECT 1 FROM public.restaurant_registry WHERE id = (v_a->>'R')::uuid AND is_active AND restaurant_name = 'Casa Promovida'),
    'd', jsonb_build_array(v_result->'status', v_other->'status'));

  -- ── B, vencido há 20 dias, com um patch vazio ──
  v_result := pg_temp.promover(v_token_b, v_owner_b, '{}', v_tables);
  v_checks := v_checks || jsonb_build_object('n', 'an expired test restaurant is promoted too',
    'ok', v_result = jsonb_build_object('status', 'promoted', 'restaurant_id', v_b->>'R')
      AND EXISTS (SELECT 1 FROM restaurant.restaurant_config WHERE id = (v_b->>'R')::uuid AND NOT is_demo AND user_id = v_owner_b), 'd', v_result);

  -- ── D, uma prévia: só a conta que o lead confirmou fica com ela ──
  PERFORM pg_temp.semear('restaurant.restaurant_config', ${json(restaurantRow(PREVIEW))} || jsonb_build_object(
    'id', v_d, 'user_id', gen_random_uuid(), 'demo_token', v_token_d, 'demo_expires_at', now() + interval '5 days',
    'slug', 'prova-' || v_d, 'email', 'prova+' || left(v_d::text, 8) || '@example.test'));
  PERFORM pg_temp.semear('public.tables', jsonb_build_object('restaurant_id', v_d, 'table_number', 1, 'capacity', 2));
  FOR v_seed IN SELECT value FROM jsonb_array_elements(jsonb_build_array(
    jsonb_build_object('n', 'no owner and not confirmed'),
    jsonb_build_object('n', 'no owner, confirmed', 'at', now()),
    jsonb_build_object('n', 'another owner, confirmed', 'owner', v_owner_b, 'at', now()),
    jsonb_build_object('n', 'this owner, not confirmed', 'owner', v_owner_d, 'code', '482914'),
    jsonb_build_object('n', 'this owner, no code and not confirmed', 'owner', v_owner_d))) LOOP
    UPDATE restaurant.restaurant_config SET demo_keep_owner = (v_seed->>'owner')::uuid, demo_keep_code = v_seed->>'code',
      demo_keep_confirmed_at = (v_seed->>'at')::timestamptz WHERE id = v_d;
    SELECT to_jsonb(c) INTO v_config_before FROM restaurant.restaurant_config c WHERE id = v_d;
    v_result := pg_temp.promover(v_token_d, v_owner_d, '{}', v_tables);
    v_checks := v_checks || jsonb_build_object('n', format('a preview, %s: lead_code_required, nothing changed', v_seed->>'n'),
      'ok', v_result = '{"status":"lead_code_required"}'
        AND (SELECT to_jsonb(c) = v_config_before FROM restaurant.restaurant_config c WHERE id = v_d)
        AND (SELECT count(*) = 1 FROM public.tables WHERE restaurant_id = v_d), 'd', v_result);
  END LOOP;

  -- A regra "é uma prévia" nas mesmas linhas do teste em JavaScript. Cada
  -- exemplo se desfaz sozinho: o erro de propósito leva o resultado.
  FOR v_seed IN SELECT value FROM jsonb_array_elements(${json(PREVIEW_EXAMPLES)}) LOOP
    BEGIN
      v_other := '{"scraped_data": null, "email": "dono@example.test", "demo_contact_email": null}'::jsonb || (v_seed->'row');
      UPDATE restaurant.restaurant_config SET scraped_data = NULLIF(v_other->'scraped_data', 'null'), email = v_other->>'email',
        demo_contact_email = v_other->>'demo_contact_email' WHERE id = v_d;
      v_result := pg_temp.promover(v_token_d, v_owner_d, '{}', v_tables);
      RAISE EXCEPTION '%', v_result->>'status';
    EXCEPTION WHEN raise_exception THEN v_error := SQLERRM;
    END;
    v_checks := v_checks || jsonb_build_object('n', format('is it a preview? %s: %s', v_seed->>'name', v_seed->>'preview'),
      'ok', v_error = CASE WHEN (v_seed->>'preview')::boolean THEN 'lead_code_required' ELSE 'promoted' END, 'd', v_error);
  END LOOP;

  UPDATE restaurant.restaurant_config SET demo_keep_owner = v_owner_d, demo_keep_code = NULL, demo_keep_confirmed_at = now() WHERE id = v_d;
  v_result := pg_temp.promover(v_token_d, gen_random_uuid(), '{}', v_tables);
  v_other := pg_temp.promover(v_token_d, v_owner_d, '{}', v_tables);
  SELECT to_jsonb(c) INTO v_config FROM restaurant.restaurant_config c WHERE id = v_d;
  v_checks := v_checks || jsonb_build_object('n', 'a preview, this owner confirmed: refused to a stranger, promoted for the owner, the three keep columns empty',
    'ok', v_result = '{"status":"lead_code_required"}' AND v_other = jsonb_build_object('status', 'promoted', 'restaurant_id', v_d)
      AND v_config @> jsonb_build_object('is_demo', false, 'user_id', v_owner_d, 'demo_keep_owner', NULL, 'demo_keep_code', NULL,
        'demo_keep_confirmed_at', NULL, 'scraped_data', ${json(PREVIEW.scraped_data)}), 'd', jsonb_build_array(v_result, v_other));

  -- ── O esquema ──
  SELECT string_agg(DISTINCT n.nspname || '.' || r.relname, ', ') INTO v_found
    FROM pg_attribute a JOIN pg_class r ON r.oid = a.attrelid JOIN pg_namespace n ON n.oid = r.relnamespace
   WHERE a.attname IN ('restaurant_id', 'restaurant_info_id', 'restaurant_config_id') AND a.attnum > 0 AND NOT a.attisdropped
     AND r.relkind IN ('r', 'p') AND r.relpersistence <> 't' AND n.nspname <> ALL (ARRAY['pg_catalog', 'information_schema'])
     AND n.nspname || '.' || r.relname <> ALL (v_deletes || v_keeps);
  v_checks := v_checks || jsonb_build_object('n', 'every table with a restaurant key is in the DELETE list or in the KEEP list',
    'ok', v_found IS NULL, 'd', v_found);

  -- Apagar uma linha não pode mexer numa tabela que ninguém decidiu.
  SELECT string_agg(f.conrelid::regclass || ' -> ' || f.confrelid::regclass || ' (' || f.confdeltype::text || ')', ', ') INTO v_found
    FROM pg_constraint f JOIN pg_class r ON r.oid = f.conrelid JOIN pg_namespace n ON n.oid = r.relnamespace
    JOIN pg_class g ON g.oid = f.confrelid JOIN pg_namespace m ON m.oid = g.relnamespace
   WHERE f.contype = 'f' AND m.nspname || '.' || g.relname = ANY (v_deletes || 'public.tables'::text)
     AND n.nspname || '.' || r.relname <> ALL (v_deletes);
  v_checks := v_checks || jsonb_build_object('n', 'no foreign key reaches a table outside the DELETE list', 'ok', v_found IS NULL, 'd', v_found);

  v_error := 'nenhum erro';
  BEGIN
    PERFORM pg_temp.semear('public.keypad_reservation_actions', jsonb_build_object('restaurant_id', v_a->>'R', 'caller', ${text(PHONE)},
      'reservation_code', 'PROVA', 'reservation_snapshot', '{}'::jsonb, 'action', 'cancel'));
  EXCEPTION WHEN check_violation THEN v_error := SQLERRM;
  END;
  v_checks := v_checks || jsonb_build_object('n', 'keypad_reservation_actions still refuses a test restaurant',
    'ok', v_error LIKE '%restaurant_id_check%', 'd', v_error);

  v_checks := v_checks || jsonb_build_object('n', 'only service_role can execute the function',
    'ok', (SELECT has_function_privilege('service_role', p.oid, 'EXECUTE') AND NOT has_function_privilege('anon', p.oid, 'EXECUTE')
        AND NOT has_function_privilege('authenticated', p.oid, 'EXECUTE') AND NOT p.prosecdef AND p.proconfig = ARRAY['search_path=""']
      FROM pg_proc p WHERE p.oid = 'public.promote_test_restaurant(uuid,uuid,text,jsonb,jsonb)'::regprocedure));

  -- ── O resultado é um erro nos dois casos. É ele que desfaz tudo. ──
  FOR v_other IN SELECT value FROM jsonb_array_elements(v_checks) LOOP
    v_ok := coalesce((v_other->>'ok')::boolean, false);
    IF NOT v_ok THEN v_failed := v_failed + 1; END IF;
    v_lines := v_lines || E'\\n' || CASE WHEN v_ok THEN 'ok - ' || (v_other->>'n')
      ELSE 'FALHOU - ' || (v_other->>'n') || coalesce(': ' || (v_other->>'d'), '') END;
  END LOOP;
  SELECT string_agg(t.tgrelid::regclass || '.' || t.tgname, ', ' ORDER BY t.tgrelid::regclass::text, t.tgname) INTO v_found
    FROM pg_trigger t JOIN pg_class r ON r.oid = t.tgrelid JOIN pg_namespace n ON n.oid = r.relnamespace
   WHERE NOT t.tgisinternal AND n.nspname || '.' || r.relname = ANY (v_deletes || ARRAY['public.tables', 'public.onboarding_setup_steps', 'restaurant.restaurant_config']);
  v_lines := v_lines || E'\\ninfo - triggers on the tables written: ' || coalesce(v_found, 'none')
    || CASE WHEN to_regclass('public.manager_whatsapp_messages') IS NULL THEN E'\\ninfo - public.manager_whatsapp_messages does not exist here' ELSE '' END;
  RAISE EXCEPTION '%: % de % checagens; tudo desfeito%', CASE WHEN v_failed = 0 THEN 'PROVA OK' ELSE 'PROVA FALHOU' END,
    jsonb_array_length(v_checks) - v_failed, jsonb_array_length(v_checks), v_lines;
END
$prova$;
`;
}

// What the function assumes about the schema, as one SELECT on the catalog.
// Every row with ok = false needs a decision before the migration is applied.
function schemaSql() {
  const deletes = list([...new Set(DELETE.map(item => item.table))]);
  const columns = json([...DELETE.map(({ table }) => [table, 'restaurant_id'])
    .filter(([table]) => !/(restaurant_registry|agent_conversations|conversation_flags)$/.test(table)),
  ['public.restaurant_registry', 'id'], ['public.agent_conversations', 'restaurant_info_id'], ['public.agent_conversations', 'id'],
  ['public.ml_interventions', 'reservation_id'], ['public.reservations', 'id'],
  ['public.tables', 'restaurant_id'], ['restaurant.restaurant_config', 'id'], ['restaurant.restaurant_config', 'user_id'],
  ['restaurant.restaurant_config', 'demo_token']]);
  return `-- Só leitura (scripts/prova-promocao.cjs --schema). Toda linha com ok = false pede uma decisão.
WITH apaga AS (SELECT unnest(${deletes}) AS nome),
colunas AS (SELECT DISTINCT c->>0 AS nome, c->>1 AS coluna FROM jsonb_array_elements(${columns}) c),
tipos AS (
  SELECT n.nspname || '.' || r.relname AS nome, a.attname AS coluna, format_type(a.atttypid, NULL) AS tipo
    FROM pg_attribute a JOIN pg_class r ON r.oid = a.attrelid JOIN pg_namespace n ON n.oid = r.relnamespace
   WHERE a.attnum > 0 AND NOT a.attisdropped AND r.relkind IN ('r', 'p') AND n.nspname NOT IN ('pg_catalog', 'information_schema')
)
SELECT * FROM (
  SELECT 'tabela e direito de DELETE' AS o_que, nome AS onde,
         CASE WHEN to_regclass(nome) IS NULL THEN 'a tabela não existe'
              WHEN NOT (has_table_privilege('service_role', to_regclass(nome), 'SELECT') AND has_table_privilege('service_role', to_regclass(nome), 'DELETE')) THEN 'falta direito' ELSE 'existe' END AS achado,
         CASE WHEN to_regclass(nome) IS NULL THEN nome = 'public.manager_whatsapp_messages'
              ELSE has_table_privilege('service_role', to_regclass(nome), 'SELECT') AND has_table_privilege('service_role', to_regclass(nome), 'DELETE') END AS ok
    FROM apaga
  UNION ALL
  SELECT 'coluna uuid', c.nome || '.' || c.coluna, coalesce(t.tipo, 'não existe'),
         coalesce(t.tipo = 'uuid', c.nome = 'public.manager_whatsapp_messages' AND to_regclass(c.nome) IS NULL)
    FROM colunas c LEFT JOIN tipos t USING (nome, coluna)
  UNION ALL
  SELECT 'ligação com o registro de voz', 'public.conversation_flags.conversation_id', coalesce(max(tipo), 'não existe'),
         coalesce(max(tipo) = (SELECT tipo FROM tipos WHERE nome = 'public.agent_conversations' AND coluna = 'id'), false)
    FROM tipos WHERE nome = 'public.conversation_flags' AND coluna = 'conversation_id'
  UNION ALL
  SELECT 'chave de restaurante sem lista', nome, string_agg(coluna, ', '), false
    FROM tipos WHERE coluna IN ('restaurant_id', 'restaurant_info_id', 'restaurant_config_id')
     AND nome <> ALL (${deletes} || ${list(KEEP)}) GROUP BY nome
  UNION ALL
  SELECT 'chave estrangeira para tabela apagada', f.conrelid::regclass::text, pg_get_constraintdef(f.oid),
         n.nspname || '.' || r.relname IN (SELECT nome FROM apaga)
    FROM pg_constraint f JOIN pg_class r ON r.oid = f.conrelid JOIN pg_namespace n ON n.oid = r.relnamespace
    JOIN pg_class g ON g.oid = f.confrelid JOIN pg_namespace m ON m.oid = g.relnamespace
   WHERE f.contype = 'f' AND (m.nspname || '.' || g.relname IN (SELECT nome FROM apaga) OR f.confrelid = to_regclass('public.tables'))
  UNION ALL
  SELECT 'gatilho', t.tgrelid::regclass::text, pg_get_triggerdef(t.oid), true
    FROM pg_trigger t JOIN pg_class r ON r.oid = t.tgrelid JOIN pg_namespace n ON n.oid = r.relnamespace
   WHERE NOT t.tgisinternal AND (n.nspname || '.' || r.relname IN (SELECT nome FROM apaga)
      OR n.nspname || '.' || r.relname IN ('public.tables', 'public.onboarding_setup_steps', 'restaurant.restaurant_config'))
) x ORDER BY ok, o_que, onde;
`;
}

// Runs the block and prints its message. The block must fail; success would
// mean that something stayed in the database.
async function runProof(db, title) {
  let error = { message: 'PROVA FALHOU: o bloco terminou sem erro, então algo ficou gravado' };
  try { await db.query(proofSql()); } catch (err) { error = err; }
  if (!error.message.startsWith('PROVA OK')) throw new Error([title, error.message, error.where].filter(Boolean).join('\n'));
  console.log(`# ${title}\n${error.message}`);
}

const isLocal = () => /^(localhost|127\.0\.0\.1|::1|\/.*)$/.test(process.env.PGHOST);

async function main() {
  if (process.argv.includes('--sql')) { process.stdout.write(proofSql()); return; }
  if (process.argv.includes('--schema')) { process.stdout.write(schemaSql()); return; }
  if (!process.env.PGHOST) throw new Error('Set PGHOST (and the other PG* variables)');
  const { Client } = require('pg');
  const connect = async (extra = {}) => {
    const db = new Client({ application_name: 'prova-promocao', ...extra });
    await db.connect();
    return db;
  };

  const main = await connect();
  let source;
  try {
    source = (await main.query('SELECT current_database() AS name')).rows[0].name;
    await runProof(main, 'one connection');
    const left = await main.query("SELECT count(*)::int AS n FROM restaurant.restaurant_config WHERE restaurant_name IN ('Prova de promocao', 'Casa Promovida')");
    if (left.rows[0].n !== 0) throw new Error('a prova deixou linhas no banco');
    console.log('ok - nothing stayed in the database');
  } finally {
    await main.end();
  }

  if (!isLocal()) {
    console.log('NOT RUN - two calls at the same time: it commits rows, so it runs only on a local server');
    return;
  }

  const copy = `prova_promocao_${randomBytes(4).toString('hex')}`;
  const admin = await connect({ database: 'template1' });
  const open = [];
  try {
    await admin.query(`CREATE DATABASE ${copy} TEMPLATE "${source.replace(/"/g, '""')}"`);
    const one = await connect({ database: copy }); open.push(one);
    const two = await connect({ database: copy }); open.push(two);
    const watch = await connect({ database: copy }); open.push(watch);
    await watch.query(seedFunction('public'));
    const restaurant = async (extra = {}) => {
      const id = randomUUID(); const token = randomUUID();
      await watch.query('SELECT public.semear($1, $2)', ['restaurant.restaurant_config', restaurantRow({
        id, user_id: randomUUID(), demo_token: token, demo_expires_at: '2099-01-01', slug: `prova-${id}`, email: `prova+${id.slice(0, 8)}@example.test`, ...extra,
      })]);
      return { id, token };
    };
    const promote = (db, token, owner) => db.query('SELECT public.promote_test_restaurant($1, $2, $3, $4, $5) AS r',
      [token, owner, 'dono@example.test', '{}', JSON.stringify(TABLES)]).then(({ rows }) => rows[0].r.status);
    // Another account asks for its own code: the write of /api/demo/keep-code.
    const takeOver = owner => async (db, token) => {
      await db.query("UPDATE restaurant.restaurant_config SET demo_keep_owner = $1, demo_keep_code = '482915', demo_keep_confirmed_at = NULL WHERE demo_token = $2", [owner, token]);
      return 'taken over';
    };
    // The first call has finished its work but not committed; the second must
    // be seen waiting for a lock before the first commits.
    const race = async (first, second, firstCall = promote) => {
      for (const db of [one, two]) { await db.query('BEGIN'); await db.query('SET LOCAL ROLE service_role'); }
      const pid = (await two.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
      const a = await firstCall(one, ...first);
      const pending = promote(two, ...second);
      pending.catch(() => {});
      let waited = false;
      for (let i = 0; i < 100 && !waited; i += 1) {
        await new Promise(resolve => setTimeout(resolve, 20));
        waited = (await watch.query("SELECT wait_event_type = 'Lock' AS w FROM pg_stat_activity WHERE pid = $1", [pid])).rows[0].w === true;
      }
      await one.query('COMMIT');
      const b = await pending;
      await two.query('COMMIT');
      return `${a}, ${waited ? 'waited, ' : ''}${b}`;
    };
    const owned = async owner => (await watch.query('SELECT count(*)::int AS n FROM restaurant.restaurant_config WHERE user_id = $1', [owner])).rows[0].n;
    const check = (name, actual, expected) => {
      if (actual !== expected) throw new Error(`FALHOU - ${name}: ${actual}`);
      console.log(`ok - ${name}`);
    };

    console.log('# two connections, on a throwaway copy');
    const [x, y, z] = [await restaurant(), await restaurant(), await restaurant()];
    const [o1, o2, o3] = [randomUUID(), randomUUID(), randomUUID()];
    check('the same owner, two test restaurants at once: only one is promoted',
      `${await race([x.token, o1], [y.token, o1])}; rows ${await owned(o1)}`, 'promoted, waited, owner_has_restaurant; rows 1');
    check('the same test restaurant, two owners at once: only one is promoted',
      `${await race([y.token, o2], [y.token, o3])}; rows ${await owned(o2)} and ${await owned(o3)}`, 'promoted, waited, not_found; rows 1 and 0');
    check('a double click: the same owner and test restaurant at once: only one is promoted',
      `${await race([z.token, o3], [z.token, o3])}; rows ${await owned(o3)}`, 'promoted, waited, owner_has_restaurant; rows 1');

    const o4 = randomUUID();
    const p = await restaurant({ ...PREVIEW, demo_keep_owner: o4, demo_keep_confirmed_at: '2026-12-22T10:00:00Z' });
    check('a preview taken over by another account while its confirmed owner promotes: refused',
      `${await race([p.token], [p.token, o4], takeOver(o2))}; rows ${await owned(o4)}`, 'taken over, waited, lead_code_required; rows 0');

    await watch.query('DROP TABLE IF EXISTS public.manager_whatsapp_messages');
    await runProof(watch, 'one connection, database without manager_whatsapp_messages');
  } finally {
    await Promise.all(open.map(db => db.end().catch(() => {})));
    await admin.query(`DROP DATABASE IF EXISTS ${copy} WITH (FORCE)`);
    await admin.end();
  }
}

main().catch(err => { console.error(err.message); process.exit(1); });
