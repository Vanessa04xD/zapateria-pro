import clsx from 'clsx'
import { sortSizes } from '../lib/format'

/**
 * La regla de tallas: el elemento de identidad de Horma.
 * Cada talla es una "marca" del medidor de pies; la cantidad cuelga debajo.
 * - selectable: el usuario toca una talla (venta, filtro)
 * - las tallas sin stock se ven grabadas en gris y no se pueden elegir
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
    <div className="relative -mx-1 overflow-x-auto overscroll-x-contain">
      <ol className="flex min-w-max px-1" aria-label="Tallas">
        {sizes.map((s, i) => {
          const qty = stock[s] ?? 0
          const out = qty <= 0
          const low = !out && qty <= lowAt
          const isSel = selected === s
          const Tag = onSelect ? 'button' : 'div'
          return (
            <li key={s} className="flex">
              <Tag
                {...(onSelect ? { type: 'button' as const, onClick: () => !out && onSelect(s), disabled: out, 'aria-pressed': isSel } : {})}
                className={clsx(
                  'group relative flex flex-col items-center border-t-2',
                  size === 'md' ? 'w-14 pt-2' : 'w-10 pt-1.5',
                  isSel ? 'border-cobalt bg-cobalt text-white' : 'border-ink',
                  onSelect && !out && !isSel && 'hover:bg-ink/5',
                  out && 'text-steel border-steel',
                )}
              >
                {/* marcas de la regla */}
                <span aria-hidden className={clsx('absolute top-0 left-0 w-px', size === 'md' ? 'h-3' : 'h-2', isSel ? 'bg-white' : out ? 'bg-steel' : 'bg-ink')} />
                <span aria-hidden className={clsx('absolute top-0 left-1/2 w-px h-1.5', isSel ? 'bg-white/70' : 'bg-steel')} />
                {i === sizes.length - 1 && <span aria-hidden className={clsx('absolute top-0 right-0 w-px', size === 'md' ? 'h-3' : 'h-2', isSel ? 'bg-white' : 'bg-ink')} />}

                <span className={clsx('wide font-semibold leading-none mt-1.5', size === 'md' ? 'text-lg' : 'text-sm', out && 'line-through decoration-1')}>{s}</span>
                <span
                  className={clsx(
                    'mt-1 mb-1.5 text-xs tabular-nums',
                    isSel ? 'text-white/85' : low ? 'text-signal font-semibold' : out ? 'text-steel' : 'text-graphite',
                  )}
                >
                  {out ? '—' : `${qty} ${size === 'md' ? (qty === 1 ? 'par' : 'pares') : ''}`.trim()}
                </span>
              </Tag>
            </li>
          )
        })}
      </ol>
    </div>
  )
}

/** Versión compacta para tarjetas de inventario: solo tallas disponibles, en línea. */
export function SizeStrip({ stock, lowAt = 1 }: { stock: Record<string, number>; lowAt?: number }) {
  const sizes = sortSizes(Object.keys(stock)).filter((s) => stock[s] > 0)
  if (!sizes.length) return <span className="text-xs font-medium text-signal">Agotado</span>
  return (
    <div className="flex flex-wrap gap-x-2 gap-y-0.5 text-xs tabular-nums">
      {sizes.map((s) => (
        <span key={s} className={clsx(stock[s] <= lowAt ? 'text-signal font-semibold' : 'text-graphite')}>
          {s}<sup className="ml-px text-[0.65rem]">{stock[s]}</sup>
        </span>
      ))}
    </div>
  )
}
