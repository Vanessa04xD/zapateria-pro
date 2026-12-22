import { useMemo, useState } from 'react'
import { toast } from 'sonner'
import clsx from 'clsx'
import { useStore } from '../lib/session'
import { useSales, useVoidSale } from '../lib/queries'
import { PAYMENT_LABEL, displayName, money, relativeDay } from '../lib/format'
import { errorMessage } from '../lib/supabase'
import { PageHeader } from '../components/AppShell'
import { Button, EmptyState, PageLoader } from '../components/ui'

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
  const [open, setOpen] = useState<string | null>(null)

  const stats = useMemo(() => {
    const ok = data.filter((s) => s.status === 'completed')
    const byPay: Record<string, number> = {}
    let pairs = 0
    const models = new Map<string, number>()
    ok.forEach((s) => {
      byPay[s.payment_method] = (byPay[s.payment_method] ?? 0) + Number(s.total)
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
      <PageHeader title="Ventas" />
      <div className="px-4 md:px-8">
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
                        {s.status === 'completed' && <Button variant="danger" size="sm" loading={voidSale.isPending} onClick={() => onVoid(s.id, s.number)}>Anular venta</Button>}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </div>
    </div>
  )
}
