-- Nomenclatura estándar: el nombre libre pasa a ser opcional.
-- Cada modelo recibe un código corto por tienda (#0001) y un nombre generado:
--   {Tipo} {Para} {Marca}   ej. "Casual Dama Septima"
-- Si el usuario escribe un nombre propio, ese tiene prioridad.

alter table public.products alter column name drop not null;
alter table public.products drop constraint if exists products_name_check;
alter table public.products add constraint products_name_check check (name is null or char_length(name) between 1 and 120);

alter table public.products add column if not exists code integer;

-- Código correlativo por tienda
create or replace function public.assign_product_code()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.code is null then
    perform pg_advisory_xact_lock(hashtext('product_code:' || new.store_id::text));
    select coalesce(max(code), 0) + 1 into new.code from public.products where store_id = new.store_id;
  end if;
  return new;
end; $$;
revoke execute on function public.assign_product_code() from public, anon, authenticated;

create trigger products_assign_code before insert on public.products
  for each row execute function public.assign_product_code();

-- Rellenar productos existentes
with numbered as (
  select id, row_number() over (partition by store_id order by created_at) as n from public.products where code is null
)
update public.products p set code = numbered.n from numbered where numbered.id = p.id;

alter table public.products alter column code set not null;
alter table public.products add constraint products_store_code_key unique (store_id, code);

create or replace function public.product_display_name(p_name text, p_category text, p_gender text, p_brand text)
returns text language sql immutable set search_path = '' as $$
  select coalesce(nullif(trim(p_name), ''), concat_ws(' ', coalesce(p_category, 'Zapato'), p_gender, p_brand));
$$;

-- Foto original (sin procesar) guardada aparte, por si se quiere reprocesar
alter table public.variant_photos add column if not exists original_path text;

-- Inventario: `name` ahora es el nombre a mostrar; se agregan `code` y `custom_name` al final
create or replace view public.inventory with (security_invoker = true) as
  select
    v.id            as variant_id,
    v.store_id,
    p.id            as product_id,
    public.product_display_name(p.name, p.category, p.gender, p.brand) as name,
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
    coalesce((select sum(s.qty) from public.variant_stock s where s.variant_id = v.id), 0)::int as total_qty,
    p.code,
    p.name as custom_name
  from public.variants v
  join public.products p on p.id = v.product_id;

create or replace function public.public_catalog(p_slug text)
returns jsonb language sql stable security definer set search_path = '' as $$
  with st as (
    select id, name, slug, whatsapp, address, currency
    from public.stores where slug = lower(p_slug) and catalog_enabled
  ),
  items as (
    select
      v.id as variant_id, p.id as product_id, p.code,
      public.product_display_name(p.name, p.category, p.gender, p.brand) as name,
      p.brand, p.category, p.gender, p.description,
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
