-- Respaldo semanal de cada tienda (bucket privado). La dueña puede descargar los de su tienda.
insert into storage.buckets (id, name, public, file_size_limit)
values ('backups', 'backups', false, 52428800)
on conflict (id) do nothing;

create policy "owners read backups" on storage.objects for select to authenticated
  using (bucket_id = 'backups' and public.is_owner(((storage.foldername(name))[1])::uuid));

-- Domingos 11:40 p. m. hora de El Salvador (05:40 UTC del lunes)
select cron.schedule('weekly-backup', '40 5 * * 1', $cron$ select public.studio_call('/backup'); $cron$);
