import { type INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { createHmac, randomBytes, randomInt, randomUUID } from 'node:crypto';
import request from 'supertest';
import type { App } from 'supertest/types';
import { createApiApp } from '../src/main';
import { PrismaService } from '../src/prisma/prisma.service';
import * as cassoConfig from '../src/payments/casso.config';

const testUrl = process.env.CASSO_TEST_DATABASE_URL;
const suite = testUrl ? describe : describe.skip;
const path = '/api/payments/casso/webhook';
const recipient = '001234567890';
const webhookKey = randomBytes(32).toString('hex');
const jwtKey = randomBytes(32).toString('hex');

suite('Casso Webhook V2 over HTTP and PostgreSQL', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let server: App;
  let customerToken: string;
  let adminToken: string;
  let otherToken: string;
  let productId: number;
  const storeId = `casso-store-${randomUUID()}`;
  const orderIds: string[] = [];
  const userIds: number[] = [];
  const eventIds: string[] = [];
  const originalEnv = { ...process.env };
  let simulateCasso: jest.SpiedFunction<typeof cassoConfig.isCassoLive>;

  it('exposes limited metrics only to an authorized admin on a real local database', async () => {
    const http = request(server);
    await http.get('/api/admin/metrics').expect(401);
    await http.get('/api/admin/metrics').set('Authorization', `Bearer ${customerToken}`).expect(403);
    const response = await http.get('/api/admin/metrics').set('Authorization', `Bearer ${adminToken}`).expect(200);
    expect(response.headers['x-request-id']).toMatch(/^[a-f\d-]+$/);
    expect(response.body.database).toMatchObject({ total: expect.any(Number), idle: expect.any(Number), waiting: expect.any(Number) });
    expect(response.body.database.queries.count).toBeGreaterThan(0);
    expect(response.body.realtime.active).toBe(0);
  });

  beforeAll(async () => {
    const url = new URL(testUrl!);
    if (
      !['localhost', '127.0.0.1'].includes(url.hostname) ||
      !/^\/cmid_casso_test\w*$/.test(url.pathname)
    ) {
      throw new Error(
        'CASSO_TEST_DATABASE_URL must point to a local cmid_casso_test database.',
      );
    }
    Object.assign(process.env, {
      NODE_ENV: 'test',
      DATABASE_URL: testUrl,
      WAREHOUSE_MODE: 'local',
      JWT_ACCESS_SECRET: jwtKey,
      JWT_REFRESH_SECRET: randomBytes(32).toString('hex'),
      GOOGLE_CLIENT_ID: 'casso-test.apps.googleusercontent.com',
      CORS_ORIGINS: 'http://localhost:5173',
      CASSO_WEBHOOK_MODE: 'test',
      CASSO_WEBHOOK_SECRET: webhookKey,
      CASSO_VIETINBANK_ACCOUNT_NUMBER: recipient,
      CASSO_VIETINBANK_ACCOUNT_NAME: 'TAI KHOAN KIEM THU',
    });
    simulateCasso = jest
      .spyOn(cassoConfig, 'isCassoLive')
      .mockReturnValue(true);
    app = await createApiApp();
    await app.init();
    prisma = app.get(PrismaService);
    server = app.getHttpServer() as App;

    async function token(role: string) {
      const user = await prisma.user.create({
        data: {
          email: `${randomUUID()}@example.test`,
          fullName: 'Casso E2E',
          role,
        },
      });
      userIds.push(user.id);
      return new JwtService().sign(
        { sub: user.id, typ: 'access' },
        { secret: jwtKey, expiresIn: 600 },
      );
    }
    customerToken = await token('CUSTOMER');
    otherToken = await token('CUSTOMER');
    adminToken = await token('SUPER_ADMIN');
    const sku = `casso-${randomUUID()}`;
    await prisma.showroom.create({ data: { id: storeId, name: 'Casso test', address: 'Test' } });
    const product = await prisma.product.create({
      data: {
        sku,
        slug: sku,
        name: 'Casso E2E',
        price: 10_000,
        stock: 100,
        stockByStore: [{ storeId, quantity: 100 }],
        status: 'ACTIVE',
      },
    });
    productId = product.id;
  });

  afterAll(async () => {
    try {
      if (prisma) {
        await prisma.cassoWebhookEvent.deleteMany({
          where: { transactionId: { in: eventIds } },
        });
        await prisma.warehouseIntegrationLog.deleteMany({
          where: { entityId: { in: orderIds } },
        });
        await prisma.auditLog.deleteMany({
          where: { entityId: { in: orderIds } },
        });
        await prisma.order.deleteMany({ where: { id: { in: orderIds } } });
        if (productId)
          await prisma.product.delete({ where: { id: productId } });
        await prisma.showroom.deleteMany({ where: { id: storeId } });
        await prisma.user.deleteMany({ where: { id: { in: userIds } } });
      }
    } finally {
      await app?.close();
      simulateCasso?.mockRestore();
      process.env = originalEnv;
    }
  });

  async function checkout(paymentMethod = 'BANK_TRANSFER') {
    const response = await request(server)
      .post('/api/orders')
      .set('Idempotency-Key', randomUUID())
      .auth(customerToken, { type: 'bearer' })
      .send({
        customerName: 'Casso E2E',
        customerEmail: 'customer@example.test',
        customerPhone: '0900000000',
        address: 'TP. Hồ Chí Minh',
        paymentMethod,
        items: [{ productId, quantity: 1 }],
      })
      .expect(201);
    const order = response.body as {
      id: string;
      total: string;
      bankPayment?: { code: string; qrImageUrl: string; expiresAt: string };
    };
    orderIds.push(order.id);
    return order;
  }

  function event(code: string, overrides: Record<string, unknown> = {}) {
    const id = randomInt(1, 2 ** 45);
    const vietnamTime = new Date(Date.now() + 7 * 60 * 60 * 1_000);
    eventIds.push(String(id));
    return {
      error: 0,
      data: {
        id,
        reference: `REF-${id}`,
        amount: 11_000,
        description: `CHUYEN TIEN ${code} VIETINBANK`,
        accountNumber: recipient,
        bankAbbreviation: 'ICB',
        transactionDateTime: vietnamTime
          .toISOString()
          .slice(0, 19)
          .replace('T', ' '),
        ...overrides,
      },
    };
  }

  function send(body: ReturnType<typeof event>, signature?: string) {
    // Independent serialization for the flat V2 test envelope.
    const keys = ['data', 'error', ...Object.keys(body.data)].sort();
    const canonical = JSON.stringify(body, keys);
    const timestamp = Date.now() - 3600_000;
    const digest = createHmac('sha512', webhookKey)
      .update(`${timestamp}.${canonical}`)
      .digest('hex');
    return request(server)
      .post(path)
      .set('X-Casso-Signature', signature ?? `t=${timestamp},v1=${digest}`)
      .send(body);
  }

  function getPayment(orderId: string) {
    return prisma.paymentTransaction.findFirstOrThrow({ where: { orderId } });
  }

  it('creates VietQR and atomically settles an exact transfer visible to the owner and Admin', async () => {
    const order = await checkout();
    const payment = order.bankPayment!;
    const qr = new URL(payment.qrImageUrl);
    expect(qr.pathname).toContain(`970415-${recipient}-`);
    expect(qr.searchParams.get('amount')).toBe(order.total);
    expect(qr.searchParams.get('addInfo')).toBe(payment.code);
    expect(payment.code).toMatch(/^CMID[A-F0-9]{18}$/);
    const statusPath = `/api/orders/me/${order.id}/payment-status`;
    await request(server)
      .get(statusPath)
      .auth(otherToken, { type: 'bearer' })
      .expect(404);
    await request(server)
      .get(statusPath)
      .auth(customerToken, { type: 'bearer' })
      .expect(200, { status: 'PENDING_PAYMENT', paymentStatus: 'PENDING' });

    const transfer = event(payment.code);
    await send(transfer).expect(200, { success: true });
    await request(server)
      .get(statusPath)
      .auth(customerToken, { type: 'bearer' })
      .expect(200, { status: 'PENDING_CONFIRMATION', paymentStatus: 'PAID' });
    const admin = await request(server)
      .get('/api/orders/admin')
      .auth(adminToken, { type: 'bearer' })
      .expect(200);
    expect(admin.body).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: order.id, paymentStatus: 'PAID' }),
      ]),
    );
    expect(await getPayment(order.id)).toMatchObject({
      status: 'PAID',
      providerTransactionId: String(transfer.data.id),
    });
    expect(
      Number(
        (await prisma.product.findUniqueOrThrow({ where: { id: productId } }))
          .stock,
      ),
    ).toBe(99);
    expect(
      await prisma.warehouseReservation.findUnique({
        where: { orderId: order.id },
      }),
    ).toMatchObject({ status: 'CONSUMED' });
  });

  it('rejects an unsigned or forged webhook and leaves no receipt', async () => {
    const order = await checkout();
    const transfer = event(order.bankPayment!.code);
    await request(server).post(path).send(transfer).expect(401);
    await send(transfer, `t=${Date.now()},v1=${'0'.repeat(128)}`).expect(401);
    expect((await getPayment(order.id)).status).toBe('PENDING');
    expect(
      await prisma.cassoWebhookEvent.findUnique({
        where: { transactionId: String(transfer.data.id) },
      }),
    ).toBeNull();
  });

  it('accepts the VietinBank abbreviation used by Casso while checking the recipient account', async () => {
    const order = await checkout();
    const wrongAccount = event(order.bankPayment!.code, {
      bankAbbreviation: 'VTI',
      accountNumber: '000000000000',
    });
    await send(wrongAccount).expect(200, { success: true });
    expect(
      await prisma.cassoWebhookEvent.findUnique({
        where: { transactionId: String(wrongAccount.data.id) },
      }),
    ).toMatchObject({ outcome: 'WRONG_RECIPIENT' });
    expect((await getPayment(order.id)).status).toBe('PENDING');

    const transfer = event(order.bankPayment!.code, {
      bankAbbreviation: 'VTI',
    });
    await send(transfer).expect(200, { success: true });
    expect((await getPayment(order.id)).status).toBe('PAID');
    expect(
      await prisma.cassoWebhookEvent.findUnique({
        where: { transactionId: String(transfer.data.id) },
      }),
    ).toMatchObject({ outcome: 'PAID', orderId: order.id });
  });

  it('deduplicates concurrent retries and settles at most one transfer per order', async () => {
    const order = await checkout();
    const transfer = event(order.bankPayment!.code);
    const second = event(order.bankPayment!.code);
    await Promise.all(
      [transfer, transfer, second].map((body) =>
        send(body).expect(200, { success: true }),
      ),
    );
    const receipts = await prisma.cassoWebhookEvent.findMany({
      where: { orderId: order.id },
    });
    expect(receipts).toHaveLength(2);
    expect(
      receipts.filter((receipt) => receipt.outcome === 'PAID'),
    ).toHaveLength(1);
    expect(
      await prisma.orderStatusHistory.count({
        where: { orderId: order.id, actor: 'CASSO' },
      }),
    ).toBe(1);
  });

  it('rejects invalid transfers and accepts a minute-precision time in the order minute', async () => {
    const order = await checkout();
    const scenarios = [
      [{ amount: 10_999 }, 'UNDERPAID'],
      [{ amount: 11_001 }, 'OVERPAID'],
      [{ description: 'NOI DUNG SAI' }, 'INVALID_PAYMENT_CODE'],
      [{ accountNumber: '000000000000' }, 'WRONG_RECIPIENT'],
      [{ bankAbbreviation: 'VPB' }, 'WRONG_RECIPIENT'],
      [{ amount: -11_000 }, 'NOT_INCOMING'],
    ] as const;
    for (const [override, outcome] of scenarios) {
      const transfer = event(order.bankPayment!.code, override);
      await send(transfer).expect(200, { success: true });
      expect(
        await prisma.cassoWebhookEvent.findUnique({
          where: { transactionId: String(transfer.data.id) },
        }),
      ).toMatchObject({ outcome });
    }
    expect((await getPayment(order.id)).status).toBe('PENDING');
    const minute = Math.floor(Date.now() / 60_000) * 60_000 - 120_000;
    await prisma.order.update({
      where: { id: order.id },
      data: { createdAt: new Date(minute + 38_000) },
    });
    const vietnamTime = (milliseconds: number) =>
      new Date(milliseconds + 7 * 60 * 60 * 1_000)
        .toISOString()
        .slice(0, 19)
        .replace('T', ' ');

    for (const timestamp of [minute - 60_000, minute + 20_000]) {
      const transfer = event(order.bankPayment!.code, {
        transactionDateTime: vietnamTime(timestamp),
      });
      await send(transfer).expect(200, { success: true });
      expect(
        await prisma.cassoWebhookEvent.findUnique({
          where: { transactionId: String(transfer.data.id) },
        }),
      ).toMatchObject({ outcome: 'INVALID_TRANSACTION_TIME' });
      expect((await getPayment(order.id)).status).toBe('PENDING');
    }

    const transfer = event(order.bankPayment!.code, {
      transactionDateTime: vietnamTime(minute),
    });
    await send(transfer).expect(200, { success: true });
    expect((await getPayment(order.id)).status).toBe('PAID');
    expect(
      await prisma.cassoWebhookEvent.findUnique({
        where: { transactionId: String(transfer.data.id) },
      }),
    ).toMatchObject({ outcome: 'PAID', orderId: order.id });
  });

  it('ignores late transfers, cancelled orders and the signed Casso test event', async () => {
    const order = await checkout();
    const payment = await getPayment(order.id);
    await prisma.paymentTransaction.update({
      where: { id: payment.id },
      data: { expiresAt: new Date(0) },
    });
    const late = event(order.bankPayment!.code);
    await send(late).expect(200, { success: true });
    expect(
      await prisma.cassoWebhookEvent.findUnique({
        where: { transactionId: String(late.data.id) },
      }),
    ).toMatchObject({ outcome: 'EXPIRED' });
    await request(server)
      .patch(`/api/orders/admin/${order.id}/status`)
      .auth(adminToken, { type: 'bearer' })
      .send({ status: 'CANCELLED' })
      .expect(200);
    const cancelled = event(order.bankPayment!.code);
    await send(cancelled).expect(200, { success: true });
    expect(
      await prisma.cassoWebhookEvent.findUnique({
        where: { transactionId: String(cancelled.data.id) },
      }),
    ).toMatchObject({ outcome: 'CANCELLED' });

    const open = await checkout();
    await send(
      event(open.bankPayment!.code, {
        id: 0,
        reference: 'MA_GIAO_DICH_THU_NGHIEM',
      }),
    ).expect(200, { success: true });
    expect((await getPayment(open.id)).status).toBe('PENDING');
    expect(
      await prisma.cassoWebhookEvent.count({ where: { orderId: open.id } }),
    ).toBe(0);
  });

  it('preserves COD, blocks new transfer checkout and records signed real traffic in test mode', async () => {
    const cod = await checkout('COD');
    expect(cod.bankPayment).toBeUndefined();
    const order = await checkout();
    simulateCasso.mockReturnValue(false);
    try {
      await request(server)
        .post('/api/orders')
        .set('Idempotency-Key', randomUUID())
        .auth(customerToken, { type: 'bearer' })
        .send({
          customerName: 'Casso E2E',
          customerEmail: 'customer@example.test',
          customerPhone: '0900000000',
          address: 'TP. Hồ Chí Minh',
          paymentMethod: 'BANK_TRANSFER',
          items: [{ productId, quantity: 1 }],
        })
        .expect(503);
      const ignored = event(order.bankPayment!.code);
      await send(ignored).expect(200, { success: true });
      expect((await getPayment(order.id)).status).toBe('PENDING');
      expect(
        await prisma.cassoWebhookEvent.findUnique({
          where: { transactionId: String(ignored.data.id) },
        }),
      ).toMatchObject({
        paymentCode: order.bankPayment!.code,
        outcome: 'TEST_MODE_IGNORED',
      });
    } finally {
      simulateCasso.mockReturnValue(true);
    }
  });
});
