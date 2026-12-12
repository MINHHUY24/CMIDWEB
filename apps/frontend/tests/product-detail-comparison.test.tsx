import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { ComparisonProvider } from '../src/controllers/state/ComparisonContext'
import { TrangChiTietSanPham } from '../src/views/pages/TrangChiTietSanPham'

const fixture = vi.hoisted(() => ({ product: { id: 1, sku: 'GHE-1', name: 'Ghế CMID', slug: 'ghe-cmid', description: null, price: '100000', unit: 'cái', status: 'ACTIVE', saleType: 'DIRECT_ORDER', availableStock: 5, category: { id: 1, name: 'Ghế', slug: 'ghe' }, brand: null, images: [], models3D: [], technicalSpecifications: [], isComparable: true } }))
vi.mock('../src/controllers/state/NgonNguContext', async () => { const { siteContent } = await import('../src/models/content/site-content'); return { useLanguage: () => ({ language: 'vi', content: siteContent.vi }) } })
vi.mock('../src/controllers/state/GioHangContext', () => ({ useCart: () => ({ addItem: vi.fn(), dismissCartToast: vi.fn() }) }))
vi.mock('../src/controllers/catalog/useProductController', () => ({ useProductController: () => ({ product: fixture.product, isLoading: false, errorMessage: null, retry: vi.fn() }) }))
vi.mock('../src/controllers/catalog/useProductsController', () => ({ useProductsController: () => ({ products: [], isLoading: false, errorMessage: null, retry: vi.fn() }) }))
vi.mock('../src/views/components/product/ThuVienAnhSanPham', () => ({ ThuVienAnhSanPham: () => <div>Thư viện ảnh</div> }))
vi.mock('../src/views/components/product/TheSanPhamLienQuan', () => ({ TheSanPhamLienQuan: () => null }))
vi.mock('../src/views/components/common/CamKetDichVu', () => ({ CamKetDichVu: () => null }))
vi.mock('../src/views/components/common/Seo', () => ({ Seo: () => null }))
beforeEach(() => localStorage.clear())
afterEach(cleanup)
it('places comparison and the quantity control in the same purchase row', () => {
  const view = render(<MemoryRouter initialEntries={['/products/1']}><ComparisonProvider><Routes><Route path="/products/:id" element={<TrangChiTietSanPham />} /></Routes></ComparisonProvider></MemoryRouter>)
  const row = view.container.querySelector('.product-detail-purchase-row') as HTMLElement
  expect(row).toBeTruthy()
  expect(row.querySelector('.product-detail-quantity')).toBeTruthy()
  expect(within(row).getByRole('button', { name: 'Thêm vào so sánh: Ghế CMID' })).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Mua ngay' })).toBeTruthy()
})
