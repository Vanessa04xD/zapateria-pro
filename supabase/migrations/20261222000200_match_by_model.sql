-- La búsqueda solo compara embeddings generados por el mismo modelo
-- (vectores de modelos distintos no son comparables).
drop function if exists public.match_variants(uuid, extensions.vector, int);

create or replace function public.match_variants(
  p_store uuid,
  p_embedding extensions.vector(512),
  p_model text,
  p_k int default 3
)
returns table (variant_id uuid, similarity float)
language sql stable security invoker set search_path = '' as $$
  select variant_id, max(similarity) as similarity
  from (
    select ph.variant_id, 1 - (ph.embedding operator(extensions.<=>) p_embedding) as similarity
    from public.variant_photos ph
    join public.variants v on v.id = ph.variant_id and v.active
    join public.products p on p.id = v.product_id and p.active
    where ph.store_id = p_store and ph.embedding is not null and ph.model = p_model
    order by ph.embedding operator(extensions.<=>) p_embedding
    limit greatest(p_k, 1) * 10
  ) c
  group by variant_id
  order by similarity desc
  limit greatest(p_k, 1);
$$;

revoke execute on function public.match_variants(uuid, extensions.vector, text, int) from public, anon;
grant execute on function public.match_variants(uuid, extensions.vector, text, int) to authenticated;
