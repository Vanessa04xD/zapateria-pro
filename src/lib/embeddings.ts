/**
 * Cliente del worker de embeddings. Una sola instancia por pestaña.
 * El modelo se descarga una vez y queda en la caché del navegador.
 */
import { useSyncExternalStore } from 'react'

/** Identifica con qué modelo y precisión se calculó una huella (solo se comparan huellas del mismo tipo). */
export const EMBED_MODEL = `${(import.meta.env.VITE_EMBED_MODEL as string) || 'Xenova/mobileclip_s0'}:fp32`
export const EMBED_DIM = 512

type Status = { state: 'idle' | 'loading' | 'ready' | 'error'; progress: number; error?: string }

let worker: Worker | null = null
let seq = 0
const pending = new Map<number, { resolve: (v: number[]) => void; reject: (e: Error) => void }>()
let status: Status = { state: 'idle', progress: 0 }
const listeners = new Set<() => void>()

function setStatus(s: Partial<Status>) {
  status = { ...status, ...s }
  listeners.forEach((l) => l())
}

function getWorker(): Worker {
  if (worker) return worker
  worker = new Worker(new URL('../workers/embed.worker.ts', import.meta.url), { type: 'module' })
  worker.onmessage = (ev) => {
    const { id, type } = ev.data
    if (type === 'progress') {
      if (status.state !== 'ready') setStatus({ state: 'loading', progress: ev.data.progress })
      return
    }
    if (type === 'ready') { setStatus({ state: 'ready', progress: 1 }); return }
    const p = pending.get(id)
    if (type === 'result') {
      setStatus({ state: 'ready', progress: 1 })
      p?.resolve(ev.data.embedding)
    } else if (type === 'error') {
      setStatus({ state: 'error', error: ev.data.message })
      p?.reject(new Error(ev.data.message))
    }
    pending.delete(id)
  }
  return worker
}

/** Empieza a descargar el modelo en segundo plano (sin bloquear nada). */
export function warmUpModel() {
  if (status.state === 'loading' || status.state === 'ready') return
  setStatus({ state: 'loading', progress: 0, error: undefined })
  getWorker().postMessage({ id: ++seq, type: 'load' })
}

const embedCache = new WeakMap<Blob, Promise<number[]>>()

/** Embedding de una imagen. Memorizado: la misma foto no se calcula dos veces. */
export function embedImage(blob: Blob): Promise<number[]> {
  const hit = embedCache.get(blob)
  if (hit) return hit
  const job = embedImageRaw(blob)
  embedCache.set(blob, job)
  job.catch(() => embedCache.delete(blob))
  return job
}

function embedImageRaw(blob: Blob): Promise<number[]> {
  const id = ++seq
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject })
    if (status.state === 'idle' || status.state === 'error') setStatus({ state: 'loading', progress: 0, error: undefined })
    getWorker().postMessage({ id, type: 'embed', blob })
  })
}

/** pgvector acepta el formato de texto '[0.1,0.2,...]' */
export function toPgVector(v: number[]): string {
  return `[${v.map((x) => x.toFixed(6)).join(',')}]`
}

export function useModelStatus(): Status {
  return useSyncExternalStore(
    (cb) => { listeners.add(cb); return () => listeners.delete(cb) },
    () => status,
  )
}

/** Descarga el modelo solo si hay WiFi/ethernet o si la conexión no se puede detectar. */
export function shouldAutoDownload(): boolean {
  const c = (navigator as Navigator & { connection?: { type?: string; saveData?: boolean } }).connection
  if (!c) return true
  if (c.saveData) return false
  return c.type === undefined || c.type === 'wifi' || c.type === 'ethernet'
}
