import { useEffect, useState } from 'react';
import { ApiError } from '../../../services/api';
import { getPaymentSettings, savePaymentSettings, checkPaymentConnection, type PaymentConfiguration, type PaymentSettingsStatus, type ReconciliationProvider } from '../../../services/payment-settings.service';

function dateLabel(value: string | null | undefined) {
  return value ? new Date(value).toLocaleString('vi-VN') : 'Chưa ghi nhận';
}

export function PaymentSettingsPanel({ onToast }: { onToast: (message: string) => void }) {
  const [status, setStatus] = useState<PaymentSettingsStatus | null>(null);
  const [draft, setDraft] = useState<PaymentConfiguration | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [loadVersion, setLoadVersion] = useState(0);
  useEffect(() => {
    const abort = new AbortController();
    void getPaymentSettings(abort.signal).then(value => {
      if (!abort.signal.aborted) { setStatus(value); setDraft(value.config); }
    }).catch((cause: unknown) => { if (!abort.signal.aborted) setError(cause instanceof ApiError && cause.status === 404 ? 'Backend đang chạy chưa có API cấu hình thanh toán. Cần cập nhật Backend sau khi kiểm tra schema Database.' : cause instanceof Error ? cause.message : 'Không tải được cấu hình thanh toán.'); });
    return () => abort.abort();
  }, [loadVersion]);
  if (!status || !draft) return <div><p role={error ? 'alert' : 'status'}>{error || 'Đang tải cấu hình thanh toán…'}</p>{error && <button className="admin-button" type="button" onClick={() => { setError(''); setLoadVersion(value => value + 1); }}>Thử tải lại</button>}</div>;
  const provider = status.providers[draft.provider];
  const webhookUrl = draft.provider !== 'MANUAL' && status.backendUrl ? `${status.backendUrl}/api/payments/${draft.provider.toLowerCase()}/webhook` : '';
  const check = status.lastConnectionCheck?.result;
  function update<K extends keyof PaymentConfiguration>(key: K, value: PaymentConfiguration[K]) {
    setDraft(current => current ? { ...current, [key]: value } : current);
  }
  async function save() {
    if (!draft) return;
    setBusy(true); setError('');
    try { const saved = await savePaymentSettings(draft); setStatus(saved); setDraft(saved.config); onToast('Đã lưu cấu hình thanh toán và đối soát.'); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Không lưu được cấu hình.'); }
    finally { setBusy(false); }
  }
  async function testConnection() {
    if (!draft) return;
    setBusy(true); setError('');
    try { await checkPaymentConnection(draft.provider); setStatus(await getPaymentSettings()); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Không kiểm tra được kết nối.'); }
    finally { setBusy(false); }
  }
  return <section aria-label="Thanh toán và đối soát">
    {error && <p role="alert" className="admin-form-error">{error}</p>}
    <div className="admin-settings-form">
      <label className="admin-field"><span>Nhà cung cấp đối soát cho đơn mới</span><select value={draft.provider} disabled={busy} onChange={event => update('provider', event.target.value as ReconciliationProvider)}>
        <option value="SEPAY">SePay</option><option value="CASSO">Casso</option><option value="MANUAL">Xác nhận thủ công</option>
      </select></label>
      <label><input type="checkbox" checked={draft.vietqrEnabled} disabled={busy} onChange={event => update('vietqrEnabled', event.target.checked)} /> Bật chuyển khoản VietQR</label>
      <label><input type="checkbox" checked={draft.codEnabled} disabled={busy} onChange={event => update('codEnabled', event.target.checked)} /> Bật thanh toán khi nhận hàng (COD)</label>
      <div className="admin-form-grid admin-form-grid--two">
        <label className="admin-field"><span>Mã BIN ngân hàng</span><input value={draft.bankBin} disabled={busy} inputMode="numeric" onChange={event => update('bankBin', event.target.value)} /></label>
        <label className="admin-field"><span>Ngân hàng</span><input value={draft.bankName} disabled={busy} onChange={event => update('bankName', event.target.value)} /></label>
        <label className="admin-field"><span>Số tài khoản</span><input value={draft.accountNumber} disabled={busy} inputMode="numeric" onChange={event => update('accountNumber', event.target.value)} /></label>
        <label className="admin-field"><span>Chủ tài khoản</span><input value={draft.accountName} disabled={busy} onChange={event => update('accountName', event.target.value)} /></label>
      </div>
      <label className="admin-field"><span>Tiền tố nội dung chuyển khoản</span><input readOnly value={draft.provider === 'SEPAY' ? 'SEVQR' : 'CMID'} /></label>
      <label className="admin-field"><span>URL Webhook</span><input readOnly value={webhookUrl || 'Không sử dụng hoặc chưa cấu hình URL backend'} /></label>
      {webhookUrl && <button className="admin-button" type="button" onClick={() => { void (async () => { try { await navigator.clipboard.writeText(webhookUrl); onToast('Đã sao chép URL webhook.'); } catch { setError('Không sao chép được. Hãy chọn và sao chép URL trong ô phía trên.'); } })(); }}>Sao chép URL</button>}
      <dl>
        <dt>Phương thức xác thực</dt><dd>{provider.authentication}</dd>
        <dt>Secret Key tại Backend</dt><dd>{provider.secretConfigured === null ? 'Không sử dụng' : provider.secretConfigured ? 'Đã cấu hình' : 'Chưa cấu hình'}</dd>
        <dt>Webhook hợp lệ gần nhất</dt><dd>{dateLabel(provider.lastValidWebhookAt)}</dd>
        <dt>Gửi thử từ Dashboard</dt><dd>{dateLabel(provider.lastProbeAt)}</dd>
        {draft.provider === 'SEPAY' && <><dt>Webhook đã xác minh khóa hiện tại</dt><dd>{dateLabel(status.currentKeyVerifiedAt)}</dd></>}
        <dt>Thanh toán thực tế đã xác minh gần nhất</dt><dd>{dateLabel(provider.lastVerifiedPaymentAt)}</dd>
      </dl>
      {check?.provider === draft.provider ? <p role="status">Kiểm tra lúc {dateLabel(status.lastConnectionCheck?.at)}: Database {check.database ? 'kết nối được' : 'chưa kết nối'}; HTTP {check.httpStatus ?? 'chưa nhận phản hồi'}; callback {check.callbackVerified ? 'đã xác minh vòng gọi nội bộ' : 'chưa xác minh'}. {check.message}</p> : <p>Chưa kiểm tra kết nối cho lựa chọn này.</p>}
      <p>Thay đổi chỉ áp dụng cho đơn mới. Đơn đang chờ giữ nguyên mã chuyển khoản và tài khoản nhận tiền. Gửi thử thành công không đồng nghĩa đã thu tiền.</p>
      <div className="admin-settings-section-actions">
        <button className="admin-button" type="button" disabled={busy} onClick={() => void testConnection()}>Kiểm tra kết nối</button>
        <button className="admin-button admin-button--primary" type="button" disabled={busy} onClick={() => void save()}>Lưu cấu hình thanh toán</button>
      </div>
    </div>
  </section>;
}
