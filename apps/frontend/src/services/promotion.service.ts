/*
 * Vai trò: Kiểm tra mã giảm giá theo chính sách ưu đãi đang được quản trị trên máy chủ.
 */
import { apiFetch } from './api'

export type AppliedPromotion = {
  code: string
  name: string
  type: 'PERCENT' | 'FIXED'
  discount: number
}

export type AccountPromotion = {
  code: string
  name: string
  type: 'PERCENT' | 'FIXED' | 'GIFT'
  value: number
  minimumOrder: number
  startAt: string
  endAt: string
  isEligible: boolean
  discount: number
  message: string
}

export function previewPromotion(input: { code: string; subtotal: number }) {
  return apiFetch<AppliedPromotion>('/promotions/preview', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  })
}

export function getAccountPromotions(subtotal = 0) {
  const searchParams = new URLSearchParams({ subtotal: String(Math.max(0, Math.round(subtotal))) })

  return apiFetch<AccountPromotion[]>(`/promotions/me?${searchParams.toString()}`)
}
