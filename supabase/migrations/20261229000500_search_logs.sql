-- Registro de búsquedas por foto (huella + resultados) para calibrar la búsqueda con casos reales.
create table if not exists public.search_logs (
  id         uuid primary key default gen_random_uuid(),
  store_id   uuid not null references public.stores(id) on delete cascade,
  user_id    uuid default auth.uid() references auth.users(id) on delete set null,
  kind       text not null default 'search',
  model      text not null,
  embedding  extensions.vector(512) not null,
  results    jsonb,
  created_at timestamptz not null default now()
);
create index if not exists search_logs_store_idx on public.search_logs (store_id, created_at desc);
alter table public.search_logs enable row level security;
create policy "members insert search logs" on public.search_logs for insert to authenticated with check (public.is_member(store_id));
create policy "owners read search logs" on public.search_logs for select to authenticated using (public.is_owner(store_id));
