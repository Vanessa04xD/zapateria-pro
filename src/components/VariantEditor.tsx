import clsx from 'clsx'
import { Trash2 } from 'lucide-react'
import { COLOR_SWATCHES } from '../lib/format'
import type { NewVariantInput } from '../lib/queries'
import { PhotoPicker } from './PhotoPicker'
import { ColorDot, Input } from './ui'
import { TapCounter, presetFor } from './TapCounter'

export function emptyVariant(): NewVariantInput {
  return { color_name: '', color_hex: null, photos: [], stock: {} }
}

/** Editor de una variante de color: color, fotos y pares por talla. */
export function VariantEditor({
  value, onChange, onRemove, index, gender,
}: { value: NewVariantInput; onChange: (v: NewVariantInput) => void; onRemove?: () => void; index: number; gender?: string | null }) {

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
        <TapCounter
          value={value.stock}
          onChange={(stock) => onChange({ ...value, stock })}
          suggested={presetFor(gender)}
          label={`Pares en ${value.color_name || 'este color'}: toca la talla por cada par`}
        />
      </div>
    </section>
  )
}

export function validateVariant(v: NewVariantInput): string | null {
  if (!v.color_name.trim()) return 'Falta el color'
  if (v.photos.length === 0) return `Agrega al menos una foto de ${v.color_name}`
  return null
}
