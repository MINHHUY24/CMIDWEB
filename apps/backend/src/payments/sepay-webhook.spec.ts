import { type INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { createHmac, randomBytes } from 'node:crypto';
import request from 'supertest';
import type { App } from 'supertest/types';
import { PrismaService } from '../prisma/prisma.service';
import { CassoWebhookController } from './casso-webhook.controller';
import { CassoWebhookService } from './casso-webhook.service';
import { SepayWebhookController } from './sepay-webhook.controller';
import {
  configureSepayRequestBody,
  SEPAY_WEBHOOK_PATH,
} from './sepay-webhook.config';
import { SepayWebhookGuard } from './sepay-webhook.guard';
import { SepayWebhookService } from './sepay-webhook.service';

describe('SePay webhook HTTP security and receipt', () => {
  let app: INestApplication;
  let server: App;
  const secret = randomBytes(32).toString('hex');
  const previousSecret = process.env.SEPAY_WEBHOOK_SECRET;
  const rows = new Map<string, Record<string, unknown>>();
  const createMany = jest.fn((input: { data: { id: string } }) => {
    if (rows.has(input.data.id)) return Promise.resolve({ count: 0 });
    rows.set(input.data.id, input.data);
    return Promise.resolve({ count: 1 });
  });
  const findUnique = jest.fn((input: { where: { id: string } }) =>
    Promise.resolve(rows.get(input.where.id)),
  );
  const update = jest.fn(
    (input: { where: { id: string }; data: Record<string, unknown> }) => {
      const current = rows.get(input.where.id);
      rows.set(input.where.id, { ...current, ...input.data });
      return Promise.resolve(rows.get(input.where.id));
    },
  );
  const database = {
    auditLog: { createMany, findUnique, findUniqueOrThrow: findUnique, update },
    $queryRaw: jest.fn().mockResolvedValue([]),
    paymentTransaction: { findUnique: jest.fn().mockResolvedValue(null) },
  };
  const casso = { receive: jest.fn().mockResolvedValue(undefined) };
  const payload = {
    id: 100,
    gateway: 'VietinBank',
    transactionDate: '2026-12-12 12:00:00',
    accountNumber: '001234567890',
    subAccount: '',
    code: null,
    content: 'CMID chuyển tiền',
    transferType: 'in',
    transferAmount: 10000,
    accumulated: 10000,
    description: '',
    referenceCode: 'SEPAY-TEST',
  };
  function signed(
    raw = JSON.stringify(payload),
    timestamp = String(Math.floor(Date.now() / 1000)),
  ) {
    const signature =
      'sha256=' +
      createHmac('sha256', secret)
        .update(timestamp + '.')
        .update(raw)
        .digest('hex');
    return request(server)
      .post(SEPAY_WEBHOOK_PATH)
      .set('Content-Type', 'application/json')
      .set('X-SePay-Timestamp', timestamp)
      .set('X-SePay-Signature', signature)
      .send(raw);
  }

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [SepayWebhookController, CassoWebhookController],
      providers: [
        SepayWebhookGuard,
        SepayWebhookService,
        {
          provide: PrismaService,
          useValue: {
            ...database,
            $transaction: (operation: (tx: typeof database) => unknown) =>
              operation(database),
          },
        },
        { provide: CassoWebhookService, useValue: casso },
      ],
    }).compile();
    app = module.createNestApplication();
    configureSepayRequestBody(app);
    app.setGlobalPrefix('api');
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true }),
    );
    await app.init();
    server = app.getHttpServer() as App;
  });
  beforeEach(() => {
    process.env.SEPAY_WEBHOOK_SECRET = secret;
    rows.clear();
    jest.clearAllMocks();
  });
  afterAll(async () => {
    await app.close();
    if (previousSecret === undefined) delete process.env.SEPAY_WEBHOOK_SECRET;
    else process.env.SEPAY_WEBHOOK_SECRET = previousSecret;
  });

  it('registers POST with api prefix, persists before returning the exact success contract', async () => {
    const response = await signed().expect(200);
    expect(response.body).toEqual({ success: true });
    expect(createMany.mock.calls[0][0]).toMatchObject({
      skipDuplicates: true,
      data: { id: 'sepay:webhook:100', action: 'sepay.webhook.received' },
    });
    expect([...rows.values()][0]).toMatchObject({
      afterData: {
        outcome: 'INVALID_PAYMENT_CODE',
        payload: { id: 100, content: payload.content },
      },
    });
    expect(casso.receive).not.toHaveBeenCalled();
    await request(server).get(SEPAY_WEBHOOK_PATH).expect(404);
  });

  it('verifies exact original whitespace and Unicode bytes, not reserialized JSON', async () => {
    await signed(JSON.stringify(payload, null, 2)).expect(200);
    await signed(
      JSON.stringify(payload).replace('chuyển', 'chuy\\u1ec3n'),
    ).expect(200);
    expect(rows.size).toBe(1);
  });

  it('rejects an altered body and never persists it', async () => {
    const raw = JSON.stringify(payload);
    const timestamp = String(Math.floor(Date.now() / 1000));
    const signature =
      'sha256=' +
      createHmac('sha256', secret)
        .update(timestamp + '.' + raw)
        .digest('hex');
    await request(server)
      .post(SEPAY_WEBHOOK_PATH)
      .set('Content-Type', 'application/json')
      .set('X-SePay-Timestamp', timestamp)
      .set('X-SePay-Signature', signature)
      .send({ ...payload, transferAmount: 99999 })
      .expect(401);
    expect(createMany).not.toHaveBeenCalled();
  });

  it('rejects missing authentication and Casso headers on the SePay endpoint', async () => {
    await request(server).post(SEPAY_WEBHOOK_PATH).send(payload).expect(401);
    await request(server)
      .post(SEPAY_WEBHOOK_PATH)
      .set('X-Casso-Signature', 't=1,v1=abc')
      .send(payload)
      .expect(401);
    expect(createMany).not.toHaveBeenCalled();
  });

  it.each([-301, 301])(
    'rejects timestamp skew of %i seconds',
    async (offset) => {
      await signed(
        JSON.stringify(payload),
        String(Math.floor(Date.now() / 1000) + offset),
      ).expect(401);
      expect(createMany).not.toHaveBeenCalled();
    },
  );

  it('rejects invalid signature encoding without crashing timingSafeEqual', async () => {
    await request(server)
      .post(SEPAY_WEBHOOK_PATH)
      .set('X-SePay-Timestamp', String(Math.floor(Date.now() / 1000)))
      .set('X-SePay-Signature', 'sha256=zz')
      .send(payload)
      .expect(401);
  });

  it('fails closed when the configured secret is missing', async () => {
    delete process.env.SEPAY_WEBHOOK_SECRET;
    await signed().expect(503);
    expect(createMany).not.toHaveBeenCalled();
  });

  it('rejects unsupported content types, invalid JSON, oversized and invalid payloads', async () => {
    await request(server)
      .post(SEPAY_WEBHOOK_PATH)
      .type('form')
      .send({ id: 100 })
      .expect(415);
    await signed('{').expect(400);
    await signed(
      JSON.stringify({ ...payload, content: 'a'.repeat(110000) }),
    ).expect(413);
    await signed(JSON.stringify({ ...payload, transferAmount: -1 })).expect(
      400,
    );
    expect(createMany).not.toHaveBeenCalled();
  });

  it('deduplicates simultaneous deliveries and re-signed retry without changing Casso', async () => {
    const responses = await Promise.all(
      Array.from({ length: 6 }, () => signed()),
    );
    expect(responses.map((response) => response.status)).toEqual(
      Array(6).fill(200),
    );
    expect(rows.size).toBe(1);
    await signed(
      JSON.stringify(payload),
      String(Math.floor(Date.now() / 1000) - 60),
    ).expect(200);
    expect(rows.size).toBe(1);
    expect(casso.receive).not.toHaveBeenCalled();
  });

  it('rejects conflicting data for the same transaction ID', async () => {
    await signed().expect(200);
    await signed(JSON.stringify({ ...payload, transferAmount: 10001 })).expect(
      409,
    );
    expect(rows.size).toBe(1);
  });

  it('accepts mock ID zero through the same authenticated durable path', async () => {
    await signed(JSON.stringify({ ...payload, id: 0 })).expect(200);
    expect(rows.size).toBe(1);
    expect([...rows.values()][0]).toMatchObject({ entityId: '0' });
  });

  it('returns 503 rather than acknowledging an event that failed persistence', async () => {
    createMany.mockRejectedValueOnce(new Error('database unavailable'));
    await signed().expect(503);
    expect(rows.size).toBe(0);
    await signed().expect(200);
  });

  it('leaves the Casso controller signature and parsed payload contract unchanged', async () => {
    await request(server)
      .post('/api/payments/casso/webhook')
      .set('X-Casso-Signature', 'casso-test')
      .send({ error: 0, data: {} })
      .expect(200);
    expect(casso.receive).toHaveBeenCalledWith('casso-test', {
      error: 0,
      data: {},
    });
    expect(createMany).not.toHaveBeenCalled();
  });
});
