import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { QueryClient } from '@tanstack/react-query'
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client'
import { createSyncStoragePersister } from '@tanstack/query-sync-storage-persister'
import { Toaster } from 'sonner'
import { registerSW } from 'virtual:pwa-register'
import { SessionProvider } from './lib/session'
import App from './App'
import { logError } from './lib/log'
import './index.css'

registerSW({ immediate: true })

// Invitación de empleado (/?invitacion=CODIGO): se guarda antes de iniciar sesión
try {
  const inv = new URLSearchParams(location.search).get('invitacion')
  if (inv) localStorage.setItem('horma.invite', inv.toUpperCase())
} catch { /* sin almacenamiento */ }

// Errores no controlados: quedan registrados para poder diagnosticarlos
window.addEventListener('error', (e) => { void logError('window', e.message || 'Error', { source: e.filename, line: e.lineno }) })
window.addEventListener('unhandledrejection', (e) => { void logError('promise', e.reason instanceof Error ? e.reason.message : String(e.reason)) })

const queryClient = new QueryClient({
  defaultOptions: {
    // gcTime largo: el inventario y la tienda quedan guardados en el teléfono para vender sin internet
    queries: { staleTime: 30_000, retry: 1, refetchOnWindowFocus: true, gcTime: 1000 * 60 * 60 * 24 * 7 },
  },
})

const persister = createSyncStoragePersister({ storage: window.localStorage, key: 'horma.cache' })
// Solo se guarda lo necesario para vender sin internet
const PERSIST = new Set(['memberships', 'inventory'])

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <PersistQueryClientProvider client={queryClient} persistOptions={{
      persister, maxAge: 1000 * 60 * 60 * 24 * 7, buster: 'v1',
      dehydrateOptions: { shouldDehydrateQuery: (q) => q.state.status === 'success' && PERSIST.has(String(q.queryKey[0])) },
    }}>
      <BrowserRouter>
        <SessionProvider>
          <App />
          <Toaster position="top-center" richColors closeButton toastOptions={{ style: { fontFamily: 'inherit' } }} />
        </SessionProvider>
      </BrowserRouter>
    </PersistQueryClientProvider>
  </StrictMode>,
)
