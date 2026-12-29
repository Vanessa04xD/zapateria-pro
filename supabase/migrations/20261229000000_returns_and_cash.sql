-- Cambios, devoluciones y cierre de caja.
--
-- Devolución: los pares vuelven al inventario y se registra cuánto dinero se devolvió y cómo.
-- Cambio: lo devuelto queda como saldo a favor y se usa en una venta nueva. La venta nueva guarda
--   cuánto se pagó con saldo (credit_applied), así la caja solo cuenta el dinero que de verdad entró.
-- Cierre de caja: resumen del periodo (desde el último cierre) por método de pago, efectivo esperado
--   vs contado y la diferencia.

alter table public.stores add column if not exists timezone text not null default 'America/El_Salvador';
alter table public.sales add column if not exists credit_applied numeric(12,2) not null default 0 check (credit_applied >= 0);

create table if not exists public.sale_returns (
  id              uuid primary key default gen_random_uuid(),
  store_id        uuid not null references public.stores(id) on delete cascade,
  sale_id         uuid not null references public.sales(id) on delete cascade,
  number          integer not null,
  kind            text not null check (kind in ('refund', 'exchange')),
  returned_total  numeric(12,2) not null check (returned_total >= 0),   -- valor de lo devuelto
  refund_total    numeric(12,2) not null default 0 check (refund_total >= 0), -- dinero entregado a la clienta
  refund_method   public.payment_method,
  exchange_sale_id uuid references public.sales(id) on delete set null,
  note            text,
  created_by      uuid references auth.users(id) on delete set null,
  created_at      timestamptz not null default now(),
  unique (store_id, number)
);
create index if not exists sale_returns_store_idx on public.sale_returns (store_id, created_at desc);
create index if not exists sale_returns_sale_idx on public.sale_returns (sale_id);

create table if not exists public.sale_return_items (
  id           uuid primary key default gen_random_uuid(),
  return_id    uuid not null references public.sale_returns(id) on delete cascade,
  store_id     uuid not null references public.stores(id) on delete cascade,
  sale_item_id uuid not null references public.sale_items(id) on delete cascade,
  variant_id   uuid not null references public.variants(id) on delete restrict,
  size         text not null,
  qty          integer not null check (qty > 0),
  amount       numeric(12,2) not null check (amount >= 0)
);
create index if not exists sale_return_items_item_idx on public.sale_return_items (sale_item_id);

create table if not exists public.cash_closings (
  id            uuid primary key default gen_random_uuid(),
  store_id      uuid not null references public.stores(id) on delete cascade,
  period_start  timestamptz not null,
  period_end    timestamptz not null,
  opening_cash  numeric(12,2) not null default 0,
  expected_cash numeric(12,2) not null,
  counted_cash  numeric(12,2) not null,
  difference    numeric(12,2) not null,
  summary       jsonb not null,
  note          text,
  closed_by     uuid references auth.users(id) on delete set null,
  created_at    timestamptz not null default now()
);
create index if not exists cash_closings_store_idx on public.cash_closings (store_id, period_end desc);

alter table public.sale_returns enable row level security;
alter table public.sale_return_items enable row level security;
alter table public.cash_closings enable row level security;
drop policy if exists "members read returns" on public.sale_returns;
create policy "members read returns" on public.sale_returns for select to authenticated using (public.is_member(store_id));
drop policy if exists "members read return items" on public.sale_return_items;
create policy "members read return items" on public.sale_return_items for select to authenticated using (public.is_member(store_id));
drop policy if exists "members read closings" on public.cash_closings;
create policy "members read closings" on public.cash_closings for select to authenticated using (public.is_member(store_id));

-- ---------- Devolución o cambio ----------
-- p_items:     [{ "sale_item_id": uuid, "qty": int }]  lo que la clienta devuelve
-- p_mode:      'refund' (se devuelve dinero) | 'exchange' (se lleva otra cosa)
-- p_new_items: para cambio, lo que se lleva: [{ variant_id, size, qty, unit_price }]
-- p_payment:   para cambio, cómo paga la diferencia si lo nuevo cuesta más
-- p_refund_method: cómo se devuelve el dinero (devolución, o cambio por algo más barato)
create or replace function public.process_return(
  p_sale uuid,
  p_items jsonb,
  p_mode text,
  p_refund_method public.payment_method default 'cash',
  p_new_items jsonb default null,
  p_payment public.payment_method default 'cash',
  p_note text default null
) returns public.sale_returns language plpgsql security definer set search_path = '' as $$
declare
  s public.sales;
  r public.sale_returns;
  it jsonb;
  si public.sale_items;
  v_returned_before int;
  v_total numeric(12,2) := 0;
  v_number int;
  v_new public.sales;
  v_credit numeric(12,2);
begin
  select * into s from public.sales where id = p_sale for update;
  if s.id is null or not public.is_member(s.store_id) then raise exception 'Venta no encontrada'; end if;
  if s.status <> 'completed' then raise exception 'La venta está anulada'; end if;
  if p_mode not in ('refund', 'exchange') then raise exception 'Tipo de devolución inválido'; end if;
  if p_items is null or jsonb_array_length(p_items) = 0 then raise exception 'Elige qué se devuelve'; end if;
  if p_mode = 'exchange' and (p_new_items is null or jsonb_array_length(p_new_items) = 0) then
    raise exception 'Elige qué se lleva a cambio';
  end if;

  perform pg_advisory_xact_lock(hashtext(s.store_id::text));

  -- Valida cantidades y calcula el valor devuelto
  for it in select * from jsonb_array_elements(p_items) loop
    select * into si from public.sale_items where id = (it->>'sale_item_id')::uuid and sale_id = s.id;
    if si.id is null then raise exception 'Ese producto no es de esta venta'; end if;
    if (it->>'qty')::int <= 0 then raise exception 'Cantidad inválida'; end if;
    select coalesce(sum(qty), 0) into v_returned_before from public.sale_return_items where sale_item_id = si.id;
    if v_returned_before + (it->>'qty')::int > si.qty then
      raise exception 'Solo quedan % par(es) por devolver de ese producto', si.qty - v_returned_before;
    end if;
    v_total := v_total + (it->>'qty')::int * si.unit_price;
  end loop;

  select coalesce(max(number), 0) + 1 into v_number from public.sale_returns where store_id = s.store_id;
  insert into public.sale_returns (store_id, sale_id, number, kind, returned_total, refund_total, refund_method, note, created_by)
  values (s.store_id, s.id, v_number, p_mode, v_total, case when p_mode = 'refund' then v_total else 0 end,
          case when p_mode = 'refund' then p_refund_method end, nullif(trim(p_note), ''), auth.uid())
  returning * into r;

  -- Los pares devueltos vuelven al inventario
  for it in select * from jsonb_array_elements(p_items) loop
    select * into si from public.sale_items where id = (it->>'sale_item_id')::uuid;
    insert into public.sale_return_items (return_id, store_id, sale_item_id, variant_id, size, qty, amount)
    values (r.id, s.store_id, si.id, si.variant_id, si.size, (it->>'qty')::int, (it->>'qty')::int * si.unit_price);
    insert into public.stock_movements (store_id, variant_id, size, qty, kind, sale_id, note, created_by)
    values (s.store_id, si.variant_id, si.size, (it->>'qty')::int, 'return', s.id,
            (case when p_mode = 'refund' then 'Devolución' else 'Cambio' end) || ' de venta #' || s.number, auth.uid());
  end loop;

  -- Cambio: venta nueva pagada con el saldo; si sobra saldo, se devuelve la diferencia
  if p_mode = 'exchange' then
    v_new := public.register_sale(s.store_id, p_new_items, p_payment, s.customer_name,
                                  'Cambio de venta #' || s.number || coalesce(' · ' || nullif(trim(p_note), ''), ''));
    v_credit := least(v_total, v_new.total);
    update public.sales set credit_applied = v_credit where id = v_new.id;
    update public.sale_returns
      set exchange_sale_id = v_new.id,
          refund_total = greatest(v_total - v_new.total, 0),
          refund_method = case when v_total > v_new.total then p_refund_method end
      where id = r.id
      returning * into r;
  end if;

  return r;
end; $$;
revoke execute on function public.process_return(uuid, jsonb, text, public.payment_method, jsonb, public.payment_method, text) from public, anon;
grant execute on function public.process_return(uuid, jsonb, text, public.payment_method, jsonb, public.payment_method, text) to authenticated;

-- Una venta con devoluciones ya no se puede anular (los pares se sumarían dos veces)
create or replace function public.void_sale(p_sale uuid)
returns public.sales language plpgsql security definer set search_path = '' as $$
declare s public.sales;
begin
  select * into s from public.sales where id = p_sale for update;
  if s.id is null or not public.is_member(s.store_id) then raise exception 'Venta no encontrada'; end if;
  if s.status = 'voided' then raise exception 'La venta ya está anulada'; end if;
  if exists (select 1 from public.sale_returns where sale_id = s.id) then
    raise exception 'Esta venta tiene devoluciones o cambios; ya no se puede anular';
  end if;
  if exists (select 1 from public.sale_returns where exchange_sale_id = s.id) then
    raise exception 'Esta venta es parte de un cambio; ya no se puede anular';
  end if;

  insert into public.stock_movements (store_id, variant_id, size, qty, kind, sale_id, note, created_by)
  select s.store_id, variant_id, size, qty, 'void', s.id, 'Anulación venta #' || s.number, auth.uid()
  from public.sale_items where sale_id = s.id;

  update public.sales set status = 'voided', voided_at = now() where id = s.id returning * into s;
  return s;
end; $$;
revoke execute on function public.void_sale(uuid) from public, anon;
grant execute on function public.void_sale(uuid) to authenticated;

-- ---------- Caja ----------
-- Resumen de un periodo: dinero que entró por método, devoluciones, efectivo neto.
create or replace function public.cash_summary(p_store uuid, p_from timestamptz, p_to timestamptz)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_in jsonb; v_out jsonb; v jsonb;
begin
  if not public.is_member(p_store) then raise exception 'Sin acceso a esta tienda'; end if;

  select coalesce(jsonb_object_agg(payment_method, amount), '{}'::jsonb) into v_in from (
    select payment_method, sum(total - credit_applied) as amount from public.sales
    where store_id = p_store and status = 'completed' and created_at >= p_from and created_at < p_to
    group by payment_method) x;

  select coalesce(jsonb_object_agg(refund_method, amount), '{}'::jsonb) into v_out from (
    select refund_method, sum(refund_total) as amount from public.sale_returns
    where store_id = p_store and refund_total > 0 and created_at >= p_from and created_at < p_to
    group by refund_method) x;

  select jsonb_build_object(
    'from', p_from, 'to', p_to,
    'sales_count', count(*) filter (where status = 'completed'),
    'sales_total', coalesce(sum(total) filter (where status = 'completed'), 0),
    'credit_used', coalesce(sum(credit_applied) filter (where status = 'completed'), 0),
    'voided_count', count(*) filter (where status = 'voided'),
    'pairs', coalesce((select sum(i.qty) from public.sale_items i join public.sales s2 on s2.id = i.sale_id
                       where s2.store_id = p_store and s2.status = 'completed' and s2.created_at >= p_from and s2.created_at < p_to), 0),
    'returns_count', (select count(*) from public.sale_returns where store_id = p_store and created_at >= p_from and created_at < p_to),
    'returned_pairs', coalesce((select sum(ri.qty) from public.sale_return_items ri join public.sale_returns r on r.id = ri.return_id
                       where r.store_id = p_store and r.created_at >= p_from and r.created_at < p_to), 0),
    'received', v_in,
    'refunded', v_out
  ) into v from public.sales where store_id = p_store and created_at >= p_from and created_at < p_to;

  return v || jsonb_build_object(
    'cash_net', coalesce((v_in->>'cash')::numeric, 0) - coalesce((v_out->>'cash')::numeric, 0));
end; $$;
revoke execute on function public.cash_summary(uuid, timestamptz, timestamptz) from public, anon;
grant execute on function public.cash_summary(uuid, timestamptz, timestamptz) to authenticated;

-- Inicio del periodo abierto: el final del último cierre de hoy, o la medianoche de hoy (hora de la tienda)
create or replace function public.cash_period_start(p_store uuid) returns timestamptz
language sql stable security definer set search_path = '' as $$
  select greatest(
    (date_trunc('day', now() at time zone st.timezone) at time zone st.timezone),
    coalesce((select max(period_end) from public.cash_closings where store_id = p_store), '-infinity'::timestamptz)
  )
  from public.stores st where st.id = p_store;
$$;
revoke execute on function public.cash_period_start(uuid) from public, anon, authenticated;

-- Caja abierta ahora (lo que se ve antes de cerrar)
create or replace function public.cash_preview(p_store uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_start timestamptz;
begin
  if not public.is_member(p_store) then raise exception 'Sin acceso a esta tienda'; end if;
  v_start := public.cash_period_start(p_store);
  return public.cash_summary(p_store, v_start, clock_timestamp());
end; $$;
revoke execute on function public.cash_preview(uuid) from public, anon;
grant execute on function public.cash_preview(uuid) to authenticated;

-- Cerrar caja
create or replace function public.close_cash(p_store uuid, p_opening numeric, p_counted numeric, p_note text default null)
returns public.cash_closings language plpgsql security definer set search_path = '' as $$
declare
  v_start timestamptz; v_end timestamptz := clock_timestamp(); v_sum jsonb; v_expected numeric(12,2); c public.cash_closings;
begin
  if not public.is_member(p_store) then raise exception 'Sin acceso a esta tienda'; end if;
  if p_opening < 0 or p_counted < 0 then raise exception 'Los montos no pueden ser negativos'; end if;
  perform pg_advisory_xact_lock(hashtext('cash:' || p_store::text));
  v_start := public.cash_period_start(p_store);
  v_sum := public.cash_summary(p_store, v_start, v_end);
  v_expected := p_opening + (v_sum->>'cash_net')::numeric;
  insert into public.cash_closings (store_id, period_start, period_end, opening_cash, expected_cash, counted_cash, difference, summary, note, closed_by)
  values (p_store, v_start, v_end, p_opening, v_expected, p_counted, p_counted - v_expected, v_sum, nullif(trim(p_note), ''), auth.uid())
  returning * into c;
  return c;
end; $$;
revoke execute on function public.close_cash(uuid, numeric, numeric, text) from public, anon;
grant execute on function public.close_cash(uuid, numeric, numeric, text) to authenticated;
