import type { CreateCheckoutOrderInput } from '../../services/order.service'

function storageKey(customerId: string) {
  return `cmid-checkout-attempt:${customerId}`
}

export async function checkoutAttemptKey(customerId: string, order: CreateCheckoutOrderInput) {
  const body = { ...order, items: [...order.items].sort((a, b) => a.productId - b.productId) }
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(body)))
  const fingerprint = Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('')
  const slot = storageKey(customerId)
  const previous = sessionStorage.getItem(slot)
  if (previous?.startsWith(`${fingerprint}:`)) return previous.slice(fingerprint.length + 1)
  const id = crypto.randomUUID()
  sessionStorage.setItem(slot, `${fingerprint}:${id}`)
  return id
}

export function finishCheckoutAttempt(customerId: string) {
  sessionStorage.removeItem(storageKey(customerId))
}
