import type { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { createHmac, randomBytes, randomInt, randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import request from 'supertest';
import type { Server } from 'node:http';
import type { PaymentSettingsService } from '../src/payments/payment-settings.service';
import { OrdersController } from '../src/orders/orders.controller';
import { THROTTLER_LIMIT } from '@nestjs/throttler/dist/throttler.constants';
import { createApiApp } from '../src/main';
import { PrismaService } from '../src/prisma/prisma.service';
import { Prisma } from '../src/generated/prisma/client';
import type { PaymentConfiguration } from '../src/payments/payment-configuration';

const url = process.env.SEPAY_TEST_DATABASE_URL;
const suite = url ? describe : describe.skip;
suite(
  'Payment provider configuration and settlement on isolated PostgreSQL',
  () => {
    let app: INestApplication;
    let db: PrismaService;
    let server: Server;
    let admin: string;
    const customers: string[] = [];
    const users: number[] = [];
    const orders: string[] = [];
    const events: string[] = [];
    let productId: number;
    let previousConfig: Prisma.JsonValue | undefined;
    let settingsExisted = false;
    const original = { ...process.env };
    const tag = `provider-${randomUUID()}`;
    const store = tag + '-store';
    const key = randomBytes(32).toString('hex');
    const jwtKey = randomBytes(32).toString('hex');
    const began = new Date();
    const checkoutHandler = Object.getOwnPropertyDescriptor(
      OrdersController.prototype,
      'createCheckoutOrder',
    )!.value as object;
    const checkoutLimit = Reflect.getMetadata(
      THROTTLER_LIMIT + 'default',
      checkoutHandler,
    ) as number;
    const bank: PaymentConfiguration = {
      provider: 'SEPAY',
      vietqrEnabled: true,
      codEnabled: true,
      bankBin: '970415',
      bankName: 'VietinBank',
      accountNumber: '001234567890',
      accountName: 'TAI KHOAN KIEM THU',
    };
    const vnTime = () =>
      new Date(Date.now() + 7 * 3600000)
        .toISOString()
        .slice(0, 19)
        .replace('T', ' ');
    function sepay(code: string | null, extra: Record<string, unknown> = {}) {
      return {
        id: randomInt(100000000, 900000000),
        gateway: 'VietinBank',
        transactionDate: vnTime(),
        accountNumber: bank.accountNumber,
        code,
        content: code ? `CHUYEN TIEN ${code}` : 'Giao dich thu nghiem',
        transferType: 'in',
        transferAmount: 11000,
        referenceCode: tag + '-' + randomUUID(),
        ...extra,
      };
    }
    function send(payload: ReturnType<typeof sepay>, correct = true) {
      events.push(String(payload.id));
      const raw = JSON.stringify(payload, null, 2);
      const timestamp = String(Math.floor(Date.now() / 1000));
      const signature =
        'sha256=' +
        createHmac('sha256', correct ? key : 'wrong')
          .update(timestamp + '.' + raw)
          .digest('hex');
      return request(server)
        .post('/api/payments/sepay/webhook')
        .set('Content-Type', 'application/json')
        .set('X-SePay-Timestamp', timestamp)
        .set('X-SePay-Signature', signature)
        .send(raw);
    }
    async function save(config: PaymentConfiguration) {
      return request(server)
        .patch('/api/site-settings/payments')
        .auth(admin, { type: 'bearer' })
        .send(config);
    }
    async function checkout(
      method: 'BANK_TRANSFER' | 'COD' = 'BANK_TRANSFER',
      token?: string,
      expectCode = 201,
    ) {
      const response = await request(server)
        .post('/api/orders')
        .auth(token ?? customers[orders.length % customers.length], {
          type: 'bearer',
        })
        .set('Idempotency-Key', randomUUID())
        .send({
          customerName: 'Payment test',
          customerEmail: 'ignored@example.test',
          customerPhone: '0909000000',
          address: 'Test address',
          paymentMethod: method,
          items: [{ productId, quantity: 1 }],
        })
        .expect(expectCode);
      if (expectCode === 201) orders.push((response.body as { id: string }).id);
      return response.body as {
        id: string;
        bankPayment: {
          code: string;
          accountNumber: string;
          accountName: string;
          bankName: string;
          qrImageUrl: string;
          requiresManualReview: boolean;
        };
      };
    }
    async function state(id: string) {
      return db.order.findUniqueOrThrow({
        where: { id },
        include: { paymentTransactions: true, warehouseReservation: true },
      });
    }
    async function receipt(id: number) {
      return (
        await db.auditLog.findUniqueOrThrow({
          where: { id: `sepay:webhook:${id}` },
        })
      ).afterData;
    }

    beforeAll(async () => {
      const target = new URL(url!);
      if (
        !['localhost', '127.0.0.1'].includes(target.hostname) ||
        !/^\/cmid_(?:casso|sepay)_test\w*$/.test(target.pathname)
      )
        throw new Error('Isolated localhost test database required.');
      Object.assign(process.env, {
        NODE_ENV: 'test',
        DATABASE_URL: url,
        WAREHOUSE_MODE: 'local',
        JWT_ACCESS_SECRET: jwtKey,
        JWT_REFRESH_SECRET: randomBytes(32).toString('hex'),
        GOOGLE_CLIENT_ID: 'provider-test.apps.googleusercontent.com',
        CORS_ORIGINS: 'http://localhost:5173',
        SEPAY_WEBHOOK_SECRET: key,
        CASSO_WEBHOOK_SECRET: key,
        CASSO_WEBHOOK_MODE: 'live',
        CASSO_VIETINBANK_ACCOUNT_NUMBER: bank.accountNumber,
        CASSO_VIETINBANK_ACCOUNT_NAME: bank.accountName,
      });
      // Functional scenarios deliberately exceed one customer's minute budget.
      // Keep all guards active; restore the checkout limit after this suite.
      Reflect.defineMetadata(THROTTLER_LIMIT + 'default', 100, checkoutHandler);
      app = await createApiApp();
      await app.listen(0, '127.0.0.1');
      server = app.getHttpServer() as Server;
      process.env.BACKEND_PUBLIC_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      db = app.get(PrismaService);
      const previous = await db.siteSetting.findUnique({ where: { id: 1 } });
      settingsExisted = !!previous;
      previousConfig = previous?.paymentConfig;
      await db.siteSetting.upsert({
        where: { id: 1 },
        create: { id: 1 },
        update: { paymentConfig: Prisma.DbNull },
      });
      for (const role of ['SUPER_ADMIN', 'CUSTOMER', 'CUSTOMER', 'CUSTOMER']) {
        const user = await db.user.create({
          data: {
            email: `${randomUUID()}@example.test`,
            fullName: 'Provider test',
            role,
          },
        });
        users.push(user.id);
        const token = new JwtService().sign(
          { sub: user.id, typ: 'access' },
          { secret: jwtKey, expiresIn: 900 },
        );
        if (role === 'SUPER_ADMIN') admin = token;
        else customers.push(token);
      }
      await db.showroom.create({
        data: { id: store, name: 'Provider test', address: 'Test' },
      });
      productId = (
        await db.product.create({
          data: {
            name: 'Provider test',
            slug: tag,
            sku: tag,
            price: 10000,
            status: 'ACTIVE',
            stock: 50,
            stockByStore: [{ storeId: store, quantity: 50 }],
            unit: 'cái',
          },
        })
      ).id;
    });
    afterAll(async () => {
      Reflect.defineMetadata(
        THROTTLER_LIMIT + 'default',
        checkoutLimit,
        checkoutHandler,
      );
      if (db) {
        await db.auditLog.deleteMany({
          where: {
            OR: [
              { actorId: { in: users } },
              { entityId: { in: orders } },
              { action: 'sepay.webhook.received', createdAt: { gte: began } },
            ],
          },
        });
        await db.cassoWebhookEvent.deleteMany({
          where: { transactionId: { in: events } },
        });
        await db.order.deleteMany({ where: { id: { in: orders } } });
        if (productId) await db.product.delete({ where: { id: productId } });
        await db.showroom.deleteMany({ where: { id: store } });
        await db.user.deleteMany({ where: { id: { in: users } } });
        if (settingsExisted)
          await db.siteSetting.update({
            where: { id: 1 },
            data: { paymentConfig: previousConfig ?? Prisma.DbNull },
          });
        else await db.siteSetting.deleteMany({ where: { id: 1 } });
      }
      if (app) await app.close();
      for (const name of Object.keys(process.env))
        if (!(name in original)) delete process.env[name];
      Object.assign(process.env, original);
    });

    it('protects configuration and rejects a submitted secret field', async () => {
      await request(server).get('/api/site-settings/payments').expect(401);
      await request(server)
        .get('/api/site-settings/payments')
        .auth(customers[0], { type: 'bearer' })
        .expect(403);
      await request(server)
        .patch('/api/site-settings/payments')
        .auth(admin, { type: 'bearer' })
        .send({ ...bank, secret: 'not-allowed' })
        .expect(400);
    });
    it('does not activate SePay until an external signed webhook verifies the current secret', async () => {
      await save(bank).then((response) => expect(response.status).toBe(409));
      await request(server)
        .post('/api/site-settings/payments/check')
        .auth(admin, { type: 'bearer' })
        .send({ provider: 'SEPAY' })
        .expect(201);
      await save(bank).then((response) => expect(response.status).toBe(409));
      await send(sepay(null, { id: 0 })).expect(200, { success: true });
      const response = await save(bank);
      expect(response.status).toBe(200);
      expect(
        (response.body as Awaited<ReturnType<PaymentSettingsService['status']>>)
          .currentKeyVerifiedAt,
      ).toBeTruthy();
      expect(
        (response.body as Awaited<ReturnType<PaymentSettingsService['status']>>)
          .providers.SEPAY.lastVerifiedPaymentAt,
      ).toBeNull();
      expect(JSON.stringify(response.body)).not.toContain(key);
    });
    it('persists configuration, logs its author and exposes provider-neutral public methods', async () => {
      const response = await request(server)
        .get('/api/site-settings/payments')
        .auth(admin, { type: 'bearer' })
        .expect(200);
      expect(
        (response.body as Awaited<ReturnType<PaymentSettingsService['status']>>)
          .config,
      ).toEqual(bank);
      expect(
        await db.auditLog.count({
          where: {
            action: 'payments.configuration.updated',
            actorId: users[0],
          },
        }),
      ).toBe(1);
      const methods = await request(server)
        .get('/api/site-settings/payments/methods')
        .expect(200);
      expect(methods.body).toEqual({
        bankTransferEnabled: true,
        codEnabled: true,
        bankTransferReason: null,
      });
      expect(JSON.stringify(methods.body)).not.toMatch(
        /SEPAY|CASSO|secret|accountNumber/,
      );
    });
    it('creates a unique SEVQR intent with immutable recipient even while Casso is disabled', async () => {
      process.env.CASSO_WEBHOOK_MODE = 'test';
      const order = await checkout();
      expect(order.bankPayment.code).toMatch(/^SEVQR[A-F0-9]{18}$/);
      expect(order.bankPayment.accountNumber).toBe(bank.accountNumber);
      const qr = new URL(order.bankPayment.qrImageUrl);
      expect(qr.searchParams.get('amount')).toBe('11000');
      expect(qr.searchParams.get('addInfo')).toBe(order.bankPayment.code);
      expect((await state(order.id)).paymentTransactions[0].provider).toBe(
        'SEPAY',
      );
      const physicalBefore = await db.product.findUniqueOrThrow({
        where: { id: productId },
      });
      const event = sepay(order.bankPayment.code);
      await Promise.all(
        Array.from({ length: 5 }, () => send(event).expect(200)),
      );
      expect(await receipt(event.id)).toMatchObject({
        outcome: 'PAID',
        orderId: order.id,
      });
      const saved = await state(order.id);
      expect(saved.paymentStatus).toBe('PAID');
      expect(saved.warehouseReservation?.status).toBe('CONSUMED');
      expect(
        Number(
          (await db.product.findUniqueOrThrow({ where: { id: productId } }))
            .stock,
        ),
      ).toBe(Number(physicalBefore.stock) - 1);
      for (const status of [
        'PROCESSING',
        'AWAITING_PICKUP',
        'AWAITING_DELIVERY',
        'SHIPPING',
        'COMPLETED',
      ])
        await request(server)
          .patch(`/api/orders/admin/${order.id}/status`)
          .auth(admin, { type: 'bearer' })
          .send({ status })
          .expect(200);
      expect(
        Number(
          (await db.product.findUniqueOrThrow({ where: { id: productId } }))
            .stock,
        ),
      ).toBe(Number(physicalBefore.stock) - 1);
      expect(
        (await db.product.findUniqueOrThrow({ where: { id: productId } }))
          .stockByStore,
      ).toEqual([
        { storeId: store, quantity: Number(physicalBefore.stock) - 1 },
      ]);
    });
    it('rejects forged signatures and acknowledges underpaid, overpaid, wrong-bank and wrong-account events without settling', async () => {
      const order = await checkout();
      await send(sepay(order.bankPayment.code), false).expect(401);
      for (const [extra, outcome] of [
        [{ transferAmount: 10999 }, 'UNDERPAID'],
        [{ transferAmount: 11001 }, 'OVERPAID'],
        [{ gateway: 'OtherBank' }, 'WRONG_RECIPIENT'],
        [{ transferType: 'out' }, 'NOT_INCOMING'],
        [{ referenceCode: '' }, 'BANK_REFERENCE_REQUIRED'],
        [
          { transactionDate: '2000-01-01 00:00:00' },
          'INVALID_TRANSACTION_TIME',
        ],
        [{ accountNumber: '9999999999' }, 'WRONG_RECIPIENT'],
      ] as const) {
        const event = sepay(order.bankPayment.code, extra);
        await send(event).expect(200);
        expect(await receipt(event.id)).toMatchObject({ outcome });
      }
      expect((await state(order.id)).paymentStatus).toBe('PENDING');
    });
    it('disables VietQR and COD independently, including direct API calls', async () => {
      await save({
        ...bank,
        vietqrEnabled: false,
        bankBin: '',
        bankName: '',
        accountNumber: '',
        accountName: '',
      }).then((response) => expect(response.status).toBe(200));
      await checkout('BANK_TRANSFER', undefined, 503);
      await checkout('COD');
      await save({ ...bank, codEnabled: false }).then((response) =>
        expect(response.status).toBe(200),
      );
      await checkout('COD', undefined, 503);
      await checkout();
      await save(bank).then((response) => expect(response.status).toBe(200));
    });
    it('preserves an old SePay QR and settles its original account after switching new orders to manual', async () => {
      const order = await checkout();
      await save({
        ...bank,
        provider: 'MANUAL',
        accountNumber: '001111111111',
        accountName: 'SECOND ACCOUNT',
      }).then((response) => expect(response.status).toBe(200));
      const owner = await state(order.id);
      const token = new JwtService().sign(
        { sub: owner.customerId, typ: 'access' },
        { secret: jwtKey, expiresIn: 900 },
      );
      const resumed = await request(server)
        .get(`/api/orders/me/pending-checkout?orderId=${order.id}`)
        .auth(token, { type: 'bearer' })
        .expect(200);
      expect((resumed.body as { bankPayment: unknown }).bankPayment).toEqual(
        order.bankPayment,
      );
      await send(sepay(order.bankPayment.code)).expect(200);
      expect((await state(order.id)).paymentStatus).toBe('PAID');
      const manual = await checkout();
      expect(manual.bankPayment.requiresManualReview).toBe(true);
      expect(manual.bankPayment.accountNumber).toBe('001111111111');
      await send(
        sepay(manual.bankPayment.code, { accountNumber: '001111111111' }),
      ).expect(200);
      expect((await state(manual.id)).paymentStatus).toBe('PENDING');
      await request(server)
        .patch(`/api/orders/admin/${manual.id}/payment-status`)
        .auth(admin, { type: 'bearer' })
        .send({ status: 'PAID' })
        .expect(200);
      expect((await state(manual.id)).paymentStatus).toBe('PAID');
      const closedIntent = (await state(manual.id)).paymentTransactions.find(
        (payment) => payment.status === 'FAILED',
      );
      expect(
        JSON.parse(closedIntent!.providerResponse!) as unknown,
      ).toMatchObject({
        cmidPaymentV1: { provider: 'MANUAL', accountNumber: '001111111111' },
      });
      for (const status of [
        'PROCESSING',
        'AWAITING_PICKUP',
        'AWAITING_DELIVERY',
        'SHIPPING',
        'COMPLETED',
      ])
        await request(server)
          .patch(`/api/orders/admin/${manual.id}/status`)
          .auth(admin, { type: 'bearer' })
          .send({ status })
          .expect(200);
      await save(bank).then((response) => expect(response.status).toBe(200));
    });
    it('keeps old Casso orders payable after new orders switch to SePay and prevents cross-provider confirmation', async () => {
      process.env.CASSO_WEBHOOK_MODE = 'live';
      await save({ ...bank, provider: 'CASSO' }).then((response) =>
        expect(response.status).toBe(200),
      );
      const old = await checkout();
      await save(bank).then((response) => expect(response.status).toBe(200));
      await send(sepay(old.bankPayment.code)).expect(200);
      expect((await state(old.id)).paymentStatus).toBe('PENDING');
      const id = randomInt(100000000, 900000000);
      events.push(String(id));
      const body = {
        error: 0,
        data: {
          id,
          amount: 11000,
          description: old.bankPayment.code,
          accountNumber: bank.accountNumber,
          bankName: 'VietinBank',
          bankAbbreviation: 'ICB',
          transactionDateTime: vnTime(),
          reference: tag,
        },
      };
      const raw = JSON.stringify(
        body,
        ['data', 'error', ...Object.keys(body.data)].sort(),
      );
      const timestamp = Date.now();
      const signature = createHmac('sha512', key)
        .update(`${timestamp}.${raw}`)
        .digest('hex');
      await request(server)
        .post('/api/payments/casso/webhook')
        .set('X-Casso-Signature', `t=${timestamp},v1=${signature}`)
        .send(body)
        .expect(200);
      expect((await state(old.id)).paymentStatus).toBe('PAID');
      const differentOrder = await checkout();
      const repeatedBankTransfer = sepay(differentOrder.bankPayment.code, {
        referenceCode: tag,
      });
      await send(repeatedBankTransfer).expect(200);
      expect(await receipt(repeatedBankTransfer.id)).toMatchObject({
        outcome: 'BANK_TRANSACTION_ALREADY_USED',
      });
      expect((await state(differentOrder.id)).paymentStatus).toBe('PENDING');
    });
    it('retains late-transfer evidence without reopening expired orders or consuming stock', async () => {
      const order = await checkout();
      await db.order.update({
        where: { id: order.id },
        data: { paymentExpiresAt: new Date(Date.now() - 1000) },
      });
      const event = sepay(order.bankPayment.code);
      await send(event).expect(200);
      expect(await receipt(event.id)).toMatchObject({
        outcome: 'EXPIRED',
        orderId: order.id,
      });
      expect((await state(order.id)).paymentStatus).toBe('PENDING');
    });
    it('keeps COD dispatch and collected completion independent of VietQR', async () => {
      await save({ ...bank, vietqrEnabled: false });
      const before = Number(
        (await db.product.findUniqueOrThrow({ where: { id: productId } }))
          .stock,
      );
      const order = await checkout('COD');
      expect((await state(order.id)).warehouseReservation?.status).toBe(
        'RESERVED',
      );
      for (const status of [
        'PROCESSING',
        'AWAITING_PICKUP',
        'AWAITING_DELIVERY',
        'SHIPPING',
      ])
        await request(server)
          .patch(`/api/orders/admin/${order.id}/status`)
          .auth(admin, { type: 'bearer' })
          .send({ status })
          .expect(200);
      expect(
        Number(
          (await db.product.findUniqueOrThrow({ where: { id: productId } }))
            .stock,
        ),
      ).toBe(before - 1);
      await request(server)
        .patch(`/api/orders/admin/${order.id}/status`)
        .auth(admin, { type: 'bearer' })
        .send({ status: 'COMPLETED', confirmCodReceived: true })
        .expect(200);
      expect((await state(order.id)).paymentStatus).toBe('PAID');
      expect(
        Number(
          (await db.product.findUniqueOrThrow({ where: { id: productId } }))
            .stock,
        ),
      ).toBe(before - 1);
      await save(bank);
    });
    it('checks Casso signatures over HTTP and keeps manual checks independent', async () => {
      const casso = await request(server)
        .post('/api/site-settings/payments/check')
        .auth(admin, { type: 'bearer' })
        .send({ provider: 'CASSO' })
        .expect(201);
      expect(casso.body).toMatchObject({
        database: true,
        httpStatus: 200,
        callbackVerified: true,
      });
      const manual = await request(server)
        .post('/api/site-settings/payments/check')
        .auth(admin, { type: 'bearer' })
        .send({ provider: 'MANUAL' })
        .expect(201);
      expect(manual.body).toMatchObject({
        database: true,
        httpStatus: null,
        callbackVerified: false,
      });
    });
    it('runs a real signed self-callback check without representing it as a verified payment', async () => {
      const response = await request(server)
        .post('/api/site-settings/payments/check')
        .auth(admin, { type: 'bearer' })
        .send({ provider: 'SEPAY' })
        .expect(201);
      expect(response.body).toMatchObject({
        database: true,
        httpStatus: 200,
        callbackVerified: true,
      });
      const config = await request(server)
        .get('/api/site-settings/payments')
        .auth(admin, { type: 'bearer' })
        .expect(200);
      expect(
        (config.body as Awaited<ReturnType<PaymentSettingsService['status']>>)
          .providers.SEPAY.lastVerifiedPaymentAt,
      ).toBeTruthy();
      expect(
        (config.body as Awaited<ReturnType<PaymentSettingsService['status']>>)
          .lastConnectionCheck?.result.message,
      ).toContain('không chứng minh');
    });
  },
);
