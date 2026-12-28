-- Si una generación con IA se queda colgada (más de 10 min), se libera sin gastar intento.
alter table public.variant_photos add column if not exists ai_started_at timestamptz;

-- Al pedir una generación se marca la hora (por si el servidor nunca responde)
create or replace function public.ai_mark_requested() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.ai_status = 'generating' and old.ai_status is distinct from 'generating' then
    new.ai_started_at := now();
  end if;
  return new;
end; $$;
revoke execute on function public.ai_mark_requested() from public, anon, authenticated;
drop trigger if exists variant_photos_ai_requested on public.variant_photos;
create trigger variant_photos_ai_requested before update of ai_status on public.variant_photos
  for each row execute function public.ai_mark_requested();

select cron.unschedule('studio-pending');
select cron.schedule('studio-pending', '*/5 * * * *', $cron$
  update public.variant_photos set studio_status = 'pending'
    where studio_status = 'processing' and studio_started_at < now() - interval '10 minutes';
  update public.variant_photos
    set ai_status = case when exists (select 1 from public.photo_ai_versions v where v.photo_id = variant_photos.id) then 'review' else 'failed' end,
        ai_error = 'La generación tardó demasiado; puedes intentar de nuevo.'
    where ai_status = 'generating' and ai_started_at < now() - interval '10 minutes';
  select public.studio_call('/pending?limit=10')
  where exists (select 1 from public.variant_photos where studio_status = 'pending');
$cron$);
