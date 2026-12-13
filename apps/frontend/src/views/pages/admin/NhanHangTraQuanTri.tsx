import { getOrderRequest, receiveRequestItems, requestReceipt } from '../../../services/order-requests.service';
import { ApiError } from '../../../services/api';
import { useEffect, useRef, useState } from "react";
import type { AdminOrder } from "../../../models/admin-workspace";
import { useAdminAuth } from "../../../controllers/state/useQuanTriAuth";
import {
  getPublishedShowrooms,
  type Showroom,
} from "../../../services/showroom.service";
import {
  cancelOrderAfterReturn,
  getReturnReceiptSummary,
  receiveReturnedItems,
  type ReturnReceiptInput,
  type ReturnReceiptSummary,
} from "../../../services/order.service";
import { hasPermission } from "./PhanQuyenQuanTri";

export function AdminReturnReceipt({
  orders,
  onOrdersChanged,
  requestId,
  approvePending=false,
}: {
  requestId?: string;
  approvePending?: boolean;
  orders: AdminOrder[];
  onOrdersChanged?: () => Promise<void>;
}) {
  const { adminUser } = useAdminAuth();
  const permissions = adminUser?.permissions ?? [];
  const canRead =
    hasPermission(permissions, "order.view") &&
    hasPermission(permissions, "inventory.view");
  const canReceive =
    hasPermission(permissions, "order.update") &&
    hasPermission(permissions, "inventory.update");
  const [orderId, setOrderId] = useState(requestId ? orders[0]?.id ?? "" : "");
  const [summary, setSummary] = useState<ReturnReceiptSummary | null>(null);
  const [showrooms, setShowrooms] = useState<Showroom[]>([]);
  const [productId, setProductId] = useState("");
  const [quantity, setQuantity] = useState("");
  const [storeId, setStoreId] = useState("");
  const [condition, setCondition] = useState<"SELLABLE" | "DAMAGED">(
    "SELLABLE",
  );
  const [note, setNote] = useState("");
  const [stockVerified, setStockVerified] = useState(false);
  const [verificationNote, setVerificationNote] = useState("");
  const [cancelNote, setCancelNote] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<ReturnReceiptInput | null>(null);
  const inFlight = useRef(false);

  useEffect(() => {
    void getPublishedShowrooms()
      .then(setShowrooms)
      .catch(() => setError("Không thể tải danh sách cửa hàng."));
  }, []);
  useEffect(() => {
    let cancelled = false;
    if (orderId && canRead)
      void (requestId ? getOrderRequest('admin', requestId).then(requestReceipt) : getReturnReceiptSummary(orderId))
        .then((data) => {
          if (!cancelled) setSummary(data);
        })
        .catch((reason: unknown) => {
          if (!cancelled)
            setError(
              reason instanceof Error
                ? reason.message
                : "Không thể tải thông tin trả hàng.",
            );
        });
    return () => {
      cancelled = true;
    };
  }, [orderId, canRead, requestId]);

  async function submit() {
    if (!canReceive || inFlight.current || !orderId) return;
    const amount = Number(quantity);
    const selected = summary?.items.find(
      (item) => item.productId === Number(productId),
    );
    if (
      !pending &&
      (!selected ||
        !storeId ||
        !/^\d+(?:\.\d{1,2})?$/.test(quantity) ||
        amount <= 0 ||
        amount > selected.remaining ||
        (summary?.requiresStockVerification && (!stockVerified || !verificationNote.trim())))
    ) {
      setError("Chọn sản phẩm, cửa hàng và số lượng thực nhận hợp lệ.");
      return;
    }
    const input = pending ?? {
      receiptKey: crypto.randomUUID(),
      ...(summary?.requiresStockVerification ? { stockDeductionVerified: stockVerified, verificationNote: verificationNote.trim() } : {}),
      items: [
        {
          productId: Number(productId),
          quantity: amount,
          storeId,
          condition,
          note,
        },
      ],
    };
    setPending(input);
    inFlight.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const data = requestId ? requestReceipt(await receiveRequestItems(requestId, {...input,...(approvePending?{approve:true}:{})})) : await receiveReturnedItems(orderId, input);
      setSummary(data);
      setPending(null);
      await onOrdersChanged?.();
      setQuantity("");
      setNote("");
      setStockVerified(false);
      setVerificationNote("");
      setNotice(
        "Đã ghi nhận hàng thực nhận. Hàng hư hỏng không được cộng vào tồn bán.",
      );
    } catch (reason) {
      if (reason instanceof ApiError && reason.status !== undefined && reason.status >= 400 && reason.status < 500) setPending(null);
      setError(
        (reason instanceof Error
          ? reason.message
          : "Không thể ghi nhận hàng trả.") +
          " Thử lại sẽ dùng cùng biên nhận; tải lại trước khi thay đổi nội dung.",
      );
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  async function cancelOrder() {
    if (!canReceive || inFlight.current || !cancelNote.trim()) {
      setError("Cần ghi chú kết quả đối soát thanh toán trước khi hủy.");
      return;
    }
    inFlight.current = true;
    setBusy(true);
    setError("");
    try {
      setSummary(await cancelOrderAfterReturn(orderId, cancelNote));
      setNotice("Đã hủy đơn sau khi nhận đủ hàng và đối soát thanh toán.");
      await onOrdersChanged?.();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Không thể hủy đơn.");
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return (
    <section className="admin-panel" aria-label="Xác nhận nhận hàng trả lại">
      <h2>Xác nhận nhận hàng trả lại</h2>
      {approvePending&&<p>Thao tác này đồng thời phê duyệt tiền hàng và xác nhận hàng thực tế đã nhận. Chưa hoàn phí vận chuyển; nếu cần hoàn phí, hãy đối soát và phê duyệt riêng trước.</p>}
      {!canRead ? (
        <p>Bạn không có quyền xem thông tin tồn kho của đơn.</p>
      ) : (
        <>
          <label>
            Đơn hàng{" "}
            <select
              value={orderId}
              disabled={busy || !!pending || !!requestId}
              onChange={(event) => {
                setSummary(null);
                setProductId("");
                setError("");
                setNotice("");
                setPending(null);
                setOrderId(event.target.value);
              }}
            >
              <option value="">Chọn đơn hàng</option>
              {orders.map((order) => (
                <option key={order.id} value={order.id}>
                  {order.id} · {order.customer}
                </option>
              ))}
            </select>
          </label>
          {summary && (
            <>
              <table>
                <thead>
                  <tr>
                    <th>Sản phẩm</th>
                    <th>Đã mua</th>
                    <th>Đã trả</th>
                    <th>Còn được trả</th>
                  </tr>
                </thead>
                <tbody>
                  {summary.items.map((item) => (
                    <tr key={item.productId}>
                      <td>
                        {item.name} ({item.sku})
                      </td>
                      <td>{item.purchased}</td>
                      <td>{item.returned}</td>
                      <td>{item.remaining}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {summary.requiresStockVerification && <p className="order-requests__warning">Trước khi nhập lại hàng, hãy kiểm tra số lượng đã trừ kho và xác nhận hàng này chưa được cộng lại.</p>}
              {canReceive && (
                <div>
                  <label>
                    Sản phẩm{" "}
                    <select
                      value={productId}
                      disabled={busy || !!pending}
                      onChange={(event) => setProductId(event.target.value)}
                    >
                      <option value="">Chọn sản phẩm</option>
                      {summary.items
                        .filter((item) => item.remaining > 0)
                        .map((item) => (
                          <option key={item.productId} value={item.productId}>
                            {item.name} ({item.sku})
                          </option>
                        ))}
                    </select>
                  </label>
                  <label>
                    Số lượng thực nhận{" "}
                    <input
                      type="number"
                      min="0.01"
                      step="0.01"
                      value={quantity}
                      disabled={busy || !!pending}
                      onChange={(event) => setQuantity(event.target.value)}
                    />
                  </label>
                  <label>
                    Cửa hàng nhận lại{" "}
                    <select
                      value={storeId}
                      disabled={busy || !!pending}
                      onChange={(event) => setStoreId(event.target.value)}
                    >
                      <option value="">Chọn cửa hàng</option>
                      {showrooms.map((store) => (
                        <option key={store.id} value={store.id}>
                          {store.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Tình trạng hàng hóa{" "}
                    <select
                      value={condition}
                      disabled={busy || !!pending}
                      onChange={(event) =>
                        setCondition(event.target.value as typeof condition)
                      }
                    >
                      <option value="SELLABLE">Đủ điều kiện bán</option>
                      <option value="DAMAGED">
                        Hư hỏng, không nhập tồn bán
                      </option>
                    </select>
                  </label>
                  <label>
                    Ghi chú{" "}
                    <input
                      value={note}
                      maxLength={500}
                      disabled={busy || !!pending}
                      onChange={(event) => setNote(event.target.value)}
                    />
                  </label>
                  {summary.requiresStockVerification && <>
                    <label>
                      <input type="checkbox" checked={stockVerified} disabled={busy || !!pending} onChange={(event) => setStockVerified(event.target.checked)} />
                      Tôi đã kiểm tra số lượng này đã trừ kho và chưa được cộng lại.
                    </label>
                    <label>
                      Căn cứ kiểm tra
                      <input value={verificationNote} maxLength={500} disabled={busy || !!pending} onChange={(event) => setVerificationNote(event.target.value)} />
                    </label>
                  </>}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void submit()}
                  >
                    {pending
                      ? "Thử lại cùng biên nhận"
                      : approvePending ? "Phê duyệt và xác nhận nhận hàng" : "Xác nhận nhận hàng"}
                  </button>
                </div>
              )}
              {summary.receipts.length > 0 && (
                <div>
                  <h3>Biên nhận hàng trả</h3>
                  {summary.receipts.map((receipt) => (
                    <p key={receipt.key}>
                      {new Date(receipt.at).toLocaleString("vi-VN")} ·{" "}
                      {receipt.actorEmail} ·{" "}
                      {receipt.items
                        .map(
                          (item) =>
                            `${item.quantity} ${item.condition === "SELLABLE" ? "đủ điều kiện bán" : "hư hỏng"} (${item.storeId})`,
                        )
                        .join(", ")}
                    </p>
                  ))}
                </div>
              )}
              {canReceive && summary.canCancel && (
                <div>
                  <label>
                    Ghi chú đối soát thanh toán{" "}
                    <input
                      value={cancelNote}
                      maxLength={500}
                      onChange={(event) => setCancelNote(event.target.value)}
                      disabled={busy}
                    />
                  </label>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void cancelOrder()}
                  >
                    Hủy đơn sau khi nhận đủ hàng
                  </button>
                </div>
              )}
            </>
          )}
        </>
      )}
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
    </section>
  );
}
