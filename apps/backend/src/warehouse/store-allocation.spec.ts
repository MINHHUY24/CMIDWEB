import { Prisma } from '../generated/prisma/client';
import { allocateStores } from './store-allocation';

describe('store allocation', () => {
  const product = {
    id: 7,
    name: 'Gạch',
    stock: 8,
    stockByStore: [
      { storeId: 'a', quantity: 3 },
      { storeId: 'b', quantity: 5 },
    ],
  };
  const db = (holds: unknown[] = [], active = ['a', 'b']) =>
    ({
      warehouseReservation: { findMany: jest.fn().mockResolvedValue(holds) },
      showroom: {
        findMany: jest.fn().mockResolvedValue(active.map((id) => ({ id }))),
      },
    }) as never;

  it('prefers one store that can fulfill the full quantity', async () => {
    await expect(
      allocateStores(db(), [product], new Map([[7, new Prisma.Decimal(4)]])),
    ).resolves.toEqual([{ productId: 7, storeId: 'b', quantity: 4 }]);
  });
  it('splits deterministically after subtracting reservations', async () => {
    const hold = {
      requestPayload: {
        cmidAllocationV1: [{ productId: 7, storeId: 'a', quantity: 2 }],
      },
      order: { items: [{ productId: 7, quantity: 2 }] },
    };
    await expect(
      allocateStores(
        db([hold]),
        [product],
        new Map([[7, new Prisma.Decimal(6)]]),
      ),
    ).resolves.toEqual([
      { productId: 7, storeId: 'a', quantity: 1 },
      { productId: 7, storeId: 'b', quantity: 5 },
    ]);
  });
  it('does not allocate from an inactive store or guess legacy allocations', async () => {
    await expect(
      allocateStores(
        db([], ['a']),
        [product],
        new Map([[7, new Prisma.Decimal(4)]]),
      ),
    ).rejects.toThrow('không đủ hàng');
    await expect(
      allocateStores(
        db([
          {
            requestPayload: { mode: 'local' },
            order: { items: [{ productId: 7, quantity: 1 }] },
          },
        ]),
        [product],
        new Map([[7, new Prisma.Decimal(1)]]),
      ),
    ).rejects.toThrow('chưa phân bổ cửa hàng');
  });
});
