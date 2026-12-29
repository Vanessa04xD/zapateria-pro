import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import clsx from 'clsx'
import { CloudOff, Repeat, Undo2, Wallet } from 'lucide-react'
import { useQueryClient } from '@tanstack/react-query'
import { discardPending, retryPending, syncPending, usePendingSales } from '../lib/offline'
import { useIsOwner, useStore } from '../lib/session'
import { useCart } from '../lib/cart'
import { type SaleWithItems, useRefund, useSales, useVoidSale } from '../lib/queries'
import { PAYMENT_LABEL, displayName, money, relativeDay } from '../lib/format'
import { errorMessage } from '../lib/supabase'
import type { PaymentMethod } from '../lib/types'
import { PageHeader } from '../components/AppShell'
import { Button, EmptyState, PageLoader, Segmented, Sheet, Stepper } from '../components/ui'

type Range = 'today' | 'week' | 'month'

function rangeBounds(r: Range): [string, string] {
  const end = new Date(); end.setHours(24, 0, 0, 0)
  const start = new Date(); start.setHours(0, 0, 0, 0)
  if (r === 'week') start.setDate(start.getDate() - ((start.getDay() + 6) % 7))
  if (r === 'month') start.setDate(1)
  return [start.toISOString(), end.toISOString()]
}

export default function Sales() {
  const store = useStore()
  const [range, setRange] = useState<Range>('today')
  const [from, to] = useMemo(() => rangeBounds(range), [range])
  const { data = [], isLoading } = useSales(store.id, from, to)
  const voidSale = useVoidSale(store.id)
  const isOwner = useIsOwner()
  const [open, setOpen] = useState<string | null>(null)
  const [returning, setReturning] = useState<SaleWithItems | null>(null)

  const stats = useMemo(() => {
    const ok = data.filter((s) => s.status === 'completed')
    const byPay: Record<string, number> = {}
    let pairs = 0
    const models = new Map<string, number>()
    ok.forEach((s) => {
      byPay[s.payment_method] = (byPay[s.payment_method] ?? 0) + Number(s.total) - Number(s.credit_applied ?? 0)
      s.items.forEach((i) => {
        pairs += i.qty
        const k = displayName(i.variant.product)
        models.set(k, (models.get(k) ?? 0) + i.qty)
      })
    })
    const top = [...models].sort((a, b) => b[1] - a[1]).slice(0, 3)
    return { total: ok.reduce((t, s) => t + Number(s.total), 0), count: ok.length, pairs, byPay, top }
  }, [data])

  const onVoid = async (id: string, n: number) => {
    if (!confirm(`¿Anular la venta #${n}? Los pares vuelven al inventario.`)) return
    try { await voidSale.mutateAsync(id); toast.success(`Venta #${n} anulada`) } catch (e) { toast.error(errorMessage(e)) }
  }

  return (
    <div className="max-w-3xl mx-auto">
      <PageHeader title="Ventas" actions={
        <Link to="/ventas/caja" className="inline-flex h-11 items-center gap-2 rounded-full bg-plate px-4 font-semibold shadow-soft">
          <Wallet className="size-5" /> Caja
        </Link>
      } />
      <div className="px-4 md:px-8">
        <PendingList storeId={store.id} currency={store.currency} />
        <div className="inline-flex card p-1" role="tablist">
          {(['today', 'week', 'month'] as Range[]).map((r) => (
            <button key={r} role="tab" aria-selected={range === r} onClick={() => setRange(r)}
              className={clsx('h-9 px-4 rounded text-sm', range === r ? 'bg-ink text-white' : 'text-graphite hover:text-ink')}>
              {{ today: 'Hoy', week: 'Esta semana', month: 'Este mes' }[r]}
            </button>
          ))}
        </div>

        {isLoading ? <PageLoader /> : (
          <>
            <section className="mt-4 relative overflow-hidden rounded-[28px] bg-ink text-white p-5"><span aria-hidden className="absolute -right-8 -top-10 size-36 rounded-full bg-lime/15" />
              <div className="text-white/60 text-sm">Vendido</div>
              <div className="display text-5xl tabular-nums mt-2">{money(stats.total, store.currency)}</div>
              <div className="text-white/70 mt-1">{stats.count} {stats.count === 1 ? 'venta' : 'ventas'} · {stats.pairs} {stats.pairs === 1 ? 'par' : 'pares'}</div>
              {Object.keys(stats.byPay).length > 0 && (
                <dl className="grid grid-cols-2 gap-x-4 gap-y-1 mt-4 pt-4 border-t border-white/15 text-sm">
                  {Object.entries(stats.byPay).map(([k, v]) => (
                    <div key={k} className="flex justify-between"><dt className="text-white/60">{PAYMENT_LABEL[k]}</dt><dd className="tabular-nums">{money(v, store.currency)}</dd></div>
                  ))}
                </dl>
              )}
            </section>

            {stats.top.length > 0 && (
              <section className="mt-4 card p-4">
                <h2 className="font-semibold mb-2">Lo que más se vendió</h2>
                <ol className="space-y-1 text-sm">
                  {stats.top.map(([name, n], i) => (
                    <li key={name} className="flex justify-between"><span><span className="text-graphite tabular-nums mr-2">{i + 1}.</span>{name}</span><span className="tabular-nums">{n} {n === 1 ? 'par' : 'pares'}</span></li>
                  ))}
                </ol>
              </section>
            )}

            {data.length === 0 ? (
              <EmptyState title="Sin ventas en este periodo" body="Las ventas que cobres aparecen aquí, con el detalle de cada par." />
            ) : (
              <ul className="mt-4 mb-8 card divide-y divide-rule">
                {data.map((s) => (
                  <li key={s.id}>
                    <button onClick={() => setOpen(open === s.id ? null : s.id)} className="flex w-full items-center gap-3 px-4 py-3 text-left" aria-expanded={open === s.id}>
                      <span className="grid size-11 place-items-center rounded-full bg-mist text-sm font-bold shrink-0">#{s.number}</span>
                      <span className="flex-1 min-w-0">
                        <span className={clsx('block truncate', s.status === 'voided' && 'line-through text-graphite')}>
                          {s.items.map((i) => `${displayName(i.variant.product)} ${i.size}`).join(', ')}
                        </span>
                        <span className="text-sm text-graphite">{relativeDay(s.created_at)} · {PAYMENT_LABEL[s.payment_method]}{s.status === 'voided' ? ' · Anulada' : ''}</span>
                      </span>
                      <span className={clsx('font-semibold tabular-nums', s.status === 'voided' && 'line-through text-graphite')}>{money(s.total, store.currency)}</span>
                    </button>
                    {open === s.id && (
                      <div className="px-4 pb-4">
                        <ul className="text-sm space-y-1 mb-3">
                          {s.items.map((i) => (
                            <li key={i.id} className="flex justify-between"><span>{i.qty} × {displayName(i.variant.product)} ({i.variant.color_name}, {i.size})</span><span className="tabular-nums">{money(i.qty * i.unit_price, store.currency)}</span></li>
                          ))}
                        </ul>
                        {s.customer_name && <p className="text-sm text-graphite mb-3">Cliente: {s.customer_name}</p>}
                        {Number(s.credit_applied) > 0 && <p className="text-sm text-graphite mb-3">Pagado con saldo de un cambio: {money(s.credit_applied, store.currency)}</p>}
                        {s.returns.length > 0 && (
                          <ul className="mb-3 space-y-1 rounded-md bg-mist p-3 text-sm">
                            {s.returns.map((r) => (
                              <li key={r.id} className="flex justify-between gap-2">
                                <span>{r.kind === 'refund' ? 'Devolución' : 'Cambio'} · {r.items.reduce((t, i) => t + i.qty, 0)} par(es) · {relativeDay(r.created_at)}</span>
                                <span className="tabular-nums">{r.refund_total > 0 ? `−${money(r.refund_total, store.currency)}` : 'Saldo usado'}</span>
                              </li>
                            ))}
                          </ul>
                        )}
                        {s.status === 'completed' && (
                          <div className="flex flex-wrap gap-2">
                            {returnable(s).length > 0 && (
                              <Button size="sm" onClick={() => setReturning(s)}><Undo2 className="size-4" /> Devolver o cambiar</Button>
                            )}
                            {isOwner && s.returns.length === 0 && (
                              <Button variant="danger" size="sm" loading={voidSale.isPending} onClick={() => onVoid(s.id, s.number)}>Anular venta</Button>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </div>
      <ReturnSheet sale={returning} onClose={() => setReturning(null)} />
    </div>
  )
}

/** Lo que todavía se puede devolver de una venta (vendido menos lo ya devuelto). */
function returnable(s: SaleWithItems) {
  return s.items
    .map((i) => ({ item: i, left: i.qty - s.returns.flatMap((r) => r.items).filter((ri) => ri.sale_item_id === i.id).reduce((t, ri) => t + ri.qty, 0) }))
    .filter((x) => x.left > 0)
}

function ReturnSheet({ sale, onClose }: { sale: SaleWithItems | null; onClose: () => void }) {
  const store = useStore()
  const cart = useCart()
  const navigate = useNavigate()
  const refund = useRefund(store.id)
  const [qty, setQty] = useState<Record<string, number>>({})
  const [mode, setMode] = useState<'exchange' | 'refund'>('exchange')
  const [method, setMethod] = useState<PaymentMethod>('cash')
  const [lastSale, setLastSale] = useState<string | null>(null)

  const rows = sale ? returnable(sale) : []
  if (!sale && lastSale) setLastSale(null)
  if (sale && sale.id !== lastSale) {
    // Al abrir, sugiere devolver todo lo que queda (lo más común: cambio de talla del único par)
    setLastSale(sale.id)
    setQty(Object.fromEntries(rows.map((r) => [r.item.id, rows.length === 1 ? r.left : 0])))
    setMode('exchange')
    setMethod(sale.payment_method)
  }
  const picked = rows.filter((r) => (qty[r.item.id] ?? 0) > 0)
  const amount = picked.reduce((t, r) => t + qty[r.item.id] * r.item.unit_price, 0)
  const pairs = picked.reduce((t, r) => t + qty[r.item.id], 0)

  const submit = async () => {
    if (!sale || !picked.length) return
    const items = picked.map((r) => ({ sale_item_id: r.item.id, qty: qty[r.item.id] }))
    if (mode === 'exchange') {
      if (cart.lines.length && !confirm('Hay una venta en curso. ¿Vaciarla para hacer el cambio?')) return
      cart.clear()
      cart.setExchange({
        sale_id: sale.id,
        sale_number: sale.number,
        credit: amount,
        items: picked.map((r) => ({
          sale_item_id: r.item.id, qty: qty[r.item.id], amount: qty[r.item.id] * r.item.unit_price,
          label: `${displayName(r.item.variant.product)} (${r.item.variant.color_name}, ${r.item.size})`,
        })),
      })
      onClose()
      navigate('/vender')
      return
    }
    try {
      await refund.mutateAsync({ saleId: sale.id, items, method })
      toast.success(`Devolución lista: ${pairs} par(es) de vuelta al inventario. Entrega ${money(amount, store.currency)} (${PAYMENT_LABEL[method]}).`)
      onClose()
    } catch (e) { toast.error(errorMessage(e)) }
  }

  return (
    <Sheet open={!!sale} onClose={onClose} title={sale ? `Venta #${sale.number}: devolver o cambiar` : ''}
      footer={
        <Button className="w-full" disabled={!picked.length} loading={refund.isPending} onClick={submit}>
          {!picked.length ? 'Elige qué se devuelve'
            : mode === 'exchange' ? <><Repeat className="size-4" /> Elegir lo que se lleva ({money(amount, store.currency)} a favor)</>
            : <><Undo2 className="size-4" /> Devolver {money(amount, store.currency)}</>}
        </Button>
      }>
      {sale && (
        <div className="space-y-5">
          <div>
            <p className="font-semibold mb-2">¿Qué trae la clienta?</p>
            <ul className="space-y-2">
              {rows.map((r) => (
                <li key={r.item.id} className="flex items-center justify-between gap-3 rounded-md bg-mist p-3">
                  <span className="min-w-0 text-sm">
                    <span className="block font-semibold truncate">{displayName(r.item.variant.product)}</span>
                    <span className="text-graphite">{r.item.variant.color_name} · talla {r.item.size} · {money(r.item.unit_price, store.currency)}</span>
                  </span>
                  <Stepper value={qty[r.item.id] ?? 0} min={0} max={r.left} onChange={(n) => setQty((q) => ({ ...q, [r.item.id]: n }))} label="Pares a devolver" />
                </li>
              ))}
            </ul>
          </div>
          <div>
            <p className="font-semibold mb-2">¿Qué hacemos?</p>
            <Segmented value={mode} onChange={setMode} options={[{ value: 'exchange', label: 'Cambiar por otro' }, { value: 'refund', label: 'Devolver dinero' }]} />
            <p className="text-sm text-graphite mt-2">
              {mode === 'exchange'
                ? 'Lo devuelto queda como saldo a favor. Luego eliges lo que se lleva: si cuesta más, paga la diferencia; si cuesta menos, le devuelves lo que sobra.'
                : 'Los pares vuelven al inventario y se registra el dinero que entregas, para que cuadre la caja.'}
            </p>
          </div>
          {mode === 'refund' && (
            <fieldset>
              <legend className="font-semibold mb-2">¿Cómo le devuelves el dinero?</legend>
              <div className="grid grid-cols-4 gap-2">
                {(Object.keys(PAYMENT_LABEL) as PaymentMethod[]).map((p) => (
                  <button key={p} type="button" aria-pressed={method === p} onClick={() => setMethod(p)}
                    className={clsx('h-11 rounded-full text-sm font-semibold', method === p ? 'bg-ink text-white' : 'bg-mist text-ink/70')}>
                    {PAYMENT_LABEL[p]}
                  </button>
                ))}
              </div>
            </fieldset>
          )}
        </div>
      )}
    </Sheet>
  )
}

/** Ventas hechas sin internet que todavía no llegan a la base de datos. */
function PendingList({ storeId, currency }: { storeId: string; currency: string }) {
  const qc = useQueryClient()
  const pending = usePendingSales(storeId)
  const isOwner = useIsOwner()
  if (!pending.length) return null
  return (
    <section className="mb-4 card p-4">
      <h2 className="flex items-center gap-2 font-semibold"><CloudOff className="size-5" /> Guardadas en el teléfono</h2>
      <p className="text-sm text-graphite mt-1">Se registran solas cuando hay internet. No borres los datos del navegador mientras haya ventas aquí.</p>
      <ul className="mt-3 divide-y divide-rule">
        {pending.map((p) => (
          <li key={p.client_id} className="py-2.5 text-sm">
            <div className="flex justify-between gap-2">
              <span className="min-w-0">
                <span className="block truncate">{p.lines.map((l) => `${l.name} ${l.size}`).join(', ')}</span>
                <span className="text-graphite">{relativeDay(p.sold_at)} · {PAYMENT_LABEL[p.payment]}</span>
              </span>
              <span className="font-semibold tabular-nums">{money(p.lines.reduce((t, l) => t + l.qty * l.unit_price, 0), currency)}</span>
            </div>
            {p.error && (
              <div className="mt-2 rounded-md bg-signal/10 p-2.5">
                <p className="text-signal font-semibold">No se pudo registrar: {p.error}</p>
                <div className="flex gap-2 mt-2">
                  <Button size="sm" variant="secondary" onClick={() => { retryPending(storeId, p.client_id); syncPending(qc, storeId) }}>Reintentar</Button>
                  {isOwner && <Button size="sm" variant="ghost" onClick={() => { if (confirm('¿Descartar esta venta? No quedará registrada ni descontará inventario.')) discardPending(storeId, p.client_id) }}>Descartar</Button>}
                </div>
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}
