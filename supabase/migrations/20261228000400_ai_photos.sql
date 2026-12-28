-- Foto de catálogo con IA (Gemini en Vertex AI), con aprobación humana.
--
-- Flujo por foto:
--   1. Se sube la original → el servidor hace el recorte de estudio (gratis) y luego el intento 1 con IA.
--   2. La persona revisa: aprueba, pide otro intento (máx. 3 reintentos) o sube su propia foto editada.
--   3. La foto aprobada (catalog_path) es la que se muestra en la app y en el catálogo.
--   La búsqueda sigue usando la foto original y el recorte de estudio, nunca la foto de IA.

alter table public.variant_photos
  add column if not exists catalog_path text,
  add column if not exists ai_status text not null default 'none'
    check (ai_status in ('none', 'generating', 'review', 'approved', 'manual', 'exhausted', 'failed')),
  add column if not exists ai_attempts int not null default 0,
  add column if not exists ai_error text;

create table if not exists public.photo_ai_versions (
  id          uuid primary key default gen_random_uuid(),
  store_id    uuid not null references public.stores(id) on delete cascade,
  photo_id    uuid not null references public.variant_photos(id) on delete cascade,
  attempt     int not null,
  path        text not null,
  -- Revisión automática (orientativa): {"same_product": bool, "score": 0-100, "differences": "..."}
  check_result jsonb,
  status      text not null default 'ready' check (status in ('ready', 'approved', 'discarded')),
  created_at  timestamptz not null default now()
);
create index if not exists photo_ai_versions_photo_idx on public.photo_ai_versions (photo_id, attempt);
create index if not exists photo_ai_versions_store_day_idx on public.photo_ai_versions (store_id, created_at);

alter table public.photo_ai_versions enable row level security;
drop policy if exists "miembros leen versiones" on public.photo_ai_versions;
create policy "miembros leen versiones" on public.photo_ai_versions
  for select to authenticated using (public.is_member(store_id));

-- Máximo de generaciones con IA: intento automático + 3 reintentos manuales
create or replace function public.ai_max_attempts() returns int language sql immutable set search_path = '' as $$ select 4 $$;
-- Tope diario por tienda (protege la tarjeta ante errores o abuso)
create or replace function public.ai_daily_limit() returns int language sql immutable set search_path = '' as $$ select 80 $$;

-- El servidor pide el intento 1 al terminar el recorte de estudio (o al reintentar)
create or replace function public.ai_regenerate(p_photo uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare r record; v_today int;
begin
  select id, store_id, ai_status, ai_attempts into r from public.variant_photos where id = p_photo for update;
  if r.id is null or not public.is_member(r.store_id) then raise exception 'Foto no encontrada'; end if;
  if r.ai_status = 'generating' then raise exception 'Ya se está generando una versión'; end if;
  if r.ai_status in ('approved', 'manual') then raise exception 'Esta foto ya tiene versión de catálogo aprobada'; end if;
  if r.ai_attempts >= public.ai_max_attempts() then raise exception 'Ya se usaron los % intentos. Puedes subir tu propia foto editada.', public.ai_max_attempts() - 1; end if;
  select count(*) into v_today from public.photo_ai_versions where store_id = r.store_id and created_at > now() - interval '1 day';
  if v_today >= public.ai_daily_limit() then raise exception 'Se alcanzó el límite diario de fotos con IA. Intenta mañana.'; end if;

  update public.variant_photos set ai_status = 'generating', ai_error = null where id = p_photo;
  perform public.studio_call('/photos/' || p_photo::text || '/ai');
end; $$;
revoke execute on function public.ai_regenerate(uuid) from public, anon;
grant execute on function public.ai_regenerate(uuid) to authenticated;

-- Aprobar una versión: pasa a ser la foto de catálogo
create or replace function public.ai_approve(p_version uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v record;
begin
  select * into v from public.photo_ai_versions where id = p_version;
  if v.id is null or not public.is_member(v.store_id) then raise exception 'Versión no encontrada'; end if;
  update public.photo_ai_versions set status = case when id = p_version then 'approved' else 'discarded' end
    where photo_id = v.photo_id;
  update public.variant_photos set catalog_path = v.path, ai_status = 'approved', ai_error = null where id = v.photo_id;
end; $$;
revoke execute on function public.ai_approve(uuid) from public, anon;
grant execute on function public.ai_approve(uuid) to authenticated;

-- Foto editada por la persona (subida a mano): se usa directo como foto de catálogo
create or replace function public.ai_set_manual(p_photo uuid, p_path text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_store uuid;
begin
  select store_id into v_store from public.variant_photos where id = p_photo;
  if v_store is null or not public.is_member(v_store) then raise exception 'Foto no encontrada'; end if;
  if split_part(p_path, '/', 1) <> v_store::text then raise exception 'Ruta inválida'; end if;
  update public.photo_ai_versions set status = 'discarded' where photo_id = p_photo and status <> 'discarded';
  update public.variant_photos set catalog_path = p_path, ai_status = 'manual', ai_error = null where id = p_photo;
end; $$;
revoke execute on function public.ai_set_manual(uuid, text) from public, anon;
grant execute on function public.ai_set_manual(uuid, text) to authenticated;

-- Volver a la foto de estudio (quita la aprobación)
create or replace function public.ai_reset(p_photo uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_store uuid; v_attempts int;
begin
  select store_id, ai_attempts into v_store, v_attempts from public.variant_photos where id = p_photo;
  if v_store is null or not public.is_member(v_store) then raise exception 'Foto no encontrada'; end if;
  update public.photo_ai_versions set status = 'ready' where photo_id = p_photo and status = 'approved';
  update public.variant_photos set catalog_path = null,
    ai_status = case when v_attempts = 0 then 'none' when v_attempts >= public.ai_max_attempts() then 'exhausted' else 'review' end
    where id = p_photo;
end; $$;
revoke execute on function public.ai_reset(uuid) from public, anon;
grant execute on function public.ai_reset(uuid) to authenticated;

-- La foto que se muestra: la de catálogo si hay, si no la de estudio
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
    (select coalesce(ph.catalog_path, ph.storage_path) from public.variant_photos ph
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
    'store', (select to_jsonb(st) - 'id' from st),
    'items', coalesce((select jsonb_agg(to_jsonb(i) - 'total_qty' || jsonb_build_object('low_stock', i.total_qty <= 2)
                        order by i.created_at desc)
                       from items i where jsonb_array_length(i.sizes) > 0), '[]'::jsonb)
  ) end;
$$;
grant execute on function public.public_catalog(text) to anon, authenticated;
