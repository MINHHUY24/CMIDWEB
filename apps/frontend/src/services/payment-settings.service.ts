import { apiFetch } from './api';

export type ReconciliationProvider = 'SEPAY' | 'CASSO' | 'MANUAL';
export type PaymentConfiguration = {
  provider: ReconciliationProvider; vietqrEnabled: boolean; codEnabled: boolean;
  bankBin: string; bankName: string; accountNumber: string; accountName: string;
};
export type PaymentMethods = { bankTransferEnabled: boolean; codEnabled: boolean; bankTransferReason: string | null };
export type ConnectionResult = { provider: ReconciliationProvider; database: boolean; httpStatus: number | null; callbackVerified: boolean; message: string };
export type PaymentSettingsStatus = {
  config: PaymentConfiguration; backendUrl: string | null;
  providers: Record<ReconciliationProvider, { authentication: string; secretConfigured: boolean | null; lastValidWebhookAt: string | null; lastVerifiedPaymentAt: string | null; lastProbeAt: string | null }>;
  lastConnectionCheck: { at: string; result: ConnectionResult } | null;
  currentKeyVerifiedAt: string | null;
};
export function getPaymentMethods(signal?: AbortSignal) {
  return apiFetch<PaymentMethods>('/site-settings/payments/methods', { skipAuth: true, cache: 'no-store', signal });
}
export function getPaymentSettings(signal?: AbortSignal) {
  return apiFetch<PaymentSettingsStatus>('/site-settings/payments', { authScope: 'admin', cache: 'no-store', signal });
}
export function savePaymentSettings(config: PaymentConfiguration) {
  return apiFetch<PaymentSettingsStatus>('/site-settings/payments', { authScope: 'admin', method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(config) });
}
export function checkPaymentConnection(provider: ReconciliationProvider) {
  return apiFetch<ConnectionResult>('/site-settings/payments/check', { authScope: 'admin', method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ provider }) });
}
