import { ConflictException } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client';
import {
  assertStockQuantityPrecision,
  quantityByProduct,
} from './inventory-quantity';

type Db = Prisma.TransactionClient;
export type Allocation = {
  productId: number;
  storeId: string;
  quantity: number;
};
type Store = { storeId: string; quantity: number };
type Item = { productId: number; quantity: number | Prisma.Decimal };
type Product = {
  id: number;
  name: string;
  stock: Prisma.Decimal | number | null;
  stockByStore: Prisma.JsonValue;
};

export function storesFromJson(value: Prisma.JsonValue): Store[] {
  if (!Array.isArray(value) || !value.length)
    throw new ConflictException(
      'Sản phẩm chưa có tồn kho theo cửa hàng để phân bổ.',
    );
  const seen = new Set<string>();
  return value.map((entry) => {
    if (
      !entry ||
      typeof entry !== 'object' ||
      Array.isArray(entry) ||
      typeof entry.storeId !== 'string' ||
      !entry.storeId.trim() ||
      typeof entry.quantity !== 'number' ||
      !Number.isFinite(entry.quantity) ||
      entry.quantity < 0 ||
      new Prisma.Decimal(entry.quantity).decimalPlaces() > 2 ||
      seen.has(entry.storeId)
    ) {
      throw new ConflictException(
        'Tồn kho theo cửa hàng không hợp lệ, cần đối soát.',
      );
    }
    seen.add(entry.storeId);
    return { storeId: entry.storeId, quantity: entry.quantity };
  });
}

export function allocationFromPayload(
  payload: Prisma.JsonValue,
  items: Item[],
): Allocation[] | null {
  if (
    !payload ||
    typeof payload !== 'object' ||
    Array.isArray(payload) ||
    !('cmidAllocationV1' in payload)
  )
    return null;
  const raw = payload.cmidAllocationV1;
  if (!Array.isArray(raw) || !raw.length)
    throw new ConflictException('Dữ liệu phân bổ giữ hàng không hợp lệ.');
  const seen = new Set<string>();
  const allocations = raw.map((entry): Allocation => {
    if (
      !entry ||
      typeof entry !== 'object' ||
      Array.isArray(entry) ||
      typeof entry.productId !== 'number' ||
      !Number.isSafeInteger(entry.productId) ||
      typeof entry.storeId !== 'string' ||
      !entry.storeId.trim() ||
      typeof entry.quantity !== 'number'
    )
      throw new ConflictException('Dữ liệu phân bổ giữ hàng không hợp lệ.');
    const key = `${entry.productId}:${entry.storeId}`;
    if (seen.has(key))
      throw new ConflictException('Dữ liệu phân bổ giữ hàng bị trùng.');
    seen.add(key);
    assertStockQuantityPrecision(new Prisma.Decimal(entry.quantity));
    return {
      productId: entry.productId,
      storeId: entry.storeId,
      quantity: entry.quantity,
    };
  });
  const expected = quantityByProduct(items);
  const actual = quantityByProduct(allocations);
  if (
    expected.size !== actual.size ||
    [...expected].some(([id, qty]) => !actual.get(id)?.equals(qty))
  )
    throw new ConflictException('Phân bổ giữ hàng không khớp chi tiết đơn.');
  return allocations;
}

export async function activeAllocations(
  tx: Db,
  productIds: number[],
): Promise<Allocation[]> {
  if (!productIds.length) return [];
  const holds = await tx.warehouseReservation.findMany({
    where: {
      source: 'LOCAL',
      status: 'RESERVED',
      order: { items: { some: { productId: { in: productIds } } } },
    },
    select: {
      requestPayload: true,
      order: {
        select: { items: { select: { productId: true, quantity: true } } },
      },
    },
  });
  return holds.flatMap((hold) => {
    const allocation = allocationFromPayload(
      hold.requestPayload,
      hold.order.items,
    );
    if (!allocation)
      throw new ConflictException(
        'Có đơn giữ hàng cũ chưa phân bổ cửa hàng. Cần đối soát trước khi tiếp tục.',
      );
    return allocation.filter((entry) => productIds.includes(entry.productId));
  });
}

export async function allocateStores(
  tx: Db,
  products: Product[],
  requested: Map<number, Prisma.Decimal>,
): Promise<Allocation[]> {
  const holds = await activeAllocations(
    tx,
    products.map((product) => product.id),
  );
  const storeIds = [
    ...new Set(
      products.flatMap((product) =>
        storesFromJson(product.stockByStore).map((store) => store.storeId),
      ),
    ),
  ];
  const activeStoreIds = new Set(
    (
      await tx.showroom.findMany({
        where: { id: { in: storeIds }, status: 'ACTIVE' },
        select: { id: true },
      })
    ).map((store) => store.id),
  );
  const result: Allocation[] = [];
  for (const product of products) {
    const quantity = requested.get(product.id);
    if (!quantity) throw new ConflictException('Thiếu số lượng sản phẩm.');
    assertStockQuantityPrecision(quantity);
    const stores = storesFromJson(product.stockByStore).sort((a, b) =>
      a.storeId < b.storeId ? -1 : a.storeId > b.storeId ? 1 : 0,
    );
    const total = stores.reduce(
      (sum, store) => sum.plus(store.quantity),
      new Prisma.Decimal(0),
    );
    if (!total.equals(product.stock ?? 0))
      throw new ConflictException(
        `Tồn tổng và tồn theo cửa hàng của “${product.name}” không khớp.`,
      );
    const available = stores.map((store) => ({
      storeId: store.storeId,
      quantity: new Prisma.Decimal(store.quantity).minus(
        holds
          .filter(
            (hold) =>
              hold.productId === product.id && hold.storeId === store.storeId,
          )
          .reduce(
            (sum, hold) => sum.plus(hold.quantity),
            new Prisma.Decimal(0),
          ),
      ),
    }));
    if (available.some((store) => store.quantity.lt(0)))
      throw new ConflictException(
        'Số lượng giữ vượt tồn tại cửa hàng, cần đối soát.',
      );
    const active = available.filter((store) =>
      activeStoreIds.has(store.storeId),
    );
    const whole = active.find((store) => store.quantity.gte(quantity));
    let remaining = quantity;
    for (const store of whole ? [whole] : active) {
      const amount = Prisma.Decimal.min(remaining, store.quantity);
      if (amount.gt(0))
        result.push({
          productId: product.id,
          storeId: store.storeId,
          quantity: amount.toNumber(),
        });
      remaining = remaining.minus(amount);
    }
    if (remaining.gt(0))
      throw new ConflictException(
        `Sản phẩm “${product.name}” không đủ hàng khả dụng tại cửa hàng.`,
      );
  }
  return result;
}
