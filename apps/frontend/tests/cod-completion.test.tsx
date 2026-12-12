import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { AdminOrdersView } from '../src/views/pages/admin/GiaoDienThuongMaiQuanTri'
import { getAdminDatabase, type AdminOrder } from '../src/views/pages/admin/CoSoDuLieuQuanTri'

const order: AdminOrder = {
  id: 'COD-TEST', customer: 'Khách', email: 'a@example.test', phone: '', address: '', items: [],
  subtotal: 100, vat: 10, total: 110, paymentMethod: 'COD', paymentMethodCode: 'COD', paymentStatus: 'Chưa thanh toán',
  status: 'Đang giao', allowedNextStatuses: ['Hoàn thành'], refundedAmount: 0, refunds: [], statusHistory: [], note: '', createdAt: '2026-12-12T00:00:00Z',
}
afterEach(() => { cleanup(); vi.restoreAllMocks() })

async function chooseComplete(canConfirm: boolean, confirmed: boolean) {
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(confirmed)
  const onStatusChange = vi.fn().mockResolvedValue({ ...order, status: 'Hoàn thành', paymentStatus: 'Đã thanh toán' })
  render(<AdminOrdersView database={{ ...getAdminDatabase(), orders: [order] }} isLoading={false} errorMessage={null}
    selectedOrderId={null} onRetry={vi.fn()} onCloseOrderDetail={vi.fn()} canUpdateStatus canConfirmCodPayment={canConfirm}
    onStatusChange={onStatusChange} onMarkPaid={vi.fn()} onCreateRefund={vi.fn()} onRefundStatusChange={vi.fn()} />)
  fireEvent.click(screen.getByRole('button', { name: 'Trạng thái đơn COD-TEST' }))
  fireEvent.click(await screen.findByRole('option', { name: 'Hoàn thành' }))
  return { confirm, onStatusChange }
}

it('asks the authorized user to confirm COD collection before completing', async () => {
  const { confirm, onStatusChange } = await chooseComplete(true, true)
  await waitFor(() => expect(onStatusChange).toHaveBeenCalledWith('COD-TEST', 'Hoàn thành', undefined, true))
  expect(confirm).toHaveBeenCalledOnce()
})

it('does not complete when collection confirmation is declined', async () => {
  const { onStatusChange } = await chooseComplete(true, false)
  expect(onStatusChange).not.toHaveBeenCalled()
})

it('requires permission to confirm COD collection', async () => {
  const { confirm, onStatusChange } = await chooseComplete(false, true)
  expect(await screen.findByText('Bạn không có quyền xác nhận thu tiền COD.')).toBeTruthy()
  expect(onStatusChange).not.toHaveBeenCalled()
  expect(confirm).not.toHaveBeenCalled()
})
