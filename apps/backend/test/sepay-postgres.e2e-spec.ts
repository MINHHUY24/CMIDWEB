import { type INestApplication } from '@nestjs/common';
import { createHmac, randomBytes, randomInt } from 'node:crypto';
import request from 'supertest';
import type { App } from 'supertest/types';
import { createApiApp } from '../src/main';
import { PrismaService } from '../src/prisma/prisma.service';

const testUrl = process.env.SEPAY_TEST_DATABASE_URL;
const suite = testUrl ? describe : describe.skip;

suite('SePay HTTP routing and durable receipts on isolated PostgreSQL', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let server: App;
  const originalEnv = { ...process.env };
  const secret = randomBytes(32).toString('hex');
  const eventId = randomInt(1_000_000_000, 2_000_000_000);
  const receiptId = `sepay:webhook:${eventId}`;
  const payload = {
    id: eventId,
    gateway: 'VietinBank',
    transactionDate: '2026-12-12 12:00:00',
    accountNumber: '001234567890',
    code: null,
    content: 'SePay HTTP test',
    transferType: 'in',
    transferAmount: 10000,
    description: '',
    referenceCode: `isolated-${eventId}`,
  };
  function signed(value = payload) {
    const raw = JSON.stringify(value, null, 2);
    const timestamp = String(Math.floor(Date.now() / 1000));
    const signature =
      'sha256=' +
      createHmac('sha256', secret)
        .update(timestamp + '.' + raw)
        .digest('hex');
    return request(server)
      .post('/api/payments/sepay/webhook')
      .set('Content-Type', 'application/json')
      .set('X-SePay-Signature', signature)
      .set('X-SePay-Timestamp', timestamp)
      .send(raw);
  }
  beforeAll(async () => {
    const url = new URL(testUrl!);
    if (
      !['localhost', '127.0.0.1'].includes(url.hostname) ||
      !/^\/cmid_(?:casso|sepay)_test\w*$/.test(url.pathname)
    ) {
      throw new Error(
        'SEPAY_TEST_DATABASE_URL must use a dedicated local test database.',
      );
    }
    Object.assign(process.env, {
      NODE_ENV: 'test',
      DATABASE_URL: testUrl,
      WAREHOUSE_MODE: 'local',
      JWT_ACCESS_SECRET: randomBytes(32).toString('hex'),
      JWT_REFRESH_SECRET: randomBytes(32).toString('hex'),
      GOOGLE_CLIENT_ID: 'sepay-test.apps.googleusercontent.com',
      CORS_ORIGINS: 'http://localhost:5173',
      SEPAY_WEBHOOK_SECRET: secret,
    });
    app = await createApiApp();
    await app.init();
    prisma = app.get(PrismaService);
    server = app.getHttpServer() as App;
  });
  afterAll(async () => {
    if (prisma) await prisma.auditLog.deleteMany({ where: { id: receiptId } });
    if (app) await app.close();
    for (const key of Object.keys(process.env))
      if (!(key in originalEnv)) delete process.env[key];
    Object.assign(process.env, originalEnv);
  });

  it('registers through AppModule and rejects unsigned POST without a database write', async () => {
    await request(server)
      .post('/api/payments/sepay/webhook')
      .send(payload)
      .expect(401);
    expect(
      await prisma.auditLog.findUnique({ where: { id: receiptId } }),
    ).toBeNull();
  });

  it('persists exactly one receipt for concurrent signed deliveries before returning success', async () => {
    const countsBefore = await Promise.all([
      prisma.order.count(),
      prisma.product.count(),
      prisma.paymentTransaction.count(),
      prisma.warehouseReservation.count(),
      prisma.cassoWebhookEvent.count(),
    ]);
    const results = await Promise.all(
      Array.from({ length: 5 }, () => signed()),
    );
    for (const result of results) {
      expect(result.status).toBe(200);
      expect(result.body).toEqual({ success: true });
    }
    expect(await prisma.auditLog.count({ where: { id: receiptId } })).toBe(1);
    const receipt = await prisma.auditLog.findUniqueOrThrow({
      where: { id: receiptId },
    });
    expect(receipt.afterData).toMatchObject({
      outcome: 'RECEIVED_PENDING_RECONCILIATION',
      payload: { id: eventId, gateway: 'VietinBank', transferAmount: 10000 },
    });
    const countsAfter = await Promise.all([
      prisma.order.count(),
      prisma.product.count(),
      prisma.paymentTransaction.count(),
      prisma.warehouseReservation.count(),
      prisma.cassoWebhookEvent.count(),
    ]);
    expect(countsAfter).toEqual(countsBefore);
  });

  it('rejects conflicting redelivery and preserves the original saved payload', async () => {
    await signed({ ...payload, transferAmount: 10001 }).expect(409);
    const receipt = await prisma.auditLog.findUniqueOrThrow({
      where: { id: receiptId },
    });
    expect(receipt.afterData).toMatchObject({
      payload: { transferAmount: 10000 },
    });
  });

  it('keeps Casso authentication independent', async () => {
    process.env.CASSO_WEBHOOK_SECRET = randomBytes(32).toString('hex');
    await request(server)
      .post('/api/payments/casso/webhook')
      .set('X-SePay-Signature', 'sha256=' + 'a'.repeat(64))
      .send({})
      .expect(401);
  });
});
