import { useEffect, useRef, useState } from 'react'
import { Camera, ImagePlus, Lightbulb, Sparkles, X } from 'lucide-react'
import { processPhoto, studioEnabled, useStudioStatus, warmUpStudio } from '../lib/studio'
import { Spinner } from './ui'

/**
 * Captura de fotos. En el teléfono abre la cámara trasera; en escritorio, el selector de archivos.
 * El fondo de estudio lo pone el servidor después de guardar (o el teléfono, si se activó en Ajustes).
 */
export function PhotoPicker({ files, onChange, max = 4, hint }: { files: Blob[]; onChange: (f: Blob[]) => void; max?: number; hint?: string }) {
  const camRef = useRef<HTMLInputElement>(null)
  const galRef = useRef<HTMLInputElement>(null)
  const studio = useStudioStatus()

  useEffect(() => { if (studioEnabled()) warmUpStudio() }, [])

  const add = (list: FileList | null) => {
    if (!list) return
    onChange([...files, ...Array.from(list)].slice(0, max))
  }

  return (
    <div>
      <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
        {files.map((f, i) => (
          <Thumb key={i + '-' + f.size} file={f} primary={i === 0} onRemove={() => onChange(files.filter((_, j) => j !== i))} index={i} />
        ))}
        {files.length < max && (
          <>
            <button type="button" onClick={() => camRef.current?.click()}
              className="aspect-square rounded-md bg-ink text-white flex flex-col items-center justify-center gap-1 font-semibold">
              <Camera className="size-6" />
              <span className="text-xs">Tomar foto</span>
            </button>
            {files.length === 0 && (
              <button type="button" onClick={() => galRef.current?.click()}
                className="aspect-square rounded-md bg-mist flex flex-col items-center justify-center gap-1 font-semibold text-ink/70 hover:bg-rule">
                <ImagePlus className="size-6" />
                <span className="text-xs">Galería</span>
              </button>
            )}
          </>
        )}
      </div>
      {studioEnabled() && studio.state === 'loading' && studio.progress < 1 && (
        <p className="text-sm text-cobalt font-medium mt-2 flex items-center gap-1.5">
          <Sparkles className="size-4" /> Preparando el estudio de fotos: {Math.round(studio.progress * 100)}% (solo la primera vez)
        </p>
      )}
      {studioEnabled() && studio.state === 'error' && (
        <p className="text-sm text-signal font-medium mt-2">
          El fondo no se pudo limpiar: {studio.error}. La foto se guarda igual y puedes procesarla después en Ajustes → Estudio de fotos.
        </p>
      )}
      {files.length === 0 && <CaptureTip />}
      {hint && <p className="text-sm text-graphite mt-2">{hint}</p>}
      <input ref={camRef} type="file" accept="image/*" capture="environment" className="sr-only" onChange={(e) => { add(e.target.files); e.target.value = '' }} />
      <input ref={galRef} type="file" accept="image/*" multiple className="sr-only" onChange={(e) => { add(e.target.files); e.target.value = '' }} />
    </div>
  )
}

function Thumb({ file, primary, onRemove, index }: { file: Blob; primary: boolean; onRemove: () => void; index: number }) {
  const [url, setUrl] = useState<string | null>(null)
  const [state, setState] = useState<'working' | 'clean' | 'original'>('working')
  const [err, setErr] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    let created: string | null = null
    const raw = URL.createObjectURL(file)
    setUrl(raw)
    setState('working')
    processPhoto(file).then(({ blob, processed, error }) => {
      if (!alive) return
      setErr(error ?? null)
      created = URL.createObjectURL(blob)
      setUrl(created)
      setState(processed ? 'clean' : 'original')
    })
    return () => { alive = false; URL.revokeObjectURL(raw); if (created) URL.revokeObjectURL(created) }
  }, [file])

  return (
    <div className="relative aspect-square rounded-md overflow-hidden bg-mist">
      {url && <img src={url} alt={`Foto ${index + 1}`} className="size-full object-cover" />}
      {state === 'working' && (
        <div className="absolute inset-0 grid place-items-center bg-plate/60 backdrop-blur-[2px]">
          <span className="flex flex-col items-center gap-1 text-xs font-semibold"><Spinner className="size-5 text-ink" />{studioEnabled() ? 'Limpiando fondo' : 'Preparando'}</span>
        </div>
      )}
      <div className="absolute left-1.5 bottom-1.5 flex gap-1">
        {primary && <span className="rounded-full bg-lime px-2 py-0.5 text-[0.65rem] font-bold text-ink">Principal</span>}
        {state === 'clean' && <span className="rounded-full bg-ink/80 px-1.5 py-0.5 text-[0.65rem] font-bold text-white inline-flex items-center gap-0.5"><Sparkles className="size-3" />Estudio</span>}
        {state === 'original' && err && <span title={err} className="rounded-full bg-signal px-1.5 py-0.5 text-[0.65rem] font-bold text-white">Sin estudio</span>}
      </div>
      <button type="button" onClick={onRemove} className="absolute right-1.5 top-1.5 grid size-7 place-items-center rounded-full bg-ink/70 text-white" aria-label={`Quitar foto ${index + 1}`}>
        <X className="size-3.5" />
      </button>
    </div>
  )
}

/** Cómo tomar la foto para que el recorte y la búsqueda salgan bien. */
export function CaptureTip() {
  return (
    <div className="mt-3 flex gap-3 rounded-md bg-lavender/60 p-3 text-sm">
      <Lightbulb className="size-5 shrink-0 text-cobalt" />
      <p>
        <span className="font-semibold">Para una foto de catálogo:</span> pon el zapato solo sobre una superficie lisa
        (una cartulina blanca es ideal), sin mano, con luz de ventana y sin flash. Tómalo de lado, que se vea completo.
      </p>
    </div>
  )
}
