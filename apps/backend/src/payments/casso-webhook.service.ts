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
import { reconcileBankTransfer } from './bank-reconciliation';
import {
  findCassoPaymentCode,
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
    return reconcileBankTransfer(tx, {
      provider: 'CASSO', id: String(event.id), amount: event.amount, paymentCode,
      accountNumber: event.accountNumber, bankNames: [event.bankName, event.bankAbbreviation],
      transactionDate: event.transactionDateTime, reference: event.reference, incoming: event.amount > 0,
    });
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
