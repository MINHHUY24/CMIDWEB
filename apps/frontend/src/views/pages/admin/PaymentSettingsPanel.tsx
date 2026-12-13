import { useEffect, useState, type ReactNode } from 'react';
import {
  ArrowsClockwiseIcon, ArrowsLeftRightIcon, BankIcon, MoneyIcon,
  CheckIcon, CheckCircleIcon, CopyIcon, FloppyDiskIcon, InfoIcon,
  PlugsConnectedIcon, QrCodeIcon, ShieldCheckIcon, SpinnerGapIcon,
  TruckIcon, WarningCircleIcon,
} from '@phosphor-icons/react';
import { ApiError } from '../../../services/api';
import { getPaymentSettings, savePaymentSettings, checkPaymentConnection, type PaymentConfiguration, type PaymentSettingsStatus, type ReconciliationProvider } from '../../../services/payment-settings.service';
import './payment-settings.css';

const providerOptions = [
  { value: 'SEPAY', name: 'SePay', description: 'Đối soát chuyển khoản tự động', icon: ArrowsLeftRightIcon },
  { value: 'CASSO', name: 'Casso Flow', description: 'Đối soát tự động qua Casso', icon: ArrowsClockwiseIcon },
  { value: 'MANUAL', name: 'Xác nhận thủ công', description: 'Nhân viên đối chiếu và xác nhận thực thu', icon: MoneyIcon },
] as const;

function providerLabel(value: ReconciliationProvider) {
  return providerOptions.find(option => option.value === value)!.name;
}

function dateLabel(value: string | null | undefined) {
  return value ? new Date(value).toLocaleString('vi-VN') : 'Chưa ghi nhận';
}

function StatusItem({ label, children, tone }: { label: string; children: ReactNode; tone?: 'success' | 'muted' | 'warning' }) {
  return <div className="payment-settings__status-item"><dt>{label}</dt><dd className={tone ? `payment-settings__value--${tone}` : undefined}>{children}</dd></div>;
}

function PaymentSwitch({ label, title, description, checked, disabled, icon, onChange }: {
  label: string; title: string; description: string; checked: boolean; disabled: boolean; icon: ReactNode; onChange: (checked: boolean) => void;
}) {
  return <label className="payment-settings__method">
    <span className="payment-settings__method-icon" aria-hidden="true">{icon}</span>
    <span className="payment-settings__method-copy"><strong>{title}</strong><span>{description}</span></span>
    <span className="payment-settings__switch">
      <input type="checkbox" role="switch" aria-label={label} checked={checked} disabled={disabled} onChange={event => onChange(event.target.checked)} />
      <span className="payment-settings__switch-track" aria-hidden="true"><span /></span>
    </span>
  </label>;
}

export function PaymentSettingsPanel({ onToast }: { onToast: (message: string) => void }) {
  const [status, setStatus] = useState<PaymentSettingsStatus | null>(null);
  const [draft, setDraft] = useState<PaymentConfiguration | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<'saving' | 'checking' | null>(null);
  const [copiedUrl, setCopiedUrl] = useState('');
  const [loadVersion, setLoadVersion] = useState(0);
  useEffect(() => {
    const abort = new AbortController();
    void getPaymentSettings(abort.signal).then(value => {
      if (!abort.signal.aborted) { setStatus(value); setDraft(value.config); }
    }).catch((cause: unknown) => { if (!abort.signal.aborted) setError(cause instanceof ApiError && cause.status === 404 ? 'Backend đang chạy chưa có API cấu hình thanh toán. Cần cập nhật Backend sau khi kiểm tra schema Database.' : cause instanceof Error ? cause.message : 'Không tải được cấu hình thanh toán.'); });
    return () => abort.abort();
  }, [loadVersion]);
  useEffect(() => {
    if (!copiedUrl) return;
    const timeout = window.setTimeout(() => setCopiedUrl(''), 2500);
    return () => window.clearTimeout(timeout);
  }, [copiedUrl]);
  if (!status || !draft) return <div className="payment-settings payment-settings__loading"><p role={error ? 'alert' : 'status'}>{error || 'Đang tải cấu hình thanh toán…'}</p>{error && <button className="admin-button" type="button" onClick={() => { setError(''); setLoadVersion(value => value + 1); }}>Thử tải lại</button>}</div>;
  const provider = status.providers[draft.provider];
  const savedProvider = status.providers[status.config.provider];
  const webhookUrl = draft.provider !== 'MANUAL' && status.backendUrl ? `${status.backendUrl}/api/payments/${draft.provider.toLowerCase()}/webhook` : '';
  const check = status.lastConnectionCheck?.result;
  const selectedCheck = check?.provider === draft.provider ? check : null;
  const hasChanges = (Object.keys(draft) as Array<keyof PaymentConfiguration>).some(key => draft[key] !== status.config[key]);
  const isCopied = !!webhookUrl && copiedUrl === webhookUrl;
  const savedWebhookVerified = status.config.provider === 'SEPAY' ? !!status.currentKeyVerifiedAt : !!savedProvider.lastValidWebhookAt;
  function update<K extends keyof PaymentConfiguration>(key: K, value: PaymentConfiguration[K]) {
    setDraft(current => current ? { ...current, [key]: value } : current);
  }
  async function save() {
    if (!draft) return;
    setBusy('saving'); setError('');
    try { const saved = await savePaymentSettings(draft); setStatus(saved); setDraft(saved.config); onToast('Đã lưu cấu hình thanh toán và đối soát.'); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Không lưu được cấu hình.'); }
    finally { setBusy(null); }
  }
  async function testConnection() {
    if (!draft) return;
    setBusy('checking'); setError('');
    try {
      const result = await checkPaymentConnection(draft.provider);
      setStatus(await getPaymentSettings());
      onToast(result.message);
    }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Không kiểm tra được kết nối.'); }
    finally { setBusy(null); }
  }
  async function copyWebhook() {
    try { await navigator.clipboard.writeText(webhookUrl); setCopiedUrl(webhookUrl); onToast('Đã sao chép URL webhook.'); }
    catch { setError('Không sao chép được. Hãy chọn và sao chép URL trong ô phía trên.'); }
  }
  return <section className="payment-settings" aria-label="Thanh toán và đối soát" aria-busy={!!busy}>
    {error && <p role="alert" className="payment-settings__notice payment-settings__notice--error"><WarningCircleIcon size={20} aria-hidden="true" />{error}</p>}
    <div className="payment-settings__layout">
      <div className="payment-settings__main">
        <fieldset className="payment-settings__card payment-settings__providers" disabled={!!busy}>
          <legend className="sr-only">Nhà cung cấp đối soát cho đơn mới</legend>
          <h3>Nhà cung cấp đối soát</h3>
          <p className="payment-settings__description">Chọn nhà cung cấp áp dụng cho đơn hàng mới.</p>
          <div className="payment-settings__provider-list">
            {providerOptions.map(option => <label className="payment-settings__provider" key={option.value}>
              <input type="radio" name="payment-provider" value={option.value} aria-label={option.name} checked={draft.provider === option.value} onChange={() => update('provider', option.value)} />
              <span className={`payment-settings__provider-icon payment-settings__provider-icon--${option.value.toLowerCase()}`} aria-hidden="true"><option.icon size={25} /></span>
              <span className="payment-settings__provider-copy"><strong>{option.name}</strong><span>{option.description}</span></span>
              <span className="payment-settings__radio" aria-hidden="true" />
            </label>)}
          </div>
        </fieldset>

        <section className="payment-settings__card" aria-labelledby="payment-methods-heading">
          <h3 id="payment-methods-heading">Phương thức thanh toán</h3>
          <PaymentSwitch label="Bật chuyển khoản VietQR" title="Chuyển khoản VietQR" description="Thanh toán chuyển khoản qua mã QR ngân hàng" icon={<QrCodeIcon size={25} />} checked={draft.vietqrEnabled} disabled={!!busy} onChange={value => update('vietqrEnabled', value)} />
          <PaymentSwitch label="Bật thanh toán khi nhận hàng (COD)" title="Thanh toán COD" description="Thu tiền khi giao hàng thành công" icon={<TruckIcon size={25} />} checked={draft.codEnabled} disabled={!!busy} onChange={value => update('codEnabled', value)} />
          {draft.provider === 'SEPAY' && !status.currentKeyVerifiedAt && <p className="payment-settings__notice"><ShieldCheckIcon size={19} aria-hidden="true" />Cần xác minh Webhook bằng khóa hiện tại trước khi lưu cấu hình bật VietQR.</p>}
        </section>

        <section className="payment-settings__card" aria-labelledby="payment-bank-heading">
          <h3 id="payment-bank-heading"><BankIcon size={22} aria-hidden="true" />Thông tin tài khoản nhận tiền</h3>
          <div className="payment-settings__fields">
            <label className="admin-field"><span>Ngân hàng</span><input value={draft.bankName} disabled={!!busy} onChange={event => update('bankName', event.target.value)} /></label>
            <label className="admin-field"><span>Mã BIN ngân hàng</span><input value={draft.bankBin} disabled={!!busy} inputMode="numeric" onChange={event => update('bankBin', event.target.value)} /></label>
            <label className="admin-field"><span>Số tài khoản</span><input value={draft.accountNumber} disabled={!!busy} inputMode="numeric" onChange={event => update('accountNumber', event.target.value)} /></label>
            <label className="admin-field"><span>Chủ tài khoản</span><input value={draft.accountName} disabled={!!busy} onChange={event => update('accountName', event.target.value)} /></label>
            <label className="admin-field payment-settings__field-wide"><span>Tiền tố nội dung chuyển khoản</span><input readOnly value={draft.provider === 'SEPAY' ? 'SEVQR' : 'CMID'} /></label>
          </div>
        </section>

        <section className="payment-settings__card" aria-labelledby="payment-webhook-heading">
          <h3 id="payment-webhook-heading"><PlugsConnectedIcon size={22} aria-hidden="true" />Cấu hình Webhook</h3>
          <div className="payment-settings__url-field">
            <label htmlFor="payment-webhook-url">URL Webhook</label>
            <div className="payment-settings__url-control">
              <input id="payment-webhook-url" readOnly value={webhookUrl || 'Không sử dụng hoặc chưa cấu hình URL backend'} />
              <button type="button" className="payment-settings__copy" aria-label="Sao chép URL Webhook" title={isCopied ? 'Đã sao chép' : 'Sao chép URL Webhook'} disabled={!webhookUrl} onClick={() => void copyWebhook()}>
                {isCopied ? <CheckIcon size={20} aria-hidden="true" /> : <CopyIcon size={20} aria-hidden="true" />}
                <span className="payment-settings__tooltip" aria-hidden="true">{isCopied ? 'Đã sao chép' : 'Sao chép URL'}</span>
              </button>
            </div>
            <span className="payment-settings__copy-message" role="status">{isCopied ? 'Đã sao chép URL webhook.' : ''}</span>
          </div>
          {draft.provider === 'MANUAL' ? <p className="payment-settings__description">Xác nhận thủ công không sử dụng Webhook. Nhân viên cần đối chiếu giao dịch và xác nhận thực thu.</p> : <dl className="payment-settings__webhook-details">
            <StatusItem label="Webhook hợp lệ gần nhất">{dateLabel(provider.lastValidWebhookAt)}</StatusItem>
            <StatusItem label="Gửi thử từ Dashboard">{dateLabel(provider.lastProbeAt)}</StatusItem>
            {draft.provider === 'SEPAY' && <StatusItem label="Webhook đã xác minh khóa hiện tại" tone={status.currentKeyVerifiedAt ? 'success' : 'muted'}>{dateLabel(status.currentKeyVerifiedAt)}</StatusItem>}
            <StatusItem label="Thanh toán thực tế đã xác minh gần nhất">{dateLabel(provider.lastVerifiedPaymentAt)}</StatusItem>
          </dl>}
          <p className="payment-settings__hint"><InfoIcon size={17} aria-hidden="true" />Gửi thử thành công không đồng nghĩa đã thu tiền.</p>
        </section>

        <footer className="payment-settings__card payment-settings__actions">
          <div className="payment-settings__save-state" role="status">
            <strong className={hasChanges ? 'payment-settings__value--warning' : undefined}>{hasChanges ? 'Có thay đổi chưa lưu' : 'Cấu hình đã được lưu'}</strong>
            <p>Chỉ áp dụng cho đơn mới. Đơn đang chờ giữ nguyên thông tin thanh toán.</p>
          </div>
          <div className="payment-settings__buttons">
            <button className="admin-button" type="button" disabled={!!busy} onClick={() => void testConnection()}>
              {busy === 'checking' ? <SpinnerGapIcon className="payment-settings__spinner" size={18} aria-hidden="true" /> : <PlugsConnectedIcon size={18} aria-hidden="true" />}
              {busy === 'checking' ? 'Đang kiểm tra…' : 'Kiểm tra kết nối'}
            </button>
            <button className="admin-button admin-button--primary" type="button" disabled={!!busy} onClick={() => void save()}>
              {busy === 'saving' ? <SpinnerGapIcon className="payment-settings__spinner" size={18} aria-hidden="true" /> : <FloppyDiskIcon size={18} aria-hidden="true" />}
              {busy === 'saving' ? 'Đang lưu…' : 'Lưu cấu hình thanh toán'}
            </button>
          </div>
        </footer>
      </div>

      <aside className="payment-settings__aside" aria-label="Tổng quan thanh toán">
        <section className="payment-settings__card" aria-labelledby="payment-overview-heading">
          <h3 id="payment-overview-heading">Trạng thái thanh toán</h3>
          <p className="payment-settings__description">Cấu hình đã lưu{hasChanges ? ' · Chưa áp dụng thay đổi đang chỉnh sửa' : ''}</p>
          <dl aria-label="Cấu hình thanh toán đã lưu" className="payment-settings__status-list">
            <StatusItem label="Nhà cung cấp đang sử dụng">{providerLabel(status.config.provider)}</StatusItem>
            <StatusItem label="VietQR" tone={status.config.vietqrEnabled ? 'success' : 'muted'}>{status.config.vietqrEnabled ? 'Đang bật' : 'Đang tắt'}</StatusItem>
            <StatusItem label="COD" tone={status.config.codEnabled ? 'success' : 'muted'}>{status.config.codEnabled ? 'Đang bật' : 'Đang tắt'}</StatusItem>
            <StatusItem label="Xác thực Webhook" tone={savedWebhookVerified ? 'success' : 'muted'}>{status.config.provider === 'MANUAL' ? 'Không sử dụng' : savedWebhookVerified ? (status.config.provider === 'SEPAY' ? 'Đã xác minh khóa hiện tại' : 'Đã nhận Webhook hợp lệ') : 'Chưa xác minh'}</StatusItem>
            <StatusItem label="Webhook gần nhất">{dateLabel(savedProvider.lastValidWebhookAt)}</StatusItem>
          </dl>
        </section>

        <section className="payment-settings__card" aria-labelledby="payment-security-heading">
          <h3 id="payment-security-heading"><ShieldCheckIcon size={22} aria-hidden="true" />Bảo mật Webhook</h3>
          <p className="payment-settings__description">Theo lựa chọn {providerLabel(draft.provider)}</p>
          <dl className="payment-settings__status-list">
            <StatusItem label="Phương thức xác thực">{provider.authentication}</StatusItem>
            <StatusItem label="Secret Key tại Backend" tone={provider.secretConfigured === true ? 'success' : 'muted'}>{provider.secretConfigured === null ? 'Không sử dụng' : provider.secretConfigured ? 'Đã cấu hình' : 'Chưa cấu hình'}</StatusItem>
          </dl>
          <p className="payment-settings__hint">Secret Key được quản lý tại Backend và không hiển thị trên giao diện.</p>
        </section>

        <section className="payment-settings__card" aria-labelledby="payment-connection-heading">
          <h3 id="payment-connection-heading">Kiểm tra kết nối</h3>
          {selectedCheck ? <>
            <p className="payment-settings__description">{providerLabel(selectedCheck.provider)} · {dateLabel(status.lastConnectionCheck?.at)}</p>
            <dl className="payment-settings__status-list">
              <StatusItem label="Database" tone={selectedCheck.database ? 'success' : 'warning'}>{selectedCheck.database ? 'Kết nối được' : 'Chưa kết nối'}</StatusItem>
              <StatusItem label="Phản hồi HTTP">{selectedCheck.httpStatus === null ? 'Chưa nhận phản hồi' : `HTTP ${selectedCheck.httpStatus}`}</StatusItem>
              <StatusItem label="Callback nội bộ" tone={selectedCheck.callbackVerified ? 'success' : 'warning'}>{selectedCheck.callbackVerified ? 'Đã xác minh vòng gọi nội bộ' : 'Chưa xác minh'}</StatusItem>
            </dl>
            <p role="status" className={`payment-settings__notice${selectedCheck.callbackVerified ? ' payment-settings__notice--success' : ''}`}>
              {selectedCheck.callbackVerified ? <CheckCircleIcon size={19} aria-hidden="true" /> : <InfoIcon size={19} aria-hidden="true" />}{selectedCheck.message}
            </p>
          </> : <p className="payment-settings__empty">Chưa kiểm tra kết nối cho lựa chọn này.</p>}
          <p className="payment-settings__hint">Callback nội bộ, gửi thử từ Dashboard và xác minh thanh toán được ghi nhận riêng.</p>
        </section>
      </aside>
    </div>
  </section>;
}
