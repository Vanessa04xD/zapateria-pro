import { useEffect, useRef, useState } from 'react'
import { Camera, ImagePlus, X } from 'lucide-react'

/**
 * Captura de fotos. En el teléfono abre la cámara trasera directamente;
 * en escritorio abre el selector de archivos.
 */
export function PhotoPicker({ files, onChange, max = 4, hint }: { files: Blob[]; onChange: (f: Blob[]) => void; max?: number; hint?: string }) {
  const camRef = useRef<HTMLInputElement>(null)
  const galRef = useRef<HTMLInputElement>(null)
  const [urls, setUrls] = useState<string[]>([])

  useEffect(() => {
    const u = files.map((f) => URL.createObjectURL(f))
    setUrls(u)
    return () => u.forEach((x) => URL.revokeObjectURL(x))
  }, [files])

  const add = (list: FileList | null) => {
    if (!list) return
    onChange([...files, ...Array.from(list)].slice(0, max))
  }

  return (
    <div>
      <div className="grid grid-cols-4 gap-2">
        {urls.map((u, i) => (
          <div key={u} className="relative aspect-square rounded-md overflow-hidden bg-metal">
            <img src={u} alt={`Foto ${i + 1}`} className="size-full object-cover" />
            {i === 0 && <span className="absolute left-1 bottom-1 rounded-sm bg-ink/80 px-1.5 py-0.5 text-[0.65rem] text-white">Principal</span>}
            <button
              type="button"
              onClick={() => onChange(files.filter((_, j) => j !== i))}
              className="absolute right-1 top-1 rounded-full bg-ink/70 p-1 text-white"
              aria-label={`Quitar foto ${i + 1}`}
            >
              <X className="size-3.5" />
            </button>
          </div>
        ))}
        {files.length < max && (
          <>
            <button
              type="button"
              onClick={() => camRef.current?.click()}
              className="aspect-square rounded-md border-2 border-dashed border-rule bg-plate flex flex-col items-center justify-center gap-1 text-graphite hover:border-ink hover:text-ink"
            >
              <Camera className="size-6" />
              <span className="text-xs">Tomar foto</span>
            </button>
            {files.length === 0 && (
              <button
                type="button"
                onClick={() => galRef.current?.click()}
                className="aspect-square rounded-md border border-rule bg-plate flex flex-col items-center justify-center gap-1 text-graphite hover:border-ink hover:text-ink"
              >
                <ImagePlus className="size-6" />
                <span className="text-xs">Galería</span>
              </button>
            )}
          </>
        )}
      </div>
      {hint && <p className="text-sm text-graphite mt-2">{hint}</p>}
      <input ref={camRef} type="file" accept="image/*" capture="environment" className="sr-only" onChange={(e) => { add(e.target.files); e.target.value = '' }} />
      <input ref={galRef} type="file" accept="image/*" multiple className="sr-only" onChange={(e) => { add(e.target.files); e.target.value = '' }} />
    </div>
  )
}
