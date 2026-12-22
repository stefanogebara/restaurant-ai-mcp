-- Entrega das mensagens que a Seatable manda ao GERENTE (briefings, alertas,
-- relatorio diario). A Meta ACEITA texto livre fora da janela de 24 h e so
-- depois avisa que falhou; sem esta tabela o aviso se perdia e o gerente ficava
-- sem nada. O corpo fica guardado so ate a entrega, no maximo 7 dias (o
-- proximo envio apaga os mais velhos): e o que vai por e-mail quando o WhatsApp
-- nao entrega.
CREATE TABLE public.manager_whatsapp_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id uuid NOT NULL REFERENCES restaurant.restaurant_config(id) ON DELETE CASCADE,
  kind text NOT NULL,
  body text,
  provider_message_id text UNIQUE,
  status text NOT NULL DEFAULT 'requested'
    CHECK (status IN ('requested','accepted','sent','delivered','read','failed')),
  error_code integer,
  error_message text,
  email_status text NOT NULL DEFAULT 'none'
    CHECK (email_status IN ('none','sending','sent','no_address','failed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  status_updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX manager_whatsapp_messages_restaurant_idx
  ON public.manager_whatsapp_messages (restaurant_id, created_at DESC);
ALTER TABLE public.manager_whatsapp_messages ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.manager_whatsapp_messages FROM anon, authenticated;
GRANT ALL ON public.manager_whatsapp_messages TO service_role;
