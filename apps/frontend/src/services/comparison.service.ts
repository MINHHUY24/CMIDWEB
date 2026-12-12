import { ApiError, apiFetch } from './api'
import { MAX_COMPARISON_PRODUCTS, type ComparisonProduct } from '../controllers/state/comparison-context'
import type { Product } from '../models/product'

interface ComparisonResponse { products: ComparisonProduct[]; removedIds: number[] }

/** Older CMID servers route /comparison through their numeric product route.
 * In that case the public catalogue supplies the same public product fields.
 * Do not mask ordinary validation, authorization, or server errors. */
export async function getComparison(ids: number[]): Promise<ComparisonResponse> {
  if (!ids.length || ids.length > MAX_COMPARISON_PRODUCTS || new Set(ids).size !== ids.length || ids.some((id) => !Number.isInteger(id) || id <= 0 || id > 2147483647)) {
    throw new Error('Chọn từ một đến ba sản phẩm hợp lệ.')
  }
  try {
    return await apiFetch<ComparisonResponse>(`/products/comparison?ids=${ids.join(',')}`)
  } catch (error) {
    // An earlier comparison API rejects mixed categories. Fetch each item through
    // that same endpoint so its publication and eligibility checks still apply.
    if (ids.length > 1 && error instanceof ApiError && error.status === 400 && /phải thuộc cùng nhóm so sánh/i.test(error.message)) {
      const results = await Promise.all(ids.map((id) => getComparison([id])))
      return { products: results.flatMap((result) => result.products), removedIds: results.flatMap((result) => result.removedIds) }
    }
    const legacyServer = error instanceof ApiError && (error.status === 404 ||
      (error.status === 400 && /numeric string is expected/i.test(error.message)))
    if (!legacyServer) throw error
  }

  const catalogue = await apiFetch<Product[]>('/products')
  const byId = new Map(catalogue.filter((product) =>
    product.isComparable !== false && product.category &&
    (product.status === 'ACTIVE' || product.status === 'OUT_OF_STOCK'),
  ).map((product) => [product.id, product]))
  const found = ids.flatMap((id) => {
    const product = byId.get(id)
    if (!product?.category) return []
    const result: ComparisonProduct = {
      id: product.id, sku: product.sku, name: product.name, slug: product.slug,
      price: product.saleType === 'REQUEST_QUOTE' ? null : product.price,
      unit: product.unit, saleType: product.saleType, status: product.status,
      categoryId: product.category.id, category: product.category, brand: product.brand,
      technicalSpecifications: product.technicalSpecifications ?? null,
      images: product.images.slice(0, 1),
    }
    return [result]
  })
  return { products: found, removedIds: ids.filter((id) => !byId.has(id)) }
}
