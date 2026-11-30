export function formatRemainingTime(value: number) {
  const remaining = Math.max(value, 0)
  const minutes = Math.floor(remaining / 60)
  const seconds = remaining % 60

  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
}
