import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'
import clsx from 'clsx'
import { Camera, Check, Repeat, Search, Trash2, X } from 'lucide-react'
import { useStore } from '../lib/session'
import { useCart } from '../lib/cart'
import { useExchange, useInventory } from '../lib/queries'
import { useQueryClient } from '@tanstack/react-query'
import { chargeSale, useOnline } from '../lib/offline'
import { PAYMENT_LABEL, money } from '../lib/format'
import { errorMessage } from '../lib/supabase'
import type { InventoryItem, PaymentMethod, Sale } from '../lib/types'
import { PageHeader } from '../components/AppShell'
import { SizeRuler } from '../components/SizeRuler'
import { Button, ColorDot, Field, Input, Sheet, ShoePhoto, Stepper } from '../components/ui'

export default function Sell() {
  const store = useStore()
  const cart = useCart()
  const qc = useQueryClient()
  const online = useOnline()
  const [charging, setCharging] = useState(false)
  const exchangeSale = useExchange(store.id)
  const ex = cart.exchange
  const [payment, setPayment] = useState<PaymentMethod>('cash')
  const [refundMethod, setRefundMethod] = useState<PaymentMethod>('cash')
  const [customer, setCustomer] = useState('')
  const [received, setReceived] = useState('')
  const [done, setDone] = useState<(Sale & { lines: typeof cart.lines; credit?: number; refund?: number; refundMethod?: PaymentMethod; pending?: boolean }) | null>(null)

  // En un cambio, el saldo a favor se descuenta; si sobra, se le devuelve a la clienta
  const credit = ex?.credit ?? 0
  const due = Math.max(cart.total - credit, 0)
  const refundDue = ex ? Math.max(credit - cart.total, 0) : 0
  const change = payment === 'cash' && received ? parseFloat(received) - due : null
  const missingPrice = cart.lines.some((l) => l.needs_price && !(l.unit_price > 0))

  const charge = async () => {
    try {
      if (ex) {
        const { sale: s, ret } = await exchangeSale.mutateAsync({ exchange: ex, lines: cart.lines, payment, refundMethod })
        setDone({ ...s, lines: cart.lines, credit: s.credit_applied, refund: ret.refund_total, refundMethod })
        cart.setExchange(null)
      } else {
        setCharging(true)
        const s = await chargeSale(qc, { store_id: store.id, lines: cart.lines, payment, customer: customer.trim() || null })
        if (s) {
          qc.invalidateQueries({ queryKey: ['inventory', store.id] })
          qc.invalidateQueries({ queryKey: ['sales', store.id] })
          qc.invalidateQueries({ queryKey: ['variant'] })
          setDone({ ...s, lines: cart.lines })
        } else {
          // Sin internet: queda guardada en el teléfono y se manda sola al volver la señal
          setDone({
            id: 'pendiente', store_id: store.id, number: 0, status: 'completed', payment_method: payment,
            customer_name: customer.trim() || null, total: cart.total, note: null, created_at: new Date().toISOString(),
            voided_at: null, credit_applied: 0, lines: cart.lines, pending: true,
          })
        }
      }
      cart.clear()
      setCustomer('')
      setReceived('')
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setCharging(false)
    }
  }

  const cancelExchange = () => {
    if (!window.confirm('¿Cancelar el cambio? La venta original queda igual.')) return
    cart.setExchange(null)
    cart.clear()
  }

  if (done) return <Receipt sale={done} currency={store.currency} onNew={() => setDone(null)} />

  const chargeLabel = !ex ? `Cobrar ${money(cart.total, store.currency)}`
    : due > 0 ? `Hacer cambio y cobrar ${money(due, store.currency)}`
    : refundDue > 0 ? `Hacer cambio y devolver ${money(refundDue, store.currency)}`
    : "Hacer cambio"

  return (
    <div className="max-w-2xl mx-auto">
      <PageHeader title="Vender" subtitle={cart.count ? `${cart.count} ${cart.count === 1 ? 'par' : 'pares'}` : undefined} />
      <div className="px-4 md:px-8 space-y-5">
        {ex && (
          <section className="rounded-[24px] bg-lavender p-4">
            <div className="flex items-start gap-3">
              <span className="grid size-10 shrink-0 place-items-center rounded-full bg-plate text-cobalt"><Repeat className="size-5" /></span>
              <div className="flex-1 min-w-0">
                <p className="font-bold">Cambio de la venta #{ex.sale_number}</p>
                <p className="text-sm text-ink/70">Devuelve: {ex.items.map((i) => `${i.qty} × ${i.label}`).join(', ')}</p>
                <p className="mt-1 font-semibold">Saldo a favor: {money(credit, store.currency)}</p>
              </div>
              <button onClick={cancelExchange} className="rounded-full bg-plate p-2" aria-label="Cancelar cambio"><X className="size-4" /></button>
            </div>
            <p className="text-sm text-ink/70 mt-2">Agrega lo que se lleva. La venta original y lo devuelto se registran al confirmar.</p>
          </section>
        )}
        <QuickAdd />

        {cart.lines.length === 0 ? (
          <div className="card p-6 text-center">
            <p className="font-semibold">La venta está vacía</p>
            <p className="text-sm text-graphite mt-1 mb-4">Busca el zapato por nombre arriba, o tómale una foto.</p>
            <Link to="/buscar"><Button><Camera className="size-5" /> Buscar por foto</Button></Link>
          </div>
        ) : (
          <>
            <ul className="card divide-y divide-rule">
              {cart.lines.map((l) => (
                <li key={`${l.variant_id}-${l.size}`} className="flex gap-3 p-3">
                  <ShoePhoto path={l.photo_path} alt={l.name} className="size-16 rounded-md shrink-0" />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-semibold truncate">{l.name}</div>
                        <div className="text-sm text-graphite">{l.color_name} · talla <span className="font-bold text-ink">{l.size}</span></div>
                      </div>
                      <button onClick={() => cart.remove(l.variant_id, l.size)} className="p-1.5 text-steel hover:text-signal" aria-label={`Quitar ${l.name} talla ${l.size}`}><Trash2 className="size-4" /></button>
                    </div>
                    <div className="flex items-center justify-between gap-2 mt-2">
                      <Stepper value={l.qty} min={1} max={l.max} onChange={(n) => cart.setQty(l.variant_id, l.size, n)} label="Cantidad" />
                      <label className="flex items-center gap-1 text-sm">
                        <span className="text-graphite">$</span>
                        <input
                          type="number" inputMode="decimal" step="0.01" min="0" value={l.unit_price}
                          onChange={(e) => cart.setPrice(l.variant_id, l.size, parseFloat(e.target.value || '0'))}
                          className={clsx('w-20 h-9 rounded-full px-3 text-right font-semibold tabular-nums focus:bg-plate focus:ring-2 focus:ring-ink/10 focus:outline-none', l.needs_price && !(l.unit_price > 0) ? 'bg-signal/10 ring-2 ring-signal' : 'bg-mist')}
                          aria-label="Precio unitario"
                        />
                      </label>
                    </div>
                  </div>
                </li>
              ))}
            </ul>

            {(!ex || due > 0) && <fieldset>
              <legend className="font-semibold mb-2">{ex ? 'Cómo paga la diferencia' : 'Pago'}</legend>
              <div className="grid grid-cols-4 gap-2">
                {(Object.keys(PAYMENT_LABEL) as PaymentMethod[]).map((p) => (
                  <button key={p} type="button" aria-pressed={payment === p} onClick={() => setPayment(p)}
                    className={clsx('h-11 rounded-full text-sm font-semibold', payment === p ? 'bg-ink text-white' : 'bg-plate shadow-soft text-ink/70')}>
                    {PAYMENT_LABEL[p]}
                  </button>
                ))}
              </div>
            </fieldset>}

            {ex && refundDue > 0 && (
              <fieldset>
                <legend className="font-semibold mb-2">Cómo le devuelves {money(refundDue, store.currency)}</legend>
                <div className="grid grid-cols-4 gap-2">
                  {(Object.keys(PAYMENT_LABEL) as PaymentMethod[]).map((p) => (
                    <button key={p} type="button" aria-pressed={refundMethod === p} onClick={() => setRefundMethod(p)}
                      className={clsx('h-11 rounded-full text-sm font-semibold', refundMethod === p ? 'bg-ink text-white' : 'bg-plate shadow-soft text-ink/70')}>
                      {PAYMENT_LABEL[p]}
                    </button>
                  ))}
                </div>
              </fieldset>
            )}

            {(!ex || due > 0) && <div className="grid grid-cols-2 gap-3">
              {payment === 'cash' && (
                <Field label="Recibido" hint={change !== null && !Number.isNaN(change) ? (change >= 0 ? `Vuelto: ${money(change, store.currency)}` : `Faltan ${money(-change, store.currency)}`) : undefined}>
                  <Input type="number" inputMode="decimal" step="0.01" min="0" value={received} onChange={(e) => setReceived(e.target.value)} placeholder="0.00" />
                </Field>
              )}
              {!ex && <Field label="Cliente" className={payment === 'cash' ? '' : 'col-span-2'}>
                <Input value={customer} onChange={(e) => setCustomer(e.target.value)} placeholder="Opcional" />
              </Field>}
            </div>}

            <div className="sticky bottom-24 md:bottom-4 card p-4">
              {ex && (
                <dl className="text-sm space-y-0.5 mb-2">
                  <div className="flex justify-between"><dt className="text-graphite">Lo que se lleva</dt><dd className="tabular-nums">{money(cart.total, store.currency)}</dd></div>
                  <div className="flex justify-between"><dt className="text-graphite">Saldo a favor</dt><dd className="tabular-nums">−{money(Math.min(credit, cart.total), store.currency)}</dd></div>
                </dl>
              )}
              <div className="flex items-baseline justify-between mb-2">
                <span className="text-graphite">{ex ? (refundDue > 0 ? 'Le devuelves' : 'Paga') : 'Total'}</span>
                <span className="display text-4xl tabular-nums">{money(ex ? (refundDue > 0 ? refundDue : due) : cart.total, store.currency)}</span>
              </div>
              {missingPrice && <p className="text-sm text-signal font-semibold mb-2">Hay zapatos sin precio: escríbelo en el recuadro rojo.</p>}
              {!online && !ex && <p className="text-sm text-graphite mb-2">Sin internet: la venta se guarda en el teléfono y se registra sola cuando vuelva la señal.</p>}
              {!online && ex && <p className="text-sm text-signal font-semibold mb-2">Los cambios necesitan internet. Conéctate para terminarlo.</p>}
              <Button size="lg" className="w-full" loading={charging || exchangeSale.isPending} disabled={missingPrice || (!!ex && !online)} onClick={charge}>{chargeLabel}</Button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}

function QuickAdd() {
  const store = useStore()
  const cart = useCart()
  const { data = [] } = useInventory(store.id)
  const [q, setQ] = useState('')
  const [pick, setPick] = useState<InventoryItem | null>(null)
  const [size, setSize] = useState<string | null>(null)

  const results = useMemo(() => {
    const n = q.trim().toLowerCase()
    if (n.length < 2) return []
    return data.filter((i) => i.active && i.total_qty > 0 && `${i.name} ${i.brand ?? ''} ${i.color_name}`.toLowerCase().includes(n)).slice(0, 6)
  }, [q, data])

  const add = () => {
    if (!pick || !size) return
    cart.add({ variant_id: pick.variant_id, size, qty: 1, unit_price: pick.price ?? 0, needs_price: pick.price == null, name: pick.name, color_name: pick.color_name, photo_path: pick.photo_path, max: pick.sizes[size] })
    setPick(null); setSize(null); setQ('')
  }

  return (
    <div className="relative">
      <label className="relative block">
        <Search className="absolute left-4 top-1/2 -translate-y-1/2 size-5 text-graphite" aria-hidden />
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Agregar por nombre, marca o color"
          className="w-full h-12 rounded-full bg-plate shadow-soft pl-11 pr-4 font-medium placeholder:font-normal placeholder:text-steel focus:outline-none focus:ring-2 focus:ring-ink/10" aria-label="Agregar producto a la venta" />
      </label>
      {results.length > 0 && (
        <ul className="absolute z-20 inset-x-0 mt-1 card shadow-lg divide-y divide-rule">
          {results.map((i) => (
            <li key={i.variant_id}>
              <button onClick={() => { setPick(i); setSize(null) }} className="flex w-full items-center gap-3 p-2 text-left hover:bg-metal">
                <ShoePhoto path={i.photo_path} alt="" className="size-11 rounded shrink-0" />
                <span className="flex-1 min-w-0">
                  <span className="block font-medium truncate">{i.name}</span>
                  <span className="flex items-center gap-1 text-sm text-graphite"><ColorDot hex={i.color_hex} className="size-3" />{i.color_name}</span>
                </span>
                <span className="text-sm font-semibold tabular-nums">{money(i.price, store.currency)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <Sheet open={!!pick} onClose={() => setPick(null)} title={pick ? `${pick.name} · ${pick.color_name}` : ''}
        footer={<Button className="w-full" disabled={!size} onClick={add}>{size ? `Agregar talla ${size}` : 'Elige la talla'}</Button>}>
        {pick && <SizeRuler stock={pick.sizes} selected={size} onSelect={setSize} />}
      </Sheet>
    </div>
  )
}

function Receipt({ sale, currency, onNew }: { sale: Sale & { lines: { name: string; color_name: string; size: string; qty: number; unit_price: number }[]; credit?: number; refund?: number; refundMethod?: PaymentMethod; pending?: boolean }; currency: string; onNew: () => void }) {
  const store = useStore()
  const credit = Number(sale.credit ?? 0), refund = Number(sale.refund ?? 0)
  const paid = Number(sale.total) - credit
  const text = [
    `*${store.name}* — ${credit ? 'Cambio' : 'Venta'}${sale.pending ? '' : ` #${sale.number}`}`,
    ...sale.lines.map((l) => `${l.qty} × ${l.name} (${l.color_name}, talla ${l.size}) — ${money(l.qty * l.unit_price, currency)}`),
    `Total: ${money(sale.total, currency)}`,
    ...(credit ? [`Saldo del cambio: −${money(credit, currency)}`] : []),
    ...(paid > 0 ? [`Pagado: ${money(paid, currency)} · ${PAYMENT_LABEL[sale.payment_method]}`] : []),
    ...(refund > 0 ? [`Devuelto: ${money(refund, currency)} · ${PAYMENT_LABEL[sale.refundMethod ?? 'cash']}`] : []),
    '¡Gracias por tu compra!',
  ].join('\n')

  return (
    <div className="max-w-md mx-auto px-4 py-10">
      <div className="rounded-lg card overflow-hidden">
        <div className="bg-ink text-white p-6 text-center">
          <span className="mx-auto grid size-14 place-items-center rounded-full bg-lime text-ink"><Check className="size-7" /></span>
          <h1 className="text-2xl font-bold mt-3">{credit ? 'Cambio listo' : sale.pending ? 'Venta guardada' : `Venta #${sale.number}`}</h1>
          {sale.pending && <p className="text-white/80 text-sm mt-1">Sin internet. Se registra sola cuando vuelva la señal.</p>}
          <p className="text-white/70">{PAYMENT_LABEL[sale.payment_method]}{sale.customer_name ? ` · ${sale.customer_name}` : ''}</p>
        </div>
        <ul className="divide-y divide-rule px-5">
          {sale.lines.map((l, i) => (
            <li key={i} className="flex justify-between gap-3 py-3 text-sm">
              <span>{l.qty} × {l.name} <span className="text-graphite">({l.color_name}, {l.size})</span></span>
              <span className="tabular-nums font-medium">{money(l.qty * l.unit_price, currency)}</span>
            </li>
          ))}
        </ul>
        <div className="flex justify-between items-baseline px-5 py-4 border-t border-dashed border-rule">
          <span className="text-graphite">Total</span>
          <span className="display text-3xl tabular-nums">{money(sale.total, currency)}</span>
        </div>
        {(credit > 0 || refund > 0) && (
          <dl className="px-5 pb-4 text-sm space-y-1">
            {credit > 0 && <div className="flex justify-between"><dt className="text-graphite">Saldo del cambio</dt><dd className="tabular-nums">−{money(credit, currency)}</dd></div>}
            {paid > 0 && <div className="flex justify-between font-semibold"><dt>Pagó ({PAYMENT_LABEL[sale.payment_method]})</dt><dd className="tabular-nums">{money(paid, currency)}</dd></div>}
            {refund > 0 && <div className="flex justify-between font-semibold text-signal"><dt>Devolver ({PAYMENT_LABEL[sale.refundMethod ?? 'cash']})</dt><dd className="tabular-nums">{money(refund, currency)}</dd></div>}
          </dl>
        )}
      </div>
      <div className="grid gap-2 mt-4">
        <Button size="lg" onClick={onNew}>Nueva venta</Button>
        <a href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer">
          <Button variant="secondary" className="w-full">Enviar comprobante por WhatsApp</Button>
        </a>
      </div>
    </div>
  )
}
