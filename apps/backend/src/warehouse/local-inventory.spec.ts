import { Prisma } from '../generated/prisma/client';
import { withStockAvailability } from './local-inventory';

describe('availability by active showroom', () => {
  const product = {
    id: 1,
    stock: 10,
    stockByStore: [
      { storeId: 'active', quantity: 3 },
      { storeId: 'inactive', quantity: 7 },
    ],
  };
  const db = (quantity = 0, payload: unknown = null) => ({
    orderItem: {
      groupBy: jest.fn().mockResolvedValue(
        quantity
          ? [
              {
                productId: 1,
                _sum: { quantity: new Prisma.Decimal(quantity) },
              },
            ]
          : [],
      ),
    },
    warehouseReservation: {
      findMany: jest.fn().mockResolvedValue(
        quantity
          ? [
              {
                requestPayload: payload,
                order: { items: [{ productId: 1, quantity }] },
              },
            ]
          : [],
      ),
    },
    showroom: { findMany: jest.fn().mockResolvedValue([{ id: 'active' }]) },
  });

  it('keeps physical stock and excludes only unavailable showroom stock from sale availability', async () => {
    const [result] = await withStockAvailability(db() as never, [product]);
    expect(result).toMatchObject({
      stock: 10,
      reservedStock: 0,
      physicalAvailableStock: 10,
      availableStock: 3,
      stockAvailabilityReason: 'INACTIVE_STORE',
    });
  });

  it('does not subtract inactive-store reservations from active-store availability', async () => {
    const [result] = await withStockAvailability(
      db(2, {
        cmidAllocationV1: [{ productId: 1, storeId: 'inactive', quantity: 2 }],
      }) as never,
      [product],
    );
    expect(result).toMatchObject({
      stock: 10,
      reservedStock: 2,
      physicalAvailableStock: 8,
      availableStock: 3,
    });
  });

  it('blocks sale availability for legacy or inconsistent reservations without hiding physical counts', async () => {
    const [legacy] = await withStockAvailability(
      db(2, { mode: 'local' }) as never,
      [product],
    );
    expect(legacy).toMatchObject({
      stock: 10,
      reservedStock: 2,
      physicalAvailableStock: 8,
      availableStock: 0,
      stockAvailabilityReason: 'LEGACY_HOLD',
    });
    const [invalid] = await withStockAvailability(db() as never, [
      { ...product, stock: 11 },
    ]);
    expect(invalid).toMatchObject({
      stock: 11,
      availableStock: 0,
      stockAvailabilityReason: 'INVALID_STOCK',
    });
  });
});
