import type { AdminOrder, AdminOrderItem } from '../../../../models/admin-workspace';
import type { PublicSiteSettings } from '../../../../services/site-settings.service';

export type OrderPrintData = ReturnType<typeof makeOrderPrintData>;

/** Only use transaction snapshots and confirmed receipts; never infer a new debt after a refund. */
export function makeOrderPrintData(order: AdminOrder, company: PublicSiteSettings, printedBy: string, printedAt: Date) {
  const valid = (value: number | undefined) => value != null && Number.isFinite(value) ? value : undefined;
  const paid = valid(order.confirmedPaidAmount);
  const refunded = valid(order.refundedAmount);
  const cancelledOrReturned = order.status === 'Đã hủy' || order.status === 'Đã trả hàng';
  const hasRefundStatus = order.paymentStatus === 'Hoàn tiền một phần' || order.paymentStatus === 'Đã hoàn tiền';
  const refundInProgress = order.refunds.some(refund => ['Chờ duyệt', 'Đã duyệt', 'Đang hoàn tiền'].includes(refund.status));
  return {
    order, company, printedBy: printedBy.trim() || 'Chưa cập nhật', printedAt,
    paid, refunded,
    net: paid != null && refunded != null ? Math.max(0, paid - refunded) : undefined,
    // Backend does not publish outstanding obligations for cancellations and returns.
    due: !cancelledOrReturned && !hasRefundStatus && !refundInProgress && !refunded && paid != null && valid(order.total) != null
      ? Math.max(0, order.total - paid) : undefined,
    refundInProgress,
  };
}

export function printMoney(value: number | undefined) {
  return value == null || !Number.isFinite(value) ? 'Chưa cập nhật' : `${new Intl.NumberFormat('vi-VN').format(value)} đ`;
}
export function printItemTotal(item: AdminOrderItem) {
  return printMoney(item.lineTotal ?? item.price * item.quantity);
}
export function printText(value: string | null | undefined) { return value?.trim() || 'Chưa cập nhật'; }
export function printDate(value: string | Date) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Chưa cập nhật' : date.toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' });
}

/** Shared by HTML, PDF and DOCX; values are order snapshots, never catalogue prices. */
export function printTotals(data: OrderPrintData): Array<[string, string]> {
  const { order } = data;
  return [
    ['Tạm tính', printMoney(order.subtotal)], ['Giảm giá', printMoney(order.discount)],
    ['Phí vận chuyển', printMoney(order.shippingFee)], ['Thuế VAT', printMoney(order.vat)],
    ['Tổng thanh toán', printMoney(order.total)], ['Đã thanh toán', printMoney(data.paid)],
    ['Đã hoàn tiền', printMoney(data.refunded)],
    ['Còn phải thanh toán', order.status === 'Đã hủy' || order.status === 'Đã trả hàng' ? 'Không áp dụng' : printMoney(data.due)],
  ];
}

export function printMetadata(data: OrderPrintData) {
  const { order } = data;
  return {
    order: [
      ['Mã đơn', printText(order.id)], ['Ngày đặt', printDate(order.createdAt)],
      ['Ngày in', printDate(data.printedAt)], ['Nhân viên in', data.printedBy],
      ['Trạng thái đơn', printText(order.status)], ['Phương thức thanh toán', printText(order.paymentMethod)],
      ['Trạng thái thanh toán', printText(order.paymentStatus)],
    ],
    customer: [['Họ tên', printText(order.customer)], ['Điện thoại', printText(order.phone)],
      ['Email', printText(order.email)], ['Địa chỉ nhận hàng', printText(order.address)]],
  };
}
