-- Cierra permisos de ejecución: por defecto Postgres concede EXECUTE a PUBLIC.

-- Funciones de trigger: nadie las llama por API
revoke execute on function public.check_same_store() from public, anon, authenticated;
revoke execute on function public.check_variant_product_store() from public, anon, authenticated;
revoke execute on function public.touch_updated_at() from public, anon, authenticated;

-- Solo usuarios con sesión
revoke execute on function public.is_member(uuid) from public, anon;
revoke execute on function public.is_owner(uuid) from public, anon;
revoke execute on function public.create_store(text, text, text) from public, anon;
revoke execute on function public.register_sale(uuid, jsonb, public.payment_method, text, text) from public, anon;
revoke execute on function public.void_sale(uuid) from public, anon;
revoke execute on function public.match_variants(uuid, extensions.vector, int) from public, anon;

grant execute on function public.is_member(uuid) to authenticated;
grant execute on function public.is_owner(uuid) to authenticated;
grant execute on function public.create_store(text, text, text) to authenticated;
grant execute on function public.register_sale(uuid, jsonb, public.payment_method, text, text) to authenticated;
grant execute on function public.void_sale(uuid) to authenticated;
grant execute on function public.match_variants(uuid, extensions.vector, int) to authenticated;

-- El catálogo es público a propósito (solo expone productos con stock de tiendas con catálogo activo)
grant execute on function public.public_catalog(text) to anon, authenticated;
