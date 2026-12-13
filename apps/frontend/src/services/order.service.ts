/*
 * Vai trò: Endpoint đơn hàng khách/Admin, cập nhật trạng thái/thanh toán/hoàn tiền và type response đơn.
 */
import type { AdminOrder, AdminReturn } from "../models/admin-workspace";
import { apiFetch } from "./api";

export type ServerOrderStatus =
  | "PENDING_PAYMENT"
  | "PENDING_CONFIRMATION"
  | "PROCESSING"
  | "AWAITING_PICKUP"
  | "AWAITING_DELIVERY"
  | "SHIPPING"
  | "COMPLETED"
  | "PAYMENT_FAILED"
  | "CANCELLED"
  | "RETURNED";

export type ServerPaymentStatus =
  | "PENDING"
  | "PAID"
  | "FAILED"
  | "PARTIALLY_REFUNDED"
  | "REFUNDED";

export type ServerRefundStatus =
  | "PENDING"
  | "APPROVED"
  | "PROCESSING"
  | "COMPLETED"
  | "REJECTED";

export type CheckoutBankPayment = {
  code: string;
  expiresAt: string;
  accountNumber: string;
  accountName: string;
  bankName: string;
  qrImageUrl: string;
  requiresManualReview?: boolean;
};

type ServerOrder = {
  id: string;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  address: string;
  note: string | null;
  subtotal: number | string;
  discount: number | string;
  promotionCode: string | null;
  vat: number | string;
  shippingFee: number | string;
  total: number | string;
  refundedAmount: number | string;
  paymentMethod: "BANK_TRANSFER" | "COD";
  paymentStatus: ServerPaymentStatus;
  bankPayment?: CheckoutBankPayment;
  paymentExpiresAt?: string | null;
  legacyPaymentReviewRequired?: boolean;
  status: ServerOrderStatus;
  displayStatus?: AdminOrder["displayStatus"];
  requestLocked?: boolean;
  allowedNextStatuses?: ServerOrderStatus[];
  createdAt: string;
  items: Array<{
    productId: number;
    productName: string;
    sku: string;
    unitPrice: number | string;
    quantity: number;
    lineTotal?: number | string;
    unit?: string | null;
    product?: { images?: Array<{ imageUrl: string; isPrimary: boolean }> };
  }>;
  paymentTransactions?: Array<{ amount: number | string; status: ServerPaymentStatus }>;
  refunds?: Array<{
    id: string;
    orderId: string;
    amount: number | string;
    reason: string;
    status: ServerRefundStatus;
    provider: "MANUAL";
    providerRefundId: string | null;
    requestedBy: string;
    processedBy: string | null;
    processedAt: string | null;
    createdAt: string;
  }>;
  statusHistory?: Array<{
    id: number;
    fromStatus: ServerOrderStatus | null;
    toStatus: ServerOrderStatus;
    actor: string;
    note: string | null;
    createdAt: string;
  }>;
};

export type CreateCheckoutOrderInput = {
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  address: string;
  note?: string;
  promotionCode?: string;
  paymentMethod: "BANK_TRANSFER" | "COD";
  items: Array<{ productId: number; quantity: number }>;
};

const orderStatusToServer: Record<AdminOrder["status"], ServerOrderStatus> = {
  "Chờ thanh toán": "PENDING_PAYMENT",
  "Thanh toán thất bại": "PAYMENT_FAILED",
  "Chờ xác nhận": "PENDING_CONFIRMATION",
  "Đang xử lý": "PROCESSING",
  "Chờ lấy hàng": "AWAITING_PICKUP",
  "Chờ giao hàng": "AWAITING_DELIVERY",
  "Đang giao": "SHIPPING",
  "Hoàn thành": "COMPLETED",
  "Đã hủy": "CANCELLED",
  "Đã trả hàng": "RETURNED",
};

const orderStatusFromServer: Record<ServerOrderStatus, AdminOrder["status"]> = {
  PENDING_PAYMENT: "Chờ thanh toán",
  PAYMENT_FAILED: "Thanh toán thất bại",
  PENDING_CONFIRMATION: "Chờ xác nhận",
  PROCESSING: "Đang xử lý",
  AWAITING_PICKUP: "Chờ lấy hàng",
  AWAITING_DELIVERY: "Chờ giao hàng",
  SHIPPING: "Đang giao",
  COMPLETED: "Hoàn thành",
  CANCELLED: "Đã hủy",
  RETURNED: "Đã trả hàng",
};

const paymentStatusFromServer: Record<
  ServerPaymentStatus,
  AdminOrder["paymentStatus"]
> = {
  PENDING: "Chưa thanh toán",
  PAID: "Đã thanh toán",
  FAILED: "Thanh toán thất bại",
  PARTIALLY_REFUNDED: "Hoàn tiền một phần",
  REFUNDED: "Đã hoàn tiền",
};

const paymentMethodFromServer: Record<ServerOrder["paymentMethod"], string> = {
  BANK_TRANSFER: "Chuyển khoản ngân hàng",
  COD: "Thanh toán khi nhận hàng (COD)",
};

const refundStatusFromServer: Record<
  ServerRefundStatus,
  AdminReturn["status"]
> = {
  PENDING: "Chờ duyệt",
  APPROVED: "Đã duyệt",
  PROCESSING: "Đang hoàn tiền",
  COMPLETED: "Hoàn tất",
  REJECTED: "Từ chối",
};

const refundStatusToServer: Record<AdminReturn["status"], ServerRefundStatus> =
  {
    "Chờ duyệt": "PENDING",
    "Đã duyệt": "APPROVED",
    "Đang hoàn tiền": "PROCESSING",
    "Hoàn tất": "COMPLETED",
    "Từ chối": "REJECTED",
  };

function adminOrderPath(suffix = "") {
  return `/orders/admin${suffix}`;
}

export async function getAdminOrders(signal?: AbortSignal): Promise<AdminOrder[]> {
  const orders = await apiFetch<ServerOrder[]>(adminOrderPath(), {
    authScope: "admin",
    cache: "no-store",
    ...(signal ? { signal } : {}),
  });
  return orders.map(toAdminOrder);
}

/**
 * Loads only the orders belonging to the currently authenticated customer.
 *
 * The API obtains the customer identity from the bearer token, rather than
 * accepting an email address from the browser. This keeps the account page
 * from ever being able to enumerate another customer's orders.
 */
export async function getCustomerOrders(): Promise<AdminOrder[]> {
  const orders = await apiFetch<ServerOrder[]>("/orders/me");
  return orders.map(toAdminOrder);
}

export async function updateAdminOrderStatus(
  orderId: string,
  status: AdminOrder["status"],
  note?: string,
  confirmCodReceived?: boolean,
) {
  const order = await apiFetch<ServerOrder>(
    adminOrderPath(`/${encodeURIComponent(orderId)}/status`),
    {
      method: "PATCH",
      authScope: "admin",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ status: orderStatusToServer[status], note, ...(confirmCodReceived ? { confirmCodReceived: true } : {}) }),
    },
  );
  return toAdminOrder(order);
}

export async function updateAdminPaymentStatus(
  orderId: string,
  status: "PAID" | "FAILED",
) {
  const order = await apiFetch<ServerOrder>(
    adminOrderPath(`/${encodeURIComponent(orderId)}/payment-status`),
    {
      method: "PATCH",
      authScope: "admin",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ status }),
    },
  );
  return toAdminOrder(order);
}

export async function createAdminRefund(
  orderId: string,
  input: { amount: number; reason: string },
) {
  const order = await apiFetch<ServerOrder>(
    adminOrderPath(`/${encodeURIComponent(orderId)}/refunds`),
    {
      method: "POST",
      authScope: "admin",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(input),
    },
  );
  return toAdminOrder(order);
}

export async function updateAdminRefundStatus(
  refundId: string,
  status: AdminReturn["status"],
  proof?: string,
) {
  const order = await apiFetch<ServerOrder>(
    adminOrderPath(`/refunds/${encodeURIComponent(refundId)}/status`),
    {
      method: "PATCH",
      authScope: "admin",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ status: refundStatusToServer[status], proof }),
    },
  );
  return toAdminOrder(order);
}

export async function createCheckoutOrder(
  input: CreateCheckoutOrderInput,
  idempotencyKey: string = crypto.randomUUID(),
) {
  const order = await apiFetch<ServerOrder>("/orders", {
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": idempotencyKey },
    body: JSON.stringify(input),
  });
  return toCheckoutOrder(order);
}

export type CheckoutOrder = ReturnType<typeof toCheckoutOrder>;

function toCheckoutOrder(order: ServerOrder) {
  return {
    ...toAdminOrder(order),
    bankPayment: order.bankPayment,
    paymentExpiresAt: order.paymentExpiresAt,
    discount: Number(order.discount),
    shippingFee: Number(order.shippingFee),
  };
}

export async function getPendingCheckout(orderId?: string, signal?: AbortSignal) {
  const query = orderId ? `?orderId=${encodeURIComponent(orderId)}` : "";
  const order = await apiFetch<ServerOrder | null>(`/orders/me/pending-checkout${query}`, { signal, cache: "no-store" });
  return order ? toCheckoutOrder(order) : null;
}

export function cancelPendingCheckout(orderId: string, reason: string) {
  return apiFetch<ServerOrder>(`/orders/me/${encodeURIComponent(orderId)}/cancel`, { method: "PATCH", headers:{"Content-Type":"application/json"},body:JSON.stringify({reason}) });
}

export type CassoReviewEvent = {
  transactionId: string;
  amount: string | number;
  paymentCode: string | null;
  orderId: string | null;
  outcome: string;
  receivedAt: string;
  reviewedAt: string | null;
  reviewNote: string | null;
};

export function getCassoReviewEvents(signal?: AbortSignal) {
  return apiFetch<CassoReviewEvent[]>("/orders/admin/casso-events", { authScope: "admin", signal, cache: "no-store" });
}

export function reviewCassoEvent(id: string, note: string) {
  return apiFetch<CassoReviewEvent>(`/orders/admin/casso-events/${encodeURIComponent(id)}/review`, {
    method: "PATCH", authScope: "admin", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ note }),
  });
}

export type ReturnReceiptInput = { receiptKey: string; stockDeductionVerified?: boolean; verificationNote?: string; items: Array<{ productId: number; quantity: number; storeId: string; condition: 'SELLABLE' | 'DAMAGED'; note?: string }> };
export type ReturnReceiptSummary = { canCancel: boolean; requiresStockVerification?: boolean; allocation: Array<{ productId: number; storeId: string; quantity: number }>; items: Array<{ productId: number; name: string; sku: string; purchased: number; returned: number; remaining: number }>; receipts: Array<{ key: string; at: string; actorEmail: string; items: ReturnReceiptInput['items'] }> };

export function getReturnReceiptSummary(orderId: string) {
  return apiFetch<ReturnReceiptSummary>(adminOrderPath(`/${encodeURIComponent(orderId)}/return-receipts`), { authScope: 'admin', cache: 'no-store' });
}

export function receiveReturnedItems(orderId: string, input: ReturnReceiptInput) {
  return apiFetch<ReturnReceiptSummary>(adminOrderPath(`/${encodeURIComponent(orderId)}/return-receipts`), { method: 'POST', authScope: 'admin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) });
}

export function cancelOrderAfterReturn(orderId: string, note: string) {
  return apiFetch<ReturnReceiptSummary>(adminOrderPath(`/${encodeURIComponent(orderId)}/cancel-after-return`), { method: 'POST', authScope: 'admin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ note }) });
}

export function getCheckoutPaymentStatus(orderId: string, signal?: AbortSignal) {
  return apiFetch<Pick<ServerOrder, "status" | "paymentStatus">>(
    `/orders/me/${encodeURIComponent(orderId)}/payment-status`,
    { signal, cache: "no-store" },
  );
}

export function getRefundsFromOrders(orders: AdminOrder[]) {
  return orders.flatMap((order) => order.refunds);
}

function toAdminOrder(order: ServerOrder): AdminOrder {
  return {
    id: order.id,
    customer: order.customerName,
    email: order.customerEmail,
    phone: order.customerPhone,
    address: order.address,
    items: order.items.map((item) => ({
      productId: item.productId,
      name: item.productName,
      sku: item.sku,
      quantity: Number(item.quantity),
      price: Number(item.unitPrice),
      lineTotal: item.lineTotal == null ? undefined : Number(item.lineTotal),
      unit: item.unit,
      image:
        item.product?.images?.find((image) => image.isPrimary)?.imageUrl ??
        item.product?.images?.[0]?.imageUrl ??
        "",
    })),
    subtotal: Number(order.subtotal),
    discount: order.discount == null ? undefined : Number(order.discount),
    shippingFee: order.shippingFee == null ? undefined : Number(order.shippingFee),
    confirmedPaidAmount: getConfirmedPaidAmount(order),
    vat: Number(order.vat),
    total: Number(order.total),
    refundedAmount: Number(order.refundedAmount),
    paymentMethod: paymentMethodFromServer[order.paymentMethod],
    paymentMethodCode: order.paymentMethod,
    legacyPaymentReviewRequired: order.legacyPaymentReviewRequired,
    paymentStatus: paymentStatusFromServer[order.paymentStatus],
    status: orderStatusFromServer[order.status],
    displayStatus: order.displayStatus,
    requestLocked: order.requestLocked,
    allowedNextStatuses: order.allowedNextStatuses?.map((status) => orderStatusFromServer[status]),
    note: order.note ?? "",
    createdAt: order.createdAt,
    refunds: (order.refunds ?? []).map((refund) => ({
      id: refund.id,
      orderId: refund.orderId,
      customer: order.customerName,
      reason: refund.reason,
      amount: Number(refund.amount),
      status: refundStatusFromServer[refund.status],
      provider: refund.provider,
      providerRefundId: refund.providerRefundId,
      requestedBy: refund.requestedBy,
      processedBy: refund.processedBy,
      processedAt: refund.processedAt,
      createdAt: refund.createdAt,
    })),
    statusHistory: (order.statusHistory ?? []).map((entry) => ({
      id: entry.id,
      fromStatus: entry.fromStatus
        ? orderStatusFromServer[entry.fromStatus]
        : null,
      toStatus: orderStatusFromServer[entry.toStatus],
      actor: entry.actor,
      note: entry.note ?? "",
      createdAt: entry.createdAt,
    })),
  };
}

function getConfirmedPaidAmount(order: ServerOrder): number | undefined {
  if (!order.paymentTransactions) return undefined;
  const confirmed = order.paymentTransactions.filter((payment) =>
    ["PAID", "PARTIALLY_REFUNDED", "REFUNDED"].includes(payment.status),
  );
  // Old orders can have a paid status without a corresponding transaction.
  if (!confirmed.length && ["PAID", "PARTIALLY_REFUNDED", "REFUNDED"].includes(order.paymentStatus)) return undefined;
  const amounts = confirmed.map((payment) => Number(payment.amount));
  return amounts.every(Number.isFinite) ? amounts.reduce((total, amount) => total + amount, 0) : undefined;
}
