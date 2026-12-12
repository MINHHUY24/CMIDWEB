import type { MaterialCalculatorConfig } from '../product'

export interface MaterialCalculationInput {
  areas: number[]
  exclusions: number[]
  wastePercent: number
  coats?: number
}

/** Multiply decimal prices in hundredths, avoiding floating point money drift. */
export function calculateCost(price: string | null, quantity: number): number | null {
  if (price === null || !/^\d+(?:\.\d{1,2})?$/.test(price) || !Number.isSafeInteger(quantity) || quantity <= 0) return null
  const [whole, fraction = ''] = price.split('.')
  const cents = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'))
  const total = cents * BigInt(quantity)
  return total <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(total) / 100 : null
}

/** Whole sales units only, matching the existing integer cart and inventory. */
export function calculateMaterial(config: MaterialCalculatorConfig, input: MaterialCalculationInput) {
  const validNumber = (value: number) => Number.isFinite(value) && value >= 0 && value <= 1_000_000
  if (!config || !['AREA', 'PAINT'].includes(config.method) || !config.unit?.trim() ||
    !validNumber(config.coveragePerUnit) || config.coveragePerUnit <= 0 ||
    !input.areas.length || !input.areas.every(validNumber) || !input.exclusions.every(validNumber) ||
    !validNumber(input.wastePercent) || input.wastePercent > 100) return null
  const grossArea = input.areas.reduce((sum, value) => sum + value, 0)
  const excludedArea = input.exclusions.reduce((sum, value) => sum + value, 0)
  const netArea = grossArea - excludedArea
  const coats = config.method === 'PAINT' ? input.coats ?? config.coats : 1
  if (netArea <= 0 || netArea > 1_000_000 || !Number.isInteger(coats) || !coats || coats < 1 || coats > 1_000_000) return null
  const requiredArea = netArea * (1 + input.wastePercent / 100)
  const coveredWork = requiredArea * coats
  // Round only floating point noise at the integer boundary, not real shortfalls.
  const ratio = coveredWork / config.coveragePerUnit
  const nearest = Math.round(ratio)
  const quantity = Math.abs(ratio - nearest) <= Number.EPSILON * Math.max(1, ratio) * 8 ? nearest : Math.ceil(ratio)
  if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 2_147_483_647) return null
  const purchasedCoverage = quantity * config.coveragePerUnit
  return { grossArea, excludedArea, netArea, requiredArea, coats, quantity, purchasedCoverage, surplusCoverage: purchasedCoverage - coveredWork }
}
