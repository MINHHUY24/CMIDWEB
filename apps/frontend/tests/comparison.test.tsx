import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import { ComparisonProvider } from '../src/controllers/state/ComparisonContext'
import { CompareButton, ComparisonTray } from '../src/views/components/product/ComparisonControls'
import { TrangSoSanh } from '../src/views/pages/TrangSoSanh'
import type { Product } from '../src/models/product'

const fixtures = vi.hoisted(() => ({ api: vi.fn() }))
vi.mock('../src/services/api', async (importOriginal) => ({ ...await importOriginal<typeof import('../src/services/api')>(), apiFetch: fixtures.api }))
const product = (id: number, categoryId = 1): Product => ({ id, sku: `SP-${id}`, name: `Sản phẩm ${id}`, slug: `sp-${id}`, description: null, price: '100000', unit: 'cái', saleType: 'DIRECT_ORDER', status: 'ACTIVE', category: { id: categoryId, name: 'Danh mục', slug: `danh-muc-${categoryId}` }, brand: null, images: [], models3D: [], isComparable: true })
const products = [product(1), product(2), product(3), product(4), product(5), product(6, 2)]
beforeEach(() => {
  localStorage.clear()
  fixtures.api.mockReset().mockImplementation((url: string) => url === '/products' ? Promise.resolve(products) : Promise.resolve({ products: url.split('ids=')[1].split(',').map((id) => ({ id: Number(id), name: `Sản phẩm ${id}`, categoryId: Number(id) === 6 ? 2 : 1, images: [] })), removedIds: [] }))
})
afterEach(cleanup)
it('selects at most three products across categories, toggles a selection, and persists ids only', async () => {
  render(<MemoryRouter><ComparisonProvider>{products.map((item) => <CompareButton key={item.id} product={item} />)}<ComparisonTray /></ComparisonProvider></MemoryRouter>)
  const firstButton = screen.getByRole('button', { name: 'Thêm vào so sánh: Sản phẩm 1' })
  expect(firstButton.getAttribute('aria-pressed')).toBe('false')
  for (let i = 0; i < 3; i++) {
    fireEvent.click(screen.getAllByTitle('Thêm vào so sánh')[0])
    await waitFor(() => expect(screen.getAllByTitle('Bỏ khỏi so sánh')).toHaveLength(i + 1))
  }
  expect(firstButton.getAttribute('aria-pressed')).toBe('true')
  expect(firstButton.textContent).toContain('Đã chọn')
  fireEvent.click(screen.getAllByTitle('Thêm vào so sánh')[0])
  expect(screen.getByRole('status').textContent).toMatch(/tối đa 3/)
  expect(JSON.parse(localStorage.getItem('cmid-comparison-v1')!)).toEqual([1, 2, 3])
  fireEvent.click(screen.getAllByTitle('Bỏ khỏi so sánh')[0])
  expect(firstButton.getAttribute('aria-pressed')).toBe('false')
  expect(firstButton.textContent).toContain('So sánh')
  fireEvent.click(screen.getAllByTitle('Thêm vào so sánh').at(-1)!)
  expect(screen.getByRole('button', { name: 'Bỏ khỏi so sánh: Sản phẩm 6' }).getAttribute('aria-pressed')).toBe('true')
  await waitFor(() => expect(JSON.parse(localStorage.getItem('cmid-comparison-v1')!)).toEqual([2, 3, 6]))
})

it('shows two empty slots for one product and lets the customer choose a second', async () => {
  render(<MemoryRouter><ComparisonProvider><CompareButton product={products[0]} /><ComparisonTray /></ComparisonProvider></MemoryRouter>)
  fireEvent.click(screen.getByTitle('Thêm vào so sánh'))
  fireEvent.click(screen.getByRole('button', { name: /So sánh \(1\)/ }))
  const tray = screen.getByRole('complementary', { name: 'Danh sách so sánh' })
  expect(within(tray).queryByRole('button', { name: 'Xóa tất cả' })).toBeNull()
  expect(within(tray).getAllByRole('button', { name: /Chọn sản phẩm so sánh \d/ })).toHaveLength(2)
  expect((within(tray).getByRole('button', { name: 'So sánh' }) as HTMLButtonElement).disabled).toBe(true)
  const emptySlot = within(tray).getByRole('button', { name: 'Chọn sản phẩm so sánh 2' }) as HTMLButtonElement
  await waitFor(() => expect(emptySlot.disabled).toBe(false))
  fireEvent.click(emptySlot)
  const search = await screen.findByRole('textbox', { name: 'Tìm sản phẩm' })
  fireEvent.change(search, { target: { value: 'Sản phẩm 6' } })
  fireEvent.click(await screen.findByRole('button', { name: 'Sản phẩm 6' }))
  await waitFor(() => expect(within(tray).getAllByRole('button', { name: /Chọn sản phẩm so sánh \d/ })).toHaveLength(1))
  await waitFor(() => expect(within(tray).getByRole('link', { name: 'So sánh' }).getAttribute('href')).toBe('/so-sanh'))
  expect(JSON.parse(localStorage.getItem('cmid-comparison-v1')!)).toEqual([1, 6])
})

it('retains three items from an older four-product selection and explains the change', async () => {
  localStorage.setItem('cmid-comparison-v1', JSON.stringify([1, 2, 3, 4]))
  render(<MemoryRouter><ComparisonProvider><ComparisonTray /></ComparisonProvider></MemoryRouter>)
  expect(screen.getByRole('button', { name: /So sánh \(3\)/ })).toBeTruthy()
  expect(screen.getByRole('status').textContent).toMatch(/rút còn 3/)
  await waitFor(() => expect(JSON.parse(localStorage.getItem('cmid-comparison-v1')!)).toEqual([1, 2, 3]))
})

it('keeps the difference toggle and product selectors without a share button', async () => {
  localStorage.setItem('cmid-comparison-v1', JSON.stringify([1, 2]))
  render(<MemoryRouter><ComparisonProvider><TrangSoSanh /></ComparisonProvider></MemoryRouter>)
  await screen.findByRole('heading', { name: 'Sản phẩm 1' })
  expect(screen.queryByRole('button', { name: 'Chia sẻ' })).toBeNull()
  const replace = screen.getByRole('button', { name: 'Thay sản phẩm: Sản phẩm 1' })
  fireEvent.click(replace)
  const search = await screen.findByRole('searchbox', { name: 'Tìm sản phẩm' })
  expect(document.activeElement).toBe(search)
  fireEvent.change(search, { target: { value: 'Sản phẩm 6' } })
  const option = await screen.findByRole('button', { name: 'Sản phẩm 6' })
  fireEvent.keyDown(search, { key: 'ArrowDown' })
  expect(document.activeElement).toBe(option)
  fireEvent.keyDown(option, { key: 'Escape' })
  expect(document.activeElement).toBe(replace)
  fireEvent.click(replace)
  fireEvent.change(screen.getByRole('searchbox', { name: 'Tìm sản phẩm' }), { target: { value: 'Sản phẩm 6' } })
  fireEvent.click(await screen.findByRole('button', { name: 'Sản phẩm 6' }))
  await waitFor(() => expect(JSON.parse(localStorage.getItem('cmid-comparison-v1')!)).toEqual([6, 2]))
  await screen.findByRole('heading', { name: 'Sản phẩm 6' })
  const difference = screen.getByRole('checkbox', { name: 'Chỉ hiển thị khác biệt' }) as HTMLInputElement
  fireEvent.click(difference)
  expect(difference.checked).toBe(true)
})

it('does not show the comparison table until two products have been selected', async () => {
  localStorage.setItem('cmid-comparison-v1', JSON.stringify([1]))
  render(<MemoryRouter><ComparisonProvider><TrangSoSanh /></ComparisonProvider></MemoryRouter>)
  await screen.findByText(/Chọn ít nhất hai sản phẩm/)
  fireEvent.click(await screen.findByRole('button', { name: 'Thêm sản phẩm' }))
  expect(await screen.findByRole('button', { name: 'Sản phẩm 6' })).toBeTruthy()
  expect(screen.queryByRole('heading', { name: 'Thông tin sản phẩm' })).toBeNull()
})

it('keeps the bottom-left comparison entry available if synchronization fails', async () => {
  fixtures.api.mockRejectedValue(new Error('offline'))
  render(<MemoryRouter><ComparisonProvider><CompareButton product={products[0]} /><ComparisonTray /></ComparisonProvider></MemoryRouter>)
  fireEvent.click(screen.getByTitle('Thêm vào so sánh'))
  expect(screen.getByRole('button', { name: /So sánh \(1\)/ })).toBeTruthy()
  await waitFor(() => expect(screen.getByRole('status').textContent).toMatch(/Không thể cập nhật/))
  fireEvent.click(screen.getByRole('button', { name: 'Đóng thông báo' }))
  expect(screen.getByRole('button', { name: /So sánh \(1\)/ })).toBeTruthy()
  expect(JSON.parse(localStorage.getItem('cmid-comparison-v1')!)).toEqual([1])
})
