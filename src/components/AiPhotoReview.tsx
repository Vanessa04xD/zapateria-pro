import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import clsx from 'clsx'
import { AlertTriangle, Check, ImageUp, RotateCw, ShieldCheck, Sparkles, Undo2 } from 'lucide-react'
import { AI_MAX_ATTEMPTS, useAiActions, useAiVersions } from '../lib/queries'
import { errorMessage, photoUrl } from '../lib/supabase'
import type { AiVersion, VariantPhoto } from '../lib/types'
import { Button, Spinner } from './ui'
import { useIsOwner } from '../lib/session'
import { prepareMetaAI, shareToMetaAI } from '../lib/metaai'

/**
 * Revisión de la foto de catálogo hecha con IA.
 * La persona pide la generación; luego aprueba, pide otro intento (máx. 3) o sube su propia foto editada.
 */
export function AiPhotoReview({ photo, storeId, compact, category, color }: { photo: VariantPhoto; storeId: string; compact?: boolean; category?: string | null; color?: string | null }) {
  const isOwner = useIsOwner()
  const showVersions = photo.ai_status !== 'none'
  const versions = useAiVersions(photo.id, showVersions)
  const actions = useAiActions(photo.id, photo.variant_id)
  const fileRef = useRef<HTMLInputElement>(null)
  const list = versions.data ?? []
  const ready = list
  const latest = ready.at(-1)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [showOriginal, setShowOriginal] = useState(false)
  useEffect(() => { setSelectedId(null) }, [list.length])
  const selected = ready.find((v) => v.id === selectedId) ?? latest

  // Refresca las versiones cuando termina una generación
  const prevStatus = useRef(photo.ai_status)
  useEffect(() => {
    if (prevStatus.current === 'generating' && photo.ai_status !== 'generating') versions.refetch()
    prevStatus.current = photo.ai_status
  }, [photo.ai_status, versions])

  const retriesLeft = Math.max(0, AI_MAX_ATTEMPTS - photo.ai_attempts)
  const run = (p: Promise<unknown>, ok: string) => p.then(() => toast.success(ok)).catch((e) => toast.error(errorMessage(e)))
  const pickFile = () => fileRef.current?.click()
  const original = photo.original_path ?? photo.storage_path

  const [metaFiles, setMetaFiles] = useState<File[] | null>(null)
  const [metaBusy, setMetaBusy] = useState(false)
  const viaMeta = async () => {
    if (!metaFiles) {
      setMetaBusy(true)
      try { setMetaFiles(await prepareMetaAI(photo.variant_id)) } catch (e) { toast.error(errorMessage(e)) } finally { setMetaBusy(false) }
      return
    }
    try {
      const r = await shareToMetaAI(metaFiles, category, color)
      toast.success(r === 'shared'
        ? 'Elige el chat de Meta AI en WhatsApp. Cuando te dé la foto, guárdala y toca "Subir la mía".'
        : 'Instrucción copiada. Abre Meta AI en WhatsApp, manda las fotos del zapato y pega el texto.', { duration: 9000 })
    } catch (e) {
      if ((e as Error)?.name !== 'AbortError') toast.error(errorMessage(e))
    }
  }
  const metaButton = (
    <Button size="sm" variant="ghost" onClick={viaMeta} loading={metaBusy} className="w-full">
      {metaFiles ? 'Enviar fotos a Meta AI' : 'Hacer gratis con Meta AI (WhatsApp)'}
    </Button>
  )

  const fileInput = (
    <input ref={fileRef} type="file" accept="image/*" className="sr-only"
      onChange={(e) => {
        const f = e.target.files?.[0]
        e.target.value = ''
        if (f) run(actions.uploadManual.mutateAsync({ storeId, file: f }), 'Listo: tu foto quedó como foto de catálogo')
      }} />
  )

  // Los empleados no generan ni aprueban (cuesta dinero): solo ven el estado
  if (!isOwner) {
    if (photo.ai_status === 'approved' || photo.ai_status === 'manual') return null
    return (
      <p className={clsx('flex items-center gap-2 text-sm text-graphite', compact ? '' : 'card p-4')}>
        <Sparkles className="size-4 text-cobalt shrink-0" /> La dueña genera y aprueba las fotos de catálogo con IA.
      </p>
    )
  }

  // Ya aprobada
  if (photo.ai_status === 'approved' || photo.ai_status === 'manual') {
    return (
      <div className={clsx('flex items-center gap-3', compact ? '' : 'card p-4')}>
        <ShieldCheck className="size-5 text-ok shrink-0" />
        <p className="flex-1 text-sm">
          <span className="font-semibold">Foto de catálogo lista</span>
          <span className="block text-graphite">{photo.ai_status === 'manual' ? 'Subida por ti.' : 'Hecha con IA y aprobada por ti.'}</span>
        </p>
        <Button variant="secondary" size="sm" loading={actions.reset.isPending}
          onClick={() => { if (confirm('¿Quitar la foto de catálogo y volver a la de estudio?')) run(actions.reset.mutateAsync(), 'Se volvió a la foto de estudio') }}>
          <Undo2 className="size-4" /> Cambiar
        </Button>
      </div>
    )
  }

  return (
    <section className={clsx(compact ? '' : 'card p-4')}>
      {fileInput}
      <div className="flex items-center gap-2 mb-3">
        <Sparkles className="size-5 text-cobalt" />
        <h3 className="font-bold flex-1">Foto de catálogo con IA</h3>
        {photo.ai_attempts > 0 && <span className="text-xs text-graphite">Intento {photo.ai_attempts} de {AI_MAX_ATTEMPTS}</span>}
      </div>

      {photo.ai_status === 'generating' && (
        <div className="flex items-center gap-3 rounded-md bg-mist p-4 text-sm">
          <Spinner className="size-5" />
          <span><span className="font-semibold">Generando la foto…</span><span className="block text-graphite">Tarda entre 20 y 60 segundos. Puedes seguir usando la app.</span></span>
        </div>
      )}

      {photo.ai_error && photo.ai_status !== 'generating' && (
        <p className="mb-3 rounded-md bg-signal/10 p-3 text-sm text-signal">No se pudo generar: {photo.ai_error}</p>
      )}

      {(photo.ai_status === 'none' || (photo.ai_status === 'failed' && !latest)) && (
        <>
          <p className="text-sm text-graphite mb-3">La IA rehace la foto para el catálogo: sin mano ni fondo, con luz y sombra de estudio. Tú decides si queda.</p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" loading={actions.regenerate.isPending} onClick={() => run(actions.regenerate.mutateAsync(), 'Generando la foto con IA')}>
              <Sparkles className="size-4" /> Generar con IA
            </Button>
            <Button size="sm" variant="secondary" loading={actions.uploadManual.isPending} onClick={pickFile}><ImageUp className="size-4" /> Subir foto editada</Button>
          </div>
          <div className="mt-2">{metaButton}</div>
        </>
      )}

      {selected && photo.ai_status !== 'generating' && (
        <>
          <div className="relative overflow-hidden rounded-md bg-mist">
            <img src={photoUrl(showOriginal ? original : selected.path)!} alt={showOriginal ? 'Foto original' : `Versión ${selected.attempt} con IA`} className="w-full aspect-square object-cover" />
            <button
              onPointerDown={() => setShowOriginal(true)} onPointerUp={() => setShowOriginal(false)} onPointerLeave={() => setShowOriginal(false)}
              className="absolute right-3 top-3 rounded-full bg-plate/90 px-3 py-1.5 text-xs font-semibold shadow-soft select-none"
            >{showOriginal ? 'Original' : 'Mantén para ver la original'}</button>
          </div>
          <CheckBadge v={selected} />

          {ready.length > 1 && (
            <div className="flex gap-2 mt-3">
              {ready.map((v) => (
                <button key={v.id} onClick={() => setSelectedId(v.id)}
                  className={clsx('relative size-16 overflow-hidden rounded-md border-2', v.id === selected.id ? 'border-ink' : 'border-transparent')}
                  aria-label={`Ver intento ${v.attempt}`}>
                  <img src={photoUrl(v.path)!} alt="" className="size-full object-cover" />
                  <span className="absolute left-1 bottom-1 rounded-full bg-ink/80 px-1.5 text-[0.6rem] font-bold text-white">{v.attempt}</span>
                </button>
              ))}
            </div>
          )}

          <div className="grid gap-2 mt-4">
            <Button loading={actions.approve.isPending} onClick={() => run(actions.approve.mutateAsync(selected.id), 'Foto de catálogo aprobada')}>
              <Check className="size-4" /> Usar esta foto
            </Button>
            <div className="grid grid-cols-2 gap-2">
              <Button variant="secondary" size="sm" disabled={retriesLeft === 0} loading={actions.regenerate.isPending}
                onClick={() => run(actions.regenerate.mutateAsync(), 'Generando otro intento')}>
                <RotateCw className="size-4" /> {retriesLeft ? `Otro intento (${retriesLeft})` : 'Sin intentos'}
              </Button>
              <Button variant="secondary" size="sm" loading={actions.uploadManual.isPending} onClick={pickFile}>
                <ImageUp className="size-4" /> Subir la mía
              </Button>
            </div>
            {retriesLeft === 0 && <p className="text-sm text-graphite">Ya se usaron los intentos. Elige una de las versiones o sube tu propia foto editada.</p>}
            {metaButton}
          </div>
        </>
      )}
    </section>
  )
}

function CheckBadge({ v }: { v: AiVersion }) {
  const c = v.check_result
  if (!c || c.same_product == null) {
    return <p className="mt-2 text-sm text-graphite">Revisa que sea el mismo zapato: color, hebillas, costuras y suela.</p>
  }
  if (c.same_product && (c.score ?? 0) >= 80) {
    return <p className="mt-2 flex items-center gap-1.5 text-sm font-medium text-ok"><ShieldCheck className="size-4" /> La revisión automática dice que es el mismo zapato.</p>
  }
  return (
    <p className="mt-2 flex items-start gap-1.5 text-sm font-medium text-signal">
      <AlertTriangle className="size-4 shrink-0 mt-0.5" />
      <span>Posible diferencia{c.differences ? `: ${c.differences}` : ''}. Compárala con la original antes de aprobar.</span>
    </p>
  )
}
