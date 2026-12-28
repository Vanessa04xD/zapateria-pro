-- Estudio de fotos en servidor (Cloud Run).
-- Al subir una foto queda "pending"; Supabase avisa al servidor y un cron reintenta las pendientes.
create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron;

alter table public.variant_photos
  add column if not exists studio_status text check (studio_status in ('pending', 'processing', 'done', 'failed', 'skipped')),
  add column if not exists studio_error text,
  add column if not exists studio_attempts int not null default 0,
  add column if not exists studio_started_at timestamptz;

-- Fotos que ya estaban: las procesadas en el teléfono quedan "done"; las demás, pendientes
update public.variant_photos set studio_status = case when original_path is not null then 'done' else 'pending' end
where studio_status is null;

-- Token compartido con el servidor (se copia a Cloud Run como STUDIO_TOKEN)
select vault.create_secret(encode(extensions.gen_random_bytes(24), 'hex'), 'studio_token', 'Token del servidor de estudio de fotos')
where not exists (select 1 from vault.secrets where name = 'studio_token');

-- La URL del servidor se guarda en vault como "studio_url" cuando exista el servicio en Cloud Run

create or replace function public.studio_call(p_path text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_url text; v_token text;
begin
  select decrypted_secret into v_url from vault.decrypted_secrets where name = 'studio_url';
  select decrypted_secret into v_token from vault.decrypted_secrets where name = 'studio_token';
  if v_url is null or v_token is null then return; end if;
  perform net.http_post(
    url := rtrim(v_url, '/') || p_path,
    headers := jsonb_build_object('Authorization', 'Bearer ' || v_token, 'Content-Type', 'application/json'),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000
  );
end; $$;
revoke execute on function public.studio_call(text) from public, anon, authenticated;

-- Nueva foto sin procesar → pendiente y aviso inmediato al servidor
create or replace function public.studio_on_photo() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.studio_status is null then
    new.studio_status := case when new.original_path is null then 'pending' else 'done' end;
  end if;
  return new;
end; $$;
revoke execute on function public.studio_on_photo() from public, anon, authenticated;

create or replace function public.studio_after_photo() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.studio_status = 'pending' then
    perform public.studio_call('/photos/' || new.id::text);
  end if;
  return new;
end; $$;
revoke execute on function public.studio_after_photo() from public, anon, authenticated;

drop trigger if exists variant_photos_studio_before on public.variant_photos;
create trigger variant_photos_studio_before before insert on public.variant_photos
  for each row execute function public.studio_on_photo();
drop trigger if exists variant_photos_studio_after on public.variant_photos;
create trigger variant_photos_studio_after after insert on public.variant_photos
  for each row execute function public.studio_after_photo();

-- Reintento cada 5 minutos de lo que quedó pendiente (servidor dormido, caída, etc.)
select cron.schedule('studio-pending', '*/5 * * * *', $$
  update public.variant_photos set studio_status = 'pending'
    where studio_status = 'processing' and studio_started_at < now() - interval '10 minutes';
  select public.studio_call('/pending?limit=10')
  where exists (select 1 from public.variant_photos where studio_status = 'pending');
$$);

-- Un usuario puede pedir reprocesar una foto de su tienda
create or replace function public.studio_retry(p_photo uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_store uuid;
begin
  select store_id into v_store from public.variant_photos where id = p_photo;
  if v_store is null or not public.is_member(v_store) then raise exception 'Foto no encontrada'; end if;
  update public.variant_photos set studio_status = 'pending', studio_attempts = 0, studio_error = null where id = p_photo;
  perform public.studio_call('/photos/' || p_photo::text);
end; $$;
revoke execute on function public.studio_retry(uuid) from public, anon;
grant execute on function public.studio_retry(uuid) to authenticated;
