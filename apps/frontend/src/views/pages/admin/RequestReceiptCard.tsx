import { useEffect, useRef, useState } from "react";
import {
  CheckCircleIcon,
  InfoIcon,
  MinusIcon,
  PackageIcon,
  PlusIcon,
} from "@phosphor-icons/react";
import { ApiError } from "../../../services/api";
import {
  receiveRequestItems,
  type RequestDetail,
} from "../../../services/order-requests.service";
import type { ReturnReceiptInput } from "../../../services/order.service";
import {
  getPublishedShowrooms,
  type Showroom,
} from "../../../services/showroom.service";
import { useAdminAuth } from "../../../controllers/state/useQuanTriAuth";
import { hasPermission } from "./PhanQuyenQuanTri";
import { AdminSelect } from "./ThanhPhanCoBanQuanTri";

export function RequestReceiptCard({
  detail,
  onReceived,
  onBlockedChange,
}: {
  detail: RequestDetail;
  onReceived: (detail: RequestDetail) => Promise<void>;
  onBlockedChange: (blocked: boolean) => void;
}) {
  const permissions = useAdminAuth().adminUser?.permissions ?? [];
  const canReceive =
    hasPermission(permissions, "order.update") &&
    hasPermission(permissions, "inventory.update");
  const [stores, setStores] = useState<Showroom[]>([]);
  const [quantities, setQuantities] = useState<Record<number, string>>({});
  const [storeId, setStoreId] = useState("");
  const [condition, setCondition] = useState<"" | "SELLABLE" | "DAMAGED">("");
  const [note, setNote] = useState("");
  const [verified, setVerified] = useState(false);
  const [verificationNote, setVerificationNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<ReturnReceiptInput | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const inFlight = useRef(false);
  const request = detail.request;
  const receipt = detail.receipt;
  const requestReceipts =
    receipt?.receipts.filter((r) => r.key.startsWith(`RQ-${detail.id}-`)) ?? [];
  const rows = (request?.items ?? []).map((item) => {
    const lines = detail.order.items.filter(
      (line) => line.productId === item.productId,
    );
    const first = lines[0];
    const purchased = lines.reduce(
      (sum, line) => sum + Number(line.quantity),
      0,
    );
    const received = requestReceipts
      .flatMap((entry) => entry.items)
      .filter((entry) => entry.productId === item.productId)
      .reduce((sum, entry) => sum + Number(entry.quantity), 0);
    const available =
      receipt?.items.find((entry) => entry.productId === item.productId)
        ?.remaining ?? 0;
    const remaining = Math.max(
      0,
      Math.min(available, Math.round((item.quantity - received) * 100) / 100),
    );
    const discrete =
      /^(cái|chiếc|cai|chiec|bộ|bo|tấm|tam|hộp|hop|viên|vien)$/i.test(
        first?.unit?.trim() ?? "",
      );
    return {
      id: item.productId,
      name: first?.productName ?? `Sản phẩm ${item.productId}`,
      sku: first?.sku ?? "",
      unit: first?.unit ?? "",
      image: first?.product?.images?.find((image) => image.isPrimary)?.imageUrl ?? first?.product?.images?.[0]?.imageUrl,
      purchased,
      requested: item.quantity,
      received,
      remaining,
      step: discrete ? 1 : 0.01,
    };
  });
  const allReceived = !!detail.workflow?.goodsReceived;
  useEffect(() => {
    onBlockedChange(busy || !!pending);
  }, [busy, pending, onBlockedChange]);
  useEffect(() => () => onBlockedChange(false), [onBlockedChange]);
  useEffect(() => {
    if (!canReceive || allReceived) return;
    let cancelled = false;
    void getPublishedShowrooms()
      .then((items) => {
        if (!cancelled) setStores(items);
      })
      .catch(() => {
        if (!cancelled) setError("Không thể tải danh sách cửa hàng.");
      });
    return () => {
      cancelled = true;
    };
  }, [canReceive, allReceived]);

  const validQuantity = (value: string, max: number) =>
    /^\d+(?:\.\d{1,2})?$/.test(value) &&
    Number(value) >= 0 &&
    Number(value) <= max;
  const hasItems = rows.some((row) => Number(quantities[row.id] ?? "0") > 0);
  const validItems = rows.every((row) =>
    validQuantity(quantities[row.id] ?? "0", row.remaining),
  );
  const valid =
    hasItems &&
    validItems &&
    !!storeId &&
    !!condition &&
    (!receipt?.requiresStockVerification ||
      (verified && !!verificationNote.trim()));
  function changeQuantity(id: number, value: string) {
    setQuantities((current) => ({
      ...current,
      [id]: value.replace(/^0+(?=\d)/, ""),
    }));
  }
  function adjust(id: number, difference: number, max: number) {
    const next = Math.max(
      0,
      Math.min(
        max,
        Math.round(((Number(quantities[id]) || 0) + difference) * 100) / 100,
      ),
    );
    changeQuantity(id, String(next));
  }
  async function submit() {
    if (!canReceive || inFlight.current || (!pending && !valid)) return;
    const input = pending ?? {
      receiptKey: crypto.randomUUID(),
      ...(receipt?.requiresStockVerification
        ? {
            stockDeductionVerified: true,
            verificationNote: verificationNote.trim(),
          }
        : {}),
      items: rows
        .filter((row) => Number(quantities[row.id] ?? 0) > 0)
        .map((row) => ({
          productId: row.id,
          quantity: Number(quantities[row.id]),
          storeId,
          condition: condition as "SELLABLE" | "DAMAGED",
          note: note.trim(),
        })),
    };
    setPending(input);
    inFlight.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await receiveRequestItems(detail.id, input);
      setPending(null);
      setQuantities({});
      setNote("");
      setVerified(false);
      setVerificationNote("");
      setNotice("Đã xác nhận hàng thực nhận.");
      try {
        await onReceived(result);
      } catch {
        setError(
          "Đã nhận hàng, nhưng chưa cập nhật được danh sách. Hãy tải lại trang.",
        );
      }
    } catch (reason) {
      const definiteFailure =
        reason instanceof ApiError &&
        reason.status !== undefined &&
        reason.status >= 400 &&
        reason.status < 500;
      if (definiteFailure) setPending(null);
      setError(
        (reason instanceof Error
          ? reason.message
          : "Không thể xác nhận nhận hàng.") +
          (definiteFailure ? "" : " Hãy thử lại với cùng thông tin nhận hàng."),
      );
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return (
    <section className="request-work-card" aria-label="Xác nhận nhận hàng">
      <h3>
        <PackageIcon size={22} aria-hidden="true" /> Xác nhận nhận hàng
      </h3>
      <div className="request-work-card__products">
        {rows.map((row) => (
          <article className="request-receipt-item" key={row.id}>
            <div className="request-receipt-item__image">
              {row.image ? (
                <img src={row.image} alt="" />
              ) : (
                <PackageIcon size={24} aria-hidden="true" />
              )}
            </div>
            <div className="request-receipt-item__info">
              <strong>{row.name}</strong>
              <p>{row.sku}</p>
              <p>
                Đã mua: {row.purchased} {row.unit} · Yêu cầu trả:{" "}
                {row.requested} {row.unit} · Đã nhận: {row.received} {row.unit}
              </p>
            </div>
            {!allReceived && canReceive && (
              <div className="request-receipt-item__quantity">
                <span>Thực nhận</span>
                <div className="request-detail__stepper">
                  <button
                    type="button"
                    aria-label={`Giảm thực nhận ${row.name}`}
                    disabled={
                      busy || !!pending || Number(quantities[row.id] ?? 0) <= 0
                    }
                    onClick={() => adjust(row.id, -row.step, row.remaining)}
                  >
                    <MinusIcon size={16} />
                  </button>
                  <input
                    type="number"
                    aria-label={`Thực nhận ${row.name}`}
                    min="0"
                    max={row.remaining}
                    step="0.01"
                    value={quantities[row.id] ?? "0"}
                    disabled={busy || !!pending || row.remaining <= 0}
                    onChange={(e) =>
                      changeQuantity(row.id, e.currentTarget.value)
                    }
                  />
                  <button
                    type="button"
                    aria-label={`Tăng thực nhận ${row.name}`}
                    disabled={
                      busy ||
                      !!pending ||
                      Number(quantities[row.id] ?? 0) >= row.remaining
                    }
                    onClick={() => adjust(row.id, row.step, row.remaining)}
                  >
                    <PlusIcon size={16} />
                  </button>
                </div>
                <small>
                  Còn nhận: {row.remaining} {row.unit}
                </small>
              </div>
            )}
          </article>
        ))}
      </div>
      {allReceived ? (
        <p className="request-work-card__success" role="status">
          <CheckCircleIcon size={20} /> Đã nhận đủ sản phẩm của yêu cầu.
        </p>
      ) : !canReceive ? (
        <p>Bạn không có quyền xác nhận nhận hàng.</p>
      ) : (
        <>
          <div className="request-work-card__grid">
            <label>
              <span>Cửa hàng nhận lại</span>
              <AdminSelect
                menuClassName="request-receipt-select-menu"
                aria-label="Cửa hàng nhận lại"
                disabled={busy || !!pending}
                value={storeId}
                onChange={setStoreId}
                options={[
                  { value: "", label: "Chọn cửa hàng" },
                  ...stores.map((store) => ({
                    value: store.id,
                    label: store.name,
                  })),
                ]}
              />
            </label>
            <label>
              <span>Tình trạng sản phẩm</span>
              <AdminSelect
                menuClassName="request-receipt-select-menu"
                aria-label="Tình trạng sản phẩm"
                disabled={busy || !!pending}
                value={condition}
                onChange={(value) => setCondition(value as typeof condition)}
                options={[
                  { value: "", label: "Chọn tình trạng" },
                  { value: "SELLABLE", label: "Đủ điều kiện bán" },
                  { value: "DAMAGED", label: "Hư hỏng, không nhập tồn bán" },
                ]}
              />
            </label>
          </div>
          <label className="request-work-card__field">
            <span>Ghi chú nhận hàng</span>
            <textarea
              value={note}
              maxLength={500}
              disabled={busy || !!pending}
              placeholder="Nhập ghi chú nếu cần..."
              onChange={(event) => setNote(event.target.value)}
            />
          </label>
          {receipt?.requiresStockVerification && (
            <div className="request-work-card__verify">
              <label>
                <input
                  type="checkbox"
                  checked={verified}
                  disabled={busy || !!pending}
                  onChange={(event) => setVerified(event.target.checked)}
                />
                <span>
                  Đã kiểm tra số lượng này từng được trừ kho và chưa được cộng
                  lại.
                </span>
              </label>
              <label className="request-work-card__field">
                <span>Căn cứ kiểm tra</span>
                <input
                  value={verificationNote}
                  maxLength={500}
                  disabled={busy || !!pending}
                  onChange={(event) => setVerificationNote(event.target.value)}
                />
              </label>
            </div>
          )}
          <p className="request-detail__info">
            <InfoIcon size={19} /> Hệ thống kiểm tra số lượng và điều kiện hoàn
            tồn khi xác nhận nhận hàng.
          </p>
          <div className="request-work-card__actions">
            <button
              className="admin-button admin-button--primary"
              type="button"
              disabled={busy || (!pending && !valid)}
              onClick={() => void submit()}
            >
              {busy
                ? "Đang xác nhận…"
                : pending
                  ? "Thử lại nhận hàng"
                  : "Xác nhận nhận hàng"}
            </button>
          </div>
        </>
      )}
      {notice && (
        <p className="request-work-card__success" role="status">
          {notice}
        </p>
      )}
      {error && (
        <p className="order-requests__error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
