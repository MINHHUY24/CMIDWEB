import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import { ProductCard } from '../src/views/components/product/TheSanPham'
import { ComparisonProvider } from '../src/controllers/state/ComparisonContext'
import { siteContent } from '../src/models/content/site-content'
import type { Product } from '../src/models/product'

vi.mock('../src/controllers/state/GioHangContext', () => ({ useCart: () => ({ addItem: vi.fn() }) }))
vi.mock('../src/controllers/state/NgonNguContext', () => ({ useLanguage: () => ({ content: siteContent.vi, language: 'vi' }) }))
afterEach(() => { cleanup(); localStorage.clear() })
const product: Product = { id: 1, name: 'Ghế CMID', sku: 'GHE-1', slug: 'ghe-cmid', description: null, status: 'ACTIVE', saleType: 'DIRECT_ORDER', category: { id: 1, name: 'Ghế', slug: 'ghe' }, brand: null, images: [], models3D: [], price: '100', unit: 'cái', availableStock: 4, isComparable: true }
it('keeps comparison controls outside catalogue and related-product cards', () => {
  localStorage.clear()
  render(<MemoryRouter><ComparisonProvider><ProductCard product={product} /><ProductCard product={product} variant="showcase" /></ComparisonProvider></MemoryRouter>)
  expect(screen.queryByTitle('Thêm vào so sánh')).toBeNull()
  expect(screen.getByRole('button', { name: /thêm vào giỏ/i })).toBeTruthy()
})
