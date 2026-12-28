/// <reference lib="webworker" />
/**
 * Estudio de fotos: quita el fondo con ISNet (DIS, licencia Apache 2.0) y compone el zapato
 * centrado sobre un fondo limpio con sombra suave, en formato cuadrado.
 *
 * El modelo se sirve desde la propia app (/models), cuantizado a 8 bits (46 MB) y
 * se ejecuta a 768×768 en el procesador: ~570 MB de memoria, apto para teléfonos.
 *
 * Entrada:  { id, type: 'load' } | { id, type: 'process', blob }
 * Salida:   { id, type: 'progress', progress } | { id, type: 'ready' }
 *           { id, type: 'result', blob } | { id, type: 'error', message }
 */
import * as ort from 'onnxruntime-web/wasm'

const MODEL_URL = '/models/isnet-general-use-q8.onnx'
const MODEL_CACHE = 'horma-models-v1'
const SIZE = 768            // resolución de trabajo del modelo
const OUT = 1080            // lado de la imagen final
const FILL = 0.82           // cuánto del lienzo ocupa el zapato

ort.env.wasm.numThreads = 1 // sin aislamiento entre orígenes no hay hilos; así se evita un aviso

let session: Promise<ort.InferenceSession> | null = null

async function fetchModel(onProgress: (p: number) => void): Promise<ArrayBuffer> {
  const cache = await caches.open(MODEL_CACHE)
  const hit = await cache.match(MODEL_URL)
  if (hit) { onProgress(1); return hit.arrayBuffer() }

  const res = await fetch(MODEL_URL)
  if (!res.ok || !res.body) throw new Error(`No se pudo descargar el modelo (${res.status})`)
  const total = Number(res.headers.get('content-length')) || 46_400_000
  const reader = res.body.getReader()
  const chunks: Uint8Array[] = []
  let loaded = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    chunks.push(value)
    loaded += value.length
    onProgress(Math.min(0.99, loaded / total))
  }
  const buf = new Uint8Array(loaded)
  let o = 0
  for (const c of chunks) { buf.set(c, o); o += c.length }
  await cache.put(MODEL_URL, new Response(buf, { headers: { 'content-type': 'application/octet-stream' } })).catch(() => undefined)
  onProgress(1)
  return buf.buffer
}

function load(onProgress: (p: number) => void) {
  if (!session) {
    session = (async () => {
      const model = await fetchModel(onProgress)
      return ort.InferenceSession.create(model, { executionProviders: ['wasm'], graphOptimizationLevel: 'all', enableCpuMemArena: false })
    })().catch((e) => { session = null; throw e })
  }
  return session
}

/** Imagen → tensor [1,3,SIZE,SIZE] normalizado como ISNet: (x/255 − 0.5) / 1 */
function toTensor(bitmap: ImageBitmap): ort.Tensor {
  const c = new OffscreenCanvas(SIZE, SIZE)
  const ctx = c.getContext('2d')!
  ctx.drawImage(bitmap, 0, 0, SIZE, SIZE)
  const { data } = ctx.getImageData(0, 0, SIZE, SIZE)
  const n = SIZE * SIZE
  const f = new Float32Array(3 * n)
  for (let i = 0; i < n; i++) {
    f[i] = data[i * 4] / 255 - 0.5
    f[n + i] = data[i * 4 + 1] / 255 - 0.5
    f[2 * n + i] = data[i * 4 + 2] / 255 - 0.5
  }
  return new ort.Tensor('float32', f, [1, 3, SIZE, SIZE])
}

/**
 * Salida del modelo → máscara limpia (0–255):
 * normaliza, endurece los bordes (quita sombras y fantasmas semitransparentes)
 * y se queda solo con la pieza más grande (quita manchas sueltas del fondo).
 */
function cleanMask(raw: Float32Array): Uint8ClampedArray {
  const n = SIZE * SIZE
  let mn = Infinity, mx = -Infinity
  for (let i = 0; i < n; i++) { const v = raw[i]; if (v < mn) mn = v; if (v > mx) mx = v }
  const range = mx - mn || 1
  const LO = 0.3, HI = 0.7
  const a = new Uint8ClampedArray(n)
  for (let i = 0; i < n; i++) {
    const v = (raw[i] - mn) / range
    a[i] = v <= LO ? 0 : v >= HI ? 255 : Math.round(((v - LO) / (HI - LO)) * 255)
  }

  // Componente conectado más grande (sobre píxeles con alfa > 50%)
  const label = new Int32Array(n)
  const stack = new Int32Array(n)
  let best = 0, bestSize = 0, cur = 0
  for (let i = 0; i < n; i++) {
    if (a[i] < 128 || label[i]) continue
    cur++
    let sp = 0, size = 0
    stack[sp++] = i; label[i] = cur
    while (sp) {
      const p = stack[--sp]; size++
      const x = p % SIZE, y = (p / SIZE) | 0
      if (x > 0 && !label[p - 1] && a[p - 1] >= 128) { label[p - 1] = cur; stack[sp++] = p - 1 }
      if (x < SIZE - 1 && !label[p + 1] && a[p + 1] >= 128) { label[p + 1] = cur; stack[sp++] = p + 1 }
      if (y > 0 && !label[p - SIZE] && a[p - SIZE] >= 128) { label[p - SIZE] = cur; stack[sp++] = p - SIZE }
      if (y < SIZE - 1 && !label[p + SIZE] && a[p + SIZE] >= 128) { label[p + SIZE] = cur; stack[sp++] = p + SIZE }
    }
    if (size > bestSize) { bestSize = size; best = cur }
  }
  if (!best) throw new Error('No se detectó el zapato en la foto')

  // Conserva el borde suave alrededor de la pieza principal; se quita lo que está lejos de ella
  const keep = new Uint8Array(n)
  for (let i = 0; i < n; i++) if (label[i] === best) keep[i] = 1
  const R = 3
  const near = new Uint8Array(n)
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    if (!keep[y * SIZE + x]) continue
    for (let dy = -R; dy <= R; dy++) {
      const yy = y + dy; if (yy < 0 || yy >= SIZE) continue
      for (let dx = -R; dx <= R; dx++) { const xx = x + dx; if (xx >= 0 && xx < SIZE) near[yy * SIZE + xx] = 1 }
    }
  }
  for (let i = 0; i < n; i++) if (!near[i]) a[i] = 0
  return a
}

async function compose(source: ImageBitmap, mask: Uint8ClampedArray): Promise<Blob> {
  const w = source.width, h = source.height

  // Máscara a tamaño completo (escalado suave)
  const m = new OffscreenCanvas(SIZE, SIZE)
  const mctx = m.getContext('2d')!
  const mdata = mctx.createImageData(SIZE, SIZE)
  for (let i = 0; i < SIZE * SIZE; i++) { mdata.data[i * 4 + 3] = mask[i] }
  mctx.putImageData(mdata, 0, 0)

  const cut = new OffscreenCanvas(w, h)
  const cctx = cut.getContext('2d')!
  cctx.imageSmoothingQuality = 'high'
  cctx.drawImage(m, 0, 0, w, h)
  cctx.globalCompositeOperation = 'source-in'
  cctx.drawImage(source, 0, 0)

  // Caja del zapato (desde la máscara de trabajo)
  let minX = SIZE, minY = SIZE, maxX = 0, maxY = 0
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    if (mask[y * SIZE + x] > 128) { if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y }
  }
  const sx = (minX / SIZE) * w, sy = (minY / SIZE) * h
  const bw = ((maxX - minX + 1) / SIZE) * w, bh = ((maxY - minY + 1) / SIZE) * h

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

  // Sombra de contacto
  const shY = dy + dh * 0.98
  ctx.save()
  ctx.translate(OUT / 2, shY)
  ctx.scale(1, 0.12)
  const shadow = ctx.createRadialGradient(0, 0, 0, 0, 0, dw * 0.55)
  shadow.addColorStop(0, 'rgba(18,19,22,0.22)')
  shadow.addColorStop(1, 'rgba(18,19,22,0)')
  ctx.fillStyle = shadow
  ctx.fillRect(-dw * 0.6, -dw * 0.6, dw * 1.2, dw * 1.2)
  ctx.restore()

  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(cut, sx, sy, bw, bh, dx, dy, dw, dh)
  return out.convertToBlob({ type: 'image/webp', quality: 0.88 })
}

self.onmessage = async (ev: MessageEvent) => {
  const { id, type } = ev.data as { id: number; type: 'load' | 'process'; blob?: Blob }
  const post = (msg: Record<string, unknown>) => (self as unknown as Worker).postMessage({ id, ...msg })
  let stage = 'cargar modelo'
  try {
    const sess = await load((progress) => post({ type: 'progress', progress }))
    if (type === 'load') return post({ type: 'ready' })

    stage = 'leer foto'
    const bitmap = await createImageBitmap(ev.data.blob as Blob)
    stage = 'modelo'
    const input = toTensor(bitmap)
    const result = await sess.run({ [sess.inputNames[0]]: input })
    const raw = result[sess.outputNames[0]].data as Float32Array
    stage = 'máscara'
    const mask = cleanMask(raw)
    stage = 'componer'
    const blob = await compose(bitmap, mask)
    bitmap.close()
    post({ type: 'result', blob })
  } catch (e) {
    post({ type: 'error', message: `[${stage}] ${e instanceof Error ? e.message : String(e)}` })
  }
}
