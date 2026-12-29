import { useState } from 'react'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'
import clsx from 'clsx'
import { ArrowLeft, CheckCircle2, TriangleAlert } from 'lucide-react'
import { useStore } from '../lib/session'
import { useCashClosings, useCashPreview, useCloseCash } from '../lib/queries'
import { PAYMENT_LABEL, money } from '../lib/format'
import { errorMessage } from '../lib/supabase'
import type { CashClosing, CashSummary, PaymentMethod } from '../lib/types'
import { Button, Field, Input, PageLoader } from '../components/ui'

const OPENING_KEY = (id: string) => `horma.cash.opening.${id}`
const time = (iso: string) => new Date(iso).toLocaleTimeString('es-SV', { hour: 'numeric', minute: '2-digit' })
const day = (iso: string) => new Date(iso).toLocaleDateString('es-SV', { weekday: 'short', day: 'numeric', month: 'short' })

/** Cierre de caja: lo vendido desde el último cierre, efectivo esperado vs contado. */
export default function Cash() {
  const store = useStore()
  const preview = useCashPreview(store.id)
  const closings = useCashClosings(store.id)
  const close = useCloseCash(store.id)
  // El fondo inicial casi siempre es el mismo: se recuerda en este teléfono
  const [opening, setOpening] = useState(() => { try { return localStorage.getItem(OPENING_KEY(store.id)) ?? '' } catch { return '' } })
  const [counted, setCounted] = useState('')
  const [note, setNote] = useState('')

  if (preview.isLoading) return <PageLoader />
  const s = preview.data
  const openingN = parseFloat(opening || '0') || 0
  const expected = openingN + (s?.cash_net ?? 0)
  const diff = counted === '' ? null : (parseFloat(counted) || 0) - expected

  const submit = async () => {
    if (counted === '') return
    if (diff !== null && Math.abs(diff) >= 0.01 && !note.trim() &&
      !confirm(`La caja ${diff > 0 ? 'tiene de más' : 'tiene de menos'} ${money(Math.abs(diff), store.currency)}. ¿Cerrar igual sin nota?`)) return
    try {
      const c = await close.mutateAsync({ opening: openingN, counted: parseFloat(counted) || 0, note })
      try { localStorage.setItem(OPENING_KEY(store.id), opening) } catch { /* sin almacenamiento */ }
      toast.success(Math.abs(c.difference) < 0.01 ? 'Caja cerrada: cuadra perfecto' : `Caja cerrada con diferencia de ${money(c.difference, store.currency)}`)
      setCounted(''); setNote('')
    } catch (e) { toast.error(errorMessage(e)) }
  }

  return (
    <div className="max-w-2xl mx-auto pb-28">
      <header className="px-5 pt-6 pb-3 flex items-center gap-3">
        <Link to="/ventas" className="grid size-10 place-items-center rounded-full bg-plate shadow-soft" aria-label="Volver a ventas"><ArrowLeft className="size-5" /></Link>
        <div>
          <h1 className="text-2xl font-bold leading-tight">Cierre de caja</h1>
          {s && <p className="text-sm text-graphite">Desde {time(s.from)} de hoy hasta ahora</p>}
        </div>
      </header>

      <div className="px-4 md:px-8 space-y-4">
        {s && <Summary s={s} currency={store.currency} />}

        <section className="card p-5 space-y-4">
          <h2 className="font-bold text-lg">Contar el efectivo</h2>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Fondo inicial" hint="Con lo que abriste">
              <Input type="number" inputMode="decimal" step="0.01" min="0" value={opening} onChange={(e) => setOpening(e.target.value)} placeholder="0.00" />
            </Field>
            <Field label="Efectivo contado" hint="Lo que hay en la gaveta">
              <Input type="number" inputMode="decimal" step="0.01" min="0" value={counted} onChange={(e) => setCounted(e.target.value)} placeholder="0.00" />
            </Field>
          </div>
          <div className="rounded-md bg-mist p-4">
            <div className="flex justify-between text-sm"><span className="text-graphite">Debería haber</span><span className="font-semibold tabular-nums">{money(expected, store.currency)}</span></div>
            {diff !== null && (
              <div className={clsx('mt-2 flex items-center justify-between font-bold', Math.abs(diff) < 0.01 ? 'text-ok' : 'text-signal')}>
                <span className="flex items-center gap-1.5">
                  {Math.abs(diff) < 0.01 ? <><CheckCircle2 className="size-5" /> Cuadra</> : <><TriangleAlert className="size-5" /> {diff > 0 ? 'Sobra' : 'Falta'}</>}
                </span>
                <span className="tabular-nums">{money(Math.abs(diff), store.currency)}</span>
              </div>
            )}
          </div>
          {diff !== null && Math.abs(diff) >= 0.01 && (
            <Field label="Nota" hint="Por ejemplo: se pagó un envío con efectivo de la caja">
              <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="¿Por qué no cuadra?" />
            </Field>
          )}
          <Button size="lg" className="w-full" disabled={counted === ''} loading={close.isPending} onClick={submit}>Cerrar caja</Button>
        </section>

        <History items={closings.data ?? []} currency={store.currency} />
      </div>
    </div>
  )
}

function Summary({ s, currency }: { s: CashSummary; currency: string }) {
  const methods = Array.from(new Set([...Object.keys(s.received), ...Object.keys(s.refunded)])) as PaymentMethod[]
  return (
    <section className="relative overflow-hidden rounded-[28px] bg-ink text-white p-5">
      <span aria-hidden className="absolute -right-8 -top-10 size-36 rounded-full bg-lime/15" />
      <div className="text-white/60 text-sm">Efectivo que entró (neto)</div>
      <div className="display text-5xl tabular-nums mt-1">{money(s.cash_net, currency)}</div>
      <div className="text-white/70 mt-1">
        {s.sales_count} {s.sales_count === 1 ? 'venta' : 'ventas'} · {s.pairs} {s.pairs === 1 ? 'par' : 'pares'}
        {s.returns_count > 0 && ` · ${s.returns_count} ${s.returns_count === 1 ? 'devolución o cambio' : 'devoluciones o cambios'}`}
      </div>
      {methods.length > 0 && (
        <table className="w-full mt-4 pt-4 border-t border-white/15 text-sm">
          <thead><tr className="text-white/50 text-left"><th className="font-normal py-1">Método</th><th className="font-normal text-right">Entró</th><th className="font-normal text-right">Devuelto</th></tr></thead>
          <tbody>
            {methods.map((m) => (
              <tr key={m}>
                <td className="py-1 text-white/80">{PAYMENT_LABEL[m]}</td>
                <td className="text-right tabular-nums">{money(s.received[m] ?? 0, currency)}</td>
                <td className="text-right tabular-nums">{s.refunded[m] ? `−${money(s.refunded[m]!, currency)}` : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {s.credit_used > 0 && <p className="mt-3 text-sm text-white/60">Además, {money(s.credit_used, currency)} se pagaron con saldo de cambios (no es dinero nuevo).</p>}
      {s.voided_count > 0 && <p className="mt-1 text-sm text-white/60">{s.voided_count} {s.voided_count === 1 ? 'venta anulada' : 'ventas anuladas'} (no cuentan).</p>}
    </section>
  )
}

function History({ items, currency }: { items: CashClosing[]; currency: string }) {
  if (!items.length) return null
  return (
    <section className="card p-4">
      <h2 className="font-semibold mb-2">Cierres anteriores</h2>
      <ul className="divide-y divide-rule">
        {items.map((c) => {
          const ok = Math.abs(c.difference) < 0.01
          return (
            <li key={c.id} className="py-2.5 flex items-center gap-3 text-sm">
              <span className="flex-1 min-w-0">
                <span className="block font-medium">{day(c.period_end)} · {time(c.period_start)}–{time(c.period_end)}</span>
                <span className="text-graphite">{c.summary.sales_count} ventas · contado {money(c.counted_cash, currency)}{c.note ? ` · ${c.note}` : ''}</span>
              </span>
              <span className={clsx('font-semibold tabular-nums', ok ? 'text-ok' : 'text-signal')}>
                {ok ? 'Cuadró' : `${c.difference > 0 ? '+' : '−'}${money(Math.abs(c.difference), currency)}`}
              </span>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
