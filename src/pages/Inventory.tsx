import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import clsx from 'clsx'
import { Plus, Search, SlidersHorizontal, X } from 'lucide-react'
import { useStore } from '../lib/session'
import { useInventory } from '../lib/queries'
import { money, sortSizes } from '../lib/format'
import type { InventoryItem } from '../lib/types'
import { PageHeader } from '../components/AppShell'
import { Button, ColorDot, EmptyState, PageLoader, Sheet, ShoePhoto } from '../components/ui'
import { SizeStrip } from '../components/SizeRuler'

type StockFilter = 'all' | 'available' | 'low' | 'out'

export default function Inventory() {
  const store = useStore()
  const { data = [], isLoading } = useInventory(store.id)
  const [params, setParams] = useSearchParams()
  const [filtersOpen, setFiltersOpen] = useState(false)

  const q = params.get('q') ?? ''
  const color = params.get('color')
  const size = params.get('talla')
  const category = params.get('cat')
  const gender = params.get('gen')
  const stockF = (params.get('stock') as StockFilter) ?? 'all'

  const set = (k: string, v: string | null) => {
    const p = new URLSearchParams(params)
    if (v) p.set(k, v); else p.delete(k)
    setParams(p, { replace: true })
  }

  const options = useMemo(() => {
    const colors = new Map<string, string | null>()
    const sizes = new Set<string>()
    const cats = new Set<string>()
    const gens = new Set<string>()
    data.forEach((i) => {
      colors.set(i.color_name, i.color_hex)
      Object.entries(i.sizes).forEach(([s, n]) => n > 0 && sizes.add(s))
      if (i.category) cats.add(i.category)
      if (i.gender) gens.add(i.gender)
    })
    return {
      colors: [...colors].sort((a, b) => a[0].localeCompare(b[0])),
      sizes: sortSizes([...sizes]),
      cats: [...cats].sort(),
      gens: [...gens].sort(),
    }
  }, [data])

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase()
    return data.filter((i) => {
      if (!i.active) return false
      if (needle && !`${i.name} ${i.brand ?? ''} ${i.color_name} ${i.category ?? ''}`.toLowerCase().includes(needle)) return false
      if (color && i.color_name !== color) return false
      if (size && !((i.sizes[size] ?? 0) > 0)) return false
      if (category && i.category !== category) return false
      if (gender && i.gender !== gender) return false
      if (stockF === 'available' && i.total_qty <= 0) return false
      if (stockF === 'out' && i.total_qty > 0) return false
      if (stockF === 'low' && !Object.values(i.sizes).some((n) => n === 1)) return false
      return true
    })
  }, [data, q, color, size, category, gender, stockF])

  const totals = useMemo(() => ({
    pairs: data.reduce((t, i) => t + Math.max(0, i.total_qty), 0),
    models: new Set(data.map((i) => i.product_id)).size,
    low: data.filter((i) => Object.values(i.sizes).some((n) => n === 1)).length,
  }), [data])

  const activeFilters = [color, size, category, gender, stockF !== 'all' ? stockF : null].filter(Boolean).length

  if (isLoading) return <PageLoader />

  return (
    <>
      <PageHeader
        title="Inventario"
        subtitle={data.length ? `${totals.pairs} pares · ${totals.models} modelos` : undefined}
        actions={<Link to="/inventario/nuevo"><Button><Plus className="size-5" /> <span>Nuevo</span></Button></Link>}
      />

      {data.length === 0 ? (
        <EmptyState
          title="Registra tu primer zapato"
          body="Toma una foto, elige el color y anota cuántos pares hay de cada talla. Con eso ya puedes buscarlo por foto y venderlo."
          action={<Link to="/inventario/nuevo"><Button size="lg"><Plus className="size-5" /> Registrar zapato</Button></Link>}
        />
      ) : (
        <div className="px-4 md:px-8">
          {/* Búsqueda + filtros */}
          <div className="sticky top-0 z-20 -mx-4 md:-mx-8 px-4 md:px-8 py-2 bg-metal/95 backdrop-blur">
            <div className="flex gap-2">
              <label className="relative flex-1">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-5 text-steel" aria-hidden />
                <input
                  type="search"
                  value={q}
                  onChange={(e) => set('q', e.target.value || null)}
                  placeholder="Modelo, marca o color"
                  className="w-full h-11 rounded-md border border-rule bg-plate pl-10 pr-3 focus:border-ink focus:outline-none"
                  aria-label="Buscar en inventario"
                />
              </label>
              <Button variant="secondary" onClick={() => setFiltersOpen(true)} aria-label="Filtros" className="relative">
                <SlidersHorizontal className="size-5" />
                <span className="hidden sm:inline">Filtros</span>
                {activeFilters > 0 && <span className="absolute -top-1.5 -right-1.5 rounded-full bg-cobalt text-white text-xs min-w-5 h-5 grid place-items-center">{activeFilters}</span>}
              </Button>
            </div>

            {/* Tallas: filtro rápido en forma de regla */}
            {options.sizes.length > 0 && (
              <div className="mt-2 -mx-4 md:mx-0 overflow-x-auto">
                <div className="flex min-w-max px-4 md:px-0">
                  {options.sizes.map((s) => (
                    <button
                      key={s}
                      onClick={() => set('talla', size === s ? null : s)}
                      aria-pressed={size === s}
                      className={clsx(
                        'relative w-11 border-t-2 pt-2 pb-1 text-sm wide font-semibold',
                        size === s ? 'border-cobalt bg-cobalt text-white' : 'border-ink hover:bg-ink/5',
                      )}
                    >
                      <span aria-hidden className={clsx('absolute left-0 top-0 h-2 w-px', size === s ? 'bg-white' : 'bg-ink')} />
                      {s}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {activeFilters > 0 && (
              <div className="flex flex-wrap gap-2 mt-2">
                {color && <Chip onClear={() => set('color', null)}>{color}</Chip>}
                {size && <Chip onClear={() => set('talla', null)}>Talla {size}</Chip>}
                {category && <Chip onClear={() => set('cat', null)}>{category}</Chip>}
                {gender && <Chip onClear={() => set('gen', null)}>{gender}</Chip>}
                {stockF !== 'all' && <Chip onClear={() => set('stock', null)}>{STOCK_LABEL[stockF]}</Chip>}
              </div>
            )}
          </div>

          {totals.low > 0 && stockF === 'all' && !activeFilters && (
            <button onClick={() => set('stock', 'low')} className="mt-2 w-full text-left rounded-md border border-signal/30 bg-signal/5 px-4 py-3 text-sm">
              <span className="font-semibold text-signal">{totals.low} {totals.low === 1 ? 'zapato tiene' : 'zapatos tienen'} tallas con un solo par.</span>{' '}
              <span className="text-graphite">Ver cuáles</span>
            </button>
          )}

          <p className="text-sm text-graphite mt-3 mb-2" aria-live="polite">{filtered.length} {filtered.length === 1 ? 'resultado' : 'resultados'}</p>

          <ul className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3">
            {filtered.map((i) => <InventoryCard key={i.variant_id} item={i} currency={store.currency} />)}
          </ul>

          {filtered.length === 0 && (
            <EmptyState title="Nada con esos filtros" body="Quita algún filtro o busca con otras palabras." />
          )}
        </div>
      )}

      <Sheet
        open={filtersOpen}
        onClose={() => setFiltersOpen(false)}
        title="Filtros"
        footer={
          <div className="flex gap-2">
            <Button variant="secondary" className="flex-1" onClick={() => { setParams(q ? { q } : {}, { replace: true }) }}>Limpiar</Button>
            <Button className="flex-1" onClick={() => setFiltersOpen(false)}>Ver {filtered.length}</Button>
          </div>
        }
      >
        <div className="space-y-6">
          <FilterGroup title="Existencias">
            {(['all', 'available', 'low', 'out'] as StockFilter[]).map((s) => (
              <Option key={s} active={stockF === s} onClick={() => set('stock', s === 'all' ? null : s)}>{STOCK_LABEL[s]}</Option>
            ))}
          </FilterGroup>
          {options.colors.length > 0 && (
            <FilterGroup title="Color">
              {options.colors.map(([name, hex]) => (
                <Option key={name} active={color === name} onClick={() => set('color', color === name ? null : name)}>
                  <ColorDot hex={hex} /> {name}
                </Option>
              ))}
            </FilterGroup>
          )}
          {options.cats.length > 0 && (
            <FilterGroup title="Tipo">
              {options.cats.map((c) => <Option key={c} active={category === c} onClick={() => set('cat', category === c ? null : c)}>{c}</Option>)}
            </FilterGroup>
          )}
          {options.gens.length > 0 && (
            <FilterGroup title="Para">
              {options.gens.map((g) => <Option key={g} active={gender === g} onClick={() => set('gen', gender === g ? null : g)}>{g}</Option>)}
            </FilterGroup>
          )}
        </div>
      </Sheet>
    </>
  )
}

const STOCK_LABEL: Record<StockFilter, string> = { all: 'Todos', available: 'Con existencias', low: 'Último par en alguna talla', out: 'Agotados' }

function InventoryCard({ item, currency }: { item: InventoryItem; currency: string }) {
  return (
    <li>
      <Link to={`/inventario/${item.variant_id}`} className="group block rounded-md bg-plate border border-rule overflow-hidden hover:border-graphite focus-visible:border-ink">
        <ShoePhoto path={item.photo_path} alt={`${item.name} ${item.color_name}`} className="aspect-square" />
        <div className="p-3">
          <h3 className="font-semibold leading-tight line-clamp-2">{item.name}</h3>
          <div className="flex items-center gap-1.5 text-sm text-graphite mt-0.5">
            <ColorDot hex={item.color_hex} className="size-3" />
            <span className="truncate">{item.color_name}{item.brand ? ` · ${item.brand}` : ''}</span>
          </div>
          <div className="mt-1.5 font-semibold tabular-nums">{money(item.price, currency)}</div>
          <div className="mt-2"><SizeStrip stock={item.sizes} /></div>
        </div>
      </Link>
    </li>
  )
}

function Chip({ children, onClear }: { children: React.ReactNode; onClear: () => void }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-ink text-white text-sm pl-3 pr-1 h-8">
      {children}
      <button onClick={onClear} className="p-1 rounded-full hover:bg-white/15" aria-label={`Quitar ${children}`}><X className="size-3.5" /></button>
    </span>
  )
}

function FilterGroup({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <fieldset>
      <legend className="font-semibold mb-2">{title}</legend>
      <div className="flex flex-wrap gap-2">{children}</div>
    </fieldset>
  )
}

function Option({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={clsx('inline-flex items-center gap-2 rounded-md border h-10 px-3 text-sm', active ? 'border-cobalt bg-cobalt text-white' : 'border-rule bg-plate hover:border-graphite')}
    >
      {children}
    </button>
  )
}
