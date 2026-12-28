/// <reference lib="webworker" />
/**
 * Estudio de fotos: quita el fondo con BiRefNet (licencia MIT) y compone el zapato
 * centrado sobre un fondo limpio con sombra suave, en formato cuadrado.
 *
 * Entrada:  { id, type: 'load' } | { id, type: 'process', blob }
 * Salida:   { id, type: 'progress', progress } | { id, type: 'ready' }
 *           { id, type: 'result', blob } | { id, type: 'error', message }
 */
import type { AutoProcessor, PreTrainedModel } from '@huggingface/transformers'

// La librería se importa al cargar (no al inicio) para poder bloquear la GPU antes,
// cuando el teléfono no la soporta: así el motor nunca intenta usarla.
type T = typeof import('@huggingface/transformers')
let lib: T | null = null
async function getLib(noGpu: boolean): Promise<T> {
  if (lib) return lib
  if (noGpu) {
    try { Object.defineProperty(Object.getPrototypeOf(navigator), 'gpu', { get: () => undefined, configurable: true }) } catch { /* */ }
  }
  lib = await import('@huggingface/transformers')
  lib.env.allowLocalModels = false
  lib.env.useBrowserCache = true
  return lib
}

// Repo con los pesos ONNX para AutoModel (model.onnx / model_fp16.onnx). Licencia MIT.
const MODEL_ID = (import.meta.env.VITE_BG_MODEL as string) || 'onnx-community/BiRefNet_lite'
const OUT = 1080            // lado de la imagen final
const FILL = 0.82           // cuánto del ancho/alto ocupa el zapato

type Loaded = { model: PreTrainedModel; processor: Awaited<ReturnType<typeof AutoProcessor.from_pretrained>> }
let loading: Promise<Loaded> | null = null
let loadedWith = ''

function load(onProgress: (p: number) => void, noGpu = false): Promise<Loaded> {
  if (!loading) {
    const gpuOff = noGpu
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
      const { AutoModel, AutoProcessor } = await getLib(gpuOff)
      const hasGPU = !gpuOff && 'gpu' in navigator && !!navigator.gpu && !!(await (navigator as Navigator & { gpu: { requestAdapter: () => Promise<unknown> } }).gpu.requestAdapter().catch(() => null))
      const processor = await AutoProcessor.from_pretrained(MODEL_ID, { progress_callback })
      // Intenta GPU primero (rápido); si no hay o falla, usa el procesador del teléfono.
      const attempts: { device: 'webgpu' | 'wasm'; dtype: 'fp16' | 'fp32' }[] = hasGPU
        ? [{ device: 'webgpu', dtype: 'fp16' }, { device: 'webgpu', dtype: 'fp32' }, { device: 'wasm', dtype: 'fp16' }, { device: 'wasm', dtype: 'fp32' }]
        : [{ device: 'wasm', dtype: 'fp16' }, { device: 'wasm', dtype: 'fp32' }]
      const failures: string[] = []
      for (const a of attempts) {
        try {
          const model = await AutoModel.from_pretrained(MODEL_ID, { ...a, progress_callback })
          loadedWith = `${a.device}/${a.dtype}`
          return { model, processor }
        } catch (e) { failures.push(`${a.device}/${a.dtype}: ${e instanceof Error ? e.message : String(e)}`) }
      }
      throw new Error(`No se pudo cargar el modelo (${hasGPU ? 'con' : 'sin'} GPU). ${failures.join(' | ')}`)
    })().catch((e) => { loading = null; throw e })
  }
  return loading
}

async function compose(source: ImageBitmap, alpha: Uint8ClampedArray | Uint8Array, mw: number, mh: number): Promise<Blob> {
  const w = source.width, h = source.height

  // 1) Recorte: imagen con canal alfa = máscara
  const cut = new OffscreenCanvas(w, h)
  const cctx = cut.getContext('2d')!
  cctx.drawImage(source, 0, 0)
  const img = cctx.getImageData(0, 0, w, h)
  let minX = w, minY = h, maxX = 0, maxY = 0
  for (let y = 0; y < h; y++) {
    const my = Math.min(mh - 1, Math.floor((y * mh) / h))
    for (let x = 0; x < w; x++) {
      const mx = Math.min(mw - 1, Math.floor((x * mw) / w))
      const a = alpha[my * mw + mx]
      img.data[(y * w + x) * 4 + 3] = a
      if (a > 128) { if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y }
    }
  }
  if (maxX <= minX || maxY <= minY) throw new Error('No se detectó el zapato en la foto')
  cctx.putImageData(img, 0, 0)

  // 2) Composición en lienzo cuadrado
  const bw = maxX - minX, bh = maxY - minY
  const scale = Math.min((OUT * FILL) / bw, (OUT * FILL) / bh)
  const dw = bw * scale, dh = bh * scale
  const dx = (OUT - dw) / 2, dy = (OUT - dh) / 2 - OUT * 0.02

  const out = new OffscreenCanvas(OUT, OUT)
  const ctx = out.getContext('2d')!
  const bg = ctx.createRadialGradient(OUT / 2, OUT * 0.42, OUT * 0.1, OUT / 2, OUT / 2, OUT * 0.75)
  bg.addColorStop(0, '#FFFFFF')
  bg.addColorStop(1, '#EDF0F5')
  ctx.fillStyle = bg
  ctx.fillRect(0, 0, OUT, OUT)

  // sombra de contacto
  const sy = dy + dh - dh * 0.02
  const shadow = ctx.createRadialGradient(OUT / 2, sy, 0, OUT / 2, sy, dw * 0.55)
  shadow.addColorStop(0, 'rgba(18,19,22,0.22)')
  shadow.addColorStop(1, 'rgba(18,19,22,0)')
  ctx.save()
  ctx.translate(OUT / 2, sy)
  ctx.scale(1, 0.12)
  ctx.translate(-OUT / 2, -sy)
  ctx.fillStyle = shadow
  ctx.fillRect(OUT / 2 - dw * 0.6, sy - dw * 0.6, dw * 1.2, dw * 1.2)
  ctx.restore()

  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(cut, minX, minY, bw, bh, dx, dy, dw, dh)

  return out.convertToBlob({ type: 'image/webp', quality: 0.88 })
}

self.onmessage = async (ev: MessageEvent) => {
  const { id, type, noGpu } = ev.data as { id: number; type: 'load' | 'process'; blob?: Blob; noGpu?: boolean }
  const post = (msg: Record<string, unknown>) => (self as unknown as Worker).postMessage({ id, ...msg })
  try {
    if (type === 'load') {
      await load((progress) => post({ type: 'progress', progress }), noGpu)
      return post({ type: 'ready', loadedWith })
    }
    try {
      post({ type: 'result', blob: await run(ev.data.blob as Blob, noGpu, (progress) => post({ type: 'progress', progress })), loadedWith })
    } catch (e) {
      // Algunas GPU de teléfono no soportan todas las operaciones del modelo.
      // Se avisa para que la app abra un proceso nuevo sin GPU y reintente esta misma foto.
      if (!loadedWith.startsWith('webgpu')) throw e
      post({ type: 'gpu-unsupported', reason: e instanceof Error ? e.message : String(e) })
    }
  } catch (e) {
    post({ type: 'error', message: e instanceof Error ? e.message : String(e) })
  }
}

async function run(blob: Blob, noGpu: boolean | undefined, onProgress: (p: number) => void): Promise<Blob> {
    const { model, processor } = await load(onProgress, noGpu)
    const { RawImage } = await getLib(!!noGpu)
    let stage = 'leer foto'
    try {
      const bitmap = await createImageBitmap(blob)
      const image = await RawImage.fromBlob(blob)
      stage = 'preparar'
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { pixel_values } = await (processor as any)(image)
      stage = 'modelo'
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const out = await (model as any)({ input_image: pixel_values })
      const tensor = out.output_image ?? Object.values(out)[0]
      stage = 'máscara'
      const mask = await RawImage.fromTensor(tensor[0].sigmoid().mul(255).to('uint8'))
      stage = 'componer'
      const result = await compose(bitmap, mask.data as Uint8ClampedArray, mask.width, mask.height)
      bitmap.close()
      return result
    } catch (e) {
      throw new Error(`[${stage} · ${loadedWith}] ${e instanceof Error ? e.message : String(e)}`)
    }
}
