import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { useParams, useSearchParams } from 'react-router-dom'
import clsx from 'clsx'
import { ArrowDown, MapPin, MessageCircle, Share2, X } from 'lucide-react'
import '@fontsource-variable/bodoni-moda/wght.css'
import '@fontsource-variable/bodoni-moda/wght-italic.css'
import { usePublicCatalog } from '../lib/queries'
import { money, sortSizes } from '../lib/format'
import { photoUrl } from '../lib/supabase'
import type { Catalog as CatalogData, CatalogBrand, CatalogItem } from '../lib/types'
import { ColorDot, EmptyState, PageLoader } from '../components/ui'

/**
 * Catálogo público, con aire de revista y la marca de cada tienda.
 * Las fotos de catálogo (fondo claro) se "funden" sobre placas de color con mix-blend-mode: multiply,
 * así el zapato parece fotografiado sobre el color de la marca.
 * Los precios solo aparecen si la tienda lo activa (si no, ni siquiera llegan al navegador).
 */

type Brand = CatalogBrand & { blush_light?: string; sand_light?: string }
const DEFAULT: Required<Pick<Brand, 'ink' | 'accent' | 'soft' | 'bg' | 'sand' | 'blush_light' | 'sand_light'>> = {
  ink: '#121316', accent: '#3B5BF6', soft: '#DCE0FF', bg: '#F5F7FA', sand: '#E6E9F0', blush_light: '#ECEFFF', sand_light: '#EEF0F4',
}

function themeVars(b: Brand): CSSProperties {
  const t = { ...DEFAULT, ...b }
  return {
    '--c-ink': t.ink, '--c-accent': t.accent, '--c-soft': t.soft, '--c-bg': t.bg, '--c-sand': t.sand,
    '--c-plate-1': t.blush_light, '--c-plate-2': t.sand_light,
  } as CSSProperties
}

const serif = { fontFamily: "'Bodoni Moda Variable', Georgia, serif" } as const
// Las fotos de catálogo traen fondo gris muy claro: se aclara a blanco y con multiply desaparece sobre la placa
const melt = 'mix-blend-multiply [filter:brightness(1.07)_contrast(1.05)]'

/** Logo o emblema de la tienda (SVG usado como máscara, se pinta del color que se pida). */
function Mark({ src, className, color = 'var(--c-ink)', label }: { src: string; className?: string; color?: string; label?: string }) {
  return (
    <span role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true} className={clsx('block', className)}
      style={{ backgroundColor: color, WebkitMask: `url(${src}) center / contain no-repeat`, mask: `url(${src}) center / contain no-repeat` }} />
  )
}

// Placas con forma de hoja/pétalo, alternadas para que la cuadrícula no se vea repetida
const PLATE_SHAPES = ['rounded-[44%_18px_44%_18px]', 'rounded-[18px_44%_18px_44%]']
const PLATE_COLORS = ['var(--c-plate-1)', 'var(--c-plate-2)']

export default function Catalog() {
  const { slug, variantId } = useParams()
  const [params] = useSearchParams()
  const { data, isLoading } = usePublicCatalog(slug)
  const [size, setSize] = useState<string | null>(null)
  const [cat, setCat] = useState<string | null>(null)
  const [open, setOpen] = useState<CatalogItem | null>(null)
  const listRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!data?.store) return
    document.title = `${data.store.name} · Catálogo`
    const meta = document.querySelector('meta[name="theme-color"]')
    const prev = meta?.getAttribute('content')
    meta?.setAttribute('content', data.store.brand?.bg ?? DEFAULT.bg)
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

  const brand = (data.store.brand ?? {}) as Brand
  const items = data.items.filter((i) => (!size || i.sizes.includes(size)) && (!cat || i.category === cat))
  const wa = data.store.whatsapp
  const featured = data.items.find((i) => i.photos.length) ?? null

  return (
    <div className="min-h-dvh bg-[var(--c-bg)] text-[var(--c-ink)] antialiased" style={themeVars(brand)}>
      <TopBar data={data} />
      <Hero data={data} featured={featured} onOpen={setOpen} onBrowse={() => listRef.current?.scrollIntoView({ behavior: 'smooth' })} />

      <div ref={listRef} className="scroll-mt-0" />
      {/* Filtros: la talla primero (es lo que la clienta sabe), luego el tipo */}
      <div className="sticky top-0 z-20 bg-[var(--c-bg)]/92 backdrop-blur-md">
        <div className="max-w-6xl mx-auto">
          {sizes.length > 0 && (
            <div className="overflow-x-auto [scrollbar-width:none]">
              <div className="flex items-center gap-2 min-w-max px-5 pt-3 pb-2">
                <span className="mr-1 text-[0.95rem] italic opacity-80" style={serif}>Tu talla</span>
                {sizes.map((s) => (
                  <button key={s} onClick={() => setSize(size === s ? null : s)} aria-pressed={size === s}
                    className={clsx('h-10 min-w-10 px-3 rounded-full font-semibold tabular-nums transition-colors',
                      size === s ? 'bg-[var(--c-ink)] text-[var(--c-bg)]' : 'ring-1 ring-[var(--c-ink)]/20 hover:bg-[var(--c-plate-1)]')}>
                    {s}
                  </button>
                ))}
              </div>
            </div>
          )}
          {cats.length > 1 && (
            <div className="overflow-x-auto [scrollbar-width:none]">
              <div className="flex gap-5 min-w-max px-5 pb-3">
                {[null, ...cats].map((c) => (
                  <button key={c ?? 'todo'} onClick={() => setCat(c)} aria-pressed={cat === c}
                    className={clsx('relative py-1 text-[0.95rem] font-semibold transition-opacity', cat === c ? 'opacity-100' : 'opacity-55 hover:opacity-80')}>
                    {c ?? 'Todo'}
                    {cat === c && <span className="absolute inset-x-0 -bottom-0.5 h-0.5 rounded-full bg-[var(--c-accent)]" />}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
        <div className="h-px bg-[var(--c-ink)]/10" />
      </div>

      <main className="max-w-6xl mx-auto px-4 md:px-6 pt-6 pb-10">
        <p className="mb-5 text-sm opacity-60">{items.length} {items.length === 1 ? 'estilo' : 'estilos'}{size ? ` en talla ${size}` : ''}{cat ? ` · ${cat}` : ''}</p>
        {items.length === 0 ? (
          <div className="py-16 text-center">
            {brand.emblem_mask && <Mark src={brand.emblem_mask} className="mx-auto h-14 w-16" color="var(--c-accent)" />}
            <p className="mt-4 text-2xl" style={serif}>Por ahora no hay en talla {size}</p>
            <p className="opacity-70 mt-1">Escríbenos: puede que llegue pronto.</p>
          </div>
        ) : (
          <ul className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-x-3 gap-y-8 md:gap-x-6 md:gap-y-12">
            {items.map((i, n) => (
              <li key={i.variant_id} className={clsx(n % 2 === 1 && 'mt-8 md:mt-0')}>
                <ProductCard item={i} n={n} isNew={isNew(i)} highlight={size} showPrice={data.store.show_prices} currency={data.store.currency} onOpen={() => setOpen(i)} />
              </li>
            ))}
          </ul>
        )}
      </main>

      <Footer data={data} />

      {open && (
        <ProductSheet item={open} siblings={data.items.filter((x) => x.product_id === open.product_id)} onPick={setOpen} onClose={() => setOpen(null)}
          whatsapp={wa} currency={data.store.currency} storeName={data.store.name} presetSize={size} slug={data.store.slug} showPrices={data.store.show_prices} />
      )}
    </div>
  )
}

function TopBar({ data }: { data: CatalogData }) {
  const brand = data.store.brand ?? {}
  return (
    <div className="max-w-6xl mx-auto px-5 pt-4 flex items-center justify-between">
      {brand.logo_mask
        ? <Mark src={brand.logo_mask} label={data.store.name} className="h-11 w-20" />
        : <span className="text-xl font-bold" style={serif}>{data.store.name}</span>}
      {data.store.whatsapp && (
        <a href={`https://wa.me/${data.store.whatsapp}`} target="_blank" rel="noreferrer"
          className="inline-flex items-center gap-2 rounded-full ring-1 ring-[var(--c-ink)]/25 px-4 h-10 text-sm font-semibold hover:bg-[var(--c-plate-1)]">
          <MessageCircle className="size-4" /> Escríbenos
        </a>
      )}
    </div>
  )
}

function Hero({ data, featured, onOpen, onBrowse }: { data: CatalogData; featured: CatalogItem | null; onOpen: (i: CatalogItem) => void; onBrowse: () => void }) {
  const brand = (data.store.brand ?? {}) as Brand
  return (
    <header className="relative max-w-6xl mx-auto px-5 pt-8 pb-10 md:pt-14 md:pb-16 md:grid md:grid-cols-[1.05fr_1fr] md:items-center md:gap-10">
      <div className="relative z-10">
        <p className="text-2xl md:text-3xl italic text-[var(--c-accent)]" style={serif}>{brand.tagline ?? 'Nuestro catálogo'}</p>
        <h1 className="mt-1 text-[clamp(3.2rem,15vw,6.5rem)] leading-[0.92] tracking-[-0.02em]" style={{ ...serif, fontWeight: 500 }}>
          Catálogo
        </h1>
        <p className="mt-4 max-w-sm text-[1.05rem] leading-relaxed opacity-80">
          {data.items.length} {data.items.length === 1 ? 'estilo disponible' : 'estilos disponibles'} hoy, siempre al día con lo que hay en tienda.
          {data.store.address && <span className="mt-1 flex items-center gap-1.5 text-sm opacity-80"><MapPin className="size-4" /> {data.store.address}</span>}
        </p>
        <button onClick={onBrowse} className="mt-6 inline-flex h-12 items-center gap-2 rounded-full bg-[var(--c-ink)] px-6 font-semibold text-[var(--c-bg)] hover:brightness-110">
          Ver todos los estilos <ArrowDown className="size-4" />
        </button>
      </div>

      {featured && (
        <button onClick={() => onOpen(featured)} className="group relative mt-10 md:mt-0 block w-full text-left" aria-label={`Ver ${featured.name} ${featured.color_name}`}>
          <div className="relative aspect-[5/4] md:aspect-square overflow-hidden rounded-[56%_28px_56%_28px] bg-[var(--c-soft)]/60">
            {brand.emblem_mask && <Mark src={brand.emblem_mask} className="absolute -right-6 -bottom-6 h-44 w-52 opacity-40" color="var(--c-bg)" />}
            <img src={photoUrl(featured.photos[0])!} alt="" className={`absolute inset-0 size-full object-contain p-[8%] ${melt} transition-transform duration-500 group-hover:scale-[1.04]`} />
          </div>
          <div className="absolute left-4 top-4 rounded-full bg-[var(--c-bg)] px-4 py-2 shadow-sm">
            <span className="block text-xs italic opacity-70" style={serif}>Recién llegado</span>
            <span className="block font-semibold leading-tight">{featured.name}</span>
          </div>
        </button>
      )}
    </header>
  )
}

function ProductCard({ item, n, isNew, highlight, showPrice, currency, onOpen }: {
  item: CatalogItem; n: number; isNew: boolean; highlight: string | null; showPrice: boolean; currency: string; onOpen: () => void
}) {
  return (
    <button onClick={onOpen} className="group block w-full text-left focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--c-accent)] rounded-3xl">
      <div className={clsx('relative aspect-[4/5] overflow-hidden', PLATE_SHAPES[n % 2])} style={{ background: PLATE_COLORS[(n >> 1) % 2] }}>
        {item.photos[0] && (
          <img src={photoUrl(item.photos[0])!} alt={`${item.name} color ${item.color_name}`} loading="lazy"
            className={`absolute inset-0 size-full object-contain p-[7%] ${melt} transition-transform duration-500 group-hover:scale-[1.05]`} />
        )}
        <span className={clsx('absolute top-3 text-xs italic opacity-60', n % 2 ? 'left-3.5' : 'right-3.5')} style={serif}>N.º {String(item.code).padStart(4, '0')}</span>
        <div className={clsx('absolute bottom-2.5 flex flex-col gap-1', n % 2 ? 'right-2.5 items-end' : 'left-2.5 items-start')}>
          {isNew && <Tag tone="accent">Nuevo</Tag>}
          {item.low_stock && <Tag tone="ink">Últimos pares</Tag>}
        </div>
      </div>
      <h2 className="mt-3 px-0.5 text-[1.15rem] leading-snug line-clamp-1" style={{ ...serif, fontWeight: 500 }}>{item.name}</h2>
      <div className="px-0.5 mt-0.5 flex items-center gap-1.5 text-sm opacity-70"><ColorDot hex={item.color_hex} className="size-3" />{item.color_name}</div>
      {showPrice && item.price != null && <div className="px-0.5 mt-1 font-semibold tabular-nums">{money(item.price, currency)}</div>}
      <div className="px-0.5 mt-2 flex flex-wrap gap-1">
        {sortSizes(item.sizes).map((s) => (
          <span key={s} className={clsx('min-w-7 rounded-full px-2 py-0.5 text-center text-xs font-semibold tabular-nums',
            s === highlight ? 'bg-[var(--c-ink)] text-[var(--c-bg)]' : 'ring-1 ring-[var(--c-ink)]/20')}>{s}</span>
        ))}
      </div>
    </button>
  )
}

function Tag({ tone, children }: { tone: 'accent' | 'ink'; children: ReactNode }) {
  return (
    <span className={clsx('rounded-full px-2.5 py-1 text-[0.7rem] font-bold', tone === 'accent' ? 'bg-[var(--c-accent)] text-white' : 'bg-[var(--c-ink)] text-[var(--c-bg)]')}>
      {children}
    </span>
  )
}

function Footer({ data }: { data: CatalogData }) {
  const brand = data.store.brand ?? {}
  return (
    <footer className="bg-[var(--c-ink)] text-[var(--c-bg)] rounded-t-[40px]">
      <div className="max-w-6xl mx-auto px-6 py-12 flex flex-col items-center gap-4 text-center">
        {brand.logo_mask
          ? <Mark src={brand.logo_mask} label={data.store.name} className="h-20 w-36" color="var(--c-bg)" />
          : <p className="text-3xl" style={serif}>{data.store.name}</p>}
        <p className="max-w-xs opacity-80">¿Viste algo que te gustó? Pregúntanos por tu talla y te lo apartamos.</p>
        {data.store.whatsapp && (
          <a href={`https://wa.me/${data.store.whatsapp}`} target="_blank" rel="noreferrer"
            className="inline-flex h-12 items-center gap-2 rounded-full bg-[var(--c-bg)] px-6 font-semibold text-[var(--c-ink)]">
            <MessageCircle className="size-5" /> Escríbenos por WhatsApp
          </a>
        )}
        <p className="text-xs opacity-50 mt-2">Catálogo actualizado con el inventario de la tienda</p>
      </div>
    </footer>
  )
}

function ProductSheet({ item, siblings, onPick, onClose, whatsapp, currency, storeName, presetSize, slug, showPrices }: {
  item: CatalogItem; siblings: CatalogItem[]; onPick: (i: CatalogItem) => void; onClose: () => void
  whatsapp: string | null; currency: string; storeName: string; presetSize: string | null; slug: string; showPrices: boolean
}) {
  const [size, setSize] = useState<string | null>(presetSize && item.sizes.includes(presetSize) ? presetSize : null)
  const [photo, setPhoto] = useState(0)
  useEffect(() => { const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose(); addEventListener('keydown', h); return () => removeEventListener('keydown', h) }, [onClose])
  useEffect(() => { setSize(presetSize && item.sizes.includes(presetSize) ? presetSize : null); setPhoto(0) }, [item, presetSize])
  useEffect(() => { const o = document.body.style.overflow; document.body.style.overflow = 'hidden'; return () => { document.body.style.overflow = o } }, [])

  // El enlace va al final, solo, para que WhatsApp muestre la tarjeta con la foto
  const link = `${location.origin}/c/${slug}/p/${item.variant_id}`
  const msg = `Hola ${storeName}, me interesa: ${item.name} color ${item.color_name}${size ? `, talla ${size}` : ''}. ¿Está disponible?\n\n${link}`
  const href = whatsapp ? `https://wa.me/${whatsapp}?text=${encodeURIComponent(msg)}` : null

  return (
    <div className="fixed inset-0 z-50 bg-[var(--c-ink)]/40 backdrop-blur-sm flex items-end md:items-center justify-center" onClick={onClose} role="dialog" aria-modal="true" aria-label={item.name}>
      <div className="w-full md:max-w-4xl max-h-[95dvh] overflow-y-auto bg-[var(--c-bg)] rounded-t-[32px] md:rounded-[32px] md:grid md:grid-cols-[1.1fr_1fr]" onClick={(e) => e.stopPropagation()}>
        <div className="relative p-3 md:p-4">
          <button onClick={onClose} className="absolute right-6 top-6 z-10 grid size-10 place-items-center rounded-full bg-[var(--c-bg)] shadow" aria-label="Cerrar"><X className="size-5" /></button>
          <div className="relative aspect-square overflow-hidden rounded-[48%_24px_48%_24px] bg-[var(--c-plate-1)]">
            {item.photos[photo] && <img src={photoUrl(item.photos[photo])!} alt={`${item.name} color ${item.color_name}`} className={`absolute inset-0 size-full object-contain p-[6%] ${melt}`} />}
          </div>
          {item.photos.length > 1 && (
            <div className="mt-3 flex gap-2 overflow-x-auto px-1">
              {item.photos.map((p, k) => (
                <button key={p} onClick={() => setPhoto(k)} aria-label={`Foto ${k + 1}`}
                  className={clsx('size-16 shrink-0 overflow-hidden rounded-2xl bg-[var(--c-plate-2)] ring-2', k === photo ? 'ring-[var(--c-ink)]' : 'ring-transparent')}>
                  <img src={photoUrl(p)!} alt="" className={`size-full object-contain p-1 ${melt}`} />
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="px-6 pb-8 pt-2 md:py-10 md:pr-10 md:pl-4">
          <p className="text-sm italic opacity-60" style={serif}>N.º {String(item.code).padStart(4, '0')}{item.category ? ` · ${item.category}` : ''}</p>
          <h2 className="mt-1 text-4xl leading-tight" style={{ ...serif, fontWeight: 500 }}>{item.name}</h2>
          <p className="mt-1 opacity-70">{[item.brand, item.gender].filter(Boolean).join(' · ')}</p>
          {showPrices && item.price != null && <div className="text-3xl font-semibold tabular-nums mt-3">{money(item.price, currency)}</div>}
          {item.description && <p className="mt-4 leading-relaxed">{item.description}</p>}

          {siblings.length > 1 && (
            <div className="mt-6">
              <div className="text-sm font-semibold mb-2">Color</div>
              <div className="flex flex-wrap gap-2">
                {siblings.map((s) => (
                  <button key={s.variant_id} onClick={() => onPick(s)}
                    className={clsx('inline-flex items-center gap-2 rounded-full h-10 pl-2 pr-4 text-sm font-semibold',
                      s.variant_id === item.variant_id ? 'bg-[var(--c-ink)] text-[var(--c-bg)]' : 'ring-1 ring-[var(--c-ink)]/20')}>
                    <ColorDot hex={s.color_hex} className="size-4" />{s.color_name}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="mt-6">
            <div className="text-sm font-semibold mb-2">Elige tu talla</div>
            <div className="flex flex-wrap gap-2">
              {sortSizes(item.sizes).map((s) => (
                <button key={s} onClick={() => setSize(s)} aria-pressed={size === s}
                  className={clsx('size-12 rounded-full font-semibold tabular-nums transition-colors',
                    size === s ? 'bg-[var(--c-ink)] text-[var(--c-bg)]' : 'ring-1 ring-[var(--c-ink)]/20 hover:bg-[var(--c-plate-1)]')}>
                  {s}
                </button>
              ))}
            </div>
          </div>

          {href ? (
            <a href={href} target="_blank" rel="noreferrer" className="mt-8 flex h-14 items-center justify-center gap-2 rounded-full bg-[var(--c-accent)] text-white font-bold hover:brightness-95">
              <MessageCircle className="size-5" /> {size ? `Pedir talla ${size} por WhatsApp` : 'Preguntar por WhatsApp'}
            </a>
          ) : (
            <p className="mt-8 text-sm opacity-70">Visítanos en tienda para comprarlo.</p>
          )}
          <button
            onClick={() => {
              const d = { title: `${item.name} · ${item.color_name}`, url: link }
              if (navigator.share) navigator.share(d).catch(() => {})
              else navigator.clipboard.writeText(link).then(() => alert('Enlace copiado'))
            }}
            className="mt-3 flex h-12 w-full items-center justify-center gap-2 rounded-full ring-1 ring-[var(--c-ink)]/20 font-semibold hover:bg-[var(--c-plate-1)]"
          >
            <Share2 className="size-5" /> Compartir este zapato
          </button>
        </div>
      </div>
    </div>
  )
}
