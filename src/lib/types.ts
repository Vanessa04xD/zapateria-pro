export type Role = 'owner' | 'staff'
export type PaymentMethod = 'cash' | 'card' | 'transfer' | 'other'
export type MovementKind = 'entry' | 'sale' | 'return' | 'adjustment' | 'void'

export interface Store {
  id: string
  name: string
  slug: string
  whatsapp: string | null
  address: string | null
  currency: string
  catalog_enabled: boolean
  catalog_show_prices: boolean
  created_at: string
}

export interface Membership {
  role: Role
  store: Store
}

/** Fila de la vista `inventory`: una por variante (modelo + color). */
export interface InventoryItem {
  variant_id: string
  store_id: string
  product_id: string
  name: string
  brand: string | null
  category: string | null
  gender: string | null
  price: number | null
  color_name: string
  color_hex: string | null
  active: boolean
  created_at: string
  photo_path: string | null
  sizes: Record<string, number>
  total_qty: number
  code: number
  custom_name: string | null
}

export interface Product {
  id: string
  store_id: string
  code: number
  name: string | null
  brand: string | null
  category: string | null
  gender: string | null
  description: string | null
  price: number | null
  cost: number | null
  active: boolean
}

export interface VariantPhoto {
  id: string
  variant_id: string
  storage_path: string
  original_path: string | null
  is_primary: boolean
  studio_status: StudioStatus | null
  catalog_path: string | null
  ai_status: AiStatus
  ai_attempts: number
  ai_error: string | null
}

export type AiStatus = 'none' | 'generating' | 'review' | 'approved' | 'manual' | 'exhausted' | 'failed'

export interface AiVersion {
  id: string
  photo_id: string
  attempt: number
  path: string
  status: 'ready' | 'approved' | 'discarded'
  check_result: { same_product: boolean | null; score: number | null; differences: string; error?: string } | null
  created_at: string
}

export type StudioStatus = 'pending' | 'processing' | 'done' | 'failed' | 'skipped'

export interface Movement {
  id: number
  variant_id: string
  size: string
  qty: number
  kind: MovementKind
  note: string | null
  sale_id: string | null
  created_at: string
}

export interface Sale {
  id: string
  store_id: string
  number: number
  status: 'completed' | 'voided'
  payment_method: PaymentMethod
  customer_name: string | null
  total: number
  note: string | null
  created_at: string
  voided_at: string | null
  credit_applied: number
}

export interface SaleReturn {
  id: string
  sale_id: string
  number: number
  kind: 'refund' | 'exchange'
  returned_total: number
  refund_total: number
  refund_method: PaymentMethod | null
  exchange_sale_id: string | null
  note: string | null
  created_at: string
  items: { id: string; sale_item_id: string; qty: number; amount: number }[]
}

/** Cambio en curso: lo que la clienta devuelve queda como saldo para la venta nueva. */
export interface PendingExchange {
  sale_id: string
  sale_number: number
  items: { sale_item_id: string; qty: number; label: string; amount: number }[]
  credit: number
}

export interface CashSummary {
  from: string
  to: string
  sales_count: number
  sales_total: number
  credit_used: number
  voided_count: number
  pairs: number
  returns_count: number
  returned_pairs: number
  received: Partial<Record<PaymentMethod, number>>
  refunded: Partial<Record<PaymentMethod, number>>
  cash_net: number
}

export interface CashClosing {
  id: string
  period_start: string
  period_end: string
  opening_cash: number
  expected_cash: number
  counted_cash: number
  difference: number
  summary: CashSummary
  note: string | null
  created_at: string
}

export interface SaleItemRow {
  id: string
  sale_id: string
  variant_id: string
  size: string
  qty: number
  unit_price: number
}

export interface CartLine {
  variant_id: string
  size: string
  qty: number
  unit_price: number
  name: string
  color_name: string
  photo_path: string | null
  max: number
  /** El zapato no tenía precio registrado: hay que ponerlo al cobrar */
  needs_price?: boolean
}

export interface CatalogItem {
  variant_id: string
  product_id: string
  code: number
  name: string
  brand: string | null
  category: string | null
  gender: string | null
  description: string | null
  price: number | null
  color_name: string
  color_hex: string | null
  created_at: string
  photos: string[]
  cutout?: string | null  // portada recortada en transparente
  sizes: string[]
  low_stock: boolean
}

/** Marca de la tienda para su catálogo (colores y logo). Todo opcional: hay valores por defecto. */
export interface CatalogBrand {
  ink?: string; accent?: string; soft?: string; bg?: string; sand?: string
  logo_mask?: string; emblem_mask?: string; tagline?: string
}

export interface Catalog {
  store: {
    name: string; slug: string; whatsapp: string | null; address: string | null; currency: string
    show_prices: boolean
    brand: CatalogBrand
  }
  items: CatalogItem[]
}
