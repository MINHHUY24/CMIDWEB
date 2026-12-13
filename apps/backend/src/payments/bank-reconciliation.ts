import { ConflictException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { Prisma } from '../generated/prisma/client';
import {
  consumeLocalReservation,
  lockOrderAndReservation,
} from '../warehouse/local-inventory';
import { readPaymentSnapshot } from './payment-configuration';

export type BankEvent = {
  provider: 'CASSO' | 'SEPAY';
  id: string;
  amount: number;
  paymentCode?: string;
  accountNumber: string;
  bankNames: string[];
  transactionDate: string;
  reference?: string;
  incoming: boolean;
};
export type BankResult = { outcome: string; orderId?: string };

export function parseBankTime(value: string) {
  if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(value)) return null;
  const local = value.replace(' ', 'T');
  const wall = new Date(local + 'Z');
  if (
    !Number.isFinite(wall.getTime()) ||
    wall.toISOString().slice(0, 19) !== local
  )
    return null;
  return new Date(local + '+07:00');
}

function normalizedBank(value: string) {
  return value.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export async function reconcileBankTransfer(
  tx: Prisma.TransactionClient,
  event: BankEvent,
): Promise<BankResult> {
  if (!event.incoming || event.amount <= 0) return { outcome: 'NOT_INCOMING' };
  if (!event.paymentCode) return { outcome: 'INVALID_PAYMENT_CODE' };
  const intent = await tx.paymentTransaction.findUnique({
    where: { providerRequestId: event.paymentCode, provider: event.provider },
    select: { orderId: true },
  });
  if (!intent) return { outcome: 'ORDER_NOT_FOUND' };
  await lockOrderAndReservation(tx, intent.orderId);
  const payment = await tx.paymentTransaction.findUnique({
    where: { providerRequestId: event.paymentCode, provider: event.provider },
    include: {
      order: { include: { warehouseReservation: true, items: true } },
    },
  });
  if (!payment) return { outcome: 'ORDER_NOT_FOUND' };
  const { order, orderId } = payment;
  const snapshot = readPaymentSnapshot(payment.providerResponse);
  const bankBin = snapshot?.bankBin ?? '970415';
  const bankNames =
    bankBin === '970415'
      ? ['VIETINBANK', 'ICB', 'CTG', 'VTI', '970415']
      : [normalizedBank(snapshot?.bankName ?? ''), bankBin];
  if (
    event.accountNumber !== payment.recipientAccount ||
    !event.bankNames.some((bank) => bankNames.includes(normalizedBank(bank)))
  )
    return { outcome: 'WRONG_RECIPIENT', orderId };
  if (order.legacyPaymentReviewRequired)
    return { outcome: 'LEGACY_REVIEW_REQUIRED', orderId };
  if (order.status === 'CANCELLED') return { outcome: 'CANCELLED', orderId };
  const now = Date.now();
  const deadline = Math.min(
    payment.expiresAt?.getTime() ?? Infinity,
    order.paymentExpiresAt?.getTime() ?? Infinity,
  );
  if (!Number.isFinite(deadline) || deadline <= now)
    return { outcome: 'EXPIRED', orderId };
  if (
    order.paymentMethod !== 'BANK_TRANSFER' ||
    order.status !== 'PENDING_PAYMENT' ||
    order.paymentStatus !== 'PENDING' ||
    payment.status !== 'PENDING'
  )
    return { outcome: 'ORDER_NOT_PAYABLE', orderId };
  const transferredAt = parseBankTime(event.transactionDate);
  const earliest =
    event.provider === 'CASSO' && event.transactionDate.endsWith(':00')
      ? Math.floor(order.createdAt.getTime() / 60_000) * 60_000
      : Math.floor(order.createdAt.getTime() / 1000) * 1000;
  if (
    !transferredAt ||
    transferredAt.getTime() < earliest ||
    transferredAt.getTime() > now + 30_000
  )
    return { outcome: 'INVALID_TRANSACTION_TIME', orderId };
  if (transferredAt.getTime() >= deadline)
    return { outcome: 'EXPIRED', orderId };
  const hold = order.warehouseReservation;
  if (
    hold?.status !== 'RESERVED' ||
    (hold.expiresAt && hold.expiresAt.getTime() <= now)
  )
    return { outcome: 'RESERVATION_UNAVAILABLE', orderId };
  if (hold.source !== 'LOCAL')
    return { outcome: 'REMOTE_CONFIRMATION_REQUIRED', orderId };
  if (!payment.amount.equals(order.total))
    return { outcome: 'PAYMENT_AMOUNT_CHANGED', orderId };
  if (event.amount !== Number(order.total))
    return {
      outcome: event.amount < Number(order.total) ? 'UNDERPAID' : 'OVERPAID',
      orderId,
    };

  const reference = event.reference?.trim().toUpperCase();
  if (!reference && snapshot)
    return { outcome: 'BANK_REFERENCE_REQUIRED', orderId };
  if (reference && bankBin === '970415') {
    // Preserve the protection for Casso payments settled before bank claims
    // existed. Never backfill or rewrite those historical records.
    const priorEvents = await tx.cassoWebhookEvent.findMany({
      where: {
        reference: { equals: reference, mode: 'insensitive' },
        outcome: 'PAID',
      },
      select: { transactionId: true },
    });
    if (
      priorEvents.length &&
      (await tx.paymentTransaction.findFirst({
        where: {
          provider: 'CASSO',
          providerTransactionId: {
            in: priorEvents.map((row) => row.transactionId),
          },
          recipientAccount: event.accountNumber,
          status: { in: ['PAID', 'PARTIALLY_REFUNDED', 'REFUNDED'] },
        },
      }))
    )
      return { outcome: 'BANK_TRANSACTION_ALREADY_USED', orderId };
  }

  // One existing inventory operation for both providers. Roll back every stock
  // write if this operation reports a conflict, while retaining review evidence.
  await tx.$executeRaw`SAVEPOINT bank_inventory`;
  try {
    if (reference) {
      const key = createHash('sha256')
        .update(`${bankBin}|${event.accountNumber}|${reference}`)
        .digest('hex');
      const claim = await tx.auditLog.createMany({
        data: {
          id: `bank-transfer:${key}`,
          action: 'bank.transfer.claimed',
          module: 'payments',
          entityType: 'order',
          entityId: orderId,
          afterData: {
            provider: event.provider,
            transactionId: event.id,
            amount: event.amount,
          },
        },
        skipDuplicates: true,
      });
      if (!claim.count) {
        await tx.$executeRaw`RELEASE SAVEPOINT bank_inventory`;
        return { outcome: 'BANK_TRANSACTION_ALREADY_USED', orderId };
      }
    }
    await consumeLocalReservation(tx, orderId, order.items);
  } catch (error) {
    await tx.$executeRaw`ROLLBACK TO SAVEPOINT bank_inventory`;
    await tx.$executeRaw`RELEASE SAVEPOINT bank_inventory`;
    if (error instanceof ConflictException)
      return { outcome: 'INVENTORY_UNAVAILABLE', orderId };
    throw error;
  }
  await tx.$executeRaw`RELEASE SAVEPOINT bank_inventory`;
  await tx.order.update({
    where: { id: orderId },
    data: { paymentStatus: 'PAID', status: 'PENDING_CONFIRMATION' },
  });
  await tx.paymentTransaction.update({
    where: { id: payment.id },
    data: {
      status: 'PAID',
      providerTransactionId:
        event.provider === 'SEPAY' ? `SEPAY:${event.id}` : event.id,
    },
  });
  await tx.orderStatusHistory.create({
    data: {
      orderId,
      fromStatus: 'PENDING_PAYMENT',
      toStatus: 'PENDING_CONFIRMATION',
      actor: event.provider,
      note: 'Đã xác minh giao dịch ngân hàng và xác nhận thanh toán.',
    },
  });
  return { outcome: 'PAID', orderId };
}

export async function hasVerifiedBankPayment(
  tx: Prisma.TransactionClient,
  orderId: string,
  total: Prisma.Decimal,
) {
  const payments = await tx.paymentTransaction.findMany({
    where: { orderId, status: { in: ['PAID', 'PARTIALLY_REFUNDED'] } },
  });
  for (const payment of payments) {
    if (!payment.amount.equals(total)) continue;
    if (payment.provider === 'CASSO' && payment.providerTransactionId) {
      if (
        await tx.cassoWebhookEvent.findFirst({
          where: {
            transactionId: payment.providerTransactionId,
            orderId,
            outcome: 'PAID',
            amount: total,
          },
        })
      )
        return true;
    }
    if (
      payment.provider === 'SEPAY' &&
      payment.providerTransactionId?.startsWith('SEPAY:')
    ) {
      const receipt = await tx.auditLog.findUnique({
        where: {
          id: `sepay:webhook:${payment.providerTransactionId.slice(6)}`,
        },
      });
      const data = receipt?.afterData as {
        outcome?: string;
        orderId?: string;
        payload?: { transferAmount?: number };
      } | null;
      if (
        data?.outcome === 'PAID' &&
        data.orderId === orderId &&
        data.payload?.transferAmount === Number(total)
      )
        return true;
    }
    if (
      payment.provider === 'MANUAL' &&
      (await tx.auditLog.findFirst({
        where: {
          action: 'payment.manual.verified',
          entityId: orderId,
          afterData: { path: ['amount'], equals: Number(total) },
        },
      }))
    )
      return true;
  }
  return false;
}
