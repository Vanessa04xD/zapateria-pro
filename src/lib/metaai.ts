/**
 * Atajo gratis: mandar las fotos del zapato a Meta AI (WhatsApp) con la instrucción ya escrita.
 * La persona elige el chat de Meta AI, guarda la imagen que le devuelve y la sube con "Subir la mía".
 */
import { supabase, PHOTO_BUCKET } from './supabase'

export function metaPrompt(category?: string | null, color?: string | null) {
  const what = category ? `este ${category.toLowerCase()}` : 'este zapato'
  return [
    `Hazme una foto profesional de catálogo de ${what}${color ? ` color ${color.toLowerCase()}` : ''}, usando estas fotos como referencia (es el mismo producto desde distintos ángulos).`,
    'Mantén el producto idéntico: misma forma, mismos materiales, costuras, cordones, hebillas, suela, logos y el color real (quita los tintes de luz del ambiente).',
    'No agregues ni quites ningún detalle.',
    'Un solo zapato, de lado (el lado de afuera), en vista tres cuartos ligeramente de frente, con la punta hacia la derecha.',
    'Fondo de estudio liso gris muy claro casi blanco, luz suave, sombra suave debajo del zapato, formato cuadrado, el zapato centrado ocupando casi todo el cuadro.',
    'Sin manos, sin personas, sin texto y sin otros objetos.',
  ].join(' ')
}

/**
 * Descarga las fotos del zapato. Se hace en un paso aparte porque el teléfono solo deja compartir
 * justo después de un toque: primero se preparan las fotos y luego se comparten con otro toque.
 */
export async function prepareMetaAI(variantId: string): Promise<File[]> {
  const { data, error } = await supabase.from('variant_photos').select('storage_path, original_path, is_primary')
    .eq('variant_id', variantId).order('is_primary', { ascending: false }).order('created_at').limit(4)
  if (error) throw error
  const files: File[] = []
  for (const [i, p] of (data ?? []).entries()) {
    const { data: blob } = await supabase.storage.from(PHOTO_BUCKET).download(p.original_path ?? p.storage_path)
    if (blob) files.push(new File([blob], `zapato-${i + 1}.${blob.type.includes('png') ? 'png' : blob.type.includes('webp') ? 'webp' : 'jpg'}`, { type: blob.type || 'image/jpeg' }))
  }
  return files
}

/** Comparte fotos + instrucción. Devuelve 'copied' si el teléfono no puede compartir archivos (queda el texto copiado). */
export async function shareToMetaAI(files: File[], category?: string | null, color?: string | null): Promise<'shared' | 'copied'> {
  const text = metaPrompt(category, color)
  try { await navigator.clipboard.writeText(text) } catch { /* sin portapapeles */ }
  if (files.length && navigator.canShare?.({ files })) {
    await navigator.share({ files, text })
    return 'shared'
  }
  return 'copied'
}
