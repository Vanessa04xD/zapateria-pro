-- Ventas sin internet: cada venta lleva un id generado en el teléfono (client_id).
-- Si el teléfono la manda dos veces (se cortó la señal a medio camino), se registra una sola vez.

alter table public.sales add column if not exists client_id uuid;
create unique index if not exists sales_client_id_key on public.sales (store_id, client_id) where client_id is not null;

create or replace function public.register_sale_once(
  p_client_id uuid,
  p_store uuid,
  p_items jsonb,
  p_payment public.payment_method default 'cash',
  p_customer text default null,
  p_note text default null,
  p_sold_at timestamptz default null
) returns public.sales language plpgsql security definer set search_path = '' as $$
declare s public.sales;
begin
  if not public.is_member(p_store) then raise exception 'Sin acceso a esta tienda'; end if;
  if p_client_id is null then raise exception 'Falta el identificador de la venta'; end if;
  perform pg_advisory_xact_lock(hashtext(p_store::text));

  select * into s from public.sales where store_id = p_store and client_id = p_client_id;
  if s.id is not null then return s; end if;  -- ya se había registrado

  s := public.register_sale(p_store, p_items, p_payment, p_customer, p_note);
  -- Hora real de la venta (si se hizo sin internet), solo si es razonable
  update public.sales set client_id = p_client_id,
    created_at = case when p_sold_at between now() - interval '14 days' and now() then p_sold_at else created_at end
  where id = s.id returning * into s;
  return s;
end; $$;
revoke execute on function public.register_sale_once(uuid, uuid, jsonb, public.payment_method, text, text, timestamptz) from public, anon;
grant execute on function public.register_sale_once(uuid, uuid, jsonb, public.payment_method, text, text, timestamptz) to authenticated;
