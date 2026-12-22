import clsx from 'clsx'
import { sortSizes } from '../lib/format'

/**
 * Selector de tallas: fichas redondeadas con la talla grande y los pares debajo.
 * Agotadas = rayadas; último par = punto rojo; seleccionada = negra con cantidad en lima.
 */
export function SizeRuler({
  stock, selected, onSelect, size = 'md', showZero = true, lowAt = 1,
}: {
  stock: Record<string, number>
  selected?: string | null
  onSelect?: (size: string) => void
  size?: 'sm' | 'md'
  showZero?: boolean
  lowAt?: number
}) {
  const sizes = sortSizes(Object.keys(stock)).filter((s) => showZero || stock[s] > 0)
  if (!sizes.length) return <p className="text-sm text-graphite">Sin tallas registradas</p>

  return (
    <div className="-mx-1 overflow-x-auto overscroll-x-contain">
      <ol className="flex gap-2 min-w-max px-1 py-1" aria-label="Tallas">
        {sizes.map((s) => {
          const qty = stock[s] ?? 0
          const out = qty <= 0
          const low = !out && qty <= lowAt
          const isSel = selected === s
          const Tag = onSelect ? 'button' : 'div'
          return (
            <li key={s}>
              <Tag
                {...(onSelect ? { type: 'button' as const, onClick: () => !out && onSelect(s), disabled: out, 'aria-pressed': isSel } : {})}
                className={clsx(
                  'relative flex flex-col items-center justify-center rounded-md transition-colors',
                  size === 'md' ? 'w-[60px] h-[68px]' : 'w-12 h-14',
                  isSel ? 'bg-ink text-white' : out ? 'hatch bg-mist text-steel' : 'bg-mist text-ink',
                  onSelect && !out && !isSel && 'hover:bg-lavender',
                )}
              >
                {low && !isSel && <span aria-hidden className="absolute right-1.5 top-1.5 size-1.5 rounded-full bg-signal" />}
                <span className={clsx('display', size === 'md' ? 'text-xl' : 'text-base', out && 'line-through decoration-2')}>{s}</span>
                <span className={clsx('mt-1 text-[0.7rem] font-semibold tabular-nums', isSel ? 'text-lime' : low ? 'text-signal' : 'text-graphite')}>
                  {out ? 'agotado' : `${qty} ${qty === 1 ? 'par' : 'pares'}`}
                </span>
              </Tag>
            </li>
          )
        })}
      </ol>
    </div>
  )
}

/** Versión compacta para tarjetas: solo tallas disponibles. */
export function SizeStrip({ stock, lowAt = 1 }: { stock: Record<string, number>; lowAt?: number }) {
  const sizes = sortSizes(Object.keys(stock)).filter((s) => stock[s] > 0)
  if (!sizes.length) return <span className="inline-flex h-6 items-center rounded-full bg-signal/10 px-2.5 text-xs font-semibold text-signal">Agotado</span>
  return (
    <div className="flex flex-wrap gap-1">
      {sizes.map((s) => (
        <span key={s} className={clsx('inline-flex h-6 items-center rounded-full px-2 text-xs font-semibold tabular-nums', stock[s] <= lowAt ? 'bg-signal/10 text-signal' : 'bg-mist text-ink/70')}>
          {s}
        </span>
      ))}
    </div>
  )
}
