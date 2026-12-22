import { NavLink, Outlet } from 'react-router-dom'
import clsx from 'clsx'
import { Boxes, Camera, ReceiptText, Settings, ShoppingBag } from 'lucide-react'
import { useEffect } from 'react'
import { useSession } from '../lib/session'
import { useCart } from '../lib/cart'
import { shouldAutoDownload, warmUpModel } from '../lib/embeddings'

const NAV = [
  { to: '/inventario', label: 'Inventario', icon: Boxes },
  { to: '/vender', label: 'Vender', icon: ShoppingBag, cart: true },
  { to: '/buscar', label: 'Buscar por foto', short: 'Foto', icon: Camera, primary: true },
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

  return (
    <div className="min-h-dvh md:grid md:grid-cols-[232px_1fr]">
      {/* Barra lateral (escritorio) */}
      <aside className="hidden md:flex flex-col gap-1 border-r border-rule bg-plate px-3 py-5 sticky top-0 h-dvh">
        <div className="px-3 mb-6">
          <div className="wide text-xl font-bold tracking-tight">Horma</div>
          <div className="text-sm text-graphite truncate">{current?.store.name}</div>
          <div className="ruler-ticks h-2.5 mt-3 opacity-70" aria-hidden />
        </div>
        {NAV.map((n) => (
          <NavLink
            key={n.to}
            to={n.to}
            className={({ isActive }) => clsx(
              'flex items-center gap-3 rounded-md px-3 h-11 text-[0.95rem]',
              isActive ? 'bg-ink text-white' : 'text-ink hover:bg-ink/5',
            )}
          >
            <n.icon className="size-5" />
            <span className="flex-1">{n.label}</span>
            {n.cart && cart.count > 0 && <span className="rounded-full bg-cobalt px-2 text-xs text-white">{cart.count}</span>}
          </NavLink>
        ))}
      </aside>

      <main className="pb-28 md:pb-10">
        <Outlet />
      </main>

      {/* Barra inferior (móvil) */}
      <nav className="md:hidden fixed inset-x-0 bottom-0 z-30 border-t border-rule bg-plate/95 backdrop-blur safe-bottom" aria-label="Principal">
        <ul className="grid grid-cols-5 items-end">
          {NAV.map((n) => (
            <li key={n.to} className="flex justify-center">
              <NavLink
                to={n.to}
                className={({ isActive }) => clsx(
                  'relative flex flex-col items-center gap-0.5 pt-2 pb-1 text-[0.7rem] w-full',
                  n.primary ? '' : isActive ? 'text-ink font-semibold' : 'text-graphite',
                )}
              >
                {({ isActive }) => n.primary ? (
                  <>
                    <span className={clsx('-mt-6 grid size-14 place-items-center rounded-full shadow-lg ring-4 ring-metal', isActive ? 'bg-cobalt' : 'bg-ink')}>
                      <n.icon className="size-6 text-white" />
                    </span>
                    <span className={clsx(isActive ? 'text-ink font-semibold' : 'text-graphite')}>{n.short}</span>
                  </>
                ) : (
                  <>
                    <n.icon className="size-6" strokeWidth={isActive ? 2.25 : 1.75} />
                    <span>{n.label}</span>
                    {n.cart && cart.count > 0 && (
                      <span className="absolute top-1 right-[calc(50%-1.25rem)] min-w-4 rounded-full bg-cobalt px-1 text-[0.65rem] leading-4 text-white">{cart.count}</span>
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

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: React.ReactNode }) {
  return (
    <header className="px-4 md:px-8 pt-6 pb-4 flex items-end justify-between gap-4">
      <div className="min-w-0">
        <h1 className="text-2xl md:text-3xl font-bold truncate">{title}</h1>
        {subtitle && <p className="text-graphite mt-0.5">{subtitle}</p>}
      </div>
      {actions && <div className="flex gap-2 shrink-0">{actions}</div>}
    </header>
  )
}
