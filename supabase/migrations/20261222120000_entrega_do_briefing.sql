-- Delivery result of each manager briefing.
--
-- WhatsApp accepts a message and only later reports, by webhook, that it did not
-- deliver it (error 131047 outside the 24-hour window). Without a record, the
-- briefing disappeared with no trace. The text is kept in body only until the
-- message is delivered or e-mailed (7 days at most, cleared by the next briefing),
-- because it can contain guest names.
--
-- briefings_log has row-level security on and no policy: only service_role reads it.

ALTER TABLE public.briefings_log
  ADD COLUMN IF NOT EXISTS body text,
  ADD COLUMN IF NOT EXISTS message_id text,
  ADD COLUMN IF NOT EXISTS delivery_status text,
  ADD COLUMN IF NOT EXISTS delivery_error_code integer,
  ADD COLUMN IF NOT EXISTS delivery_error text,
  ADD COLUMN IF NOT EXISTS emailed_at timestamptz;

-- The webhook looks a briefing up by message id when Meta omits the callback data.
CREATE INDEX IF NOT EXISTS briefings_log_message_id
  ON public.briefings_log (message_id) WHERE message_id IS NOT NULL;
