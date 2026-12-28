export function money(n: number | string | null | undefined, currency = 'USD'): string {
  if (n === null || n === undefined || n === '') return 'Sin precio'
  return new Intl.NumberFormat('es-SV', { style: 'currency', currency, minimumFractionDigits: 2 }).format(Number(n))
}

/** Ordena tallas numéricamente cuando se puede (5, 5.5, 10, 38…), luego texto (S, M, L). */
export function sortSizes(sizes: string[]): string[] {
  return [...sizes].sort((a, b) => {
    const na = Number(a.replace(',', '.'))
    const nb = Number(b.replace(',', '.'))
    const aNum = !Number.isNaN(na)
    const bNum = !Number.isNaN(nb)
    if (aNum && bNum) return na - nb
    if (aNum) return -1
    if (bNum) return 1
    return a.localeCompare(b)
  })
}

export function relativeDay(iso: string): string {
  const d = new Date(iso)
  const today = new Date()
  const y = new Date(); y.setDate(today.getDate() - 1)
  const same = (a: Date, b: Date) => a.toDateString() === b.toDateString()
  const time = d.toLocaleTimeString('es-SV', { hour: 'numeric', minute: '2-digit' })
  if (same(d, today)) return `Hoy, ${time}`
  if (same(d, y)) return `Ayer, ${time}`
  return d.toLocaleDateString('es-SV', { day: 'numeric', month: 'short' }) + `, ${time}`
}

export function slugify(s: string): string {
  return s
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
    .slice(0, 40)
}

export const PAYMENT_LABEL: Record<string, string> = {
  cash: 'Efectivo',
  card: 'Tarjeta',
  transfer: 'Transferencia',
  other: 'Otro',
}

export const KIND_LABEL: Record<string, string> = {
  entry: 'Entrada',
  sale: 'Venta',
  return: 'Devolución',
  adjustment: 'Ajuste',
  void: 'Venta anulada',
}

/** Rangos de tallas comunes en El Salvador (numeración europea/mexicana). */
export const SIZE_PRESETS: { label: string; sizes: string[] }[] = [
  { label: 'Dama', sizes: ['34', '35', '36', '37', '38', '39', '40'] },
  { label: 'Caballero', sizes: ['38', '39', '40', '41', '42', '43', '44', '45'] },
  { label: 'Niño', sizes: ['22', '23', '24', '25', '26', '27', '28', '29', '30', '31', '32', '33'] },
  { label: 'US', sizes: ['5', '5.5', '6', '6.5', '7', '7.5', '8', '8.5', '9', '9.5', '10', '10.5', '11', '12'] },
]

export const COLOR_SWATCHES: { name: string; hex: string }[] = [
  { name: 'Negro', hex: '#1A1A1A' },
  { name: 'Blanco', hex: '#F7F7F5' },
  { name: 'Café', hex: '#6B4226' },
  { name: 'Camel', hex: '#C19A6B' },
  { name: 'Beige', hex: '#E3D5B8' },
  { name: 'Gris', hex: '#8A8F96' },
  { name: 'Azul marino', hex: '#1F2C4D' },
  { name: 'Azul', hex: '#2F6FD6' },
  { name: 'Rojo', hex: '#C62F2F' },
  { name: 'Vino', hex: '#6E1F2E' },
  { name: 'Rosado', hex: '#E8A3B5' },
  { name: 'Verde', hex: '#2F7A4F' },
  { name: 'Dorado', hex: '#C9A13B' },
  { name: 'Plateado', hex: '#C4C8CE' },
]

export const CATEGORIES = ['Tenis', 'Casual', 'Formal', 'Sandalia', 'Bota', 'Tacón', 'Escolar', 'Deportivo']
export const GENDERS = ['Dama', 'Caballero', 'Niña', 'Niño', 'Unisex']

/** Nombre a mostrar: el nombre propio si existe; si no, la nomenclatura estándar. Igual que product_display_name() en la base. */
export function displayName(p: { name?: string | null; category?: string | null; gender?: string | null; brand?: string | null }): string {
  const own = p.name?.trim()
  if (own) return own
  return [p.category || 'Zapato', p.gender, p.brand].filter(Boolean).join(' ')
}

export function codeLabel(code: number | null | undefined): string {
  return code ? `#${String(code).padStart(4, '0')}` : ''
}
