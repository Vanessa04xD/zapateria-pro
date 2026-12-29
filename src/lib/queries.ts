import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase, PHOTO_BUCKET } from './supabase'
import { embedImage, toPgVector, EMBED_MODEL } from './embeddings'
import { prepareImage, extFor } from './image'
import { processPhoto, studioEnabled } from './studio'
import type {
  CashClosing, CashSummary, PendingExchange, SaleReturn,
  AiVersion,
  CartLine, Catalog, InventoryItem, Movement, MovementKind, PaymentMethod, Product, Sale, SaleItemRow, Store, VariantPhoto,
} from './types'

// ---------------------------------------------------------------- Inventario

export function useInventory(storeId: string) {
  return useQuery({
    queryKey: ['inventory', storeId],
    queryFn: async (): Promise<InventoryItem[]> => {
      const { data, error } = await supabase
        .from('inventory')
        .select('*')
        .eq('store_id', storeId)
        .order('created_at', { ascending: false })
      if (error) throw error
      return (data ?? []) as InventoryItem[]
    },
  })
}

export interface VariantDetail {
  variant: { id: string; store_id: string; product_id: string; color_name: string; color_hex: string | null; price: number | null; active: boolean }
  product: Product
  siblings: { id: string; color_name: string; color_hex: string | null; active: boolean }[]
  /** Existencias de todos los colores del modelo: { variantId: { talla: pares } } */
  matrix: Record<string, Record<string, number>>
  photos: VariantPhoto[]
  stock: Record<string, number>
  movements: Movement[]
}

export function useVariant(variantId: string | undefined) {
  return useQuery({
    queryKey: ['variant', variantId],
    enabled: !!variantId,
    refetchInterval: (query) =>
      query.state.data?.photos.some((p) => p.studio_status === 'pending' || p.studio_status === 'processing' || p.ai_status === 'generating') ? 4000 : false,
    queryFn: async (): Promise<VariantDetail> => {
      const { data: variant, error } = await supabase.from('variants').select('*').eq('id', variantId!).single()
      if (error) throw error
      const [product, siblings, photos, stock, movements] = await Promise.all([
        supabase.from('products').select('*').eq('id', variant.product_id).single(),
        supabase.from('variants').select('id, color_name, color_hex, active').eq('product_id', variant.product_id).order('created_at'),
        supabase.from('variant_photos').select('id, variant_id, storage_path, original_path, is_primary, studio_status, catalog_path, ai_status, ai_attempts, ai_error').eq('variant_id', variantId!).order('is_primary', { ascending: false }).order('created_at'),
        supabase.from('variant_stock').select('size, qty').eq('variant_id', variantId!),
        supabase.from('stock_movements').select('*').eq('variant_id', variantId!).order('created_at', { ascending: false }).limit(50),
      ])
      for (const r of [product, siblings, photos, stock, movements]) if (r.error) throw r.error
      const ids = (siblings.data ?? []).map((s) => s.id)
      const { data: all, error: mErr } = await supabase.from('variant_stock').select('variant_id, size, qty').in('variant_id', ids)
      if (mErr) throw mErr
      const matrix: Record<string, Record<string, number>> = Object.fromEntries(ids.map((id) => [id, {}]))
      for (const r of all ?? []) matrix[r.variant_id][r.size] = r.qty
      return {
        matrix,
        variant,
        product: product.data as Product,
        siblings: siblings.data ?? [],
        photos: (photos.data ?? []) as VariantPhoto[],
        stock: Object.fromEntries((stock.data ?? []).map((s) => [s.size, s.qty])),
        movements: (movements.data ?? []) as Movement[],
      }
    },
  })
}

// ---------------------------------------------------------------- Fotos

/**
 * Guarda una foto tal como salió de la cámara (optimizada). El servidor de estudio la procesa sola:
 * quita el fondo y reemplaza la foto que se muestra. Mientras tanto se ve la original.
 * La huella para la búsqueda se calcula aquí con la foto original; la de la foto limpia se agrega después.
 */
async function savePhoto(storeId: string, variantId: string, file: Blob, isPrimary: boolean) {
  const local = studioEnabled()
  const original = await prepareImage(file, 1600, 0.85)
  const id = crypto.randomUUID()
  const originalPath = `${storeId}/${variantId}/${id}-original.${extFor(original)}`
  const [upload, embedding] = await Promise.all([
    supabase.storage.from(PHOTO_BUCKET).upload(originalPath, original, { contentType: original.type, cacheControl: '31536000' }),
    embedImage(original).catch(() => null),
  ])
  if (upload.error) throw upload.error

  // Modo experimental: también se procesa en el teléfono (el servidor no la toca)
  let storagePath = originalPath
  let status: 'pending' | 'done' = 'pending'
  if (local) {
    const { blob, processed } = await processPhoto(file)
    if (processed) {
      const p = `${storeId}/${variantId}/${id}.${extFor(blob)}`
      const up = await supabase.storage.from(PHOTO_BUCKET).upload(p, blob, { contentType: blob.type, cacheControl: '31536000' })
      if (!up.error) { storagePath = p; status = 'done' }
    }
  }

  const { error } = await supabase.from('variant_photos').insert({
    store_id: storeId,
    variant_id: variantId,
    storage_path: storagePath,
    original_path: originalPath,
    studio_status: status,
    is_primary: isPrimary,
    embedding: embedding ? toPgVector(embedding) : null,
    model: embedding ? EMBED_MODEL : null,
  })
  if (error) throw error
  return { embedded: !!embedding }
}

export function useAddPhotos(storeId: string, variantId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ files, hasPrimary }: { files: Blob[]; hasPrimary: boolean }) => {
      let embedded = 0
      for (let i = 0; i < files.length; i++) {
        const r = await savePhoto(storeId, variantId, files[i], !hasPrimary && i === 0)
        if (r.embedded) embedded++
      }
      return { embedded, total: files.length }
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['variant', variantId] })
      qc.invalidateQueries({ queryKey: ['inventory', storeId] })
    },
  })
}

export function useDeletePhoto(storeId: string, variantId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (photo: VariantPhoto) => {
      const { error } = await supabase.from('variant_photos').delete().eq('id', photo.id)
      if (error) throw error
      await supabase.storage.from(PHOTO_BUCKET).remove([photo.storage_path, ...(photo.original_path ? [photo.original_path] : [])])
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['variant', variantId] })
      qc.invalidateQueries({ queryKey: ['inventory', storeId] })
    },
  })
}

/** Recalcula embeddings de fotos que no lo tienen o que se generaron con otro modelo. */
export async function reindexPhotos(storeId: string, onProgress: (done: number, total: number) => void, limit = 500) {
  const { data, error } = await supabase
    .from('variant_photos')
    .select('id, storage_path, original_path, model')
    .eq('store_id', storeId)
    .or(`model.is.null,model.neq."${EMBED_MODEL}"`)
    .limit(limit)
  if (error) throw error
  const rows = data ?? []
  for (let i = 0; i < rows.length; i++) {
    const { data: file, error: dlErr } = await supabase.storage.from(PHOTO_BUCKET).download(rows[i].original_path ?? rows[i].storage_path)
    if (dlErr) continue
    const emb = await embedImage(file)
    // La huella limpia se recalcula después con el mismo modelo
    await supabase.from('variant_photos').update({ embedding: toPgVector(emb), model: EMBED_MODEL, embedding_clean: null }).eq('id', rows[i].id)
    onProgress(i + 1, rows.length)
  }
  return rows.length
}

/**
 * Agrega la huella de la foto de estudio a las fotos que el servidor ya procesó.
 * Corre sola en segundo plano al abrir la app (pocas fotos por vez).
 */
let cleanIndexing = false
export async function indexCleanPhotos(storeId: string, limit = 12) {
  if (cleanIndexing) return 0
  cleanIndexing = true
  try {
    const { data, error } = await supabase
      .from('variant_photos')
      .select('id, storage_path, original_path')
      .eq('store_id', storeId)
      .eq('studio_status', 'done')
      .is('embedding_clean', null)
      .limit(limit)
    if (error) throw error
    let n = 0
    for (const r of data ?? []) {
      if (r.storage_path === r.original_path) continue
      const { data: file, error: dlErr } = await supabase.storage.from(PHOTO_BUCKET).download(r.storage_path)
      if (dlErr || !file) continue
      const emb = await embedImage(file).catch(() => null)
      if (!emb) continue
      await supabase.from('variant_photos').update({ embedding_clean: toPgVector(emb) }).eq('id', r.id).eq('storage_path', r.storage_path)
      n++
    }
    return n
  } finally {
    cleanIndexing = false
  }
}

/** Vuelve a mandar una foto al servidor de estudio. */
export async function retryStudio(photoId: string) {
  const { error } = await supabase.rpc('studio_retry', { p_photo: photoId })
  if (error) throw error
}

/** Vuelve a pasar por el servidor todas las fotos de la tienda que no quedaron bien procesadas. */
export async function retryFailedStudio(storeId: string) {
  const { data, error } = await supabase.from('variant_photos').select('id').eq('store_id', storeId).in('studio_status', ['failed', 'pending'])
  if (error) throw error
  for (const r of data ?? []) await retryStudio(r.id)
  return (data ?? []).length
}

/**
 * Pasa por el estudio las fotos que se subieron sin procesar (por ejemplo, antes de esta función).
 * La foto anterior queda como original; la nueva se usa para mostrar y para la búsqueda.
 */
export async function reprocessPhotos(storeId: string, onProgress: (done: number, total: number) => void) {
  const { data, error } = await supabase.from('variant_photos').select('id, variant_id, storage_path').eq('store_id', storeId).is('original_path', null)
  if (error) throw error
  const rows = data ?? []
  let done = 0, improved = 0
  for (const r of rows) {
    const { data: file, error: dlErr } = await supabase.storage.from(PHOTO_BUCKET).download(r.storage_path)
    if (!dlErr && file) {
      const { blob, processed } = await processPhoto(file)
      if (processed) {
        const path = `${storeId}/${r.variant_id}/${crypto.randomUUID()}.${extFor(blob)}`
        const up = await supabase.storage.from(PHOTO_BUCKET).upload(path, blob, { contentType: blob.type, cacheControl: '31536000' })
        if (!up.error) {
          const emb = await embedImage(blob).catch(() => null)
          await supabase.from('variant_photos').update({
            storage_path: path, original_path: r.storage_path,
            ...(emb ? { embedding: toPgVector(emb), model: EMBED_MODEL } : {}),
          }).eq('id', r.id)
          improved++
        }
      }
    }
    onProgress(++done, rows.length)
  }
  return { total: rows.length, improved }
}

// ---------------------------------------------------------------- Alta de producto

export interface NewVariantInput {
  color_name: string
  color_hex: string | null
  photos: Blob[]
  stock: Record<string, number>
}

export interface NewProductInput {
  name: string
  brand: string
  category: string
  gender: string
  price: number | null
  cost: number | null
  description: string
  variants: NewVariantInput[]
}

export function useCreateProduct(storeId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ input, onStep }: { input: NewProductInput; onStep?: (msg: string) => void }) => {
      onStep?.('Guardando modelo…')
      const { data: product, error } = await supabase
        .from('products')
        .insert({
          store_id: storeId,
          name: input.name.trim() || null,
          brand: input.brand.trim() || null,
          category: input.category || null,
          gender: input.gender || null,
          description: input.description.trim() || null,
          price: input.price,
          cost: input.cost,
        })
        .select()
        .single()
      if (error) throw error

      const variantIds: string[] = []
      for (const v of input.variants) {
        const { data: variant, error: vErr } = await supabase
          .from('variants')
          .insert({ store_id: storeId, product_id: product.id, color_name: v.color_name.trim(), color_hex: v.color_hex })
          .select()
          .single()
        if (vErr) throw vErr
        variantIds.push(variant.id)

        for (let i = 0; i < v.photos.length; i++) {
          onStep?.(`Procesando foto ${i + 1} de ${v.photos.length} · ${v.color_name}`)
          await savePhoto(storeId, variant.id, v.photos[i], i === 0)
        }

        const rows = Object.entries(v.stock)
          .filter(([, q]) => q > 0)
          .map(([size, qty]) => ({ store_id: storeId, variant_id: variant.id, size, qty, kind: 'entry' as const, note: 'Inventario inicial' }))
        if (rows.length) {
          const { error: mErr } = await supabase.from('stock_movements').insert(rows)
          if (mErr) throw mErr
        }
      }
      return { productId: product.id as string, code: product.code as number, variantIds }
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['inventory', storeId] }),
  })
}

/** Agrega un color nuevo (con fotos y pares) a un modelo existente. */
export async function addVariantToProduct(storeId: string, productId: string, v: NewVariantInput): Promise<string> {
  const { data: variant, error } = await supabase
    .from('variants')
    .insert({ store_id: storeId, product_id: productId, color_name: v.color_name.trim(), color_hex: v.color_hex })
    .select()
    .single()
  if (error) throw error
  for (let i = 0; i < v.photos.length; i++) await savePhoto(storeId, variant.id, v.photos[i], i === 0)
  const rows = Object.entries(v.stock).filter(([, q]) => q > 0)
    .map(([size, qty]) => ({ store_id: storeId, variant_id: variant.id, size, qty, kind: 'entry' as const, note: 'Inventario inicial' }))
  if (rows.length) {
    const { error: mErr } = await supabase.from('stock_movements').insert(rows)
    if (mErr) throw mErr
  }
  return variant.id as string
}

/** Suma pares a un color que ya existe (y opcionalmente una foto más para mejorar la búsqueda). */
export async function addPairsToVariant(storeId: string, variantId: string, stock: Record<string, number>, extraPhoto?: Blob, note = 'Carga de inventario') {
  const rows = Object.entries(stock).filter(([, q]) => q > 0)
    .map(([size, qty]) => ({ store_id: storeId, variant_id: variantId, size, qty, kind: 'entry' as const, note }))
  if (!rows.length) throw new Error('No hay pares que sumar')
  const { error } = await supabase.from('stock_movements').insert(rows)
  if (error) throw error
  if (extraPhoto) {
    const { count } = await supabase.from('variant_photos').select('id', { count: 'exact', head: true }).eq('variant_id', variantId)
    if ((count ?? 0) < 5) await savePhoto(storeId, variantId, extraPhoto, (count ?? 0) === 0).catch(() => undefined)
  }
}

export async function productCode(productId: string): Promise<number | null> {
  const { data } = await supabase.from('products').select('code').eq('id', productId).single()
  return (data?.code as number) ?? null
}

export function useAddVariant(storeId: string, productId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (v: NewVariantInput) => addVariantToProduct(storeId, productId, v),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['inventory', storeId] }),
  })
}

export function useUpdateProduct(storeId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, patch }: { id: string; patch: Partial<Product> }) => {
      const { error } = await supabase.from('products').update(patch).eq('id', id)
      if (error) throw error
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['inventory', storeId] })
      qc.invalidateQueries({ queryKey: ['variant'] })
    },
  })
}

export function useUpdateVariant(storeId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, patch }: { id: string; patch: { color_name?: string; color_hex?: string | null; price?: number | null; active?: boolean } }) => {
      const { error } = await supabase.from('variants').update(patch).eq('id', id)
      if (error) throw error
    },
    onSuccess: (_d, { id }) => {
      qc.invalidateQueries({ queryKey: ['inventory', storeId] })
      qc.invalidateQueries({ queryKey: ['variant', id] })
    },
  })
}

// ---------------------------------------------------------------- Stock

export function useStockMovement(storeId: string, variantId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ lines, kind, note }: { lines: { size: string; qty: number }[]; kind: Extract<MovementKind, 'entry' | 'adjustment' | 'return'>; note?: string }) => {
      const rows = lines.filter((l) => l.qty !== 0).map((l) => ({
        store_id: storeId, variant_id: variantId, size: l.size.trim(), qty: l.qty, kind, note: note?.trim() || null,
      }))
      if (!rows.length) throw new Error('No hay cantidades que registrar')
      const { error } = await supabase.from('stock_movements').insert(rows)
      if (error) throw error
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['variant', variantId] })
      qc.invalidateQueries({ queryKey: ['inventory', storeId] })
    },
  })
}

// ---------------------------------------------------------------- Búsqueda por foto

export interface PhotoMatch { item: InventoryItem; similarity: number }

/** Busca si una foto nueva se parece a algo ya registrado. */
export async function findSimilar(storeId: string, file: Blob, k = 3): Promise<PhotoMatch[]> {
  const embedding = await embedImage(await prepareImage(file, 960, 0.88))
  return matchEmbedding(storeId, embedding, k, 'duplicate-check')
}

async function matchEmbedding(storeId: string, embedding: number[], k: number, kind = 'search'): Promise<PhotoMatch[]> {
  const { data, error } = await supabase.rpc('match_variants', { p_store: storeId, p_embedding: toPgVector(embedding), p_model: EMBED_MODEL, p_k: k })
  if (error) throw error
  const matches = (data ?? []) as { variant_id: string; similarity: number }[]
  // Se guarda la búsqueda para calibrar con casos reales (no bloquea si falla)
  supabase.from('search_logs').insert({ store_id: storeId, kind, model: EMBED_MODEL, embedding: toPgVector(embedding), results: matches }).then(() => {}, () => {})
  if (!matches.length) return []
  const { data: items, error: iErr } = await supabase.from('inventory').select('*').in('variant_id', matches.map((m) => m.variant_id))
  if (iErr) throw iErr
  const byId = new Map((items as InventoryItem[]).map((i) => [i.variant_id, i]))
  return matches.flatMap((m) => (byId.has(m.variant_id) ? [{ item: byId.get(m.variant_id)!, similarity: m.similarity }] : []))
}

export async function searchByPhoto(storeId: string, file: Blob): Promise<PhotoMatch[]> {
  const embedding = await embedImage(await prepareImage(file, 960, 0.88))
  return matchEmbedding(storeId, embedding, 3)
}

// ---------------------------------------------------------------- Ventas

export function useRegisterSale(storeId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ lines, payment, customer, note }: { lines: CartLine[]; payment: PaymentMethod; customer?: string; note?: string }) => {
      const { data, error } = await supabase.rpc('register_sale', {
        p_store: storeId,
        p_items: lines.map((l) => ({ variant_id: l.variant_id, size: l.size, qty: l.qty, unit_price: l.unit_price })),
        p_payment: payment,
        p_customer: customer ?? null,
        p_note: note ?? null,
      })
      if (error) throw error
      return data as Sale
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['inventory', storeId] })
      qc.invalidateQueries({ queryKey: ['sales', storeId] })
      qc.invalidateQueries({ queryKey: ['variant'] })
    },
  })
}

export function useVoidSale(storeId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (saleId: string) => {
      const { error } = await supabase.rpc('void_sale', { p_sale: saleId })
      if (error) throw error
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['inventory', storeId] })
      qc.invalidateQueries({ queryKey: ['sales', storeId] })
      qc.invalidateQueries({ queryKey: ['variant'] })
    },
  })
}

export interface SaleWithItems extends Sale {
  items: (SaleItemRow & { variant: { color_name: string; product: { name: string | null; category: string | null; gender: string | null; brand: string | null; code: number } } })[]
  returns: SaleReturn[]
}

export function useSales(storeId: string, fromISO: string, toISO: string) {
  return useQuery({
    queryKey: ['sales', storeId, fromISO, toISO],
    queryFn: async (): Promise<SaleWithItems[]> => {
      const { data, error } = await supabase
        .from('sales')
        .select('*, items:sale_items(*, variant:variants(color_name, product:products(name, category, gender, brand, code))), returns:sale_returns!sale_returns_sale_id_fkey(*, items:sale_return_items(id, sale_item_id, qty, amount))')
        .eq('store_id', storeId)
        .gte('created_at', fromISO)
        .lt('created_at', toISO)
        .order('created_at', { ascending: false })
      if (error) throw error
      return (data ?? []) as unknown as SaleWithItems[]
    },
  })
}

// ---------------------------------------------------------------- Tienda y catálogo

export function useUpdateStore() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, patch }: { id: string; patch: Partial<Store> }) => {
      const { error } = await supabase.from('stores').update(patch).eq('id', id)
      if (error) throw error
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['memberships'] }),
  })
}

export function usePublicCatalog(slug: string | undefined) {
  return useQuery({
    queryKey: ['catalog', slug],
    enabled: !!slug,
    queryFn: async (): Promise<Catalog | null> => {
      const { data, error } = await supabase.rpc('public_catalog', { p_slug: slug })
      if (error) throw error
      return data as Catalog | null
    },
  })
}

// ---------------------------------------------------------------- Foto de catálogo con IA

export const AI_MAX_ATTEMPTS = 4 // intento automático + 3 reintentos (igual que en la base de datos)

export function useAiVersions(photoId: string, enabled = true) {
  return useQuery({
    queryKey: ['ai-versions', photoId],
    enabled,
    queryFn: async () => {
      const { data, error } = await supabase.from('photo_ai_versions').select('*').eq('photo_id', photoId).order('attempt')
      if (error) throw error
      return (data ?? []) as AiVersion[]
    },
  })
}

/** Fotos esperando revisión (o con IA fallida) en la tienda. */
export function useAiReviewQueue(storeId: string) {
  return useQuery({
    queryKey: ['ai-queue', storeId],
    refetchInterval: (query) => (query.state.data?.some((p) => p.ai_status === 'generating') ? 5000 : false),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('variant_photos')
        .select('id, variant_id, storage_path, original_path, is_primary, studio_status, catalog_path, ai_status, ai_attempts, ai_error, created_at')
        .eq('store_id', storeId)
        .in('ai_status', ['review', 'generating', 'failed', 'exhausted', 'none'])
        .eq('studio_status', 'done')
        .order('created_at', { ascending: false })
        .limit(60)
      if (error) throw error
      return (data ?? []) as (VariantPhoto & { created_at: string })[]
    },
  })
}

export function useAiActions(photoId: string, variantId: string) {
  const qc = useQueryClient()
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['variant', variantId] })
    qc.invalidateQueries({ queryKey: ['ai-versions', photoId] })
    qc.invalidateQueries({ queryKey: ['ai-queue'] })
    qc.invalidateQueries({ queryKey: ['inventory'] })
  }
  const rpc = async (fn: string, args: Record<string, unknown>) => {
    const { error } = await supabase.rpc(fn, args)
    if (error) throw error
  }
  return {
    regenerate: useMutation({ mutationFn: () => rpc('ai_regenerate', { p_photo: photoId }), onSettled: refresh }),
    approve: useMutation({ mutationFn: (versionId: string) => rpc('ai_approve', { p_version: versionId }), onSettled: refresh }),
    reset: useMutation({ mutationFn: () => rpc('ai_reset', { p_photo: photoId }), onSettled: refresh }),
    uploadManual: useMutation({
      mutationFn: async ({ storeId, file }: { storeId: string; file: Blob }) => {
        const blob = await prepareImage(file, 1600, 0.9)
        const path = `${storeId}/${variantId}/${crypto.randomUUID()}-manual.${extFor(blob)}`
        const up = await supabase.storage.from(PHOTO_BUCKET).upload(path, blob, { contentType: blob.type, cacheControl: '31536000' })
        if (up.error) throw up.error
        await rpc('ai_set_manual', { p_photo: photoId, p_path: path })
      },
      onSettled: refresh,
    }),
  }
}

// ---------------------------------------------------------------- Cambios, devoluciones y caja

function invalidateSales(qc: ReturnType<typeof useQueryClient>, storeId: string) {
  qc.invalidateQueries({ queryKey: ['inventory', storeId] })
  qc.invalidateQueries({ queryKey: ['sales', storeId] })
  qc.invalidateQueries({ queryKey: ['variant'] })
  qc.invalidateQueries({ queryKey: ['cash', storeId] })
}

/** Devolución con dinero de vuelta. */
export function useRefund(storeId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ saleId, items, method, note }: { saleId: string; items: { sale_item_id: string; qty: number }[]; method: PaymentMethod; note?: string }) => {
      const { data, error } = await supabase.rpc('process_return', { p_sale: saleId, p_items: items, p_mode: 'refund', p_refund_method: method, p_note: note ?? null })
      if (error) throw error
      return data as SaleReturn
    },
    onSuccess: () => invalidateSales(qc, storeId),
  })
}

/** Cambio: devuelve lo de la venta original y cobra lo nuevo usando el saldo a favor. */
export function useExchange(storeId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ exchange, lines, payment, refundMethod }: { exchange: PendingExchange; lines: CartLine[]; payment: PaymentMethod; refundMethod: PaymentMethod }) => {
      const { data, error } = await supabase.rpc('process_return', {
        p_sale: exchange.sale_id,
        p_items: exchange.items.map((i) => ({ sale_item_id: i.sale_item_id, qty: i.qty })),
        p_mode: 'exchange',
        p_refund_method: refundMethod,
        p_new_items: lines.map((l) => ({ variant_id: l.variant_id, size: l.size, qty: l.qty, unit_price: l.unit_price })),
        p_payment: payment,
      })
      if (error) throw error
      const ret = data as SaleReturn
      const { data: sale, error: e2 } = await supabase.from('sales').select('*').eq('id', ret.exchange_sale_id!).single()
      if (e2) throw e2
      return { ret, sale: sale as Sale }
    },
    onSuccess: () => invalidateSales(qc, storeId),
  })
}

export function useCashPreview(storeId: string) {
  return useQuery({
    queryKey: ['cash', storeId, 'preview'],
    refetchInterval: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('cash_preview', { p_store: storeId })
      if (error) throw error
      return data as CashSummary
    },
  })
}

export function useCashClosings(storeId: string) {
  return useQuery({
    queryKey: ['cash', storeId, 'closings'],
    queryFn: async () => {
      const { data, error } = await supabase.from('cash_closings').select('*').eq('store_id', storeId).order('period_end', { ascending: false }).limit(30)
      if (error) throw error
      return (data ?? []) as CashClosing[]
    },
  })
}

export function useCloseCash(storeId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ opening, counted, note }: { opening: number; counted: number; note?: string }) => {
      const { data, error } = await supabase.rpc('close_cash', { p_store: storeId, p_opening: opening, p_counted: counted, p_note: note ?? null })
      if (error) throw error
      return data as CashClosing
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['cash', storeId] }),
  })
}

// ---------------------------------------------------------------- Equipo

export interface TeamMember { user_id: string; role: 'owner' | 'staff'; display_name: string | null; email: string | null; created_at: string }
export interface Invite { id: string; code: string; role: 'owner' | 'staff'; expires_at: string; used_at: string | null; created_at: string }

export function useTeam(storeId: string) {
  return useQuery({
    queryKey: ['team', storeId],
    queryFn: async () => {
      const { data, error } = await supabase.from('store_members').select('user_id, role, display_name, email, created_at').eq('store_id', storeId).order('created_at')
      if (error) throw error
      return (data ?? []) as TeamMember[]
    },
  })
}

export function useInvites(storeId: string, enabled: boolean) {
  return useQuery({
    queryKey: ['invites', storeId],
    enabled,
    queryFn: async () => {
      const { data, error } = await supabase.from('store_invites').select('*').eq('store_id', storeId)
        .is('used_at', null).gt('expires_at', new Date().toISOString()).order('created_at', { ascending: false })
      if (error) throw error
      return (data ?? []) as Invite[]
    },
  })
}

export function useTeamActions(storeId: string) {
  const qc = useQueryClient()
  const refresh = () => { qc.invalidateQueries({ queryKey: ['team', storeId] }); qc.invalidateQueries({ queryKey: ['invites', storeId] }) }
  return {
    invite: useMutation({
      mutationFn: async (role: 'owner' | 'staff') => {
        const { data, error } = await supabase.rpc('create_invite', { p_store: storeId, p_role: role })
        if (error) throw error
        return data as Invite
      },
      onSuccess: refresh,
    }),
    remove: useMutation({
      mutationFn: async (userId: string) => {
        const { error } = await supabase.from('store_members').delete().eq('store_id', storeId).eq('user_id', userId)
        if (error) throw error
      },
      onSuccess: refresh,
    }),
    setRole: useMutation({
      mutationFn: async ({ userId, role }: { userId: string; role: 'owner' | 'staff' }) => {
        const { error } = await supabase.from('store_members').update({ role }).eq('store_id', storeId).eq('user_id', userId)
        if (error) throw error
      },
      onSuccess: refresh,
    }),
  }
}

/** Unirse a una tienda con el código que dio la dueña. */
export async function acceptInvite(code: string, name: string) {
  const { data, error } = await supabase.rpc('accept_invite', { p_code: code, p_name: name || null })
  if (error) throw error
  return data as string
}
