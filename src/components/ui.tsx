import { useEffect, useRef, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes } from 'react'
import clsx from 'clsx'
import { Loader2, X } from 'lucide-react'
import { photoUrl } from '../lib/supabase'

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger'

export function Button({
  variant = 'primary', size = 'md', loading, className, children, disabled, ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: 'sm' | 'md' | 'lg'; loading?: boolean }) {
  return (
    <button
      {...rest}
      disabled={disabled || loading}
      className={clsx(
        'inline-flex items-center justify-center gap-2 rounded-md font-medium transition-colors select-none',
        'disabled:opacity-50 disabled:pointer-events-none active:translate-y-px',
        size === 'sm' && 'h-9 px-3 text-sm',
        size === 'md' && 'h-11 px-4',
        size === 'lg' && 'h-14 px-6 text-lg wide',
        variant === 'primary' && 'bg-ink text-white hover:bg-ink/90',
        variant === 'secondary' && 'bg-plate text-ink border border-rule hover:border-graphite',
        variant === 'ghost' && 'text-ink hover:bg-ink/5',
        variant === 'danger' && 'bg-plate text-signal border border-signal/40 hover:bg-signal/5',
        className,
      )}
    >
      {loading && <Loader2 className="size-4 animate-spin" aria-hidden />}
      {children}
    </button>
  )
}

export function Field({ label, hint, error, children, className }: { label: string; hint?: string; error?: string; children: ReactNode; className?: string }) {
  return (
    <label className={clsx('block', className)}>
      <span className="block text-sm font-medium mb-1.5">{label}</span>
      {children}
      {error ? <span className="block text-sm text-signal mt-1">{error}</span>
        : hint ? <span className="block text-sm text-graphite mt-1">{hint}</span> : null}
    </label>
  )
}

const inputBase = 'w-full h-11 rounded-md border border-rule bg-plate px-3 text-base placeholder:text-steel focus:border-ink focus:outline-none'

export function Input({ className, ...rest }: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...rest} className={clsx(inputBase, className)} />
}

export function Select({ className, children, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...rest} className={clsx(inputBase, 'appearance-none bg-[length:16px] pr-8', className)}>{children}</select>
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
      className={clsx('inline-block rounded-full ring-1 ring-ink/15 shrink-0', className ?? 'size-3.5')}
      style={{ background: hex ?? 'repeating-linear-gradient(45deg,#ccc 0 3px,#eee 3px 6px)' }}
      aria-hidden
    />
  )
}

export function ShoePhoto({ path, alt, className }: { path: string | null | undefined; alt: string; className?: string }) {
  const url = photoUrl(path)
  return (
    <div className={clsx('bg-metal overflow-hidden', className)}>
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
    <div className="text-center py-16 px-6 max-w-sm mx-auto">
      <div className="ruler-ticks h-3 w-40 mx-auto mb-6 opacity-60" aria-hidden />
      <h2 className="text-xl font-semibold mb-2">{title}</h2>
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
        'm-0 mt-auto w-full max-w-none max-h-[92dvh] rounded-t-lg bg-plate p-0 text-ink backdrop:bg-ink/40',
        'sm:m-auto sm:max-w-lg sm:rounded-lg',
      )}
    >
      <div className="flex flex-col max-h-[92dvh]">
        <div className="flex items-center justify-between px-5 pt-4 pb-3 border-b border-rule">
          <h2 className="text-lg font-semibold">{title}</h2>
          <button onClick={onClose} className="p-2 -mr-2 rounded-md hover:bg-ink/5" aria-label="Cerrar"><X className="size-5" /></button>
        </div>
        <div className="overflow-y-auto px-5 py-4">{children}</div>
        {footer && <div className="px-5 py-3 border-t border-rule safe-bottom">{footer}</div>}
      </div>
    </dialog>
  )
}

export function Stepper({ value, onChange, min = 0, max = 999, label }: { value: number; onChange: (n: number) => void; min?: number; max?: number; label: string }) {
  return (
    <div className="inline-flex items-center rounded-md border border-rule bg-plate" role="group" aria-label={label}>
      <button type="button" className="size-9 text-lg disabled:text-steel" disabled={value <= min} onClick={() => onChange(Math.max(min, value - 1))} aria-label="Restar">−</button>
      <input
        type="number" inputMode="numeric" value={value} min={min} max={max}
        onChange={(e) => { const n = parseInt(e.target.value || '0', 10); onChange(Number.isNaN(n) ? 0 : Math.min(max, Math.max(min, n))) }}
        className="w-10 text-center bg-transparent [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none"
        aria-label={label}
      />
      <button type="button" className="size-9 text-lg disabled:text-steel" disabled={value >= max} onClick={() => onChange(Math.min(max, value + 1))} aria-label="Sumar">+</button>
    </div>
  )
}
