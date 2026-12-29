-- Sentar um walk-in numa transação só.
--
-- Auditoria de 28/12/2026 (tasks/audit-2026-12-28.md, defeito F2): o painel
-- criava o atendimento e depois marcava as mesas, em gravações separadas e sem
-- olhar o estado da mesa. Dois walk-ins na mesma mesa eram aceitos, e a mesa
-- ficava com dois atendimentos ativos. A reserva já entrava por uma função que
-- trava e confere (seat_booked_party); o walk-in agora faz o mesmo.
--
-- A função trava as mesas escolhidas, recusa se alguma não existe, não está
-- ativa ou não está livre, e só então grava o atendimento e ocupa as mesas.
-- Dois pedidos ao mesmo tempo: o segundo espera a trava e é recusado.

CREATE FUNCTION public.seat_walk_in(
  p_restaurant_id uuid, p_service_id text, p_table_ids uuid[],
  p_customer_name text, p_customer_phone text, p_party_size integer, p_special_requests text,
  p_seated_at timestamptz, p_estimated_departure timestamptz
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  -- service_records stores table numbers as text, including existing rows.
  chosen_tables text[];
  tables_available boolean;
BEGIN
  IF p_table_ids IS NULL OR cardinality(p_table_ids) = 0 THEN
    RETURN jsonb_build_object('state', 'tables_unavailable');
  END IF;

  SELECT array_agg(t.table_number::text ORDER BY t.id), bool_and(t.status = 'available' AND t.is_active IS TRUE)
    INTO chosen_tables, tables_available
    FROM (SELECT id, table_number, status, is_active FROM public.tables
           WHERE restaurant_id = p_restaurant_id AND id = ANY(p_table_ids) ORDER BY id FOR UPDATE) t;
  IF tables_available IS DISTINCT FROM true
     OR cardinality(chosen_tables) <> (SELECT count(DISTINCT x) FROM unnest(p_table_ids) x) THEN
    RETURN jsonb_build_object('state', 'tables_unavailable');
  END IF;

  INSERT INTO public.service_records (restaurant_id, service_id, reservation_id, customer_name, customer_phone,
    party_size, table_ids, seated_at, estimated_departure, special_requests, status)
  VALUES (p_restaurant_id, p_service_id, NULL, p_customer_name, p_customer_phone,
    p_party_size, chosen_tables, p_seated_at, p_estimated_departure, p_special_requests, 'active');

  UPDATE public.tables SET status = 'occupied', current_service_id = NULL
   WHERE restaurant_id = p_restaurant_id AND id = ANY(p_table_ids);

  RETURN jsonb_build_object('state', 'seated', 'service_id', p_service_id,
    'estimated_departure', p_estimated_departure, 'table_ids', to_jsonb(p_table_ids));
END;
$$;

REVOKE ALL ON FUNCTION public.seat_walk_in(uuid, text, uuid[], text, text, integer, text, timestamptz, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.seat_walk_in(uuid, text, uuid[], text, text, integer, text, timestamptz, timestamptz) TO service_role;
