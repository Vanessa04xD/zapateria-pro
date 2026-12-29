/**
 * Ventas sin internet.
 *
 * Cada venta lleva un id creado en el teléfono. Si no hay señal, se guarda en el teléfono y se manda
 * sola cuando vuelve el internet. La base de datos la registra una sola vez aunque llegue repetida.
 */
import { useSyncExternalStore } from 'react'
import type { QueryClient } from '@tanstack/react-query'
import { supabase, errorMessage } from './supabase'
import type { CartLine, InventoryItem, PaymentMethod, Sale } from './types'

export interface PendingSale {
  client_id: string
  store_id: string
  lines: CartLine[]
  payment: PaymentMethod
  customer: string | null
  sold_at: string
  /** Error del servidor (p. ej. ya no hay stock). Las fallas de red no se guardan: se reintenta solo. */
  error?: string
}

const KEY = (storeId: string) => `horma.pending-sales.${storeId}`
const listeners = new Set<() => void>()
const cache = new Map<string, PendingSale[]>()

function read(storeId: string): PendingSale[] {
  if (!cache.has(storeId)) {
    try { cache.set(storeId, JSON.parse(localStorage.getItem(KEY(storeId)) ?? '[]')) } catch { cache.set(storeId, []) }
  }
  return cache.get(storeId)!
}
function write(storeId: string, list: PendingSale[]) {
  cache.set(storeId, list)
  try { localStorage.setItem(KEY(storeId), JSON.stringify(list)) } catch { /* sin almacenamiento */ }
  listeners.forEach((l) => l())
}

export function usePendingSales(storeId: string): PendingSale[] {
  return useSyncExternalStore(
    (cb) => { listeners.add(cb); return () => listeners.delete(cb) },
    () => read(storeId),
  )
}

export function useOnline(): boolean {
  return useSyncExternalStore(
    (cb) => { addEventListener('online', cb); addEventListener('offline', cb); return () => { removeEventListener('online', cb); removeEventListener('offline', cb) } },
    () => navigator.onLine,
  )
}

/** ¿Falló por falta de conexión (y no por una regla del negocio)? */
export function isNetworkError(e: unknown) {
  if (!navigator.onLine) return true
  const m = errorMessage(e).toLowerCase()
  return m.includes('failed to fetch') || m.includes('networkerror') || m.includes('network request failed') || m.includes('load failed')
}

async function send(p: PendingSale): Promise<Sale> {
  const { data, error } = await supabase.rpc('register_sale_once', {
    p_client_id: p.client_id,
    p_store: p.store_id,
    p_items: p.lines.map((l) => ({ variant_id: l.variant_id, size: l.size, qty: l.qty, unit_price: l.unit_price })),
    p_payment: p.payment,
    p_customer: p.customer,
    p_note: null,
    p_sold_at: p.sold_at,
  })
  if (error) throw error
  return data as Sale
}

/** Descuenta del inventario guardado en el teléfono lo vendido sin internet (para no vender dos veces). */
function discountLocal(qc: QueryClient, storeId: string, lines: CartLine[]) {
  qc.setQueryData<InventoryItem[]>(['inventory', storeId], (items) => items?.map((i) => {
    const sold = lines.filter((l) => l.variant_id === i.variant_id)
    if (!sold.length) return i
    const sizes = { ...i.sizes }
    sold.forEach((l) => { sizes[l.size] = (sizes[l.size] ?? 0) - l.qty })
    return { ...i, sizes, total_qty: i.total_qty - sold.reduce((t, l) => t + l.qty, 0) }
  }))
}

/**
 * Cobra una venta. Con internet se registra al momento; sin internet queda pendiente en el teléfono.
 * Devuelve la venta registrada, o null si quedó pendiente.
 */
export async function chargeSale(qc: QueryClient, input: Omit<PendingSale, 'client_id' | 'sold_at' | 'error'>): Promise<Sale | null> {
  const p: PendingSale = { ...input, client_id: crypto.randomUUID(), sold_at: new Date().toISOString() }
  if (navigator.onLine) {
    try {
      return await send(p)
    } catch (e) {
      if (!isNetworkError(e)) throw e
    }
  }
  write(p.store_id, [...read(p.store_id), p])
  discountLocal(qc, p.store_id, p.lines)
  return null
}

let syncing = false
/** Manda las ventas pendientes. Se llama al volver el internet, al abrir la app y cada minuto. */
export async function syncPending(qc: QueryClient, storeId: string) {
  if (syncing || !navigator.onLine) return 0
  const list = read(storeId).filter((p) => !p.error)
  if (!list.length) return 0
  syncing = true
  let sent = 0
  try {
    for (const p of list) {
      try {
        await send(p)
        write(storeId, read(storeId).filter((x) => x.client_id !== p.client_id))
        sent++
      } catch (e) {
        if (isNetworkError(e)) break
        // Regla del negocio (p. ej. ya no hay stock): queda marcada para que la dueña decida
        write(storeId, read(storeId).map((x) => (x.client_id === p.client_id ? { ...x, error: errorMessage(e) } : x)))
      }
    }
  } finally {
    syncing = false
    if (sent) {
      qc.invalidateQueries({ queryKey: ['inventory', storeId] })
      qc.invalidateQueries({ queryKey: ['sales', storeId] })
      qc.invalidateQueries({ queryKey: ['cash', storeId] })
    }
  }
  return sent
}

/** Reintentar una venta con error (por ejemplo después de corregir el stock). */
export function retryPending(storeId: string, clientId: string) {
  write(storeId, read(storeId).map((x) => (x.client_id === clientId ? { ...x, error: undefined } : x)))
}

/** Descartar una venta que no se pudo registrar (la dueña decide). */
export function discardPending(storeId: string, clientId: string) {
  write(storeId, read(storeId).filter((x) => x.client_id !== clientId))
}
