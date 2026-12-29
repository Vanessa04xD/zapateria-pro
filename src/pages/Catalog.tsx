import { useEffect, useMemo, useState } from 'react'
import { useParams, useSearchParams } from 'react-router-dom'
import clsx from 'clsx'
import { MapPin, MessageCircle, Share2, X } from 'lucide-react'
import { usePublicCatalog } from '../lib/queries'
import { money, sortSizes } from '../lib/format'
import { photoUrl } from '../lib/supabase'
import type { CatalogItem } from '../lib/types'
import { ColorDot, EmptyState, PageLoader } from '../components/ui'

/** Catálogo público: lo que hay en existencia, agrupado por modelo, con pedido por WhatsApp. */
export default function Catalog() {
  const { slug, variantId } = useParams()
  const [params] = useSearchParams()
  const { data, isLoading } = usePublicCatalog(slug)
  const [size, setSize] = useState<string | null>(null)
  const [cat, setCat] = useState<string | null>(null)
  const [open, setOpen] = useState<CatalogItem | null>(null)

  useEffect(() => { if (data?.store) document.title = `${data.store.name} · Catálogo` }, [data])

  // Enlace compartido de un producto (/c/tienda/p/ID o ?p=ID): se abre directo
  const shared = variantId ?? params.get('p')
  useEffect(() => {
    if (!data || !shared) return
    const found = data.items.find((i) => i.variant_id === shared)
    if (found) setOpen(found)
  }, [data, shared])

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
    <div className="min-h-dvh bg-metal">
      <header className="bg-ink text-white rounded-b-[32px]">
        <div className="max-w-6xl mx-auto px-5 pt-12 pb-6">
          <h1 className="text-4xl md:text-6xl display">{data.store.name}</h1>
          {data.store.address && <p className="flex items-center gap-1.5 text-white/70 mt-2"><MapPin className="size-4" /> {data.store.address}</p>}
          <p className="text-white/70 mt-1">{data.items.length} estilos disponibles hoy</p>
        </div>
        {/* Filtro por talla: la regla */}
        {sizes.length > 0 && (
          <div className="max-w-6xl mx-auto overflow-x-auto">
            <div className="flex gap-2 min-w-max px-5 pb-6">
              {sizes.map((s) => (
                <button key={s} onClick={() => setSize(size === s ? null : s)} aria-pressed={size === s}
                  className={clsx('h-10 min-w-12 px-3 rounded-full font-bold tabular-nums', size === s ? 'bg-lime text-ink' : 'bg-white/10 text-white hover:bg-white/20')}>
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
              className={clsx('h-9 rounded-full px-4 text-sm font-semibold', cat === c ? 'bg-ink text-white' : 'bg-plate shadow-soft hover:bg-mist')}>{c}</button>
          ))}
        </div>

        {items.length === 0 ? (
          <EmptyState title="Nada en esa talla por ahora" body="Prueba otra talla o escríbenos: puede que llegue pronto." />
        ) : (
          <ul className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
            {items.map((i) => (
              <li key={i.variant_id}>
                <button onClick={() => setOpen(i)} className="block w-full text-left group card p-2">
                  <div className="relative aspect-[4/5] bg-mist rounded-md overflow-hidden">
                    {i.photos[0] && <img src={photoUrl(i.photos[0])!} alt={`${i.name} ${i.color_name}`} loading="lazy" className="size-full object-cover group-hover:scale-[1.02] transition-transform" />}
                    <div className="absolute left-2 top-2 flex flex-wrap gap-1 whitespace-nowrap">
                      {isNew(i) && <span className="rounded-full bg-lime px-2.5 py-1 text-xs font-bold text-ink">Nuevo</span>}
                      {i.low_stock && <span className="rounded-full bg-ink px-2.5 py-1 text-xs font-bold text-white">Últimos pares</span>}
                    </div>
                  </div>
                  <h2 className="mt-2.5 px-1 font-bold leading-tight line-clamp-1">{i.name}</h2>
                  <div className="px-1 flex items-center gap-1.5 text-sm text-graphite"><ColorDot hex={i.color_hex} className="size-3" />{i.color_name}</div>
                  <div className="px-1 mt-1 font-bold tabular-nums">{i.price == null ? 'Consultar precio' : money(i.price, data.store.currency)}</div>
                  <div className="px-1 pb-1.5 text-xs text-graphite mt-1 tabular-nums">Tallas {sortSizes(i.sizes).join(' · ')}</div>
                </button>
              </li>
            ))}
          </ul>
        )}
      </main>

      <footer className="text-center text-xs text-steel py-8">Catálogo actualizado con el inventario de la tienda</footer>

      {open && <ProductModal item={open} siblings={data.items.filter((x) => x.product_id === open.product_id)} onPick={setOpen} onClose={() => setOpen(null)} whatsapp={wa} currency={data.store.currency} storeName={data.store.name} presetSize={size} slug={data.store.slug} />}
    </div>
  )
}

function ProductModal({ item, siblings, onPick, onClose, whatsapp, currency, storeName, presetSize, slug }: {
  item: CatalogItem; siblings: CatalogItem[]; onPick: (i: CatalogItem) => void; onClose: () => void
  whatsapp: string | null; currency: string; storeName: string; presetSize: string | null; slug: string
}) {
  const [size, setSize] = useState<string | null>(presetSize && item.sizes.includes(presetSize) ? presetSize : null)
  useEffect(() => { const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose(); addEventListener('keydown', h); return () => removeEventListener('keydown', h) }, [onClose])
  useEffect(() => { setSize(presetSize && item.sizes.includes(presetSize) ? presetSize : null) }, [item, presetSize])

  // El enlace va al final, solo, para que WhatsApp muestre la tarjeta con la foto
  const link = `${location.origin}/c/${slug}/p/${item.variant_id}`
  const msg = `Hola ${storeName}, me interesa: ${item.name} color ${item.color_name}${size ? `, talla ${size}` : ''}${item.price != null ? ` (${money(item.price, currency)})` : ''}. ¿Está disponible?\n\n${link}`
  const href = whatsapp ? `https://wa.me/${whatsapp}?text=${encodeURIComponent(msg)}` : null

  return (
    <div className="fixed inset-0 z-50 bg-ink/40 backdrop-blur-sm flex items-end md:items-center justify-center" onClick={onClose} role="dialog" aria-modal="true" aria-label={item.name}>
      <div className="w-full md:max-w-3xl max-h-[94dvh] overflow-y-auto bg-plate rounded-t-[28px] md:rounded-[28px] md:grid md:grid-cols-2 md:p-2" onClick={(e) => e.stopPropagation()}>
        <div className="relative">
          <button onClick={onClose} className="absolute right-3 top-3 z-10 rounded-full bg-plate/90 p-2 shadow" aria-label="Cerrar"><X className="size-5" /></button>
          <div className="flex snap-x snap-mandatory overflow-x-auto bg-mist md:rounded-[22px]">
            {item.photos.map((p) => <img key={p} src={photoUrl(p)!} alt="" className="w-full shrink-0 snap-center aspect-square object-cover" />)}
          </div>
        </div>
        <div className="p-5">
          <h2 className="text-2xl font-bold leading-tight">{item.name}</h2>
          <p className="text-graphite">{[item.brand, item.category, item.gender].filter(Boolean).join(' · ')}</p>
          <div className="display text-4xl tabular-nums mt-3">{item.price == null ? 'Consultar' : money(item.price, currency)}</div>
          {item.description && <p className="mt-3 text-[0.95rem] leading-relaxed">{item.description}</p>}

          {siblings.length > 1 && (
            <div className="mt-4">
              <div className="text-sm font-medium mb-2">Color</div>
              <div className="flex flex-wrap gap-2">
                {siblings.map((s) => (
                  <button key={s.variant_id} onClick={() => onPick(s)} className={clsx('inline-flex items-center gap-2 rounded-full h-10 pl-2 pr-4 text-sm font-semibold', s.variant_id === item.variant_id ? 'bg-ink text-white' : 'bg-mist')}>
                    <ColorDot hex={s.color_hex} className="size-4" />{s.color_name}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="mt-4">
            <div className="text-sm font-medium mb-2">Talla</div>
            <div className="flex flex-wrap gap-2">
              {sortSizes(item.sizes).map((s) => (
                <button key={s} onClick={() => setSize(s)} aria-pressed={size === s}
                  className={clsx('h-12 min-w-12 px-3 rounded-md font-bold tabular-nums', size === s ? 'bg-ink text-white' : 'bg-mist hover:bg-lavender')}>
                  {s}
                </button>
              ))}
            </div>
          </div>

          {href ? (
            <a href={href} target="_blank" rel="noreferrer" className="mt-6 flex h-14 items-center justify-center gap-2 rounded-full bg-[#1F8F55] text-white font-bold hover:bg-[#1a7a49]">
              <MessageCircle className="size-5" /> {size ? `Pedir talla ${size} por WhatsApp` : 'Preguntar por WhatsApp'}
            </a>
          ) : (
            <p className="mt-6 text-sm text-graphite">Visítanos en tienda para comprarlo.</p>
          )}
          <button
            onClick={() => {
              const data = { title: `${item.name} · ${item.color_name}`, url: link }
              if (navigator.share) navigator.share(data).catch(() => {})
              else navigator.clipboard.writeText(link).then(() => alert('Enlace copiado'))
            }}
            className="mt-3 flex h-12 w-full items-center justify-center gap-2 rounded-full bg-mist font-semibold hover:bg-rule"
          >
            <Share2 className="size-5" /> Compartir este zapato
          </button>
        </div>
      </div>
    </div>
  )
}
