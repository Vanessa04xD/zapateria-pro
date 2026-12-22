-- =====================================================================
-- Zapatería Pro — esquema inicial multi-tienda
-- Modelo:  tienda → producto (modelo) → variante (color) → talla
-- Stock:   libro de movimientos (stock_movements); el stock es la suma.
-- =====================================================================

create extension if not exists vector with schema extensions;

-- ---------- Tipos ----------
create type public.member_role as enum ('owner', 'staff');
create type public.movement_kind as enum ('entry', 'sale', 'return', 'adjustment', 'void');
create type public.payment_method as enum ('cash', 'card', 'transfer', 'other');
create type public.sale_status as enum ('completed', 'voided');

-- ---------- Tiendas y miembros ----------
create table public.stores (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(name) between 2 and 80),
  slug        text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  whatsapp    text,                       -- solo dígitos con código de país, ej. 50370000000
  address     text,
  currency    text not null default 'USD',
  catalog_enabled boolean not null default true,
  created_at  timestamptz not null default now()
);

create table public.store_members (
  store_id   uuid not null references public.stores(id) on delete cascade,
  user_id    uuid not null references auth.users(id) on delete cascade,
  role       public.member_role not null default 'staff',
  created_at timestamptz not null default now(),
  primary key (store_id, user_id)
);
create index on public.store_members (user_id);

-- Helpers de autorización (security definer para evitar recursión en RLS)
create or replace function public.is_member(p_store uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.store_members
    where store_id = p_store and user_id = (select auth.uid())
  );
$$;

create or replace function public.is_owner(p_store uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.store_members
    where store_id = p_store and user_id = (select auth.uid()) and role = 'owner'
  );
$$;

-- ---------- Catálogo de productos ----------
create table public.products (
  id          uuid primary key default gen_random_uuid(),
  store_id    uuid not null references public.stores(id) on delete cascade,
  name        text not null check (char_length(name) between 1 and 120),
  brand       text,
  category    text,                       -- ej. Tenis, Sandalia, Formal, Bota
  gender      text,                       -- Dama, Caballero, Niño, Unisex
  description text,
  price       numeric(10,2) not null check (price >= 0),
  cost        numeric(10,2) check (cost >= 0),
  active      boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index on public.products (store_id, active);

create table public.variants (
  id          uuid primary key default gen_random_uuid(),
  store_id    uuid not null references public.stores(id) on delete cascade,
  product_id  uuid not null references public.products(id) on delete cascade,
  color_name  text not null check (char_length(color_name) between 1 and 60),
  color_hex   text check (color_hex ~ '^#[0-9a-fA-F]{6}$'),
  price       numeric(10,2) check (price >= 0), -- opcional: sobrescribe el del producto
  active      boolean not null default true,
  created_at  timestamptz not null default now(),
  unique (product_id, color_name)
);
create index on public.variants (store_id, active);
create index on public.variants (product_id);

create table public.variant_photos (
  id            uuid primary key default gen_random_uuid(),
  store_id      uuid not null references public.stores(id) on delete cascade,
  variant_id    uuid not null references public.variants(id) on delete cascade,
  storage_path  text not null,            -- {store_id}/{variant_id}/{uuid}.webp
  is_primary    boolean not null default false,
  embedding     extensions.vector(512),   -- CLIP / MobileCLIP, normalizado
  model         text,                     -- id del modelo que generó el embedding
  created_at    timestamptz not null default now()
);
create index on public.variant_photos (variant_id);
create index on public.variant_photos (store_id);
create index variant_photos_embedding_idx on public.variant_photos
  using hnsw (embedding extensions.vector_cosine_ops);

-- ---------- Stock (libro de movimientos) ----------
create table public.sales (
  id             uuid primary key default gen_random_uuid(),
  store_id       uuid not null references public.stores(id) on delete cascade,
  number         integer not null,
  status         public.sale_status not null default 'completed',
  payment_method public.payment_method not null default 'cash',
  customer_name  text,
  total          numeric(12,2) not null check (total >= 0),
  note           text,
  created_by     uuid references auth.users(id) on delete set null,
  created_at     timestamptz not null default now(),
  voided_at      timestamptz,
  unique (store_id, number)
);
create index on public.sales (store_id, created_at desc);

create table public.sale_items (
  id          uuid primary key default gen_random_uuid(),
  sale_id     uuid not null references public.sales(id) on delete cascade,
  store_id    uuid not null references public.stores(id) on delete cascade,
  variant_id  uuid not null references public.variants(id) on delete restrict,
  size        text not null,
  qty         integer not null check (qty > 0),
  unit_price  numeric(10,2) not null check (unit_price >= 0)
);
create index on public.sale_items (sale_id);
create index on public.sale_items (variant_id);

create table public.stock_movements (
  id          bigint generated always as identity primary key,
  store_id    uuid not null references public.stores(id) on delete cascade,
  variant_id  uuid not null references public.variants(id) on delete cascade,
  size        text not null check (char_length(size) between 1 and 10),
  qty         integer not null check (qty <> 0),   -- + entra, − sale
  kind        public.movement_kind not null,
  sale_id     uuid references public.sales(id) on delete set null,
  note        text,
  created_by  uuid references auth.users(id) on delete set null default auth.uid(),
  created_at  timestamptz not null default now()
);
create index on public.stock_movements (variant_id, size);
create index on public.stock_movements (store_id, created_at desc);

-- Stock actual por variante y talla
create view public.variant_stock with (security_invoker = true) as
  select store_id, variant_id, size, sum(qty)::int as qty
  from public.stock_movements
  group by store_id, variant_id, size;

-- Vista de inventario lista para la UI (una fila por variante)
create view public.inventory with (security_invoker = true) as
  select
    v.id            as variant_id,
    v.store_id,
    p.id            as product_id,
    p.name,
    p.brand,
    p.category,
    p.gender,
    coalesce(v.price, p.price) as price,
    v.color_name,
    v.color_hex,
    v.active and p.active as active,
    v.created_at,
    (select ph.storage_path from public.variant_photos ph
      where ph.variant_id = v.id order by ph.is_primary desc, ph.created_at limit 1) as photo_path,
    coalesce((select jsonb_object_agg(s.size, s.qty order by s.size)
      from public.variant_stock s where s.variant_id = v.id and s.qty <> 0), '{}'::jsonb) as sizes,
    coalesce((select sum(s.qty) from public.variant_stock s where s.variant_id = v.id), 0)::int as total_qty
  from public.variants v
  join public.products p on p.id = v.product_id;

-- ---------- updated_at ----------
create or replace function public.touch_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin new.updated_at := now(); return new; end; $$;
create trigger products_touch before update on public.products
  for each row execute function public.touch_updated_at();

-- ---------- RLS ----------
alter table public.stores          enable row level security;
alter table public.store_members   enable row level security;
alter table public.products        enable row level security;
alter table public.variants        enable row level security;
alter table public.variant_photos  enable row level security;
alter table public.sales           enable row level security;
alter table public.sale_items      enable row level security;
alter table public.stock_movements enable row level security;

create policy "members read store"   on public.stores for select to authenticated using (public.is_member(id));
create policy "owners update store"  on public.stores for update to authenticated using (public.is_owner(id)) with check (public.is_owner(id));

create policy "members read members" on public.store_members for select to authenticated using (public.is_member(store_id));
create policy "owners manage members" on public.store_members for all to authenticated
  using (public.is_owner(store_id)) with check (public.is_owner(store_id));

create policy "members all products" on public.products for all to authenticated
  using (public.is_member(store_id)) with check (public.is_member(store_id));
create policy "members all variants" on public.variants for all to authenticated
  using (public.is_member(store_id)) with check (public.is_member(store_id));
create policy "members all photos"   on public.variant_photos for all to authenticated
  using (public.is_member(store_id)) with check (public.is_member(store_id));

-- Ventas e ítems: lectura directa; escritura solo vía RPC (register_sale / void_sale)
create policy "members read sales"   on public.sales for select to authenticated using (public.is_member(store_id));
create policy "members read items"   on public.sale_items for select to authenticated using (public.is_member(store_id));

-- Movimientos: lectura; inserción manual solo de entradas/ajustes/devoluciones (inmutables)
create policy "members read movements" on public.stock_movements for select to authenticated using (public.is_member(store_id));
create policy "members insert manual movements" on public.stock_movements for insert to authenticated
  with check (public.is_member(store_id) and kind in ('entry', 'adjustment', 'return') and sale_id is null);

-- Consistencia: la variante y el movimiento deben ser de la misma tienda
create or replace function public.check_same_store()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_store uuid;
begin
  select store_id into v_store from public.variants where id = new.variant_id;
  if v_store is distinct from new.store_id then
    raise exception 'La variante no pertenece a esta tienda';
  end if;
  return new;
end; $$;
create trigger stock_movements_same_store before insert on public.stock_movements
  for each row execute function public.check_same_store();
create trigger variant_photos_same_store before insert or update on public.variant_photos
  for each row execute function public.check_same_store();

create or replace function public.check_variant_product_store()
returns trigger language plpgsql security definer set search_path = '' as $$
declare p_store uuid;
begin
  select store_id into p_store from public.products where id = new.product_id;
  if p_store is distinct from new.store_id then
    raise exception 'El producto no pertenece a esta tienda';
  end if;
  return new;
end; $$;
create trigger variants_same_store before insert or update on public.variants
  for each row execute function public.check_variant_product_store();

-- ---------- RPC: crear tienda ----------
create or replace function public.create_store(p_name text, p_slug text, p_whatsapp text default null)
returns public.stores language plpgsql security definer set search_path = '' as $$
declare s public.stores;
begin
  if auth.uid() is null then raise exception 'No autenticado'; end if;
  insert into public.stores (name, slug, whatsapp)
  values (trim(p_name), lower(trim(p_slug)), nullif(regexp_replace(coalesce(p_whatsapp,''), '\D', '', 'g'), ''))
  returning * into s;
  insert into public.store_members (store_id, user_id, role) values (s.id, auth.uid(), 'owner');
  return s;
end; $$;

-- ---------- RPC: registrar venta (atómico, valida stock) ----------
-- p_items: [{ "variant_id": uuid, "size": "38", "qty": 1, "unit_price": 35.00 }]
create or replace function public.register_sale(
  p_store uuid,
  p_items jsonb,
  p_payment public.payment_method default 'cash',
  p_customer text default null,
  p_note text default null
) returns public.sales language plpgsql security definer set search_path = '' as $$
declare
  s public.sales;
  it jsonb;
  v_available int;
  v_total numeric(12,2) := 0;
  v_number int;
begin
  if not public.is_member(p_store) then raise exception 'Sin acceso a esta tienda'; end if;
  if p_items is null or jsonb_array_length(p_items) = 0 then raise exception 'La venta no tiene productos'; end if;

  -- Serializa ventas por tienda para evitar vender el mismo par dos veces
  perform pg_advisory_xact_lock(hashtext(p_store::text));

  for it in select * from jsonb_array_elements(p_items) loop
    if (it->>'qty')::int <= 0 then raise exception 'Cantidad inválida'; end if;
    if not exists (select 1 from public.variants where id = (it->>'variant_id')::uuid and store_id = p_store) then
      raise exception 'Producto no encontrado en esta tienda';
    end if;
    select coalesce(sum(qty), 0) into v_available from public.stock_movements
      where variant_id = (it->>'variant_id')::uuid and size = it->>'size';
    if v_available < (it->>'qty')::int then
      raise exception 'Stock insuficiente en talla % (disponible: %)', it->>'size', v_available;
    end if;
    v_total := v_total + (it->>'qty')::int * (it->>'unit_price')::numeric;
  end loop;

  select coalesce(max(number), 0) + 1 into v_number from public.sales where store_id = p_store;

  insert into public.sales (store_id, number, payment_method, customer_name, total, note, created_by)
  values (p_store, v_number, p_payment, nullif(trim(p_customer), ''), v_total, nullif(trim(p_note), ''), auth.uid())
  returning * into s;

  for it in select * from jsonb_array_elements(p_items) loop
    insert into public.sale_items (sale_id, store_id, variant_id, size, qty, unit_price)
    values (s.id, p_store, (it->>'variant_id')::uuid, it->>'size', (it->>'qty')::int, (it->>'unit_price')::numeric);
    insert into public.stock_movements (store_id, variant_id, size, qty, kind, sale_id, created_by)
    values (p_store, (it->>'variant_id')::uuid, it->>'size', -(it->>'qty')::int, 'sale', s.id, auth.uid());
  end loop;

  return s;
end; $$;

-- ---------- RPC: anular venta (devuelve el stock) ----------
create or replace function public.void_sale(p_sale uuid)
returns public.sales language plpgsql security definer set search_path = '' as $$
declare s public.sales;
begin
  select * into s from public.sales where id = p_sale for update;
  if s.id is null or not public.is_member(s.store_id) then raise exception 'Venta no encontrada'; end if;
  if s.status = 'voided' then raise exception 'La venta ya está anulada'; end if;

  insert into public.stock_movements (store_id, variant_id, size, qty, kind, sale_id, note, created_by)
  select s.store_id, variant_id, size, qty, 'void', s.id, 'Anulación venta #' || s.number, auth.uid()
  from public.sale_items where sale_id = s.id;

  update public.sales set status = 'voided', voided_at = now() where id = s.id returning * into s;
  return s;
end; $$;

-- ---------- RPC: búsqueda por foto (top-k variantes) ----------
create or replace function public.match_variants(p_store uuid, p_embedding extensions.vector(512), p_k int default 3)
returns table (variant_id uuid, similarity float)
language sql stable security invoker set search_path = '' as $$
  select variant_id, max(similarity) as similarity
  from (
    select ph.variant_id, 1 - (ph.embedding operator(extensions.<=>) p_embedding) as similarity
    from public.variant_photos ph
    join public.variants v on v.id = ph.variant_id and v.active
    where ph.store_id = p_store and ph.embedding is not null
    order by ph.embedding operator(extensions.<=>) p_embedding
    limit greatest(p_k, 1) * 8
  ) c
  group by variant_id
  order by similarity desc
  limit greatest(p_k, 1);
$$;

-- ---------- Catálogo público (solo lo que hay en stock) ----------
create or replace function public.public_catalog(p_slug text)
returns jsonb language sql stable security definer set search_path = '' as $$
  with st as (
    select id, name, slug, whatsapp, address, currency
    from public.stores where slug = lower(p_slug) and catalog_enabled
  ),
  items as (
    select
      v.id as variant_id, p.id as product_id, p.name, p.brand, p.category, p.gender, p.description,
      coalesce(v.price, p.price) as price, v.color_name, v.color_hex, v.created_at,
      (select coalesce(jsonb_agg(ph.storage_path order by ph.is_primary desc, ph.created_at), '[]'::jsonb)
         from public.variant_photos ph where ph.variant_id = v.id) as photos,
      (select coalesce(jsonb_agg(s.size order by s.size), '[]'::jsonb)
         from public.variant_stock s where s.variant_id = v.id and s.qty > 0) as sizes,
      (select coalesce(sum(s.qty), 0) from public.variant_stock s where s.variant_id = v.id and s.qty > 0) as total_qty
    from public.variants v
    join public.products p on p.id = v.product_id
    join st on st.id = v.store_id
    where v.active and p.active
  )
  select case when not exists (select 1 from st) then null else jsonb_build_object(
    'store', (select to_jsonb(st) - 'id' from st),
    'items', coalesce((select jsonb_agg(to_jsonb(i) - 'total_qty' || jsonb_build_object('low_stock', i.total_qty <= 2)
                        order by i.created_at desc)
                       from items i where jsonb_array_length(i.sizes) > 0), '[]'::jsonb)
  ) end;
$$;

grant execute on function public.public_catalog(text) to anon, authenticated;
revoke execute on function public.create_store(text, text, text) from anon;
revoke execute on function public.register_sale(uuid, jsonb, public.payment_method, text, text) from anon;
revoke execute on function public.void_sale(uuid) from anon;

-- ---------- Storage: fotos ----------
-- Bucket público de solo lectura (el catálogo necesita las fotos); escritura solo miembros.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('shoe-photos', 'shoe-photos', true, 5242880, array['image/webp', 'image/jpeg', 'image/png'])
on conflict (id) do nothing;

create policy "members upload photos" on storage.objects for insert to authenticated
  with check (bucket_id = 'shoe-photos' and public.is_member(((storage.foldername(name))[1])::uuid));
create policy "members update photos" on storage.objects for update to authenticated
  using (bucket_id = 'shoe-photos' and public.is_member(((storage.foldername(name))[1])::uuid));
create policy "members delete photos" on storage.objects for delete to authenticated
  using (bucket_id = 'shoe-photos' and public.is_member(((storage.foldername(name))[1])::uuid));
