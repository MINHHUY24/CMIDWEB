import type { AdminOrder } from "./CoSoDuLieuQuanTri";

export const vietnamTimeZone = "Asia/Ho_Chi_Minh";
const vietnamOffsetMs = 7 * 60 * 60 * 1000;
export const revenueGroupingLabels = { day: "ngày", month: "tháng", year: "năm" };
export type RevenueGrouping = keyof typeof revenueGroupingLabels;
export type ReportFormat = "excel" | "pdf";

export function toVietnamDate(value: string | Date | null) {
  const timestamp = value instanceof Date ? value.getTime() : value ? Date.parse(value) : NaN;
  // Use UTC accessors on this date to read Vietnam's calendar and clock.
  return Number.isFinite(timestamp) ? new Date(timestamp + vietnamOffsetMs) : null;
}

export function formatReportTimestamp(date: Date) {
  return new Intl.DateTimeFormat("vi-VN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: vietnamTimeZone,
  }).format(date);
}

export function reportFilename(name: string, date: Date, extension: "xlsx" | "pdf") {
  const day = new Date(date.getTime() + vietnamOffsetMs).toISOString().slice(0, 10);
  return `${name}-${day}.${extension}`;
}

export function getRecognizedOrderRevenue(order: AdminOrder) {
  if (
    order.paymentStatus !== "Đã thanh toán" &&
    order.paymentStatus !== "Hoàn tiền một phần"
  ) {
    return 0;
  }
  return Math.max(0, order.total - order.refundedAmount);
}

export function getReportRevenuePeriods(
  orders: readonly AdminOrder[],
  grouping: RevenueGrouping,
) {
  const periods = new Map<string, {
    label: string; date: Date | null; orders: number; revenue: number;
  }>();
  const keyLength = { day: 10, month: 7, year: 4 }[grouping];
  for (const order of orders) {
    const day = toVietnamDate(order.createdAt)?.toISOString().slice(0, 10);
    const key = day?.slice(0, keyLength) ?? "";
    const period = periods.get(key) ?? {
      label: key ? key.split("-").reverse().join("/") : "Chưa có ngày đặt",
      date: key ? new Date(key) : null,
      orders: 0,
      revenue: 0,
    };
    period.orders += 1;
    period.revenue += getRecognizedOrderRevenue(order);
    periods.set(key, period);
  }
  return [...periods.entries()]
    .sort(([first], [second]) => first.localeCompare(second))
    .map(([, period]) => period);
}

export interface CommerceReport {
  period: string;
  revenueGrouping: RevenueGrouping;
  metrics: Array<{ label: string; value: number; unit: "currency" | "number" | "percent"; note: string }>;
  revenueRows: ReturnType<typeof getReportRevenuePeriods>;
  statusRows: Array<{ status: string; count: number }>;
  productRows: Array<{ sku: string; name: string; quantity: number; revenue: number }>;
  orders: readonly AdminOrder[];
}
