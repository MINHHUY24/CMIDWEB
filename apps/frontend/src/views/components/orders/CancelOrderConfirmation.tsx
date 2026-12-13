import { useEffect, useRef, useState } from "react";
import { AdminModalPortal } from "../../pages/admin/ThanhPhanCoBanQuanTri";
import { trapRequestFocus } from "./dialog-focus";
import "./order-requests.css";
export function CancelOrderConfirmation({
  busy,
  error,
  onClose,
  onConfirm,
}: {
  busy: boolean;
  error: string;
  onClose: () => void;
  onConfirm: (reason: string) => void;
}) {
  const [reason, setReason] = useState(""),
    close = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    close.current?.focus();
    return () => {
      document.body.style.overflow = overflow;
      previous?.focus();
    };
  }, []);
  return (
    <AdminModalPortal>
      <div
        className="admin-dialog-backdrop order-requests-backdrop"
        onMouseDown={() => {
          if (!busy) onClose();
        }}
      >
        <section
          className="admin-dialog order-requests-dialog"
          role="dialog"
          aria-modal="true"
          aria-labelledby="checkout-cancel-title"
          onMouseDown={(e) => e.stopPropagation()}
          onKeyDown={(e) => {
            trapRequestFocus(e);
            if (e.key === "Escape" && !busy) onClose();
          }}
        >
          <header>
            <h2 id="checkout-cancel-title">Xác nhận hủy đơn hàng</h2>
            <button
              type="button"
              ref={close}
              disabled={busy}
              onClick={onClose}
              aria-label="Đóng xác nhận hủy"
            >
              ×
            </button>
          </header>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (reason.trim()) onConfirm(reason.trim());
            }}
          >
            <div className="order-requests-dialog__body">
              <p>
                Đơn chưa thanh toán sẽ được hủy và giải phóng giữ hàng nếu vẫn
                đủ điều kiện.
              </p>
              <label>
                Lý do hủy đơn
                <textarea
                  required
                  maxLength={500}
                  value={reason}
                  disabled={busy}
                  onChange={(e) => setReason(e.target.value)}
                />
              </label>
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
                onClick={onClose}
              >
                Giữ lại đơn
              </button>
              <button
                type="submit"
                className="admin-button admin-button--primary"
                disabled={busy || !reason.trim()}
              >
                {busy ? "Đang hủy…" : "Xác nhận hủy đơn"}
              </button>
            </footer>
          </form>
        </section>
      </div>
    </AdminModalPortal>
  );
}
