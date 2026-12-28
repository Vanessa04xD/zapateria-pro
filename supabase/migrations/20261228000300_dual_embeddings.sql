-- Búsqueda doble: cada foto guarda la huella de la foto original (como la toma el teléfono)
-- y la de la foto de estudio. La búsqueda compara contra la que más se parezca.
alter table public.variant_photos add column if not exists embedding_clean extensions.vector(512);

create index if not exists variant_photos_embedding_clean_idx on public.variant_photos
  using hnsw (embedding_clean extensions.vector_cosine_ops);

create or replace function public.match_variants(
  p_store uuid,
  p_embedding extensions.vector(512),
  p_model text,
  p_k int default 3
)
returns table (variant_id uuid, similarity float)
language sql stable security invoker set search_path = '' as $$
  select c.variant_id, max(c.similarity) as similarity
  from (
    (select ph.variant_id, 1 - (ph.embedding operator(extensions.<=>) p_embedding) as similarity
     from public.variant_photos ph
     where ph.store_id = p_store and ph.embedding is not null and ph.model = p_model
     order by ph.embedding operator(extensions.<=>) p_embedding
     limit greatest(p_k, 1) * 10)
    union all
    (select ph.variant_id, 1 - (ph.embedding_clean operator(extensions.<=>) p_embedding) as similarity
     from public.variant_photos ph
     where ph.store_id = p_store and ph.embedding_clean is not null and ph.model = p_model
     order by ph.embedding_clean operator(extensions.<=>) p_embedding
     limit greatest(p_k, 1) * 10)
  ) c
  join public.variants v on v.id = c.variant_id and v.active
  join public.products p on p.id = v.product_id and p.active
  group by c.variant_id
  order by similarity desc
  limit greatest(p_k, 1);
$$;

revoke execute on function public.match_variants(uuid, extensions.vector, text, int) from public, anon;
grant execute on function public.match_variants(uuid, extensions.vector, text, int) to authenticated;

-- Al reprocesar una foto en el servidor, su huella "limpia" ya no vale y se recalcula
create or replace function public.studio_reset_clean() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.storage_path is distinct from old.storage_path then
    new.embedding_clean := null;
  end if;
  return new;
end; $$;
revoke execute on function public.studio_reset_clean() from public, anon, authenticated;

drop trigger if exists variant_photos_reset_clean on public.variant_photos;
create trigger variant_photos_reset_clean before update of storage_path on public.variant_photos
  for each row execute function public.studio_reset_clean();
