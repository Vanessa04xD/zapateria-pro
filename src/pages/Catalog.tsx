import { useEffect, useMemo, useState, type CSSProperties } from 'react'
import { useParams, useSearchParams } from 'react-router-dom'
import clsx from 'clsx'
import { MapPin, MessageCircle, Share2, X } from 'lucide-react'
import { usePublicCatalog } from '../lib/queries'
import { money, sortSizes } from '../lib/format'
import { photoUrl } from '../lib/supabase'
import type { Catalog as CatalogData, CatalogBrand, CatalogItem } from '../lib/types'
import { ColorDot, EmptyState, PageLoader } from '../components/ui'

/**
 * Catálogo público con la marca de cada tienda: lo que hay en existencia, filtro por talla
 * y pedido por WhatsApp. Los precios solo aparecen si la tienda lo activa.
 */

const DEFAULT_BRAND: Required<Omit<CatalogBrand, 'logo_mask' | 'emblem_mask' | 'tagline'>> = {
  ink: '#121316', accent: '#3B5BF6', soft: '#DCE0FF', bg: '#F5F7FA', sand: '#E6E9F0',
}

function themeVars(b: CatalogBrand): CSSProperties {
  const t = { ...DEFAULT_BRAND, ...b }
  return { '--c-ink': t.ink, '--c-accent': t.accent, '--c-soft': t.soft, '--c-bg': t.bg, '--c-sand': t.sand } as CSSProperties
}

/** Logo o emblema de la tienda pintado con el color que se pida (la imagen es una máscara). */
function Mark({ src, className, color = 'var(--c-ink)', label }: { src: string; className?: string; color?: string; label?: string }) {
  return (
    <span role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true} className={clsx('block', className)}
      style={{ backgroundColor: color, WebkitMask: `url(${src}) center / contain no-repeat`, mask: `url(${src}) center / contain no-repeat` }} />
  )
}

export default function Catalog() {
  const { slug, variantId } = useParams()
  const [params] = useSearchParams()
  const { data, isLoading } = usePublicCatalog(slug)
  const [size, setSize] = useState<string | null>(null)
  const [cat, setCat] = useState<string | null>(null)
  const [open, setOpen] = useState<CatalogItem | null>(null)

  useEffect(() => {
    if (!data?.store) return
    document.title = `${data.store.name} · Catálogo`
    // La barra del navegador del teléfono toma el color de la tienda
    const meta = document.querySelector('meta[name="theme-color"]')
    const prev = meta?.getAttribute('content')
    meta?.setAttribute('content', data.store.brand?.bg ?? DEFAULT_BRAND.bg)
    return () => { if (prev) meta?.setAttribute('content', prev) }
  }, [data])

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

  const brand = data.store.brand ?? {}
  const items = data.items.filter((i) => (!size || i.sizes.includes(size)) && (!cat || i.category === cat))
  const wa = data.store.whatsapp

  return (
    <div className="min-h-dvh bg-[var(--c-bg)] text-[var(--c-ink)]" style={themeVars(brand)}>
      <Hero data={data} />

      {/* Filtros: talla primero (es lo que la clienta sabe), luego tipo */}
      <div className="sticky top-0 z-20 bg-[var(--c-bg)]/90 backdrop-blur-md border-b border-[var(--c-ink)]/10">
        <div className="max-w-6xl mx-auto">
          {sizes.length > 0 && (
            <div className="overflow-x-auto">
              <div className="flex items-center gap-2 min-w-max px-5 pt-3 pb-2">
                <span className="text-sm font-semibold mr-1 opacity-70">Tu talla</span>
                {sizes.map((s) => (
                  <button key={s} onClick={() => setSize(size === s ? null : s)} aria-pressed={size === s}
                    className={clsx('h-10 min-w-11 px-3 rounded-full font-bold tabular-nums transition-colors',
                      size === s ? 'bg-[var(--c-ink)] text-[var(--c-bg)]' : 'bg-white/70 ring-1 ring-[var(--c-ink)]/15 hover:bg-[var(--c-soft)]/60')}>
                    {s}
                  </button>
                ))}
              </div>
            </div>
          )}
          {cats.length > 1 && (
            <div className="overflow-x-auto">
              <div className="flex gap-2 min-w-max px-5 pb-3">
                <Chip active={!cat} onClick={() => setCat(null)}>Todo</Chip>
                {cats.map((c) => <Chip key={c} active={cat === c} onClick={() => setCat(cat === c ? null : c)}>{c}</Chip>)}
              </div>
            </div>
          )}
        </div>
      </div>

      <main className="max-w-6xl mx-auto px-4 md:px-5 py-6">
        {items.length === 0 ? (
          <div className="py-16 text-center">
            {brand.emblem_mask && <Mark src={brand.emblem_mask} className="mx-auto h-12 w-14 opacity-60" color="var(--c-accent)" />}
            <p className="mt-4 text-lg font-bold">Por ahora no hay en talla {size}</p>
            <p className="opacity-70 mt-1">Escríbenos: puede que llegue pronto.</p>
          </div>
        ) : (
          <ul className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-x-3 gap-y-6 md:gap-x-5">
            {items.map((i) => (
              <li key={i.variant_id}>
                <button onClick={() => setOpen(i)} className="block w-full text-left group focus-visible:outline-2 focus-visible:outline-[var(--c-accent)] rounded-[22px]">
                  <div className="relative aspect-square overflow-hidden rounded-[22px] bg-white ring-1 ring-[var(--c-ink)]/8">
                    {i.photos[0] && <img src={photoUrl(i.photos[0])!} alt={`${i.name} color ${i.color_name}`} loading="lazy" className="size-full object-cover transition-transform duration-300 group-hover:scale-[1.03]" />}
                    <div className="absolute left-2.5 top-2.5 flex flex-col items-start gap-1">
                      {isNew(i) && <span className="rounded-full bg-[var(--c-accent)] px-2.5 py-1 text-xs font-bold text-white">Nuevo</span>}
                      {i.low_stock && <span className="rounded-full bg-[var(--c-ink)] px-2.5 py-1 text-xs font-bold text-[var(--c-bg)]">Últimos pares</span>}
                    </div>
                  </div>
                  <h2 className="mt-2.5 px-1 font-bold leading-tight line-clamp-1">{i.name}</h2>
                  <div className="px-1 mt-0.5 flex items-center gap-1.5 text-sm opacity-75"><ColorDot hex={i.color_hex} className="size-3" />{i.color_name}</div>
                  {data.store.show_prices && i.price != null && <div className="px-1 mt-1 font-bold tabular-nums">{money(i.price, data.store.currency)}</div>}
                  <div className="px-1 mt-1.5 flex flex-wrap gap-1">
                    {sortSizes(i.sizes).map((s) => (
                      <span key={s} className={clsx('rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums', s === size ? 'bg-[var(--c-ink)] text-[var(--c-bg)]' : 'bg-[var(--c-soft)]/50')}>{s}</span>
                    ))}
                  </div>
                </button>
              </li>
            ))}
          </ul>
        )}
      </main>

      <footer className="mt-6 border-t border-[var(--c-ink)]/10">
        <div className="max-w-6xl mx-auto px-5 py-10 flex flex-col items-center gap-3 text-center">
          {brand.emblem_mask && <Mark src={brand.emblem_mask} className="h-9 w-11" color="var(--c-accent)" />}
          <p className="font-bold">{data.store.name}</p>
          {wa && (
            <a href={`https://wa.me/${wa}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 rounded-full bg-[var(--c-ink)] px-5 h-11 font-semibold text-[var(--c-bg)]">
              <MessageCircle className="size-4" /> Escríbenos por WhatsApp
            </a>
          )}
          <p className="text-xs opacity-50">Catálogo actualizado con el inventario de la tienda</p>
        </div>
      </footer>

      {open && (
        <ProductModal item={open} siblings={data.items.filter((x) => x.product_id === open.product_id)} onPick={setOpen} onClose={() => setOpen(null)}
          whatsapp={wa} currency={data.store.currency} storeName={data.store.name} presetSize={size} slug={data.store.slug} showPrices={data.store.show_prices} />
      )}
    </div>
  )
}

function Hero({ data }: { data: CatalogData }) {
  const brand = data.store.brand ?? {}
  return (
    <header className="relative overflow-hidden">
      {/* Patrón del emblema, como el papel de seda de la tienda, que se desvanece hacia abajo */}
      {brand.emblem_mask && (
        <div aria-hidden className="absolute inset-0 opacity-[0.35]"
          style={{
            backgroundColor: 'var(--c-soft)',
            WebkitMaskImage: `url(${brand.emblem_mask}), linear-gradient(#000, transparent 85%)`,
            maskImage: `url(${brand.emblem_mask}), linear-gradient(#000, transparent 85%)`,
            WebkitMaskSize: '64px auto, 100% 100%', maskSize: '64px auto, 100% 100%',
            WebkitMaskRepeat: 'space, no-repeat', maskRepeat: 'space, no-repeat',
            WebkitMaskComposite: 'source-in', maskComposite: 'intersect',
          } as CSSProperties} />
      )}
      <div className="relative max-w-6xl mx-auto px-5 pt-14 pb-8 md:pt-20 md:pb-12 flex flex-col items-center text-center">
        {brand.logo_mask
          ? <Mark src={brand.logo_mask} label={data.store.name} className="w-[min(72vw,340px)] aspect-[944/520]" />
          : <h1 className="text-4xl md:text-6xl font-bold tracking-tight">{data.store.name}</h1>}
        {brand.tagline && <p className="mt-4 text-lg md:text-xl opacity-80">{brand.tagline}</p>}
        <div className="mt-4 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-sm opacity-70">
          {data.store.address && <span className="inline-flex items-center gap-1.5"><MapPin className="size-4" /> {data.store.address}</span>}
          <span>{data.items.length} {data.items.length === 1 ? 'estilo disponible' : 'estilos disponibles'} hoy</span>
        </div>
      </div>
    </header>
  )
}

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button onClick={onClick} aria-pressed={active}
      className={clsx('h-9 rounded-full px-4 text-sm font-semibold transition-colors',
        active ? 'bg-[var(--c-accent)] text-white' : 'bg-white/70 ring-1 ring-[var(--c-ink)]/15 hover:bg-[var(--c-soft)]/60')}>
      {children}
    </button>
  )
}

function ProductModal({ item, siblings, onPick, onClose, whatsapp, currency, storeName, presetSize, slug, showPrices }: {
  item: CatalogItem; siblings: CatalogItem[]; onPick: (i: CatalogItem) => void; onClose: () => void
  whatsapp: string | null; currency: string; storeName: string; presetSize: string | null; slug: string; showPrices: boolean
}) {
  const [size, setSize] = useState<string | null>(presetSize && item.sizes.includes(presetSize) ? presetSize : null)
  useEffect(() => { const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose(); addEventListener('keydown', h); return () => removeEventListener('keydown', h) }, [onClose])
  useEffect(() => { setSize(presetSize && item.sizes.includes(presetSize) ? presetSize : null) }, [item, presetSize])

  // El enlace va al final, solo, para que WhatsApp muestre la tarjeta con la foto
  const link = `${location.origin}/c/${slug}/p/${item.variant_id}`
  const msg = `Hola ${storeName}, me interesa: ${item.name} color ${item.color_name}${size ? `, talla ${size}` : ''}. ¿Está disponible?\n\n${link}`
  const href = whatsapp ? `https://wa.me/${whatsapp}?text=${encodeURIComponent(msg)}` : null

  return (
    <div className="fixed inset-0 z-50 bg-[var(--c-ink)]/35 backdrop-blur-sm flex items-end md:items-center justify-center" onClick={onClose} role="dialog" aria-modal="true" aria-label={item.name}>
      <div className="w-full md:max-w-3xl max-h-[94dvh] overflow-y-auto bg-[var(--c-bg)] rounded-t-[28px] md:rounded-[28px] md:grid md:grid-cols-2 md:p-2" onClick={(e) => e.stopPropagation()}>
        <div className="relative">
          <button onClick={onClose} className="absolute right-3 top-3 z-10 rounded-full bg-white/90 p-2 shadow" aria-label="Cerrar"><X className="size-5" /></button>
          <div className="flex snap-x snap-mandatory overflow-x-auto bg-white md:rounded-[22px]">
            {item.photos.map((p, n) => <img key={p} src={photoUrl(p)!} alt={n === 0 ? `${item.name} color ${item.color_name}` : ''} className="w-full shrink-0 snap-center aspect-square object-cover" />)}
          </div>
          {item.photos.length > 1 && <p className="absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full bg-white/85 px-3 py-1 text-xs font-semibold">Desliza para ver más fotos</p>}
        </div>
        <div className="p-5 md:p-6">
          <h2 className="text-2xl font-bold leading-tight">{item.name}</h2>
          <p className="opacity-70 mt-0.5">{[item.brand, item.category, item.gender].filter(Boolean).join(' · ')}</p>
          {showPrices && item.price != null && <div className="text-3xl font-bold tabular-nums mt-3">{money(item.price, currency)}</div>}
          {item.description && <p className="mt-3 text-[0.95rem] leading-relaxed">{item.description}</p>}

          {siblings.length > 1 && (
            <div className="mt-5">
              <div className="text-sm font-semibold mb-2">Color</div>
              <div className="flex flex-wrap gap-2">
                {siblings.map((s) => (
                  <button key={s.variant_id} onClick={() => onPick(s)}
                    className={clsx('inline-flex items-center gap-2 rounded-full h-10 pl-2 pr-4 text-sm font-semibold',
                      s.variant_id === item.variant_id ? 'bg-[var(--c-ink)] text-[var(--c-bg)]' : 'bg-white ring-1 ring-[var(--c-ink)]/15')}>
                    <ColorDot hex={s.color_hex} className="size-4" />{s.color_name}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="mt-5">
            <div className="text-sm font-semibold mb-2">Elige tu talla</div>
            <div className="flex flex-wrap gap-2">
              {sortSizes(item.sizes).map((s) => (
                <button key={s} onClick={() => setSize(s)} aria-pressed={size === s}
                  className={clsx('h-12 min-w-12 px-3 rounded-full font-bold tabular-nums transition-colors',
                    size === s ? 'bg-[var(--c-ink)] text-[var(--c-bg)]' : 'bg-white ring-1 ring-[var(--c-ink)]/15 hover:bg-[var(--c-soft)]/60')}>
                  {s}
                </button>
              ))}
            </div>
          </div>

          {href ? (
            <a href={href} target="_blank" rel="noreferrer" className="mt-6 flex h-14 items-center justify-center gap-2 rounded-full bg-[var(--c-accent)] text-white font-bold shadow-sm hover:brightness-95">
              <MessageCircle className="size-5" /> {size ? `Pedir talla ${size} por WhatsApp` : 'Preguntar por WhatsApp'}
            </a>
          ) : (
            <p className="mt-6 text-sm opacity-70">Visítanos en tienda para comprarlo.</p>
          )}
          <button
            onClick={() => {
              const d = { title: `${item.name} · ${item.color_name}`, url: link }
              if (navigator.share) navigator.share(d).catch(() => {})
              else navigator.clipboard.writeText(link).then(() => alert('Enlace copiado'))
            }}
            className="mt-3 flex h-12 w-full items-center justify-center gap-2 rounded-full bg-white ring-1 ring-[var(--c-ink)]/15 font-semibold hover:bg-[var(--c-soft)]/40"
          >
            <Share2 className="size-5" /> Compartir este zapato
          </button>
        </div>
      </div>
    </div>
  )
}
