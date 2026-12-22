/// <reference lib="webworker" />
/**
 * Calcula embeddings de imagen (CLIP / MobileCLIP) en un Web Worker,
 * para que la interfaz no se congele mientras el modelo trabaja.
 *
 * Mensajes de entrada:  { id, type: 'load' } | { id, type: 'embed', blob }
 * Mensajes de salida:   { id, type: 'progress', progress } | { id, type: 'ready' }
 *                       { id, type: 'result', embedding: number[] } | { id, type: 'error', message }
 */
import { AutoProcessor, CLIPVisionModelWithProjection, RawImage, env } from '@huggingface/transformers'

env.allowLocalModels = false
env.useBrowserCache = true

const MODEL_ID = (import.meta.env.VITE_EMBED_MODEL as string) || 'Xenova/mobileclip_s0'

type Loaded = { processor: Awaited<ReturnType<typeof AutoProcessor.from_pretrained>>; model: CLIPVisionModelWithProjection }
let loading: Promise<Loaded> | null = null

function load(onProgress: (p: number) => void): Promise<Loaded> {
  if (!loading) {
    const files = new Map<string, { loaded: number; total: number }>()
    const progress_callback = (info: { status: string; file?: string; loaded?: number; total?: number }) => {
      if (info.status === 'progress' && info.file && info.total) {
        files.set(info.file, { loaded: info.loaded ?? 0, total: info.total })
        let l = 0, t = 0
        files.forEach((f) => { l += f.loaded; t += f.total })
        if (t > 0) onProgress(l / t)
      }
    }
    loading = (async () => {
      const processor = await AutoProcessor.from_pretrained(MODEL_ID, { progress_callback })
      let model: CLIPVisionModelWithProjection
      try {
        model = (await CLIPVisionModelWithProjection.from_pretrained(MODEL_ID, { dtype: 'q8', progress_callback })) as CLIPVisionModelWithProjection
      } catch {
        // Algunos modelos no publican versión cuantizada
        model = (await CLIPVisionModelWithProjection.from_pretrained(MODEL_ID, { dtype: 'fp32', progress_callback })) as CLIPVisionModelWithProjection
      }
      return { processor, model }
    })().catch((e) => { loading = null; throw e })
  }
  return loading
}

function normalize(v: Float32Array | number[]): number[] {
  let sum = 0
  for (let i = 0; i < v.length; i++) sum += v[i] * v[i]
  const n = Math.sqrt(sum) || 1
  return Array.from(v, (x) => x / n)
}

self.onmessage = async (ev: MessageEvent) => {
  const { id, type } = ev.data as { id: number; type: 'load' | 'embed'; blob?: Blob }
  const post = (msg: Record<string, unknown>) => (self as unknown as Worker).postMessage({ id, ...msg })
  try {
    const { processor, model } = await load((progress) => post({ type: 'progress', progress }))
    if (type === 'load') return post({ type: 'ready', model: MODEL_ID })

    const image = await RawImage.fromBlob(ev.data.blob as Blob)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const inputs = await (processor as any)(image)
    const { image_embeds } = await model(inputs)
    post({ type: 'result', embedding: normalize(image_embeds.data as Float32Array), model: MODEL_ID })
  } catch (e) {
    post({ type: 'error', message: e instanceof Error ? e.message : String(e) })
  }
}
