-- Recorte transparente de la portada (solo el zapato) para ponerlo sobre las placas de color del catálogo
alter table public.variant_photos
  add column if not exists cutout_path text,
  add column if not exists cutout_src text;   -- qué foto se recortó; si cambia la portada, se rehace

-- Portadas cuyo recorte falta o quedó viejo (la usa el servidor de estudio)
create or replace function public.cutouts_pending(p_limit int default 10)
returns table (id uuid, store_id uuid, variant_id uuid, src text, old_cutout text)
language sql stable security definer set search_path = '' as $$
  select ph.id, ph.store_id, ph.variant_id, coalesce(ph.catalog_path, ph.storage_path), ph.cutout_path
  from public.variant_photos ph
  where ph.is_primary and ph.studio_status = 'done'
    and ph.cutout_src is distinct from coalesce(ph.catalog_path, ph.storage_path)
  order by ph.created_at desc
  limit least(p_limit, 25);
$$;
revoke all on function public.cutouts_pending(int) from public, anon, authenticated;
grant execute on function public.cutouts_pending(int) to service_role;

-- Al aprobar/cambiar la portada se pide el recorte de una vez (sin esperar al cron)
create or replace function public.cutout_request() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.is_primary and new.studio_status = 'done'
     and new.cutout_src is distinct from coalesce(new.catalog_path, new.storage_path) then
    perform public.studio_call('/cutouts?limit=5');
  end if;
  return null;
end $$;
drop trigger if exists cutout_request on public.variant_photos;
create trigger cutout_request after update of catalog_path, storage_path, studio_status, is_primary
  on public.variant_photos for each row execute function public.cutout_request();

create or replace function public.public_catalog(p_slug text)
 returns jsonb language sql stable security definer set search_path to '' as $function$
  with st as (
    select id, name, slug, whatsapp, address, currency, brand, catalog_show_prices
    from public.stores where slug = lower(p_slug) and catalog_enabled
  ),
  items as (
    select
      v.id as variant_id, p.id as product_id, p.code,
      public.product_display_name(p.name, p.category, p.gender, p.brand) as name,
      p.brand, p.category, p.gender, p.description,
      case when st.catalog_show_prices then coalesce(v.price, p.price) end as price,
      v.color_name, v.color_hex, v.created_at,
      (select coalesce(jsonb_agg(coalesce(ph.catalog_path, ph.storage_path) order by ph.is_primary desc, ph.created_at), '[]'::jsonb)
         from public.variant_photos ph where ph.variant_id = v.id) as photos,
      (select ph.cutout_path from public.variant_photos ph
        where ph.variant_id = v.id and ph.cutout_path is not null
          and ph.cutout_src = coalesce(ph.catalog_path, ph.storage_path)
        order by ph.is_primary desc, ph.created_at limit 1) as cutout,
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
$function$;

-- El cron de 5 minutos también revisa recortes pendientes (por si el servidor estaba dormido)
select cron.alter_job(j.jobid, command := $c$
  update public.variant_photos set studio_status = 'pending'
    where studio_status = 'processing' and studio_started_at < now() - interval '10 minutes';
  update public.variant_photos
    set ai_status = case when exists (select 1 from public.photo_ai_versions v where v.photo_id = variant_photos.id) then 'review' else 'failed' end,
        ai_error = 'La generación tardó demasiado; puedes intentar de nuevo.'
    where ai_status = 'generating' and ai_started_at < now() - interval '10 minutes';
  select public.studio_call('/pending?limit=10')
  where exists (select 1 from public.variant_photos where studio_status = 'pending');
  select public.studio_call('/cutouts?limit=10')
  where exists (select 1 from public.cutouts_pending(1));
$c$) from cron.job j where j.command like '%studio_call(''/pending%';
