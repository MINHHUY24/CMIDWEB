import { type INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { randomBytes, randomUUID } from 'node:crypto';
import request from 'supertest';
import type { App } from 'supertest/types';
import { createApiApp } from '../src/main';
import { PrismaService } from '../src/prisma/prisma.service';

const testUrl = process.env.PRODUCT_SAVE_TEST_DATABASE_URL;
const suite = testUrl ? describe : describe.skip;

suite('Product save over HTTP and isolated PostgreSQL', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let server: App;
  let token: string;
  let userId: number;
  let categoryId: number;
  const productIds: number[] = [];
  const originalEnv = { ...process.env };
  const suffix = randomUUID();
  const secret = randomBytes(32).toString('hex');
  const payload = {
    sku: `save-${suffix}`,
    name: 'Gạch thử nghiệm',
    slug: `save-${suffix}`,
    price: '100000',
    unit: 'thùng',
    saleType: 'DIRECT_ORDER',
    status: 'ACTIVE',
    stock: 4,
    stockByStore: [],
    images: [
      {
        imageUrl: 'https://example.test/tile.webp',
        isPrimary: true,
        sortOrder: 0,
      },
    ],
    models3D: [
      {
        modelUrl: `https://example.test/${suffix}.glb`,
        mobileReady: true,
        isActive: true,
      },
    ],
    technicalSpecifications: [{ label: 'Quy cách', value: '60 × 60 cm' }],
  };
  const config = {
    method: 'AREA',
    unit: 'thùng',
    coveragePerUnit: 1.44,
    wastePercent: 10,
  };

  beforeAll(async () => {
    const url = new URL(testUrl!);
    if (
      !['localhost', '127.0.0.1'].includes(url.hostname) ||
      !/^\/(?:cmid_product_save_test\w*|cmid_casso_test_lifecycle_\d+)$/.test(
        url.pathname,
      )
    ) {
      throw new Error(
        'PRODUCT_SAVE_TEST_DATABASE_URL must reference a dedicated local product-save or lifecycle test database.',
      );
    }
    Object.assign(process.env, {
      NODE_ENV: 'test',
      DATABASE_URL: testUrl,
      WAREHOUSE_MODE: 'local',
      JWT_ACCESS_SECRET: secret,
      JWT_REFRESH_SECRET: randomBytes(32).toString('hex'),
      GOOGLE_CLIENT_ID: 'product-test.apps.googleusercontent.com',
      CORS_ORIGINS: 'http://localhost:5173',
      CASSO_WEBHOOK_MODE: 'test',
    });
    app = await createApiApp();
    await app.init();
    prisma = app.get(PrismaService);
    server = app.getHttpServer() as App;
    const user = await prisma.user.create({
      data: {
        email: `${suffix}@example.test`,
        fullName: 'Product E2E',
        role: 'SUPER_ADMIN',
      },
    });
    userId = user.id;
    token = new JwtService().sign(
      { sub: user.id, typ: 'access' },
      { secret, expiresIn: 600 },
    );
    const category = await prisma.category.create({
      data: { name: 'Gạch thử nghiệm', slug: `category-${suffix}` },
    });
    categoryId = category.id;
  });

  afterAll(async () => {
    if (prisma) {
      await prisma.auditLog.deleteMany({ where: { actorId: userId } });
      await prisma.product.deleteMany({ where: { id: { in: productIds } } });
      if (categoryId)
        await prisma.category.delete({ where: { id: categoryId } });
      if (userId) await prisma.user.delete({ where: { id: userId } });
    }
    await app?.close();
    process.env = originalEnv;
  });

  it('creates, reloads, compares and updates a product including all planning fields', async () => {
    await request(server).post('/api/products').send(payload).expect(401);
    const created = await request(server)
      .post('/api/products')
      .set('Authorization', `Bearer ${token}`)
      .send({
        ...payload,
        categoryId,
        isComparable: true,
        materialCalculatorEnabled: true,
        materialCalculatorConfig: config,
      })
      .expect(201);
    const id = (created.body as { id: number }).id;
    productIds.push(id);
    expect(created.body).toMatchObject({
      isComparable: true,
      materialCalculatorEnabled: true,
      materialCalculatorConfig: config,
    });
    const loaded = await request(server).get(`/api/products/${id}`).expect(200);
    expect(loaded.body).toMatchObject({
      unit: 'thùng',
      materialCalculatorConfig: config,
      technicalSpecifications: payload.technicalSpecifications,
      images: [
        expect.objectContaining({ imageUrl: payload.images[0].imageUrl }),
      ],
      models3D: [
        expect.objectContaining({ modelUrl: payload.models3D[0].modelUrl }),
      ],
    });
    const comparison = await request(server)
      .get(`/api/products/comparison?ids=${id}`)
      .expect(200);
    expect((comparison.body as { products: unknown[] }).products).toEqual([
      expect.objectContaining({
        id,
        technicalSpecifications: payload.technicalSpecifications,
      }),
    ]);
    const updatedConfig = { ...config, coveragePerUnit: 1.8, wastePercent: 7 };
    await request(server)
      .post('/api/products')
      .set('Authorization', `Bearer ${token}`)
      .send({
        ...payload,
        id,
        categoryId,
        isComparable: false,
        materialCalculatorEnabled: true,
        materialCalculatorConfig: updatedConfig,
      })
      .expect(201);
    const saved = await prisma.product.findUniqueOrThrow({ where: { id } });
    expect(saved).toMatchObject({
      isComparable: false,
      materialCalculatorEnabled: true,
      materialCalculatorConfig: updatedConfig,
    });
    const reloaded = await request(server)
      .get(`/api/products/${id}`)
      .expect(200);
    expect(
      (reloaded.body as { materialCalculatorConfig: unknown })
        .materialCalculatorConfig,
    ).toEqual(updatedConfig);
    await request(server)
      .post('/api/products')
      .set('Authorization', `Bearer ${token}`)
      .send({
        ...payload,
        id,
        categoryId,
        isComparable: true,
        materialCalculatorEnabled: false,
        materialCalculatorConfig: null,
      })
      .expect(201);
    expect(
      (await prisma.product.findUniqueOrThrow({ where: { id } }))
        .materialCalculatorConfig,
    ).toBeNull();
  });

  it('accepts old or partial requests while preserving existing planning data', async () => {
    const sku = `old-${suffix}`;
    const created = await request(server)
      .post('/api/products')
      .set('Authorization', `Bearer ${token}`)
      .send({ ...payload, sku, slug: sku, models3D: [], categoryId })
      .expect(201);
    const id = (created.body as { id: number }).id;
    productIds.push(id);
    expect(created.body).toMatchObject({
      isComparable: true,
      materialCalculatorEnabled: false,
      materialCalculatorConfig: null,
    });
    await request(server)
      .post('/api/products')
      .set('Authorization', `Bearer ${token}`)
      .send({
        ...payload,
        id,
        sku,
        slug: sku,
        models3D: [],
        categoryId,
        isComparable: false,
      })
      .expect(201);
    expect(
      await prisma.product.findUniqueOrThrow({ where: { id } }),
    ).toMatchObject({
      isComparable: false,
      materialCalculatorEnabled: false,
      materialCalculatorConfig: null,
    });
  });

  it('rejects malformed configuration, unknown fields and mismatched units', async () => {
    for (const invalid of [
      { ...config, coveragePerUnit: '1.44' },
      { ...config, unknown: true },
      { ...config, unit: 'viên' },
      { ...config, method: 'PAINT' },
    ]) {
      await request(server)
        .post('/api/products')
        .set('Authorization', `Bearer ${token}`)
        .send({
          ...payload,
          materialCalculatorEnabled: true,
          materialCalculatorConfig: invalid,
        })
        .expect(400);
    }
    await request(server)
      .post('/api/products')
      .set('Authorization', `Bearer ${token}`)
      .send({ ...payload, unexpected: true })
      .expect(400);
  });

  it('persists a quotation request and deduplicates retries on the migrated database', async () => {
    const customer = await prisma.user.create({
      data: {
        email: `quote-${suffix}@example.test`,
        fullName: 'Khách kiểm thử',
        phone: '0900000000',
        role: 'CUSTOMER',
      },
    });
    const sku = `quote-${suffix}`;
    const product = await prisma.product.create({
      data: {
        sku,
        slug: sku,
        name: 'Sản phẩm báo giá',
        unit: 'thùng',
        saleType: 'REQUEST_QUOTE',
        status: 'ACTIVE',
      },
    });
    try {
      const customerToken = new JwtService().sign(
        { sub: customer.id, typ: 'access' },
        { secret, expiresIn: 600 },
      );
      const requestKey = randomUUID();
      const body = {
        requestKey,
        siteAddress: 'Địa chỉ kiểm thử',
        items: [{ productId: product.id, quantity: 2, unit: 'thùng' }],
      };
      const first = await request(server)
        .post('/api/quotation-requests')
        .set('Authorization', `Bearer ${customerToken}`)
        .send(body)
        .expect(201);
      const second = await request(server)
        .post('/api/quotation-requests')
        .set('Authorization', `Bearer ${customerToken}`)
        .send(body)
        .expect(201);
      const firstId = (first.body as { request: { id: string } }).request.id;
      expect((second.body as { request: { id: string } }).request.id).toBe(
        firstId,
      );
      expect(
        await prisma.quotationRequest.count({
          where: { customerId: customer.id, requestKey },
        }),
      ).toBe(1);
      const reloaded = await request(server)
        .get(`/api/quotation-requests/me/${firstId}`)
        .set('Authorization', `Bearer ${customerToken}`)
        .expect(200);
      expect(reloaded.body).toMatchObject({ id: firstId, requestKey });
      await request(server)
        .post('/api/quotation-requests')
        .set('Authorization', `Bearer ${customerToken}`)
        .send({ ...body, siteAddress: 'Địa chỉ khác' })
        .expect(409);
    } finally {
      await prisma.quotationRequest.deleteMany({
        where: { customerId: customer.id },
      });
      await prisma.product.delete({ where: { id: product.id } });
      await prisma.user.delete({ where: { id: customer.id } });
    }
  });

  it('keeps the historical order key out of ordinary order results', async () => {
    const id = `schema-omit-${suffix}`;
    await prisma.order.create({
      data: {
        id,
        customerName: 'Khách kiểm thử',
        customerEmail: 'fixture@example.test',
        customerPhone: '0900000000',
        address: 'Địa chỉ kiểm thử',
        subtotal: 1000,
        vat: 0,
        total: 1000,
        paymentMethod: 'COD',
        legacyIdempotencyKey: `legacy-${suffix}`,
      },
    });
    try {
      const order = await prisma.order.findUniqueOrThrow({ where: { id } });
      const included = await prisma.order.findUniqueOrThrow({
        where: { id },
        include: { items: true },
      });
      const transactionOrder = await prisma.$transaction((tx) =>
        tx.order.findUniqueOrThrow({ where: { id } }),
      );
      expect(order).not.toHaveProperty('legacyIdempotencyKey');
      expect(included).not.toHaveProperty('legacyIdempotencyKey');
      expect(transactionOrder).not.toHaveProperty('legacyIdempotencyKey');
    } finally {
      await prisma.order.delete({ where: { id } });
    }
  });
});
