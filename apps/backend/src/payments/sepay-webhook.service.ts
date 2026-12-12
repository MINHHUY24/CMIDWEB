import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service';

function readSepayPayload(body: unknown) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new BadRequestException('Dữ liệu SePay không hợp lệ.');
  }
  const value = body as Record<string, unknown>;
  if (
    typeof value.id !== 'number' ||
    !Number.isSafeInteger(value.id) ||
    value.id < 0 ||
    typeof value.gateway !== 'string' ||
    !value.gateway.trim() ||
    typeof value.transactionDate !== 'string' ||
    !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(value.transactionDate) ||
    typeof value.accountNumber !== 'string' ||
    !value.accountNumber.trim() ||
    typeof value.transferType !== 'string' ||
    !['in', 'out'].includes(value.transferType) ||
    typeof value.content !== 'string' ||
    typeof value.transferAmount !== 'number' ||
    !Number.isSafeInteger(value.transferAmount) ||
    value.transferAmount <= 0 ||
    (value.code != null && typeof value.code !== 'string') ||
    (value.subAccount != null && typeof value.subAccount !== 'string') ||
    (value.description != null && typeof value.description !== 'string') ||
    (value.referenceCode != null && typeof value.referenceCode !== 'string')
  ) {
    throw new BadRequestException('Giao dịch SePay không hợp lệ.');
  }
  // Keep a stable representation across re-signing, key order and whitespace.
  return {
    id: value.id,
    gateway: value.gateway,
    transactionDate: value.transactionDate,
    accountNumber: value.accountNumber,
    subAccount: value.subAccount ?? '',
    code: value.code ?? null,
    content: value.content,
    transferType: value.transferType,
    transferAmount: value.transferAmount,
    description: value.description ?? '',
    referenceCode: value.referenceCode ?? '',
  };
}

@Injectable()
export class SepayWebhookService {
  private readonly logger = new Logger(SepayWebhookService.name);

  constructor(private readonly prisma: PrismaService) {}

  async receive(body: unknown) {
    const payload = readSepayPayload(body);
    const fingerprint = createHash('sha256')
      .update(JSON.stringify(payload))
      .digest('hex');
    // Use the existing audit PK for atomic deduplication, with a separate
    // namespace from Casso. No schema change and no payment/stock mutation.
    // Dashboard probes can reuse mock IDs, so isolate ID 0 by payload hash.
    const id = `sepay:webhook:${payload.id === 0 ? 'probe:' + fingerprint : payload.id}`;
    try {
      const result = await this.prisma.auditLog.createMany({
        data: {
          id,
          action: 'sepay.webhook.received',
          module: 'payments',
          entityType: 'sepay-webhook',
          entityId: String(payload.id),
          afterData: {
            outcome: 'RECEIVED_PENDING_RECONCILIATION',
            fingerprint,
            payload,
          },
        },
        skipDuplicates: true,
      });
      if (!result.count) {
        const existing = await this.prisma.auditLog.findUnique({
          where: { id },
        });
        const data = existing?.afterData;
        if (
          existing?.action !== 'sepay.webhook.received' ||
          !data ||
          typeof data !== 'object' ||
          Array.isArray(data) ||
          data.fingerprint !== fingerprint
        ) {
          throw new ConflictException(
            'ID giao dịch SePay có dữ liệu khác lần nhận trước.',
          );
        }
      }
      this.logger.log(
        `SePay webhook ${payload.id}: ${result.count ? 'stored' : 'duplicate'}; pending reconciliation`,
      );
    } catch (error) {
      if (error instanceof ConflictException) throw error;
      // Never acknowledge an event that was not durably stored. Do not log
      // credentials, signatures, bank details or the raw database exception.
      this.logger.error(`Unable to persist SePay webhook ${payload.id}`);
      throw new ServiceUnavailableException(
        'Chưa lưu được webhook SePay. Vui lòng gửi lại.',
      );
    }
  }
}
