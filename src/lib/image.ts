/**
 * Prepara fotos tomadas con la cámara: corrige orientación, reduce tamaño y convierte a WebP.
 * Una foto de 12 MP (~4 MB) queda en ~100–200 KB sin pérdida visible para catálogo.
 */
export async function prepareImage(file: Blob, maxSide = 1280, quality = 0.82): Promise<Blob> {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height))
  const w = Math.round(bitmap.width * scale)
  const h = Math.round(bitmap.height * scale)

  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('No se pudo procesar la imagen')
  ctx.drawImage(bitmap, 0, 0, w, h)
  bitmap.close()

  const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/webp', quality))
  if (blob && blob.type === 'image/webp') return blob
  // Safari antiguo no exporta WebP: usa JPEG
  const jpeg = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/jpeg', quality))
  if (!jpeg) throw new Error('No se pudo convertir la imagen')
  return jpeg
}

export function extFor(blob: Blob): string {
  return blob.type === 'image/webp' ? 'webp' : blob.type === 'image/png' ? 'png' : 'jpg'
}
