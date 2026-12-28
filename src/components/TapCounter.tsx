import { useRef, useState } from 'react'
import clsx from 'clsx'
import { Minus, Plus, Undo2 } from 'lucide-react'
import { SIZE_PRESETS, sortSizes } from '../lib/format'

/** Tallas sugeridas según para quién es el zapato. */
export function presetFor(gender: string | null | undefined): string[] {
  switch (gender) {
    case 'Dama': return SIZE_PRESETS[0].sizes
    case 'Caballero': return SIZE_PRESETS[1].sizes
    case 'Niña':
    case 'Niño': return SIZE_PRESETS[2].sizes
    default: return ['35', '36', '37', '38', '39', '40', '41', '42', '43', '44']
  }
}

/**
 * Contar tocando: cada toque en una talla suma un par.
 * Pensado para contar con el par en la mano: agarras uno, tocas su talla.
 * El botón − de cada talla resta, y "Deshacer" quita el último toque.
 */
export function TapCounter({
  value, onChange, suggested, label = 'Toca una talla por cada par',
}: {
  value: Record<string, number>
  onChange: (v: Record<string, number>) => void
  suggested: string[]
  label?: string
}) {
  const history = useRef<string[]>([])
  const [custom, setCustom] = useState('')
  const [bump, setBump] = useState<string | null>(null)

  const sizes = sortSizes([...new Set([...suggested, ...Object.keys(value)])])
  const total = Object.values(value).reduce((a, b) => a + b, 0)

  const add = (s: string, d: number) => {
    const n = Math.max(0, (value[s] ?? 0) + d)
    const next = { ...value }
    if (n === 0 && !suggested.includes(s)) delete next[s]
    else next[s] = n
    if (d > 0) {
      history.current.push(s)
      setBump(s)
      setTimeout(() => setBump((b) => (b === s ? null : b)), 180)
      if ('vibrate' in navigator) navigator.vibrate?.(12)
    }
    onChange(next)
  }

  const undo = () => {
    const s = history.current.pop()
    if (s) add(s, -1)
  }

  const addCustom = () => {
    const s = custom.trim().replace(',', '.')
    if (!s) return
    add(s, 1)
    setCustom('')
  }

  return (
    <div>
      <div className="flex items-center justify-between mb-2.5">
        <span className="text-sm font-semibold text-ink/80">{label}</span>
        <div className="flex items-center gap-2">
          <span className="rounded-full bg-ink px-3 h-8 inline-flex items-center text-sm font-bold text-white tabular-nums">{total} {total === 1 ? 'par' : 'pares'}</span>
          <button type="button" onClick={undo} disabled={!history.current.length} className="grid size-8 place-items-center rounded-full bg-mist disabled:opacity-30" aria-label="Deshacer último toque">
            <Undo2 className="size-4" />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-4 sm:grid-cols-5 gap-2">
        {sizes.map((s) => {
          const n = value[s] ?? 0
          return (
            <div key={s} className="relative">
              <button
                type="button"
                onClick={() => add(s, 1)}
                aria-label={`Talla ${s}: ${n} ${n === 1 ? 'par' : 'pares'}. Tocar para sumar uno`}
                className={clsx(
                  'w-full h-[72px] rounded-md flex flex-col items-center justify-center select-none transition-[transform,background] duration-150',
                  n > 0 ? 'bg-ink text-white' : 'bg-mist text-ink',
                  bump === s && 'scale-95',
                )}
              >
                <span className="display text-2xl">{s}</span>
                <span className={clsx('text-xs font-bold mt-1 tabular-nums', n > 0 ? 'text-lime' : 'text-steel')}>{n > 0 ? `${n} ${n === 1 ? 'par' : 'pares'}` : '—'}</span>
              </button>
              {n > 0 && (
                <button type="button" onClick={() => add(s, -1)} aria-label={`Restar un par de talla ${s}`}
                  className="absolute -top-1.5 -right-1.5 grid size-6 place-items-center rounded-full bg-plate text-ink shadow-soft ring-1 ring-rule">
                  <Minus className="size-3.5" />
                </button>
              )}
            </div>
          )
        })}
      </div>

      <div className="flex gap-2 mt-3">
        <input
          value={custom}
          onChange={(e) => setCustom(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addCustom() } }}
          placeholder="Otra talla, ej. 37.5"
          inputMode="decimal"
          maxLength={10}
          aria-label="Agregar otra talla"
          className="flex-1 h-11 rounded-full bg-mist px-4 font-medium placeholder:font-normal placeholder:text-steel focus:outline-none focus:bg-plate focus:ring-2 focus:ring-ink/10"
        />
        <button type="button" onClick={addCustom} className="h-11 px-4 rounded-full bg-mist font-semibold inline-flex items-center gap-1 hover:bg-rule">
          <Plus className="size-4" /> Talla
        </button>
      </div>
    </div>
  )
}
