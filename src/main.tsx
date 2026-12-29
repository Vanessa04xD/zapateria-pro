import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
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
    queries: { staleTime: 30_000, retry: 1, refetchOnWindowFocus: true },
  },
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <SessionProvider>
          <App />
          <Toaster position="top-center" richColors closeButton toastOptions={{ style: { fontFamily: 'inherit' } }} />
        </SessionProvider>
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
)
