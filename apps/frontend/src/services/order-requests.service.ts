import { apiFetch } from "./api";
import type { ReturnReceiptInput, ReturnReceiptSummary } from "./order.service";
export type RequestKind = "CANCEL" | "RETURN" | "REFUND_ONLY";
export type RequestPhase =
  "PENDING" | "APPROVED" | "PROCESSING" | "COMPLETED" | "REJECTED";
export type RequestState = {
  kind: RequestKind;
  phase: RequestPhase;
  items: Array<{ productId: number; quantity: number }>;
  note: string;
  goodsRefund?: number;
  shippingRefund?: number;
  evidence: string[];
  moneyConfirmed?: { at: string; actor: string; proof: string };
  history: Array<{ at: string; actor: string; action: string; note: string }>;
};
export type OrderRequest = {
  id: string;
  orderId: string;
  amount: number | string;
  reason: string;
  status: string;
  requestedBy: string;
  processedBy?: string;
  createdAt: string;
  providerRefundId?: string;
  request: RequestState | null;
  order?: { customerName: string };
};
export type RequestOptions = {
  paid: number;
  refunded: number;
  remainingRefund: number;
  requiresStockVerification?: boolean;
  stockReviewRequired?: boolean;
  locked: boolean;
  canCancelDirect: boolean;
  canRequestCancel: boolean;
  canRequestReturn: boolean;
  returnPricing?: {
    subtotal: number;
    goods: number;
    returnedValue: number;
  } | null;
  items: Array<{
    productId: number;
    name: string;
    sku: string;
    price: number;
    lineTotal?: number;
    unit: string | null;
    quantity: number;
    returned?: number;
    remaining: number;
    image: string;
  }>;
};
export type RequestDetail = OrderRequest & {
  paid: number;
  unrefundedAmount?: number;
  currentRequestAmount?: number;
  unreservedAmount?: number;
  availableForNewRequests?: number;
  stockReviewRequired?: boolean;
  workflow?: {
    goodsRequired: boolean;
    goodsReceived: boolean;
    hasReceivedItems: boolean;
    refundRequired: boolean;
    refundConfirmed: boolean;
    canComplete: boolean;
    canReject: boolean;
  };
  remainingRefund: number;
  receipt: ReturnReceiptSummary | null;
  order: {
    id: string;
    customerName: string;
    customerEmail: string;
    customerPhone: string;
    address: string;
    paymentMethod: string;
    paymentStatus: string;
    status: string;
    total: string | number;
    refundedAmount: string | number;
    items: Array<{
      productId: number;
      productName: string;
      sku: string;
      quantity: string | number;
      unitPrice: string | number;
      unit?: string;
      product?: { images?: Array<{ imageUrl: string; isPrimary?: boolean }> };
    }>;
  };
};
export type CreateRequest = {
  kind: RequestKind;
  requestKey: string;
  reason: string;
  note: string;
  items: Array<{ productId: number; quantity: number }>;
  evidence: string[];
};
export const kindLabels: Record<RequestKind, string> = {
  CANCEL: "Hủy đơn",
  RETURN: "Trả hàng",
  REFUND_ONLY: "Chỉ hoàn tiền",
};
export const phaseLabels: Record<RequestPhase, string> = {
  PENDING: "Chờ duyệt",
  APPROVED: "Đã phê duyệt",
  PROCESSING: "Đã phê duyệt",
  COMPLETED: "Hoàn tất",
  REJECTED: "Từ chối",
};
function call<T>(scope: "admin" | "me", path: string, body?: unknown) {
  return apiFetch<T>(`/order-requests/${scope}${path}`, {
    authScope: scope === "admin" ? "admin" : "customer",
    cache: "no-store",
    ...(body === undefined
      ? {}
      : {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }),
  });
}
export const getOrderRequests = (scope: "admin" | "me", orderId?: string) =>
  call<OrderRequest[]>(
    scope,
    orderId ? `?orderId=${encodeURIComponent(orderId)}` : "",
  );
export const getOrderRequest = (scope: "admin" | "me", id: string) =>
  call<RequestDetail>(scope, `/${encodeURIComponent(id)}`);
export const getRequestOptions = (scope: "admin" | "me", orderId: string) =>
  call<RequestOptions>(scope, `/orders/${encodeURIComponent(orderId)}/options`);
export const createOrderRequest = (
  scope: "admin" | "me",
  orderId: string,
  input: CreateRequest,
) => call<OrderRequest>(scope, `/orders/${encodeURIComponent(orderId)}`, input);
export const cancelUnpaidOrder = (orderId: string, reason: string) =>
  call("me", `/orders/${encodeURIComponent(orderId)}/cancel`, { reason });
export const processOrderRequest = (
  id: string,
  input: {
    action:
      "APPROVE" | "REJECT" | "CONFIRM_REFUND" | "COMPLETE" | "REASSESS_CANCEL";
    note?: string;
    proof?: string;
    shippingRefundAmount?: number;
    amount?: number;
    legacyKind?: "RETURN" | "REFUND_ONLY";
    legacyItems?: Array<{ productId: number; quantity: number }>;
  },
) => call<RequestDetail>("admin", `/${encodeURIComponent(id)}/process`, input);
export const receiveRequestItems = (
  id: string,
  input: ReturnReceiptInput & { approve?: boolean },
) => call<RequestDetail>("admin", `/${encodeURIComponent(id)}/receive`, input);
export function ordersChanged() {
  window.dispatchEvent(new Event("cmid:orders-changed"));
}
export function requestReceipt(detail: RequestDetail): ReturnReceiptSummary {
  if (!detail.receipt)
    throw new Error("Đơn chưa có chứng từ xuất kho để nhận hàng.");
  const receipt = detail.receipt;
  return {
    ...receipt,
    canCancel: false,
    items: receipt.items
      .filter((i) =>
        detail.request?.items.some((r) => r.productId === i.productId),
      )
      .map((i) => {
        const requested =
          detail.request?.items.find((r) => r.productId === i.productId)
            ?.quantity ?? 0;
        const received = receipt.receipts
          .filter((r) => r.key.startsWith(`RQ-${detail.id}-`))
          .flatMap((r) => r.items)
          .filter((r) => r.productId === i.productId)
          .reduce((s, r) => s + r.quantity, 0);
        return {
          ...i,
          remaining: Math.min(i.remaining, Math.max(0, requested - received)),
        };
      }),
  };
}

export const requestActionLabels: Record<string, string> = {
  CREATE: "Tạo yêu cầu",
  CLASSIFY: "Đã đối soát và phân loại yêu cầu cũ",
  APPROVE: "Đã phê duyệt",
  REJECT: "Đã từ chối",
  RECEIVE: "Đã xác nhận nhận hàng",
  CONFIRM_REFUND: "Đã xác nhận hoàn tiền",
  COMPLETE: "Hoàn tất yêu cầu",
  REASSESS_CANCEL: "Đối soát lại tiền hoàn",
};

export const classifyOrderRequest = (id: string, input: CreateRequest) =>
  call<RequestDetail>("admin", `/${encodeURIComponent(id)}/classify`, input);
