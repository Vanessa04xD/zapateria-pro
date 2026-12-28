import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase, PHOTO_BUCKET } from './supabase'
import { embedImage, toPgVector, EMBED_MODEL } from './embeddings'
import { prepareImage, extFor } from './image'
import { processPhoto, processForSearch } from './studio'
import type {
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
    queryFn: async (): Promise<VariantDetail> => {
      const { data: variant, error } = await supabase.from('variants').select('*').eq('id', variantId!).single()
      if (error) throw error
      const [product, siblings, photos, stock, movements] = await Promise.all([
        supabase.from('products').select('*').eq('id', variant.product_id).single(),
        supabase.from('variants').select('id, color_name, color_hex, active').eq('product_id', variant.product_id).order('created_at'),
        supabase.from('variant_photos').select('id, variant_id, storage_path, original_path, is_primary').eq('variant_id', variantId!).order('is_primary', { ascending: false }).order('created_at'),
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
 * Guarda una foto: la versión de estudio (sin fondo) para mostrar y comparar,
 * y la original aparte. Si el modelo de búsqueda falla, la foto se guarda igual.
 */
async function savePhoto(storeId: string, variantId: string, file: Blob, isPrimary: boolean) {
  const [{ blob, processed }, original] = await Promise.all([processPhoto(file), prepareImage(file, 1600, 0.85)])
  const id = crypto.randomUUID()
  const path = `${storeId}/${variantId}/${id}.${extFor(blob)}`
  const originalPath = processed ? `${storeId}/${variantId}/${id}-original.${extFor(original)}` : null
  const [upload, embedding, upOrig] = await Promise.all([
    supabase.storage.from(PHOTO_BUCKET).upload(path, blob, { contentType: blob.type, cacheControl: '31536000' }),
    embedImage(blob).catch(() => null),
    originalPath
      ? supabase.storage.from(PHOTO_BUCKET).upload(originalPath, original, { contentType: original.type, cacheControl: '31536000' })
      : Promise.resolve({ error: null }),
  ])
  if (upload.error) throw upload.error
  const { error } = await supabase.from('variant_photos').insert({
    store_id: storeId,
    variant_id: variantId,
    storage_path: path,
    original_path: upOrig.error ? null : originalPath,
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
export async function reindexPhotos(storeId: string, onProgress: (done: number, total: number) => void) {
  const { data, error } = await supabase
    .from('variant_photos')
    .select('id, storage_path, model')
    .eq('store_id', storeId)
    .or(`model.is.null,model.neq.${EMBED_MODEL}`)
  if (error) throw error
  const rows = data ?? []
  for (let i = 0; i < rows.length; i++) {
    const { data: file, error: dlErr } = await supabase.storage.from(PHOTO_BUCKET).download(rows[i].storage_path)
    if (dlErr) continue
    const emb = await embedImage(file)
    await supabase.from('variant_photos').update({ embedding: toPgVector(emb), model: EMBED_MODEL }).eq('id', rows[i].id)
    onProgress(i + 1, rows.length)
  }
  return rows.length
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

/** Busca si una foto nueva se parece a algo ya registrado (usa la versión de estudio de la foto). */
export async function findSimilar(storeId: string, file: Blob, k = 3): Promise<PhotoMatch[]> {
  const { blob } = await processPhoto(file)
  const embedding = await embedImage(blob)
  return matchEmbedding(storeId, embedding, k)
}

async function matchEmbedding(storeId: string, embedding: number[], k: number): Promise<PhotoMatch[]> {
  const { data, error } = await supabase.rpc('match_variants', { p_store: storeId, p_embedding: toPgVector(embedding), p_model: EMBED_MODEL, p_k: k })
  if (error) throw error
  const matches = (data ?? []) as { variant_id: string; similarity: number }[]
  if (!matches.length) return []
  const { data: items, error: iErr } = await supabase.from('inventory').select('*').in('variant_id', matches.map((m) => m.variant_id))
  if (iErr) throw iErr
  const byId = new Map((items as InventoryItem[]).map((i) => [i.variant_id, i]))
  return matches.flatMap((m) => (byId.has(m.variant_id) ? [{ item: byId.get(m.variant_id)!, similarity: m.similarity }] : []))
}

export async function searchByPhoto(storeId: string, file: Blob): Promise<PhotoMatch[]> {
  const blob = await processForSearch(file)
  const embedding = await embedImage(blob)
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
}

export function useSales(storeId: string, fromISO: string, toISO: string) {
  return useQuery({
    queryKey: ['sales', storeId, fromISO, toISO],
    queryFn: async (): Promise<SaleWithItems[]> => {
      const { data, error } = await supabase
        .from('sales')
        .select('*, items:sale_items(*, variant:variants(color_name, product:products(name, category, gender, brand, code)))')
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
