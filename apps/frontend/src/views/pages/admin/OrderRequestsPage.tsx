import { ApiError, getApiBaseUrl } from "../../../services/api";
import { trapRequestFocus } from "../../components/orders/dialog-focus";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  EyeIcon,
  PackageIcon,
  MoneyIcon,
  MinusIcon,
  PlusIcon,
  InfoIcon,
  CheckIcon,
  WalletIcon,
  ArrowsClockwiseIcon,
  ClipboardTextIcon,
  ClockIcon,
  ClipboardIcon,
  CheckCircleIcon,
  MagnifyingGlassIcon,
} from "@phosphor-icons/react";
import { useSearchParams } from "react-router-dom";
import {
  AdminModalPortal,
  AdminPageHeading,
  AdminSelect,
} from "./ThanhPhanCoBanQuanTri";
import { RequestReceiptCard } from "./RequestReceiptCard";
import { useAdminAuth } from "../../../controllers/state/useQuanTriAuth";
import { hasPermission } from "./PhanQuyenQuanTri";
import {
  getOrderRequest,
  getOrderRequests,
  kindLabels,
  phaseLabels,
  requestActionLabels,
  processOrderRequest,
  ordersChanged,
  type OrderRequest,
  type RequestDetail,
  type RequestPhase,
} from "../../../services/order-requests.service";
import { formatCurrency } from "../../utils/formatCurrency";
import "../../components/orders/order-requests.css";
import { RequestDateRange } from "../../components/orders/RequestDateRange";

export function OrderRequestsPage() {
  const [params, setParams] = useSearchParams();
  const [rows, setRows] = useState<OrderRequest[]>([]),
    [loading, setLoading] = useState(true),
    [hasLoaded, setHasLoaded] = useState(false),
    [error, setError] = useState("");
  const [filter, setFilter] = useState<RequestPhase | "">(""),
    [kind, setKind] = useState(""),
    [search, setSearch] = useState(""),
    [from, setFrom] = useState(""),
    [until, setUntil] = useState("");
  const selected = params.get("request");
  const refresh = useCallback(async () => {
    try {
      setRows(await getOrderRequests("admin"));
      setHasLoaded(true);
      setError("");
    } catch (cause) {
      setError(
        cause instanceof ApiError && cause.status === 404
          ? `Backend đang kết nối chưa có API Trả hàng / Hoàn tiền. Cần chạy Backend cùng phiên bản với Frontend. API: ${getApiBaseUrl("/order-requests/admin") ?? "chưa cấu hình"}/order-requests/admin.`
          : cause instanceof Error
            ? cause.message
            : "Không tải được yêu cầu.",
      );
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    void Promise.resolve().then(refresh);
    const tick = window.setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, 15000);
    window.addEventListener("focus", refresh);
    window.addEventListener("cmid:orders-changed", refresh);
    return () => {
      window.clearInterval(tick);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("cmid:orders-changed", refresh);
    };
  }, [refresh]);
  const phase = (r: OrderRequest) => {
    const value = r.request?.phase ?? r.status;
    return value === "PROCESSING" ? "APPROVED" : value;
  };
  const count = (status: string) =>
    rows.filter((r) => phase(r) === status).length;
  const shown = rows.filter(
    (r) =>
      (!filter || phase(r) === filter) &&
      (!kind || r.request?.kind === kind) &&
      (!from || r.createdAt.slice(0, 10) >= from) &&
      (!until || r.createdAt.slice(0, 10) <= until) &&
      `${r.id} ${r.orderId} ${r.order?.customerName ?? ""}`
        .toLocaleLowerCase("vi-VN")
        .includes(search.toLocaleLowerCase("vi-VN")),
  );
  function choose(id: string | null) {
    setParams((current) => {
      const next = new URLSearchParams(current);
      if (id) next.set("request", id);
      else next.delete("request");
      return next;
    });
  }
  return (
    <div className="order-requests-page">
      <div className="order-requests__hero">
        <div className="order-requests__hero-icon" aria-hidden="true">
          <ArrowsClockwiseIcon size={32} />
        </div>
        <AdminPageHeading
          title="Trả hàng và hoàn tiền"
          description="Quản lý yêu cầu hủy đơn, trả hàng và hoàn tiền của khách hàng."
        />
        <div className="order-requests__hero-art" aria-hidden="true">
          <PackageIcon size={98} weight="duotone" />
          <ArrowsClockwiseIcon className="order-requests__hero-art-arrow" size={35} weight="bold" />
        </div>
      </div>
      <div className="order-requests__metrics">
        {[
          { label: "Tổng yêu cầu", value: rows.length, icon: ClipboardTextIcon, tone: "total" },
          { label: "Chờ duyệt", value: count("PENDING"), icon: ClockIcon, tone: "pending" },
          { label: "Đã phê duyệt", value: count("APPROVED"), icon: ClipboardIcon, tone: "approved" },
          { label: "Hoàn tất", value: count("COMPLETED"), icon: CheckCircleIcon, tone: "completed" },
          {
            label: "Đã hoàn tiền",
            value: formatCurrency(
              rows
                .filter(
                  (r) =>
                    r.request?.moneyConfirmed ||
                    (r.status === "COMPLETED" && !r.request),
                )
                .reduce((sum, r) => sum + Number(r.amount), 0),
            ), icon: MoneyIcon, tone: "refunded",
          },
        ].map(({ label, value, icon: Icon, tone }) => (
          <article key={label} className={`order-requests__metric order-requests__metric--${tone}`}>
            <span className="order-requests__metric-icon" aria-hidden="true"><Icon size={26} /></span>
            <div className="order-requests__metric-copy">
              <span>{label}</span>
              <strong>{loading ? "…" : hasLoaded ? value : "—"}</strong>
            </div>
          </article>
        ))}
      </div>
      <nav className="order-requests__tabs" aria-label="Trạng thái yêu cầu">
        <button
          type="button"
          aria-pressed={!filter}
          onClick={() => setFilter("")}
        >
          Tất cả{hasLoaded ? ` (${rows.length})` : ""}
        </button>
        {Object.entries(phaseLabels)
          .filter(([value]) => value !== "PROCESSING")
          .map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={filter === value}
              onClick={() => setFilter(value as RequestPhase)}
            >
              {label}
              {hasLoaded ? ` (${count(value)})` : ""}
            </button>
          ))}
      </nav>
      <div className="order-requests__filters">
        <div className="order-requests__search">
          <MagnifyingGlassIcon size={20} aria-hidden="true" />
          <input
            aria-label="Tìm yêu cầu, đơn hàng, khách hàng"
            placeholder="Tìm yêu cầu, đơn hàng, khách hàng…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <AdminSelect
          aria-label="Loại yêu cầu"
          className="order-requests__kind-filter"
          value={kind}
          onChange={setKind}
          options={[
            { value: "", label: "Tất cả loại yêu cầu" },
            ...Object.entries(kindLabels).map(([value, label]) => ({
              value,
              label,
            })),
          ]}
        />
        <RequestDateRange
          from={from}
          until={until}
          onChange={(start, end) => {
            setFrom(start);
            setUntil(end);
          }}
        />
      </div>
      {error && (
        <div role="alert" className="order-requests__error">
          <p>{error}</p>
          {hasLoaded && (
            <p>
              Đang hiển thị dữ liệu tải thành công lần trước; chưa cập nhật được
              dữ liệu mới.
            </p>
          )}
          <button
            type="button"
            className="admin-button"
            disabled={loading}
            onClick={() => {
              setLoading(true);
              void refresh();
            }}
          >
            {loading ? "Đang kết nối…" : "Thử lại kết nối"}
          </button>
        </div>
      )}
      <div className="order-requests__table-wrap">
        <table>
          <thead>
            <tr>
              {[
                "Mã yêu cầu",
                "Mã đơn",
                "Loại yêu cầu",
                "Khách hàng",
                "Số tiền yêu cầu",
                "Ngày tạo",
                "Trạng thái",
                "Chi tiết",
              ].map((h) => (
                <th key={h}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.id}>
                <td>{r.id}</td>
                <td>{r.orderId}</td>
                <td>{r.request ? kindLabels[r.request.kind] : "Hoàn tiền"}</td>
                <td>{r.order?.customerName}</td>
                <td>{formatCurrency(Number(r.amount))}</td>
                <td>{new Date(r.createdAt).toLocaleDateString("vi-VN")}</td>
                <td>
                  <span
                    className={`order-requests__badge order-requests__badge--${phase(r)}`}
                  >
                    {phaseLabels[phase(r) as RequestPhase] ?? phase(r)}
                  </span>
                </td>
                <td>
                  <button
                    type="button"
                    className="order-requests__eye"
                    aria-label={`Chi tiết yêu cầu ${r.id}`}
                    onClick={() => choose(r.id)}
                  >
                    <EyeIcon size={21} />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!shown.length && !error && (
          <p role="status">
            {loading || !hasLoaded
              ? "Đang tải yêu cầu…"
              : "Không có yêu cầu phù hợp."}
          </p>
        )}
      </div>
      {selected && (
        <RequestDetailDialog
          id={selected}
          onClose={() => choose(null)}
          onChanged={refresh}
        />
      )}
    </div>
  );
}

function RequestDetailDialog({
  id,
  onClose,
  onChanged,
}: {
  id: string;
  onClose: () => void;
  onChanged: () => Promise<void>;
}) {
  const { adminUser } = useAdminAuth();
  const permissions = adminUser?.permissions ?? [];
  const manage = hasPermission(permissions, "order.update");
  const canRefund = hasPermission(permissions, "payment.update");
  const [detail, setDetail] = useState<RequestDetail | null>(null);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [proof, setProof] = useState("");
  const [busy, setBusy] = useState(false);
  const [receiptBlocked, setReceiptBlocked] = useState(false);
  const [shipping, setShipping] = useState("0");
  const [refundAmount, setRefundAmount] = useState("");
  const [legacyKind, setLegacyKind] = useState<"RETURN" | "REFUND_ONLY" | "">(
    "",
  );
  const [quantities, setQuantities] = useState<Record<number, number>>({});
  const close = useRef<HTMLButtonElement>(null);
  const inFlight = useRef(false);
  const refresh = useCallback(async () => {
    try {
      setDetail(await getOrderRequest("admin", id));
      setError("");
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Không tải được yêu cầu.",
      );
    }
  }, [id]);
  useEffect(() => {
    void Promise.resolve().then(refresh);
    const previous = document.activeElement as HTMLElement | null;
    close.current?.focus();
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const tick = window.setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, 15000);
    window.addEventListener("focus", refresh);
    return () => {
      window.clearInterval(tick);
      window.removeEventListener("focus", refresh);
      document.body.style.overflow = overflow;
      previous?.focus();
    };
  }, [refresh]);

  const state = detail?.request;
  const phase = state?.phase ?? detail?.status;
  const done = phase === "COMPLETED" || phase === "REJECTED";
  const pending = !!detail && !done && (!state || phase === "PENDING");
  const approved = !!state && ["APPROVED", "PROCESSING"].includes(state.phase);
  const workflow = detail?.workflow;
  const canReject = pending
    ? !state || !!workflow?.canReject
    : !!workflow?.canReject;
  const canComplete = !!workflow?.canComplete && !receiptBlocked;
  const productsForReturn = [
    ...new Map(
      (detail?.order.items ?? []).map((item) => [item.productId, item]),
    ).values(),
  ];
  const maxQuantity = (productId: number) =>
    detail?.receipt?.items.find((item) => item.productId === productId)
      ?.remaining ?? 0;
  const quantity = (productId: number) =>
    quantities[productId] ??
    (productsForReturn.length === 1 ? Math.min(1, maxQuantity(productId)) : 0);
  const setQuantity = (productId: number, value: number) => {
    const next = Number.isFinite(value)
      ? Math.min(maxQuantity(productId), Math.max(0, value))
      : 0;
    setQuantities((current) => ({
      ...current,
      [productId]: Math.round(next * 100) / 100,
    }));
  };

  async function action(
    value:
      "APPROVE" | "REJECT" | "CONFIRM_REFUND" | "COMPLETE" | "REASSESS_CANCEL",
  ) {
    if (inFlight.current || !detail || receiptBlocked) return;
    if (value === "REJECT" && !note.trim()) {
      setError("Nhập lý do từ chối trong ghi chú xử lý.");
      return;
    }
    if (value === "CONFIRM_REFUND" && !proof.trim()) {
      setError("Nhập mã giao dịch hoàn tiền đã thực hiện.");
      return;
    }
    if (value === "APPROVE" && !state && !legacyKind) {
      setError("Chọn hình thức xử lý trước khi phê duyệt.");
      return;
    }
    const legacyItems =
      legacyKind === "RETURN"
        ? productsForReturn
            .map((item) => ({
              productId: item.productId,
              quantity: quantity(item.productId),
            }))
            .filter((item) => item.quantity > 0)
        : [];
    if (
      value === "APPROVE" &&
      !state &&
      legacyKind === "RETURN" &&
      !legacyItems.length
    ) {
      setError("Chọn số lượng hàng cần trả.");
      return;
    }
    inFlight.current = true;
    setBusy(true);
    setError("");
    try {
      const updated = await processOrderRequest(id, {
        action: value,
        note: note.trim(),
        proof: proof.trim(),
        ...(value === "APPROVE" && !state && legacyKind
          ? { legacyKind, legacyItems }
          : {}),
        ...(value === "APPROVE" && state?.kind === "RETURN"
          ? { shippingRefundAmount: Number(shipping) }
          : {}),
        ...(value === "APPROVE" &&
        state?.kind === "REFUND_ONLY" &&
        refundAmount !== ""
          ? { amount: Number(refundAmount) }
          : {}),
      });
      setDetail(updated);
      await onChanged();
      ordersChanged();
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Không xử lý được yêu cầu.",
      );
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  const shownPhase = phase;
  return (
    <AdminModalPortal>
      <div
        className="admin-dialog-backdrop order-requests-backdrop"
        onMouseDown={() => {
          if (!busy) onClose();
        }}
      >
        <section
          className="admin-dialog order-requests-dialog request-detail"
          role="dialog"
          aria-modal="true"
          aria-labelledby="request-detail-title"
          onMouseDown={(event) => event.stopPropagation()}
          onKeyDown={(event) => {
            if (
              event.key === "Escape" &&
              event.target instanceof Element &&
              (event.target.closest(".request-receipt-select-menu") ||
                event.target.closest(
                  '[aria-haspopup="listbox"][aria-expanded="true"]',
                ))
            )
              return;
            trapRequestFocus(event);
            if (event.key === "Escape") {
              event.stopPropagation();
              if (!busy) onClose();
            }
          }}
        >
          <header className="request-detail__header">
            <div>
              <h2 id="request-detail-title">Chi tiết yêu cầu</h2>
              {detail && (
                <p>
                  {detail.id} · {detail.order.customerName}
                </p>
              )}
            </div>
            <div className="request-detail__header-actions">
              {shownPhase && (
                <span
                  className={`order-requests__badge order-requests__badge--${shownPhase === "PROCESSING" ? "APPROVED" : shownPhase}`}
                >
                  {phaseLabels[shownPhase as RequestPhase] ?? shownPhase}
                </span>
              )}
            </div>
          </header>
          <div className="order-requests-dialog__body request-detail__body">
            {error && !detail && (
              <p role="alert" className="order-requests__error">
                {error}
              </p>
            )}
            {!detail ? (
              <p role="status">Đang tải…</p>
            ) : (
              <>
                {state &&
                  (approved || state.phase === "COMPLETED") &&
                  workflow && (
                    <ol
                      className="request-progress"
                      aria-label="Tiến độ yêu cầu"
                    >
                      {[
                        { label: "Phê duyệt", complete: true },
                        {
                          label: "Nhận hàng",
                          complete:
                            workflow.goodsRequired && workflow.goodsReceived,
                          skipped: !workflow.goodsRequired,
                        },
                        {
                          label: "Hoàn tiền",
                          complete:
                            workflow.refundRequired && workflow.refundConfirmed,
                          skipped: !workflow.refundRequired,
                        },
                        {
                          label: "Hoàn tất",
                          complete: state.phase === "COMPLETED",
                        },
                      ].map((step, index) => (
                        <li
                          key={step.label}
                          className={`${step.complete ? "is-complete" : ""} ${step.skipped ? "is-skipped" : ""}`}
                        >
                          <span className="request-progress__dot">
                            {step.complete ? (
                              <CheckIcon
                                size={17}
                                weight="bold"
                                aria-hidden="true"
                              />
                            ) : (
                              index + 1
                            )}
                          </span>
                          <span>{step.label}</span>
                          {step.skipped && <small>Không cần</small>}
                          <span className="sr-only">
                            {step.complete
                              ? "Đã hoàn tất"
                              : step.skipped
                                ? "Không cần"
                                : "Chưa hoàn tất"}
                          </span>
                        </li>
                      ))}
                    </ol>
                  )}
                <div
                  className="request-detail__financial"
                  aria-label="Tổng quan thanh toán"
                >
                  {[
                    ["Đã thanh toán", detail.paid],
                    [
                      "Yêu cầu hoàn",
                      detail.currentRequestAmount ?? Number(detail.amount),
                    ],
                    ["Đã hoàn tiền", Number(detail.order.refundedAmount)],
                  ].map(([label, value]) => (
                    <div key={label}>
                      <span>{label}</span>
                      <strong>{formatCurrency(Number(value))}</strong>
                    </div>
                  ))}
                </div>
                <p className="request-detail__balance">
                  Chưa hoàn:{" "}
                  <strong>
                    {formatCurrency(
                      detail.unrefundedAmount ??
                        Math.max(
                          0,
                          detail.paid - Number(detail.order.refundedAmount),
                        ),
                    )}
                  </strong>{" "}
                  · Chưa thuộc yêu cầu:{" "}
                  <strong>
                    {formatCurrency(
                      detail.unreservedAmount ?? detail.remainingRefund,
                    )}
                  </strong>{" "}
                  · Có thể tạo yêu cầu mới:{" "}
                  <strong>
                    {formatCurrency(
                      detail.availableForNewRequests ?? detail.remainingRefund,
                    )}
                  </strong>
                  {!done &&
                    detail.availableForNewRequests === 0 &&
                    " (đang xử lý yêu cầu này)"}
                </p>
                <p className="request-detail__order">
                  Đơn hàng <strong>{detail.orderId}</strong> ·{" "}
                  {new Date(detail.createdAt).toLocaleDateString("vi-VN")}
                  <br />
                  Lý do: {detail.reason}
                </p>
                {pending && (
                  <>
                    <h3>Sản phẩm liên quan</h3>
                    <div className="request-detail__products">
                      {detail.order.items
                        .filter(
                          (item) =>
                            !state?.items.length ||
                            state.items.some(
                              (entry) => entry.productId === item.productId,
                            ),
                        )
                        .map((item, index) => {
                          const requested = state?.items.find(
                            (entry) => entry.productId === item.productId,
                          )?.quantity;
                          return (
                            <div
                              className="request-detail__product"
                              key={`${item.productId}-${index}`}
                            >
                              <PackageIcon size={26} aria-hidden="true" />
                              <div>
                                <strong>{item.productName}</strong>
                                <p>
                                  {item.sku} · Đã mua: {Number(item.quantity)}{" "}
                                  {item.unit ?? ""}
                                  {requested !== undefined
                                    ? ` · Yêu cầu trả: ${requested}`
                                    : ""}
                                </p>
                              </div>
                              <strong>
                                {formatCurrency(
                                  Number(item.unitPrice) *
                                    Number(item.quantity),
                                )}
                              </strong>
                            </div>
                          );
                        })}
                    </div>
                  </>
                )}
                {pending && !state && manage ? (
                  <>
                    <h3>Hình thức xử lý</h3>
                    <fieldset
                      className="request-detail__choices"
                      aria-label="Hình thức xử lý"
                      disabled={busy}
                    >
                      {(
                        [
                          [
                            "RETURN",
                            "Trả hàng và hoàn tiền",
                            "Nhận lại sản phẩm và hoàn tiền cho khách.",
                            PackageIcon,
                          ],
                          [
                            "REFUND_ONLY",
                            "Chỉ hoàn tiền",
                            "Không nhận lại hàng, không cập nhật tồn kho.",
                            MoneyIcon,
                          ],
                        ] as const
                      ).map(([value, label, description, Icon]) => (
                        <label
                          className={`request-detail__choice${legacyKind === value ? " is-selected" : ""}`}
                          key={value}
                        >
                          <Icon size={24} aria-hidden="true" />
                          <span>
                            <strong>{label}</strong>
                            <small>{description}</small>
                          </span>
                          <input
                            type="radio"
                            name="legacy-request-kind"
                            value={value}
                            checked={legacyKind === value}
                            onChange={() => setLegacyKind(value)}
                          />
                        </label>
                      ))}
                    </fieldset>
                    {legacyKind === "RETURN" && (
                      <div className="request-detail__quantities">
                        {productsForReturn.map((item) => (
                          <div
                            className="request-detail__quantity"
                            key={item.productId}
                          >
                            <span>
                              Số lượng trả
                              {productsForReturn.length > 1
                                ? ` · ${item.productName}`
                                : ""}
                            </span>
                            <div className="request-detail__stepper">
                              <button
                                type="button"
                                aria-label={`Giảm số lượng trả ${item.productName}`}
                                disabled={busy || quantity(item.productId) <= 0}
                                onClick={() =>
                                  setQuantity(
                                    item.productId,
                                    quantity(item.productId) - 1,
                                  )
                                }
                              >
                                <MinusIcon size={16} />
                              </button>
                              <input
                                aria-label={`Số lượng trả ${item.productName}`}
                                type="number"
                                min="0"
                                max={maxQuantity(item.productId)}
                                step="0.01"
                                value={quantity(item.productId)}
                                disabled={busy}
                                onChange={(event) => {
                                  const normalized =
                                    event.currentTarget.value.replace(
                                      /^0+(?=\d)/,
                                      "",
                                    );
                                  event.currentTarget.value = normalized;
                                  setQuantity(
                                    item.productId,
                                    Number(normalized),
                                  );
                                }}
                              />
                              <button
                                type="button"
                                aria-label={`Tăng số lượng trả ${item.productName}`}
                                disabled={
                                  busy ||
                                  quantity(item.productId) >=
                                    maxQuantity(item.productId)
                                }
                                onClick={() =>
                                  setQuantity(
                                    item.productId,
                                    quantity(item.productId) + 1,
                                  )
                                }
                              >
                                <PlusIcon size={16} />
                              </button>
                            </div>
                          </div>
                        ))}
                        {!detail.receipt && (
                          <p className="order-requests__warning">
                            Chưa thể xác định số lượng được trả. Hãy kiểm tra
                            thông tin hàng trước khi tiếp tục.
                          </p>
                        )}
                      </div>
                    )}
                  </>
                ) : (
                  state && (
                    <p className="request-detail__kind">
                      Hình thức xử lý:{" "}
                      <strong>
                        {state.kind === "RETURN"
                          ? "Trả hàng và hoàn tiền"
                          : kindLabels[state.kind]}
                      </strong>
                    </p>
                  )
                )}
                {pending && state && manage && state.kind === "RETURN" && (
                  <details className="request-detail__extra">
                    <summary>Điều chỉnh phí vận chuyển hoàn</summary>
                    <label>
                      Phí vận chuyển hoàn
                      <input
                        type="number"
                        min="0"
                        step="1"
                        value={shipping}
                        onChange={(event) => setShipping(event.target.value)}
                        disabled={busy}
                      />
                    </label>
                    <small>Nhập ghi chú khi có phí vận chuyển được hoàn.</small>
                  </details>
                )}
                {pending && state && manage && state.kind === "REFUND_ONLY" && (
                  <details className="request-detail__extra">
                    <summary>Điều chỉnh số tiền hoàn</summary>
                    <label>
                      Số tiền duyệt hoàn
                      <input
                        type="number"
                        min="0"
                        step="1"
                        placeholder={String(detail.amount)}
                        value={refundAmount}
                        onChange={(event) =>
                          setRefundAmount(event.target.value)
                        }
                        disabled={busy}
                      />
                    </label>
                    <small>Nhập ghi chú khi thay đổi số tiền.</small>
                  </details>
                )}
                {manage && pending && (
                  <label className="request-detail__note">
                    Ghi chú xử lý
                    <textarea
                      value={note}
                      maxLength={500}
                      disabled={busy}
                      placeholder="Nhập thông tin bổ sung nếu cần..."
                      onChange={(event) => setNote(event.target.value)}
                    />
                  </label>
                )}
                {pending && legacyKind === "RETURN" && (
                  <p className="request-detail__info">
                    <InfoIcon size={20} aria-hidden="true" /> Tồn kho được cập
                    nhật sau khi xác nhận đã nhận lại hàng đủ điều kiện. Số tiền
                    duyệt được tính theo số lượng được chọn và không vượt số
                    tiền yêu cầu.
                  </p>
                )}
                {state?.note && (
                  <p className="request-detail__order">Ghi chú: {state.note}</p>
                )}
                {state?.evidence.length ? (
                  <details className="request-detail__extra">
                    <summary>Minh chứng</summary>
                    {state.evidence.map((url) => (
                      <p key={url}>
                        <a href={url} target="_blank" rel="noreferrer">
                          Xem hình ảnh minh chứng
                        </a>
                      </p>
                    ))}
                  </details>
                ) : null}
                {(approved || state?.phase === "COMPLETED") &&
                  state &&
                  workflow?.goodsRequired &&
                  detail.receipt && (
                    <RequestReceiptCard
                      detail={detail}
                      onBlockedChange={setReceiptBlocked}
                      onReceived={async (updated) => {
                        setDetail(updated);
                        await onChanged();
                        ordersChanged();
                      }}
                    />
                  )}
                {approved &&
                  state &&
                  workflow?.goodsRequired &&
                  !detail.receipt && (
                    <p className="order-requests__warning">
                      Chưa thể xác nhận hàng nhận lại. Hãy kiểm tra thông tin
                      hàng trước khi tiếp tục.
                    </p>
                  )}
                {state && (approved || state.phase === "COMPLETED") && (
                  <section
                    className="request-work-card request-refund-card"
                    aria-label="Xác nhận hoàn tiền"
                  >
                    <h3>
                      <WalletIcon size={22} aria-hidden="true" /> Xác nhận hoàn
                      tiền
                    </h3>
                    <div className="request-refund-card__amount">
                      <span>Số tiền yêu cầu hoàn</span>
                      <strong>{formatCurrency(Number(detail.amount))}</strong>
                    </div>
                    {state.moneyConfirmed ? (
                      <p className="request-work-card__success">
                        <CheckIcon size={18} /> Đã hoàn tiền · Mã giao dịch:{" "}
                        {state.moneyConfirmed.proof} ·{" "}
                        {new Date(state.moneyConfirmed.at).toLocaleString(
                          "vi-VN",
                        )}
                      </p>
                    ) : Number(detail.amount) <= 0 ? (
                      <p>Yêu cầu này không cần hoàn tiền.</p>
                    ) : !canRefund ? (
                      <p>Bạn không có quyền xác nhận hoàn tiền.</p>
                    ) : (
                      <>
                        <label className="request-work-card__field">
                          <span>Mã giao dịch hoàn tiền</span>
                          <input
                            value={proof}
                            maxLength={200}
                            disabled={busy || receiptBlocked}
                            placeholder="Nhập mã giao dịch sau khi chuyển tiền..."
                            onChange={(event) => setProof(event.target.value)}
                          />
                        </label>
                        <p>
                          Chỉ xác nhận sau khi đã chuyển tiền thực tế cho khách
                          hàng.
                        </p>
                        {state.kind === "RETURN" &&
                          !workflow?.goodsReceived && (
                            <p>
                              Cần xác nhận đủ hàng trước khi xác nhận hoàn tiền.
                            </p>
                          )}
                        <div className="request-work-card__actions">
                          <button
                            className="admin-button admin-button--primary"
                            type="button"
                            disabled={
                              busy ||
                              receiptBlocked ||
                              !proof.trim() ||
                              (state.kind === "RETURN" &&
                                !workflow?.goodsReceived)
                            }
                            onClick={() => void action("CONFIRM_REFUND")}
                          >
                            Xác nhận hoàn tiền
                          </button>
                        </div>
                      </>
                    )}
                  </section>
                )}
                {manage && approved && canReject && (
                  <label className="request-detail__note">
                    Ghi chú xử lý
                    <textarea
                      value={note}
                      maxLength={500}
                      disabled={busy || receiptBlocked}
                      placeholder="Nhập lý do nếu từ chối..."
                      onChange={(event) => setNote(event.target.value)}
                    />
                  </label>
                )}
                {state?.kind === "CANCEL" &&
                  !done &&
                  !state.moneyConfirmed &&
                  manage && (
                    <button
                      type="button"
                      className="admin-button"
                      disabled={busy}
                      onClick={() => void action("REASSESS_CANCEL")}
                    >
                      Kiểm tra lại số tiền hoàn
                    </button>
                  )}
                {state?.history.length ? (
                  <details className="request-detail__extra">
                    <summary>Tiến trình xử lý</summary>
                    <ol className="order-requests__timeline">
                      {state.history.map((event, index) => (
                        <li key={index}>
                          <strong>
                            {requestActionLabels[event.action] ?? event.action}
                          </strong>{" "}
                          · {event.actor} ·{" "}
                          {new Date(event.at).toLocaleString("vi-VN")}
                          {event.note && <p>{event.note}</p>}
                        </li>
                      ))}
                    </ol>
                  </details>
                ) : null}
              </>
            )}
          </div>
          <footer className="request-detail__footer">
            {error && detail && (
              <p
                role="alert"
                className="order-requests__error request-detail__action-error"
              >
                {error}
              </p>
            )}
            <button
              ref={close}
              className="admin-button"
              type="button"
              disabled={busy}
              onClick={onClose}
            >
              Đóng
            </button>
            {manage && !done && detail && (
              <>
                {canReject && (
                  <button
                    className="admin-button"
                    disabled={busy || receiptBlocked}
                    type="button"
                    onClick={() => void action("REJECT")}
                  >
                    Từ chối
                  </button>
                )}
                {pending && (
                  <button
                    className="admin-button admin-button--primary"
                    disabled={busy || receiptBlocked}
                    type="button"
                    onClick={() => void action("APPROVE")}
                  >
                    {busy ? "Đang xử lý…" : "Phê duyệt yêu cầu"}
                  </button>
                )}
                {approved && (
                  <button
                    className="admin-button admin-button--primary"
                    disabled={busy || !canComplete}
                    type="button"
                    onClick={() => void action("COMPLETE")}
                  >
                    {busy ? "Đang xử lý…" : "Hoàn tất yêu cầu"}
                  </button>
                )}
              </>
            )}
          </footer>
        </section>
      </div>
    </AdminModalPortal>
  );
}
