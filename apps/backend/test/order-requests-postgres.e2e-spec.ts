import type { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { randomBytes, randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import request from 'supertest';
import { createApiApp } from '../src/main';
import { PrismaService } from '../src/prisma/prisma.service';
import { OrdersService } from '../src/orders/orders.service';
import { OrderRequestsService } from '../src/orders/order-requests.service';
import type { AuthenticatedUser } from '../src/auth/auth.types';
import type {
  CreateOrderRequestDto,
  ProcessOrderRequestDto,
} from '../src/orders/dto/order-request.dto';
import { Prisma } from '../src/generated/prisma/client';
const url = process.env.ORDER_REQUEST_TEST_DATABASE_URL;
(url ? describe : describe.skip)(
  'Cancellation / return / refund on isolated PostgreSQL',
  () => {
    let app: INestApplication,
      db: PrismaService,
      orders: OrdersService,
      requests: OrderRequestsService,
      server: Server,
      productId: number,
      customer: AuthenticatedUser,
      admin: AuthenticatedUser,
      customerToken: string,
      adminToken: string,
      readerToken: string;
    const tag = `requests-${randomUUID()}`,
      store = tag + '-store',
      ids: string[] = [],
      userIds: number[] = [],
      env = { ...process.env },
      jwtKey = randomBytes(32).toString('hex');
    let previous: Prisma.JsonValue | undefined;
    const sign = (id: number) =>
      new JwtService().sign(
        { sub: id, typ: 'access' },
        { secret: jwtKey, expiresIn: 900 },
      );
    beforeAll(async () => {
      const target = new URL(url!);
      if (
        !['127.0.0.1', 'localhost'].includes(target.hostname) ||
        !/^\/cmid_(?:casso|sepay)_test\w*$/.test(target.pathname)
      )
        throw new Error('Only isolated localhost test database is allowed');
      Object.assign(process.env, {
        NODE_ENV: 'test',
        DATABASE_URL: url,
        WAREHOUSE_MODE: 'local',
        JWT_ACCESS_SECRET: jwtKey,
        JWT_REFRESH_SECRET: randomBytes(32).toString('hex'),
        GOOGLE_CLIENT_ID: 'request-test.apps.googleusercontent.com',
        CORS_ORIGINS: 'http://localhost:5173',
      });
      app = await createApiApp();
      await app.listen(0, '127.0.0.1');
      server = app.getHttpServer() as Server;
      db = app.get(PrismaService);
      orders = app.get(OrdersService);
      requests = app.get(OrderRequestsService);
      previous = (await db.siteSetting.findUnique({ where: { id: 1 } }))
        ?.paymentConfig;
      await db.siteSetting.upsert({
        where: { id: 1 },
        create: {
          id: 1,
          paymentConfig: {
            provider: 'MANUAL',
            vietqrEnabled: false,
            codEnabled: true,
            bankBin: '970415',
            bankName: 'Test',
            accountNumber: '123456789',
            accountName: 'TEST',
          },
        },
        update: {
          paymentConfig: {
            provider: 'MANUAL',
            vietqrEnabled: false,
            codEnabled: true,
            bankBin: '970415',
            bankName: 'Test',
            accountNumber: '123456789',
            accountName: 'TEST',
          },
        },
      });
      for (const role of ['CUSTOMER', 'SUPER_ADMIN', 'CONTENT_STAFF']) {
        const user = await db.user.create({
          data: {
            email: randomUUID() + '@example.test',
            fullName: 'Request test',
            role,
          },
        });
        userIds.push(user.id);
        const actor = {
          ...user,
          permissions: role === 'SUPER_ADMIN' ? ['*'] : [],
        } as AuthenticatedUser;
        if (role === 'CUSTOMER') {
          customer = actor;
          customerToken = sign(user.id);
        } else if (role === 'SUPER_ADMIN') {
          admin = actor;
          adminToken = sign(user.id);
        } else readerToken = sign(user.id);
      }
      await db.showroom.create({
        data: {
          id: store,
          name: 'Request test store',
          address: 'Isolated test',
        },
      });
      productId = (
        await db.product.create({
          data: {
            name: 'Request test product',
            slug: tag,
            sku: tag,
            price: 10000,
            stock: 200,
            stockByStore: [{ storeId: store, quantity: 200 }],
            status: 'ACTIVE',
            unit: 'cái',
          },
        })
      ).id;
    });
    afterAll(async () => {
      if (db) {
        await db.auditLog.deleteMany({
          where: {
            OR: [{ actorId: { in: userIds } }, { entityId: { in: ids } }],
          },
        });
        await db.orderStatusHistory.deleteMany({
          where: { orderId: { in: ids } },
        });
        await db.refund.deleteMany({ where: { orderId: { in: ids } } });
        await db.paymentTransaction.deleteMany({
          where: { orderId: { in: ids } },
        });
        await db.warehouseReservation.deleteMany({
          where: { orderId: { in: ids } },
        });
        await db.orderItem.deleteMany({ where: { orderId: { in: ids } } });
        await db.order.deleteMany({ where: { id: { in: ids } } });
        await db.product.deleteMany({ where: { id: productId } });
        await db.showroom.deleteMany({ where: { id: store } });
        await db.user.deleteMany({ where: { id: { in: userIds } } });
        await db.siteSetting.update({
          where: { id: 1 },
          data: { paymentConfig: previous ?? Prisma.DbNull },
        });
      }
      if (app) await app.close();
      process.env = env;
    });
    async function checkout(qty = 1) {
      const row = await orders.createCheckoutOrder(
        {
          customerName: 'Request test',
          customerEmail: customer.email,
          customerPhone: '0909000000',
          address: 'Isolated test',
          paymentMethod: 'COD',
          items: [{ productId, quantity: qty }],
        },
        customer,
        randomUUID(),
      );
      ids.push(row.id);
      return row.id;
    }
    async function dispatch(id: string) {
      for (const status of [
        'PROCESSING',
        'AWAITING_PICKUP',
        'AWAITING_DELIVERY',
        'SHIPPING',
      ] as const)
        await orders.updateStatus(id, { status }, admin.email);
    }
    async function delivered(qty = 1) {
      const id = await checkout(qty);
      await dispatch(id);
      await orders.updateStatus(
        id,
        { status: 'COMPLETED', confirmCodReceived: true },
        admin.email,
      );
      return id;
    }
    const snapshot = async () => {
      const p = await db.product.findUniqueOrThrow({
        where: { id: productId },
      });
      return { stock: Number(p.stock), stores: p.stockByStore };
    };
    const input = (
      kind: CreateOrderRequestDto['kind'],
      items: CreateOrderRequestDto['items'] = [],
    ) => ({
      kind,
      items,
      requestKey: randomUUID(),
      reason: 'Khách yêu cầu thử nghiệm',
      note: '',
      evidence: [],
    });
    const processRequest = (
      id: string,
      action: ProcessOrderRequestDto['action'],
      extra: Omit<ProcessOrderRequestDto, 'action'> = {},
    ) => requests.process(id, { action, ...extra }, admin);
    const receive = (
      id: string,
      quantity: number,
      condition: 'SELLABLE' | 'DAMAGED' = 'SELLABLE',
      key = randomUUID(),
    ) =>
      requests.receive(
        id,
        {
          receiptKey: key,
          items: [
            {
              productId,
              quantity,
              condition,
              storeId: store,
              note: 'Đã thực nhận',
            },
          ],
        },
        admin,
      );
    it('customer cancels unpaid COD: releases hold without changing physical stock, idempotently', async () => {
      const id = await checkout(),
        before = await snapshot();
      await request(server)
        .post(`/api/order-requests/me/orders/${id}/cancel`)
        .auth(customerToken, { type: 'bearer' })
        .send({ reason: 'Đổi nhu cầu' })
        .expect(201);
      await requests.cancelUnpaid(id, 'Đổi nhu cầu', customer);
      expect(await snapshot()).toEqual(before);
      expect(
        (
          await db.warehouseReservation.findUniqueOrThrow({
            where: { orderId: id },
          })
        ).status,
      ).toBe('RELEASED');
      expect((await db.order.findUniqueOrThrow({ where: { id } })).status).toBe(
        'CANCELLED',
      );
    });
    it('checks ownership, DTOs, HTTPS evidence and customer/admin permissions', async () => {
      const id = await checkout();
      await request(server)
        .post(`/api/order-requests/me/orders/${id}/cancel`)
        .auth(customerToken, { type: 'bearer' })
        .send({ reason: ' ' })
        .expect(400);
      await expect(
        requests.options(id, {
          ...customer,
          id: -1,
          email: 'other@example.test',
        }),
      ).rejects.toThrow('Không tìm thấy');
      await request(server)
        .get('/api/order-requests/admin')
        .auth(customerToken, { type: 'bearer' })
        .expect(403);
      await request(server)
        .post(`/api/order-requests/me/orders/${id}`)
        .auth(customerToken, { type: 'bearer' })
        .send({ ...input('CANCEL'), evidence: ['javascript:alert(1)'] })
        .expect(400);
      await request(server)
        .post(`/api/order-requests/admin/orders/${id}`)
        .auth(readerToken, { type: 'bearer' })
        .send(input('CANCEL'))
        .expect(403);
    });
    it('serializes concurrent requests and fulfillment, persists lock and prevents legacy API bypass', async () => {
      const id = await checkout();
      const results = await Promise.allSettled([
        requests.create(id, input('CANCEL'), customer),
        requests.create(id, input('CANCEL'), customer),
      ]);
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      await expect(
        orders.updateStatus(id, { status: 'PROCESSING' }, admin.email, true),
      ).rejects.toThrow('đang có yêu cầu');
      await request(server)
        .post(`/api/orders/admin/${id}/return-receipts`)
        .auth(adminToken, { type: 'bearer' })
        .send({
          receiptKey: randomUUID(),
          items: [
            { productId, quantity: 1, storeId: store, condition: 'SELLABLE' },
          ],
        })
        .expect(409);
      const row = (await requests.list(customer, id))[0];
      expect(row.request?.phase).toBe('PENDING');
      expect(row).not.toHaveProperty('providerResponse');
      const own = await request(server)
        .get(`/api/order-requests/me/${row.id}`)
        .auth(customerToken, { type: 'bearer' })
        .expect(200);
      expect((own.body as { order: unknown }).order).not.toHaveProperty(
        'warehouseReservation',
      );
      expect((own.body as { order: unknown }).order).not.toHaveProperty(
        'paymentTransactions',
      );
    });
    it('reject requires reason, restores fulfillment and never changes stock/money', async () => {
      const id = await checkout(),
        r = await requests.create(id, input('CANCEL'), customer),
        before = await snapshot();
      await expect(processRequest(r.id, 'REJECT')).rejects.toThrow('lý do');
      await processRequest(r.id, 'REJECT', {
        note: 'Đã thống nhất tiếp tục giao',
      });
      await orders.updateStatus(id, { status: 'PROCESSING' }, admin.email);
      expect(await snapshot()).toEqual(before);
    });
    it('keeps a legacy refund visible and allows refund-only reconciliation without touching stock', async () => {
      const id = await delivered();
      await db.warehouseReservation.update({
        where: { orderId: id },
        data: { requestPayload: { mode: 'local' } },
      });
      const legacy = await db.refund.create({
        data: {
          id: `REF-${randomUUID()}`,
          orderId: id,
          amount: 11000,
          reason: 'Yêu cầu cũ',
          status: 'PENDING',
          provider: 'MANUAL',
          providerRequestId: randomUUID(),
          requestedBy: customer.email,
        },
      });
      const before = await snapshot();
      expect(
        (await requests.options(id, admin)).requiresStockVerification,
      ).toBe(true);
      expect((await requests.detail(legacy.id, admin)).request).toBeNull();
      const listed = await orders.findAll();
      expect(listed.find((row) => row.id === id)?.displayStatus).toBe(
        'Đang trả hàng / hoàn tiền',
      );
      await expect(
        orders.updateStatus(id, { status: 'CANCELLED' }, admin.email, true),
      ).rejects.toThrow('đang có yêu cầu');
      await requests.classify(legacy.id, input('REFUND_ONLY'), admin);
      await processRequest(legacy.id, 'APPROVE');
      await processRequest(legacy.id, 'CONFIRM_REFUND', {
        proof: randomUUID(),
      });
      await processRequest(legacy.id, 'COMPLETE');
      expect(await snapshot()).toEqual(before);
      expect((await db.order.findUniqueOrThrow({ where: { id } })).status).toBe(
        'COMPLETED',
      );
    });
    it('approves an old refund atomically without asking for inventory information', async () => {
      const id = await delivered();
      await db.warehouseReservation.update({
        where: { orderId: id },
        data: { requestPayload: { mode: 'local' } },
      });
      const old = await db.refund.create({
        data: {
          id: `LEGACY-${randomUUID()}`,
          orderId: id,
          amount: 11000,
          reason: 'Yêu cầu',
          status: 'PENDING',
          provider: 'MANUAL',
          providerRequestId: randomUUID(),
          providerResponse: 'OLD_RECEIPT',
          requestedBy: customer.email,
        },
      });
      const before = await snapshot();
      const amounts = await requests.detail(old.id, admin);
      expect(amounts.unrefundedAmount).toBe(11000);
      expect(amounts.currentRequestAmount).toBe(11000);
      expect(amounts.availableForNewRequests).toBe(0);
      await Promise.all([
        request(server)
          .post(`/api/order-requests/admin/${old.id}/process`)
          .auth(adminToken, { type: 'bearer' })
          .send({
            action: 'APPROVE',
            legacyKind: 'REFUND_ONLY',
            legacyItems: [],
          })
          .expect(201),
        processRequest(old.id, 'APPROVE', {
          legacyKind: 'REFUND_ONLY',
          legacyItems: [],
        }),
      ]);
      const result = await requests.detail(old.id, admin);
      expect(result.request?.phase).toBe('APPROVED');
      expect(result.request?.kind).toBe('REFUND_ONLY');
      expect(result.request?.moneyConfirmed).toBeUndefined();
      expect(
        (
          await db.order.findUniqueOrThrow({ where: { id } })
        ).refundedAmount.toNumber(),
      ).toBe(0);
      expect(await snapshot()).toEqual(before);
      const audit = await db.auditLog.findFirstOrThrow({
        where: { entityId: old.id, action: 'order.request.classify' },
      });
      expect(audit.beforeData).toMatchObject({
        providerResponse: 'OLD_RECEIPT',
        status: 'PENDING',
        amount: '11000',
      });
      expect(
        await db.auditLog.count({
          where: { entityId: old.id, action: 'order.request.classify' },
        }),
      ).toBe(1);
      await expect(
        processRequest(old.id, 'APPROVE', {
          legacyKind: 'RETURN',
          legacyItems: [{ productId, quantity: 1 }],
        }),
      ).rejects.toThrow('khác');
    });
    it('rolls back legacy classification when approval fails and never receives goods on approval', async () => {
      const id = await delivered();
      const old = await db.refund.create({
        data: {
          id: `LEGACY-${randomUUID()}`,
          orderId: id,
          amount: 3000,
          reason: 'Yêu cầu',
          status: 'PENDING',
          provider: 'MANUAL',
          providerRequestId: randomUUID(),
          requestedBy: customer.email,
        },
      });
      const before = await snapshot();
      const balance = await requests.detail(old.id, admin);
      expect(balance.unrefundedAmount).toBe(11000);
      expect(balance.unreservedAmount).toBe(8000);
      expect(balance.availableForNewRequests).toBe(0);
      await expect(
        processRequest(old.id, 'APPROVE', {
          legacyKind: 'RETURN',
          legacyItems: [{ productId, quantity: 2 }],
        }),
      ).rejects.toThrow('Số lượng');
      expect(
        (await db.refund.findUniqueOrThrow({ where: { id: old.id } }))
          .providerResponse,
      ).toBeNull();
      expect(
        await db.auditLog.count({
          where: { entityId: old.id, action: 'order.request.classify' },
        }),
      ).toBe(0);
      await processRequest(old.id, 'APPROVE', {
        legacyKind: 'RETURN',
        legacyItems: [{ productId, quantity: 1 }],
      });
      const result = await requests.detail(old.id, admin);
      expect(result.request?.phase).toBe('APPROVED');
      expect(Number(result.amount)).toBe(3000);
      expect(await snapshot()).toEqual(before);
      expect(result.receipt?.receipts).toHaveLength(0);
    });
    it.each([true, false])(
      'requires verified stock deduction for legacy returns (reservation present: %s)',
      async (hasReservation) => {
        const id = await delivered(2);
        if (hasReservation)
          await db.warehouseReservation.update({
            where: { orderId: id },
            data: { requestPayload: { mode: 'local' } },
          });
        else await db.warehouseReservation.delete({ where: { orderId: id } });
        const before = await snapshot();
        const config = await requests.options(id, admin);
        expect(config.canRequestReturn).toBe(true);
        expect(config.requiresStockVerification).toBe(true);
        const row = await requests.create(
          id,
          input('RETURN', [{ productId, quantity: 1 }]),
          customer,
        );
        await processRequest(row.id, 'APPROVE');
        const receipt = {
          receiptKey: randomUUID(),
          items: [
            {
              productId,
              quantity: 1,
              condition: 'SELLABLE' as const,
              storeId: store,
            },
          ],
        };
        await expect(requests.receive(row.id, receipt, admin)).rejects.toThrow(
          'xác nhận số lượng đã trừ kho',
        );
        expect(await snapshot()).toEqual(before);
        const verified = {
          ...receipt,
          stockDeductionVerified: true,
          verificationNote: 'Đã kiểm tra số lượng đã trừ và chưa nhập lại',
        };
        await Promise.all([
          requests.receive(row.id, verified, admin),
          requests.receive(row.id, verified, admin),
        ]);
        expect((await snapshot()).stock).toBe(before.stock + 1);
        await expect(
          requests.receive(
            row.id,
            { ...verified, receiptKey: randomUUID() },
            admin,
          ),
        ).rejects.toThrow('vượt yêu cầu');
        expect((await snapshot()).stock).toBe(before.stock + 1);
      },
    );
    it('retries creation by key and refuses changed payload on the same key', async () => {
      const id = await checkout(),
        payload = input('CANCEL'),
        a = await requests.create(id, payload, customer),
        b = await requests.create(id, payload, customer);
      expect(a.id).toBe(b.id);
      await expect(
        requests.create(id, { ...payload, reason: 'Khác' }, customer),
      ).rejects.toThrow('nội dung khác');
    });
    it('paid cancellation returns actual goods and requires external proof before closure; no double restock/refund', async () => {
      const id = await checkout();
      await orders.updatePaymentStatus(id, 'PAID', admin.email);
      await dispatch(id);
      const before = await snapshot(),
        r = await requests.create(id, input('CANCEL'), customer);
      await processRequest(r.id, 'APPROVE');
      await expect(processRequest(r.id, 'COMPLETE')).rejects.toThrow(
        'hoàn tiền',
      );
      await receive(r.id, 1);
      expect((await snapshot()).stock).toBe(before.stock + 1);
      await expect(
        requests.process(
          r.id,
          { action: 'CONFIRM_REFUND', proof: randomUUID() },
          { ...admin, permissions: ['order.update'] },
        ),
      ).rejects.toThrow('không có quyền');
      const proof = randomUUID();
      await Promise.all([
        processRequest(r.id, 'CONFIRM_REFUND', { proof }),
        processRequest(r.id, 'CONFIRM_REFUND', { proof }),
      ]);
      await processRequest(r.id, 'COMPLETE');
      await processRequest(r.id, 'COMPLETE');
      const order = await db.order.findUniqueOrThrow({ where: { id } });
      expect(order.status).toBe('CANCELLED');
      expect(order.paymentStatus).toBe('REFUNDED');
      expect(Number(order.refundedAmount)).toBe(11000);
      expect((await snapshot()).stock).toBe(before.stock + 1);
    });
    it('shipping COD cancellation cannot close before goods recovery and does not invent collected money', async () => {
      const id = await checkout();
      await dispatch(id);
      const r = await requests.create(id, input('CANCEL'), customer);
      expect(Number(r.amount)).toBe(0);
      await processRequest(r.id, 'APPROVE');
      await expect(processRequest(r.id, 'COMPLETE')).rejects.toThrow(
        'thực nhận',
      );
      await receive(r.id, 1, 'DAMAGED');
      await processRequest(r.id, 'COMPLETE');
      const row = await db.order.findUniqueOrThrow({ where: { id } });
      expect(row.status).toBe('CANCELLED');
      expect(row.paymentStatus).toBe('PENDING');
    });
    it('partial then full return: validates quantity, computes VAT, handles damaged goods, blocks repeat receipt', async () => {
      const id = await delivered(2),
        before = await snapshot();
      await expect(
        requests.create(
          id,
          input('RETURN', [{ productId, quantity: 3 }]),
          customer,
        ),
      ).rejects.toThrow('Số lượng');
      const first = await requests.create(
        id,
        input('RETURN', [{ productId, quantity: 1 }]),
        customer,
      );
      expect(Number(first.amount)).toBe(11000);
      await processRequest(first.id, 'APPROVE');
      expect((await requests.detail(first.id, admin)).workflow).toMatchObject({
        goodsRequired: true,
        goodsReceived: false,
        hasReceivedItems: false,
        refundConfirmed: false,
        canComplete: false,
        canReject: true,
      });
      await expect(
        processRequest(first.id, 'CONFIRM_REFUND', { proof: randomUUID() }),
      ).rejects.toThrow('nhận đủ');
      const key = randomUUID();
      await Promise.all([
        receive(first.id, 1, 'SELLABLE', key),
        receive(first.id, 1, 'SELLABLE', key),
      ]);
      expect((await requests.detail(first.id, admin)).workflow).toMatchObject({
        goodsReceived: true,
        hasReceivedItems: true,
        canReject: false,
        canComplete: false,
      });
      await expect(receive(first.id, 1)).rejects.toThrow('vượt');
      await expect(
        processRequest(first.id, 'REJECT', { note: 'Từ chối sau nhận' }),
      ).rejects.toThrow('Đã nhận');
      await processRequest(first.id, 'CONFIRM_REFUND', { proof: randomUUID() });
      expect((await requests.detail(first.id, admin)).workflow).toMatchObject({
        refundConfirmed: true,
        canComplete: true,
        canReject: false,
      });
      await processRequest(first.id, 'COMPLETE');
      const display = (await orders.findOrdersForCustomer(customer)).find(
        (o) => o.id === id,
      );
      expect(display?.displayStatus).toBe('Đã trả hàng một phần');
      expect((await snapshot()).stock).toBe(before.stock + 1);
      const second = await requests.create(
        id,
        input('RETURN', [{ productId, quantity: 1 }]),
        customer,
      );
      await processRequest(second.id, 'APPROVE');
      await receive(second.id, 1, 'DAMAGED');
      await processRequest(second.id, 'CONFIRM_REFUND', {
        proof: randomUUID(),
      });
      await processRequest(second.id, 'COMPLETE');
      const row = await db.order.findUniqueOrThrow({ where: { id } });
      expect(row.status).toBe('RETURNED');
      expect(row.paymentStatus).toBe('REFUNDED');
      expect((await snapshot()).stock).toBe(before.stock + 1);
      await expect(orders.updateStatus(id, { status: 'PENDING_CONFIRMATION' }, admin.email, true)).rejects.toThrow('đã trả hàng');
    });
    it('refund only can be partial, never marks goods returned or changes stock', async () => {
      const id = await delivered(),
        before = await snapshot(),
        r = await requests.create(id, input('REFUND_ONLY'), customer);
      await processRequest(r.id, 'APPROVE', {
        amount: 3000,
        note: 'Bù một phần dịch vụ',
      });
      await processRequest(r.id, 'CONFIRM_REFUND', { proof: randomUUID() });
      await processRequest(r.id, 'COMPLETE');
      const row = await db.order.findUniqueOrThrow({ where: { id } });
      expect(row.status).toBe('COMPLETED');
      expect(row.paymentStatus).toBe('PARTIALLY_REFUNDED');
      expect(Number(row.refundedAmount)).toBe(3000);
      expect(await snapshot()).toEqual(before);
      expect((await requests.options(id, customer)).remainingRefund).toBe(8000);
    });
    it('late collection after request: cannot close without rechecking money', async () => {
      const id = await checkout(),
        r = await requests.create(id, input('CANCEL'), customer);
      await processRequest(r.id, 'APPROVE');
      await db.paymentTransaction.create({
        data: {
          id: randomUUID(),
          orderId: id,
          provider: 'MANUAL',
          method: 'COD',
          providerRequestId: randomUUID(),
          amount: 11000,
          status: 'PAID',
        },
      });
      await db.order.update({ where: { id }, data: { paymentStatus: 'PAID' } });
      await expect(processRequest(r.id, 'COMPLETE')).rejects.toThrow(
        'Còn tiền',
      );
      await processRequest(r.id, 'REASSESS_CANCEL', {
        note: 'Đã xác minh khoản thu đến muộn',
      });
      expect(Number((await requests.detail(r.id, admin)).amount)).toBe(11000);
    });
    it('requires shipping reconciliation and caps it to the actual shipping charge', async () => {
      const id = await delivered();
      // Adjust only isolated fixture snapshots to represent a paid shipping charge.
      await db.order.update({
        where: { id },
        data: { shippingFee: 2000, total: 13000 },
      });
      await db.paymentTransaction.updateMany({
        where: { orderId: id, status: 'PAID' },
        data: { amount: 13000 },
      });
      const r = await requests.create(
        id,
        input('RETURN', [{ productId, quantity: 1 }]),
        customer,
      );
      expect(Number(r.amount)).toBe(11000);
      await expect(
        processRequest(r.id, 'APPROVE', { shippingRefundAmount: 2000 }),
      ).rejects.toThrow('Ghi rõ');
      await expect(
        processRequest(r.id, 'APPROVE', {
          shippingRefundAmount: 3000,
          note: 'Đã đối chiếu',
        }),
      ).rejects.toThrow('vượt phí');
      await processRequest(r.id, 'APPROVE', {
        shippingRefundAmount: 2000,
        note: 'Đã đối chiếu phí giao hàng',
      });
      expect(Number((await requests.detail(r.id, admin)).amount)).toBe(13000);
    });
    it('old requests stay read-only until explicitly reconciled, preserving their old receipt in Audit Log', async () => {
      const id = await delivered();
      const old = await db.refund.create({
        data: {
          id: 'LEGACY-' + randomUUID(),
          orderId: id,
          provider: 'MANUAL',
          providerRequestId: randomUUID(),
          amount: 3000,
          reason: 'Yêu cầu cũ',
          requestedBy: customer.email,
          providerResponse: 'OLD_RECEIPT',
          status: 'APPROVED',
        },
      });
      await expect(processRequest(old.id, 'COMPLETE')).rejects.toThrow(
        'Yêu cầu cũ',
      );
      await requests.classify(
        old.id,
        {
          ...input('REFUND_ONLY'),
          reason: 'Đã xác minh chỉ hoàn tiền, không trả hàng',
        },
        admin,
      );
      const r = await requests.detail(old.id, admin);
      expect(r.request?.phase).toBe('PENDING');
      expect(Number(r.amount)).toBe(3000);
      expect(
        await db.auditLog.count({
          where: { entityId: old.id, action: 'order.request.classify' },
        }),
      ).toBe(1);
      await processRequest(old.id, 'APPROVE');
      await processRequest(old.id, 'CONFIRM_REFUND', { proof: randomUUID() });
      await processRequest(old.id, 'COMPLETE');
      expect((await db.order.findUniqueOrThrow({ where: { id } })).status).toBe(
        'COMPLETED',
      );
    });
    it('approves and receives atomically only when explicitly requested; invalid receipt rolls back approval', async () => {
      const id = await delivered(),
        r = await requests.create(
          id,
          input('RETURN', [{ productId, quantity: 1 }]),
          customer,
        ),
        before = await snapshot();
      await expect(
        requests.receive(
          r.id,
          {
            approve: true,
            receiptKey: randomUUID(),
            items: [
              { productId, quantity: 2, storeId: store, condition: 'SELLABLE' },
            ],
          },
          admin,
        ),
      ).rejects.toThrow('vượt');
      expect((await requests.detail(r.id, admin)).request?.phase).toBe(
        'PENDING',
      );
      expect(await snapshot()).toEqual(before);
      await requests.receive(
        r.id,
        {
          approve: true,
          receiptKey: randomUUID(),
          items: [
            { productId, quantity: 1, storeId: store, condition: 'SELLABLE' },
          ],
        },
        admin,
      );
      expect((await requests.detail(r.id, admin)).request?.phase).toBe(
        'PROCESSING',
      );
      expect((await snapshot()).stock).toBe(before.stock + 1);
    });
  },
);
