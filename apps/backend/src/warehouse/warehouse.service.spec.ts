import { ServiceUnavailableException } from '@nestjs/common';
import { WarehouseReservationStatus } from '../generated/prisma/client';
import type { PrismaService } from '../prisma/prisma.service';
import { WarehouseService } from './warehouse.service';

function createService() {
  const prisma = {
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

  it('uses a clearly marked mock only outside production and records a snapshot', async () => {
    process.env.NODE_ENV = 'test';
    delete process.env.WAREHOUSE_MODE;
    const { prisma, service } = createService();
    prisma.inventorySnapshot.upsert.mockResolvedValue({
      sku: 'DA-01',
      available: 100,
    });

    const inventory = await service.getInventory(' DA-01 ');
    const reservation = await service.reserve(
      'CMID-01',
      [{ sku: 'DA-01', quantity: 2 }],
      'reserve-01',
    );

    expect(inventory).toMatchObject({
      sku: 'DA-01',
      available: 100,
      source: 'live',
    });
    expect(reservation.status).toBe(WarehouseReservationStatus.RESERVED);
    expect(reservation.warehouseReservationId).toBe('mock-reserve-01');
    expect(prisma.inventorySnapshot.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ where: { sku: 'DA-01' } }),
    );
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
