-- Registro de errores de la app (para diagnosticar fallas en los teléfonos de las tiendas).
create table public.app_errors (
  id          bigint generated always as identity primary key,
  store_id    uuid references public.stores(id) on delete cascade,
  user_id     uuid references auth.users(id) on delete set null default auth.uid(),
  context     text not null check (char_length(context) <= 80),
  message     text not null check (char_length(message) <= 4000),
  details     jsonb,
  user_agent  text check (char_length(user_agent) <= 400),
  created_at  timestamptz not null default now()
);
create index on public.app_errors (created_at desc);

alter table public.app_errors enable row level security;

create policy "members log errors" on public.app_errors for insert to authenticated
  with check (user_id = (select auth.uid()) and (store_id is null or public.is_member(store_id)));
create policy "owners read errors" on public.app_errors for select to authenticated
  using (store_id is not null and public.is_owner(store_id));
