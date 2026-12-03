import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { useProductsController } from '../src/controllers/catalog/useProductsController'
import type { Product } from '../src/models/product'
import { getProducts } from '../src/services/product.service'

vi.mock('../src/services/product.service', () => ({ getProducts: vi.fn() }))

afterEach(() => { cleanup(); vi.resetAllMocks() })

const product = (id: number, stock: number): Product => ({
  id, stock, availableStock: stock, reservedStock: 0, sku: `SKU-${id}`,
  name: `Sản phẩm ${id}`, slug: `san-pham-${id}`, description: null,
  price: '10000', unit: 'cái', saleType: 'DIRECT_ORDER', status: 'ACTIVE',
  category: null, brand: null, images: [], models3D: [],
})

it('updates only the saved product immediately without fetching the list again', async () => {
  vi.mocked(getProducts).mockResolvedValue([product(1, 15), product(2, 10)])
  const { result } = renderHook(() => useProductsController({ includeModels: true }))
  await waitFor(() => expect(result.current.isLoading).toBe(false))
  act(() => result.current.upsertProduct(product(1, 1)))
  expect(result.current.products.map(({ id, stock }) => [id, stock])).toEqual([[1, 1], [2, 10]])
  expect(getProducts).toHaveBeenCalledTimes(1)
})

it('does not overwrite a just-saved product with an older pending list response', async () => {
  let resolveList!: (products: Product[]) => void
  vi.mocked(getProducts).mockReturnValue(new Promise((resolve) => { resolveList = resolve }))
  const { result } = renderHook(() => useProductsController({ includeModels: true }))
  act(() => result.current.upsertProduct(product(1, 1)))
  await act(async () => { resolveList([product(1, 15), product(2, 10)]) })
  expect(result.current.products.map(({ id, stock }) => [id, stock])).toEqual([[1, 1], [2, 10]])
})
