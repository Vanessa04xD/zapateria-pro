import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import type { CartLine, PendingExchange } from './types'

interface CartCtx {
  lines: CartLine[]
  add: (line: CartLine) => void
  setQty: (variantId: string, size: string, qty: number) => void
  setPrice: (variantId: string, size: string, price: number) => void
  remove: (variantId: string, size: string) => void
  clear: () => void
  total: number
  count: number
  /** Cambio en curso (saldo a favor de una venta anterior) */
  exchange: PendingExchange | null
  setExchange: (e: PendingExchange | null) => void
}

const Ctx = createContext<CartCtx | null>(null)

export function CartProvider({ storeId, children }: { storeId: string; children: ReactNode }) {
  const key = `horma.cart.${storeId}`
  const [lines, setLines] = useState<CartLine[]>(() => {
    try { return JSON.parse(localStorage.getItem(key) ?? '[]') } catch { return [] }
  })
  useEffect(() => { localStorage.setItem(key, JSON.stringify(lines)) }, [key, lines])
  const exKey = `horma.exchange.${storeId}`
  const [exchange, setExchange] = useState<PendingExchange | null>(() => {
    try { return JSON.parse(localStorage.getItem(exKey) ?? 'null') } catch { return null }
  })
  useEffect(() => {
    if (exchange) localStorage.setItem(exKey, JSON.stringify(exchange)); else localStorage.removeItem(exKey)
  }, [exKey, exchange])

  const same = (l: CartLine, v: string, s: string) => l.variant_id === v && l.size === s

  const value: CartCtx = {
    lines,
    add: (line) => setLines((ls) => {
      const ex = ls.find((l) => same(l, line.variant_id, line.size))
      if (ex) return ls.map((l) => (l === ex ? { ...l, qty: Math.min(l.max, l.qty + line.qty) } : l))
      return [...ls, line]
    }),
    setQty: (v, s, qty) => setLines((ls) => ls.map((l) => (same(l, v, s) ? { ...l, qty: Math.max(1, Math.min(l.max, qty)) } : l))),
    setPrice: (v, s, price) => setLines((ls) => ls.map((l) => (same(l, v, s) ? { ...l, unit_price: Math.max(0, price) } : l))),
    remove: (v, s) => setLines((ls) => ls.filter((l) => !same(l, v, s))),
    clear: () => setLines([]),
    total: lines.reduce((t, l) => t + l.qty * l.unit_price, 0),
    count: lines.reduce((t, l) => t + l.qty, 0),
    exchange,
    setExchange,
  }
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useCart() {
  const c = useContext(Ctx)
  if (!c) throw new Error('useCart fuera de CartProvider')
  return c
}
