import { ServiceUnavailableException } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import type { Prisma } from '../generated/prisma/client';
import { getConfiguredVietinBankRecipient, isCassoLive } from './casso.config';

export type ReconciliationProvider = 'SEPAY' | 'CASSO' | 'MANUAL';
export type PaymentConfiguration = {
  provider: ReconciliationProvider;
  vietqrEnabled: boolean;
  codEnabled: boolean;
  bankBin: string;
  bankName: string;
  accountNumber: string;
  accountName: string;
};

export function legacyPaymentConfiguration(): PaymentConfiguration {
  const bank = getConfiguredVietinBankRecipient();
  return {
    provider: 'CASSO',
    vietqrEnabled: isCassoLive(),
    codEnabled: true,
    bankBin: '970415',
    bankName: 'VietinBank',
    accountNumber: bank?.accountNumber ?? '',
    accountName: bank?.accountName ?? '',
  };
}

export async function loadPaymentConfiguration(
  db: Pick<Prisma.TransactionClient, 'siteSetting'>,
) {
  const row = await db.siteSetting.findUnique({
    where: { id: 1 },
    select: { paymentConfig: true },
  });
  if (!row?.paymentConfig) return legacyPaymentConfiguration();
  return row.paymentConfig as unknown as PaymentConfiguration;
}

export function paymentConfigurationError(
  config: PaymentConfiguration,
): string | null {
  if (!['SEPAY', 'CASSO', 'MANUAL'].includes(config.provider))
    return 'Nhà cung cấp không hợp lệ.';
  if (
    !/^\d{6}$/.test(config.bankBin) ||
    !config.bankName.trim() ||
    !/^\d{6,25}$/.test(config.accountNumber) ||
    !config.accountName.trim()
  )
    return 'Chưa cấu hình đầy đủ tài khoản ngân hàng.';
  if (config.provider === 'SEPAY' && !process.env.SEPAY_WEBHOOK_SECRET?.trim())
    return 'Chưa cấu hình khóa xác thực chuyển khoản.';
  if (
    config.provider === 'CASSO' &&
    (!isCassoLive() || !process.env.CASSO_WEBHOOK_SECRET?.trim())
  )
    return 'Đối soát chuyển khoản chưa được kích hoạt.';
  if (config.provider === 'CASSO' && config.bankBin !== '970415')
    return 'Đối soát hiện tại chỉ hỗ trợ VietinBank.';
  return null;
}

export function currentSepayKeyId() {
  return createHash('sha256')
    .update(process.env.SEPAY_WEBHOOK_SECRET ?? '')
    .digest('hex');
}

export async function currentSepayReceipt(
  db: Pick<Prisma.TransactionClient, 'auditLog'>,
) {
  if (!process.env.SEPAY_WEBHOOK_SECRET?.trim()) return null;
  return db.auditLog.findFirst({
    where: {
      action: 'sepay.webhook.received',
      AND: [
        { afterData: { path: ['keyId'], equals: currentSepayKeyId() } },
        { afterData: { path: ['source'], equals: 'EXTERNAL' } },
      ],
    },
    orderBy: { createdAt: 'desc' },
  });
}

export function assertPaymentMethod(
  config: PaymentConfiguration,
  method: 'BANK_TRANSFER' | 'COD',
) {
  if (method === 'COD') {
    if (!config.codEnabled)
      throw new ServiceUnavailableException(
        'Thanh toán khi nhận hàng đang tạm tắt.',
      );
    return;
  }
  if (!config.vietqrEnabled)
    throw new ServiceUnavailableException(
      'Chuyển khoản ngân hàng đang tạm tắt.',
    );
  const error = paymentConfigurationError(config);
  if (error) throw new ServiceUnavailableException(error);
}

export function paymentCode(provider: ReconciliationProvider) {
  return `${provider === 'SEPAY' ? 'SEVQR' : 'CMID'}${randomBytes(9).toString('hex').toUpperCase()}`;
}

export function bankQrUrl(
  bankBin: string,
  account: string,
  accountName: string,
  amount: number,
  code: string,
) {
  return `https://img.vietqr.io/image/${bankBin}-${account}-qr_only.svg?${new URLSearchParams({ amount: String(amount), addInfo: code, accountName })}`;
}

export function readPaymentSnapshot(response: string | null | undefined) {
  try {
    const value = JSON.parse(response ?? '{}') as {
      cmidPaymentV1?: PaymentConfiguration;
    };
    return value.cmidPaymentV1;
  } catch {
    return undefined;
  }
}
