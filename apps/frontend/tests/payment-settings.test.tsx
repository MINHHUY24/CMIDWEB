import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { PaymentSettingsPanel } from '../src/views/pages/admin/PaymentSettingsPanel';
import type { PaymentSettingsStatus } from '../src/services/payment-settings.service';
import { ApiError } from '../src/services/api';

const api = vi.hoisted(() => ({ get: vi.fn(), save: vi.fn(), check: vi.fn() }));
vi.mock('../src/services/payment-settings.service', () => ({ getPaymentSettings: api.get, savePaymentSettings: api.save, checkPaymentConnection: api.check }));
afterEach(() => { cleanup(); vi.resetAllMocks(); });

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
  await screen.findByLabelText('Nhà cung cấp đối soát cho đơn mới');
  expect(api.get).toHaveBeenCalledTimes(2);
  expect(screen.queryByRole('alert')).toBeNull();
});

it('saves only public configuration and reloads the persisted provider, account and independent toggles', async () => {
  let persisted = initial();
  api.get.mockImplementation(() => Promise.resolve(persisted));
  api.save.mockImplementation(config => { persisted = { ...persisted, config }; return Promise.resolve(persisted); });
  const view = render(<PaymentSettingsPanel onToast={vi.fn()} />);
  await screen.findByLabelText('Nhà cung cấp đối soát cho đơn mới');
  fireEvent.change(screen.getByLabelText('Nhà cung cấp đối soát cho đơn mới'), { target: { value: 'SEPAY' } });
  fireEvent.click(screen.getByLabelText('Bật chuyển khoản VietQR'));
  fireEvent.click(screen.getByLabelText('Bật thanh toán khi nhận hàng (COD)'));
  fireEvent.change(screen.getByLabelText('Số tài khoản'), { target: { value: '001111111111' } });
  expect((screen.getByLabelText('URL Webhook') as HTMLInputElement).value).toBe('https://api.example.test/api/payments/sepay/webhook');
  expect((screen.getByLabelText('Tiền tố nội dung chuyển khoản') as HTMLInputElement).value).toBe('SEVQR');
  fireEvent.click(screen.getByRole('button', { name: 'Lưu cấu hình thanh toán' }));
  await waitFor(() => expect(api.save).toHaveBeenCalledOnce());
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
  await screen.findByText(/HTTP 401; callback chưa xác minh/);
  expect(api.check).toHaveBeenCalledWith('SEPAY');
  expect(screen.queryByText(/HTTP 200/)).toBeNull();
  expect(screen.getAllByText('Chưa ghi nhận').length).toBeGreaterThan(0);
});
