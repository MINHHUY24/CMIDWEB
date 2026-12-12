import {
  BadRequestException,
  ConflictException,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { consumeLocalReservation, lockOrderAndReservation } from '../warehouse/local-inventory';
import {
  findCassoPaymentCode,
  getCassoRecipient,
  isCassoLive,
} from './casso.config';

@Injectable()
export class CassoWebhookService {
  constructor(private readonly prisma: PrismaService) {}

  listExceptions() {
    return this.prisma.cassoWebhookEvent.findMany({
      where: { outcome: { not: 'PAID' } },
      select: cassoReviewSelection,
      orderBy: [
        { reviewedAt: { sort: 'asc', nulls: 'first' } },
        { receivedAt: 'desc' },
      ],
      take: 200,
    });
  }

  reviewException(
    id: string,
    note: string,
    actor: { id: number; email: string },
  ) {
    return this.prisma.$transaction(async (tx) => {
      const result = await tx.cassoWebhookEvent.updateMany({
        where: {
          transactionId: id,
          outcome: { not: 'PAID' },
          reviewedAt: null,
        },
        data: { reviewedAt: new Date(), reviewNote: note },
      });
      if (!result.count)
        throw new ConflictException(
          'Giao dịch không tồn tại hoặc đã được đối soát.',
        );
      await tx.auditLog.create({
        data: {
          actorId: actor.id,
          actorEmail: actor.email,
          action: 'casso.event.review',
          module: 'payments',
          entityType: 'casso-event',
          entityId: id,
          afterData: { reviewed: true },
        },
      });
      return tx.cassoWebhookEvent.findUniqueOrThrow({
        where: { transactionId: id },
        select: cassoReviewSelection,
      });
    });
  }

  async receive(signature: string | undefined, body: unknown) {
    const secret = process.env.CASSO_WEBHOOK_SECRET?.trim();
    if (!secret) {
      throw new ServiceUnavailableException(
        'Casso Webhook chưa được cấu hình.',
      );
    }
    if (!verifyCassoSignature(signature, body, secret)) {
      throw new UnauthorizedException('Chữ ký Casso không hợp lệ.');
    }

    const event = readCassoEvent(body);
    if (
      event.id === 0 ||
      event.reference?.toUpperCase() === 'MA_GIAO_DICH_THU_NGHIEM' ||
      /^giao dich thu nghiem\b/i.test(
        event.description.normalize('NFD').replace(/\p{M}/gu, '').trim(),
      )
    ) {
      return;
    }
    const transactionId = String(event.id);
    const paymentCode = findCassoPaymentCode(event.description);
    if (!isCassoLive()) {
      await this.prisma.cassoWebhookEvent.createMany({
        data: {
          transactionId,
          reference: event.reference,
          amount: event.amount,
          paymentCode,
          outcome: 'TEST_MODE_IGNORED',
        },
        skipDuplicates: true,
      });
      return;
    }
    getCassoRecipient();
    await this.prisma.$transaction(
      async (tx) => {
        const inserted = await tx.cassoWebhookEvent.createMany({
          data: {
            transactionId,
            reference: event.reference,
            amount: event.amount,
            paymentCode,
            outcome: 'RECEIVED',
          },
          skipDuplicates: true,
        });
        if (inserted.count === 0) return;

        const result = await this.reconcile(tx, event, paymentCode);
        await tx.cassoWebhookEvent.update({
          where: { transactionId },
          data: result,
        });
      },
      { maxWait: 1_000, timeout: 3_000 },
    );
  }

  private async reconcile(
    tx: Prisma.TransactionClient,
    event: ReturnType<typeof readCassoEvent>,
    paymentCode: string | undefined,
  ): Promise<{ outcome: string; orderId?: string }> {
    if (event.amount <= 0) return { outcome: 'NOT_INCOMING' };
    if (!paymentCode) return { outcome: 'INVALID_PAYMENT_CODE' };
    const intent = await tx.paymentTransaction.findUnique({
      where: { providerRequestId: paymentCode, provider: 'CASSO' },
      select: { orderId: true },
    });
    if (!intent) return { outcome: 'ORDER_NOT_FOUND' };
    await lockOrderAndReservation(tx, intent.orderId);
    const payment = await tx.paymentTransaction.findUnique({
      where: { providerRequestId: paymentCode, provider: 'CASSO' },
      include: { order: { include: { warehouseReservation: true, items: true } } },
    });
    if (!payment) return { outcome: 'ORDER_NOT_FOUND' };

    const { order, orderId } = payment;
    const bank = [event.bankName, event.bankAbbreviation].map((name) =>
      name.toUpperCase().replace(/\s/g, ''),
    );
    if (
      event.accountNumber !== payment.recipientAccount ||
      !bank.some((name) =>
        ['VIETINBANK', 'ICB', 'CTG', 'VTI', '970415'].includes(name),
      )
    ) {
      return { outcome: 'WRONG_RECIPIENT', orderId };
    }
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
    ) {
      return { outcome: 'ORDER_NOT_PAYABLE', orderId };
    }

    const transferredAt = parseVietinBankTime(event.transactionDateTime);
    // Some VietinBank events report only the minute, with seconds set to 00.
    const orderCreatedAt = order.createdAt.getTime();
    const earliestTransfer = event.transactionDateTime.endsWith(':00')
      ? Math.floor(orderCreatedAt / 60_000) * 60_000
      : Math.floor(orderCreatedAt / 1_000) * 1_000;
    if (
      !transferredAt ||
      transferredAt.getTime() < earliestTransfer ||
      transferredAt.getTime() > now + 30_000
    ) {
      return { outcome: 'INVALID_TRANSACTION_TIME', orderId };
    }
    if (transferredAt.getTime() >= deadline) {
      return { outcome: 'EXPIRED', orderId };
    }
    const reservation = order.warehouseReservation;
    if (
      reservation?.status !== 'RESERVED' ||
      (reservation.expiresAt && reservation.expiresAt.getTime() <= now)
    ) {
      return { outcome: 'RESERVATION_UNAVAILABLE', orderId };
    }
    if (reservation.source !== 'LOCAL') {
      return { outcome: 'REMOTE_CONFIRMATION_REQUIRED', orderId };
    }
    const expectedAmount = Number(order.total);
    if (!payment.amount.equals(order.total)) {
      return { outcome: 'PAYMENT_AMOUNT_CHANGED', orderId };
    }
    if (event.amount !== expectedAmount) {
      return {
        outcome: event.amount < expectedAmount ? 'UNDERPAID' : 'OVERPAID',
        orderId,
      };
    }

    try {
      await consumeLocalReservation(tx, orderId, order.items);
    } catch (error) {
      if (error instanceof ConflictException) return { outcome: 'INVENTORY_UNAVAILABLE', orderId };
      throw error;
    }

    await tx.order.update({
      where: { id: orderId },
      data: { paymentStatus: 'PAID', status: 'PENDING_CONFIRMATION' },
    });
    await tx.paymentTransaction.update({
      where: { id: payment.id },
      data: { status: 'PAID', providerTransactionId: String(event.id) },
    });
    await tx.orderStatusHistory.create({
      data: {
        orderId,
        fromStatus: 'PENDING_PAYMENT',
        toStatus: 'PENDING_CONFIRMATION',
        actor: 'CASSO',
        note: 'Đã đối chiếu giao dịch VietinBank qua Casso Flow.',
      },
    });
    return { outcome: 'PAID', orderId };
  }
}

const cassoReviewSelection = {
  transactionId: true,
  amount: true,
  paymentCode: true,
  orderId: true,
  outcome: true,
  receivedAt: true,
  reviewedAt: true,
  reviewNote: true,
} as const;

function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function sortKeys(value: unknown): unknown {
  if (value === null || typeof value !== 'object') return value;
  const object = value as Record<string, unknown>;
  return Object.fromEntries(
    Object.keys(object)
      .sort()
      .map((key) => [key, sortKeys(object[key])]),
  );
}

export function verifyCassoSignature(
  header: string | undefined,
  body: unknown,
  secret: string,
) {
  if (typeof header !== 'string' || !isObject(body)) return false;
  const signature = /^t=([1-9]\d{0,15}),\s*v1=([a-f0-9]{128})$/.exec(header);
  if (!signature || !Number.isSafeInteger(Number(signature[1]))) return false;
  // Casso signs the canonical JSON for the entire envelope. Keep signed
  // retries replayable, using Casso's transaction ID for deduplication.
  const message = `${signature[1]}.${JSON.stringify(sortKeys(body))}`;
  const expected = createHmac('sha512', secret).update(message).digest();
  return timingSafeEqual(expected, Buffer.from(signature[2], 'hex'));
}

function readCassoEvent(body: unknown) {
  if (!isObject(body) || body.error !== 0 || !isObject(body.data)) {
    throw new BadRequestException('Dữ liệu Casso Webhook V2 không hợp lệ.');
  }
  const {
    id,
    reference,
    amount,
    description,
    accountNumber,
    bankName,
    bankAbbreviation,
    transactionDateTime,
  } = body.data;
  if (
    typeof id !== 'number' ||
    !Number.isSafeInteger(id) ||
    id < 0 ||
    typeof amount !== 'number' ||
    !Number.isSafeInteger(amount) ||
    typeof description !== 'string' ||
    typeof accountNumber !== 'string' ||
    typeof transactionDateTime !== 'string'
  ) {
    throw new BadRequestException('Giao dịch Casso Webhook V2 không hợp lệ.');
  }
  return {
    id,
    amount,
    description,
    accountNumber: accountNumber.trim(),
    bankName: typeof bankName === 'string' ? bankName : '',
    bankAbbreviation:
      typeof bankAbbreviation === 'string' ? bankAbbreviation : '',
    reference:
      typeof reference === 'string'
        ? reference.trim().slice(0, 200)
        : undefined,
    transactionDateTime,
  };
}

function parseVietinBankTime(value: string) {
  if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(value)) return null;
  const local = value.replace(' ', 'T');
  const utcWallTime = new Date(`${local}Z`);
  if (
    !Number.isFinite(utcWallTime.getTime()) ||
    utcWallTime.toISOString().slice(0, 19) !== local
  ) {
    return null;
  }
  return new Date(`${local}+07:00`);
}
