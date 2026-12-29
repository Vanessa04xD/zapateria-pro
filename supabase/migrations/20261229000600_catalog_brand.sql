-- Catálogo con la marca de cada tienda y precios ocultos por defecto.
alter table public.stores
  add column if not exists catalog_show_prices boolean not null default false,
  add column if not exists brand jsonb not null default '{}'::jsonb;

-- Marca de Lily's Shop (colores de su manual de marca; logo y emblema servidos por la app)
update public.stores set brand = jsonb_build_object(
  'ink', '#87293B', 'accent', '#DC4362', 'soft', '#F8BFBE', 'bg', '#FCF3EC', 'sand', '#E1C09C',
  'logo_mask', '/brand/lily-s-shop/logo-mask.png', 'emblem_mask', '/brand/lily-s-shop/emblem-mask.png',
  'tagline', 'Zapatos que te acompañan')
where slug = 'lily-s-shop';

create or replace function public.public_catalog(p_slug text)
returns jsonb language sql stable security definer set search_path = '' as $$
  with st as (
    select id, name, slug, whatsapp, address, currency, brand, catalog_show_prices
    from public.stores where slug = lower(p_slug) and catalog_enabled
  ),
  items as (
    select
      v.id as variant_id, p.id as product_id, p.code,
      public.product_display_name(p.name, p.category, p.gender, p.brand) as name,
      p.brand, p.category, p.gender, p.description,
      -- El precio solo sale si la tienda decide mostrarlo (si no, ni siquiera viaja al navegador)
      case when st.catalog_show_prices then coalesce(v.price, p.price) end as price,
      v.color_name, v.color_hex, v.created_at,
      (select coalesce(jsonb_agg(coalesce(ph.catalog_path, ph.storage_path) order by ph.is_primary desc, ph.created_at), '[]'::jsonb)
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
    'store', (select to_jsonb(st) - 'id' - 'catalog_show_prices' || jsonb_build_object('show_prices', st.catalog_show_prices) from st),
    'items', coalesce((select jsonb_agg(to_jsonb(i) - 'total_qty' || jsonb_build_object('low_stock', i.total_qty <= 2)
                        order by i.created_at desc)
                       from items i where jsonb_array_length(i.sizes) > 0), '[]'::jsonb)
  ) end;
$$;
grant execute on function public.public_catalog(text) to anon, authenticated;
