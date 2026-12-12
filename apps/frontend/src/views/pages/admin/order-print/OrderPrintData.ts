import type { AdminOrder } from '../../../../models/admin-workspace';
import type { PublicSiteSettings } from '../../../../services/site-settings.service';

export type OrderPrintData = ReturnType<typeof makeOrderPrintData>;

/** Only use transaction snapshots and confirmed receipts; never infer a new debt after a refund. */
export function makeOrderPrintData(order: AdminOrder, company: PublicSiteSettings, printedBy: string, printedAt: Date) {
  const valid = (value: number | undefined) => value != null && Number.isFinite(value) ? value : undefined;
  const paid = valid(order.confirmedPaidAmount);
  const refunded = valid(order.refundedAmount);
  const cancelledOrReturned = order.status === 'Đã hủy' || order.status === 'Đã trả hàng';
  const refundInProgress = order.refunds.some(refund => ['Chờ duyệt', 'Đã duyệt', 'Đang hoàn tiền'].includes(refund.status));
  return {
    order, company, printedBy: printedBy.trim() || 'Chưa cập nhật', printedAt,
    paid, refunded,
    net: paid != null && refunded != null ? Math.max(0, paid - refunded) : undefined,
    // Backend does not publish outstanding obligations for cancellations and returns.
    due: !cancelledOrReturned && !refundInProgress && !refunded && paid != null && valid(order.total) != null
      ? Math.max(0, order.total - paid) : undefined,
    refundInProgress,
  };
}

export function printMoney(value: number | undefined) {
  return value == null || !Number.isFinite(value) ? 'Chưa cập nhật' : `${new Intl.NumberFormat('vi-VN').format(value)} đ`;
}
export function printText(value: string | null | undefined) { return value?.trim() || 'Chưa cập nhật'; }
export function printDate(value: string | Date) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Chưa cập nhật' : date.toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' });
}
