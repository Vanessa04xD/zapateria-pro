-- Carga inicial: el precio se puede completar después (lista de "Pendientes").
alter table public.products alter column price drop not null;
