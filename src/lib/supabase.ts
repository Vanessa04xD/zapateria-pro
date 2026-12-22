import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL as string
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string

if (!url || !key) {
  throw new Error('Faltan VITE_SUPABASE_URL o VITE_SUPABASE_PUBLISHABLE_KEY. Copia .env.example a .env')
}

export const supabase = createClient(url, key, {
  auth: { persistSession: true, autoRefreshToken: true },
})

export const PHOTO_BUCKET = 'shoe-photos'

export function photoUrl(path: string | null | undefined, width?: number): string | null {
  if (!path) return null
  const { data } = supabase.storage.from(PHOTO_BUCKET).getPublicUrl(path)
  // Las fotos ya se suben redimensionadas; width se reserva para transformaciones futuras.
  void width
  return data.publicUrl
}

/** Convierte errores de Supabase/Postgres en mensajes legibles. */
export function errorMessage(e: unknown): string {
  if (!e) return 'Error desconocido'
  if (typeof e === 'string') return e
  const err = e as { message?: string; code?: string }
  if (err.code === '23505') return 'Ya existe un registro con ese valor.'
  if (err.message?.includes('Invalid login credentials')) return 'Correo o contraseña incorrectos.'
  if (err.message?.includes('Email not confirmed')) return 'Confirma tu correo antes de entrar.'
  return err.message ?? 'Error desconocido'
}
