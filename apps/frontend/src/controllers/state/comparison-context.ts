import { createContext, useContext } from 'react'
import type { Product } from '../../models/product'

export const MAX_COMPARISON_PRODUCTS = 3

export interface ComparisonProduct {
  id: number; sku: string; name: string; slug: string; price: string | null; unit: string | null;
  saleType: Product['saleType']; status: Product['status']; categoryId: number;
  category: { id: number; name: string; slug: string } | null; brand: { name: string } | null;
  technicalSpecifications: { label: string; value: string }[] | null;
  images: { imageUrl: string; altText: string | null }[]
}
type ComparisonContextValue = { ids: number[]; products: ComparisonProduct[]; message: string; toggle: (product: Product) => void; remove: (id: number) => void; clear: () => void; load: (ids: number[]) => void; retry: () => void; dismissMessage: () => void }
export const ComparisonContext = createContext<ComparisonContextValue | null>(null)
export function useComparison() { return useContext(ComparisonContext) }
