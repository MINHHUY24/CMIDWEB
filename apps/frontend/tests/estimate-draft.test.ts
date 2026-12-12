import { webcrypto } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { appendEstimateLine, estimateRequestKey, estimateStorageKey, readEstimate } from '../src/models/planning/estimate-draft'

beforeEach(() => localStorage.clear())
afterEach(() => vi.unstubAllGlobals())
describe('estimate draft', () => {
  it('stores a calculated line by product id and restores it without a price', () => {
    appendEstimateLine('', 'Phòng khách', { productId: 42, area: '30', exclusion: '0', waste: '10', coats: '', quantity: '', surface: 'floor' })
    const restored = readEstimate()
    expect(restored.rooms[0].name).toBe('Phòng khách')
    expect(restored.rooms[0].lines[0]).toMatchObject({ productId: 42, area: '30', waste: '10' })
    expect(localStorage.getItem(estimateStorageKey)).not.toContain('price')
    appendEstimateLine(restored.rooms[0].id, '', { productId: 43, area: '20', exclusion: '2', waste: '5', coats: '2', quantity: '', surface: 'wall' })
    expect(readEstimate().rooms[0].lines).toHaveLength(2)
  })
  it('does not restore unknown versions or malformed rooms', () => {
    localStorage.setItem(estimateStorageKey, JSON.stringify({ version: 2, name: 'x', rooms: [] }))
    expect(readEstimate().rooms).toEqual([])
    localStorage.setItem(estimateStorageKey, JSON.stringify({ version: 1, name: 'x', rooms: [{ id: 'x', name: 'x', lines: [{ productId: -1 }] }] }))
    expect(readEstimate().rooms).toEqual([])
  })
  it('derives the same UUID for retries of the same estimate', async () => {
    vi.stubGlobal('crypto', webcrypto)
    const first = await estimateRequestKey('draft-and-customer')
    expect(first).toMatch(/^[a-f0-9]{8}-[a-f0-9]{4}-5[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/)
    expect(await estimateRequestKey('draft-and-customer')).toBe(first)
    expect(await estimateRequestKey('another-draft')).not.toBe(first)
  })
})
