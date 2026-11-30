import { useEffect, useState, type FormEvent } from "react";
import {
  getCassoReviewEvents,
  reviewCassoEvent,
  type CassoReviewEvent,
} from "../../../services/order.service";
import { formatCurrency } from "../../utils/formatCurrency";

const descriptions: Record<string, string> = {
  TEST_MODE_IGNORED: "Đã xác thực nhưng bị bỏ qua do chế độ test",
  UNDERPAID: "Chuyển thiếu",
  OVERPAID: "Chuyển thừa",
  INVALID_PAYMENT_CODE: "Sai nội dung",
  ORDER_NOT_FOUND: "Không tìm thấy đơn",
  EXPIRED: "Đến sau hạn",
  CANCELLED: "Đơn đã hủy",
  RESERVATION_UNAVAILABLE: "Đơn đã mất giữ hàng",
  ORDER_NOT_PAYABLE: "Đơn không còn chờ thanh toán",
  WRONG_RECIPIENT: "Sai tài khoản nhận",
};

export function CassoReviewPanel({ canReview }: { canReview: boolean }) {
  const [events, setEvents] = useState<CassoReviewEvent[]>([]);
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [processing, setProcessing] = useState<string>();
  useEffect(() => {
    const abort = new AbortController();
    void getCassoReviewEvents(abort.signal)
      .then((rows) => {
        if (!abort.signal.aborted) {
          setEvents(rows);
          setError("");
        }
      })
      .catch((reason) => {
        if (!abort.signal.aborted)
          setError(
            reason instanceof Error
              ? reason.message
              : "Không tải được giao dịch Casso.",
          );
      });
    return () => abort.abort();
  }, [refresh]);

  async function markReviewed(event: FormEvent<HTMLFormElement>, id: string) {
    event.preventDefault();
    if (processing) return;
    const note = String(
      new FormData(event.currentTarget).get("note") ?? "",
    ).trim();
    if (!note) return;
    setProcessing(id);
    try {
      const reviewed = await reviewCassoEvent(id, note);
      setEvents((rows) =>
        rows.map((row) => (row.transactionId === id ? reviewed : row)),
      );
      setError("");
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : "Không lưu được ghi chú.",
      );
    } finally {
      setProcessing(undefined);
    }
  }

  return (
    <section className="admin-panel" aria-label="Đối soát Casso">
      <h3>Giao dịch Casso cần đối soát</h3>
      <button
        className="admin-button"
        type="button"
        onClick={() => setRefresh((value) => value + 1)}
      >
        Tải lại
      </button>
      {error ? (
        <p role="alert" className="admin-form-error">
          {error}
        </p>
      ) : null}
      {!events.length && !error ? <p>Chưa có giao dịch cần đối soát.</p> : null}
      {events.length ? (
        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead>
              <tr>
                <th>Giao dịch / thời gian</th>
                <th>Đơn / mã chuyển khoản</th>
                <th>Số tiền</th>
                <th>Kết quả</th>
                <th>Đối soát</th>
              </tr>
            </thead>
            <tbody>
              {events.map((row) => (
                <tr key={row.transactionId}>
                  <td>
                    {row.transactionId}
                    <small>
                      {new Date(row.receivedAt).toLocaleString("vi-VN")}
                    </small>
                  </td>
                  <td>
                    {row.orderId ?? "—"}
                    <small>{row.paymentCode ?? "—"}</small>
                  </td>
                  <td>{formatCurrency(row.amount, "vi")}</td>
                  <td>{descriptions[row.outcome] ?? row.outcome}</td>
                  <td>
                    {row.reviewedAt ? (
                      <>
                        <strong>Đã đối soát</strong>
                        <small>{row.reviewNote}</small>
                      </>
                    ) : canReview ? (
                      <form
                        onSubmit={(e) =>
                          void markReviewed(e, row.transactionId)
                        }
                      >
                        <input
                          name="note"
                          aria-label={`Ghi chú giao dịch ${row.transactionId}`}
                          maxLength={500}
                          required
                        />
                        <button type="submit" disabled={!!processing}>
                          Ghi nhận
                        </button>
                      </form>
                    ) : (
                      "Chưa đối soát"
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </section>
  );
}
