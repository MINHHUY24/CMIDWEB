import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import { createHmac, randomUUID } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service';
import { defaultBusinessContact } from '../site-settings/business-contact.defaults';
import {
  currentSepayKeyId,
  currentSepayReceipt,
  loadPaymentConfiguration,
  paymentConfigurationError,
  type PaymentConfiguration,
  type ReconciliationProvider,
} from './payment-configuration';
import type { UpdatePaymentConfigurationDto } from './dto/update-payment-configuration.dto';

export function backendPublicUrl() {
  const raw =
    process.env.BACKEND_PUBLIC_URL ||
    process.env.RENDER_EXTERNAL_URL ||
    (process.env.NODE_ENV !== 'production'
      ? `http://localhost:${process.env.PORT || 3000}`
      : '');
  try {
    const url = new URL(raw);
    if (
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      url.pathname !== '/' ||
      (url.protocol !== 'https:' &&
        !(
          process.env.NODE_ENV !== 'production' &&
          ['localhost', '127.0.0.1'].includes(url.hostname) &&
          url.protocol === 'http:'
        ))
    )
      return null;
    return url.origin;
  } catch {
    return null;
  }
}

@Injectable()
export class PaymentSettingsService {
  constructor(private readonly db: PrismaService) {}

  async publicMethods() {
    const config = await loadPaymentConfiguration(this.db);
    const error =
      paymentConfigurationError(config) ||
      (config.provider === 'SEPAY' && !(await currentSepayReceipt(this.db))
        ? 'Chưa xác minh callback bằng khóa hiện tại.'
        : null);
    return {
      bankTransferEnabled: config.vietqrEnabled && !error,
      codEnabled: config.codEnabled,
      bankTransferReason: !config.vietqrEnabled
        ? 'Chuyển khoản ngân hàng đang tạm tắt.'
        : error
          ? 'Chuyển khoản ngân hàng chưa sẵn sàng. Vui lòng chọn phương thức khác.'
          : null,
    };
  }

  async status() {
    const config = await loadPaymentConfiguration(this.db);
    const receipts = await this.db.$queryRaw<
      Array<{
        entityId: string | null;
        createdAt: Date;
        afterData: { source?: string; lastReceivedAt?: string };
      }>
    >`
      SELECT DISTINCT ON (entity_id = '0') entity_id AS "entityId", created_at AS "createdAt", after_data AS "afterData"
      FROM audit_logs WHERE action = 'sepay.webhook.received'
        AND COALESCE(after_data->>'source', 'EXTERNAL') <> 'SELF_CHECK'
      ORDER BY (entity_id = '0'), COALESCE((after_data->>'lastReceivedAt')::timestamptz, created_at) DESC
    `;
    const external = receipts.filter(
      (row) =>
        (row.afterData as { source?: string } | null)?.source !== 'SELF_CHECK',
    );
    external.sort(
      (a, b) =>
        new Date(b.afterData?.lastReceivedAt ?? b.createdAt).getTime() -
        new Date(a.afterData?.lastReceivedAt ?? a.createdAt).getTime(),
    );
    const verifiedCurrentKey = await currentSepayReceipt(this.db);
    const paid = await this.db.auditLog.findFirst({
      where: {
        action: 'sepay.webhook.received',
        afterData: { path: ['outcome'], equals: 'PAID' },
      },
      orderBy: { createdAt: 'desc' },
    });
    const check = await this.db.auditLog.findFirst({
      where: { action: 'payments.connection.checked' },
      orderBy: { createdAt: 'desc' },
    });
    const casso = await this.db.cassoWebhookEvent.findFirst({
      orderBy: { receivedAt: 'desc' },
    });
    const cassoPaid = await this.db.cassoWebhookEvent.findFirst({
      where: { outcome: 'PAID' },
      orderBy: { receivedAt: 'desc' },
    });
    const base = backendPublicUrl();
    return {
      config,
      backendUrl: base,
      providers: {
        SEPAY: {
          authentication: 'HMAC-SHA256',
          secretConfigured: !!process.env.SEPAY_WEBHOOK_SECRET?.trim(),
          lastValidWebhookAt:
            external[0]?.afterData?.lastReceivedAt ??
            external[0]?.createdAt ??
            null,
          lastProbeAt:
            external.find((row) => row.entityId === '0')?.afterData
              ?.lastReceivedAt ?? null,
          lastVerifiedPaymentAt:
            (paid?.afterData as { verifiedPaymentAt?: string } | null)
              ?.verifiedPaymentAt ??
            paid?.createdAt ??
            null,
        },
        CASSO: {
          authentication: 'HMAC-SHA512 (Casso V2)',
          secretConfigured: !!process.env.CASSO_WEBHOOK_SECRET?.trim(),
          lastValidWebhookAt: casso?.receivedAt ?? null,
          lastProbeAt: null,
          lastVerifiedPaymentAt: cassoPaid?.receivedAt ?? null,
        },
        MANUAL: {
          authentication: 'Nhân viên xác nhận thực thu',
          secretConfigured: null,
          lastValidWebhookAt: null,
          lastProbeAt: null,
          lastVerifiedPaymentAt: null,
        },
      },
      transferPrefix: config.provider === 'SEPAY' ? 'SEVQR' : 'CMID',
      webhookUrl:
        base && config.provider !== 'MANUAL'
          ? `${base}/api/payments/${config.provider.toLowerCase()}/webhook`
          : null,
      authentication:
        config.provider === 'SEPAY'
          ? 'HMAC-SHA256'
          : config.provider === 'CASSO'
            ? 'HMAC-SHA512 (Casso V2)'
            : 'Nhân viên xác nhận thực thu',
      secretConfigured:
        config.provider === 'MANUAL'
          ? null
          : !!process.env[config.provider + '_WEBHOOK_SECRET']?.trim(),
      lastValidWebhookAt:
        config.provider === 'SEPAY' ? (external[0]?.createdAt ?? null) : null,
      lastVerifiedPaymentAt:
        config.provider === 'SEPAY' ? (paid?.createdAt ?? null) : null,
      currentKeyVerifiedAt:
        (verifiedCurrentKey?.afterData as { lastReceivedAt?: string } | null)
          ?.lastReceivedAt ??
        verifiedCurrentKey?.createdAt ??
        null,
      lastConnectionCheck: check
        ? { at: check.createdAt, result: check.afterData }
        : null,
      ready:
        !paymentConfigurationError(config) &&
        (config.provider !== 'SEPAY' || !!verifiedCurrentKey),
      configurationError: paymentConfigurationError(config),
    };
  }

  async save(
    input: UpdatePaymentConfigurationDto,
    actor: { id: number; email: string },
  ) {
    const config: PaymentConfiguration = {
      ...input,
      bankName: input.bankName.trim(),
      accountName: input.accountName.trim(),
    };
    if (config.vietqrEnabled) {
      const error = paymentConfigurationError(config);
      if (error) throw new BadRequestException(error);
      if (
        config.provider === 'SEPAY' &&
        !(await this.status()).currentKeyVerifiedAt
      )
        throw new ConflictException(
          'Hãy gửi thử webhook SePay bằng khóa hiện tại trước khi bật chuyển khoản.',
        );
    }
    await this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM site_settings WHERE id = 1 FOR UPDATE`;
      const before = await loadPaymentConfiguration(tx);
      await tx.siteSetting.upsert({
        where: { id: 1 },
        update: { paymentConfig: config },
        create: { id: 1, ...defaultBusinessContact, paymentConfig: config },
      });
      await tx.auditLog.create({
        data: {
          actorId: actor.id,
          actorEmail: actor.email,
          action: 'payments.configuration.updated',
          module: 'payments',
          entityType: 'site_settings',
          entityId: '1',
          beforeData: before,
          afterData: config,
        },
      });
    });
    return this.status();
  }

  async check(
    provider: ReconciliationProvider,
    actor: { id: number; email: string },
  ) {
    await this.db.$queryRaw`SELECT 1`;
    const base = backendPublicUrl();
    let result: {
      provider: ReconciliationProvider;
      database: boolean;
      httpStatus: number | null;
      callbackVerified: boolean;
      message: string;
    };
    if (
      provider === 'SEPAY' &&
      base &&
      process.env.SEPAY_WEBHOOK_SECRET?.trim()
    ) {
      const nonce = randomUUID();
      const raw = JSON.stringify({
        id: 0,
        gateway: 'VietinBank',
        transactionDate: '2000-01-01 00:00:00',
        accountNumber: '0000000000',
        content: 'CMID connection check',
        transferType: 'in',
        transferAmount: 1,
        referenceCode: `CMID-CONNECTION-${nonce}`,
      });
      const timestamp = String(Math.floor(Date.now() / 1000));
      const signature =
        'sha256=' +
        createHmac('sha256', process.env.SEPAY_WEBHOOK_SECRET)
          .update(timestamp + '.' + raw)
          .digest('hex');
      try {
        const response = await fetch(base + '/api/payments/sepay/webhook', {
          method: 'POST',
          redirect: 'error',
          headers: {
            'Content-Type': 'application/json',
            'X-SePay-Timestamp': timestamp,
            'X-SePay-Signature': signature,
          },
          body: raw,
          signal: AbortSignal.timeout(8000),
        });
        const body = (await response.json().catch(() => null)) as {
          success?: boolean;
        } | null;
        const receipt = await this.db.auditLog.findFirst({
          where: {
            action: 'sepay.webhook.received',
            AND: [
              {
                afterData: {
                  path: ['payload', 'referenceCode'],
                  equals: `CMID-CONNECTION-${nonce}`,
                },
              },
              { afterData: { path: ['keyId'], equals: currentSepayKeyId() } },
              { afterData: { path: ['source'], equals: 'SELF_CHECK' } },
            ],
          },
        });
        result = {
          provider,
          database: true,
          httpStatus: response.status,
          callbackVerified:
            response.status === 200 && body?.success === true && !!receipt,
          message:
            'Kiểm tra vòng gọi callback nội bộ; không chứng minh ngân hàng đã liên kết hoặc đã có thanh toán thật.',
        };
      } catch {
        result = {
          provider,
          database: true,
          httpStatus: null,
          callbackVerified: false,
          message:
            'Không gọi được URL callback công khai trong thời gian cho phép.',
        };
      }
    } else if (
      provider === 'CASSO' &&
      base &&
      process.env.CASSO_WEBHOOK_SECRET?.trim()
    ) {
      const data = {
        id: 0,
        reference: 'MA_GIAO_DICH_THU_NGHIEM',
        amount: 1,
        description: 'CMID connection check',
        accountNumber: '0000000000',
        bankName: 'VietinBank',
        bankAbbreviation: 'ICB',
        transactionDateTime: '2000-01-01 00:00:00',
      };
      const payload = { error: 0, data };
      const raw = JSON.stringify(
        payload,
        ['error', 'data', ...Object.keys(data)].sort(),
      );
      const timestamp = String(Date.now());
      const signature = `t=${timestamp},v1=${createHmac(
        'sha512',
        process.env.CASSO_WEBHOOK_SECRET,
      )
        .update(timestamp + '.' + raw)
        .digest('hex')}`;
      try {
        const send = (header: string) =>
          fetch(base + '/api/payments/casso/webhook', {
            method: 'POST',
            redirect: 'error',
            headers: {
              'Content-Type': 'application/json',
              'X-Casso-Signature': header,
            },
            body: raw,
            signal: AbortSignal.timeout(8000),
          });
        const invalid = await send('invalid');
        await invalid.arrayBuffer();
        const response = await send(signature);
        const body = (await response.json().catch(() => null)) as {
          success?: boolean;
        } | null;
        result = {
          provider,
          database: true,
          httpStatus: response.status,
          callbackVerified:
            invalid.status === 401 &&
            response.status === 200 &&
            body?.success === true,
          message:
            'Đã thử callback Casso bằng chữ ký sai và chữ ký hợp lệ; không xác minh gói dịch vụ hoặc kết nối ngân hàng.',
        };
      } catch {
        result = {
          provider,
          database: true,
          httpStatus: null,
          callbackVerified: false,
          message: 'Không gọi được callback Casso trong thời gian cho phép.',
        };
      }
    } else
      result = {
        provider,
        database: true,
        httpStatus: null,
        callbackVerified: false,
        message:
          provider === 'MANUAL'
            ? 'Xác nhận thủ công không sử dụng webhook.'
            : 'Chưa kiểm tra được callback. Kiểm tra URL backend, khóa bí mật và dùng Gửi thử trên Dashboard nhà cung cấp.',
      };
    await this.db.auditLog.create({
      data: {
        actorId: actor.id,
        actorEmail: actor.email,
        action: 'payments.connection.checked',
        module: 'payments',
        afterData: result,
      },
    });
    return result;
  }
}
