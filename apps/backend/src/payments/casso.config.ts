import { ServiceUnavailableException } from '@nestjs/common';
import { randomBytes } from 'node:crypto';

export function isCassoLive() {
  return process.env.CASSO_WEBHOOK_MODE?.trim() === 'live';
}

export function getConfiguredVietinBankRecipient() {
  const accountNumber = process.env.CASSO_VIETINBANK_ACCOUNT_NUMBER?.trim();
  const accountName = process.env.CASSO_VIETINBANK_ACCOUNT_NAME?.trim();
  if (!accountNumber || !/^\d{6,19}$/.test(accountNumber) || !accountName) {
    return undefined;
  }
  return { accountNumber, accountName, bankName: 'VietinBank' };
}

export function getCassoRecipient() {
  const recipient = getConfiguredVietinBankRecipient();
  if (!process.env.CASSO_WEBHOOK_SECRET?.trim() || !recipient) {
    throw new ServiceUnavailableException(
      'Chuyển khoản tự động chưa được cấu hình đầy đủ.',
    );
  }
  return recipient;
}

export function createCassoPaymentCode() {
  return `CMID${randomBytes(9).toString('hex').toUpperCase()}`;
}

export function findCassoPaymentCode(description: string) {
  if (/(?<![A-Z0-9])SEVQR[A-F0-9]{18}(?![A-Z0-9])/i.test(description))
    return undefined;
  const matches = new Set(
    description
      .toUpperCase()
      .match(/(?<![A-Z0-9])CMID[A-F0-9]{18,32}(?![A-Z0-9])/g),
  );
  return matches.size === 1 ? [...matches][0] : undefined;
}

export function createVietinBankQrUrl(
  recipient: ReturnType<typeof getCassoRecipient>,
  amount: number,
  code: string,
) {
  const params = new URLSearchParams({
    amount: String(amount),
    addInfo: code,
    accountName: recipient.accountName,
  });
  return `https://img.vietqr.io/image/970415-${recipient.accountNumber}-qr_only.svg?${params}`;
}
