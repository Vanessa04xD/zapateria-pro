import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'
import QRCode from 'qrcode'
import { Copy, ExternalLink, LogOut, Share2 } from 'lucide-react'
import { useSession, useStore } from '../lib/session'
import { reindexPhotos, retryFailedStudio, useUpdateStore } from '../lib/queries'
import { setStudioEnabled, useStudioEnabled, useStudioStatus, warmUpStudio } from '../lib/studio'
import { useModelStatus, warmUpModel, EMBED_MODEL } from '../lib/embeddings'
import { errorMessage } from '../lib/supabase'
import { PageHeader } from '../components/AppShell'
import { Button, Field, Input } from '../components/ui'
import { TeamSection } from '../components/TeamSection'
import { ExportSection } from '../components/ExportSection'

export default function Settings() {
  const store = useStore()
  const { memberships, current, setCurrentStore, signOut, session } = useSession()
  const update = useUpdateStore()
  const model = useModelStatus()
  const [f, setF] = useState({ name: store.name, whatsapp: store.whatsapp ?? '', address: store.address ?? '' })
  const [qr, setQr] = useState<string>('')
  const [reindex, setReindex] = useState<{ done: number; total: number } | null>(null)
  const studio = useStudioStatus()
  const studioOn = useStudioEnabled()

  const catalogUrl = `${location.origin}/c/${store.slug}`

  useEffect(() => { setF({ name: store.name, whatsapp: store.whatsapp ?? '', address: store.address ?? '' }) }, [store])
  useEffect(() => { QRCode.toDataURL(catalogUrl, { margin: 1, width: 480, color: { dark: '#1B2330', light: '#FFFFFF' } }).then(setQr) }, [catalogUrl])

  const save = async () => {
    try {
      await update.mutateAsync({ id: store.id, patch: { name: f.name.trim(), whatsapp: f.whatsapp.replace(/\D/g, '') || null, address: f.address.trim() || null } })
      toast.success('Datos guardados')
    } catch (e) { toast.error(errorMessage(e)) }
  }

  const share = async () => {
    if (navigator.share) await navigator.share({ title: store.name, text: `Mira el catálogo de ${store.name}`, url: catalogUrl }).catch(() => {})
    else { await navigator.clipboard.writeText(catalogUrl); toast.success('Enlace copiado') }
  }

  const runReindex = async () => {
    try {
      setReindex({ done: 0, total: 0 })
      const n = await reindexPhotos(store.id, (done, total) => setReindex({ done, total }))
      toast.success(n ? `${n} fotos listas para la búsqueda` : 'Todas las fotos ya estaban listas')
    } catch (e) { toast.error(errorMessage(e)) } finally { setReindex(null) }
  }

  const isOwner = current?.role === 'owner'

  const [retrying, setRetrying] = useState(false)
  const runRetry = async () => {
    try {
      setRetrying(true)
      const n = await retryFailedStudio(store.id)
      toast.success(n ? `${n} fotos enviadas al estudio` : 'Todas las fotos ya tienen fondo de estudio')
    } catch (e) { toast.error(errorMessage(e)) } finally { setRetrying(false) }
  }

  return (
    <div className="max-w-2xl mx-auto">
      <PageHeader title="Ajustes" subtitle={session?.user.email ?? undefined} />
      <div className="px-4 md:px-8 space-y-5 mb-10">
        {/* Catálogo */}
        <section className="card p-4">
          <h2 className="font-semibold">Catálogo público</h2>
          <p className="text-sm text-graphite mt-1">Se actualiza solo con tu inventario: muestra los zapatos con existencias y solo las tallas disponibles. Tus clientes piden por WhatsApp.</p>
          <div className="flex flex-col sm:flex-row gap-4 mt-4 items-center">
            {qr && <img src={qr} alt="Código QR del catálogo" className="size-40 rounded-md bg-mist p-2" />}
            <div className="flex-1 w-full space-y-2">
              <div className="rounded-md bg-mist px-4 py-3 text-sm font-medium break-all">{catalogUrl}</div>
              <div className="grid grid-cols-3 gap-2">
                <Button variant="secondary" size="sm" onClick={async () => { await navigator.clipboard.writeText(catalogUrl); toast.success('Enlace copiado') }}><Copy className="size-4" /> Copiar</Button>
                <Button variant="secondary" size="sm" onClick={share}><Share2 className="size-4" /> Compartir</Button>
                <Link to={`/c/${store.slug}`} target="_blank"><Button variant="secondary" size="sm" className="w-full"><ExternalLink className="size-4" /> Ver</Button></Link>
              </div>
              {qr && <a href={qr} download={`qr-${store.slug}.png`} className="block text-sm text-cobalt">Descargar QR para imprimir</a>}
            </div>
          </div>
          {isOwner && (
            <label className="flex items-center justify-between gap-3 mt-4 pt-4 border-t border-rule">
              <span className="text-sm">Catálogo visible para clientes</span>
              <input type="checkbox" className="size-5 accent-ink" checked={store.catalog_enabled}
                onChange={(e) => update.mutate({ id: store.id, patch: { catalog_enabled: e.target.checked } }, { onError: (err) => toast.error(errorMessage(err)) })} />
            </label>
          )}
          {isOwner && (
            <label className="flex items-center justify-between gap-3 mt-3">
              <span className="text-sm">Mostrar precios en el catálogo<span className="block text-graphite">Si está apagado, las clientas preguntan el precio por WhatsApp.</span></span>
              <input type="checkbox" className="size-5 accent-ink shrink-0" checked={!!store.catalog_show_prices}
                onChange={(e) => update.mutate({ id: store.id, patch: { catalog_show_prices: e.target.checked } }, { onError: (err) => toast.error(errorMessage(err)) })} />
            </label>
          )}
        </section>

        {/* Datos de la tienda */}
        {isOwner && (
          <section className="card p-4 space-y-4">
            <h2 className="font-semibold">Datos de la tienda</h2>
            <Field label="Nombre"><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
            <Field label="WhatsApp para pedidos" hint="Con código de país, ej. 50370000000"><Input type="tel" value={f.whatsapp} onChange={(e) => setF({ ...f, whatsapp: e.target.value })} /></Field>
            <Field label="Dirección"><Input value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} placeholder="Aparece en el catálogo" /></Field>
            <Button onClick={save} loading={update.isPending}>Guardar datos</Button>
          </section>
        )}

        {isOwner && <TeamSection storeId={store.id} storeName={store.name} />}
        {isOwner && <ExportSection storeId={store.id} storeName={store.name} />}

        {/* Estudio de fotos */}
        <section className="card p-5">
          <h2 className="font-bold text-lg">Estudio de fotos</h2>
          <p className="text-sm text-graphite mt-1">
            Cada foto que guardas se procesa sola en el servidor: quita el fondo y pone el zapato centrado sobre un fondo limpio.
            Tarda unos segundos y puedes seguir usando la app (o cerrarla) mientras tanto.
          </p>
          <div className="flex flex-wrap gap-2 mt-3">
            <Button variant="secondary" size="sm" onClick={runRetry} loading={retrying}>Reintentar fotos sin estudio</Button>
          </div>
          <label className="flex items-start gap-3 mt-4 pt-4 border-t border-rule">
            <input type="checkbox" className="mt-0.5 size-5 accent-ink shrink-0" checked={studioOn} onChange={(e) => { setStudioEnabled(e.target.checked); if (e.target.checked) warmUpStudio() }} />
            <span className="text-sm">
              <span className="font-semibold">Procesar también en este teléfono</span>
              <span className="block text-graphite">Experimental. Más lento y gasta batería; solo si el servidor no está disponible.</span>
              {studioOn && studio.state === 'loading' && <span className="block mt-1">Preparando: {Math.round(studio.progress * 100)}%</span>}
              {studioOn && studio.state === 'error' && <span className="block mt-1 text-signal">No se pudo preparar: {studio.error}</span>}
            </span>
          </label>
        </section>

        {/* Búsqueda por foto */}
        <section className="card p-4">
          <h2 className="font-semibold">Búsqueda por foto</h2>
          <p className="text-sm text-graphite mt-1">
            {model.state === 'ready' && 'Lista en este dispositivo.'}
            {model.state === 'loading' && `Preparando en este dispositivo: ${Math.round(model.progress * 100)}%`}
            {model.state === 'idle' && 'Se prepara sola con WiFi. También puedes prepararla ahora.'}
            {model.state === 'error' && `No se pudo preparar: ${model.error}`}
          </p>
          <div className="flex flex-wrap gap-2 mt-3">
            {model.state !== 'ready' && <Button variant="secondary" size="sm" onClick={warmUpModel} loading={model.state === 'loading'}>Preparar ahora</Button>}
            <Button variant="secondary" size="sm" onClick={runReindex} loading={!!reindex}>
              {reindex ? `Procesando ${reindex.done}/${reindex.total || '…'}` : 'Revisar fotos pendientes'}
            </Button>
          </div>
          <p className="text-xs text-steel mt-3">Modelo: {EMBED_MODEL}</p>
        </section>

        {memberships.length > 1 && (
          <section className="card p-4">
            <h2 className="font-semibold mb-2">Tiendas</h2>
            <ul className="space-y-1">
              {memberships.map((m) => (
                <li key={m.store.id}>
                  <button onClick={() => setCurrentStore(m.store.id)} className={`w-full text-left rounded-md px-3 py-2 ${m.store.id === store.id ? 'bg-ink text-white' : 'hover:bg-ink/5'}`}>
                    {m.store.name} <span className="opacity-60 text-sm">· {m.role === 'owner' ? 'Dueña' : 'Empleado'}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}

        <Button variant="ghost" onClick={signOut}><LogOut className="size-5" /> Cerrar sesión</Button>
      </div>
    </div>
  )
}
