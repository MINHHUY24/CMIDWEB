import { fork, type ChildProcess } from 'node:child_process';
import { createHmac, randomBytes, randomInt, randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { JwtService } from '@nestjs/jwt';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient, type Prisma } from '../src/generated/prisma/client';

const url = process.env.CASSO_TEST_DATABASE_URL;
const onlyClock = process.env.CMID_TEST_REAL_EXPIRY === '1';
const integration = url ? describe : describe.skip;
const clockIt = onlyClock ? it : it.skip;
const standardIt = onlyClock ? it.skip : it;
const key = randomBytes(32).toString('hex');
const jwtKey = randomBytes(32).toString('hex');
const recipient = '001234567890';
const wait = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));
type Worker = { proc: ChildProcess; port: number };
type Checkout = {
  id: string;
  status: string;
  paymentExpiresAt: string;
  bankPayment?: { code: string; expiresAt: string; qrImageUrl: string };
};
type Result<T> = { http: number; body: T };

integration('Atomic checkout, payment and inventory lifecycle', () => {
  let db: PrismaClient;
  let primary: Worker;
  let secondary: Worker;
  let admin: string;
  let staff: string;
  let customers: string[];
  let group = 0;
  const tag = 'inv-' + randomUUID();
  const users: number[] = [],
    products: number[] = [],
    showrooms: string[] = [],
    events: string[] = [],
    workers: Worker[] = [];

  beforeAll(async () => {
    const address = new URL(url!);
    if (
      !['localhost', '127.0.0.1', '[::1]'].includes(address.hostname) ||
      !/^\/cmid_casso_test\w*$/.test(address.pathname)
    ) {
      throw new Error(
        'Set CASSO_TEST_DATABASE_URL to a dedicated local cmid_casso_test database.',
      );
    }
    db = new PrismaClient({
      adapter: new PrismaPg({ connectionString: url! }),
    });
    await db.showroom.create({ data: { id: `${tag}-store`, name: 'Test store', address: 'Test' } });
    showrooms.push(`${tag}-store`);
    const fixtureUsers = await db.user.createManyAndReturn({
      data: Array.from({ length: 102 }, (_, i) => ({
        email: `${tag}-${i}@example.test`,
        fullName: 'Inventory test',
        role:
          i === 100 ? 'SUPER_ADMIN' : i === 101 ? 'SALES_STAFF' : 'CUSTOMER',
      })),
    });
    const sign = (id: number) =>
      new JwtService().sign(
        { sub: id, typ: 'access' },
        { secret: jwtKey, expiresIn: 700 },
      );
    users.push(...fixtureUsers.map((user) => user.id));
    customers = fixtureUsers
      .filter((user) => user.role === 'CUSTOMER')
      .map((user) => sign(user.id));
    admin = sign(fixtureUsers.find((user) => user.role === 'SUPER_ADMIN')!.id);
    staff = sign(fixtureUsers.find((user) => user.role === 'SALES_STAFF')!.id);
    [primary, secondary] = await Promise.all([
      startWorker(onlyClock),
      startWorker(false),
    ]);
  }, 30_000);

  afterAll(async () => {
    await Promise.all(workers.map(stopWorker));
    if (!db) return;
    const ids = (
      await db.order.findMany({
        where: { customerId: { in: users } },
        select: { id: true },
      })
    ).map((x) => x.id);
    await db.auditLog.deleteMany({ where: { actorId: { in: users } } });
    await db.auditLog.deleteMany({ where: { entityId: { in: ids } } });
    await db.cassoWebhookEvent.deleteMany({
      where: { transactionId: { in: events } },
    });
    await db.order.deleteMany({ where: { id: { in: ids } } });
    await db.product.deleteMany({ where: { id: { in: products } } });
    await db.showroom.deleteMany({ where: { id: { in: showrooms } } });
    await db.user.deleteMany({ where: { id: { in: users } } });
    await db.$disconnect();
  }, 30_000);

  function startWorker(scheduled: boolean) {
    return new Promise<Worker>((resolve, reject) => {
      const proc = fork(
        join(__dirname, 'helpers/checkout-inventory-worker.cjs'),
        [scheduled ? 'schedule' : 'manual'],
        {
          execArgv: ['-r', 'ts-node/register'],
          stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
          env: {
            ...process.env,
            TS_NODE_PROJECT: join(__dirname, '../tsconfig.json'),
            TS_NODE_TRANSPILE_ONLY: '1',
            NODE_ENV: 'test',
            DATABASE_URL: url,
            WAREHOUSE_MODE: 'local',
            CASSO_WEBHOOK_MODE: 'test',
            JWT_ACCESS_SECRET: jwtKey,
            JWT_REFRESH_SECRET: randomBytes(32).toString('hex'),
            GOOGLE_CLIENT_ID: 'inventory-test.apps.googleusercontent.com',
            CORS_ORIGINS: 'http://localhost:5173',
            CASSO_WEBHOOK_SECRET: key,
            CASSO_VIETINBANK_ACCOUNT_NUMBER: recipient,
            CASSO_VIETINBANK_ACCOUNT_NAME: 'Inventory Test',
          },
        },
      );
      const timeout = setTimeout(() => {
        proc.kill();
        reject(new Error('Inventory worker did not start.'));
      }, 15_000);
      proc.once('message', (raw) => {
        clearTimeout(timeout);
        const msg = raw as { port?: number; error?: string };
        if (!msg.port) {
          reject(new Error(msg.error ?? 'Worker failed'));
          return;
        }
        const fixture = { proc, port: msg.port };
        workers.push(fixture);
        resolve(fixture);
      });
      proc.once('exit', () => {
        clearTimeout(timeout);
        reject(new Error('Inventory worker exited.'));
      });
    });
  }

  function stopWorker({ proc }: Worker) {
    return new Promise<void>((resolve) => {
      if (!proc.connected) {
        resolve();
        return;
      }
      const timeout = setTimeout(() => proc.kill(), 5000);
      proc.once('exit', () => {
        clearTimeout(timeout);
        resolve();
      });
      proc.send('stop');
    });
  }

  function expire({ proc }: Worker) {
    return new Promise<number>((resolve, reject) => {
      const id = randomUUID();
      const timer = setTimeout(() => {
        proc.removeListener('message', onMessage);
        reject(new Error('Expiry worker did not respond.'));
      }, 15_000);
      function onMessage(raw: unknown) {
        const msg = raw as { id: string; count: number; error?: string };
        if (msg.id !== id) return;
        clearTimeout(timer);
        proc.removeListener('message', onMessage);
        if (msg.error) reject(new Error(msg.error));
        else resolve(msg.count);
      }
      proc.on('message', onMessage);
      proc.send({ kind: 'expire', id });
    });
  }

  async function request<T>(
    worker: Worker,
    method: string,
    path: string,
    token?: string,
    body?: unknown,
    headers: Record<string, string> = {},
  ): Promise<Result<T>> {
    const response = await fetch(`http://127.0.0.1:${worker.port}/api${path}`, {
      method,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(20_000),
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...headers,
      },
    });
    const content = await response.text();
    return {
      http: response.status,
      body: (content ? JSON.parse(content) : null) as T,
    };
  }

  async function createProduct(stock: number) {
    const sku = `${tag}-${products.length}`;
    const p = await db.product.create({
      data: {
        sku,
        slug: sku,
        name: 'Inventory test',
        status: 'ACTIVE',
        price: 10_000,
        stock,
        stockByStore: [{ storeId: `${tag}-store`, quantity: stock }],
      },
    });
    products.push(p.id);
    return p;
  }

  function checkout(
    worker: Worker,
    testGroup: number,
    customerIndex: number,
    items: Array<{ productId: number; quantity: number }>,
    options: {
      key?: string;
      method?: 'COD' | 'BANK_TRANSFER';
      ip?: string;
    } = {},
  ) {
    return request<Checkout>(
      worker,
      'POST',
      '/orders',
      customers[customerIndex],
      {
        customerName: 'Inventory test',
        customerEmail: 'test@example.test',
        customerPhone: '0900000000',
        address: 'Hồ Chí Minh',
        paymentMethod: options.method ?? 'BANK_TRANSFER',
        items,
      },
      {
        'Idempotency-Key': options.key ?? randomUUID(),
        'X-Forwarded-For':
          options.ip ?? `10.77.${testGroup}.${customerIndex + 1}`,
      },
    );
  }

  function transaction(
    code: string,
    options: {
      amount?: number;
      description?: string;
      date?: Date;
      account?: string;
    } = {},
  ) {
    const id = randomInt(1, 2 ** 45);
    events.push(String(id));
    const time = new Date((options.date ?? new Date()).getTime() + 7 * 3600_000)
      .toISOString()
      .slice(0, 19)
      .replace('T', ' ');
    return {
      error: 0,
      data: {
        id,
        reference: 'TEST-' + id,
        amount: options.amount ?? 11_000,
        description: options.description ?? code,
        accountNumber: options.account ?? recipient,
        bankAbbreviation: 'ICB',
        transactionDateTime: time,
      },
    };
  }

  function webhook(
    worker: Worker,
    event: ReturnType<typeof transaction>,
    variant?: 'forged' | 'tampered',
  ) {
    const timestamp = Date.now();
    const keys = ['data', 'error', ...Object.keys(event.data)].sort();
    const hex = createHmac('sha512', key)
      .update(`${timestamp}.${JSON.stringify(event, keys)}`)
      .digest('hex');
    const signature =
      variant === 'forged' ? (hex[0] === '0' ? '1' : '0') + hex.slice(1) : hex;
    const body =
      variant === 'tampered'
        ? { ...event, data: { ...event.data, amount: event.data.amount + 1 } }
        : event;
    return request<{ success?: boolean }>(
      worker,
      'POST',
      '/payments/casso/webhook',
      undefined,
      body,
      {
        'X-Casso-Signature': `t=${timestamp},v1=${signature}`,
      },
    );
  }

  async function state(id: string) {
    const row = await db.order.findUniqueOrThrow({
      where: { id },
      include: {
        warehouseReservation: true,
        paymentTransactions: true,
        statusHistory: true,
      },
    });
    return {
      order: row.status,
      payment: row.paymentStatus,
      hold: row.warehouseReservation?.status,
      intent: row.paymentTransactions
        .map((p) => `${p.provider}/${p.status}`)
        .sort(),
      system: row.statusHistory.filter((h) => h.actor === 'SYSTEM').length,
      casso: row.statusHistory.filter((h) => h.actor === 'CASSO').length,
      deadline: row.paymentExpiresAt?.toISOString(),
    };
  }

  async function stockState(productId: number) {
    const [product, items] = await Promise.all([
      db.product.findUniqueOrThrow({
        where: { id: productId },
        select: { stock: true },
      }),
      db.orderItem.findMany({
        where: { productId },
        include: {
          order: {
            include: { warehouseReservation: true, paymentTransactions: true },
          },
        },
      }),
    ]);
    const held = items
      .filter((row) => row.order.warehouseReservation?.status === 'RESERVED')
      .reduce((s, row) => s + Number(row.quantity), 0);
    return {
      stock: Number(product.stock),
      held,
      available: Number(product.stock) - held,
      orders: items.length,
      holds: items.filter((row) => row.order.warehouseReservation).length,
      intents: items.reduce(
        (s, row) => s + row.order.paymentTransactions.length,
        0,
      ),
    };
  }

  standardIt.each([
    ['R01', 1, 2, 1, 1, false],
    ['R02', 1, 10, 1, 1, false],
    ['R03', 1, 100, 1, 1, false],
    ['R04', 5, 10, 1, 5, false],
    ['R05', 5, 2, 3, 1, false],
    ['R06', 0, 1, 1, 0, false],
    ['R07', 2, 1, 3, 0, false],
    ['R11', 1, 10, 1, 1, true],
    ['C101', 200, 1, 101, 1, false],
  ] as const)(
    '%s limits allocated quantities through checkout HTTP',
    async (label, stock, clients, quantity, accepted, multi) => {
      const p = await createProduct(stock);
      const before = await stockState(p.id);
      const clientGroup = ++group;
      const orders = await Promise.all(
        Array.from({ length: clients }, (_, i) =>
          checkout(multi && i % 2 ? secondary : primary, clientGroup, i, [
            { productId: p.id, quantity },
          ]),
        ),
      );
      const counts = {
        created: orders.filter((x) => x.http === 201).length,
        rejected: orders.filter((x) => x.http === 409).length,
      };
      expect(counts).toEqual({
        created: accepted,
        rejected: clients - accepted,
      });
      const after = await stockState(p.id);
      expect(after).toEqual({
        stock,
        held: accepted * quantity,
        available: stock - accepted * quantity,
        orders: accepted,
        holds: accepted,
        intents: accepted,
      });
      console.info(label, JSON.stringify({ counts, before, after }));
    },
    35_000,
  );

  standardIt(
    'R08 rejects the whole basket, groups duplicate SKU lines and issues no payment intent',
    async () => {
      const p = await createProduct(3),
        empty = await createProduct(0);
      const before = await stockState(p.id);
      const order = await checkout(primary, ++group, 0, [
        { productId: p.id, quantity: 1 },
        { productId: empty.id, quantity: 1 },
      ]);
      expect(order.http).toBe(409);
      expect(order.body.bankPayment).toBeUndefined();
      expect(await stockState(p.id)).toEqual(before);
      expect(await stockState(empty.id)).toEqual({
        stock: 0,
        held: 0,
        available: 0,
        orders: 0,
        holds: 0,
        intents: 0,
      });
      const duplicate = await checkout(primary, ++group, 0, [
        { productId: p.id, quantity: 2 },
        { productId: p.id, quantity: 2 },
      ]);
      expect(duplicate.http).toBe(409);
      expect(await stockState(p.id)).toEqual(before);
      console.info(
        'R08',
        JSON.stringify({
          http: [order.http, duplicate.http],
          before,
          after: await stockState(p.id),
        }),
      );
    },
  );

  standardIt(
    'C0 and C-IP reject unavailable products even before the checkout rate limit',
    async () => {
      const closed = await createProduct(0);
      await db.product.update({
        where: { id: closed.id },
        data: { status: 'OUT_OF_STOCK' },
      });
      const closedRequests = await Promise.all(
        [0, 1].map((i) =>
          checkout(primary, ++group, i, [
            { productId: closed.id, quantity: 1 },
          ]),
        ),
      );
      expect(closedRequests.map((r) => r.http)).toEqual([400, 400]);
      expect(await stockState(closed.id)).toMatchObject({
        orders: 0,
        holds: 0,
        intents: 0,
      });

      const item = await createProduct(1);
      const responses = await Promise.all(
        Array.from({ length: 12 }, (_, i) =>
          checkout(primary, group, i, [{ productId: item.id, quantity: 1 }], {
            ip: '10.98.0.1',
          }),
        ),
      );
      const http = responses.map((r) => r.http).sort();
      expect(http).toEqual([
        201,
        ...Array.from({ length: 9 }, () => 409),
        429,
        429,
      ]);
      const after = await stockState(item.id);
      expect(after).toEqual({
        stock: 1,
        held: 1,
        available: 0,
        orders: 1,
        holds: 1,
        intents: 1,
      });
      console.info(
        'C0/C-IP',
        JSON.stringify({
          closed: closedRequests.map((r) => r.http),
          http,
          after,
        }),
      );
    },
  );

  standardIt(
    'R09/R10 retries one order across processes, rejects changed payload, and blocks a second tab',
    async () => {
      const p = await createProduct(1),
        key = randomUUID(),
        g = ++group;
      const before = await stockState(p.id);
      const items = [{ productId: p.id, quantity: 1 }];
      const [a, b, c] = await Promise.all(
        [primary, secondary, primary].map((w) =>
          checkout(w, g, 0, items, { key }),
        ),
      );
      expect([a.http, b.http, c.http]).toEqual([201, 201, 201]);
      expect(new Set([a.body.id, b.body.id, c.body.id]).size).toBe(1);
      expect(b.body.bankPayment).toEqual(a.body.bankPayment);
      const changed = await checkout(
        secondary,
        ++group,
        0,
        [{ productId: p.id, quantity: 2 }],
        { key },
      );
      const newKey = await checkout(secondary, ++group, 0, items);
      const other = await request<Checkout | null>(
        primary,
        'GET',
        `/orders/me/pending-checkout?orderId=${a.body.id}`,
        customers[1],
      );
      expect([changed.http, newKey.http]).toEqual([409, 409]);
      expect(other.body).toBeNull();
      expect(await stockState(p.id)).toEqual({
        stock: 1,
        held: 1,
        available: 0,
        orders: 1,
        holds: 1,
        intents: 1,
      });
      console.info(
        'R09/R10',
        JSON.stringify({
          http: [a.http, b.http, c.http, changed.http, newKey.http],
          before,
          after: await stockState(p.id),
        }),
      );
    },
  );

  standardIt(
    'R12 serializes admin stock changes with checkout and R13 shares inventory for COD and Casso',
    async () => {
      const p = await createProduct(1);
      const before = await stockState(p.id);
      const [purchase, competitor, change] = await Promise.all([
        checkout(primary, ++group, 0, [{ productId: p.id, quantity: 1 }]),
        checkout(secondary, group, 1, [{ productId: p.id, quantity: 1 }]),
        request(secondary, 'POST', '/products', admin, {
          id: p.id,
          name: p.name,
          sku: p.sku,
          slug: p.slug,
          price: '10000',
          saleType: 'DIRECT_ORDER',
          status: 'ACTIVE',
          stock: 0,
          stockByStore: [{ storeId: `${tag}-store`, quantity: 0 }],
          images: [],
          models3D: [],
        }),
      ]);
      expect([201, 409]).toContain(change.http);
      const checkoutStatuses = [purchase.http, competitor.http];
      expect(checkoutStatuses.every((status) => status === 201 || status === 409)).toBe(true);
      const accepted = checkoutStatuses.filter((status) => status === 201).length;
      expect(accepted).toBeLessThanOrEqual(1);
      const after = await stockState(p.id);
      expect(after).toMatchObject({ stock: change.http === 201 ? 0 : 1, held: accepted, orders: accepted, intents: accepted });
      expect(after.held).toBeLessThanOrEqual(after.stock);
      const stock = await request(
        primary,
        'GET',
        `/warehouse/admin/inventory/${p.sku}`,
        admin,
      );
      const catalog = await request(primary, 'GET', `/products/${p.id}`);
      expect(stock.http).toBe(200);
      expect(stock.body).toMatchObject({
        onHand: after.stock,
        reserved: after.held,
        available: 0,
      });
      expect(catalog.http).toBe(200);
      expect(catalog.body).toMatchObject({
        stock: after.stock,
        reservedStock: after.held,
        availableStock: 0,
      });
      console.info(
        'R12',
        JSON.stringify({
          http: [purchase.http, competitor.http, change.http],
          before,
          after,
        }),
      );

      const q = await createProduct(1),
        g = ++group;
      const start = await stockState(q.id);
      const [cod, bank] = await Promise.all([
        checkout(primary, g, 0, [{ productId: q.id, quantity: 1 }], {
          method: 'COD',
        }),
        checkout(secondary, g, 1, [{ productId: q.id, quantity: 1 }]),
      ]);
      expect([cod.http, bank.http].sort()).toEqual([201, 409]);
      const end = await stockState(q.id);
      expect(end).toEqual({
        stock: 1,
        held: 1,
        available: 0,
        orders: 1,
        holds: 1,
        intents: bank.http === 201 ? 1 : 0,
      });
      const holds = await request<Array<{ orderId: string }>>(
        primary,
        'GET',
        '/warehouse/admin/reservations',
        admin,
      );
      expect(holds.http).toBe(200);
      const held = holds.body.find(
        (row) =>
          row.orderId === (bank.http === 201 ? bank.body.id : cod.body.id),
      );
      expect(held).toMatchObject({
        status: 'RESERVED',
        source: 'LOCAL',
        order: { items: [{ sku: q.sku, quantity: '1' }] },
      });
      expect(held).not.toHaveProperty('requestPayload');
      console.info(
        'R13',
        JSON.stringify({
          http: [cod.http, bank.http],
          before: start,
          after: end,
        }),
      );
    },
  );

  standardIt(
    'uses configuration changes only for orders created after the change',
    async () => {
      const settings = await db.siteSetting.findUnique({ where: { id: 1 } });
      const item = await createProduct(2);
      const items = [{ productId: item.id, quantity: 1 }];
      try {
        await db.siteSetting.upsert({
          where: { id: 1 },
          update: { paymentQrTimeoutSeconds: 300 },
          create: { id: 1, paymentQrTimeoutSeconds: 300 },
        });
        const first = await checkout(primary, ++group, 0, items);
        expect(first.http).toBe(201);
        const firstRemaining =
          Date.parse(first.body.paymentExpiresAt) - Date.now();
        expect(firstRemaining).toBeGreaterThan(297_000);
        expect(firstRemaining).toBeLessThanOrEqual(300_000);

        const config = await request(
          primary,
          'PATCH',
          '/site-settings',
          admin,
          { paymentQrTimeoutSeconds: 360 },
        );
        expect(config.http).toBe(200);
        const second = await checkout(secondary, ++group, 1, items);
        expect(second.http).toBe(201);
        const secondRemaining =
          Date.parse(second.body.paymentExpiresAt) - Date.now();
        expect(secondRemaining).toBeGreaterThan(357_000);
        expect(secondRemaining).toBeLessThanOrEqual(360_000);
        const original = await request<Checkout>(
          secondary,
          'GET',
          `/orders/me/pending-checkout?orderId=${first.body.id}`,
          customers[0],
        );
        expect(original.http).toBe(200);
        expect(original.body.paymentExpiresAt).toBe(
          first.body.paymentExpiresAt,
        );
        expect(original.body.bankPayment).toEqual(first.body.bankPayment);
        console.info(
          'SETTINGS',
          JSON.stringify({
            configuredSeconds: [300, 360],
            originalRetained: true,
            http: [first.http, config.http, second.http, original.http],
          }),
        );
      } finally {
        if (settings) {
          await db.siteSetting.update({
            where: { id: 1 },
            data: { paymentQrTimeoutSeconds: settings.paymentQrTimeoutSeconds },
          });
        } else {
          await db.siteSetting.deleteMany({ where: { id: 1 } });
        }
      }
    },
  );

  standardIt(
    'rejects forgeries, deduplicates 100 signed requests, reviews anomalies and records dispatch once',
    async () => {
      const p = await createProduct(1);
      const sale = await checkout(primary, ++group, 0, [
        { productId: p.id, quantity: 1 },
      ]);
      expect(sale.http).toBe(201);
      const qr = new URL(sale.body.bankPayment!.qrImageUrl);
      expect(qr.pathname).toContain(`970415-${recipient}`);
      expect(qr.searchParams.get('amount')).toBe('11000');
      expect(qr.searchParams.get('addInfo')).toBe(sale.body.bankPayment!.code);
      const event = transaction(sale.body.bankPayment!.code);
      const a = await webhook(primary, event, 'forged'),
        b = await webhook(primary, event, 'tampered');
      expect([a.http, b.http]).toEqual([401, 401]);
      const anomalies = [
        transaction(sale.body.bankPayment!.code, { amount: 10_999 }),
        transaction(sale.body.bankPayment!.code, { amount: 11_001 }),
        transaction(sale.body.bankPayment!.code, { description: 'SAI MA' }),
        transaction(sale.body.bankPayment!.code, { account: '000000000001' }),
      ];
      expect(
        (
          await Promise.all(anomalies.map((item) => webhook(primary, item)))
        ).map((r) => r.http),
      ).toEqual([200, 200, 200, 200]);
      const anomalyDb = await db.cassoWebhookEvent.findMany({
        where: {
          transactionId: { in: anomalies.map((e) => String(e.data.id)) },
        },
      });
      expect(anomalyDb.map((x) => x.outcome).sort()).toEqual([
        'INVALID_PAYMENT_CODE',
        'OVERPAID',
        'UNDERPAID',
        'WRONG_RECIPIENT',
      ]);
      const inbox = await request<Array<Record<string, unknown>>>(
        primary,
        'GET',
        '/orders/admin/casso-events',
        admin,
      );
      expect(inbox.http).toBe(200);
      expect(
        inbox.body.find(
          (x) => x.transactionId === String(anomalies[0].data.id),
        ),
      ).not.toHaveProperty('reference');
      const reviewPath = `/orders/admin/casso-events/${anomalies[0].data.id}/review`;
      expect(
        (
          await request(primary, 'PATCH', reviewPath, admin, {
            note: 'Đã đối chiếu chứng từ thử nghiệm.',
          })
        ).http,
      ).toBe(200);
      expect(
        (
          await request(primary, 'PATCH', reviewPath, admin, {
            note: 'Lặp lại',
          })
        ).http,
      ).toBe(409);
      expect(
        await db.auditLog.count({
          where: {
            entityId: String(anomalies[0].data.id),
            action: 'casso.event.review',
          },
        }),
      ).toBe(1);

      const before = await state(sale.body.id);
      const path = `/orders/admin/${sale.body.id}/status`;
      expect(
        (await request(primary, 'PATCH', path, staff, { status: 'PROCESSING' }))
          .http,
      ).toBe(400);
      const responses = await Promise.all(
        Array.from({ length: 100 }, (_, i) =>
          webhook(i % 2 ? primary : secondary, event),
        ),
      );
      expect(
        responses.filter((r) => r.http === 200 && r.body.success),
      ).toHaveLength(100);
      expect(
        await db.cassoWebhookEvent.count({
          where: { transactionId: String(event.data.id) },
        }),
      ).toBe(1);
      const paid = await state(sale.body.id);
      expect(paid).toMatchObject({
        payment: 'PAID',
        hold: 'CONSUMED',
        casso: 1,
        intent: ['CASSO/PAID'],
      });
      expect(await stockState(p.id)).toMatchObject({ stock: 0, held: 0, available: 0 });
      const other = transaction(sale.body.bankPayment!.code);
      expect((await webhook(primary, other)).http).toBe(200);
      expect(
        (
          await db.cassoWebhookEvent.findUniqueOrThrow({
            where: { transactionId: String(other.data.id) },
          })
        ).outcome,
      ).toBe('ORDER_NOT_PAYABLE');
      const statusPath = `/orders/me/${sale.body.id}/payment-status`;
      expect(
        (await request(primary, 'GET', statusPath, customers[0])).body,
      ).toMatchObject({ paymentStatus: 'PAID' });
      expect(
        (await request(primary, 'GET', statusPath, customers[1])).http,
      ).toBe(404);
      const adminOrders = await request<
        Array<{ id: string; paymentStatus: string }>
      >(primary, 'GET', '/orders/admin', admin);
      expect(
        adminOrders.body.filter((item) => item.id === sale.body.id),
      ).toEqual([expect.objectContaining({ paymentStatus: 'PAID' })]);
      expect(
        (await request(primary, 'PATCH', path, staff, { status: 'CANCELLED' }))
          .http,
      ).toBe(409);
      for (const status of [
        'PROCESSING',
        'AWAITING_PICKUP',
        'AWAITING_DELIVERY',
        'AWAITING_DELIVERY',
      ]) {
        expect(
          (await request(primary, 'PATCH', path, staff, { status })).http,
        ).toBe(200);
      }
      const shipped = await stockState(p.id);
      expect(shipped).toMatchObject({
        stock: 0,
        held: 0,
        available: 0,
        orders: 1,
      });
      expect((await state(sale.body.id)).hold).toBe('CONSUMED');
      console.info(
        'WEBHOOK x100',
        JSON.stringify({
          before,
          paid,
          http200: responses.length,
          shipped,
          anomalies: anomalyDb.map((x) => x.outcome),
        }),
      );
    },
    35_000,
  );

  standardIt(
    'matches the 10-unit acceptance flow through payment, completion and physical return',
    async () => {
      const product = await createProduct(10);
      const catalog = () => request(primary, 'GET', `/products/${product.id}`);
      expect((await catalog()).body).toMatchObject({
        stock: 10,
        reservedStock: 0,
        availableStock: 10,
      });
      const sale = await checkout(primary, ++group, 0, [
        { productId: product.id, quantity: 1 },
      ]);
      expect(sale.http).toBe(201);
      expect((await catalog()).body).toMatchObject({
        stock: 10,
        reservedStock: 1,
        availableStock: 9,
      });
      expect(
        (await webhook(primary, transaction(sale.body.bankPayment!.code))).http,
      ).toBe(200);
      expect((await catalog()).body).toMatchObject({
        stock: 9,
        reservedStock: 0,
        availableStock: 9,
      });
      for (const status of [
        'PROCESSING',
        'AWAITING_PICKUP',
        'AWAITING_DELIVERY',
        'SHIPPING',
        'COMPLETED',
      ])
        expect(
          (
            await request(
              primary,
              'PATCH',
              `/orders/admin/${sale.body.id}/status`,
              staff,
              { status },
            )
          ).http,
        ).toBe(200);
      expect((await catalog()).body).toMatchObject({
        stock: 9,
        reservedStock: 0,
        availableStock: 9,
      });
      const receipt = {
        receiptKey: randomUUID(),
        items: [
          {
            productId: product.id,
            quantity: 1,
            storeId: `${tag}-store`,
            condition: 'SELLABLE',
          },
        ],
      };
      const path = `/orders/admin/${sale.body.id}/return-receipts`;
      expect((await request(primary, 'POST', path, admin, receipt)).http).toBe(
        201,
      );
      expect(
        (await request(secondary, 'POST', path, admin, receipt)).http,
      ).toBe(201);
      expect((await catalog()).body).toMatchObject({
        stock: 10,
        reservedStock: 0,
        availableStock: 10,
        stockByStore: [{ storeId: `${tag}-store`, quantity: 10 }],
      });
    },
  );

  standardIt(
    'shows and reserves only availability from active stores',
    async () => {
      const inactiveId = `${tag}-inactive`;
      await db.showroom.create({
        data: {
          id: inactiveId,
          name: 'Ngừng hoạt động',
          address: 'Test',
          status: 'INACTIVE',
        },
      });
      showrooms.push(inactiveId);
      const product = await createProduct(10);
      await db.product.update({
        where: { id: product.id },
        data: {
          stockByStore: [
            { storeId: inactiveId, quantity: 8 },
            { storeId: `${tag}-store`, quantity: 2 },
          ],
        },
      });
      expect(
        (await request(primary, 'GET', `/products/${product.id}`)).body,
      ).toMatchObject({
        stock: 10,
        reservedStock: 0,
        physicalAvailableStock: 10,
        availableStock: 2,
        stockAvailabilityReason: 'INACTIVE_STORE',
      });
      expect(
        (
          await request(
            primary,
            'GET',
            `/warehouse/admin/inventory/${product.sku}`,
            admin,
          )
        ).body,
      ).toMatchObject({ onHand: 10, reserved: 0, available: 2 });
      expect(
        (
          await request<Array<{ id: number; availableStock: number }>>(
            primary,
            'GET',
            '/products/admin',
            admin,
          )
        ).body,
      ).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            id: product.id,
            stock: 10,
            availableStock: 2,
          }),
        ]),
      );
      expect(
        (
          await checkout(
            primary,
            ++group,
            0,
            [{ productId: product.id, quantity: 3 }],
            { method: 'COD' },
          )
        ).http,
      ).toBe(409);
      const sale = await checkout(
        primary,
        ++group,
        0,
        [{ productId: product.id, quantity: 2 }],
        { method: 'COD' },
      );
      expect(sale.http).toBe(201);
      expect(
        (await request(primary, 'GET', `/products/${product.id}`)).body,
      ).toMatchObject({
        stock: 10,
        reservedStock: 2,
        physicalAvailableStock: 8,
        availableStock: 0,
      });
      expect(
        (
          await db.warehouseReservation.findUniqueOrThrow({
            where: { orderId: sale.body.id },
          })
        ).requestPayload,
      ).toMatchObject({
        cmidAllocationV1: [
          { productId: product.id, storeId: `${tag}-store`, quantity: 2 },
        ],
      });
      expect(
        (
          await request(
            primary,
            'PATCH',
            `/orders/admin/${sale.body.id}/status`,
            staff,
            { status: 'CANCELLED' },
          )
        ).http,
      ).toBe(200);
      expect(
        (await request(primary, 'GET', `/products/${product.id}`)).body,
      ).toMatchObject({ stock: 10, reservedStock: 0, availableStock: 2 });
      await db.showroom.update({
        where: { id: `${tag}-store` },
        data: { status: 'INACTIVE' },
      });
      expect(
        (await request(primary, 'GET', `/products/${product.id}`)).body,
      ).toMatchObject({ stock: 10, reservedStock: 0, availableStock: 0 });
      await db.showroom.update({
        where: { id: `${tag}-store` },
        data: { status: 'ACTIVE' },
      });
    },
  );

  standardIt('allocates at checkout and handles partial returns, damage, duplicate receipts and concurrent staff', async () => {
    const storeA = `${tag}-a`, storeB = `${tag}-b`;
    await db.showroom.createMany({ data: [
      { id: storeA, name: 'Kho A', address: 'Test' }, { id: storeB, name: 'Kho B', address: 'Test' },
    ] });
    showrooms.push(storeA, storeB);
    const product = await createProduct(4);
    await db.product.update({ where: { id: product.id }, data: { stockByStore: [{ storeId: storeA, quantity: 2 }, { storeId: storeB, quantity: 2 }] } });
    const sale = await checkout(primary, ++group, 0, [{ productId: product.id, quantity: 3 }], { method: 'COD' });
    expect(sale.http).toBe(201);
    const hold = await db.warehouseReservation.findUniqueOrThrow({ where: { orderId: sale.body.id } });
    expect(hold.requestPayload).toMatchObject({ cmidAllocationV1: [{ productId: product.id, storeId: storeA, quantity: 2 }, { productId: product.id, storeId: storeB, quantity: 1 }] });
    expect(await stockState(product.id)).toMatchObject({ stock: 4, held: 3, available: 1 });
    expect((await request(primary, 'POST', '/products', admin, { id: product.id, sku: product.sku, name: product.name, slug: product.slug, price: '10000', saleType: 'DIRECT_ORDER', status: 'ACTIVE', stockByStore: [{ storeId: storeA, quantity: 1 }, { storeId: storeB, quantity: 3 }], images: [], models3D: [] })).http).toBe(409);
    const path = `/orders/admin/${sale.body.id}/status`;
    for (const status of ['PROCESSING', 'AWAITING_PICKUP', 'AWAITING_DELIVERY', 'AWAITING_DELIVERY']) expect((await request(primary, 'PATCH', path, staff, { status })).http).toBe(200);
    expect(await stockState(product.id)).toMatchObject({ stock: 1, held: 0, available: 1 });
    const receivedPath = `/orders/admin/${sale.body.id}/return-receipts`;
    const cancelPath = `/orders/admin/${sale.body.id}/cancel-after-return`;
    expect((await request(primary, 'GET', receivedPath, customers[0])).http).toBe(403);
    expect((await request(primary, 'POST', cancelPath, admin, { note: 'COD chưa thu tiền' })).http).toBe(409);
    const receipt = { receiptKey: randomUUID(), items: [{ productId: product.id, quantity: 1, storeId: storeB, condition: 'SELLABLE', note: 'Đủ điều kiện' }] };
    expect((await request(primary, 'POST', receivedPath, staff, receipt)).http).toBe(403);
    const duplicate = await Promise.all([request(primary, 'POST', receivedPath, admin, receipt), request(secondary, 'POST', receivedPath, admin, receipt)]);
    expect(duplicate.map((entry) => entry.http)).toEqual([201, 201]);
    expect(await stockState(product.id)).toMatchObject({ stock: 2, held: 0, available: 2 });
    expect((await request(primary, 'POST', receivedPath, admin, { ...receipt, items: [{ ...receipt.items[0], quantity: 2 }] })).http).toBe(409);
    expect((await request(primary, 'POST', receivedPath, admin, { receiptKey: randomUUID(), items: [{ ...receipt.items[0], condition: 'DAMAGED' }] })).http).toBe(201);
    expect(await stockState(product.id)).toMatchObject({ stock: 2, held: 0, available: 2 });
    const racing = await Promise.all([primary, secondary].map((worker) => request(worker, 'POST', receivedPath, admin, { receiptKey: randomUUID(), items: [{ ...receipt.items[0], storeId: storeA }] })));
    expect(racing.map((entry) => entry.http).sort()).toEqual([201, 409]);
    const summary = await request<{ items: Array<{ returned: number; remaining: number }> }>(primary, 'GET', receivedPath, admin);
    expect(summary.body.items).toEqual([expect.objectContaining({ returned: 3, remaining: 0 })]);
    expect(await stockState(product.id)).toMatchObject({ stock: 3, held: 0, available: 3 });
    expect((await db.product.findUniqueOrThrow({ where: { id: product.id } })).stockByStore).toEqual([{ storeId: storeA, quantity: 1 }, { storeId: storeB, quantity: 2 }]);
    expect(await db.auditLog.count({ where: { entityId: sale.body.id, action: 'inventory.return.receive' } })).toBe(3);
    expect((await request(primary, 'POST', cancelPath, admin, {})).http).toBe(400);
    expect((await request(primary, 'POST', cancelPath, admin, { note: 'Đã đối soát, COD chưa thu tiền' })).http).toBe(201);
    expect((await request(primary, 'POST', cancelPath, admin, { note: 'Thử lại' })).http).toBe(201);
    expect(await state(sale.body.id)).toMatchObject({ order: 'CANCELLED', payment: 'PENDING', hold: 'CONSUMED' });
    expect(await stockState(product.id)).toMatchObject({ stock: 3, held: 0, available: 3 });
    expect(await db.auditLog.count({ where: { entityId: sale.body.id, action: 'order.cancel.after-return' } })).toBe(1);
  });

  standardIt('reconciles only individually confirmed legacy holds and rolls back atomically', async () => {
    const { reconcileInTransaction } = (await import('../scripts/reconcile-confirmed-reservations.cjs')) as { reconcileInTransaction: (tx: Prisma.TransactionClient, targets: Array<{ id: string; reservationId: string; items: Array<[string, number]> }>, apply: boolean) => Promise<unknown> };
    const first = await createProduct(2), second = await createProduct(3), third = await createProduct(4);
    const sets = [[first, second], [second, third], [second, third]];
    const targets: Array<{ id: string; reservationId: string; items: Array<[string, number]> }> = [];
    for (const [index, items] of sets.entries()) {
      const id = `TEST-RECON-${randomUUID()}`, reservationId = `TEST-HOLD-${randomUUID()}`;
      await db.order.create({ data: {
        id, customerId: users[index], customerName: 'Kiểm thử', customerEmail: `${tag}-${index}@example.test`, customerPhone: '0900000000', address: 'Test',
        subtotal: 20000, vat: 2000, total: 22000, paymentMethod: 'BANK_TRANSFER', paymentStatus: 'PENDING', status: 'CANCELLED', legacyPaymentReviewRequired: true,
        items: { create: items.map((p) => ({ productId: p.id, productName: p.name, sku: p.sku, unitPrice: 10000, quantity: 1, lineTotal: 10000 })) },
        warehouseReservation: { create: { id: reservationId, requestId: `TEST-REQ-${randomUUID()}`, status: 'RESERVED', source: 'LOCAL', requestPayload: { mode: 'local' }, expiresAt: new Date(0) } },
      } });
      targets.push({ id, reservationId, items: items.map((p) => [p.sku, 1]) });
    }
    const before = await Promise.all([first, second, third].map((p) => stockState(p.id)));
    const run = (rollback: boolean) => db.$transaction(async (tx) => {
      await tx.$executeRaw`CREATE TEMP TABLE inventory_movements (order_id TEXT) ON COMMIT DROP`;
      const result = await reconcileInTransaction(tx, targets, true);
      if (rollback) throw new Error('INTENTIONAL_ROLLBACK');
      return result;
    });
    await expect(run(true)).rejects.toThrow('INTENTIONAL_ROLLBACK');
    expect(await Promise.all([first, second, third].map((p) => stockState(p.id)))).toEqual(before);
    for (const target of targets) expect(await state(target.id)).toMatchObject({ order: 'CANCELLED', payment: 'PENDING', hold: 'RESERVED' });
    await run(false);
    for (const target of targets) expect(await state(target.id)).toMatchObject({ order: 'CANCELLED', payment: 'FAILED', hold: 'RELEASED' });
    expect(await Promise.all([first, second, third].map((p) => stockState(p.id)))).toEqual(expect.arrayContaining([
      expect.objectContaining({ stock: 2, held: 0 }), expect.objectContaining({ stock: 3, held: 0 }), expect.objectContaining({ stock: 4, held: 0 }),
    ]));
    expect(await db.auditLog.count({ where: { entityId: { in: targets.map((target) => target.id) }, action: 'order.legacy-reconciliation.confirmed' } })).toBe(3);
  });

  standardIt('releases COD holds on cancellation and transfer holds on confirmed payment failure', async () => {
    const codProduct = await createProduct(1);
    const cod = await checkout(primary, ++group, 0, [{ productId: codProduct.id, quantity: 1 }], { method: 'COD' });
    expect(cod.http).toBe(201);
    expect(await stockState(codProduct.id)).toMatchObject({ stock: 1, held: 1, available: 0 });
    const cancelPath = `/orders/admin/${cod.body.id}/status`;
    const cancellations = await Promise.all([primary, secondary].map((worker) => request(worker, 'PATCH', cancelPath, staff, { status: 'CANCELLED' })));
    expect(cancellations.map((result) => result.http)).toEqual([200, 200]);
    expect(await state(cod.body.id)).toMatchObject({ order: 'CANCELLED', hold: 'RELEASED' });
    expect(await stockState(codProduct.id)).toMatchObject({ stock: 1, held: 0, available: 1 });

    const bankProduct = await createProduct(1);
    const bank = await checkout(primary, ++group, 1, [{ productId: bankProduct.id, quantity: 1 }]);
    expect(bank.http).toBe(201);
    const failurePath = `/orders/admin/${bank.body.id}/payment-status`;
    const failures = await Promise.all([primary, secondary].map((worker) => request(worker, 'PATCH', failurePath, admin, { status: 'FAILED' })));
    expect(failures.map((result) => result.http)).toEqual([200, 200]);
    expect(await state(bank.body.id)).toMatchObject({ order: 'PAYMENT_FAILED', payment: 'FAILED', hold: 'RELEASED', intent: ['CASSO/FAILED'] });
    expect(await stockState(bankProduct.id)).toMatchObject({ stock: 1, held: 0, available: 1 });
  });

  standardIt('consumes an allocated hold when an already-shipping COD order is completed', async () => {
    const product = await createProduct(2);
    const sale = await checkout(primary, ++group, 0, [{ productId: product.id, quantity: 1 }], { method: 'COD' });
    expect(sale.http).toBe(201);
    // Simulate an old inconsistent order only in the isolated test database.
    await db.order.update({ where: { id: sale.body.id }, data: { status: 'SHIPPING' } });
    expect(await stockState(product.id)).toMatchObject({ stock: 2, held: 1, available: 1 });
    expect((await request(primary, 'PATCH', `/orders/admin/${sale.body.id}/payment-status`, admin, { status: 'PAID' })).http).toBe(200);
    expect(await state(sale.body.id)).toMatchObject({ order: 'SHIPPING', payment: 'PAID', hold: 'RESERVED' });
    const path = `/orders/admin/${sale.body.id}/status`;
    expect((await request(primary, 'PATCH', path, staff, { status: 'COMPLETED' })).http).toBe(200);
    expect(await state(sale.body.id)).toMatchObject({ order: 'COMPLETED', payment: 'PAID', hold: 'CONSUMED', intent: ['MANUAL/PAID'] });
    expect(await stockState(product.id)).toMatchObject({ stock: 1, held: 0, available: 1 });
    expect((await request(primary, 'PATCH', path, staff, { status: 'COMPLETED' })).http).toBe(200);
    expect(await stockState(product.id)).toMatchObject({ stock: 1, held: 0, available: 1 });
  });

  standardIt('does not complete a shipping order when a legacy hold has no store allocation', async () => {
    const product = await createProduct(2);
    const sale = await checkout(primary, ++group, 0, [{ productId: product.id, quantity: 1 }], { method: 'COD' });
    expect(sale.http).toBe(201);
    await db.$transaction([
      db.order.update({ where: { id: sale.body.id }, data: { status: 'SHIPPING' } }),
      db.warehouseReservation.update({ where: { orderId: sale.body.id }, data: { requestPayload: { mode: 'local' } } }),
    ]);
    expect((await request(primary, 'PATCH', `/orders/admin/${sale.body.id}/status`, admin, { status: 'COMPLETED', confirmCodReceived: true })).http).toBe(409);
    expect(await state(sale.body.id)).toMatchObject({ order: 'SHIPPING', payment: 'PENDING', hold: 'RESERVED', intent: [] });
    expect(await stockState(product.id)).toMatchObject({ stock: 2, held: 1, available: 1 });
  });

  standardIt('atomically records COD collection on confirmed completion and rejects unauthorized or duplicate collection', async () => {
    const product = await createProduct(2);
    const sale = await checkout(primary, ++group, 0, [{ productId: product.id, quantity: 1 }], { method: 'COD' });
    expect(sale.http).toBe(201);
    const path = `/orders/admin/${sale.body.id}/status`;
    for (const status of ['PROCESSING', 'AWAITING_PICKUP', 'AWAITING_DELIVERY', 'SHIPPING']) expect((await request(primary, 'PATCH', path, staff, { status })).http).toBe(200);
    expect((await request(primary, 'PATCH', path, admin, { status: 'COMPLETED' })).http).toBe(409);
    expect((await request(primary, 'PATCH', path, staff, { status: 'COMPLETED', confirmCodReceived: true })).http).toBe(403);
    expect((await request(primary, 'PATCH', path, admin, { status: 'COMPLETED', confirmCodReceived: 'true' })).http).toBe(400);
    const results = await Promise.all([primary, secondary].map((worker) => request(worker, 'PATCH', path, admin, { status: 'COMPLETED', confirmCodReceived: true })));
    expect(results.map((result) => result.http)).toEqual([200, 200]);
    for (const result of results) expect(result.body).toMatchObject({ status: 'COMPLETED', paymentStatus: 'PAID' });
    expect(await state(sale.body.id)).toMatchObject({ order: 'COMPLETED', payment: 'PAID', hold: 'CONSUMED', intent: ['MANUAL/PAID'] });
    expect(await stockState(product.id)).toMatchObject({ stock: 1, held: 0, available: 1 });
    expect(await db.paymentTransaction.count({ where: { orderId: sale.body.id, provider: 'MANUAL', status: 'PAID' } })).toBe(1);
    expect((await request(primary, 'GET', `/orders/me/${sale.body.id}/payment-status`, customers[0])).body).toMatchObject({ status: 'COMPLETED', paymentStatus: 'PAID' });
    expect((await request<Array<{ id: string; status: string; paymentStatus: string }>>(primary, 'GET', '/orders/admin', admin)).body).toEqual(expect.arrayContaining([expect.objectContaining({ id: sale.body.id, status: 'COMPLETED', paymentStatus: 'PAID' })]));
  });

  standardIt('requires a verified Casso transaction before completing a transfer order', async () => {
    const product = await createProduct(1);
    const sale = await checkout(primary, ++group, 0, [{ productId: product.id, quantity: 1 }]);
    expect(sale.http).toBe(201);
    await db.order.update({ where: { id: sale.body.id }, data: { status: 'SHIPPING', paymentStatus: 'PAID' } });
    expect((await request(primary, 'PATCH', `/orders/admin/${sale.body.id}/status`, admin, { status: 'COMPLETED' })).http).toBe(409);
    expect((await db.order.findUniqueOrThrow({ where: { id: sale.body.id } })).status).toBe('SHIPPING');
    const validProduct = await createProduct(1);
    const valid = await checkout(primary, ++group, 1, [{ productId: validProduct.id, quantity: 1 }]);
    expect((await webhook(primary, transaction(valid.body.bankPayment!.code))).http).toBe(200);
    const path = `/orders/admin/${valid.body.id}/status`;
    for (const status of ['PROCESSING', 'AWAITING_PICKUP', 'AWAITING_DELIVERY', 'SHIPPING', 'COMPLETED']) expect((await request(primary, 'PATCH', path, staff, { status })).http).toBe(200);
    expect(await state(valid.body.id)).toMatchObject({ order: 'COMPLETED', payment: 'PAID', hold: 'CONSUMED' });
    expect(await stockState(validProduct.id)).toMatchObject({ stock: 0, held: 0 });
  });

  standardIt('rolls back COD completion if creating its payment receipt fails', async () => {
    const product = await createProduct(1);
    const sale = await checkout(primary, ++group, 0, [{ productId: product.id, quantity: 1 }], { method: 'COD' });
    const path = `/orders/admin/${sale.body.id}/status`;
    for (const status of ['PROCESSING', 'AWAITING_PICKUP', 'AWAITING_DELIVERY', 'SHIPPING']) expect((await request(primary, 'PATCH', path, staff, { status })).http).toBe(200);
    await db.paymentTransaction.create({ data: { id: `PAY-${randomUUID()}`, orderId: sale.body.id, provider: 'MANUAL', method: 'COD', providerRequestId: `MANUAL-PAY-${sale.body.id}`, amount: 11000, status: 'FAILED' } });
    expect((await request(primary, 'PATCH', path, admin, { status: 'COMPLETED', confirmCodReceived: true })).http).toBeGreaterThanOrEqual(400);
    expect(await state(sale.body.id)).toMatchObject({ order: 'SHIPPING', payment: 'PENDING', hold: 'CONSUMED', intent: ['MANUAL/FAILED'] });
    expect(await db.paymentTransaction.count({ where: { orderId: sale.body.id, status: 'PAID' } })).toBe(0);
    expect(await db.orderStatusHistory.count({ where: { orderId: sale.body.id, toStatus: 'COMPLETED' } })).toBe(0);
    expect(await stockState(product.id)).toMatchObject({ stock: 0, held: 0 });
  });

  standardIt('does not deduct COD again when paid, shipped and completed', async () => {
    const product = await createProduct(2);
    const sale = await checkout(primary, ++group, 0, [{ productId: product.id, quantity: 1 }], { method: 'COD' });
    expect(sale.http).toBe(201);
    const path = `/orders/admin/${sale.body.id}/status`;
    for (const status of ['PROCESSING', 'AWAITING_PICKUP', 'AWAITING_DELIVERY']) expect((await request(primary, 'PATCH', path, staff, { status })).http).toBe(200);
    expect(await stockState(product.id)).toMatchObject({ stock: 1, held: 0, available: 1 });
    expect((await request(primary, 'PATCH', `/orders/admin/${sale.body.id}/payment-status`, admin, { status: 'PAID' })).http).toBe(200);
    for (const status of ['SHIPPING', 'COMPLETED']) expect((await request(primary, 'PATCH', path, staff, { status })).http).toBe(200);
    expect(await stockState(product.id)).toMatchObject({ stock: 1, held: 0, available: 1 });
    expect(await state(sale.body.id)).toMatchObject({ order: 'COMPLETED', payment: 'PAID', hold: 'CONSUMED' });
  });

  standardIt('keeps refund separate from goods receipt before cancelling a paid transfer', async () => {
    const product = await createProduct(1);
    const sale = await checkout(primary, ++group, 0, [{ productId: product.id, quantity: 1 }]);
    expect(sale.http).toBe(201);
    expect((await webhook(primary, transaction(sale.body.bankPayment!.code))).http).toBe(200);
    expect(await stockState(product.id)).toMatchObject({ stock: 0, held: 0 });
    const refund = await request<{ refunds: Array<{ id: string }> }>(primary, 'POST', `/orders/admin/${sale.body.id}/refunds`, admin, { amount: 11000, reason: 'Test' });
    expect(refund.http).toBe(201);
    const refundPath = `/orders/admin/refunds/${refund.body.refunds[0].id}/status`;
    for (const status of ['APPROVED', 'PROCESSING']) expect((await request(primary, 'PATCH', refundPath, admin, { status })).http).toBe(200);
    expect((await request(primary, 'PATCH', refundPath, admin, { status: 'COMPLETED', proof: `PROOF-${randomUUID()}` })).http).toBe(200);
    expect(await stockState(product.id)).toMatchObject({ stock: 0, held: 0 });
    const cancelPath = `/orders/admin/${sale.body.id}/cancel-after-return`;
    expect((await request(primary, 'POST', cancelPath, admin, { note: 'Đã hoàn tiền' })).http).toBe(409);
    expect((await request(primary, 'POST', `/orders/admin/${sale.body.id}/return-receipts`, admin, { receiptKey: randomUUID(), items: [{ productId: product.id, quantity: 1, storeId: `${tag}-store`, condition: 'SELLABLE' }] })).http).toBe(201);
    expect(await stockState(product.id)).toMatchObject({ stock: 1, held: 0 });
    expect((await request(primary, 'POST', cancelPath, admin, { note: 'Đã xác nhận chứng từ hoàn tiền' })).http).toBe(201);
    expect(await state(sale.body.id)).toMatchObject({ order: 'CANCELLED', payment: 'REFUNDED', hold: 'CONSUMED' });
  });

  standardIt('blocks a legacy unallocated hold from being consumed or silently allocated', async () => {
    const product = await createProduct(2);
    const sale = await checkout(primary, ++group, 0, [{ productId: product.id, quantity: 1 }], { method: 'COD' });
    expect(sale.http).toBe(201);
    await db.warehouseReservation.update({ where: { orderId: sale.body.id }, data: { requestPayload: { mode: 'local' } } });
    const save = { id: product.id, sku: product.sku, name: product.name, slug: product.slug, price: '10000', saleType: 'DIRECT_ORDER', status: 'ACTIVE', stockByStore: [{ storeId: `${tag}-store`, quantity: 2 }], images: [], models3D: [] };
    expect((await request(primary, 'POST', '/products', admin, save)).http).toBe(201);
    expect((await request(primary, 'POST', '/products', admin, { ...save, stockByStore: [{ storeId: `${tag}-store`, quantity: 3 }] })).http).toBe(409);
    expect((await checkout(secondary, ++group, 1, [{ productId: product.id, quantity: 1 }], { method: 'COD' })).http).toBe(409);
    const path = `/orders/admin/${sale.body.id}/status`;
    for (const status of ['PROCESSING', 'AWAITING_PICKUP']) expect((await request(primary, 'PATCH', path, staff, { status })).http).toBe(200);
    expect((await request(primary, 'PATCH', path, staff, { status: 'AWAITING_DELIVERY' })).http).toBe(409);
    expect(await stockState(product.id)).toMatchObject({ stock: 2, held: 1 });
  });

  standardIt('deducts a two-decimal COD order across stores exactly once', async () => {
    const storeA = `${tag}-fraction-a`, storeB = `${tag}-fraction-b`;
    await db.showroom.createMany({ data: [{ id: storeA, name: 'Test A', address: 'Test' }, { id: storeB, name: 'Test B', address: 'Test' }] });
    showrooms.push(storeA, storeB);
    const product = await createProduct(2.5);
    expect((await request(secondary, 'POST', '/products', admin, {
      id: product.id, sku: product.sku, name: product.name, slug: product.slug,
      price: '10000', saleType: 'DIRECT_ORDER', status: 'ACTIVE',
      stockByStore: [{ storeId: storeA, quantity: 0.5 }, { storeId: storeB, quantity: 2 }],
      images: [], models3D: [],
    })).http).toBe(201);
    const sale = await checkout(primary, ++group, 0, [{ productId: product.id, quantity: 1 }], { method: 'COD' });
    expect(sale.http).toBe(201);
    // Checkout itself accepts integers; simulate a fractional quotation order in the isolated DB.
    await db.orderItem.updateMany({ where: { orderId: sale.body.id }, data: { quantity: 0.75 } });
    await db.warehouseReservation.update({ where: { orderId: sale.body.id }, data: { requestPayload: { mode: 'local', cmidAllocationV1: [{ productId: product.id, storeId: storeB, quantity: 0.75 }] } } });
    expect(await stockState(product.id)).toMatchObject({ stock: 2.5, held: 0.75, available: 1.75 });
    const path = `/orders/admin/${sale.body.id}/status`;
    for (const status of ['PROCESSING', 'AWAITING_PICKUP', 'AWAITING_DELIVERY', 'AWAITING_DELIVERY']) {
      expect((await request(primary, 'PATCH', path, staff, { status })).http).toBe(200);
    }
    expect(await stockState(product.id)).toMatchObject({ stock: 1.75, held: 0, available: 1.75 });
    expect((await db.product.findUniqueOrThrow({ where: { id: product.id } })).stockByStore).toEqual([
      { storeId: storeA, quantity: 0.5 }, { storeId: storeB, quantity: 1.25 },
    ]);
  });

  standardIt('records an inventory exception without partially deducting a paid basket', async () => {
    const first = await createProduct(1);
    const second = await createProduct(1);
    const sale = await checkout(primary, ++group, 0, [
      { productId: first.id, quantity: 1 },
      { productId: second.id, quantity: 1 },
    ]);
    expect(sale.http).toBe(201);
    // Simulate an inconsistent external change only in this isolated test DB.
    await db.product.update({ where: { id: second.id }, data: { stock: 0 } });
    const event = transaction(sale.body.bankPayment!.code, { amount: 22_000 });
    expect((await webhook(primary, event)).http).toBe(200);
    expect((await db.cassoWebhookEvent.findUniqueOrThrow({ where: { transactionId: String(event.data.id) } })).outcome).toBe('INVENTORY_UNAVAILABLE');
    expect(await state(sale.body.id)).toMatchObject({ payment: 'PENDING', hold: 'RESERVED' });
    expect(await stockState(first.id)).toMatchObject({ stock: 1, held: 1, available: 0 });
    expect(await stockState(second.id)).toMatchObject({ stock: 0, held: 1 });
  });

  standardIt(
    'releases an unpaid customer cancellation once and closes the intent on manual payment',
    async () => {
      const p = await createProduct(1);
      const items = [{ productId: p.id, quantity: 1 }];
      const first = await checkout(primary, ++group, 0, items);
      const before = await stockState(p.id);
      const path = `/orders/me/${first.body.id}/cancel`;
      expect((await request(primary, 'PATCH', path, customers[1])).http).toBe(
        404,
      );
      const cancels = await Promise.all(
        [primary, secondary].map((w) =>
          request(w, 'PATCH', path, customers[0]),
        ),
      );
      expect(cancels.map((x) => x.http)).toEqual([200, 200]);
      const released = await state(first.body.id);
      expect(released).toMatchObject({
        order: 'CANCELLED',
        payment: 'FAILED',
        hold: 'RELEASED',
        intent: ['CASSO/FAILED'],
      });
      expect(
        await db.orderStatusHistory.count({
          where: { orderId: first.body.id, toStatus: 'CANCELLED' },
        }),
      ).toBe(1);

      const second = await checkout(secondary, ++group, 1, items);
      expect(second.http).toBe(201);
      expect(
        (
          await request(
            primary,
            'PATCH',
            `/orders/admin/${second.body.id}/payment-status`,
            admin,
            { status: 'PAID' },
          )
        ).http,
      ).toBe(200);
      const after = await state(second.body.id);
      expect(after).toMatchObject({
        payment: 'PAID',
        hold: 'CONSUMED',
        intent: ['CASSO/FAILED', 'MANUAL/PAID'],
      });
      const incoming = transaction(second.body.bankPayment!.code);
      expect((await webhook(primary, incoming)).http).toBe(200);
      expect(
        (
          await db.cassoWebhookEvent.findUniqueOrThrow({
            where: { transactionId: String(incoming.data.id) },
          })
        ).outcome,
      ).toBe('ORDER_NOT_PAYABLE');
      expect(await state(second.body.id)).toEqual(after);
      console.info(
        'CANCEL + MANUAL',
        JSON.stringify({ before, released, after }),
      );
    },
  );

  async function waitForBlock(tx: Prisma.TransactionClient) {
    for (let i = 0; i < 30; i++) {
      await wait(25);
      await tx.$executeRaw`SELECT pg_stat_clear_snapshot()`;
      const [row] = await tx.$queryRaw<Array<{ blocked: boolean }>>`
        SELECT EXISTS (SELECT FROM pg_stat_activity
        WHERE datname = current_database() AND pg_backend_pid() = ANY(pg_blocking_pids(pid))) AS blocked
      `;
      if (row.blocked) return;
    }
    throw new Error(
      'Expected the competing transaction to wait for our row lock.',
    );
  }

  standardIt(
    'P07 rereads the reservation after obtaining the order lock',
    async () => {
      const p = await createProduct(1);
      const created = await checkout(primary, ++group, 0, [
        { productId: p.id, quantity: 1 },
      ]);
      const id = created.body.id;
      const before = await state(id);
      const incoming = transaction(created.body.bankPayment!.code);
      let receipt!: ReturnType<typeof webhook>;
      await db.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM orders WHERE id = ${id} FOR UPDATE`;
        receipt = webhook(secondary, incoming);
        await waitForBlock(tx);
        await tx.warehouseReservation.update({
          where: { orderId: id },
          data: { status: 'RELEASED' },
        });
      });
      expect((await receipt).http).toBe(200);
      const after = await state(id);
      expect(after).toMatchObject({
        payment: 'PENDING',
        hold: 'RELEASED',
        casso: 0,
      });
      const event = await db.cassoWebhookEvent.findUniqueOrThrow({
        where: { transactionId: String(incoming.data.id) },
      });
      expect(event.outcome).toBe('RESERVATION_UNAVAILABLE');
      console.info(
        'P07',
        JSON.stringify({ http: 200, before, after, outcome: event.outcome }),
      );
    },
  );

  standardIt(
    'P05/P06 keeps time or reservation exceptions available for review',
    async () => {
      const good = await createProduct(1),
        held = await createProduct(1);
      const [a, b] = await Promise.all([
        checkout(primary, ++group, 0, [{ productId: good.id, quantity: 1 }]),
        checkout(secondary, ++group, 1, [{ productId: held.id, quantity: 1 }]),
      ]);
      const transfer = new Date();
      const cutoff = new Date(transfer.getTime() + 250);
      await db.order.update({
        where: { id: a.body.id },
        data: { paymentExpiresAt: cutoff },
      });
      await db.warehouseReservation.update({
        where: { orderId: b.body.id },
        data: { expiresAt: new Date(0) },
      });
      await wait(270);
      const events = [
        transaction(a.body.bankPayment!.code, { date: transfer }),
        transaction(b.body.bankPayment!.code),
      ];
      expect(
        (await Promise.all(events.map((event) => webhook(primary, event)))).map(
          (r) => r.http,
        ),
      ).toEqual([200, 200]);
      const stored = await db.cassoWebhookEvent.findMany({
        where: {
          transactionId: { in: events.map((event) => String(event.data.id)) },
        },
      });
      expect(stored.map((row) => row.outcome).sort()).toEqual([
        'EXPIRED',
        'RESERVATION_UNAVAILABLE',
      ]);
      for (const order of [a, b])
        expect(await state(order.body.id)).toMatchObject({
          payment: 'PENDING',
          hold: 'RESERVED',
          casso: 0,
        });
      expect(await expire(primary)).toBe(1);
      console.info(
        'P05/P06',
        JSON.stringify({
          http: [200, 200],
          outcomes: stored.map((row) => row.outcome),
        }),
      );
    },
  );

  standardIt(
    'serializes expiry and webhook when expiry wins and when webhook wins',
    async () => {
      const p = await createProduct(1);
      const order = await checkout(primary, ++group, 0, [
        { productId: p.id, quantity: 1 },
      ]);
      const id = order.body.id;
      const late = transaction(order.body.bankPayment!.code);
      await db.order.update({
        where: { id },
        data: { paymentExpiresAt: new Date(Date.now() - 10) },
      });
      let expires!: ReturnType<typeof expire>;
      let receipt!: ReturnType<typeof webhook>;
      await db.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM orders WHERE id = ${id} FOR UPDATE`;
        expires = expire(primary);
        await waitForBlock(tx);
        receipt = webhook(secondary, late);
        await wait(50);
      });
      expect(await expires).toBe(1);
      expect((await receipt).http).toBe(200);
      const expiryWins = await state(id);
      expect(expiryWins).toMatchObject({
        payment: 'FAILED',
        hold: 'RELEASED',
        system: 1,
        casso: 0,
      });

      const next = await checkout(primary, ++group, 1, [
        { productId: p.id, quantity: 1 },
      ]);
      const nextId = next.body.id;
      const incoming = transaction(next.body.bankPayment!.code);
      const cutoff = new Date(Date.now() + 1_200);
      await db.order.update({
        where: { id: nextId },
        data: { paymentExpiresAt: cutoff },
      });
      await db.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM payment_transactions WHERE "orderId" = ${nextId} FOR UPDATE`;
        receipt = webhook(primary, incoming);
        // Webhook has locked Order and Reservation and verified the deadline.
        // Its intent write is blocked until this external row lock is released.
        await waitForBlock(tx);
        await wait(Math.max(0, cutoff.getTime() - Date.now() + 40));
        expires = expire(secondary);
        await wait(70);
      });
      expect((await receipt).http).toBe(200);
      expect(await expires).toBe(0);
      const webhookWins = await state(nextId);
      expect(webhookWins).toMatchObject({
        payment: 'PAID',
        hold: 'CONSUMED',
        system: 0,
        casso: 1,
      });
      expect(
        (
          await db.cassoWebhookEvent.findUniqueOrThrow({
            where: { transactionId: String(late.data.id) },
          })
        ).outcome,
      ).toBe('EXPIRED');
      console.info('EXPIRY RACE', JSON.stringify({ expiryWins, webhookWins }));
    },
    15_000,
  );

  standardIt.each(['cancel', 'webhook'] as const)(
    'serializes staff cancellation and signed webhook with %s first',
    async (winner) => {
      const p = await createProduct(1);
      const order = await checkout(primary, ++group, 0, [
        { productId: p.id, quantity: 1 },
      ]);
      const id = order.body.id;
      const incoming = transaction(order.body.bankPayment!.code);
      const cancel = () =>
        request(secondary, 'PATCH', `/orders/admin/${id}/status`, staff, {
          status: 'CANCELLED',
        });
      const pay = () => webhook(primary, incoming);
      let tasks!: [ReturnType<typeof cancel>, ReturnType<typeof pay>];
      await db.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM orders WHERE id = ${id} FOR UPDATE`;
        if (winner === 'cancel') {
          const first = cancel();
          await waitForBlock(tx);
          tasks = [first, pay()];
        } else {
          const first = pay();
          await waitForBlock(tx);
          tasks = [cancel(), first];
        }
        await wait(50);
      });
      const [cancelled, paid] = await Promise.all(tasks);
      const after = await state(id);
      expect(paid.http).toBe(200);
      if (winner === 'cancel') {
        expect(cancelled.http).toBe(200);
        expect(after).toMatchObject({
          order: 'CANCELLED',
          payment: 'FAILED',
          hold: 'RELEASED',
          casso: 0,
        });
      } else {
        expect(cancelled.http).toBe(409);
        expect(after).toMatchObject({
          order: 'PENDING_CONFIRMATION',
          payment: 'PAID',
          hold: 'CONSUMED',
          casso: 1,
        });
      }
      console.info(
        'ADMIN RACE',
        JSON.stringify({ winner, http: [cancelled.http, paid.http], after }),
      );
    },
  );

  standardIt(
    'requires manual refund evidence before releasing a paid order and does not expire COD',
    async () => {
      const p = await createProduct(1);
      const items = [{ productId: p.id, quantity: 1 }];
      const sale = await checkout(primary, ++group, 0, items);
      const id = sale.body.id;
      expect(
        (await webhook(primary, transaction(sale.body.bankPayment!.code))).http,
      ).toBe(200);
      expect(
        (
          await request(primary, 'PATCH', `/orders/admin/${id}/status`, staff, {
            status: 'CANCELLED',
          })
        ).http,
      ).toBe(409);
      const refund = await request<{ refunds: Array<{ id: string }> }>(
        primary,
        'POST',
        `/orders/admin/${id}/refunds`,
        admin,
        { amount: 11_000, reason: 'Kiểm thử chứng từ hoàn tiền' },
      );
      expect(refund.http).toBe(201);
      const path = `/orders/admin/refunds/${refund.body.refunds[0].id}/status`;
      for (const status of ['APPROVED', 'PROCESSING'])
        expect(
          (await request(primary, 'PATCH', path, admin, { status })).http,
        ).toBe(200);
      expect(
        (await request(primary, 'PATCH', path, admin, { status: 'COMPLETED' }))
          .http,
      ).toBe(400);
      expect(
        (
          await request(primary, 'PATCH', path, admin, {
            status: 'COMPLETED',
            proof: 'TEST-' + randomUUID(),
          })
        ).http,
      ).toBe(200);
      const refunded = await state(id);
      expect(refunded).toMatchObject({
        payment: 'REFUNDED',
        order: 'PENDING_CONFIRMATION',
        hold: 'CONSUMED',
        intent: ['CASSO/REFUNDED'],
      });
      expect(await stockState(p.id)).toMatchObject({ stock: 0, held: 0, available: 0 });
      const codProduct = await createProduct(1);
      const cod = await checkout(primary, ++group, 1, [{ productId: codProduct.id, quantity: 1 }], { method: 'COD' });
      expect(cod.http).toBe(201);
      expect(cod.body.paymentExpiresAt).toBeNull();
      await expire(primary);
      const codState = await state(cod.body.id);
      expect(codState).toMatchObject({
        order: 'PENDING_CONFIRMATION',
        hold: 'RESERVED',
        intent: [],
      });
      console.info('REFUND/COD', JSON.stringify({ refunded, cod: codState }));
    },
  );

  standardIt(
    'lets only the super admin select any order status and dispatches a hold once',
    async () => {
      const product = await createProduct(2);
      const sale = await checkout(primary, ++group, 0, [
        { productId: product.id, quantity: 1 },
      ]);
      expect(
        (await webhook(primary, transaction(sale.body.bankPayment!.code))).http,
      ).toBe(200);
      const path = `/orders/admin/${sale.body.id}/status`;
      expect(
        (await request(primary, 'PATCH', path, staff, { status: 'COMPLETED' }))
          .http,
      ).toBe(400);
      expect(
        (await request(primary, 'PATCH', path, staff, { status: 'PROCESSING' }))
          .http,
      ).toBe(200);

      for (const status of [
        'COMPLETED',
        'PENDING_PAYMENT',
        'PENDING_CONFIRMATION',
        'AWAITING_PICKUP',
        'AWAITING_DELIVERY',
        'SHIPPING',
        'RETURNED',
        'PROCESSING',
        'COMPLETED',
      ]) {
        expect(
          await request(primary, 'PATCH', path, admin, { status }),
        ).toMatchObject({
          http: 200,
          body: { status, paymentStatus: 'PAID' },
        });
      }
      expect(await stockState(product.id)).toMatchObject({ stock: 1, held: 0 });
      expect(await state(sale.body.id)).toMatchObject({
        hold: 'CONSUMED',
        casso: 1,
      });
    },
  );

  standardIt(
    'keeps other orders’ stock reserved when the super admin dispatches an order with a released hold',
    async () => {
      const product = await createProduct(1);
      const items = [{ productId: product.id, quantity: 1 }];
      const first = await checkout(primary, ++group, 0, items, {
        method: 'COD',
      });
      expect(first.http).toBe(201);
      const path = `/orders/admin/${first.body.id}/status`;
      expect(
        (await request(primary, 'PATCH', path, admin, { status: 'RETURNED' }))
          .http,
      ).toBe(200);
      const second = await checkout(primary, ++group, 1, items, {
        method: 'COD',
      });
      expect(second.http).toBe(201);
      expect(
        (await request(primary, 'PATCH', path, admin, { status: 'SHIPPING' }))
          .http,
      ).toBe(409);
      expect(await state(first.body.id)).toMatchObject({
        order: 'RETURNED',
        hold: 'RELEASED',
      });
      expect(await state(second.body.id)).toMatchObject({ hold: 'RESERVED' });
      expect(await stockState(product.id)).toMatchObject({ stock: 1, held: 1 });
    },
  );

  standardIt(
    'preserves a historical transfer hold until an Admin records no receipt',
    async () => {
      const item = await createProduct(1);
      const created = await checkout(primary, ++group, 0, [
        { productId: item.id, quantity: 1 },
      ]);
      expect(created.http).toBe(201);
      const id = created.body.id;
      await db.$transaction([
        db.order.update({
          where: { id },
          data: {
            checkoutKey: null,
            checkoutFingerprint: null,
            paymentExpiresAt: new Date(0),
            legacyPaymentReviewRequired: true,
          },
        }),
        db.paymentTransaction.deleteMany({ where: { orderId: id } }),
      ]);
      const adminPath = `/orders/admin/${id}/status`;
      expect(await expire(primary)).toBe(0);
      expect(await expire(secondary)).toBe(0);
      expect(
        (
          await request(
            primary,
            'PATCH',
            `/orders/me/${id}/cancel`,
            customers[0],
          )
        ).http,
      ).toBe(409);
      expect(
        (
          await request(
            primary,
            'PATCH',
            `/orders/admin/${id}/payment-status`,
            admin,
            { status: 'FAILED' },
          )
        ).http,
      ).toBe(409);
      expect(
        (
          await request(primary, 'PATCH', adminPath, staff, {
            status: 'CANCELLED',
          })
        ).http,
      ).toBe(409);
      expect(
        await request(primary, 'PATCH', adminPath, admin, {
          status: 'CANCELLED',
        }),
      ).toMatchObject({
        http: 409,
      });
      expect(
        (
          await checkout(secondary, ++group, 1, [
            { productId: item.id, quantity: 1 },
          ])
        ).http,
      ).toBe(409);
      expect(await stockState(item.id)).toMatchObject({
        held: 1,
        available: 0,
      });

      const body = {
        status: 'CANCELLED',
        note: 'Đã kiểm tra sao kê thử nghiệm, không có khoản thu.',
      };
      const settled = await Promise.all(
        [primary, secondary].map((worker) =>
          request(worker, 'PATCH', adminPath, admin, body),
        ),
      );
      expect(settled.map((response) => response.http)).toEqual([200, 200]);
      expect(await state(id)).toMatchObject({
        order: 'CANCELLED',
        payment: 'FAILED',
        hold: 'RELEASED',
        system: 0,
        intent: [],
      });
      expect(
        await db.order.findUnique({
          where: { id },
          select: { legacyPaymentReviewRequired: true },
        }),
      ).toEqual({ legacyPaymentReviewRequired: false });
      expect(
        await db.orderStatusHistory.count({
          where: {
            orderId: id,
            toStatus: 'CANCELLED',
            note: { contains: 'chưa nhận tiền' },
          },
        }),
      ).toBe(1);
      expect(await stockState(item.id)).toMatchObject({
        stock: 1,
        held: 0,
        available: 1,
      });
    },
  );

  clockIt(
    'releases after 300 real seconds without a browser, across a restart and multiple sweeps',
    async () => {
      const p = await createProduct(1);
      const before = await stockState(p.id);
      const items = [{ productId: p.id, quantity: 1 }];
      const created = await checkout(primary, ++group, 0, items);
      expect(created.http).toBe(201);
      const id = created.body.id;
      const initial = await state(id);
      expect(
        (Date.parse(initial.deadline!) - Date.now()) / 1000,
      ).toBeGreaterThan(297);
      const bBefore = await checkout(secondary, ++group, 1, items);
      expect(bBefore.http).toBe(409);
      const priorPid = primary.proc.pid;
      await stopWorker(primary);
      primary = await startWorker(true);
      expect(primary.proc.pid).not.toBe(priorPid);
      const resumed = await request<Checkout>(
        primary,
        'GET',
        `/orders/me/pending-checkout?orderId=${id}`,
        customers[0],
      );
      expect(resumed.body.bankPayment).toEqual(created.body.bankPayment);
      expect(resumed.body.paymentExpiresAt).toBe(initial.deadline);
      await wait(Math.max(0, Date.parse(initial.deadline!) - Date.now() + 500));
      for (let i = 0; i < 12 && (await state(id)).hold !== 'RELEASED'; i++)
        await wait(450);
      const expired = await state(id);
      expect(expired).toMatchObject({
        order: 'PAYMENT_FAILED',
        payment: 'FAILED',
        hold: 'RELEASED',
        system: 1,
        intent: ['CASSO/FAILED'],
      });
      const repeated = await Promise.all([expire(primary), expire(secondary)]);
      expect(repeated).toEqual([0, 0]);
      const bAfter = await checkout(secondary, ++group, 1, items);
      expect(bAfter.http).toBe(201);
      const late = transaction(created.body.bankPayment!.code);
      expect((await webhook(primary, late)).http).toBe(200);
      const outcome = await db.cassoWebhookEvent.findUniqueOrThrow({
        where: { transactionId: String(late.data.id) },
      });
      expect(outcome.outcome).toBe('EXPIRED');
      expect((await state(id)).casso).toBe(0);
      console.info(
        'CLOCK',
        JSON.stringify({
          before,
          initial,
          expired,
          repeated,
          after: await stockState(p.id),
          http: [created.http, bBefore.http, resumed.http, bAfter.http, 200],
          late: outcome.outcome,
        }),
      );
    },
    335_000,
  );
});
