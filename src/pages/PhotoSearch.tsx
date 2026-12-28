import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import clsx from 'clsx'
import { Camera, ImagePlus, Plus, RotateCcw, ShoppingBag } from 'lucide-react'
import { useStore } from '../lib/session'
import { useCart } from '../lib/cart'
import { searchByPhoto, type PhotoMatch } from '../lib/queries'
import { useModelStatus, warmUpModel } from '../lib/embeddings'
import { errorMessage } from '../lib/supabase'
import { money } from '../lib/format'
import { PageHeader } from '../components/AppShell'
import { SizeRuler } from '../components/SizeRuler'
import { Button, ColorDot, ShoePhoto, Spinner } from '../components/ui'

function matchLabel(sim: number): { text: string; tone: string } {
  // Umbrales provisionales para MobileCLIP con fotos reales de tienda (mano, fondo revuelto).
  // Se recalibran con datos del piloto.
  if (sim >= 0.78) return { text: 'Muy parecido', tone: 'text-ok' }
  if (sim >= 0.6) return { text: 'Parecido', tone: 'text-ink' }
  return { text: 'Puede ser', tone: 'text-graphite' }
}

export default function PhotoSearch() {
  const store = useStore()
  const model = useModelStatus()
  const camRef = useRef<HTMLInputElement>(null)
  const galRef = useRef<HTMLInputElement>(null)
  const [preview, setPreview] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [results, setResults] = useState<PhotoMatch[] | null>(null)

  useEffect(() => { warmUpModel() }, [])
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview) }, [preview])

  const run = async (file: File | undefined) => {
    if (!file) return
    setPreview(URL.createObjectURL(file))
    setResults(null)
    setBusy(true)
    try {
      setResults(await searchByPhoto(store.id, file))
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  const reset = () => { setPreview(null); setResults(null) }

  return (
    <div className="max-w-3xl mx-auto">
      <PageHeader title="Buscar por foto" description="Toma una foto del zapato y te mostramos los 3 más parecidos del inventario." />

      <div className="px-4 md:px-8">
        {/* Visor */}
        <div className={clsx('relative rounded-[28px] overflow-hidden bg-ink', preview ? 'aspect-[4/3]' : 'aspect-[4/3] md:aspect-[16/9]')}>
          {preview ? (
            <img src={preview} alt="Foto de búsqueda" className="size-full object-contain" />
          ) : (
            <button onClick={() => camRef.current?.click()} className="size-full flex flex-col items-center justify-center gap-3 text-white">
              <span className="grid size-20 place-items-center rounded-full bg-lime text-ink"><Camera className="size-9" /></span>
              <span className="font-bold text-lg">Tomar foto</span>
              <span className="text-white/60 text-sm px-8 text-center">De lado, con el zapato completo en la imagen</span>
            </button>
          )}
          {/* marcas de encuadre */}
          {!preview && ['left-5 top-5 border-l-2 border-t-2 rounded-tl-xl', 'right-5 top-5 border-r-2 border-t-2 rounded-tr-xl', 'left-5 bottom-5 border-l-2 border-b-2 rounded-bl-xl', 'right-5 bottom-5 border-r-2 border-b-2 rounded-br-xl'].map((c) => (
            <span key={c} aria-hidden className={clsx('absolute size-8 border-white/70', c)} />
          ))}
          {busy && (
            <div className="absolute inset-0 grid place-items-center bg-ink/60 text-white">
              <div className="flex flex-col items-center gap-3">
                <Spinner className="size-8 text-white" />
                <span>{model.state === 'loading' && model.progress < 1 ? `Preparando búsqueda (${Math.round(model.progress * 100)}%)` : 'Buscando…'}</span>
              </div>
            </div>
          )}
        </div>

        <div className="flex gap-2 mt-3">
          {preview ? (
            <>
              <Button className="flex-1" onClick={() => camRef.current?.click()} disabled={busy}><Camera className="size-5" /> Otra foto</Button>
              <Button variant="secondary" onClick={reset} disabled={busy} aria-label="Empezar de nuevo"><RotateCcw className="size-5" /></Button>
            </>
          ) : (
            <Button variant="secondary" className="flex-1" onClick={() => galRef.current?.click()}><ImagePlus className="size-5" /> Elegir de la galería</Button>
          )}
        </div>

        {model.state === 'loading' && !busy && model.progress < 1 && (
          <p className="text-sm text-graphite mt-3">Preparando la búsqueda por foto en este teléfono: {Math.round(model.progress * 100)}%. Solo pasa la primera vez.</p>
        )}
        {model.state === 'error' && (
          <p className="text-sm text-signal mt-3">No se pudo preparar la búsqueda por foto. Revisa la conexión y toma la foto otra vez.</p>
        )}

        <input ref={camRef} type="file" accept="image/*" capture="environment" className="sr-only" onChange={(e) => { run(e.target.files?.[0]); e.target.value = '' }} />
        <input ref={galRef} type="file" accept="image/*" className="sr-only" onChange={(e) => { run(e.target.files?.[0]); e.target.value = '' }} />

        {/* Resultados */}
        {results && (
          <section className="mt-6 mb-8" aria-live="polite">
            {results.length === 0 ? (
              <div className="card p-5 text-center">
                <h2 className="font-semibold">No hay zapatos con fotos para comparar</h2>
                <p className="text-graphite text-sm mt-1 mb-4">Registra zapatos con foto y la búsqueda empezará a funcionar.</p>
                <Link to="/inventario/nuevo"><Button><Plus className="size-5" /> Registrar zapato</Button></Link>
              </div>
            ) : (
              <>
                <h2 className="font-semibold mb-3">Los {results.length} más parecidos</h2>
                <ol className="space-y-3">
                  {results.map((r, i) => <MatchCard key={r.item.variant_id} match={r} rank={i + 1} currency={store.currency} />)}
                </ol>
                <p className="text-sm text-graphite mt-4">
                  ¿Ninguno es? <Link to="/inventario/nuevo" className="text-cobalt font-medium">Regístralo como zapato nuevo</Link>
                </p>
              </>
            )}
          </section>
        )}
      </div>
    </div>
  )
}

function MatchCard({ match, rank, currency }: { match: PhotoMatch; rank: number; currency: string }) {
  const { item, similarity } = match
  const cart = useCart()
  const nav = useNavigate()
  const [size, setSize] = useState<string | null>(null)
  const label = matchLabel(similarity)

  const add = () => {
    if (!size) return
    cart.add({ variant_id: item.variant_id, size, qty: 1, unit_price: item.price ?? 0, needs_price: item.price == null, name: item.name, color_name: item.color_name, photo_path: item.photo_path, max: item.sizes[size] })
    toast.success(`${item.name} talla ${size} en la venta`, { action: { label: 'Ir a vender', onClick: () => nav('/vender') } })
    setSize(null)
  }

  return (
    <li className={clsx('card overflow-hidden', rank === 1 && 'ring-2 ring-ink')}>
      <div className="flex gap-3 p-3">
        <Link to={`/inventario/${item.variant_id}`} className="shrink-0">
          <ShoePhoto path={item.photo_path} alt={`${item.name} ${item.color_name}`} className="size-24 rounded-md" />
        </Link>
        <div className="min-w-0 flex-1">
          <div className={clsx('text-xs font-semibold', label.tone)}>{rank === 1 ? `Mejor coincidencia · ${label.text}` : label.text}</div>
          <Link to={`/inventario/${item.variant_id}`} className="block font-semibold leading-tight truncate mt-0.5">{item.name}</Link>
          <div className="flex items-center gap-1.5 text-sm text-graphite"><ColorDot hex={item.color_hex} className="size-3" /> {item.color_name}</div>
          <div className="font-semibold tabular-nums mt-1">{money(item.price, currency)}</div>
        </div>
      </div>
      <div className="px-3 pb-3">
        <SizeRuler stock={item.sizes} selected={size} onSelect={(s) => setSize(size === s ? null : s)} size="sm" />
        {item.total_qty > 0 ? (
          <Button className="w-full mt-2" disabled={!size} onClick={add}><ShoppingBag className="size-4" />{size ? `Vender talla ${size}` : 'Elige la talla'}</Button>
        ) : (
          <p className="text-sm text-signal font-medium mt-2">Agotado en todas las tallas</p>
        )}
      </div>
    </li>
  )
}
