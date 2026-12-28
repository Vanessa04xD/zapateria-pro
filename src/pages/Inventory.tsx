import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import clsx from 'clsx'
import { ArrowUpRight, Plus, Search, SlidersHorizontal, X, Zap } from 'lucide-react'
import { useStore } from '../lib/session'
import { useAiReviewQueue, useInventory } from '../lib/queries'
import { codeLabel, money, sortSizes } from '../lib/format'
import type { InventoryItem } from '../lib/types'
import { PageHeader } from '../components/AppShell'
import { Button, ColorDot, EmptyState, PageLoader, RoundIcon, Sheet, ShoePhoto } from '../components/ui'
import { SizeStrip } from '../components/SizeRuler'

type StockFilter = 'all' | 'available' | 'low' | 'out'

export default function Inventory() {
  const store = useStore()
  const { data = [], isLoading } = useInventory(store.id)
  const aiQueue = useAiReviewQueue(store.id)
  const aiToReview = (aiQueue.data ?? []).filter((p) => p.ai_status === 'review' || p.ai_status === 'failed' || p.ai_status === 'exhausted').length
  const aiGenerating = (aiQueue.data ?? []).filter((p) => p.ai_status === 'generating').length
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
      if (needle && !`${i.name} ${i.brand ?? ''} ${i.color_name} ${i.category ?? ''} ${codeLabel(i.code)} ${i.code}`.toLowerCase().includes(needle)) return false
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
    low: data.filter((i) => i.active && Object.values(i.sizes).some((n) => n === 1)).length,
    out: data.filter((i) => i.active && i.total_qty <= 0).length,
    pending: data.filter((i) => i.active && (i.price == null || !i.photo_path || (i.total_qty <= 0 && Object.keys(i.sizes).length === 0))).length,
  }), [data])

  const activeFilters = [color, category, gender].filter(Boolean).length

  if (isLoading) return <PageLoader />

  return (
    <>
      <PageHeader
        title="Inventario"
        subtitle={store.name}
        actions={<>
          <Link to="/inventario/carga" aria-label="Carga rápida"><Button variant="accent" className="px-3.5 sm:px-5"><Zap className="size-5" /> <span className="hidden sm:inline">Carga rápida</span></Button></Link>
          <Link to="/inventario/nuevo" aria-label="Registrar zapato con varios colores"><Button className="px-3.5 sm:px-5"><Plus className="size-5" /> <span className="hidden sm:inline">Nuevo</span></Button></Link>
        </>}
      />

      {data.length === 0 ? (
        <EmptyState
          title="Registra tu primer zapato"
          body="Toma una foto, elige el color y anota cuántos pares hay de cada talla. Con eso ya puedes buscarlo por foto y venderlo."
          action={<div className="flex flex-col gap-2 items-center">
            <Link to="/inventario/carga"><Button size="lg" variant="accent"><Zap className="size-5" /> Empezar carga rápida</Button></Link>
            <Link to="/inventario/nuevo" className="text-sm font-semibold text-graphite">o registrar uno con varios colores</Link>
          </div>}
        />
      ) : (
        <div className="px-5 md:px-8">
          {/* Resumen */}
          <section className="grid grid-cols-2 gap-3 mb-5" aria-label="Resumen">
            <div className="col-span-2 sm:col-span-1 relative overflow-hidden rounded-lg bg-cobalt p-5 text-white">
              <span aria-hidden className="absolute -right-10 -top-14 size-44 rounded-full bg-white/10" />
              <span aria-hidden className="absolute right-12 -bottom-16 size-32 rounded-full bg-white/10" />
              <p className="relative text-white/75 font-medium">Pares en inventario</p>
              <p className="relative display text-5xl mt-3">{totals.pairs}</p>
              <p className="relative text-white/75 text-sm mt-1">{totals.models} {totals.models === 1 ? 'modelo' : 'modelos'} · {data.length} {data.length === 1 ? 'color' : 'colores'}</p>
            </div>
            <button
              onClick={() => set('stock', stockF === 'low' ? null : 'low')}
              aria-pressed={stockF === 'low'}
              className={clsx('relative rounded-lg p-4 text-left transition-colors', stockF === 'low' ? 'bg-ink text-white' : 'bg-lavender')}
            >
              <RoundIcon tone={stockF === 'low' ? 'lime' : 'white'} className="absolute right-3 top-3"><ArrowUpRight className="size-4" /></RoundIcon>
              <p className={clsx('text-sm font-medium', stockF === 'low' ? 'text-white/70' : 'text-ink/60')}>Último par</p>
              <p className="display text-4xl mt-5">{totals.low}</p>
              <p className={clsx('text-xs mt-1', stockF === 'low' ? 'text-white/70' : 'text-ink/60')}>zapatos por reponer</p>
            </button>
            <button
              onClick={() => set('stock', stockF === 'out' ? null : 'out')}
              aria-pressed={stockF === 'out'}
              className={clsx('relative rounded-lg p-4 text-left shadow-soft transition-colors sm:hidden', stockF === 'out' ? 'bg-ink text-white' : 'bg-plate')}
            >
              <RoundIcon className="absolute right-3 top-3"><ArrowUpRight className="size-4" /></RoundIcon>
              <p className={clsx('text-sm font-medium', stockF === 'out' ? 'text-white/70' : 'text-graphite')}>Agotados</p>
              <p className="display text-4xl mt-5">{totals.out}</p>
              <p className={clsx('text-xs mt-1', stockF === 'out' ? 'text-white/70' : 'text-graphite')}>sin ninguna talla</p>
            </button>
          </section>

          <Link to="/inventario/carga" className="mb-3 flex items-center gap-3 rounded-lg bg-lime p-4">
            <span className="grid size-11 place-items-center rounded-full bg-ink text-lime"><Zap className="size-5" /></span>
            <span className="flex-1">
              <span className="block font-bold">Carga rápida</span>
              <span className="block text-sm text-ink/70">Registra zapatos uno tras otro, contando con toques</span>
            </span>
            <RoundIcon tone="ink"><ArrowUpRight className="size-4" /></RoundIcon>
          </Link>

          {totals.pending > 0 && (
            <Link to="/inventario/pendientes" className="mb-5 flex items-center gap-3 card p-4">
              <span className="grid size-11 place-items-center rounded-full bg-signal/10 text-signal font-bold tabular-nums">{totals.pending}</span>
              <span className="flex-1">
                <span className="block font-bold">Pendientes de completar</span>
                <span className="block text-sm text-graphite">Zapatos sin precio, sin foto o sin pares</span>
              </span>
              <RoundIcon tone="ink"><ArrowUpRight className="size-4" /></RoundIcon>
            </Link>
          )}

          {(aiToReview > 0 || aiGenerating > 0) && (
            <Link to="/inventario/fotos" className="mb-5 flex items-center gap-3 card p-4">
              <span className="grid size-11 place-items-center rounded-full bg-lavender text-cobalt font-bold tabular-nums">{aiToReview || aiGenerating}</span>
              <span className="flex-1">
                <span className="block font-bold">{aiToReview ? 'Fotos de catálogo por revisar' : 'Generando fotos con IA'}</span>
                <span className="block text-sm text-graphite">{aiToReview ? 'Aprueba la foto hecha con IA, pide otra o sube la tuya' : `${aiGenerating} en proceso`}</span>
              </span>
              <RoundIcon tone="ink"><ArrowUpRight className="size-4" /></RoundIcon>
            </Link>
          )}

          {/* Búsqueda + filtros */}
          <div className="sticky top-0 z-20 -mx-5 md:-mx-8 px-5 md:px-8 py-2 bg-metal/90 backdrop-blur-md">
            <div className="flex gap-2">
              <label className="relative flex-1">
                <Search className="absolute left-4 top-1/2 -translate-y-1/2 size-5 text-graphite" aria-hidden />
                <input
                  type="search"
                  value={q}
                  onChange={(e) => set('q', e.target.value || null)}
                  placeholder="Buscar tipo, marca, color o #código"
                  className="w-full h-12 rounded-full bg-plate shadow-soft pl-11 pr-4 font-medium placeholder:font-normal placeholder:text-steel focus:outline-none focus:ring-2 focus:ring-ink/10"
                  aria-label="Buscar en inventario"
                />
              </label>
              <button onClick={() => setFiltersOpen(true)} aria-label="Filtros" className="relative grid size-12 place-items-center rounded-full bg-ink text-white">
                <SlidersHorizontal className="size-5" />
                {activeFilters > 0 && <span className="absolute -top-1 -right-1 grid min-w-5 h-5 place-items-center rounded-full bg-lime px-1 text-xs font-bold text-ink ring-2 ring-metal">{activeFilters}</span>}
              </button>
            </div>

            {/* Tallas: filtro rápido */}
            {options.sizes.length > 0 && (
              <div className="mt-2.5 -mx-5 md:mx-0 overflow-x-auto">
                <div className="flex gap-1.5 min-w-max px-5 md:px-0">
                  <button onClick={() => set('talla', null)} aria-pressed={!size}
                    className={clsx('h-9 px-4 rounded-full text-sm font-semibold', !size ? 'bg-lime text-ink' : 'bg-plate text-graphite shadow-soft')}>
                    Todas
                  </button>
                  {options.sizes.map((s) => (
                    <button key={s} onClick={() => set('talla', size === s ? null : s)} aria-pressed={size === s}
                      className={clsx('h-9 min-w-11 px-3 rounded-full text-sm font-bold tabular-nums', size === s ? 'bg-lime text-ink' : 'bg-plate text-ink/70 shadow-soft')}>
                      {s}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {(color || category || gender) && (
              <div className="flex flex-wrap gap-2 mt-2.5">
                {color && <Chip onClear={() => set('color', null)}>{color}</Chip>}
                {category && <Chip onClear={() => set('cat', null)}>{category}</Chip>}
                {gender && <Chip onClear={() => set('gen', null)}>{gender}</Chip>}
              </div>
            )}
          </div>

          <div className="flex items-baseline justify-between mt-4 mb-3">
            <h2 className="text-lg font-bold">{stockF === 'all' ? 'Todos los zapatos' : STOCK_LABEL[stockF]}</h2>
            <span className="text-sm text-graphite" aria-live="polite">{filtered.length} {filtered.length === 1 ? 'resultado' : 'resultados'}</span>
          </div>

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
      <Link to={`/inventario/${item.variant_id}`} className="group block card p-2 transition-transform active:scale-[0.98]">
        <div className="relative">
          <ShoePhoto path={item.photo_path} alt={`${item.name} ${item.color_name}`} className="aspect-square rounded-md" />
          <span className="absolute left-2 top-2 inline-flex items-center gap-1.5 rounded-full bg-plate/90 backdrop-blur px-2 h-7 text-xs font-semibold">
            <ColorDot hex={item.color_hex} className="size-3" />{item.color_name}
          </span>
          <RoundIcon tone="ink" className="absolute right-2 bottom-2 size-8 opacity-0 group-hover:opacity-100 transition-opacity"><ArrowUpRight className="size-4" /></RoundIcon>
        </div>
        <div className="px-1.5 pt-2.5 pb-1.5">
          <h3 className="font-bold leading-tight line-clamp-1">{item.name}</h3>
          <div className="flex items-baseline justify-between gap-2 mt-0.5">
            <span className="text-sm text-graphite truncate">{codeLabel(item.code)}</span>
            <span className="font-bold tabular-nums shrink-0">{money(item.price, currency)}</span>
          </div>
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
      <legend className="font-bold mb-2.5">{title}</legend>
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
      className={clsx('inline-flex items-center gap-2 rounded-full h-10 px-4 text-sm font-semibold', active ? 'bg-ink text-white' : 'bg-mist text-ink/80 hover:bg-rule')}
    >
      {children}
    </button>
  )
}
