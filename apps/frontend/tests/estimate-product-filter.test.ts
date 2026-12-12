import { describe, expect, it } from 'vitest'
import { productMatchesRoom } from '../src/models/planning/estimate-product-filter'
import type { Product } from '../src/models/product'
import type { EstimateRoom } from '../src/models/planning/estimate-draft'

const item = (name: string, category: string): Product => ({ name, slug: '', category: { id: 1, name: category, slug: category } } as Product)
const room = (kind: string): EstimateRoom => ({ id: '1', name: kind, kind, lines: [] })
describe('estimator room suggestions', () => {
  it('shows shared materials and kitchen-related furniture while excluding unrelated office furniture', () => {
    expect(productMatchesRoom(item('Gạch ốp lát', 'gach-op-lat'), room('kitchen'))).toBe(true)
    expect(productMatchesRoom(item('Bàn ăn', 'noi-that-phong-an'), room('kitchen'))).toBe(true)
    expect(productMatchesRoom(item('Bàn làm việc', 'noi-that-van-phong'), room('kitchen'))).toBe(false)
    expect(productMatchesRoom(item('Bàn làm việc', 'noi-that-van-phong'), room('office'))).toBe(true)
  })
  it('keeps unknown or custom spaces unrestricted because the catalogue has no room tags', () => {
    expect(productMatchesRoom(item('Bàn làm việc', 'noi-that-van-phong'), room('custom'))).toBe(true)
    expect(productMatchesRoom(item('Bàn làm việc', 'noi-that-van-phong'), { id: '1', name: 'x', lines: [] })).toBe(true)
  })
})
