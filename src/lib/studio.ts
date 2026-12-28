/**
 * Cliente del estudio de fotos (quitar fondo + fondo limpio).
 * - Cada foto se procesa una sola vez: el resultado se memoriza por Blob.
 * - Si el estudio está apagado o falla, se usa la foto original optimizada.
 */
import { useSyncExternalStore } from 'react'
import { prepareImage } from './image'
import { logError } from './log'

type Status = { state: 'idle' | 'loading' | 'ready' | 'error'; progress: number; error?: string }

const ENABLED_KEY = 'horma.studio'
const NOGPU_KEY = 'horma.studio.nogpu'
const noGpu = () => { try { return localStorage.getItem(NOGPU_KEY) === '1' } catch { return false } }
let worker: Worker | null = null
let seq = 0
const pending = new Map<number, { resolve: (b: Blob) => void; reject: (e: Error) => void; blob: Blob }>()
const cache = new WeakMap<Blob, Promise<{ blob: Blob; processed: boolean; error?: string }>>()
let lastError: string | null = null

/** Último error del estudio en este dispositivo (para mostrarlo en pantalla). */
export function studioLastError() { return lastError }
let status: Status = { state: 'idle', progress: 0 }
const listeners = new Set<() => void>()

function setStatus(s: Partial<Status>) { status = { ...status, ...s }; listeners.forEach((l) => l()) }

export function studioEnabled(): boolean {
  try { return localStorage.getItem(ENABLED_KEY) !== 'off' } catch { return true }
}
export function setStudioEnabled(on: boolean) {
  try { localStorage.setItem(ENABLED_KEY, on ? 'on' : 'off') } catch { /* sin almacenamiento */ }
  listeners.forEach((l) => l())
}

function getWorker(): Worker {
  if (worker) return worker
  worker = new Worker(new URL('../workers/studio.worker.ts', import.meta.url), { type: 'module' })
  worker.onmessage = (ev) => {
    const { id, type } = ev.data
    if (type === 'progress') { if (status.state !== 'ready') setStatus({ state: 'loading', progress: ev.data.progress }); return }
    if (type === 'gpu-unsupported') {
      // La GPU no puede con el modelo: se descarta este proceso y se reintenta todo en uno nuevo sin GPU.
      try { localStorage.setItem(NOGPU_KEY, '1') } catch { /* */ }
      logError('studio-gpu', 'GPU sin soporte; se usa el procesador', { reason: String(ev.data.reason).slice(0, 500) })
      worker?.terminate()
      worker = null
      setStatus({ state: 'loading', progress: 0 })
      const w = getWorker()
      pending.forEach((job, jobId) => w.postMessage({ id: jobId, type: 'process', blob: job.blob, noGpu: true }))
      return
    }
    if (type === 'ready') { setStatus({ state: 'ready', progress: 1 }); return }
    const p = pending.get(id)
    if (type === 'result') { setStatus({ state: 'ready', progress: 1 }); p?.resolve(ev.data.blob) }
    else if (type === 'error') {
      if (status.state !== 'ready') setStatus({ state: 'error', error: ev.data.message })
      logError('studio', ev.data.message, { state: status.state })
      p?.reject(new Error(ev.data.message))
    }
    pending.delete(id)
  }
  return worker
}

export function warmUpStudio() {
  if (!studioEnabled() || status.state === 'loading' || status.state === 'ready') return
  setStatus({ state: 'loading', progress: 0, error: undefined })
  getWorker().postMessage({ id: ++seq, type: 'load', noGpu: noGpu() })
}

function runStudio(blob: Blob): Promise<Blob> {
  const id = ++seq
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject, blob })
    if (status.state === 'idle' || status.state === 'error') setStatus({ state: 'loading', progress: 0, error: undefined })
    getWorker().postMessage({ id, type: 'process', blob, noGpu: noGpu() })
  })
}

/**
 * Devuelve la foto lista para mostrar. `processed` indica si se le quitó el fondo.
 * Llamarla varias veces con el mismo Blob no repite el trabajo.
 */
export function processPhoto(original: Blob): Promise<{ blob: Blob; processed: boolean; error?: string }> {
  const hit = cache.get(original)
  if (hit) return hit
  const job = (async () => {
    const base = await prepareImage(original, 1280, 0.9)
    if (!studioEnabled()) return { blob: base, processed: false }
    try {
      return { blob: await runStudio(base), processed: true }
    } catch (e) {
      lastError = e instanceof Error ? e.message : String(e)
      // No se memoriza el fallo: al guardar se vuelve a intentar.
      cache.delete(original)
      listeners.forEach((l) => l())
      return { blob: base, processed: false, error: lastError }
    }
  })()
  cache.set(original, job)
  return job
}

/** Versión rápida para búsqueda: solo quita el fondo si el estudio ya está cargado. */
export async function processForSearch(original: Blob): Promise<Blob> {
  const base = await prepareImage(original, 960, 0.88)
  if (!studioEnabled() || status.state !== 'ready') return base
  try { return await runStudio(base) } catch { return base }
}

export function useStudioStatus() {
  return useSyncExternalStore(
    (cb) => { listeners.add(cb); return () => listeners.delete(cb) },
    () => status,
  )
}
export function useStudioEnabled() {
  return useSyncExternalStore(
    (cb) => { listeners.add(cb); return () => listeners.delete(cb) },
    studioEnabled,
  )
}
