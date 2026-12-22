import { useState } from 'react'
import clsx from 'clsx'
import { Plus, Trash2 } from 'lucide-react'
import { COLOR_SWATCHES, SIZE_PRESETS, sortSizes } from '../lib/format'
import type { NewVariantInput } from '../lib/queries'
import { PhotoPicker } from './PhotoPicker'
import { ColorDot, Input, Stepper } from './ui'

export function emptyVariant(): NewVariantInput {
  return { color_name: '', color_hex: null, photos: [], stock: {} }
}

/** Editor de una variante de color: color, fotos y pares por talla. */
export function VariantEditor({
  value, onChange, onRemove, index,
}: { value: NewVariantInput; onChange: (v: NewVariantInput) => void; onRemove?: () => void; index: number }) {
  const [customSize, setCustomSize] = useState('')
  const sizes = sortSizes(Object.keys(value.stock))
  const pairs = Object.values(value.stock).reduce((a, b) => a + b, 0)

  const setStock = (size: string, qty: number) => onChange({ ...value, stock: { ...value.stock, [size]: qty } })
  const applyPreset = (preset: string[]) => {
    const next = { ...value.stock }
    preset.forEach((s) => { if (!(s in next)) next[s] = 0 })
    onChange({ ...value, stock: next })
  }
  const removeSize = (s: string) => {
    const next = { ...value.stock }
    delete next[s]
    onChange({ ...value, stock: next })
  }
  const addCustom = () => {
    const s = customSize.trim().replace(',', '.')
    if (!s) return
    setStock(s, value.stock[s] ?? 0)
    setCustomSize('')
  }

  return (
    <section className="card">
      <div className="flex items-center justify-between px-4 pt-4">
        <h3 className="font-semibold flex items-center gap-2">
          <ColorDot hex={value.color_hex} className="size-4" />
          <span><span className="text-graphite font-medium">Color {index + 1} · </span>{value.color_name || 'elige el color'}</span>
        </h3>
        {onRemove && (
          <button type="button" onClick={onRemove} className="p-2 -mr-2 text-graphite hover:text-signal" aria-label="Quitar este color">
            <Trash2 className="size-4" />
          </button>
        )}
      </div>

      <div className="p-4 space-y-5">
        {/* Color */}
        <div>
          <span className="block text-sm font-medium mb-2">Color</span>
          <div className="flex flex-wrap gap-2 mb-2">
            {COLOR_SWATCHES.map((c) => {
              const sel = value.color_name === c.name
              return (
                <button
                  key={c.name}
                  type="button"
                  onClick={() => onChange({ ...value, color_name: c.name, color_hex: c.hex })}
                  aria-pressed={sel}
                  title={c.name}
                  className={clsx('size-9 rounded-full grid place-items-center ring-offset-2 ring-offset-plate', sel ? 'ring-2 ring-cobalt' : 'ring-1 ring-ink/15')}
                  style={{ background: c.hex }}
                >
                  <span className="sr-only">{c.name}</span>
                </button>
              )
            })}
          </div>
          <Input
            value={value.color_name}
            onChange={(e) => onChange({ ...value, color_name: e.target.value, color_hex: COLOR_SWATCHES.find((c) => c.name.toLowerCase() === e.target.value.toLowerCase())?.hex ?? value.color_hex })}
            placeholder="O escribe el color: Negro con blanco, Animal print…"
            aria-label="Nombre del color"
            required
          />
        </div>

        {/* Fotos */}
        <div>
          <span className="block text-sm font-semibold mb-2">Fotos de {value.color_name || 'este color'}</span>
          <PhotoPicker
            files={value.photos}
            onChange={(photos) => onChange({ ...value, photos })}
            hint="2 o 3 fotos desde ángulos distintos (lado, frente, suela) hacen que la búsqueda por foto acierte más."
          />
        </div>

        {/* Tallas */}
        <div>
          <div className="flex items-baseline justify-between mb-2">
            <span className="text-sm font-semibold">Tallas en {value.color_name || 'este color'}</span>
            <span className="text-sm text-graphite tabular-nums">{pairs} {pairs === 1 ? 'par' : 'pares'}</span>
          </div>
          <div className="flex flex-wrap gap-2 mb-3">
            {SIZE_PRESETS.map((p) => (
              <button key={p.label} type="button" onClick={() => applyPreset(p.sizes)} className="h-9 rounded-full bg-mist px-4 text-sm font-semibold hover:bg-rule">
                + {p.label} <span className="text-graphite">{p.sizes[0]}–{p.sizes[p.sizes.length - 1]}</span>
              </button>
            ))}
          </div>

          {sizes.length > 0 && (
            <ul className="divide-y divide-rule mb-3">
              {sizes.map((s) => (
                <li key={s} className="flex items-center gap-3 py-2">
                  <span className="grid size-11 place-items-center rounded-md bg-mist font-bold text-lg">{s}</span>
                  <Stepper value={value.stock[s]} onChange={(n) => setStock(s, n)} label={`Pares talla ${s}`} />
                  <button type="button" onClick={() => removeSize(s)} className="ml-auto p-2 text-steel hover:text-signal" aria-label={`Quitar talla ${s}`}>
                    <Trash2 className="size-4" />
                  </button>
                </li>
              ))}
            </ul>
          )}

          <div className="flex gap-2">
            <Input
              value={customSize}
              onChange={(e) => setCustomSize(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addCustom() } }}
              placeholder="Otra talla, ej. 37.5"
              inputMode="decimal"
              className="flex-1"
              aria-label="Agregar talla"
              maxLength={10}
            />
            <button type="button" onClick={addCustom} className="h-12 px-5 rounded-full bg-ink text-white font-semibold inline-flex items-center gap-1">
              <Plus className="size-4" /> Talla
            </button>
          </div>
        </div>
      </div>
    </section>
  )
}

export function validateVariant(v: NewVariantInput): string | null {
  if (!v.color_name.trim()) return 'Falta el color'
  if (v.photos.length === 0) return `Agrega al menos una foto de ${v.color_name}`
  return null
}
