import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { webcrypto } from 'node:crypto'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { LanguageContext } from '../src/controllers/state/NgonNguContext'
import { siteContent } from '../src/models/content/site-content'
import { TrangThanhToanPage } from '../src/views/pages/TrangThanhToan'
import { checkoutAttemptKey } from '../src/views/pages/checkout-attempt'

const mocks = vi.hoisted(() => ({
  getPaymentMethods: vi.fn(),
  createCheckoutOrder: vi.fn(),
  getCheckoutPaymentStatus: vi.fn(),
  getPendingCheckout: vi.fn(),
  cancelPendingCheckout: vi.fn(),
  getCartItems: vi.fn(),
  clearCart: vi.fn(),
  updateProfile: vi.fn(),
  user: { id: 'owner', name: 'Nguyễn Văn A', email: 'owner@example.test' },
  profile: {
    fullName: 'Nguyễn Văn A', phone: '0909000000', address: '12 Lê Lợi',
    city: 'Hồ Chí Minh', district: 'Quận 1', ward: 'Phường Bến Nghé',
  },
}))

vi.mock('../src/services/payment-settings.service', () => ({ getPaymentMethods: mocks.getPaymentMethods }))
beforeEach(() => { mocks.getPaymentMethods.mockResolvedValue({ bankTransferEnabled: true, codEnabled: true, bankTransferReason: null }) })

vi.mock('../src/services/order.service', () => ({
  createCheckoutOrder: mocks.createCheckoutOrder,
  getCheckoutPaymentStatus: mocks.getCheckoutPaymentStatus,
  getPendingCheckout: mocks.getPendingCheckout,
  cancelPendingCheckout: mocks.cancelPendingCheckout,
}))
vi.mock('../src/controllers/state/NguoiDungContext', () => ({
  useUser: () => ({
    user: mocks.user, profile: mocks.profile,
    isAuthLoading: false, updateProfile: mocks.updateProfile,
  }),
}))
vi.mock('../src/controllers/state/GioHangContext', () => ({
  useCart: () => ({
    clearCart: mocks.clearCart,
    items: mocks.getCartItems(),
  }),
}))
vi.mock('../src/controllers/state/useThongTinWebsite', () => ({
  useSiteSettings: () => ({ settings: { paymentQrTimeoutSeconds: 300 } }),
}))
vi.mock('../src/services/promotion.service', () => ({
  getAccountPromotions: async () => [],
  previewPromotion: vi.fn(),
}))

afterEach(() => {
  cleanup()
  sessionStorage.clear()
  vi.resetAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

function renderCheckout() {
  return render(
    <LanguageContext.Provider value={{ language: 'vi', setLanguage: vi.fn(), content: siteContent.vi }}>
      <MemoryRouter><TrangThanhToanPage /></MemoryRouter>
    </LanguageContext.Provider>,
  )
}

it('uses backend availability to disable transfer and select independently enabled COD', async () => {
  mocks.getPaymentMethods.mockResolvedValue({ bankTransferEnabled: false, codEnabled: true, bankTransferReason: 'Chuyển khoản ngân hàng đang tạm tắt.' })
  mocks.getCartItems.mockReturnValue(cartItems)
  mocks.getPendingCheckout.mockResolvedValue(null)
  await act(async () => { renderCheckout() })
  expect((document.querySelector('input[value="bank"]') as HTMLInputElement).disabled).toBe(true)
  expect((document.querySelector('input[value="cod"]') as HTMLInputElement).checked).toBe(true)
  expect(screen.getByText('Chuyển khoản ngân hàng đang tạm tắt.')).toBeTruthy()
})

it('keeps checkout closed when the backend disables both methods', async () => {
  mocks.getPaymentMethods.mockResolvedValue({ bankTransferEnabled: false, codEnabled: false, bankTransferReason: 'Chuyển khoản ngân hàng đang tạm tắt.' })
  mocks.getCartItems.mockReturnValue(cartItems)
  mocks.getPendingCheckout.mockResolvedValue(null)
  await act(async () => { renderCheckout() })
  await act(async () => fireEvent.submit(document.getElementById('checkout-form')!))
  expect(mocks.createCheckoutOrder).not.toHaveBeenCalled()
})

const cartItems = [{
  product: {
    id: 7, name: 'Sản phẩm trong giỏ', price: '20000', images: [],
    stock: 1, availableStock: 1, status: 'ACTIVE', saleType: 'DIRECT_ORDER',
  },
  quantity: 1,
}]

const orderSummary = {
  subtotal: 10_000, discount: 500, shippingFee: 0, vat: 950, total: 10_450,
  items: [{ productId: 7, name: 'Sản phẩm đã đặt', quantity: 1, unit: 'cái', price: 10_000, image: '' }],
}

it('shows the server VietQR and confirms payment on the next poll without a reload', async () => {
  vi.useFakeTimers()
  vi.stubGlobal('crypto', webcrypto)
  mocks.getCartItems.mockReturnValue(cartItems)
  mocks.getPendingCheckout.mockResolvedValue(null)
  const code = 'SEVQR001122334455667788'
  const qrImageUrl = `https://img.vietqr.io/image/970415-001234567890-qr_only.svg?amount=10450&addInfo=${code}`
  mocks.createCheckoutOrder.mockResolvedValue({
    ...orderSummary, id: 'CMID-ORDER',
    bankPayment: {
      code, qrImageUrl, accountNumber: '001234567890',
      bankName: 'VietinBank', accountName: 'TAI KHOAN KIEM THU',
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
    },
  })
  mocks.getCheckoutPaymentStatus
    .mockResolvedValueOnce({ status: 'PENDING_PAYMENT', paymentStatus: 'PENDING' })
    .mockResolvedValueOnce({ status: 'PENDING_CONFIRMATION', paymentStatus: 'PAID' })

  await act(async () => { renderCheckout() })
  await act(async () => fireEvent.submit(document.getElementById('checkout-form')!))
  expect(screen.getByRole('img', { name: 'Mã QR thanh toán' }).getAttribute('src')).toBe(qrImageUrl)
  expect(screen.getByText(code)).toBeTruthy()
  expect(mocks.getCheckoutPaymentStatus).toHaveBeenCalledWith('CMID-ORDER', expect.any(AbortSignal))

  await act(async () => vi.advanceTimersByTimeAsync(3_000))
  expect(screen.getByRole('heading', { name: 'Thanh toán thành công' })).toBeTruthy()
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(mocks.clearCart).toHaveBeenCalledOnce()
})

it('restores the same server QR and deadline after remounting checkout', async () => {
  vi.useFakeTimers()
  mocks.getCartItems.mockReturnValue([])
  const deadline = new Date(Date.now() + 300_000).toISOString()
  const code = 'CMID112233445566778899'
  const qrImageUrl = `https://img.vietqr.io/image/970415-001234567890-qr_only.svg?amount=10450&addInfo=${code}`
  mocks.getPendingCheckout.mockResolvedValue({
    ...orderSummary, id: 'CMID-RESUMED', paymentExpiresAt: deadline,
    bankPayment: {
      code, qrImageUrl, expiresAt: deadline, requiresManualReview: true,
      accountNumber: '001234567890', accountName: 'TAI KHOAN KIEM THU', bankName: 'VietinBank',
    },
  })
  mocks.getCheckoutPaymentStatus.mockResolvedValue({ status: 'PENDING_PAYMENT', paymentStatus: 'PENDING' })

  const firstView = renderCheckout()
  await act(async () => vi.advanceTimersByTimeAsync(5_000))
  expect(within(screen.getByRole('dialog')).getByText('04:55')).toBeTruthy()
  firstView.unmount()
  await act(async () => vi.advanceTimersByTimeAsync(10_000))
  await act(async () => { renderCheckout() })

  expect(within(screen.getByRole('dialog')).getByText('04:45')).toBeTruthy()
  expect(screen.getByText('Sản phẩm đã đặt')).toBeTruthy()
  expect(screen.getByText(code)).toBeTruthy()
  const qrImage = screen.getByRole('img', { name: 'Mã QR thanh toán' })
  expect(qrImage.getAttribute('src')).toBe(qrImageUrl)
  expect(screen.getByText('VietinBank • 001234567890')).toBeTruthy()
  expect(screen.getByText(siteContent.vi.checkout.paymentManualReviewDescription)).toBeTruthy()
  fireEvent.error(qrImage)
  expect(screen.queryByRole('img', { name: 'Mã QR thanh toán' })).toBeNull()
  expect(screen.getByText(siteContent.vi.checkout.paymentQrUnavailable)).toBeTruthy()
  expect(mocks.getPendingCheckout).toHaveBeenCalledTimes(2)
  expect(mocks.createCheckoutOrder).not.toHaveBeenCalled()

  await act(async () => vi.advanceTimersByTimeAsync(285_000))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.getByRole('timer').textContent).toBe('00:00')
  expect((screen.getByRole('button', { name: 'Mở lại mã thanh toán' }) as HTMLButtonElement).disabled).toBe(true)
})

it('keeps the held order in the summary after closing QR, then reopens or cancels that order', async () => {
  vi.useFakeTimers()
  vi.stubGlobal('crypto', webcrypto)
  mocks.getCartItems.mockReturnValue(cartItems)
  mocks.getPendingCheckout.mockResolvedValue(null)
  const expiresAt = new Date(Date.now() + 300_000).toISOString()
  const qrImageUrl = 'https://img.vietqr.io/sample.svg'
  mocks.createCheckoutOrder.mockResolvedValue({
    ...orderSummary, id: 'CMID-HELD', paymentExpiresAt: expiresAt,
    bankPayment: { code: 'CMID-TRANSFER', qrImageUrl, expiresAt },
  })
  mocks.getCheckoutPaymentStatus.mockResolvedValue({ status: 'PENDING_PAYMENT', paymentStatus: 'PENDING' })
  mocks.cancelPendingCheckout.mockResolvedValue({})

  await act(async () => { renderCheckout() })
  const summary = within(screen.getByRole('complementary', { name: 'Đơn hàng của bạn' }))
  expect(summary.getByText('Sản phẩm trong giỏ')).toBeTruthy()
  expect(summary.getByRole('button', { name: 'Tiến hành đặt hàng' })).toBeTruthy()
  await act(async () => fireEvent.submit(document.getElementById('checkout-form')!))
  fireEvent.keyDown(document, { key: 'Escape' })
  await act(async () => vi.advanceTimersByTimeAsync(26_000))

  expect(screen.queryByRole('dialog')).toBeNull()
  expect(summary.getByText('Sản phẩm đã đặt')).toBeTruthy()
  expect(summary.getByText('1 cái')).toBeTruthy()
  expect(summary.getByText('Giảm giá')).toBeTruthy()
  expect(summary.getByText('10.450 đ')).toBeTruthy()
  expect(summary.getByRole('timer').textContent).toBe('04:34')
  expect(summary.queryByRole('button', { name: 'Tiến hành đặt hàng' })).toBeNull()
  expect(mocks.cancelPendingCheckout).not.toHaveBeenCalled()

  const reopen = summary.getByRole('button', { name: 'Mở lại mã thanh toán' })
  expect(document.activeElement).toBe(reopen)
  fireEvent.click(reopen)
  const dialog = within(screen.getByRole('dialog'))
  expect(dialog.getByRole('img', { name: 'Mã QR thanh toán' }).getAttribute('src')).toBe(qrImageUrl)
  expect(dialog.getByText('04:34')).toBeTruthy()
  expect(mocks.createCheckoutOrder).toHaveBeenCalledOnce()

  fireEvent.keyDown(document, { key: 'Escape' })
  await act(async () => fireEvent.click(summary.getByRole('button', { name: 'Hủy đơn đang chờ' })))
  expect(mocks.cancelPendingCheckout).toHaveBeenCalledExactlyOnceWith('CMID-HELD')
  expect(summary.getByRole('button', { name: 'Tiến hành đặt hàng' })).toBeTruthy()
  expect(summary.queryByRole('timer')).toBeNull()
})

it('reuses the per-customer idempotency key after a lost response and rotates it for changed items', async () => {
  vi.stubGlobal('crypto', webcrypto)
  const input = {
    customerName: 'Nguyễn Văn A', customerEmail: 'owner@example.test',
    customerPhone: '0909000000', address: '12 Lê Lợi', paymentMethod: 'BANK_TRANSFER' as const,
    items: [{ productId: 7, quantity: 1 }],
  }
  const key = await checkoutAttemptKey('owner', input)
  expect(await checkoutAttemptKey('owner', { ...input })).toBe(key)
  expect(await checkoutAttemptKey('another', input)).not.toBe(key)
  expect(await checkoutAttemptKey('owner', { ...input, items: [{ productId: 7, quantity: 2 }] })).not.toBe(key)
  expect(sessionStorage.getItem('cmid-checkout-attempt:owner')).not.toContain(input.customerPhone)
})
