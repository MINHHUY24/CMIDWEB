import { ConflictException } from '@nestjs/common';
export type RequestKind = 'CANCEL' | 'RETURN' | 'REFUND_ONLY';
export type RequestPhase =
  'PENDING' | 'APPROVED' | 'PROCESSING' | 'COMPLETED' | 'REJECTED';
export type RequestState = {
  version: 'CMID_REQUEST_V1';
  kind: RequestKind;
  phase: RequestPhase;
  items: Array<{ productId: number; quantity: number }>;
  originalStatus: string;
  note: string;
  evidence: string[];
  fingerprint: string;
  goodsRefund?: number;
  shippingRefund?: number;
  moneyConfirmed?: { at: string; actor: string; proof: string };
  history: Array<{ at: string; actor: string; action: string; note: string }>;
};
export function requestState(
  value: string | null | undefined,
): RequestState | null {
  if (!value) return null;
  let data: RequestState;
  try {
    data = JSON.parse(value) as RequestState;
  } catch {
    return null;
  }
  if (data?.version !== 'CMID_REQUEST_V1') return null;
  if (
    !['CANCEL', 'RETURN', 'REFUND_ONLY'].includes(data.kind) ||
    !['PENDING', 'APPROVED', 'PROCESSING', 'COMPLETED', 'REJECTED'].includes(
      data.phase,
    ) ||
    !Array.isArray(data.items) ||
    !Array.isArray(data.history)
  )
    throw new ConflictException('Chi tiết yêu cầu không hợp lệ, cần đối soát.');
  return data;
}
export function activeRequest(
  refunds: Array<{ status: string; providerResponse?: string | null }>,
) {
  return refunds.some((refund) => {
    const state = requestState(refund.providerResponse);
    return state
      ? !['COMPLETED', 'REJECTED'].includes(state.phase)
      : !['COMPLETED', 'REJECTED'].includes(refund.status);
  });
}
export function assertNoActiveRequest(
  refunds: Array<{ status: string; providerResponse?: string | null }>,
) {
  if (activeRequest(refunds))
    throw new ConflictException(
      'Đơn đang có yêu cầu hủy/trả hàng/hoàn tiền. Hãy xử lý tại Trả hàng / Hoàn tiền.',
    );
}
export function requestDisplayStatus(
  refunds: Array<{ status: string; providerResponse?: string | null }>,
  original: string,
) {
  const states = refunds
    .map((refund) => requestState(refund.providerResponse))
    .filter((state): state is RequestState => !!state);
  const activeRefund = refunds.find((refund) => {
    const state = requestState(refund.providerResponse);
    return state
      ? !['COMPLETED', 'REJECTED'].includes(state.phase)
      : !['COMPLETED', 'REJECTED'].includes(refund.status);
  });
  const active = activeRefund && requestState(activeRefund.providerResponse);
  if (activeRefund && !active) return 'Đang trả hàng / hoàn tiền';
  if (active)
    return active.kind === 'CANCEL'
      ? 'Đang hủy đơn'
      : 'Đang trả hàng / hoàn tiền';
  if (
    original !== 'RETURNED' &&
    states.some(
      (state) => state.kind === 'RETURN' && state.phase === 'COMPLETED',
    )
  )
    return 'Đã trả hàng một phần';
  return null;
}
