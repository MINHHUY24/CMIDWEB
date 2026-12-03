/*
 * Vai trò: Giữ filter catalogue Admin khi mở rồi quay lại editor.
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { AdminProductsListView, type AdminProductListFilters } from '../src/views/pages/admin/GiaoDienThuongMaiQuanTri'
import type { Product } from '../src/models/product'

const product: Product = {
  id: 8,
  sku: 'CMID-CHAIR-01',
  name: 'Ghế thư giãn CMID',
  slug: 'ghe-thu-gian-cmid',
  description: null,
  price: '4500000',
  unit: 'chiếc',
  saleType: 'REQUEST_QUOTE',
  status: 'ACTIVE',
  category: {
    id: 4,
    name: 'Nội thất phòng khách',
    slug: 'noi-that-phong-khach',
  },
  brand: null,
  images: [],
  models3D: [],
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it('keeps category and sale type filters after returning from a product editor', () => {
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    callback(0)
    return 1
  })

  render(<ProductListFlow />)

  fireEvent.click(screen.getByRole('button', { name: 'Lọc danh mục' }))
  fireEvent.click(screen.getByRole('option', { name: 'Nội thất phòng khách' }))
  fireEvent.click(screen.getByRole('button', { name: 'Lọc loại bán' }))
  fireEvent.click(screen.getByRole('option', { name: 'Liên hệ báo giá' }))

  fireEvent.click(screen.getByRole('button', { name: `Chỉnh sửa ${product.name}` }))
  fireEvent.click(screen.getByRole('button', { name: 'Quay lại danh sách' }))

  expect(screen.getByRole('button', { name: 'Lọc danh mục' }).textContent).toContain('Nội thất phòng khách')
  expect(screen.getByRole('button', { name: 'Lọc loại bán' }).textContent).toContain('Liên hệ báo giá')
})

it('shows reserved inventory as out of stock and returns it to active when stock is available', () => {
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    callback(0)
    return 1
  })
  const reservedProduct: Product = { ...product, saleType: 'DIRECT_ORDER', stock: 5, reservedStock: 5, availableStock: 0 }
  const { rerender } = render(<ProductListFlow products={[reservedProduct]} />)
  const status = () => screen.getByRole('button', { name: `Cập nhật trạng thái ${product.name}` })
  expect(status().textContent).toBe('Hết hàng')
  expect(status().classList.contains('is-danger')).toBe(true)
  expect(screen.getByText('0 chiếc khả dụng')).toBeTruthy()
  expect(screen.getByText('Trong kho 5 · Đang giữ 5')).toBeTruthy()

  fireEvent.click(screen.getByRole('button', { name: 'Lọc trạng thái' }))
  fireEvent.click(screen.getByRole('option', { name: 'Hết hàng', exact: true }))
  expect(screen.getByText(product.name)).toBeTruthy()

  rerender(<ProductListFlow products={[{ ...reservedProduct, reservedStock: 4, availableStock: 1 }]} />)
  expect(screen.queryByText(product.name)).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Lọc trạng thái' }))
  fireEvent.click(screen.getByRole('option', { name: 'Đang bán', exact: true }))
  expect(status().textContent).toBe('Đang bán')
  expect(screen.getByText('1 chiếc khả dụng')).toBeTruthy()
})

function ProductListFlow({ products = [product] }: { products?: Product[] }) {
  const [filters, setFilters] = useState<AdminProductListFilters>({
    search: '',
    category: 'ALL',
    status: 'ALL',
    saleType: 'ALL',
  })
  const [isEditing, setIsEditing] = useState(false)

  if (isEditing) {
    return <button type="button" onClick={() => setIsEditing(false)}>Quay lại danh sách</button>
  }

  return (
    <AdminProductsListView
      products={products}
      filters={filters}
      isLoading={false}
      errorMessage={null}
      onRetry={() => {}}
      onFiltersChange={setFilters}
      onCreate={() => {}}
      onEdit={() => setIsEditing(true)}
      onDelete={async () => {}}
      onStatusChange={async () => {}}
      canChangeStatus
    />
  )
}
