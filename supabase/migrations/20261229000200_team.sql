-- Empleados: invitación por código, nombres visibles y permisos por rol.
--
-- Dueña: todo.
-- Empleado: vender, devoluciones y cambios, buscar, agregar zapatos y pares, cerrar caja.
--   No puede: anular ventas, ajustar inventario (restar pares), cambiar precios, borrar productos,
--   generar o aprobar fotos con IA (cuestan dinero), cambiar datos de la tienda ni manejar el equipo.

alter table public.store_members
  add column if not exists display_name text,
  add column if not exists email text;

update public.store_members m set email = u.email
from auth.users u where u.id = m.user_id and m.email is null;

create table if not exists public.store_invites (
  id          uuid primary key default gen_random_uuid(),
  store_id    uuid not null references public.stores(id) on delete cascade,
  code        text not null unique,
  role        public.member_role not null default 'staff',
  created_by  uuid references auth.users(id) on delete set null,
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null default now() + interval '7 days',
  used_by     uuid references auth.users(id) on delete set null,
  used_at     timestamptz
);
alter table public.store_invites enable row level security;
create policy "owners read invites" on public.store_invites for select to authenticated using (public.is_owner(store_id));

-- Crear invitación (código de 8 letras/números fácil de dictar: sin 0/O ni 1/I)
create or replace function public.create_invite(p_store uuid, p_role public.member_role default 'staff')
returns public.store_invites language plpgsql security definer set search_path = '' as $$
declare v_code text; inv public.store_invites; alphabet text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; i int;
begin
  if not public.is_owner(p_store) then raise exception 'Solo la dueña puede invitar'; end if;
  loop
    v_code := '';
    for i in 1..8 loop
      v_code := v_code || substr(alphabet, 1 + floor(random() * length(alphabet))::int, 1);
    end loop;
    exit when not exists (select 1 from public.store_invites where code = v_code);
  end loop;
  insert into public.store_invites (store_id, code, role, created_by) values (p_store, v_code, p_role, auth.uid())
  returning * into inv;
  return inv;
end; $$;
revoke execute on function public.create_invite(uuid, public.member_role) from public, anon;
grant execute on function public.create_invite(uuid, public.member_role) to authenticated;

-- Aceptar invitación
create or replace function public.accept_invite(p_code text, p_name text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare inv public.store_invites; v_email text;
begin
  if auth.uid() is null then raise exception 'Inicia sesión primero'; end if;
  select * into inv from public.store_invites where code = upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g')) for update;
  if inv.id is null then raise exception 'Ese código no existe. Revísalo con la dueña.'; end if;
  if inv.used_at is not null then raise exception 'Ese código ya se usó. Pide uno nuevo.'; end if;
  if inv.expires_at < now() then raise exception 'Ese código venció. Pide uno nuevo.'; end if;
  if exists (select 1 from public.store_members where store_id = inv.store_id and user_id = auth.uid()) then
    raise exception 'Ya eres parte de esta tienda';
  end if;
  select email into v_email from auth.users where id = auth.uid();
  insert into public.store_members (store_id, user_id, role, display_name, email)
  values (inv.store_id, auth.uid(), inv.role, nullif(trim(p_name), ''), v_email);
  update public.store_invites set used_by = auth.uid(), used_at = now() where id = inv.id;
  return inv.store_id;
end; $$;
revoke execute on function public.accept_invite(text, text) from public, anon;
grant execute on function public.accept_invite(text, text) to authenticated;

-- Siempre debe quedar al menos una dueña
create or replace function public.keep_one_owner() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (tg_op = 'DELETE' or new.role <> 'owner') and old.role = 'owner'
     and not exists (select 1 from public.store_members where store_id = old.store_id and role = 'owner' and user_id <> old.user_id) then
    raise exception 'La tienda debe tener al menos una dueña';
  end if;
  return coalesce(new, old);
end; $$;
revoke execute on function public.keep_one_owner() from public, anon, authenticated;
drop trigger if exists store_members_keep_owner on public.store_members;
create trigger store_members_keep_owner before update or delete on public.store_members
  for each row execute function public.keep_one_owner();

-- ---------- Permisos de empleado (aplicados en la base de datos, no solo en la app) ----------
-- auth.uid() es null cuando escribe el servidor (estudio de fotos): se permite.
create or replace function public.require_owner_for_price_and_delete() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_store uuid := coalesce(new.store_id, old.store_id);
begin
  if auth.uid() is null or public.is_owner(v_store) then return coalesce(new, old); end if;
  if tg_op = 'DELETE' then raise exception 'Solo la dueña puede borrar productos'; end if;
  if new.price is distinct from old.price then raise exception 'Solo la dueña puede cambiar precios'; end if;
  if new.active is distinct from old.active then raise exception 'Solo la dueña puede desactivar productos'; end if;
  return new;
end; $$;
revoke execute on function public.require_owner_for_price_and_delete() from public, anon, authenticated;
drop trigger if exists products_owner_rules on public.products;
create trigger products_owner_rules before update or delete on public.products
  for each row execute function public.require_owner_for_price_and_delete();
drop trigger if exists variants_owner_rules on public.variants;
create trigger variants_owner_rules before update or delete on public.variants
  for each row execute function public.require_owner_for_price_and_delete();

create or replace function public.require_owner_for_adjustments() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.kind = 'adjustment' and auth.uid() is not null and not public.is_owner(new.store_id) then
    raise exception 'Solo la dueña puede ajustar el inventario';
  end if;
  return new;
end; $$;
revoke execute on function public.require_owner_for_adjustments() from public, anon, authenticated;
drop trigger if exists stock_movements_owner_rules on public.stock_movements;
create trigger stock_movements_owner_rules before insert on public.stock_movements
  for each row execute function public.require_owner_for_adjustments();

-- Anular ventas: solo dueña
create or replace function public.void_sale(p_sale uuid)
returns public.sales language plpgsql security definer set search_path = '' as $$
declare s public.sales;
begin
  select * into s from public.sales where id = p_sale for update;
  if s.id is null or not public.is_member(s.store_id) then raise exception 'Venta no encontrada'; end if;
  if not public.is_owner(s.store_id) then raise exception 'Solo la dueña puede anular ventas'; end if;
  if s.status = 'voided' then raise exception 'La venta ya está anulada'; end if;
  if exists (select 1 from public.sale_returns where sale_id = s.id) then
    raise exception 'Esta venta tiene devoluciones o cambios; ya no se puede anular';
  end if;
  if exists (select 1 from public.sale_returns where exchange_sale_id = s.id) then
    raise exception 'Esta venta es parte de un cambio; ya no se puede anular';
  end if;
  insert into public.stock_movements (store_id, variant_id, size, qty, kind, sale_id, note, created_by)
  select s.store_id, variant_id, size, qty, 'void', s.id, 'Anulación venta #' || s.number, auth.uid()
  from public.sale_items where sale_id = s.id;
  update public.sales set status = 'voided', voided_at = now() where id = s.id returning * into s;
  return s;
end; $$;

-- Fotos con IA: solo dueña (cuestan dinero)
create or replace function public.ai_guard_owner() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null and not public.is_owner(new.store_id)
     and (new.ai_status is distinct from old.ai_status or new.catalog_path is distinct from old.catalog_path) then
    raise exception 'Solo la dueña puede generar o aprobar fotos con IA';
  end if;
  return new;
end; $$;
revoke execute on function public.ai_guard_owner() from public, anon, authenticated;
drop trigger if exists variant_photos_ai_owner on public.variant_photos;
create trigger variant_photos_ai_owner before update of ai_status, catalog_path on public.variant_photos
  for each row execute function public.ai_guard_owner();
