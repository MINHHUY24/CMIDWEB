import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getComparison } from '../src/services/comparison.service'
import { ApiError, apiFetch } from '../src/services/api'

vi.mock('../src/services/api', () => {
  class ApiError extends Error {
    status?: number
    constructor(message: string, status?: number) { super(message); this.status = status }
  }
  return { ApiError, apiFetch: vi.fn() }
})
const item = (id: number, status = 'ACTIVE', comparable = true) => ({ id, sku: `S${id}`, name: `Sản phẩm ${id}`, slug: `sp-${id}`, price: '100', unit: 'cái', saleType: 'DIRECT_ORDER', status, category: { id: 1, name: 'Ghế', slug: 'ghe' }, brand: null, images: [], technicalSpecifications: [], isComparable: comparable })
beforeEach(() => vi.mocked(apiFetch).mockReset())
describe('comparison compatibility', () => {
  it('uses the current backend comparison endpoint when available', async () => {
    vi.mocked(apiFetch).mockResolvedValueOnce({ products: [], removedIds: [3] })
    expect(await getComparison([3])).toEqual({ products: [], removedIds: [3] })
    expect(apiFetch).toHaveBeenCalledTimes(1)
  })
  it('loads eligible public products from an older backend without a comparison route', async () => {
    vi.mocked(apiFetch).mockRejectedValueOnce(new ApiError('Validation failed (numeric string is expected)', 400))
      .mockResolvedValueOnce([item(1), { ...item(2, 'OUT_OF_STOCK'), category: { id: 2, name: 'Bàn', slug: 'ban' } }, item(3, 'INACTIVE'), item(4, 'ACTIVE', false), { ...item(5), saleType: 'REQUEST_QUOTE', price: '999' }])
    const result = await getComparison([1, 2, 5])
    expect(result.products.map((product) => product.id)).toEqual([1, 2, 5])
    expect(result.products[2].price).toBeNull()
    expect(result.products[1].categoryId).toBe(2)
    expect(result.removedIds).toEqual([])
    expect(apiFetch).toHaveBeenNthCalledWith(2, '/products')
    vi.mocked(apiFetch).mockRejectedValueOnce(new ApiError('Validation failed (numeric string is expected)', 400)).mockResolvedValueOnce([item(3, 'INACTIVE'), item(4, 'ACTIVE', false)])
    expect((await getComparison([3, 4])).removedIds).toEqual([3, 4])
  })
  it('uses individual checked API responses when an older comparison endpoint rejects mixed categories', async () => {
    vi.mocked(apiFetch).mockRejectedValueOnce(new ApiError('Các sản phẩm phải thuộc cùng nhóm so sánh.', 400))
      .mockResolvedValueOnce({ products: [{ id: 1, categoryId: 1 }], removedIds: [] })
      .mockResolvedValueOnce({ products: [{ id: 2, categoryId: 2 }], removedIds: [] })
    const result = await getComparison([1, 2])
    expect(result.products.map((product) => product.id)).toEqual([1, 2])
    expect(apiFetch).toHaveBeenNthCalledWith(2, '/products/comparison?ids=1')
    expect(apiFetch).toHaveBeenNthCalledWith(3, '/products/comparison?ids=2')
  })
  it('does not hide an actual server error behind the legacy fallback', async () => {
    vi.mocked(apiFetch).mockRejectedValueOnce(new ApiError('Server error', 500))
    await expect(getComparison([1])).rejects.toThrow('Server error')
    expect(apiFetch).toHaveBeenCalledTimes(1)
  })
  it('rejects more than three products before contacting the API', async () => {
    await expect(getComparison([1, 2, 3, 4])).rejects.toThrow('ba sản phẩm')
    expect(apiFetch).not.toHaveBeenCalled()
  })
})
