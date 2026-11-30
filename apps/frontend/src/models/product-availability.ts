import type { Product } from './product'

export function availableUnits(product: Product) {
  return product.status === 'ACTIVE' && product.saleType === 'DIRECT_ORDER'
    ? Math.max(0, Math.floor(product.availableStock ?? product.stock ?? 0))
    : 0
}
