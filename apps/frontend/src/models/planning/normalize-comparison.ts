/** Only convert dimensions with an unambiguous known unit. */
export function normalizeComparisonValue(value: string): string {
  const text = value.trim().toLocaleLowerCase('vi').replace(/\s+/g, ' ')
  if (!text) return ''
  const match = text.match(/^(-?\d+(?:[.,]\d+)?)\s*(mm|cm|m|mm²|cm²|m²|kg|g|l|ml)$/u)
  if (!match) return text
  const number = Number(match[1].replace(',', '.'))
  const units: Record<string, [string, number]> = { mm: ['length', .001], cm: ['length', .01], m: ['length', 1], 'mm²': ['area', .000001], 'cm²': ['area', .0001], 'm²': ['area', 1], g: ['mass', .001], kg: ['mass', 1], ml: ['volume', .001], l: ['volume', 1] }
  const [dimension, multiplier] = units[match[2]]
  return `${dimension}:${Number((number * multiplier).toPrecision(12))}`
}
