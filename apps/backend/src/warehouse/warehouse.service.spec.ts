import { ServiceUnavailableException } from '@nestjs/common';
import type { PrismaService } from '../prisma/prisma.service';
import { WarehouseService } from './warehouse.service';

function createService() {
  const prisma = {
    $transaction: jest.fn(),
    product: { findMany: jest.fn() },
    orderItem: { groupBy: jest.fn() },
    showroom: { findMany: jest.fn().mockResolvedValue([{ id: 'test-store' }]) },
    inventorySnapshot: {
      upsert: jest.fn(),
      findUnique: jest.fn(),
      update: jest.fn(),
      findMany: jest.fn(),
    },
    warehouseIntegrationLog: {
      create: jest.fn(),
      findFirst: jest.fn(),
      findMany: jest.fn(),
    },
    warehouseReservation: {
      create: jest.fn(),
      findUnique: jest.fn(),
      update: jest.fn(),
      findMany: jest.fn(),
    },
    warehouseOutboundRequest: {
      create: jest.fn(),
      findUnique: jest.fn(),
      update: jest.fn(),
      findMany: jest.fn(),
    },
  };
  prisma.$transaction.mockImplementation(
    (read: (tx: typeof prisma) => unknown) => read(prisma),
  );
  return {
    prisma,
    service: new WarehouseService(prisma as unknown as PrismaService),
  };
}

describe('WarehouseService adapter', () => {
  const originalNodeEnv = process.env.NODE_ENV;
  const originalMode = process.env.WAREHOUSE_MODE;
  const originalBaseUrl = process.env.WAREHOUSE_BASE_URL;

  afterEach(() => {
    process.env.NODE_ENV = originalNodeEnv;
    if (originalMode === undefined) delete process.env.WAREHOUSE_MODE;
    else process.env.WAREHOUSE_MODE = originalMode;
    if (originalBaseUrl === undefined) delete process.env.WAREHOUSE_BASE_URL;
    else process.env.WAREHOUSE_BASE_URL = originalBaseUrl;
    jest.restoreAllMocks();
  });

  it('reads real PostgreSQL product stock and subtracts held units without writing a mock snapshot', async () => {
    process.env.NODE_ENV = 'test';
    delete process.env.WAREHOUSE_MODE;
    const { prisma, service } = createService();
    prisma.product.findMany.mockResolvedValue([
      {
        id: 1,
        sku: 'DA-01',
        stock: 5,
        stockByStore: [{ storeId: 'test-store', quantity: 5 }],
      },
    ]);
    prisma.orderItem.groupBy.mockResolvedValue([
      { productId: 1, _sum: { quantity: 2 } },
    ]);
    prisma.warehouseReservation.findMany.mockResolvedValue([
      {
        requestPayload: {
          cmidAllocationV1: [
            { productId: 1, storeId: 'test-store', quantity: 2 },
          ],
        },
        order: { items: [{ productId: 1, quantity: 2 }] },
      },
    ]);

    const inventory = await service.getInventory(' DA-01 ');
    expect(inventory).toMatchObject({
      sku: 'DA-01',
      onHand: 5,
      reserved: 2,
      available: 3,
      source: 'local',
    });
    expect(prisma.inventorySnapshot.upsert).not.toHaveBeenCalled();
  });

  it('does not silently fall back to mock in production when no warehouse is configured', async () => {
    process.env.NODE_ENV = 'production';
    delete process.env.WAREHOUSE_MODE;
    delete process.env.WAREHOUSE_BASE_URL;
    const { service } = createService();

    await expect(
      service.reserve(
        'CMID-01',
        [{ sku: 'DA-01', quantity: 1 }],
        'reserve-prod',
      ),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it('uses the documented remote reservation contract and idempotency request id', async () => {
    process.env.NODE_ENV = 'test';
    process.env.WAREHOUSE_MODE = 'remote';
    process.env.WAREHOUSE_BASE_URL = 'https://warehouse.example.test';
    const fetchMock = jest.spyOn(global, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          status: 'RESERVED',
          reservation_id: 'WH-01',
          expires_at: '2030-01-01T00:00:00.000Z',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    const { service } = createService();

    await service.reserve(
      'CMID-01',
      [{ sku: 'DA-01', quantity: 2, unit: 'm²' }],
      'reserve-remote',
    );

    const fetchCalls = fetchMock.mock.calls as unknown[][];
    const [url, init] = fetchCalls[0] as [string, RequestInit];
    expect(url).toBe('https://warehouse.example.test/api/v1/reservations');
    expect(init.method).toBe('POST');
    expect(init.headers).toMatchObject({ 'Idempotency-Key': 'reserve-remote' });
  });
});
