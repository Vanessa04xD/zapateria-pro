import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { toast } from 'sonner'
import { useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import { ArrowLeft, Camera, PackagePlus, Pencil, Plus, RotateCw, Scale, ShoppingBag, Sparkles, Trash2 } from 'lucide-react'
import { useIsOwner, useStore } from '../lib/session'
import { useCart } from '../lib/cart'
import {
  retryStudio, useAddPhotos, useAddVariant, useDeletePhoto, useStockMovement, useUpdateProduct, useUpdateVariant, useVariant,
  type NewVariantInput,
} from '../lib/queries'
import { CATEGORIES, GENDERS, KIND_LABEL, SIZE_PRESETS, codeLabel, displayName, money, relativeDay, sortSizes } from '../lib/format'
import { errorMessage, photoUrl } from '../lib/supabase'
import type { VariantPhoto } from '../lib/types'
import { SizeRuler } from '../components/SizeRuler'
import { PhotoPicker } from '../components/PhotoPicker'
import { AiPhotoReview } from '../components/AiPhotoReview'
import { VariantEditor, emptyVariant, validateVariant } from '../components/VariantEditor'
import { Button, ColorDot, EmptyState, Field, Input, PageLoader, Pill, Select, Sheet, Stepper } from '../components/ui'

type Panel = null | 'entry' | 'adjust' | 'photos' | 'edit' | 'color'

export default function VariantDetail() {
  const { variantId } = useParams()
  const store = useStore()
  const isOwner = useIsOwner()
  const nav = useNavigate()
  const cart = useCart()
  const { data, isLoading, error } = useVariant(variantId)
  const [selected, setSelected] = useState<string | null>(null)
  const [panel, setPanel] = useState<Panel>(null)

  useEffect(() => setSelected(null), [variantId])

  if (isLoading) return <PageLoader />
  if (error || !data) return <EmptyState title="No encontramos este zapato" body="Puede que lo hayan eliminado." action={<Link to="/inventario"><Button>Ir al inventario</Button></Link>} />

  const { product, variant, photos, stock, movements, siblings, matrix } = data
  const name = displayName(product)
  const price = variant.price ?? product.price
  const total = Object.values(stock).reduce((a, b) => a + Math.max(0, b), 0)

  const addToCart = () => {
    if (!selected) return
    cart.add({
      variant_id: variant.id, size: selected, qty: 1, unit_price: price ?? 0, needs_price: price == null,
      name, color_name: variant.color_name, photo_path: photos[0] ? (photos[0].catalog_path ?? photos[0].storage_path) : null, max: stock[selected],
    })
    toast.success(`${name} talla ${selected} en la venta`, { action: { label: 'Ir a vender', onClick: () => nav('/vender') } })
    setSelected(null)
  }

  return (
    <div className="max-w-5xl mx-auto px-4 md:px-8 pt-4 md:pt-6">
      <div className="md:grid md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] md:gap-6">
        {/* Galería */}
        <div className="relative card p-2 md:self-start md:sticky md:top-6">
          <Link to="/inventario" className="absolute left-4 top-4 z-10 grid size-10 place-items-center rounded-full bg-plate/90 backdrop-blur shadow-soft" aria-label="Volver al inventario"><ArrowLeft className="size-5" /></Link>
          <button onClick={() => setPanel('photos')} className="absolute right-4 top-4 z-10 grid size-10 place-items-center rounded-full bg-plate/90 backdrop-blur shadow-soft" aria-label="Fotos"><Camera className="size-5" /></button>
          <div className="flex snap-x snap-mandatory overflow-x-auto rounded-md bg-mist">
            {photos.length ? photos.map((p) => (
              <div key={p.id} className="relative w-full shrink-0 snap-center">
                <img src={photoUrl(p.catalog_path ?? p.storage_path)!} alt={`${name} ${variant.color_name}`} className="w-full aspect-square object-cover" />
                <StudioBadge status={p.studio_status} className="absolute left-3 bottom-4" />
              </div>
            )) : (
              <button onClick={() => setPanel('photos')} className="w-full aspect-square grid place-items-center text-graphite"><span className="flex flex-col items-center gap-2"><Camera className="size-8" />Agregar fotos</span></button>
            )}
          </div>
          {photos.length > 1 && (
            <div className="absolute bottom-5 inset-x-0 flex justify-center gap-1.5" aria-hidden>
              {photos.map((p, i) => <span key={p.id} className={clsx('h-1.5 rounded-full', i === 0 ? 'w-5 bg-ink' : 'w-1.5 bg-ink/30')} />)}
            </div>
          )}
        </div>

        {/* Info */}
        <div className="pt-4 md:pt-0 space-y-3">
          {photos[0] && photos[0].studio_status === 'done' && <AiPhotoReview photo={photos[0]} storeId={store.id} category={product.category} color={variant.color_name} />}
          <section className="card p-5">
            <div className="flex flex-wrap gap-1.5 mb-3">
              <Pill tone="ink">{codeLabel(product.code)}</Pill>
              {product.category && <Pill tone="lavender">{product.category}</Pill>}
              {product.gender && <Pill>{product.gender}</Pill>}
              {!(variant.active && product.active) && <Pill tone="ink">Oculto</Pill>}
            </div>
            <h1 className="text-[1.75rem] md:text-3xl font-bold leading-tight">{name}</h1>
            <p className="text-graphite font-medium">Color {variant.color_name}</p>
            <div className="flex items-end justify-between mt-4">
              <div className="display text-4xl tabular-nums">{money(price, store.currency)}</div>
              <Pill tone={total === 0 ? 'signal' : 'lime'} className="h-7 px-3 text-sm">{total} {total === 1 ? 'par' : 'pares'}</Pill>
            </div>

            {/* Colores del mismo modelo */}
            <div className="flex flex-wrap gap-2 mt-5" role="list" aria-label="Colores">
              {siblings.map((s) => (
                <Link key={s.id} to={`/inventario/${s.id}`} replace
                  className={clsx('inline-flex items-center gap-2 rounded-full h-10 pl-2 pr-4 text-sm font-semibold', s.id === variant.id ? 'bg-ink text-white' : 'bg-mist hover:bg-rule')}>
                  <ColorDot hex={s.color_hex} className="size-6" /> {s.color_name}
                </Link>
              ))}
              <button onClick={() => setPanel('color')} className="inline-flex items-center gap-1 rounded-full h-10 px-4 text-sm font-semibold text-graphite border-2 border-dashed border-rule hover:text-ink">
                <Plus className="size-4" /> Color
              </button>
            </div>
          </section>

          {/* Tallas */}
          <section className="card p-5">
            <div className="flex items-baseline justify-between mb-3">
              <h2 className="text-lg font-bold flex items-center gap-2">Tallas en <ColorDot hex={variant.color_hex} className="size-4" /> {variant.color_name}</h2>
              {Object.keys(stock).length > 0 && <span className="text-sm text-graphite">Toca una para venderla</span>}
            </div>
            {Object.keys(stock).length === 0 ? (
              <div className="rounded-md bg-mist p-4 text-center">
                <p className="font-semibold">Todavía no hay pares registrados</p>
                <p className="text-sm text-graphite mt-1 mb-3">Agrega cuántos pares hay de cada talla para poder venderlo.</p>
                <Button variant="accent" onClick={() => setPanel('entry')}><PackagePlus className="size-5" /> Agregar pares</Button>
              </div>
            ) : (
              <>
                <SizeRuler stock={stock} selected={selected} onSelect={(s) => setSelected(selected === s ? null : s)} />
                <Button size="lg" className="w-full mt-4" disabled={!selected} onClick={addToCart}>
                  <ShoppingBag className="size-5" />
                  {selected ? `Agregar talla ${selected} a la venta` : 'Elige una talla'}
                </Button>
              </>
            )}
          </section>

          {siblings.length > 1 && <ColorSizeMatrix siblings={siblings} matrix={matrix} current={variant.id} />}

          <div className={clsx('grid gap-2', isOwner ? 'grid-cols-4' : 'grid-cols-3')}>
            <Action icon={PackagePlus} label="Entrada" onClick={() => setPanel('entry')} />
            {isOwner && <Action icon={Scale} label="Ajustar" onClick={() => setPanel('adjust')} />}
            <Action icon={Camera} label="Fotos" onClick={() => setPanel('photos')} />
            <Action icon={Pencil} label="Editar" onClick={() => setPanel('edit')} />
          </div>

          {/* Historial */}
          <section className="card p-5 mb-4">
            <h2 className="text-lg font-bold mb-2">Movimientos</h2>
            {movements.length === 0 ? <p className="text-sm text-graphite">Todavía no hay movimientos.</p> : (
              <ul className="divide-y divide-rule">
                {movements.map((m) => (
                  <li key={m.id} className="flex items-center gap-3 py-3 text-sm">
                    <span className={clsx('grid size-10 place-items-center rounded-full font-bold tabular-nums shrink-0', m.qty > 0 ? 'bg-lime text-ink' : 'bg-lavender text-cobalt')}>{m.qty > 0 ? `+${m.qty}` : m.qty}</span>
                    <span className="flex-1 min-w-0">
                      <span className="block font-semibold truncate">{KIND_LABEL[m.kind]} · talla {m.size}</span>
                      <span className="block text-graphite truncate">{m.note ?? relativeDay(m.created_at)}</span>
                    </span>
                    {m.note && <span className="text-graphite shrink-0 text-xs">{relativeDay(m.created_at)}</span>}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>

      <EntrySheet open={panel === 'entry'} onClose={() => setPanel(null)} storeId={store.id} variantId={variant.id} stock={stock} />
      <AdjustSheet open={panel === 'adjust'} onClose={() => setPanel(null)} storeId={store.id} variantId={variant.id} stock={stock} />
      <PhotosSheet open={panel === 'photos'} onClose={() => setPanel(null)} storeId={store.id} variantId={variant.id} photos={photos} />
      <EditSheet open={panel === 'edit'} onClose={() => setPanel(null)} storeId={store.id} product={product} variant={variant} isOwner={isOwner} />
      <AddColorSheet open={panel === 'color'} onClose={() => setPanel(null)} storeId={store.id} productId={product.id} sizes={Object.keys(stock)} gender={product.gender} />
    </div>
  )
}

function Action({ icon: Icon, label, onClick }: { icon: typeof Camera; label: string; onClick: () => void }) {
  return (
    <button onClick={onClick} className="flex flex-col items-center gap-2 card py-3.5 text-sm font-semibold active:scale-[0.97] transition-transform">
      <span className="grid size-10 place-items-center rounded-full bg-mist"><Icon className="size-5" /></span> {label}
    </button>
  )
}

// ---------------------------------------------------------------- Entrada de mercadería

function EntrySheet({ open, onClose, storeId, variantId, stock }: { open: boolean; onClose: () => void; storeId: string; variantId: string; stock: Record<string, number> }) {
  const mut = useStockMovement(storeId, variantId)
  const [lines, setLines] = useState<Record<string, number>>({})
  const [custom, setCustom] = useState('')
  const [note, setNote] = useState('')
  useEffect(() => { if (open) { setLines(Object.fromEntries(Object.keys(stock).map((s) => [s, 0]))); setNote('') } }, [open, stock])

  const sizes = sortSizes(Object.keys(lines))
  const sum = Object.values(lines).reduce((a, b) => a + b, 0)

  const save = async () => {
    try {
      await mut.mutateAsync({ lines: Object.entries(lines).map(([size, qty]) => ({ size, qty })), kind: 'entry', note: note || 'Entrada de mercadería' })
      toast.success(`${sum} ${sum === 1 ? 'par agregado' : 'pares agregados'}`)
      onClose()
    } catch (e) { toast.error(errorMessage(e)) }
  }

  return (
    <Sheet open={open} onClose={onClose} title="Entrada de mercadería"
      footer={<Button className="w-full" disabled={sum === 0} loading={mut.isPending} onClick={save}>Agregar {sum} {sum === 1 ? 'par' : 'pares'}</Button>}>
      <div className="flex flex-wrap gap-2 mb-3">
        {SIZE_PRESETS.map((p) => (
          <button key={p.label} type="button" onClick={() => setLines((l) => ({ ...Object.fromEntries(p.sizes.map((s) => [s, 0])), ...l }))} className="h-9 rounded-full bg-mist px-4 text-sm font-semibold hover:bg-rule">+ {p.label}</button>
        ))}
      </div>
      <ul className="divide-y divide-rule">
        {sizes.map((s) => (
          <li key={s} className="flex items-center gap-3 py-2">
            <span className="grid size-11 place-items-center rounded-md bg-mist font-bold text-lg">{s}</span>
            <span className="text-sm text-graphite w-20">hay {stock[s] ?? 0}</span>
            <div className="ml-auto"><Stepper value={lines[s]} onChange={(n) => setLines((l) => ({ ...l, [s]: n }))} label={`Entrada talla ${s}`} /></div>
          </li>
        ))}
      </ul>
      <div className="flex gap-2 mt-3">
        <Input value={custom} onChange={(e) => setCustom(e.target.value)} placeholder="Otra talla" inputMode="decimal" maxLength={10} aria-label="Otra talla" />
        <Button variant="secondary" type="button" onClick={() => { const s = custom.trim().replace(',', '.'); if (s) setLines((l) => ({ ...l, [s]: l[s] ?? 0 })); setCustom('') }}>Agregar</Button>
      </div>
      <Field label="Nota" className="mt-4"><Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ej. Pedido proveedor 12/dic" /></Field>
    </Sheet>
  )
}

// ---------------------------------------------------------------- Ajuste por conteo físico

function AdjustSheet({ open, onClose, storeId, variantId, stock }: { open: boolean; onClose: () => void; storeId: string; variantId: string; stock: Record<string, number> }) {
  const mut = useStockMovement(storeId, variantId)
  const [counts, setCounts] = useState<Record<string, number>>({})
  const [note, setNote] = useState('')
  useEffect(() => { if (open) { setCounts({ ...stock }); setNote('') } }, [open, stock])
  const diffs = useMemo(() => Object.entries(counts).map(([size, c]) => ({ size, qty: c - (stock[size] ?? 0) })).filter((d) => d.qty !== 0), [counts, stock])

  const save = async () => {
    try {
      await mut.mutateAsync({ lines: diffs, kind: 'adjustment', note: note || 'Conteo físico' })
      toast.success('Existencias ajustadas')
      onClose()
    } catch (e) { toast.error(errorMessage(e)) }
  }

  return (
    <Sheet open={open} onClose={onClose} title="Ajustar existencias"
      footer={<Button className="w-full" disabled={!diffs.length || !note.trim()} loading={mut.isPending} onClick={save}>Guardar ajuste</Button>}>
      <p className="text-sm text-graphite mb-3">Cuenta los pares que hay en físico y corrige el número. Queda registrado como ajuste, con su motivo.</p>
      <ul className="divide-y divide-rule">
        {sortSizes(Object.keys(counts)).map((s) => {
          const d = counts[s] - (stock[s] ?? 0)
          return (
            <li key={s} className="flex items-center gap-3 py-2">
              <span className="grid size-11 place-items-center rounded-md bg-mist font-bold text-lg">{s}</span>
              <span className={clsx('text-sm w-16 tabular-nums', d > 0 ? 'text-ok' : d < 0 ? 'text-signal' : 'text-graphite')}>{d === 0 ? 'igual' : d > 0 ? `+${d}` : d}</span>
              <div className="ml-auto"><Stepper value={counts[s]} onChange={(n) => setCounts((c) => ({ ...c, [s]: n }))} label={`Conteo talla ${s}`} /></div>
            </li>
          )
        })}
      </ul>
      <Field label="Motivo" className="mt-4"><Input required value={note} onChange={(e) => setNote(e.target.value)} placeholder="Conteo físico, par dañado, regalo…" /></Field>
    </Sheet>
  )
}

// ---------------------------------------------------------------- Fotos

function PhotosSheet({ open, onClose, storeId, variantId, photos }: { open: boolean; onClose: () => void; storeId: string; variantId: string; photos: VariantPhoto[] }) {
  const add = useAddPhotos(storeId, variantId)
  const del = useDeletePhoto(storeId, variantId)
  const qc = useQueryClient()
  const [files, setFiles] = useState<Blob[]>([])
  useEffect(() => { if (open) setFiles([]) }, [open])

  const save = async () => {
    try {
      const r = await add.mutateAsync({ files, hasPrimary: photos.length > 0 })
      toast.success(r.embedded === r.total ? 'Fotos agregadas. El fondo de estudio queda listo en unos segundos.' : 'Fotos guardadas. Algunas no se pudieron preparar para la búsqueda; reintenta desde Ajustes.')
      setFiles([])
    } catch (e) { toast.error(errorMessage(e)) }
  }

  return (
    <Sheet open={open} onClose={onClose} title="Fotos"
      footer={files.length ? <Button className="w-full" loading={add.isPending} onClick={save}>Guardar {files.length} {files.length === 1 ? 'foto' : 'fotos'}</Button> : undefined}>
      {photos.length > 0 && (
        <ul className="grid grid-cols-3 gap-2 mb-5">
          {photos.map((p) => (
            <li key={p.id} className="relative aspect-square rounded-md overflow-hidden bg-metal">
              <img src={photoUrl(p.catalog_path ?? p.storage_path)!} alt="" className="size-full object-cover" />
              <StudioBadge status={p.studio_status} className="absolute left-1 bottom-1" small />
              {p.studio_status === 'failed' && (
                <button
                  onClick={() => retryStudio(p.id).then(() => { toast.success('Foto enviada otra vez al estudio'); qc.invalidateQueries({ queryKey: ['variant', variantId] }) }).catch((e) => toast.error(errorMessage(e)))}
                  className="absolute left-1 top-1 rounded-full bg-plate/90 p-1.5 text-ink" aria-label="Reintentar estudio"
                ><RotateCw className="size-3.5" /></button>
              )}
              <button
                onClick={() => { if (confirm('¿Eliminar esta foto?')) del.mutate(p, { onError: (e) => toast.error(errorMessage(e)) }) }}
                className="absolute right-1 top-1 rounded-full bg-ink/70 p-1.5 text-white" aria-label="Eliminar foto"
              ><Trash2 className="size-3.5" /></button>
            </li>
          ))}
        </ul>
      )}
      <PhotoPicker files={files} onChange={setFiles} hint="Más ángulos = mejor búsqueda por foto." />
    </Sheet>
  )
}

// ---------------------------------------------------------------- Editar

function EditSheet({ open, onClose, storeId, product, variant, isOwner }: {
  isOwner: boolean
  open: boolean; onClose: () => void; storeId: string
  product: { id: string; code: number; name: string | null; brand: string | null; category: string | null; gender: string | null; price: number | null; cost: number | null; description: string | null; active: boolean }
  variant: { id: string; color_name: string; price: number | null; active: boolean }
}) {
  const up = useUpdateProduct(storeId)
  const uv = useUpdateVariant(storeId)
  const [f, setF] = useState({ name: '', brand: '', category: '', gender: '', price: '', cost: '', description: '', color_name: '', variantPrice: '' })
  useEffect(() => {
    if (open) setF({
      name: product.name ?? '', brand: product.brand ?? '', category: product.category ?? '', gender: product.gender ?? '',
      price: product.price != null ? String(product.price) : '', cost: product.cost != null ? String(product.cost) : '', description: product.description ?? '',
      color_name: variant.color_name, variantPrice: variant.price != null ? String(variant.price) : '',
    })
  }, [open, product, variant])
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }))

  const save = async () => {
    try {
      await up.mutateAsync({ id: product.id, patch: {
        name: f.name.trim() || null, brand: f.brand.trim() || null, category: f.category || null, gender: f.gender || null,
        price: f.price ? parseFloat(f.price) : null, cost: f.cost ? parseFloat(f.cost) : null, description: f.description.trim() || null,
      } })
      await uv.mutateAsync({ id: variant.id, patch: { color_name: f.color_name.trim(), price: f.variantPrice ? parseFloat(f.variantPrice) : null } })
      toast.success('Cambios guardados')
      onClose()
    } catch (e) { toast.error(errorMessage(e)) }
  }

  const toggle = async (target: 'variant' | 'product', active: boolean) => {
    try {
      if (target === 'variant') await uv.mutateAsync({ id: variant.id, patch: { active } })
      else await up.mutateAsync({ id: product.id, patch: { active } })
      toast.success(active ? 'Visible de nuevo' : 'Oculto')
      onClose()
    } catch (e) { toast.error(errorMessage(e)) }
  }

  return (
    <Sheet open={open} onClose={onClose} title="Editar"
      footer={<Button className="w-full" loading={up.isPending || uv.isPending} onClick={save}>Guardar cambios</Button>}>
      <div className="space-y-4">
        <Field label="Nombre propio (opcional)" hint={`Si lo dejas vacío se muestra como: ${displayName({ category: f.category, gender: f.gender, brand: f.brand })}`}>
          <Input value={f.name} onChange={set('name')} placeholder={displayName({ category: f.category, gender: f.gender, brand: f.brand })} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Marca"><Input value={f.brand} onChange={set('brand')} /></Field>
          <Field label="Precio" hint={isOwner ? undefined : 'Solo la dueña cambia precios'}><Input type="number" step="0.01" min="0" inputMode="decimal" value={f.price} onChange={set('price')} disabled={!isOwner} /></Field>
          <Field label="Tipo"><Select value={f.category} onChange={set('category')}><option value="">Sin tipo</option>{CATEGORIES.map((c) => <option key={c}>{c}</option>)}</Select></Field>
          <Field label="Para"><Select value={f.gender} onChange={set('gender')}><option value="">Sin definir</option>{GENDERS.map((g) => <option key={g}>{g}</option>)}</Select></Field>
          {isOwner && <Field label="Costo"><Input type="number" step="0.01" min="0" inputMode="decimal" value={f.cost} onChange={set('cost')} /></Field>}
        </div>
        <Field label="Descripción"><Input value={f.description} onChange={set('description')} /></Field>
        <hr className="border-rule" />
        <Field label="Nombre de este color"><Input value={f.color_name} onChange={set('color_name')} /></Field>
        {isOwner && <Field label="Precio distinto para este color" hint="Déjalo vacío para usar el precio del modelo."><Input type="number" step="0.01" min="0" inputMode="decimal" value={f.variantPrice} onChange={set('variantPrice')} /></Field>}
        <hr className="border-rule" />
        <div className="space-y-2">
          {isOwner && <>
          <Button variant="secondary" className="w-full" onClick={() => toggle('variant', !variant.active)}>{variant.active ? `Ocultar color ${variant.color_name}` : `Mostrar color ${variant.color_name}`}</Button>
          <Button variant="danger" className="w-full" onClick={() => toggle('product', !product.active)}>{product.active ? 'Ocultar todo el modelo' : 'Mostrar todo el modelo'}</Button>
          </>}
          <p className="text-xs text-graphite">Ocultar no borra el historial de ventas ni movimientos.</p>
        </div>
      </div>
    </Sheet>
  )
}

// ---------------------------------------------------------------- Agregar color

function AddColorSheet({ open, onClose, storeId, productId, sizes, gender }: { open: boolean; onClose: () => void; storeId: string; productId: string; sizes: string[]; gender: string | null }) {
  const mut = useAddVariant(storeId, productId)
  const nav = useNavigate()
  const [v, setV] = useState<NewVariantInput>(emptyVariant())
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (open) setV({ ...emptyVariant(), stock: Object.fromEntries(sizes.map((s) => [s, 0])) }) }, [open])

  const save = async () => {
    const err = validateVariant(v)
    if (err) return toast.error(err)
    try {
      const id = await mut.mutateAsync(v)
      toast.success(`Color ${v.color_name} agregado`)
      onClose()
      nav(`/inventario/${id}`, { replace: true })
    } catch (e) { toast.error(errorMessage(e)) }
  }

  return (
    <Sheet open={open} onClose={onClose} title="Agregar color"
      footer={<Button className="w-full" loading={mut.isPending} onClick={save}>Guardar color</Button>}>
      <VariantEditor value={v} onChange={setV} index={0} gender={gender} />
    </Sheet>
  )
}

// ---------------------------------------------------------------- Matriz color × talla

function ColorSizeMatrix({ siblings, matrix, current }: { siblings: { id: string; color_name: string; color_hex: string | null }[]; matrix: Record<string, Record<string, number>>; current: string }) {
  const sizes = sortSizes([...new Set(Object.values(matrix).flatMap((m) => Object.keys(m)))])
  if (!sizes.length) return null
  return (
    <section className="card p-5">
      <h2 className="text-lg font-bold">Existencias por color</h2>
      <p className="text-sm text-graphite mb-3">Cada talla va con su color. Toca un color para verlo.</p>
      <div className="-mx-5 overflow-x-auto px-5">
        <table className="w-full border-separate border-spacing-1 text-sm">
          <thead>
            <tr>
              <th className="text-left font-semibold text-graphite pr-2">Color</th>
              {sizes.map((s) => <th key={s} className="min-w-10 font-bold tabular-nums">{s}</th>)}
            </tr>
          </thead>
          <tbody>
            {siblings.map((v) => (
              <tr key={v.id}>
                <td className="pr-2">
                  <Link to={`/inventario/${v.id}`} replace className={clsx('inline-flex items-center gap-2 rounded-full h-9 pl-1.5 pr-3 font-semibold whitespace-nowrap', v.id === current ? 'bg-ink text-white' : 'bg-mist')}>
                    <ColorDot hex={v.color_hex} className="size-6" />{v.color_name}
                  </Link>
                </td>
                {sizes.map((s) => {
                  const q = matrix[v.id]?.[s] ?? 0
                  return (
                    <td key={s} className={clsx('h-9 min-w-10 rounded-[10px] text-center font-bold tabular-nums', q > 1 ? 'bg-lime text-ink' : q === 1 ? 'bg-signal/10 text-signal' : 'hatch bg-mist text-steel')}>
                      {q > 0 ? q : '–'}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

// ---------------------------------------------------------------- Estado del estudio

function StudioBadge({ status, className, small }: { status: VariantPhoto['studio_status']; className?: string; small?: boolean }) {
  if (status !== 'pending' && status !== 'processing' && status !== 'failed') return null
  const failed = status === 'failed'
  return (
    <span className={clsx(
      'inline-flex items-center gap-1 rounded-full font-semibold shadow-soft',
      small ? 'px-1.5 py-0.5 text-[0.65rem]' : 'px-3 py-1.5 text-sm',
      failed ? 'bg-signal text-white' : 'bg-ink/85 text-white',
      className,
    )}>
      <Sparkles className={clsx(small ? 'size-3' : 'size-4', !failed && 'animate-pulse')} />
      {failed ? 'Sin estudio' : small ? 'Mejorando' : 'Mejorando la foto…'}
    </span>
  )
}
