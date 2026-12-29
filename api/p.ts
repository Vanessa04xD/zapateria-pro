/**
 * Página de un producto para compartir (WhatsApp, Facebook, Instagram…).
 * Devuelve HTML con etiquetas Open Graph (foto, nombre, precio) para que la app muestre
 * una tarjeta con la foto, y manda a las personas al catálogo con ese producto abierto.
 *
 * Ruta pública: /c/:slug/p/:variantId  (vercel.json la reescribe a /api/p?slug=…&v=…)
 */
const SUPABASE_URL = process.env.VITE_SUPABASE_URL || 'https://mvpebetuwsroldoissmc.supabase.co'
// Clave publicable: es pública por diseño (la protege RLS)
const SUPABASE_KEY = process.env.VITE_SUPABASE_PUBLISHABLE_KEY || 'sb_publishable_K1GOVj46iSGZtKjRMcm1kg_-xMLL-W9'

type Item = {
  variant_id: string; name: string; color_name: string; price: number | null; sizes: string[]; photos: string[]; code: number
}
type Catalog = { store: { name: string; currency: string }; items: Item[] } | null

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!))

function money(v: number, currency: string) {
  try { return new Intl.NumberFormat('es-SV', { style: 'currency', currency }).format(v) } catch { return `$${v.toFixed(2)}` }
}

export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url)
  const slug = (url.searchParams.get('slug') || '').toLowerCase().replace(/[^a-z0-9-]/g, '')
  const variant = (url.searchParams.get('v') || '').replace(/[^a-f0-9-]/gi, '')
  const catalogPath = `/c/${slug}${variant ? `?p=${variant}` : ''}`

  let data: Catalog = null
  try {
    const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/public_catalog`, {
      method: 'POST',
      headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_slug: slug }),
    })
    if (r.ok) data = (await r.json()) as Catalog
  } catch { /* si falla, igual se manda al catálogo */ }

  const item = data?.items.find((i) => i.variant_id === variant)
  const store = data?.store.name ?? 'Catálogo'
  const title = item ? `${item.name} · ${item.color_name}` : store
  const parts: string[] = []
  if (item?.price != null) parts.push(money(item.price, data!.store.currency))
  if (item?.sizes.length) parts.push(`Tallas: ${item.sizes.join(', ')}`)
  parts.push(store)
  const description = parts.join(' · ')
  const photo = item?.photos[0]
  const image = photo ? `${url.origin}/api/og-image?path=${encodeURIComponent(photo)}` : ''
  const pageUrl = `${url.origin}/c/${slug}/p/${variant}`

  const html = `<!doctype html>
<html lang="es"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<meta property="og:type" content="product">
<meta property="og:site_name" content="${esc(store)}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${esc(pageUrl)}">
${image ? `<meta property="og:image" content="${esc(image)}">
<meta property="og:image:type" content="image/jpeg">
<meta property="og:image:width" content="600"><meta property="og:image:height" content="600">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:image" content="${esc(image)}">` : ''}
<script>location.replace(${JSON.stringify(catalogPath)})</script>
</head><body style="font-family:system-ui;padding:2rem">
<p><a href="${esc(catalogPath)}">Ver ${esc(title)} en el catálogo de ${esc(store)}</a></p>
</body></html>`

  return new Response(html, {
    status: item ? 200 : 404,
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=86400' },
  })
}
