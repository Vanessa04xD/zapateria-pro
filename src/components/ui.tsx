import { useEffect, useRef, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes } from 'react'
import clsx from 'clsx'
import { ChevronDown, Loader2, X } from 'lucide-react'
import { photoUrl } from '../lib/supabase'

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'accent'

export function Button({
  variant = 'primary', size = 'md', loading, className, children, disabled, ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: 'sm' | 'md' | 'lg'; loading?: boolean }) {
  return (
    <button
      {...rest}
      disabled={disabled || loading}
      className={clsx(
        'inline-flex items-center justify-center gap-2 rounded-full font-semibold transition-[background,transform,opacity] select-none',
        'disabled:opacity-40 disabled:pointer-events-none active:scale-[0.98]',
        size === 'sm' && 'h-9 px-4 text-sm',
        size === 'md' && 'h-12 px-5',
        size === 'lg' && 'h-14 px-6 text-[1.05rem]',
        variant === 'primary' && 'bg-ink text-white hover:bg-ink/90',
        variant === 'accent' && 'bg-lime text-ink hover:brightness-95',
        variant === 'secondary' && 'bg-plate text-ink shadow-soft hover:bg-mist',
        variant === 'ghost' && 'text-ink hover:bg-ink/5',
        variant === 'danger' && 'bg-signal/10 text-signal hover:bg-signal/15',
        className,
      )}
    >
      {loading && <Loader2 className="size-4 animate-spin" aria-hidden />}
      {children}
    </button>
  )
}

/** Círculo de acento con icono, para esquinas de tarjetas. */
export function RoundIcon({ children, tone = 'lime', className }: { children: ReactNode; tone?: 'lime' | 'ink' | 'white'; className?: string }) {
  return (
    <span className={clsx('grid size-9 place-items-center rounded-full shrink-0',
      tone === 'lime' && 'bg-lime text-ink', tone === 'ink' && 'bg-ink text-white', tone === 'white' && 'bg-plate text-ink', className)}>
      {children}
    </span>
  )
}

export function Field({ label, hint, error, children, className }: { label: string; hint?: string; error?: string; children: ReactNode; className?: string }) {
  return (
    <label className={clsx('block', className)}>
      <span className="block text-sm font-semibold mb-1.5 text-ink/80">{label}</span>
      {children}
      {error ? <span className="block text-sm text-signal mt-1">{error}</span>
        : hint ? <span className="block text-sm text-graphite mt-1">{hint}</span> : null}
    </label>
  )
}

const inputBase = 'w-full h-12 rounded-md bg-mist px-4 text-base font-medium placeholder:text-steel placeholder:font-normal border border-transparent focus:border-ink/20 focus:bg-plate focus:outline-none transition-colors'

export function Input({ className, ...rest }: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...rest} className={clsx(inputBase, className)} />
}

export function Select({ className, children, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <div className="relative">
      <select {...rest} className={clsx(inputBase, 'appearance-none pr-10', className)}>{children}</select>
      <ChevronDown className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 size-4 text-graphite" aria-hidden />
    </div>
  )
}

export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={clsx('animate-spin text-graphite', className ?? 'size-5')} aria-label="Cargando" />
}

export function PageLoader() {
  return <div className="grid place-items-center py-24"><Spinner className="size-6" /></div>
}

export function ColorDot({ hex, className }: { hex: string | null | undefined; className?: string }) {
  return (
    <span
      className={clsx('inline-block rounded-full ring-1 ring-ink/10 shrink-0', className ?? 'size-3.5')}
      style={{ background: hex ?? 'repeating-linear-gradient(45deg,#ccc 0 3px,#eee 3px 6px)' }}
      aria-hidden
    />
  )
}

export function Pill({ children, tone = 'mist', className }: { children: ReactNode; tone?: 'mist' | 'lavender' | 'lime' | 'signal' | 'ink'; className?: string }) {
  return (
    <span className={clsx('inline-flex items-center gap-1 rounded-full px-2.5 h-6 text-xs font-semibold',
      tone === 'mist' && 'bg-mist text-graphite',
      tone === 'lavender' && 'bg-lavender text-cobalt',
      tone === 'lime' && 'bg-lime text-ink',
      tone === 'signal' && 'bg-signal/10 text-signal',
      tone === 'ink' && 'bg-ink text-white',
      className)}>
      {children}
    </span>
  )
}

export function ShoePhoto({ path, alt, className }: { path: string | null | undefined; alt: string; className?: string }) {
  const url = photoUrl(path)
  return (
    <div className={clsx('bg-mist overflow-hidden', className)}>
      {url ? (
        <img src={url} alt={alt} loading="lazy" decoding="async" className="size-full object-cover" />
      ) : (
        <div className="size-full grid place-items-center text-steel text-xs">Sin foto</div>
      )}
    </div>
  )
}

export function EmptyState({ title, body, action }: { title: string; body: string; action?: ReactNode }) {
  return (
    <div className="text-center py-14 px-6 max-w-sm mx-auto">
      <div className="mx-auto mb-5 flex justify-center gap-1.5" aria-hidden>
        <span className="size-3 rounded-full bg-lime" /><span className="size-3 rounded-full bg-periwinkle" /><span className="size-3 rounded-full bg-ink" />
      </div>
      <h2 className="text-xl font-bold mb-2">{title}</h2>
      <p className="text-graphite mb-6">{body}</p>
      {action}
    </div>
  )
}

/** Hoja inferior en móvil, diálogo centrado en escritorio. Usa <dialog> nativo (foco y Escape accesibles). */
export function Sheet({ open, onClose, title, children, footer }: { open: boolean; onClose: () => void; title: string; children: ReactNode; footer?: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (open && !d.open) d.showModal()
    if (!open && d.open) d.close()
  }, [open])
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => { if (e.target === ref.current) onClose() }}
      className={clsx(
        'm-0 mt-auto w-full max-w-none max-h-[92dvh] rounded-t-[28px] bg-plate p-0 text-ink backdrop:bg-ink/40 backdrop:backdrop-blur-sm',
        'sm:m-auto sm:max-w-lg sm:rounded-[28px]',
      )}
    >
      <div className="flex flex-col max-h-[92dvh]">
        <div className="mx-auto mt-2.5 h-1 w-10 rounded-full bg-rule sm:hidden" aria-hidden />
        <div className="flex items-center justify-between px-5 pt-3 pb-2">
          <h2 className="text-lg font-bold">{title}</h2>
          <button onClick={onClose} className="grid size-9 place-items-center rounded-full bg-mist hover:bg-rule" aria-label="Cerrar"><X className="size-4" /></button>
        </div>
        <div className="overflow-y-auto px-5 py-3">{children}</div>
        {footer && <div className="px-5 pt-3 safe-bottom">{footer}</div>}
      </div>
    </dialog>
  )
}

export function Stepper({ value, onChange, min = 0, max = 999, label }: { value: number; onChange: (n: number) => void; min?: number; max?: number; label: string }) {
  return (
    <div className="inline-flex items-center gap-1 rounded-full bg-mist p-1" role="group" aria-label={label}>
      <button type="button" className="grid size-8 place-items-center rounded-full bg-plate text-lg shadow-soft disabled:opacity-40 disabled:shadow-none" disabled={value <= min} onClick={() => onChange(Math.max(min, value - 1))} aria-label="Restar">−</button>
      <input
        type="number" inputMode="numeric" value={value} min={min} max={max}
        onChange={(e) => { const n = parseInt(e.target.value || '0', 10); onChange(Number.isNaN(n) ? 0 : Math.min(max, Math.max(min, n))) }}
        className="w-9 text-center font-bold bg-transparent [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none focus:outline-none"
        aria-label={label}
      />
      <button type="button" className="grid size-8 place-items-center rounded-full bg-ink text-white text-lg disabled:opacity-40" disabled={value >= max} onClick={() => onChange(Math.min(max, value + 1))} aria-label="Sumar">+</button>
    </div>
  )
}

/** Selector segmentado tipo píldora. */
export function Segmented<T extends string>({ options, value, onChange, className }: { options: { value: T; label: string }[]; value: T; onChange: (v: T) => void; className?: string }) {
  return (
    <div className={clsx('inline-flex rounded-full bg-plate p-1 shadow-soft', className)} role="tablist">
      {options.map((o) => (
        <button key={o.value} role="tab" aria-selected={value === o.value} onClick={() => onChange(o.value)}
          className={clsx('h-9 px-4 rounded-full text-sm font-semibold whitespace-nowrap transition-colors', value === o.value ? 'bg-ink text-white' : 'text-graphite hover:text-ink')}>
          {o.label}
        </button>
      ))}
    </div>
  )
}
