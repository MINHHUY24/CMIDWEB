import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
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

it('counts the displayed request status instead of the underlying completed status', () => {
  const active = { ...order, id: 'RETURN-TEST', status: 'Hoàn thành' as const, displayStatus: 'Đang trả hàng / hoàn tiền' as const, requestLocked: true }
  const complete = { ...order, id: 'COMPLETE-TEST', status: 'Hoàn thành' as const, allowedNextStatuses: [] }
  render(<AdminOrdersView database={{ ...getAdminDatabase(), orders: [active, complete] }} isLoading={false} errorMessage={null}
    selectedOrderId={null} onRetry={vi.fn()} onCloseOrderDetail={vi.fn()} canUpdateStatus canConfirmCodPayment
    onStatusChange={vi.fn()} onMarkPaid={vi.fn()} onCreateRefund={vi.fn()} onRefundStatusChange={vi.fn()} />)
  expect(screen.getByRole('button', { name: /Đang trả hàng \/ hoàn tiền 1/ })).toBeTruthy()
  expect(screen.getByRole('button', { name: /Hoàn thành 1/ })).toBeTruthy()
  expect(screen.getByLabelText(/Trạng thái đơn RETURN-TEST: Đang trả hàng/).closest('.order-status-control--danger')).toBeTruthy()
  expect(screen.getByLabelText(/Trạng thái đơn COMPLETE-TEST: Hoàn thành/).closest('.order-status-control--success')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: /Đang trả hàng \/ hoàn tiền 1/ }))
  expect(screen.getByText('RETURN-TEST')).toBeTruthy()
  expect(screen.queryByText('COMPLETE-TEST')).toBeNull()
})

it('shows a fully returned order correctly even for an administrator who can override status', () => {
  const returned = { ...order, id: 'RETURNED-TEST', status: 'Đã trả hàng' as const, paymentStatus: 'Đã hoàn tiền' as const, allowedNextStatuses: [] }
  render(<AdminOrdersView database={{ ...getAdminDatabase(), orders: [returned] }} isLoading={false} errorMessage={null}
    selectedOrderId={null} onRetry={vi.fn()} onCloseOrderDetail={vi.fn()} canUpdateStatus canOverrideStatus canConfirmCodPayment
    onStatusChange={vi.fn()} onMarkPaid={vi.fn()} onCreateRefund={vi.fn()} onRefundStatusChange={vi.fn()} />)
  expect(screen.getByLabelText('Trạng thái đơn RETURNED-TEST: Đã trả hàng, chỉ xem').textContent).toContain('Đã trả hàng')
  expect(screen.queryByRole('button', { name: 'Trạng thái đơn RETURNED-TEST' })).toBeNull()
  expect(screen.getByRole('button', { name: /Đã trả hàng 1/ })).toBeTruthy()
})

it('keeps request-locked status readonly in the detail dialog and explains where to process it', () => {
  const locked = { ...order, id: 'LOCKED-TEST', status: 'Hoàn thành' as const, displayStatus: 'Đang trả hàng / hoàn tiền' as const, requestLocked: true, allowedNextStatuses: [] }
  render(<AdminOrdersView database={{ ...getAdminDatabase(), orders: [locked] }} isLoading={false} errorMessage={null}
    selectedOrderId={null} onRetry={vi.fn()} onCloseOrderDetail={vi.fn()} canUpdateStatus canOverrideStatus canConfirmCodPayment
    onStatusChange={vi.fn()} onMarkPaid={vi.fn()} onCreateRefund={vi.fn()} onRefundStatusChange={vi.fn()} />)
  fireEvent.click(screen.getByRole('button', { name: 'Xem đơn LOCKED-TEST' }))
  const dialog = within(screen.getByRole('dialog', { name: 'Chi tiết đơn hàng' }))
  expect(dialog.getByText('Thu ròng')).toBeTruthy()
  expect(dialog.queryByText('Tiền đã thu chưa hoàn')).toBeNull()
  expect(dialog.queryByText('Còn có thể tạo yêu cầu hoàn tiền mới')).toBeNull()
  expect(dialog.getByLabelText('Cập nhật trạng thái đơn hàng: Đang trả hàng / hoàn tiền, chỉ xem')).toBeTruthy()
  expect(dialog.getByText('Xử lý yêu cầu tại trang Trả hàng / Hoàn tiền')).toBeTruthy()
  expect(dialog.getByRole('button', { name: /Xem trước, in và tải file/ })).toBeTruthy()
})

it('limits the detail status dropdown to server-provided valid transitions', async () => {
  render(<AdminOrdersView database={{ ...getAdminDatabase(), orders: [order] }} isLoading={false} errorMessage={null}
    selectedOrderId={null} onRetry={vi.fn()} onCloseOrderDetail={vi.fn()} canUpdateStatus canOverrideStatus canConfirmCodPayment
    onStatusChange={vi.fn()} onMarkPaid={vi.fn()} onCreateRefund={vi.fn()} onRefundStatusChange={vi.fn()} />)
  fireEvent.click(screen.getByRole('button', { name: 'Xem đơn COD-TEST' }))
  fireEvent.click(within(screen.getByRole('dialog', { name: 'Chi tiết đơn hàng' })).getByRole('button', { name: 'Cập nhật trạng thái đơn hàng' }))
  expect(await screen.findByRole('option', { name: 'Hoàn thành' })).toBeTruthy()
  expect(screen.queryByRole('option', { name: 'Chờ thanh toán' })).toBeNull()
})
