import type { Product } from './product'

type ProductStock = Pick<Product, 'stock' | 'availableStock' | 'reservedStock'>
type ProductAvailability = ProductStock & Pick<Product, 'status' | 'saleType'>

export function getAvailableStock(product: ProductStock) {
  return Math.max(0, product.availableStock ?? ((product.stock ?? 0) - (product.reservedStock ?? 0)))
}

export function availableUnits(product: ProductAvailability) {
  return product.status === 'ACTIVE' && product.saleType === 'DIRECT_ORDER'
    ? Math.floor(getAvailableStock(product))
    : 0
}

export function getEffectiveProductStatus(product: ProductAvailability) {
  return product.status === 'ACTIVE' && product.saleType === 'DIRECT_ORDER' && availableUnits(product) === 0
    ? 'OUT_OF_STOCK'
    : product.status
}
