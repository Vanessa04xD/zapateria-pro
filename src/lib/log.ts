import { supabase } from './supabase'

const sent = new Set<string>()

/**
 * Guarda un error en la tabla app_errors para poder diagnosticarlo sin pedir capturas.
 * No guarda el mismo error dos veces por sesión y nunca lanza excepciones.
 */
export async function logError(context: string, message: string, details?: Record<string, unknown>) {
  const key = `${context}|${message}`
  if (sent.has(key)) return
  sent.add(key)
  try {
    const nav = navigator as Navigator & { deviceMemory?: number; gpu?: unknown }
    await supabase.from('app_errors').insert({
      store_id: localStorage.getItem('horma.currentStore'),
      context: context.slice(0, 80),
      message: message.slice(0, 4000),
      user_agent: navigator.userAgent.slice(0, 400),
      details: {
        ...details,
        deviceMemory: nav.deviceMemory ?? null,
        cores: navigator.hardwareConcurrency ?? null,
        webgpu: 'gpu' in nav,
        url: location.pathname,
      },
    })
  } catch { /* el registro nunca debe romper la app */ }
}
