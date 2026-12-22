-- Disposable local schema for scripts/prova-promocao.cjs. Never load it into a
-- shared database. From the repository root, on an empty local Postgres that
-- has pgvector:
--   psql -v ON_ERROR_STOP=1 -f scripts/_lib/prova-promocao-schema.sql
--   psql -v ON_ERROR_STOP=1 -f supabase/migrations/<ts>_promover_restaurante_de_teste.sql
--   PGHOST=… node scripts/prova-promocao.cjs
--
-- Part 1 is an APPROXIMATION: tables that production has and no migration in
-- this repository creates. Columns come from scripts/schema-snapshot.json, or
-- from what the code writes. The foreign keys of the DELETE list and the types
-- of its keys were read in production on 22/12/2026. Part 2 loads the real migration files.
\set ON_ERROR_STOP on

CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS vector;
DO $$ BEGIN
  CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS 'SELECT NULL::uuid';
CREATE SCHEMA restaurant;
GRANT USAGE ON SCHEMA public, restaurant TO anon, authenticated, service_role;
-- What Supabase sets on a new project: the API roles get every table of public.
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;

-- ── Part 1: approximations ─────────────────────────────────────────────────
CREATE TYPE public.restaurant_type AS ENUM ('fine_dining', 'casual_dining', 'fast_casual', 'cafe', 'bar', 'steakhouse', 'italian', 'japanese', 'mexican', 'other');
CREATE TYPE public.table_status AS ENUM ('available', 'occupied', 'reserved', 'cleaning', 'maintenance');
CREATE TYPE public.subscription_status AS ENUM ('active', 'trialing', 'past_due', 'canceled', 'unpaid', 'incomplete');
CREATE FUNCTION public.update_updated_at_column() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN NEW.updated_at = NOW(); RETURN NEW; END $$;

-- Constraints from database/migrations/restaurant_config_migration.sql, without
-- its foreign key to auth.users: a test restaurant has a made-up user_id.
CREATE TABLE restaurant.restaurant_config (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  restaurant_name varchar(255) NOT NULL, restaurant_type public.restaurant_type NOT NULL,
  city varchar(100) NOT NULL, country varchar(100) NOT NULL,
  email varchar(255) NOT NULL CONSTRAINT valid_email CHECK (email ~* '^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$'),
  phone varchar(50) NOT NULL, website varchar(500), voice_id varchar(100) NOT NULL DEFAULT 'default',
  business_hours jsonb NOT NULL CONSTRAINT valid_business_hours CHECK (business_hours ?& ARRAY['monday','tuesday','wednesday','thursday','friday','saturday','sunday']),
  table_configuration jsonb NOT NULL DEFAULT '[]', reservation_settings jsonb NOT NULL DEFAULT '{}',
  average_dining_duration_minutes integer NOT NULL DEFAULT 90 CHECK (average_dining_duration_minutes > 0),
  max_concurrent_reservations integer DEFAULT 50, team_members jsonb DEFAULT '[]', ai_config jsonb DEFAULT '{}',
  is_active boolean NOT NULL DEFAULT true, onboarding_completed boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  slug varchar UNIQUE, agent_language text NOT NULL, timezone text NOT NULL,
  is_demo boolean NOT NULL DEFAULT false, demo_token uuid, demo_expires_at timestamptz,
  demo_contact_email text, demo_contact_name text, demo_converted_at timestamptz,
  ai_personality jsonb, scraped_data jsonb, metric_profile jsonb, restaurant_profile jsonb, menu_url text,
  elevenlabs_agent_id text, whatsapp_enabled boolean DEFAULT false, deposit_config jsonb
);
-- As in production: one real restaurant for each owner, and one row for each token.
CREATE UNIQUE INDEX restaurant_config_real_owner ON restaurant.restaurant_config (user_id) WHERE NOT is_demo;
CREATE UNIQUE INDEX restaurant_config_demo_token ON restaurant.restaurant_config (demo_token) WHERE demo_token IS NOT NULL;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON restaurant.restaurant_config
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TABLE public.tables (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), restaurant_id uuid NOT NULL, table_number integer NOT NULL, capacity integer NOT NULL,
  location varchar DEFAULT 'Main', status public.table_status DEFAULT 'available', current_service_id uuid,
  is_active boolean DEFAULT true, is_fixed boolean DEFAULT false, is_fixed_seating boolean DEFAULT false,
  is_joinable boolean DEFAULT false, shape varchar DEFAULT 'square', created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now()
);
CREATE TABLE public.reservations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), reservation_id text NOT NULL UNIQUE, restaurant_id uuid NOT NULL,
  customer_name text NOT NULL, customer_phone text, customer_email text, party_size integer NOT NULL, date date NOT NULL, time time NOT NULL,
  status text NOT NULL DEFAULT 'pending', table_ids text[], checked_in_at timestamptz, source varchar DEFAULT 'manual', external_id text,
  special_requests text, notes text, deposit_payment_intent_id text, deposit_amount numeric,
  created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now()
);
CREATE TABLE public.guest_feedback (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), restaurant_id uuid NOT NULL,
  reservation_id uuid REFERENCES public.reservations(id),
  customer_phone text NOT NULL, customer_name text, rating integer, comment text, channel text, status text NOT NULL DEFAULT 'pending',
  sent_at timestamptz, whatsapp_message_id text, created_at timestamptz DEFAULT now()
);
CREATE TABLE public.service_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), restaurant_id uuid NOT NULL, service_id text NOT NULL UNIQUE, reservation_id text,
  customer_name text NOT NULL, customer_phone text, party_size integer NOT NULL, table_ids text[], seated_at timestamptz DEFAULT now(),
  estimated_departure timestamptz, actual_departure timestamptz, status text NOT NULL, special_requests text, total_bill numeric
);
CREATE TABLE public.waitlist (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), waitlist_id text NOT NULL, restaurant_id uuid NOT NULL, customer_name text NOT NULL,
  customer_phone text, party_size integer NOT NULL, status text DEFAULT 'waiting', added_at timestamptz DEFAULT now()
);
CREATE TABLE public.guest_memories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), restaurant_id uuid NOT NULL, guest_phone text NOT NULL, memory_type text NOT NULL,
  content text NOT NULL, importance integer NOT NULL DEFAULT 5,
  source_type text CHECK (source_type IN ('voice_call', 'whatsapp', 'booking_portal', 'walk_in', 'manager_input', 'reflection_synthesis', 'dna_import')),
  source_id text, embedding vector(1536), created_at timestamptz DEFAULT now()
);
CREATE TABLE public.ml_interventions (
  intervention_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id uuid NOT NULL REFERENCES restaurant.restaurant_config(id) ON DELETE CASCADE,
  reservation_id uuid REFERENCES public.reservations(id) ON DELETE SET NULL, notes text, ml_risk_score numeric, ml_risk_level text,
  intervention_type text, action_taken boolean DEFAULT false, actual_outcome text, created_at timestamptz DEFAULT now()
);
CREATE TABLE public.customer_consent (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), restaurant_id uuid NOT NULL, customer_phone text NOT NULL, consent_type text NOT NULL,
  opted_in boolean NOT NULL, opted_out_at timestamptz, UNIQUE (restaurant_id, customer_phone, consent_type)
);
CREATE TABLE restaurant.retention_campaigns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), restaurant_id uuid, customer_id text NOT NULL, campaign_type text NOT NULL,
  message text, channel text, status text, created_at timestamptz DEFAULT now()
);
CREATE TABLE public.campaign_recipients (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), campaign_id uuid NOT NULL REFERENCES restaurant.retention_campaigns(id),
  restaurant_id uuid NOT NULL, customer_phone text NOT NULL, customer_name text, status text NOT NULL DEFAULT 'pending'
);
CREATE TABLE public.revenue_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), restaurant_id uuid NOT NULL, amount_cents integer NOT NULL, currency text, payment_method text,
  customer_name text, customer_phone text, reservation_id text, recorded_at timestamptz DEFAULT now(), pos_provider text, pos_transaction_id text
);
CREATE TABLE public.agent_conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), conversation_id text NOT NULL UNIQUE, agent_id text, restaurant_info_id uuid,
  caller_phone text, called_phone text, transcript jsonb, summary text, outcome text, started_at timestamptz DEFAULT now(), ended_at timestamptz
);
CREATE TABLE public.conversation_flags (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), conversation_id uuid NOT NULL REFERENCES public.agent_conversations(id) ON DELETE CASCADE,
  flag_type text NOT NULL, severity text NOT NULL CHECK (severity IN ('critical', 'warning', 'info')), details jsonb
);
CREATE TABLE public.subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), restaurant_id uuid NOT NULL REFERENCES restaurant.restaurant_config(id) ON DELETE CASCADE,
  subscription_id text NOT NULL UNIQUE, customer_id text NOT NULL, customer_email text NOT NULL, plan_name text NOT NULL, price_id text NOT NULL,
  status public.subscription_status NOT NULL, current_period_start timestamptz, current_period_end timestamptz, trial_end timestamptz,
  canceled_at timestamptz, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now()
);
CREATE TABLE restaurant.customer_ltv (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), customer_id text NOT NULL, customer_phone text, customer_name text, total_visits integer DEFAULT 0,
  updated_at timestamptz DEFAULT now()
);
CREATE TABLE restaurant.ai_generation_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), restaurant_id uuid NOT NULL, kind text NOT NULL, provider text NOT NULL, model text,
  cost_cents integer NOT NULL DEFAULT 0, prompt_chars integer, asset_url text, created_at timestamptz DEFAULT now()
);
CREATE TABLE restaurant.scheduled_instagram_posts (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), restaurant_id uuid NOT NULL);
CREATE TABLE restaurant.instagram_video_jobs (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), restaurant_id uuid NOT NULL);
CREATE TABLE restaurant.restaurant_members (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), restaurant_id uuid NOT NULL);
CREATE TABLE restaurant.voice_ab_tests (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), restaurant_id uuid NOT NULL);
CREATE TABLE restaurant.stripe_connect_accounts (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), restaurant_id uuid NOT NULL);
-- They exist in production with no restaurant key, so they are in neither list.
CREATE TABLE public.pricing_rules (id uuid PRIMARY KEY DEFAULT gen_random_uuid());
CREATE TABLE restaurant.service_records (id uuid PRIMARY KEY DEFAULT gen_random_uuid());
CREATE TABLE restaurant.ml_interventions (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), reservation_id varchar);
CREATE TABLE public.pos_menu_items (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), restaurant_id uuid NOT NULL);
-- No migration shows a grant on these two. The API reads and writes them.
GRANT SELECT, INSERT, UPDATE, DELETE ON restaurant.restaurant_config, restaurant.customer_ltv, restaurant.retention_campaigns TO service_role;

-- ── Part 2: the real migrations ────────────────────────────────────────────
\ir ../../migrations/20260521_phase_dd_reservations_fk_cascade.sql
\ir ../../api/_app/migrations/20260415_briefings_log.sql
\ir ../../api/_app/migrations/20260419_waha_events.sql
\ir ../../api/_app/migrations/20260422_whatsapp_processing_lock.sql
\ir ../../api/_app/migrations/20260423_usage_tracking.sql
\ir ../../migrations/20260331_surveys_and_events.sql
\ir ../../supabase/migrations/20260228000001_create_restaurant_registry.sql
\ir ../../supabase/migrations/20260228000002_create_whatsapp_sessions.sql
\ir ../../supabase/migrations/20260301_manager_agent.sql
\ir ../../supabase/migrations/20260301_manager_voice_alerts.sql
\ir ../../supabase/migrations/20260301_referrals_timestamps.sql
\ir ../../supabase/migrations/20260302_customer_push_subscriptions.sql
\ir ../../supabase/migrations/20260311_demo_nurture_columns.sql
\ir ../../supabase/migrations/20260314_upsell_messages_log.sql
\ir ../../supabase/migrations/20260316_voice_experiments.sql
\ir ../../supabase/migrations/20260327_crm_tags_notes.sql
\ir ../../supabase/migrations/20260330_coupons.sql
\ir ../../supabase/migrations/20260331_ticketed_events.sql
\ir ../../supabase/migrations/20260401_api_keys.sql
\ir ../../supabase/migrations/20260401_campaign_automations.sql
\ir ../../supabase/migrations/20260402_add_restaurant_id_to_customer_ltv.sql
\ir ../../supabase/migrations/20260409_restaurant_wiki_pages.sql
\ir ../../supabase/migrations/20260411_whatsapp_test_messages.sql
\ir ../../supabase/migrations/20260412_pos_connections.sql
\ir ../../supabase/migrations/20260412_registry_whatsapp_phone_number_id.sql
\ir ../../supabase/migrations/20260430_proactive_comms_queue.sql
\ir ../../supabase/migrations/20260518_restaurant_learning_tables.sql
\ir ../../supabase/migrations/20260518_grant_service_role_learning_tables.sql
\ir ../../supabase/migrations/20260529_stripe_deposit_routing_events.sql
\ir ../../supabase/migrations/20260602_instagram_connections.sql
\ir ../../supabase/migrations/20260609_phase_c_grants.sql
\ir ../../supabase/migrations/20261020161643_whatsapp_receiver_sessions.sql
\ir ../../supabase/migrations/20261107_agent_conversations_service_role_only.sql
\ir ../../supabase/migrations/20261107135839_voice_active_phone_e164.sql
\ir ../../supabase/migrations/20261109002803_reservation_whatsapp_receipts.sql
\ir ../../supabase/migrations/20261111004327_sandbox_keypad_reservation_actions.sql
\ir ../../supabase/migrations/20261118192634_onboarding_recovery.sql
\ir ../../supabase/migrations/20261118192636_public_booking_deposits.sql
\ir ../../supabase/migrations/20261118194000_hosted_reservation_deposits.sql
\ir ../../supabase/migrations/20261119201000_reservation_deposit_refunds.sql
\ir ../../supabase/migrations/20261119221236_reservation_deposit_changes.sql
\ir ../../supabase/migrations/20261119233635_reservation_deposit_service_lifecycle.sql
\ir ../../supabase/migrations/20261220120000_reservas_de_teste.sql
\ir ../../supabase/migrations/20261220230000_sessao_do_chat_web.sql
\ir ../../supabase/migrations/20261222100000_entrega_mensagens_gerente.sql

-- No migration grants this one, and the API deletes notes from it.
GRANT SELECT, INSERT, UPDATE, DELETE ON restaurant.customer_notes TO service_role;
-- As in production: service_role may not delete from these two (both are kept).
REVOKE DELETE ON restaurant.voice_ab_tests, restaurant.voice_experiments FROM service_role;
