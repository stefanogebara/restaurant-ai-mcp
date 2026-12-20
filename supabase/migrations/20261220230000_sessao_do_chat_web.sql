-- The demo web chat (POST /api/demo/web-chat) keeps its conversation in
-- whatsapp_sessions with inbound_provider = 'web' and inbound_receiver =
-- 'web:<restaurant uuid>'. The scope check accepted only meta, twilio and waha,
-- so every web chat session insert failed in production on 20/12/2026
-- ("IA indisponível agora" on every demo). This adds 'web' to the list.
-- Nothing else changes: existing rows already satisfy the new check.
--
-- To undo: run the same two statements with the list ('meta','twilio','waha'),
-- after deleting the rows where inbound_provider = 'web'.

ALTER TABLE public.whatsapp_sessions
  DROP CONSTRAINT IF EXISTS whatsapp_sessions_inbound_scope_check;

ALTER TABLE public.whatsapp_sessions
  ADD CONSTRAINT whatsapp_sessions_inbound_scope_check CHECK (
    (inbound_provider IS NULL AND inbound_receiver IS NULL)
    OR (
      inbound_provider IS NOT NULL
      AND inbound_provider = ANY (ARRAY['meta'::text, 'twilio'::text, 'waha'::text, 'web'::text])
      AND inbound_receiver IS NOT NULL
      AND length(inbound_receiver) >= 1
      AND length(inbound_receiver) <= 80
    )
  );
