import { lazy, Suspense } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import { useSession } from './lib/session'
import { CartProvider } from './lib/cart'
import { AppShell } from './components/AppShell'
import { PageLoader } from './components/ui'

const Login = lazy(() => import('./pages/Login'))
const Onboarding = lazy(() => import('./pages/Onboarding'))
const Inventory = lazy(() => import('./pages/Inventory'))
const NewProduct = lazy(() => import('./pages/NewProduct'))
const VariantDetail = lazy(() => import('./pages/VariantDetail'))
const PhotoSearch = lazy(() => import('./pages/PhotoSearch'))
const Sell = lazy(() => import('./pages/Sell'))
const Sales = lazy(() => import('./pages/Sales'))
const Settings = lazy(() => import('./pages/Settings'))
const Catalog = lazy(() => import('./pages/Catalog'))
const QuickLoad = lazy(() => import('./pages/QuickLoad'))
const Pending = lazy(() => import('./pages/Pending'))
const AiReview = lazy(() => import('./pages/AiReview'))
const Cash = lazy(() => import('./pages/Cash'))

function Protected() {
  const { session, loading, current } = useSession()
  if (loading) return <PageLoader />
  if (!session) return <Login />
  if (!current) return <Onboarding />
  return (
    <CartProvider storeId={current.store.id}>
      <AppShell />
    </CartProvider>
  )
}

export default function App() {
  return (
    <Suspense fallback={<PageLoader />}>
      <Routes>
        <Route path="/c/:slug" element={<Catalog />} />
        <Route path="/c/:slug/p/:variantId" element={<Catalog />} />
        <Route element={<Protected />}>
          <Route index element={<Navigate to="/inventario" replace />} />
          <Route path="inventario" element={<Inventory />} />
          <Route path="inventario/nuevo" element={<NewProduct />} />
          <Route path="inventario/carga" element={<QuickLoad />} />
          <Route path="inventario/pendientes" element={<Pending />} />
          <Route path="inventario/fotos" element={<AiReview />} />
          <Route path="inventario/:variantId" element={<VariantDetail />} />
          <Route path="buscar" element={<PhotoSearch />} />
          <Route path="vender" element={<Sell />} />
          <Route path="ventas" element={<Sales />} />
          <Route path="ventas/caja" element={<Cash />} />
          <Route path="ajustes" element={<Settings />} />
          <Route path="*" element={<Navigate to="/inventario" replace />} />
        </Route>
      </Routes>
    </Suspense>
  )
}
