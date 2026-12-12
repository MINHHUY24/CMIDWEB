import { expect, it } from 'vitest'
import { normalizeComparisonValue } from '../src/models/planning/normalize-comparison'

it('normalizes unambiguous units without equating missing data to zero', () => {
  expect(normalizeComparisonValue('100 cm')).toBe(normalizeComparisonValue('1 m'))
  expect(normalizeComparisonValue('1,5 L')).toBe(normalizeComparisonValue('1500 ml'))
  expect(normalizeComparisonValue('')).not.toBe(normalizeComparisonValue('0 m'))
  expect(normalizeComparisonValue('1 thùng')).not.toBe(normalizeComparisonValue('1 m²'))
})
