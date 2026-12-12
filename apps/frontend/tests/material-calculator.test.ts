import { describe, expect, it } from 'vitest'
import { calculateCost, calculateMaterial } from '../src/models/planning/material-calculator'

describe('material calculation', () => {
  it('rounds purchases to whole sales units after exclusions and waste', () => {
    const result = calculateMaterial({ method: 'AREA', unit: 'thùng', coveragePerUnit: 1.44, wastePercent: 10 }, { areas: [20, 12], exclusions: [2], wastePercent: 10 })
    expect(result?.quantity).toBe(23)
    expect(result?.purchasedCoverage).toBeCloseTo(33.12)
    expect(result!.quantity * 340000).toBe(7820000)
  })
  it('accounts for paint coats and avoids rounding up floating point noise', () => {
    expect(calculateMaterial({ method: 'PAINT', unit: 'thùng', coveragePerUnit: 10, wastePercent: 0, coats: 2 }, { areas: [20], exclusions: [], wastePercent: 0 })?.quantity).toBe(4)
    expect(calculateMaterial({ method: 'AREA', unit: 'hộp', coveragePerUnit: 0.1, wastePercent: 0 }, { areas: [0.3], exclusions: [], wastePercent: 0 })?.quantity).toBe(3)
  })
  it('rejects invalid or unbounded input', () => {
    const config = { method: 'AREA' as const, unit: 'hộp', coveragePerUnit: 1, wastePercent: 0 }
    expect(calculateMaterial(config, { areas: [1], exclusions: [2], wastePercent: 0 })).toBeNull()
    expect(calculateMaterial(config, { areas: [Infinity], exclusions: [], wastePercent: 0 })).toBeNull()
    expect(calculateMaterial(config, { areas: [1], exclusions: [], wastePercent: -1 })).toBeNull()
    expect(calculateMaterial({ ...config, coveragePerUnit: 0 }, { areas: [1], exclusions: [], wastePercent: 0 })).toBeNull()
  })
  it('calculates decimal prices in hundredths without accepting invalid prices', () => {
    expect(calculateCost('1.10', 3)).toBe(3.3)
    expect(calculateCost('1.001', 3)).toBeNull()
    expect(calculateCost(null, 3)).toBeNull()
  })
})
