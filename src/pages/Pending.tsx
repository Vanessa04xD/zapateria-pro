import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'
import clsx from 'clsx'
import { ArrowLeft, ChevronRight } from 'lucide-react'
import { useStore } from '../lib/session'
import { useInventory, useUpdateProduct } from '../lib/queries'
import { codeLabel } from '../lib/format'
import { errorMessage } from '../lib/supabase'
import type { InventoryItem } from '../lib/types'
import { Button, ColorDot, EmptyState, PageLoader, Pill, Segmented, ShoePhoto } from '../components/ui'

type Issue = 'price' | 'photo' | 'stock' | 'brand'
const ISSUE_LABEL: Record<Issue, string> = { price: 'Sin precio', photo: 'Sin foto', stock: 'Sin pares', brand: 'Sin marca' }

function issuesOf(i: InventoryItem): Issue[] {
  const out: Issue[] = []
  if (i.price == null) out.push('price')
  if (!i.photo_path) out.push('photo')
  if (i.total_qty <= 0 && Object.keys(i.sizes).length === 0) out.push('stock')
  if (!i.brand) out.push('brand')
  return out
}

/** Zapatos a los que les falta algún dato. El precio se puede poner aquí mismo. */
export default function Pending() {
  const store = useStore()
  const { data = [], isLoading } = useInventory(store.id)
  const [filter, setFilter] = useState<'all' | Issue>('price')

  const rows = useMemo(() => data
    .filter((i) => i.active)
    .map((i) => ({ item: i, issues: issuesOf(i) }))
    .filter((r) => r.issues.length && (filter === 'all' ? r.issues.some((x) => x !== 'brand') : r.issues.includes(filter))),
  [data, filter])

  const counts = useMemo(() => {
    const c: Record<Issue, number> = { price: 0, photo: 0, stock: 0, brand: 0 }
    data.filter((i) => i.active).forEach((i) => issuesOf(i).forEach((x) => c[x]++))
    return c
  }, [data])

  if (isLoading) return <PageLoader />

  return (
    <div className="max-w-2xl mx-auto">
      <header className="px-5 pt-5 pb-3 flex items-center gap-2">
        <Link to="/inventario" className="grid size-10 place-items-center rounded-full bg-plate shadow-soft" aria-label="Volver al inventario"><ArrowLeft className="size-5" /></Link>
        <div>
          <h1 className="text-2xl font-bold leading-tight">Pendientes</h1>
          <p className="text-sm text-graphite">Zapatos a los que les falta algún dato</p>
        </div>
      </header>

      <div className="px-5 overflow-x-auto">
        <Segmented
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'price', label: `Precio (${counts.price})` },
            { value: 'photo', label: `Foto (${counts.photo})` },
            { value: 'stock', label: `Pares (${counts.stock})` },
            { value: 'brand', label: `Marca (${counts.brand})` },
          ]}
        />
      </div>

      <div className="px-5 mt-4">
        {rows.length === 0 ? (
          <EmptyState title="Nada pendiente aquí" body="Todos los zapatos tienen este dato completo." />
        ) : (
          <ul className="space-y-2.5">
            {rows.map(({ item, issues }) => <PendingRow key={item.variant_id} item={item} issues={issues} storeId={store.id} />)}
          </ul>
        )}
      </div>
    </div>
  )
}

function PendingRow({ item, issues, storeId }: { item: InventoryItem; issues: Issue[]; storeId: string }) {
  const update = useUpdateProduct(storeId)
  const [price, setPrice] = useState('')

  const savePrice = async () => {
    const n = parseFloat(price)
    if (Number.isNaN(n) || n < 0) return toast.error('Escribe un precio válido')
    try {
      await update.mutateAsync({ id: item.product_id, patch: { price: n } })
      toast.success(`Precio guardado para ${codeLabel(item.code)}`)
    } catch (e) { toast.error(errorMessage(e)) }
  }

  return (
    <li className="card p-3">
      <Link to={`/inventario/${item.variant_id}`} className="flex gap-3 items-center">
        <ShoePhoto path={item.photo_path} alt={item.name} className="size-16 rounded-md shrink-0" />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span className="text-xs font-bold text-graphite">{codeLabel(item.code)}</span>
            <span className="text-xs text-graphite flex items-center gap-1"><ColorDot hex={item.color_hex} className="size-2.5" />{item.color_name}</span>
          </div>
          <p className="font-bold leading-tight truncate">{item.name}</p>
          <div className="flex flex-wrap gap-1 mt-1">
            {issues.map((x) => <Pill key={x} tone={x === 'brand' ? 'mist' : 'signal'}>{ISSUE_LABEL[x]}</Pill>)}
          </div>
        </div>
        <ChevronRight className="size-5 text-steel shrink-0" />
      </Link>
      {issues.includes('price') && (
        <div className="flex gap-2 mt-3">
          <div className="relative flex-1">
            <span className="absolute left-4 top-1/2 -translate-y-1/2 font-semibold text-graphite">$</span>
            <input
              type="number" inputMode="decimal" step="0.01" min="0" value={price}
              onChange={(e) => setPrice(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') savePrice() }}
              placeholder="Precio del modelo"
              aria-label={`Precio de ${item.name}`}
              className={clsx('w-full h-11 rounded-full bg-mist pl-8 pr-4 font-semibold tabular-nums placeholder:font-normal placeholder:text-steel focus:outline-none focus:bg-plate focus:ring-2 focus:ring-ink/10')}
            />
          </div>
          <Button size="sm" className="h-11 px-5" disabled={!price} loading={update.isPending} onClick={savePrice}>Guardar</Button>
        </div>
      )}
    </li>
  )
}
