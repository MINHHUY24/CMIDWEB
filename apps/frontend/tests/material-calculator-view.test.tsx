import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import type { Product } from '../src/models/product'
import { MaterialCalculator } from '../src/views/components/product/MaterialCalculator'

afterEach(() => { cleanup(); vi.unstubAllGlobals() })
const product = {
  id: 1, name: 'Gạch thử', unit: 'thùng', saleType: 'DIRECT_ORDER', price: '340000',
  materialCalculatorEnabled: true,
  materialCalculatorConfig: { method: 'AREA', unit: 'thùng', coveragePerUnit: 1.44, wastePercent: 10 },
} as Product

it('calculates configured area and applies only an available whole quantity', () => {
  const apply = vi.fn()
  render(<MemoryRouter><MaterialCalculator product={product} available={30} onApply={apply} /></MemoryRouter>)
  fireEvent.click(screen.getByRole('button', { name: /Tính toán vật liệu/ }))
  fireEvent.change(screen.getByLabelText('Diện tích khu vực 1 (m²)'), { target: { value: '30' } })
  expect(screen.getByText('23 thùng')).toBeTruthy()
  expect(screen.getByText('7.820.000 đ')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Áp dụng số lượng' }))
  expect(apply).toHaveBeenCalledWith(23)
})

it('does not allow applying a quantity above availability', () => {
  render(<MemoryRouter><MaterialCalculator product={product} available={5} onApply={vi.fn()} /></MemoryRouter>)
  fireEvent.click(screen.getByRole('button', { name: /Tính toán vật liệu/ }))
  fireEvent.change(screen.getByLabelText('Diện tích khu vực 1 (m²)'), { target: { value: '30' } })
  expect((screen.getByRole('button', { name: 'Áp dụng số lượng' }) as HTMLButtonElement).disabled).toBe(true)
})

it('opens a mobile dialog and restores scrolling on Escape', () => {
  vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
  render(<MemoryRouter><MaterialCalculator product={product} available={30} onApply={vi.fn()} /></MemoryRouter>)
  const trigger = screen.getByRole('button', { name: /Tính toán vật liệu/ })
  trigger.focus()
  fireEvent.click(trigger)
  expect(screen.getByRole('dialog', { name: 'Tính toán vật liệu' })).toBeTruthy()
  expect(document.body.style.overflow).toBe('hidden')
  fireEvent.keyDown(document, { key: 'Escape' })
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(document.body.style.overflow).toBe('')
  expect(document.activeElement).toBe(trigger)
})
