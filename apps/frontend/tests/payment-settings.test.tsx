import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { PaymentSettingsPanel } from '../src/views/pages/admin/PaymentSettingsPanel';
import type { PaymentSettingsStatus } from '../src/services/payment-settings.service';
import { ApiError } from '../src/services/api';

const api = vi.hoisted(() => ({ get: vi.fn(), save: vi.fn(), check: vi.fn() }));
vi.mock('../src/services/payment-settings.service', () => ({ getPaymentSettings: api.get, savePaymentSettings: api.save, checkPaymentConnection: api.check }));
afterEach(() => { cleanup(); vi.resetAllMocks(); vi.unstubAllGlobals(); });

function initial(): PaymentSettingsStatus {
  return { config: { provider: 'CASSO', vietqrEnabled: false, codEnabled: true, bankBin: '970415', bankName: 'VietinBank', accountNumber: '001234567890', accountName: 'TEST ACCOUNT' }, backendUrl: 'https://api.example.test', providers: {
    SEPAY: { authentication: 'HMAC-SHA256', secretConfigured: true, lastValidWebhookAt: '2026-12-12T12:00:00Z', lastProbeAt: '2026-12-12T12:00:00Z', lastVerifiedPaymentAt: null },
    CASSO: { authentication: 'HMAC-SHA512', secretConfigured: false, lastValidWebhookAt: null, lastProbeAt: null, lastVerifiedPaymentAt: null },
    MANUAL: { authentication: 'Nhân viên xác nhận thực thu', secretConfigured: null, lastValidWebhookAt: null, lastProbeAt: null, lastVerifiedPaymentAt: null },
  }, lastConnectionCheck: null, currentKeyVerifiedAt: '2026-12-12T12:00:00Z' };
}

it('explains an old backend route and retries the actual API after it becomes available', async () => {
  api.get.mockRejectedValueOnce(new ApiError('Cannot GET /api/site-settings/payments', 404)).mockResolvedValue(initial());
  render(<PaymentSettingsPanel onToast={vi.fn()} />);
  await screen.findByText(/Backend đang chạy chưa có API cấu hình thanh toán/);
  fireEvent.click(screen.getByRole('button', { name: 'Thử tải lại' }));
  await screen.findByRole('group', { name: 'Nhà cung cấp đối soát cho đơn mới' });
  expect(api.get).toHaveBeenCalledTimes(2);
  expect(screen.queryByRole('alert')).toBeNull();
});

it('saves only public configuration and reloads the persisted provider, account and independent toggles', async () => {
  let persisted = initial();
  api.get.mockImplementation(() => Promise.resolve(persisted));
  api.save.mockImplementation(config => { persisted = { ...persisted, config }; return Promise.resolve(persisted); });
  const view = render(<PaymentSettingsPanel onToast={vi.fn()} />);
  await screen.findByRole('radio', { name: 'SePay' });
  expect(screen.getAllByRole('radio')).toHaveLength(3);
  expect((screen.getByRole('switch', { name: 'Bật chuyển khoản VietQR' }) as HTMLInputElement).checked).toBe(false);
  fireEvent.click(screen.getByRole('radio', { name: 'SePay' }));
  fireEvent.click(screen.getByLabelText('Bật chuyển khoản VietQR'));
  fireEvent.click(screen.getByLabelText('Bật thanh toán khi nhận hàng (COD)'));
  fireEvent.change(screen.getByLabelText('Số tài khoản'), { target: { value: '001111111111' } });
  expect(api.save).not.toHaveBeenCalled();
  expect(screen.getByText('Có thay đổi chưa lưu')).toBeTruthy();
  expect(within(screen.getByRole('complementary', { name: 'Tổng quan thanh toán' })).getByText('Casso Flow')).toBeTruthy();
  expect((screen.getByLabelText('URL Webhook') as HTMLInputElement).value).toBe('https://api.example.test/api/payments/sepay/webhook');
  expect((screen.getByLabelText('Tiền tố nội dung chuyển khoản') as HTMLInputElement).value).toBe('SEVQR');
  fireEvent.click(screen.getByRole('button', { name: 'Lưu cấu hình thanh toán' }));
  await waitFor(() => expect(api.save).toHaveBeenCalledOnce());
  await screen.findByText('Cấu hình đã được lưu');
  expect(api.save.mock.calls[0][0]).toEqual({ ...initial().config, provider: 'SEPAY', vietqrEnabled: true, codEnabled: false, accountNumber: '001111111111' });
  view.unmount(); render(<PaymentSettingsPanel onToast={vi.fn()} />);
  await waitFor(() => expect((screen.getByLabelText('Số tài khoản') as HTMLInputElement).value).toBe('001111111111'));
  expect((screen.getByLabelText('Bật chuyển khoản VietQR') as HTMLInputElement).checked).toBe(true);
  expect((screen.getByLabelText('Bật thanh toán khi nhận hàng (COD)') as HTMLInputElement).checked).toBe(false);
  expect(screen.queryByText('200')).toBeNull();
});

it('shows actual failed callback status without fabricating a successful connection or verified payment', async () => {
  const persisted = initial(); persisted.config.provider = 'SEPAY';
  api.get.mockImplementation(() => Promise.resolve(persisted));
  api.check.mockImplementation(() => {
    const result = { provider: 'SEPAY' as const, database: true, httpStatus: 401, callbackVerified: false, message: 'Khóa không khớp.' };
    persisted.lastConnectionCheck = { at: '2026-12-12T13:00:00Z', result };
    return Promise.resolve(result);
  });
  render(<PaymentSettingsPanel onToast={vi.fn()} />);
  await screen.findByRole('button', { name: 'Kiểm tra kết nối' });
  fireEvent.click(screen.getByRole('button', { name: 'Kiểm tra kết nối' }));
  await screen.findByText('HTTP 401');
  expect(screen.getByText('Khóa không khớp.')).toBeTruthy();
  expect(screen.getByText('Callback nội bộ').nextElementSibling?.textContent).toBe('Chưa xác minh');
  expect(screen.getByText('Webhook đã xác minh khóa hiện tại').nextElementSibling?.textContent).not.toBe('Chưa ghi nhận');
  expect(screen.getByText('Gửi thử từ Dashboard').nextElementSibling?.textContent).not.toBe('Chưa ghi nhận');
  expect(screen.getByText('Thanh toán thực tế đã xác minh gần nhất').nextElementSibling?.textContent).toBe('Chưa ghi nhận');
  expect(api.check).toHaveBeenCalledWith('SEPAY');
  expect(screen.queryByText(/HTTP 200/)).toBeNull();
  expect(screen.getAllByText('Chưa ghi nhận').length).toBeGreaterThan(0);
});

it('copies the readonly webhook URL with confirmation without saving configuration', async () => {
  api.get.mockResolvedValue(initial());
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal('navigator', { clipboard: { writeText } });
  const onToast = vi.fn();
  render(<PaymentSettingsPanel onToast={onToast} />);
  const button = await screen.findByRole('button', { name: 'Sao chép URL Webhook' });
  expect((screen.getByLabelText('URL Webhook') as HTMLInputElement).readOnly).toBe(true);
  fireEvent.click(button);
  await waitFor(() => expect(button.title).toBe('Đã sao chép'));
  expect(writeText).toHaveBeenCalledWith('https://api.example.test/api/payments/casso/webhook');
  expect(onToast).toHaveBeenCalledWith('Đã sao chép URL webhook.');
  expect(api.save).not.toHaveBeenCalled();
});

it('reports clipboard failure and keeps the URL available for manual copying', async () => {
  api.get.mockResolvedValue(initial());
  vi.stubGlobal('navigator', { clipboard: { writeText: vi.fn().mockRejectedValue(new Error('Denied')) } });
  render(<PaymentSettingsPanel onToast={vi.fn()} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Sao chép URL Webhook' }));
  expect((await screen.findByRole('alert')).textContent).toContain('Không sao chép được');
  expect((screen.getByLabelText('URL Webhook') as HTMLInputElement).value).toContain('/casso/webhook');
});

it('selects manual confirmation without fabricating webhook or exposing secret inputs', async () => {
  api.get.mockResolvedValue(initial());
  render(<PaymentSettingsPanel onToast={vi.fn()} />);
  fireEvent.click(await screen.findByRole('radio', { name: 'Xác nhận thủ công' }));
  expect((screen.getByRole('button', { name: 'Sao chép URL Webhook' }) as HTMLButtonElement).disabled).toBe(true);
  expect(screen.getByText(/Xác nhận thủ công không sử dụng Webhook/)).toBeTruthy();
  expect(screen.queryByLabelText(/Secret/)).toBeNull();
  expect(api.save).not.toHaveBeenCalled();
});

it('keeps Backend security validation and leaves the persisted VietQR status unchanged after rejection', async () => {
  const status = initial(); status.config.provider = 'SEPAY'; status.currentKeyVerifiedAt = null;
  api.get.mockResolvedValue(status);
  api.save.mockRejectedValue(new ApiError('Hãy gửi thử webhook SePay bằng khóa hiện tại trước khi bật chuyển khoản.', 409));
  render(<PaymentSettingsPanel onToast={vi.fn()} />);
  await screen.findByRole('switch', { name: 'Bật chuyển khoản VietQR' });
  expect((screen.getByRole('switch', { name: 'Bật chuyển khoản VietQR' }) as HTMLInputElement).checked).toBe(false);
  fireEvent.click(screen.getByRole('switch', { name: 'Bật chuyển khoản VietQR' }));
  fireEvent.click(screen.getByRole('button', { name: 'Lưu cấu hình thanh toán' }));
  expect((await screen.findByRole('alert')).textContent).toContain('Hãy gửi thử webhook SePay');
  expect(screen.getByText('VietQR').nextElementSibling?.textContent).toBe('Đang tắt');
  expect(screen.getByText('Có thay đổi chưa lưu')).toBeTruthy();
});

it('locks controls during connection checks and preserves unsaved draft after status refresh', async () => {
  api.get.mockResolvedValue(initial());
  let finish!: (value: unknown) => void;
  api.check.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  render(<PaymentSettingsPanel onToast={vi.fn()} />);
  fireEvent.click(await screen.findByRole('radio', { name: 'SePay' }));
  fireEvent.change(screen.getByLabelText('Chủ tài khoản'), { target: { value: 'UNSAVED NAME' } });
  fireEvent.click(screen.getByRole('button', { name: 'Kiểm tra kết nối' }));
  expect((screen.getByRole('button', { name: 'Đang kiểm tra…' }) as HTMLButtonElement).disabled).toBe(true);
  expect((screen.getByRole('button', { name: 'Lưu cấu hình thanh toán' }) as HTMLButtonElement).disabled).toBe(true);
  expect((screen.getByRole('switch', { name: 'Bật chuyển khoản VietQR' }) as HTMLInputElement).disabled).toBe(true);
  finish({ provider: 'SEPAY', database: true, httpStatus: 200, callbackVerified: true, message: 'Đã kiểm tra callback.' });
  await waitFor(() => expect((screen.getByRole('button', { name: 'Kiểm tra kết nối' }) as HTMLButtonElement).disabled).toBe(false));
  expect((screen.getByLabelText('Chủ tài khoản') as HTMLInputElement).value).toBe('UNSAVED NAME');
  expect((screen.getByRole('radio', { name: 'SePay' }) as HTMLInputElement).checked).toBe(true);
  expect(screen.getByText('Có thay đổi chưa lưu')).toBeTruthy();
  expect(api.save).not.toHaveBeenCalled();
});

it('shows save loading and only marks draft saved after the API responds', async () => {
  const status = initial(); api.get.mockResolvedValue(status);
  let finish!: (value: PaymentSettingsStatus) => void;
  api.save.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  const onToast = vi.fn();
  render(<PaymentSettingsPanel onToast={onToast} />);
  fireEvent.click(await screen.findByRole('radio', { name: 'SePay' }));
  fireEvent.click(screen.getByRole('button', { name: 'Lưu cấu hình thanh toán' }));
  expect((screen.getByRole('button', { name: 'Đang lưu…' }) as HTMLButtonElement).disabled).toBe(true);
  expect(screen.getByText('Có thay đổi chưa lưu')).toBeTruthy();
  expect(onToast).not.toHaveBeenCalled();
  finish({ ...status, config: { ...status.config, provider: 'SEPAY' } });
  await screen.findByText('Cấu hình đã được lưu');
  expect(onToast).toHaveBeenCalledWith('Đã lưu cấu hình thanh toán và đối soát.');
});
