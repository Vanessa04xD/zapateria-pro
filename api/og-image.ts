/**
 * Versión JPEG (600×600) de una foto del catálogo, para las vistas previas de WhatsApp y redes.
 * Las fotos se guardan en WebP; algunas apps no lo muestran en las tarjetas de enlace.
 */
import sharp from 'sharp'

const SUPABASE_URL = process.env.VITE_SUPABASE_URL || 'https://mvpebetuwsroldoissmc.supabase.co'

export async function GET(request: Request): Promise<Response> {
  const path = new URL(request.url).searchParams.get('path') || ''
  // Solo rutas del bucket de fotos: {tienda}/{variante}/{archivo}
  if (!/^[a-f0-9-]{36}\/[a-f0-9-]{36}\/[\w.-]+$/i.test(path)) return new Response('Ruta inválida', { status: 400 })

  const r = await fetch(`${SUPABASE_URL}/storage/v1/object/public/shoe-photos/${path}`)
  if (!r.ok) return new Response('No encontrada', { status: 404 })
  const jpg = await sharp(Buffer.from(await r.arrayBuffer()))
    .resize(600, 600, { fit: 'contain', background: '#F5F7FA' })
    .flatten({ background: '#F5F7FA' })
    .jpeg({ quality: 82, mozjpeg: true })
    .toBuffer()
  return new Response(new Uint8Array(jpg), {
    headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'public, max-age=86400, s-maxage=31536000, immutable' },
  })
}
