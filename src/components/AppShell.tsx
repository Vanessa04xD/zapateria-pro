import { Link, NavLink, Outlet } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { CloudOff, RefreshCw } from 'lucide-react'
import { syncPending, useOnline, usePendingSales } from '../lib/offline'
import clsx from 'clsx'
import { Boxes, Camera, ReceiptText, Settings, ShoppingBag } from 'lucide-react'
import { useEffect, type ReactNode } from 'react'
import { useSession } from '../lib/session'
import { useCart } from '../lib/cart'
import { shouldAutoDownload, warmUpModel } from '../lib/embeddings'
import { indexCleanPhotos, reindexPhotos } from '../lib/queries'

const NAV = [
  { to: '/inventario', label: 'Inventario', icon: Boxes },
  { to: '/vender', label: 'Vender', icon: ShoppingBag, cart: true },
  { to: '/buscar', label: 'Foto', long: 'Buscar por foto', icon: Camera, primary: true },
  { to: '/ventas', label: 'Ventas', icon: ReceiptText },
  { to: '/ajustes', label: 'Ajustes', icon: Settings },
]

export function AppShell() {
  const { current } = useSession()
  const cart = useCart()

  // El modelo de búsqueda por foto se descarga en segundo plano (solo con WiFi)
  useEffect(() => {
    const t = setTimeout(() => { if (shouldAutoDownload()) warmUpModel() }, 2500)
    return () => clearTimeout(t)
  }, [])

  // Las fotos que el servidor ya dejó con fondo de estudio también se usan para buscar
  const storeId = current?.store.id
  useEffect(() => {
    if (!storeId) return
    const run = async () => {
      // Solo con WiFi: calcular huellas descarga el modelo (unos 45 MB la primera vez)
      if (document.visibilityState !== 'visible' || !shouldAutoDownload()) return
      // Primero las fotos con huella vieja (otro modelo), luego las huellas de las fotos de estudio
      await reindexPhotos(storeId, () => {}, 15).catch(() => {})
      await indexCleanPhotos(storeId).catch(() => {})
    }
    const t = setTimeout(run, 6000)
    const i = setInterval(run, 90_000)
    return () => { clearTimeout(t); clearInterval(i) }
  }, [storeId])

  return (
    <div className="min-h-dvh md:grid md:grid-cols-[248px_1fr]">
      {/* Barra lateral (escritorio) */}
      <aside className="hidden md:flex flex-col gap-1 p-4 sticky top-0 h-dvh">
        <div className="card flex flex-col gap-1 p-3 h-full">
          <div className="px-3 pt-2 pb-5">
            <div className="flex items-center gap-2">
              <span className="grid size-8 place-items-center rounded-full bg-ink text-lime text-sm font-black">H</span>
              <span className="text-xl font-bold tracking-tight">Horma</span>
            </div>
            <div className="text-sm text-graphite truncate mt-2">{current?.store.name}</div>
          </div>
          {NAV.map((n) => (
            <NavLink key={n.to} to={n.to}
              className={({ isActive }) => clsx('flex items-center gap-3 rounded-full px-4 h-11 font-semibold', isActive ? 'bg-ink text-white' : 'text-graphite hover:bg-mist hover:text-ink')}>
              <n.icon className="size-5" />
              <span className="flex-1">{n.long ?? n.label}</span>
              {n.cart && cart.count > 0 && <span className="rounded-full bg-lime px-2 text-xs font-bold text-ink">{cart.count}</span>}
            </NavLink>
          ))}
        </div>
      </aside>

      <main className="pb-32 md:pb-10">
        {storeId && <OfflineBar storeId={storeId} />}
        <Outlet />
      </main>

      {/* Barra inferior flotante (móvil) */}
      <nav className="md:hidden fixed inset-x-0 bottom-0 z-30 px-4 safe-bottom pointer-events-none" aria-label="Principal">
        <ul className="pointer-events-auto mx-auto flex max-w-md items-center justify-between rounded-full bg-ink p-1.5 shadow-float">
          {NAV.map((n) => (
            <li key={n.to}>
              <NavLink to={n.to} aria-label={n.long ?? n.label}
                className={({ isActive }) => clsx(
                  'relative flex h-12 items-center justify-center gap-2 rounded-full transition-[background,padding,color] duration-200',
                  n.primary ? 'w-12 bg-lime text-ink' : isActive ? 'bg-plate text-ink px-4' : 'w-12 text-white/60',
                )}>
                {({ isActive }) => (
                  <>
                    <n.icon className="size-5" strokeWidth={2} />
                    {isActive && !n.primary && <span className="text-sm font-bold">{n.label}</span>}
                    {n.cart && cart.count > 0 && (
                      <span className="absolute -top-0.5 -right-0.5 grid min-w-5 h-5 place-items-center rounded-full bg-lime px-1 text-[0.65rem] font-bold text-ink ring-2 ring-ink">{cart.count}</span>
                    )}
                  </>
                )}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  )
}

export function PageHeader({ title, subtitle, description, actions }: { title: string; subtitle?: string; description?: string; actions?: ReactNode }) {
  return (
    <header className="px-5 md:px-8 pt-7 pb-4 flex items-end justify-between gap-4">
      <div className="min-w-0">
        {subtitle && <p className="text-graphite font-medium">{subtitle}</p>}
        <h1 className="text-[1.9rem] md:text-4xl font-bold leading-tight truncate">{title}</h1>
        {description && <p className="text-graphite mt-1 max-w-md">{description}</p>}
      </div>
      {actions && <div className="flex gap-2 shrink-0">{actions}</div>}
    </header>
  )
}

/** Aviso de "sin internet" y de ventas guardadas en el teléfono; las manda solas al volver la señal. */
function OfflineBar({ storeId }: { storeId: string }) {
  const qc = useQueryClient()
  const online = useOnline()
  const pending = usePendingSales(storeId)
  const failed = pending.filter((p) => p.error).length

  useEffect(() => {
    const run = () => { syncPending(qc, storeId).catch(() => {}) }
    run()
    addEventListener('online', run)
    const i = setInterval(run, 60_000)
    return () => { removeEventListener('online', run); clearInterval(i) }
  }, [qc, storeId])

  if (online && pending.length === 0) return null
  return (
    <div className="px-4 md:px-8 pt-3">
      <Link to="/ventas" className={clsx('flex items-center gap-3 rounded-full px-4 py-2.5 text-sm font-semibold', failed ? 'bg-signal text-white' : online ? 'bg-lavender text-ink' : 'bg-ink text-white')}>
        {online ? <RefreshCw className={clsx('size-4 shrink-0', !failed && 'animate-spin')} /> : <CloudOff className="size-4 shrink-0" />}
        <span className="flex-1">
          {!online && 'Sin internet. Puedes seguir vendiendo.'}
          {pending.length > 0 && ` ${pending.length} ${pending.length === 1 ? 'venta guardada' : 'ventas guardadas'} en el teléfono${failed ? `, ${failed} con problema` : online ? ', enviando…' : '.'}`}
        </span>
      </Link>
    </div>
  )
}
