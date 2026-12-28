import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import clsx from 'clsx'
import { ArrowLeft, Check, Copy, Plus, Sparkles } from 'lucide-react'
import { useStore } from '../lib/session'
import {
  addPairsToVariant, addVariantToProduct, findSimilar, useCreateProduct, type PhotoMatch,
} from '../lib/queries'
import { CATEGORIES, COLOR_SWATCHES, GENDERS, codeLabel, displayName, money } from '../lib/format'
import { errorMessage } from '../lib/supabase'
import { useModelStatus, warmUpModel } from '../lib/embeddings'
import { PhotoPicker } from '../components/PhotoPicker'
import { TapCounter, presetFor } from '../components/TapCounter'
import { SizeRuler } from '../components/SizeRuler'
import { Button, ColorDot, Field, Input, Pill, ShoePhoto } from '../components/ui'

/** Parecido mínimo para preguntar "¿ya está registrado?". Ajustable con datos reales. */
const DUP_THRESHOLD = 0.72

type Step = 'photo' | 'checking' | 'match' | 'details' | 'count' | 'saving' | 'done'
type Target =
  | { kind: 'new' }
  | { kind: 'existing'; match: PhotoMatch }
  | { kind: 'newColor'; match: PhotoMatch }

interface Remembered { category: string; gender: string; brand: string; price: string }
const MEM_KEY = 'horma.quick.fields'
const STATS_KEY = 'horma.quick.stats'

function loadMem(): Remembered {
  try { return { category: '', gender: '', brand: '', price: '', ...JSON.parse(localStorage.getItem(MEM_KEY) ?? '{}') } } catch { return { category: '', gender: '', brand: '', price: '' } }
}
function loadStats(): { day: string; shoes: number; pairs: number } {
  const day = new Date().toDateString()
  try {
    const s = JSON.parse(localStorage.getItem(STATS_KEY) ?? '{}')
    return s.day === day ? s : { day, shoes: 0, pairs: 0 }
  } catch { return { day, shoes: 0, pairs: 0 } }
}

export default function QuickLoad() {
  const store = useStore()
  const qc = useQueryClient()
  const createProduct = useCreateProduct(store.id)
  const model = useModelStatus()

  const [step, setStep] = useState<Step>('photo')
  const [photos, setPhotos] = useState<Blob[]>([])
  const [matches, setMatches] = useState<PhotoMatch[]>([])
  const [target, setTarget] = useState<Target>({ kind: 'new' })
  const [mem, setMem] = useState<Remembered>(loadMem)
  const [color, setColor] = useState<{ name: string; hex: string | null }>({ name: '', hex: null })
  const [stock, setStock] = useState<Record<string, number>>({})
  const [stats, setStats] = useState(loadStats)
  const [last, setLast] = useState<{ label: string; code: number | null; pairs: number; color: string } | null>(null)

  useEffect(() => { warmUpModel() }, [])
  useEffect(() => { localStorage.setItem(MEM_KEY, JSON.stringify(mem)) }, [mem])

  const pairs = Object.values(stock).reduce((a, b) => a + b, 0)
  const gender = target.kind === 'new' ? mem.gender : target.match.item.gender

  const reset = () => {
    setPhotos([]); setMatches([]); setTarget({ kind: 'new' }); setColor({ name: '', hex: null }); setStock({}); setStep('photo')
  }

  // Paso 1 → buscar duplicados
  const checkDuplicates = async () => {
    setStep('checking')
    try {
      const found = await findSimilar(store.id, photos[0], 3)
      const likely = found.filter((m) => m.similarity >= DUP_THRESHOLD)
      if (likely.length) { setMatches(likely); setStep('match'); return }
    } catch {
      toast.message('No se pudo revisar si ya existe. Sigue como zapato nuevo.')
    }
    setTarget({ kind: 'new' })
    setStep('details')
  }

  const save = async () => {
    setStep('saving')
    try {
      let label = '', code: number | null = null, colorName = color.name
      if (target.kind === 'new') {
        const price = mem.price ? parseFloat(mem.price) : null
        const r = await createProduct.mutateAsync({
          input: {
            name: '', brand: mem.brand, category: mem.category, gender: mem.gender, description: '',
            price: price !== null && !Number.isNaN(price) ? price : null, cost: null,
            variants: [{ color_name: color.name, color_hex: color.hex, photos, stock }],
          },
        })
        label = displayName(mem); code = r.code
      } else if (target.kind === 'newColor') {
        await addVariantToProduct(store.id, target.match.item.product_id, { color_name: color.name, color_hex: color.hex, photos, stock })
        label = target.match.item.name; code = target.match.item.code
      } else {
        await addPairsToVariant(store.id, target.match.item.variant_id, stock, photos[0])
        label = target.match.item.name; code = target.match.item.code; colorName = target.match.item.color_name
      }
      const s = { ...stats, shoes: stats.shoes + 1, pairs: stats.pairs + pairs }
      localStorage.setItem(STATS_KEY, JSON.stringify(s))
      setStats(s)
      setLast({ label, code, pairs, color: colorName })
      qc.invalidateQueries({ queryKey: ['inventory', store.id] })
      qc.invalidateQueries({ queryKey: ['variant'] })
      setStep('done')
    } catch (e) {
      toast.error(errorMessage(e))
      setStep('count')
    }
  }

  const detailsValid = target.kind === 'newColor' ? !!color.name.trim() : !!(mem.category && color.name.trim())

  return (
    <div className="max-w-xl mx-auto pb-6">
      <header className="px-5 pt-5 pb-3 flex items-center gap-2">
        <Link to="/inventario" className="grid size-10 place-items-center rounded-full bg-plate shadow-soft" aria-label="Volver al inventario"><ArrowLeft className="size-5" /></Link>
        <div className="flex-1">
          <h1 className="text-2xl font-bold leading-tight">Carga rápida</h1>
          <p className="text-sm text-graphite">Hoy: {stats.shoes} {stats.shoes === 1 ? 'zapato' : 'zapatos'} · {stats.pairs} {stats.pairs === 1 ? 'par' : 'pares'}</p>
        </div>
      </header>

      <Steps step={step} target={target} />

      <div className="px-5 space-y-3">
        {/* 1. Foto */}
        {(step === 'photo' || step === 'checking') && (
          <section className="card p-5">
            <h2 className="font-bold text-lg">Foto del zapato</h2>
            <p className="text-sm text-graphite mb-4">De lado y con el zapato completo. Con la foto revisamos si ya está registrado.</p>
            <PhotoPicker files={photos} onChange={setPhotos} max={3} />
            {model.state === 'loading' && model.progress < 1 && (
              <p className="text-sm text-cobalt font-medium mt-3">Preparando la comparación de fotos: {Math.round(model.progress * 100)}%</p>
            )}
            <Button size="lg" className="w-full mt-4" disabled={!photos.length} loading={step === 'checking'} onClick={checkDuplicates}>
              {step === 'checking' ? 'Revisando si ya existe…' : 'Continuar'}
            </Button>
          </section>
        )}

        {/* 2. ¿Ya está registrado? */}
        {step === 'match' && (
          <section className="card p-5">
            <h2 className="font-bold text-lg">¿Ya está registrado?</h2>
            <p className="text-sm text-graphite mb-4">Encontramos zapatos parecidos. Si es uno de estos, solo sumas los pares.</p>
            <ul className="space-y-3">
              {matches.map((m) => (
                <li key={m.item.variant_id} className="rounded-md bg-mist p-3">
                  <div className="flex gap-3">
                    <ShoePhoto path={m.item.photo_path} alt={m.item.name} className="size-20 rounded-md shrink-0" />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap gap-1 mb-1">
                        <Pill tone="ink">{codeLabel(m.item.code)}</Pill>
                        <Pill tone={m.similarity >= 0.85 ? 'lime' : 'lavender'}>{m.similarity >= 0.85 ? 'Muy parecido' : 'Parecido'}</Pill>
                      </div>
                      <p className="font-bold leading-tight truncate">{m.item.name}</p>
                      <p className="text-sm text-graphite flex items-center gap-1.5"><ColorDot hex={m.item.color_hex} className="size-3" />{m.item.color_name} · {m.item.total_qty} pares · {money(m.item.price, store.currency)}</p>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2 mt-3">
                    <Button size="sm" onClick={() => { setTarget({ kind: 'existing', match: m }); setStep('count') }}><Check className="size-4" /> Es este</Button>
                    <Button size="sm" variant="secondary" onClick={() => { setTarget({ kind: 'newColor', match: m }); setStep('details') }}>Otro color</Button>
                  </div>
                </li>
              ))}
            </ul>
            <Button variant="accent" className="w-full mt-4" onClick={() => { setTarget({ kind: 'new' }); setStep('details') }}>
              <Plus className="size-5" /> No, es un zapato nuevo
            </Button>
          </section>
        )}

        {/* 3. Datos */}
        {step === 'details' && (
          <section className="card p-5 space-y-5">
            {target.kind === 'newColor' ? (
              <div className="rounded-md bg-lavender/60 p-4">
                <p className="text-sm text-ink/60 font-medium">Color nuevo para</p>
                <p className="font-bold">{codeLabel(target.match.item.code)} {target.match.item.name}</p>
              </div>
            ) : (
              <>
                <div>
                  <h2 className="font-bold text-lg">Datos del modelo</h2>
                  <p className="text-sm text-graphite">Se recuerdan para el siguiente zapato.</p>
                </div>
                <ChipGroup label="Tipo" options={CATEGORIES} value={mem.category} onChange={(category) => setMem({ ...mem, category })} />
                <ChipGroup label="Para" options={GENDERS} value={mem.gender} onChange={(g) => setMem({ ...mem, gender: mem.gender === g ? '' : g })} />
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Marca"><Input value={mem.brand} onChange={(e) => setMem({ ...mem, brand: e.target.value })} placeholder="Opcional" /></Field>
                  <Field label="Precio"><Input type="number" inputMode="decimal" step="0.01" min="0" value={mem.price} onChange={(e) => setMem({ ...mem, price: e.target.value })} placeholder="Después" /></Field>
                </div>
              </>
            )}

            <div>
              <span className="block text-sm font-semibold mb-2 text-ink/80">Color</span>
              <div className="flex flex-wrap gap-2 mb-2">
                {COLOR_SWATCHES.map((c) => (
                  <button key={c.name} type="button" title={c.name} aria-pressed={color.name === c.name} onClick={() => setColor({ name: c.name, hex: c.hex })}
                    className={clsx('size-10 rounded-full ring-offset-2 ring-offset-plate', color.name === c.name ? 'ring-2 ring-cobalt' : 'ring-1 ring-ink/10')}
                    style={{ background: c.hex }}>
                    <span className="sr-only">{c.name}</span>
                  </button>
                ))}
              </div>
              <Input value={color.name} onChange={(e) => setColor({ name: e.target.value, hex: COLOR_SWATCHES.find((c) => c.name.toLowerCase() === e.target.value.toLowerCase())?.hex ?? color.hex })} placeholder="O escribe el color" aria-label="Color" />
            </div>

            {target.kind === 'new' && (
              <div className="rounded-md bg-mist p-3 text-sm">
                Se guardará como <strong>{mem.category ? displayName(mem) : '…'}</strong>{color.name && <> · {color.name}</>}
              </div>
            )}

            <Button size="lg" className="w-full" disabled={!detailsValid} onClick={() => setStep('count')}>
              {detailsValid ? 'Contar pares' : target.kind === 'new' && !mem.category ? 'Elige el tipo' : 'Elige el color'}
            </Button>
          </section>
        )}

        {/* 4. Contar */}
        {(step === 'count' || step === 'saving') && (
          <section className="card p-5">
            <div className="flex items-center gap-3 mb-4">
              <ShoePhoto path={target.kind === 'new' ? null : target.match.item.photo_path} alt="" className={clsx('size-14 rounded-md shrink-0', target.kind === 'new' && 'hidden')} />
              <div className="min-w-0">
                <p className="text-sm text-graphite font-medium">
                  {target.kind === 'existing' ? 'Sumando pares a' : target.kind === 'newColor' ? 'Color nuevo' : 'Zapato nuevo'}
                </p>
                <p className="font-bold leading-tight truncate">
                  {target.kind === 'new' ? displayName(mem) : `${codeLabel(target.match.item.code)} ${target.match.item.name}`}
                </p>
                <p className="text-sm text-graphite flex items-center gap-1.5">
                  <ColorDot hex={target.kind === 'existing' ? target.match.item.color_hex : color.hex} className="size-3" />
                  {target.kind === 'existing' ? target.match.item.color_name : color.name}
                </p>
              </div>
            </div>
            {target.kind === 'existing' && Object.keys(target.match.item.sizes).length > 0 && (
              <div className="mb-4">
                <p className="text-sm font-semibold text-ink/80 mb-1.5">Ya había</p>
                <SizeRuler stock={target.match.item.sizes} size="sm" showZero={false} />
              </div>
            )}
            <TapCounter value={stock} onChange={setStock} suggested={presetFor(gender)} />
            <Button size="lg" className="w-full mt-5" disabled={pairs === 0} loading={step === 'saving'} onClick={save}>
              {step === 'saving' ? 'Guardando…' : `Guardar ${pairs} ${pairs === 1 ? 'par' : 'pares'}`}
            </Button>
          </section>
        )}

        {/* 5. Listo */}
        {step === 'done' && last && (
          <section className="card p-6 text-center">
            <span className="mx-auto grid size-14 place-items-center rounded-full bg-lime"><Check className="size-7" /></span>
            <p className="text-graphite mt-4">Etiqueta para el zapato</p>
            <p className="display text-6xl mt-1">{codeLabel(last.code)}</p>
            <p className="font-bold mt-3">{last.label}</p>
            <p className="text-graphite">{last.color} · {last.pairs} {last.pairs === 1 ? 'par' : 'pares'}</p>
            {last.code && (
              <button className="mt-3 inline-flex items-center gap-1.5 text-sm font-semibold text-cobalt" onClick={() => navigator.clipboard?.writeText(codeLabel(last.code)).then(() => toast.success('Código copiado'))}>
                <Copy className="size-4" /> Copiar código
              </button>
            )}
            <Button size="lg" variant="accent" className="w-full mt-5" onClick={reset}><Sparkles className="size-5" /> Siguiente zapato</Button>
            <Link to="/inventario/pendientes" className="block text-sm text-graphite mt-3">Ver pendientes de completar</Link>
          </section>
        )}
      </div>
    </div>
  )
}

function Steps({ step, target }: { step: Step; target: Target }) {
  const order: { key: string; label: string; on: Step[] }[] = [
    { key: 'photo', label: 'Foto', on: ['photo', 'checking'] },
    { key: 'match', label: 'Revisar', on: ['match'] },
    { key: 'details', label: 'Datos', on: ['details'] },
    { key: 'count', label: 'Pares', on: ['count', 'saving'] },
  ]
  const steps = target.kind === 'existing' ? order.filter((o) => o.key !== 'details') : order
  const idx = step === 'done' ? steps.length : steps.findIndex((s) => s.on.includes(step))
  return (
    <ol className="flex gap-1.5 px-5 mb-4" aria-label="Pasos">
      {steps.map((s, i) => (
        <li key={s.key} className="flex-1">
          <div className={clsx('h-1.5 rounded-full', i < idx ? 'bg-ink' : i === idx ? 'bg-lime' : 'bg-rule')} />
          <span className={clsx('block text-xs font-semibold mt-1', i === idx ? 'text-ink' : 'text-graphite')}>{s.label}</span>
        </li>
      ))}
    </ol>
  )
}

function ChipGroup({ label, options, value, onChange }: { label: string; options: string[]; value: string; onChange: (v: string) => void }) {
  return (
    <div>
      <span className="block text-sm font-semibold mb-2 text-ink/80">{label}</span>
      <div className="flex flex-wrap gap-2">
        {options.map((o) => (
          <button key={o} type="button" aria-pressed={value === o} onClick={() => onChange(o)}
            className={clsx('h-10 rounded-full px-4 text-sm font-semibold', value === o ? 'bg-ink text-white' : 'bg-mist text-ink/80')}>{o}</button>
        ))}
      </div>
    </div>
  )
}

