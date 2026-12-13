import { trapRequestFocus } from "./dialog-focus";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { ArrowRightIcon, ArrowUUpLeftIcon, CaretDownIcon, XIcon } from "@phosphor-icons/react";
import type { AdminOrder } from "../../../models/admin-workspace";
import { ApiError } from "../../../services/api";
import {
  cancelUnpaidOrder,
  createOrderRequest,
  getOrderRequests,
  getRequestOptions,
  kindLabels,
  phaseLabels,
  requestActionLabels,
  ordersChanged,
  type CreateRequest,
  type OrderRequest,
  type RequestKind,
  type RequestOptions,
} from "../../../services/order-requests.service";
import { AdminModalPortal } from "../../pages/admin/ThanhPhanCoBanQuanTri";
import { formatCurrency } from "../../utils/formatCurrency";
import "./order-requests.css";

export function OrderRequestsPanel({
  order,
  scope,
  onChanged,
  onOpenRequest,
  onOptionsChange,
  canCreate = false,
}: {
  order: AdminOrder;
  scope: "admin" | "me";
  onChanged?: () => Promise<void>;
  onOpenRequest?: (id: string) => void;
  onOptionsChange?: (options: RequestOptions | null) => void;
  canCreate?: boolean;
}) {
  const [expanded, setExpanded] = useState(scope !== "admin");
  const contentId = useId();
  const [requests, setRequests] = useState<OrderRequest[]>([]),
    [options, setOptions] = useState<RequestOptions | null>(null),
    [error, setError] = useState("");
  const [kind, setKind] = useState<RequestKind | null>(null),
    [direct, setDirect] = useState(false),
    [reason, setReason] = useState(""),
    [note, setNote] = useState(""),
    [evidence, setEvidence] = useState("");
  const [quantities, setQuantities] = useState<Record<number, string>>({}),
    [busy, setBusy] = useState(false),
    [pending, setPending] = useState<CreateRequest | null>(null);
  const inFlight = useRef(false),
    close = useRef<HTMLButtonElement>(null);
  const refresh = useCallback(async () => {
    try {
      const [list, config] = await Promise.allSettled([
        getOrderRequests(scope, order.id),
        getRequestOptions(scope, order.id),
      ]);
      if (list.status === "fulfilled") setRequests(list.value);
      if (config.status === "fulfilled") {
        setOptions(config.value);
        onOptionsChange?.(config.value);
      } else {
        setOptions(null);
        onOptionsChange?.(null);
      }
      const failure = list.status === "rejected" ? list.reason : config.status === "rejected" ? config.reason : null;
      if (failure) throw failure;
      setError("");
    } catch (cause) {
      setError(
        cause instanceof ApiError && cause.status === 404
          ? "Backend chưa có API xử lý yêu cầu mới. Chưa thể gửi yêu cầu."
          : cause instanceof Error
            ? cause.message
            : "Không tải được yêu cầu.",
      );
    }
  }, [scope, order.id, onOptionsChange]);
  useEffect(() => {
    void Promise.resolve().then(refresh);
    const tick = window.setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, 15000);
    const focus = () => void refresh();
    window.addEventListener("focus", focus);
    window.addEventListener("cmid:orders-changed", focus);
    return () => {
      window.clearInterval(tick);
      window.removeEventListener("focus", focus);
      window.removeEventListener("cmid:orders-changed", focus);
    };
  }, [refresh]);
  useEffect(() => {
    if (!kind) return;
    const previous = document.activeElement as HTMLElement | null;
    close.current?.focus();
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = overflow;
      previous?.focus();
    };
  }, [kind]);
  const active = requests.find((r) =>
    r.request
      ? !["COMPLETED", "REJECTED"].includes(r.request.phase)
      : !["COMPLETED", "REJECTED"].includes(r.status),
  );
  const selectedGross = (options?.items ?? []).reduce(
    (sum, item) =>
      sum +
      ((item.lineTotal ?? item.price * item.quantity) *
        (Number(quantities[item.productId]) || 0)) /
        item.quantity,
    0,
  );
  const pricing = options?.returnPricing;
  const estimate = pricing
    ? Math.min(
        options?.remainingRefund ?? 0,
        Math.max(
          0,
          Math.floor(
            (pricing.goods * (pricing.returnedValue + selectedGross)) /
              pricing.subtotal,
          ) -
            Math.floor(
              (pricing.goods * pricing.returnedValue) / pricing.subtotal,
            ),
        ),
      )
    : 0;
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (inFlight.current || !kind || !options) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    try {
      if (direct) await cancelUnpaidOrder(order.id, reason);
      else {
        const input = pending ?? {
          kind,
          requestKey: crypto.randomUUID(),
          reason: reason.trim(),
          note: note.trim(),
          evidence: evidence
            .split("\n")
            .map((s) => s.trim())
            .filter(Boolean),
          items:
            kind === "RETURN"
              ? options.items
                  .filter((i) => Number(quantities[i.productId]) > 0)
                  .map((i) => ({
                    productId: i.productId,
                    quantity: Number(quantities[i.productId]),
                  }))
              : [],
        };
        setPending(input);
        await createOrderRequest(scope, order.id, input);
      }
      setKind(null);
      setPending(null);
      setReason("");
      setNote("");
      await refresh();
      ordersChanged();
      await onChanged?.();
    } catch (cause) {
      if (
        cause instanceof ApiError &&
        cause.status !== undefined &&
        cause.status >= 400 &&
        cause.status < 500
      )
        setPending(null);
      setError(
        cause instanceof Error ? cause.message : "Không gửi được yêu cầu.",
      );
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }
  return (
    <section
      className="order-requests"
      aria-label="Hủy đơn, trả hàng và hoàn tiền"
    >
      {scope === "admin" ? (
        <h3 className="order-requests__heading">
          <button type="button" className="order-requests__toggle" aria-expanded={expanded} aria-controls={contentId} onClick={() => setExpanded((value) => !value)}>
            <ArrowUUpLeftIcon size={21} aria-hidden="true" />
            <span>Hủy đơn, trả hàng và hoàn tiền</span>
            <CaretDownIcon className="order-requests__toggle-arrow" size={18} aria-hidden="true" />
          </button>
        </h3>
      ) : (
        <h3><ArrowUUpLeftIcon size={21} aria-hidden="true" /> Hủy đơn, trả hàng và hoàn tiền</h3>
      )}
      <div id={contentId} className={`order-requests__collapse${expanded ? " is-expanded" : ""}`} aria-hidden={!expanded} inert={!expanded}>
        <div className="order-requests__collapse-inner">
      <p className="order-requests__muted">
        Quản lý yêu cầu phát sinh sau khi đặt hàng.
      </p>
      {error && !kind && (
        <p role="alert" className="order-requests__error">
          {error}
        </p>
      )}
      {!options && !error && <p role="status">Đang tải yêu cầu…</p>}
      {options && (
        <dl className="order-requests__amounts">
          <div>
            <dt>Đã thanh toán</dt>
            <dd>{formatCurrency(options.paid)}</dd>
          </div>
          <div>
            <dt>Đã hoàn tiền</dt>
            <dd>{formatCurrency(options.refunded)}</dd>
          </div>
          <div>
            <dt>{scope === "admin" ? "Cần hoàn lại" : "Còn có thể hoàn"}</dt>
            <dd>{formatCurrency(options.remainingRefund)}</dd>
          </div>
        </dl>
      )}
      {active && (
        <p className="order-requests__warning">
          Đơn đang có yêu cầu xử lý. Tạm khóa thay đổi giao hàng xung đột với
          yêu cầu.
        </p>
      )}
      {!active &&
        options &&
        !options.locked &&
        (scope === "me" || canCreate) && (
          <div className="order-requests__actions">
            {options.canRequestCancel && (
              <button
                type="button"
                className="admin-button"
                onClick={() => {
                  setDirect(scope === "me" && options.canCancelDirect);
                  setKind("CANCEL");
                }}
              >
                {scope === "me" && options.canCancelDirect
                  ? "Hủy đơn hàng"
                  : "Yêu cầu hủy đơn"}
              </button>
            )}
            {options.canRequestReturn && (
              <button
                type="button"
                className="admin-button"
                onClick={() => {
                  setDirect(false);
                  setKind("RETURN");
                }}
              >
                Yêu cầu trả hàng
              </button>
            )}
            {options.remainingRefund > 0 && (
              <button
                type="button"
                className="admin-button"
                onClick={() => {
                  setDirect(false);
                  setKind("REFUND_ONLY");
                }}
              >
                Tạo yêu cầu hoàn tiền
              </button>
            )}
          </div>
        )}
      {requests.map((request) => (
        <article className="order-requests__record" key={request.id}>
          <header>
            <strong>
              {request.request
                ? kindLabels[request.request.kind]
                : "Hoàn tiền"}
            </strong>
            <span
              className={`order-requests__badge order-requests__badge--${request.request?.phase ?? request.status}`}
            >
              {request.request
                ? phaseLabels[request.request.phase]
                : phaseLabels[request.status as keyof typeof phaseLabels] ?? request.status}
            </span>
          </header>
          <p>Mã yêu cầu: {request.id}</p>
          <p>Ngày tạo: {new Date(request.createdAt).toLocaleString("vi-VN")}</p>
          <p>Số tiền yêu cầu: {formatCurrency(Number(request.amount))}</p>
          <p>Đã hoàn: {formatCurrency(request.request?.moneyConfirmed || (!request.request && request.status === "COMPLETED") ? Number(request.amount) : 0)}</p>
          <p>Lý do: {request.reason}</p>
          {!request.request && <p>Cần xác minh loại yêu cầu tại trang Trả hàng / Hoàn tiền.</p>}
          {scope === "admin" ? (
            <button
              className="admin-button"
              type="button"
              onClick={() =>
                onOpenRequest
                  ? onOpenRequest(request.id)
                  : window.location.assign(
                      `/admin?view=returns&request=${encodeURIComponent(request.id)}`,
                    )
              }
            >
              Xem chi tiết yêu cầu <ArrowRightIcon size={17} />
            </button>
          ) : (
            <details>
              <summary>Tiến trình xử lý</summary>
              <ol className="order-requests__timeline">
                {request.request?.history.map((item, index) => (
                  <li key={index}>
                    <strong>
                      {requestActionLabels[item.action] ?? item.action}
                    </strong>{" "}
                    · {new Date(item.at).toLocaleString("vi-VN")}
                    <p>{item.note}</p>
                  </li>
                ))}
              </ol>
              {request.request?.moneyConfirmed && (
                <p>
                  Đã xác nhận hoàn tiền · Chứng từ:{" "}
                  {request.request.moneyConfirmed.proof}
                </p>
              )}
            </details>
          )}
        </article>
      ))}
      {options?.requiresStockVerification && <p className="order-requests__warning">Khi nhận hàng, hãy xác nhận số lượng đã trừ kho trước khi cộng lại tồn.</p>}
      {options?.stockReviewRequired && <p className="order-requests__warning">Cần kiểm tra thông tin kho trước khi nhận lại hàng. Yêu cầu hoàn tiền vẫn có thể được xử lý.</p>}
        </div>
      </div>
      {kind && (
        <AdminModalPortal>
          <div
            className="admin-dialog-backdrop admin-dialog-backdrop--nested order-requests-backdrop"
            onMouseDown={() => {
              if (!busy) setKind(null);
            }}
          >
            <section
              className="admin-dialog order-requests-dialog"
              role="dialog"
              aria-modal="true"
              aria-labelledby="order-request-title"
              onMouseDown={(e) => e.stopPropagation()}
              onKeyDown={(e) => {
                trapRequestFocus(e);
                if (e.key === "Escape") {
                  e.stopPropagation();
                  if (!busy) setKind(null);
                }
              }}
            >
              <header>
                <h2 id="order-request-title">
                  {direct
                    ? "Hủy đơn hàng"
                    : `Yêu cầu ${kindLabels[kind].toLowerCase()}`}
                </h2>
                <button
                  ref={close}
                  type="button"
                  disabled={busy}
                  aria-label="Đóng yêu cầu"
                  onClick={() => setKind(null)}
                >
                  <XIcon size={20} />
                </button>
              </header>
              <form onSubmit={(event) => void submit(event)}>
                <div className="order-requests-dialog__body">
                  <p>Mã đơn: {order.id}</p>
                  {options?.items.map((item) => (
                    <div className="order-requests__item" key={item.productId}>
                      {item.image && <img src={item.image} alt="" />}
                      <div>
                        <strong>{item.name}</strong>
                        <p>
                          {item.sku} · Đơn giá: {formatCurrency(item.price)} ·
                          Đã mua: {item.quantity} {item.unit}
                        </p>
                        {kind === "RETURN" && (
                          <label>
                            Số lượng trả (còn {item.remaining})
                            <input
                              type="number"
                              min="0"
                              step="0.01"
                              max={item.remaining}
                              value={quantities[item.productId] ?? "0"}
                              disabled={busy || !!pending}
                              onChange={(event) =>
                                setQuantities((current) => ({
                                  ...current,
                                  [item.productId]: event.target.value,
                                }))
                              }
                            />
                          </label>
                        )}
                      </div>
                    </div>
                  ))}
                  {kind === "RETURN" && (
                    <button
                      type="button"
                      className="admin-button"
                      disabled={busy || !!pending}
                      onClick={() =>
                        setQuantities(
                          Object.fromEntries(
                            (options?.items ?? []).map((i) => [
                              i.productId,
                              String(i.remaining),
                            ]),
                          ),
                        )
                      }
                    >
                      Chọn trả toàn bộ số còn lại
                    </button>
                  )}
                  {!direct && (
                    <p>
                      {kind === "RETURN"
                        ? `Tiền hàng dự kiến hoàn: ${formatCurrency(estimate)} (sau giảm giá và VAT). Phí vận chuyển do nhân viên đối soát riêng.`
                        : `Dự kiến hoàn tối đa: ${formatCurrency(options?.remainingRefund ?? 0)}`}
                    </p>
                  )}
                  <label>
                    Lý do {kindLabels[kind].toLowerCase()}
                    <textarea
                      required
                      maxLength={500}
                      disabled={busy || !!pending}
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                    />
                  </label>
                  <label>
                    Ghi chú
                    <textarea
                      maxLength={2000}
                      disabled={busy || !!pending}
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                    />
                  </label>
                  {kind === "RETURN" && (
                    <label>
                      Liên kết hình ảnh minh chứng (mỗi dòng một ảnh, tối đa 5)
                      <textarea
                        disabled={busy || !!pending}
                        value={evidence}
                        onChange={(e) => setEvidence(e.target.value)}
                      />
                    </label>
                  )}
                  {error && (
                    <p role="alert" className="order-requests__error">
                      {error}
                    </p>
                  )}
                </div>
                <footer>
                  <button
                    type="button"
                    className="admin-button"
                    disabled={busy}
                    onClick={() => setKind(null)}
                  >
                    Đóng
                  </button>
                  <button
                    type="submit"
                    className="admin-button admin-button--primary"
                    disabled={busy}
                  >
                    {busy
                      ? "Đang gửi…"
                      : pending
                        ? "Thử lại cùng yêu cầu"
                        : direct
                          ? "Xác nhận hủy đơn"
                          : "Gửi yêu cầu"}
                  </button>
                </footer>
              </form>
            </section>
          </div>
        </AdminModalPortal>
      )}
    </section>
  );
}
