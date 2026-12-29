/**
 * Exportar a Excel: inventario por talla, ventas línea por línea, devoluciones y cierres de caja.
 * Se arma en el teléfono con los datos de la tienda; no pasa por ningún servidor externo.
 */
import { supabase } from './supabase'
import { PAYMENT_LABEL, codeLabel, displayName, sortSizes } from './format'
import type { CashClosing, InventoryItem } from './types'

type Cell = { value: string | number | Date | null; type?: StringConstructor | NumberConstructor | DateConstructor; format?: string; fontWeight?: 'bold' } | null

const head = (labels: string[]): Cell[] => labels.map((value) => ({ value, fontWeight: 'bold' }))
const txt = (v: string | null | undefined): Cell => ({ value: v ?? '', type: String })
const num = (v: number | null | undefined, money = false): Cell =>
  v == null ? null : { value: Number(v), type: Number, ...(money ? { format: '#,##0.00' } : {}) }
const date = (iso: string): Cell => ({ value: new Date(iso), type: Date, format: 'dd/mm/yyyy hh:mm' })

async function all<T>(build: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>): Promise<T[]> {
  const out: T[] = []
  for (let i = 0; ; i += 1000) {
    const { data, error } = await build(i, i + 999)
    if (error) throw error
    out.push(...(data ?? []))
    if (!data || data.length < 1000) return out
  }
}

export async function exportExcel(storeId: string, storeName: string, fromISO: string, toISO: string, label: string) {
  const { default: writeXlsxFile } = await import('write-excel-file')

  const inv = await all<InventoryItem>((a, b) => supabase.from('inventory').select('*').eq('store_id', storeId).order('code').range(a, b))
  type SaleRow = { number: number; created_at: string; status: string; payment_method: string; customer_name: string | null; total: number; credit_applied: number; note: string | null
    items: { size: string; qty: number; unit_price: number; variant: { color_name: string; product: { code: number; name: string | null; category: string | null; gender: string | null; brand: string | null } } }[] }
  const sales = await all<SaleRow>((a, b) => supabase.from('sales')
    .select('number, created_at, status, payment_method, customer_name, total, credit_applied, note, items:sale_items(size, qty, unit_price, variant:variants(color_name, product:products(code, name, category, gender, brand)))')
    .eq('store_id', storeId).gte('created_at', fromISO).lt('created_at', toISO).order('created_at').range(a, b) as never)
  type RetRow = { number: number; created_at: string; kind: string; returned_total: number; refund_total: number; refund_method: string | null; sale: { number: number } | null; items: { qty: number }[] }
  const rets = await all<RetRow>((a, b) => supabase.from('sale_returns')
    .select('number, created_at, kind, returned_total, refund_total, refund_method, sale:sales!sale_returns_sale_id_fkey(number), items:sale_return_items(qty)')
    .eq('store_id', storeId).gte('created_at', fromISO).lt('created_at', toISO).order('created_at').range(a, b) as never)
  const closings = await all<CashClosing>((a, b) => supabase.from('cash_closings').select('*')
    .eq('store_id', storeId).gte('period_end', fromISO).lt('period_end', toISO).order('period_end').range(a, b))

  const invSheet: Cell[][] = [head(['Código', 'Producto', 'Marca', 'Tipo', 'Para', 'Color', 'Talla', 'Pares', 'Precio', 'Valor', 'Visible'])]
  for (const i of inv) {
    const sizes = sortSizes(Object.keys(i.sizes))
    for (const s of sizes.length ? sizes : ['']) {
      const qty = s ? i.sizes[s] : 0
      invSheet.push([txt(codeLabel(i.code)), txt(i.name), txt(i.brand), txt(i.category), txt(i.gender), txt(i.color_name), txt(s),
        num(qty), num(i.price, true), num(i.price != null ? i.price * qty : null, true), txt(i.active ? 'Sí' : 'No')])
    }
  }

  const salesSheet: Cell[][] = [head(['Fecha', 'Venta', 'Estado', 'Método', 'Cliente', 'Código', 'Producto', 'Color', 'Talla', 'Pares', 'Precio', 'Subtotal', 'Total venta', 'Pagado con saldo', 'Nota'])]
  for (const s of sales) {
    s.items.forEach((it, idx) => {
      salesSheet.push([date(s.created_at), num(s.number), txt(s.status === 'voided' ? 'Anulada' : 'Completada'), txt(PAYMENT_LABEL[s.payment_method]), txt(s.customer_name),
        txt(codeLabel(it.variant.product.code)), txt(displayName(it.variant.product)), txt(it.variant.color_name), txt(it.size), num(it.qty),
        num(it.unit_price, true), num(it.qty * it.unit_price, true), idx === 0 ? num(s.total, true) : null, idx === 0 ? num(s.credit_applied, true) : null, txt(idx === 0 ? s.note : '')])
    })
  }

  const retSheet: Cell[][] = [head(['Fecha', 'Número', 'Venta', 'Tipo', 'Pares', 'Valor devuelto', 'Dinero entregado', 'Método'])]
  for (const r of rets) {
    retSheet.push([date(r.created_at), num(r.number), num(r.sale?.number), txt(r.kind === 'refund' ? 'Devolución' : 'Cambio'),
      num(r.items.reduce((t, i) => t + i.qty, 0)), num(r.returned_total, true), num(r.refund_total, true), txt(r.refund_method ? PAYMENT_LABEL[r.refund_method] : '')])
  }

  const cashSheet: Cell[][] = [head(['Desde', 'Hasta', 'Ventas', 'Efectivo neto', 'Fondo inicial', 'Esperado', 'Contado', 'Diferencia', 'Nota'])]
  for (const c of closings) {
    cashSheet.push([date(c.period_start), date(c.period_end), num(c.summary.sales_count), num(c.summary.cash_net, true), num(c.opening_cash, true),
      num(c.expected_cash, true), num(c.counted_cash, true), num(c.difference, true), txt(c.note)])
  }

  const safe = storeName.normalize('NFD').replace(/[^\w\s-]/g, '').trim().replace(/\s+/g, ' ')
  await writeXlsxFile([invSheet, salesSheet, retSheet, cashSheet] as never, {
    sheets: ['Inventario', 'Ventas', 'Devoluciones', 'Caja'],
    fileName: `${safe} - ${label}.xlsx`,
    stickyRowsCount: 1,
  } as never)
  return { products: inv.length, sales: sales.length }
}
