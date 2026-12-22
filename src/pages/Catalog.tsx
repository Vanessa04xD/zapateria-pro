import { useEffect, useMemo, useState } from 'react'
import { useParams } from 'react-router-dom'
import clsx from 'clsx'
import { MapPin, MessageCircle, X } from 'lucide-react'
import { usePublicCatalog } from '../lib/queries'
import { money, sortSizes } from '../lib/format'
import { photoUrl } from '../lib/supabase'
import type { CatalogItem } from '../lib/types'
import { ColorDot, EmptyState, PageLoader } from '../components/ui'

/** Catálogo público: lo que hay en existencia, agrupado por modelo, con pedido por WhatsApp. */
export default function Catalog() {
  const { slug } = useParams()
  const { data, isLoading } = usePublicCatalog(slug)
  const [size, setSize] = useState<string | null>(null)
  const [cat, setCat] = useState<string | null>(null)
  const [open, setOpen] = useState<CatalogItem | null>(null)

  useEffect(() => { if (data?.store) document.title = `${data.store.name} · Catálogo` }, [data])

  const { sizes, cats, isNew } = useMemo(() => {
    const s = new Set<string>(), c = new Set<string>()
    data?.items.forEach((i) => { i.sizes.forEach((x) => s.add(x)); if (i.category) c.add(i.category) })
    const weekAgo = Date.now() - 7 * 864e5
    return { sizes: sortSizes([...s]), cats: [...c].sort(), isNew: (i: CatalogItem) => new Date(i.created_at).getTime() > weekAgo }
  }, [data])

  if (isLoading) return <PageLoader />
  if (!data) return <EmptyState title="Catálogo no disponible" body="Revisa el enlace o pregúntale a la tienda." />

  const items = data.items.filter((i) => (!size || i.sizes.includes(size)) && (!cat || i.category === cat))
  const wa = data.store.whatsapp

  return (
    <div className="min-h-dvh bg-plate">
      <header className="bg-ink text-white">
        <div className="max-w-6xl mx-auto px-5 pt-10 pb-6">
          <h1 className="wide text-3xl md:text-5xl font-bold tracking-tight">{data.store.name}</h1>
          {data.store.address && <p className="flex items-center gap-1.5 text-white/70 mt-2"><MapPin className="size-4" /> {data.store.address}</p>}
          <p className="text-white/70 mt-1">{data.items.length} estilos disponibles hoy</p>
        </div>
        {/* Filtro por talla: la regla */}
        {sizes.length > 0 && (
          <div className="max-w-6xl mx-auto overflow-x-auto">
            <div className="flex min-w-max px-5 pb-0.5">
              {sizes.map((s) => (
                <button key={s} onClick={() => setSize(size === s ? null : s)} aria-pressed={size === s}
                  className={clsx('relative w-12 border-t-2 pt-2.5 pb-2 wide font-semibold', size === s ? 'border-white bg-white text-ink' : 'border-white/90 text-white hover:bg-white/10')}>
                  <span aria-hidden className={clsx('absolute left-0 top-0 h-3 w-px', size === s ? 'bg-ink' : 'bg-white')} />
                  <span aria-hidden className="absolute left-1/2 top-0 h-1.5 w-px bg-white/50" />
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}
      </header>

      <main className="max-w-6xl mx-auto px-5 py-6">
        <div className="flex flex-wrap items-center gap-2 mb-5">
          <span className="text-sm text-graphite mr-1">{size ? `Talla ${size}` : 'Todas las tallas'}</span>
          {cats.map((c) => (
            <button key={c} onClick={() => setCat(cat === c ? null : c)} aria-pressed={cat === c}
              className={clsx('h-8 rounded-full border px-3 text-sm', cat === c ? 'border-ink bg-ink text-white' : 'border-rule hover:border-ink')}>{c}</button>
          ))}
        </div>

        {items.length === 0 ? (
          <EmptyState title="Nada en esa talla por ahora" body="Prueba otra talla o escríbenos: puede que llegue pronto." />
        ) : (
          <ul className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-x-4 gap-y-8">
            {items.map((i) => (
              <li key={i.variant_id}>
                <button onClick={() => setOpen(i)} className="block w-full text-left group">
                  <div className="relative aspect-[4/5] bg-metal rounded-md overflow-hidden">
                    {i.photos[0] && <img src={photoUrl(i.photos[0])!} alt={`${i.name} ${i.color_name}`} loading="lazy" className="size-full object-cover group-hover:scale-[1.02] transition-transform" />}
                    <div className="absolute left-2 top-2 flex gap-1">
                      {isNew(i) && <span className="rounded-sm bg-ink px-2 py-0.5 text-xs text-white">Nuevo</span>}
                      {i.low_stock && <span className="rounded-sm bg-signal px-2 py-0.5 text-xs text-white">Últimos pares</span>}
                    </div>
                  </div>
                  <h2 className="mt-2 font-semibold leading-tight line-clamp-2">{i.name}</h2>
                  <div className="flex items-center gap-1.5 text-sm text-graphite"><ColorDot hex={i.color_hex} className="size-3" />{i.color_name}</div>
                  <div className="mt-1 font-semibold tabular-nums">{money(i.price, data.store.currency)}</div>
                  <div className="text-xs text-graphite mt-1 tabular-nums">Tallas {sortSizes(i.sizes).join(' · ')}</div>
                </button>
              </li>
            ))}
          </ul>
        )}
      </main>

      <footer className="text-center text-xs text-steel py-8">Catálogo actualizado con el inventario de la tienda</footer>

      {open && <ProductModal item={open} siblings={data.items.filter((x) => x.product_id === open.product_id)} onPick={setOpen} onClose={() => setOpen(null)} whatsapp={wa} currency={data.store.currency} storeName={data.store.name} presetSize={size} />}
    </div>
  )
}

function ProductModal({ item, siblings, onPick, onClose, whatsapp, currency, storeName, presetSize }: {
  item: CatalogItem; siblings: CatalogItem[]; onPick: (i: CatalogItem) => void; onClose: () => void
  whatsapp: string | null; currency: string; storeName: string; presetSize: string | null
}) {
  const [size, setSize] = useState<string | null>(presetSize && item.sizes.includes(presetSize) ? presetSize : null)
  useEffect(() => { const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose(); addEventListener('keydown', h); return () => removeEventListener('keydown', h) }, [onClose])
  useEffect(() => { setSize(presetSize && item.sizes.includes(presetSize) ? presetSize : null) }, [item, presetSize])

  const msg = `Hola ${storeName}, me interesa: ${item.name} color ${item.color_name}${size ? `, talla ${size}` : ''} (${money(item.price, currency)}). ¿Está disponible?`
  const href = whatsapp ? `https://wa.me/${whatsapp}?text=${encodeURIComponent(msg)}` : null

  return (
    <div className="fixed inset-0 z-50 bg-ink/50 flex items-end md:items-center justify-center" onClick={onClose} role="dialog" aria-modal="true" aria-label={item.name}>
      <div className="w-full md:max-w-3xl max-h-[94dvh] overflow-y-auto bg-plate rounded-t-lg md:rounded-lg md:grid md:grid-cols-2" onClick={(e) => e.stopPropagation()}>
        <div className="relative">
          <button onClick={onClose} className="absolute right-3 top-3 z-10 rounded-full bg-plate/90 p-2 shadow" aria-label="Cerrar"><X className="size-5" /></button>
          <div className="flex snap-x snap-mandatory overflow-x-auto bg-metal">
            {item.photos.map((p) => <img key={p} src={photoUrl(p)!} alt="" className="w-full shrink-0 snap-center aspect-square object-cover" />)}
          </div>
        </div>
        <div className="p-5">
          <h2 className="text-2xl font-bold leading-tight">{item.name}</h2>
          <p className="text-graphite">{[item.brand, item.category, item.gender].filter(Boolean).join(' · ')}</p>
          <div className="text-2xl font-bold wide tabular-nums mt-2">{money(item.price, currency)}</div>
          {item.description && <p className="mt-3 text-[0.95rem] leading-relaxed">{item.description}</p>}

          {siblings.length > 1 && (
            <div className="mt-4">
              <div className="text-sm font-medium mb-2">Color</div>
              <div className="flex flex-wrap gap-2">
                {siblings.map((s) => (
                  <button key={s.variant_id} onClick={() => onPick(s)} className={clsx('inline-flex items-center gap-2 rounded-full border h-9 pl-2 pr-3 text-sm', s.variant_id === item.variant_id ? 'border-ink bg-ink text-white' : 'border-rule')}>
                    <ColorDot hex={s.color_hex} className="size-4" />{s.color_name}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="mt-4">
            <div className="text-sm font-medium mb-2">Talla</div>
            <div className="flex flex-wrap">
              {sortSizes(item.sizes).map((s) => (
                <button key={s} onClick={() => setSize(s)} aria-pressed={size === s}
                  className={clsx('relative w-12 border-t-2 pt-2 pb-1.5 wide font-semibold', size === s ? 'border-cobalt bg-cobalt text-white' : 'border-ink hover:bg-ink/5')}>
                  <span aria-hidden className={clsx('absolute left-0 top-0 h-2.5 w-px', size === s ? 'bg-white' : 'bg-ink')} />
                  {s}
                </button>
              ))}
            </div>
          </div>

          {href ? (
            <a href={href} target="_blank" rel="noreferrer" className="mt-6 flex h-14 items-center justify-center gap-2 rounded-md bg-[#1F8F55] text-white font-semibold wide hover:bg-[#1a7a49]">
              <MessageCircle className="size-5" /> {size ? `Pedir talla ${size} por WhatsApp` : 'Preguntar por WhatsApp'}
            </a>
          ) : (
            <p className="mt-6 text-sm text-graphite">Visítanos en tienda para comprarlo.</p>
          )}
        </div>
      </div>
    </div>
  )
}
