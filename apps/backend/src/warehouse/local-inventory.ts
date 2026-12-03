import { ConflictException, ServiceUnavailableException } from '@nestjs/common';
import {
  Prisma,
  WarehouseReservationSource,
  WarehouseReservationStatus,
} from '../generated/prisma/client';

type Db = Prisma.TransactionClient;
type Quantity = number | Prisma.Decimal;
type StockProduct = { id: number; stock: Quantity | null };

export const localStockHold = {
  source: WarehouseReservationSource.LOCAL,
  status: WarehouseReservationStatus.RESERVED,
} as const;

export function inventoryMode() {
  const mode = process.env.WAREHOUSE_MODE?.trim().toLowerCase();
  if (
    !mode ||
    mode === 'local' ||
    (mode === 'mock' && process.env.NODE_ENV !== 'production')
  )
    return 'local';
  if (mode === 'remote' && process.env.WAREHOUSE_BASE_URL?.trim())
    return 'remote';
  return 'unconfigured';
}

export function assertLocalCheckout() {
  if (inventoryMode() !== 'local') {
    throw new ServiceUnavailableException(
      'Kho chưa sẵn sàng nhận đơn mới. Liên hệ CMID để được hỗ trợ.',
    );
  }
}

export async function lockProducts(tx: Db, ids: number[]) {
  if (!ids.length) return;
  await tx.$queryRaw`SELECT "id" FROM "products" WHERE "id" IN (${Prisma.join(ids)}) ORDER BY "id" FOR UPDATE`;
}

export async function lockOrderAndReservation(tx: Db, id: string) {
  await tx.$queryRaw`SELECT "id" FROM "orders" WHERE "id" = ${id} FOR UPDATE`;
  await tx.$queryRaw`SELECT "id" FROM "warehouse_reservations" WHERE "order_id" = ${id} FOR UPDATE`;
}

export async function heldByProduct(db: Db, ids: number[]) {
  if (!ids.length) return new Map<number, Prisma.Decimal>();
  const rows = await db.orderItem.groupBy({
    by: ['productId'],
    where: {
      productId: { in: ids },
      order: { warehouseReservation: localStockHold },
    },
    _sum: { quantity: true },
  });
  return new Map(
    rows.map((row) => [
      row.productId,
      row._sum.quantity ?? new Prisma.Decimal(0),
    ]),
  );
}

export async function withStockAvailability<T extends StockProduct>(
  db: Db,
  products: T[],
) {
  const held = await heldByProduct(
    db,
    products.map((p) => p.id),
  );
  return products.map((product) =>
    applyStockAvailability(product, held.get(product.id) ?? 0),
  );
}

export function applyStockAvailability<T extends StockProduct>(
  product: T,
  reserved: Quantity,
) {
  const onHand = new Prisma.Decimal(product.stock ?? 0);
  return {
    ...product,
    stock: product.stock == null ? null : onHand.toNumber(),
    reservedStock: Number(reserved),
    availableStock: Math.max(0, onHand.minus(reserved).toNumber()),
  };
}

export function quantityByProduct(
  items: Array<{ productId: number; quantity: Quantity }>,
) {
  const quantities = new Map<number, Prisma.Decimal>();
  for (const item of items) {
    quantities.set(
      item.productId,
      new Prisma.Decimal(quantities.get(item.productId) ?? 0).plus(
        item.quantity,
      ),
    );
  }
  return quantities;
}

export async function assertAvailable(
  tx: Db,
  products: Array<StockProduct & { name: string }>,
  requested: Map<number, Prisma.Decimal>,
) {
  const held = await heldByProduct(tx, [...requested.keys()]);
  for (const p of products) {
    const available = new Prisma.Decimal(p.stock ?? 0).minus(
      held.get(p.id) ?? 0,
    );
    const quantity = requested.get(p.id);
    if (!quantity || quantity.lte(0) || available.lt(quantity)) {
      throw new ConflictException(
        `Sản phẩm “${p.name}” không đủ hàng khả dụng. Vui lòng cập nhật giỏ hàng.`,
      );
    }
  }
}

// A local checkout holds from pooled stock. At dispatch we allocate against
// the current stores in their saved order, because checkout has no pickup store.
export function deductByStore(
  stockByStore: Prisma.JsonValue,
  quantity: Prisma.Decimal,
) {
  if (!Array.isArray(stockByStore) || !stockByStore.length) return undefined;
  let remaining = quantity;
  const stores = stockByStore.map((entry) => {
    if (
      !entry ||
      typeof entry !== 'object' ||
      Array.isArray(entry) ||
      typeof entry.storeId !== 'string' ||
      typeof entry.quantity !== 'number' ||
      !Number.isFinite(entry.quantity) ||
      entry.quantity < 0
    ) {
      throw new ConflictException(
        'Tồn kho theo cửa hàng cần đối soát trước khi xuất hàng.',
      );
    }
    const onHand = new Prisma.Decimal(entry.quantity);
    const deduct = Prisma.Decimal.min(remaining, onHand);
    remaining = remaining.minus(deduct);
    return {
      storeId: entry.storeId,
      quantity: onHand.minus(deduct).toNumber(),
    };
  });
  if (remaining.gt(0))
    throw new ConflictException('Tồn kho theo cửa hàng không đủ để xuất hàng.');
  return stores;
}
