import { ConflictException, ServiceUnavailableException } from '@nestjs/common';
import {
  Prisma,
  WarehouseReservationSource,
  WarehouseReservationStatus,
} from '../generated/prisma/client';
import { activeAllocations, allocationFromPayload, storesFromJson } from './store-allocation';
import { assertStockQuantityPrecision, quantityByProduct } from './inventory-quantity';
export { assertStockQuantityPrecision, quantityByProduct } from './inventory-quantity';

type Db = Prisma.TransactionClient;
type Quantity = number | Prisma.Decimal;
type StockProduct = { id: number; stock: Quantity | null; stockByStore?: Prisma.JsonValue };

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
  const ids = products.map((p) => p.id);
  if (!ids.length) return [];
  const held = await heldByProduct(db, ids);
  const holds = await db.warehouseReservation.findMany({
    where: { source: 'LOCAL', status: 'RESERVED', order: { items: { some: { productId: { in: ids } } } } },
    select: { requestPayload: true, order: { select: { items: { select: { productId: true, quantity: true } } } } },
  });
  const byProduct = new Map<number, Array<{ storeId: string; quantity: number }>>();
  const blocked = new Set<number>();
  for (const hold of holds) {
    let allocation: ReturnType<typeof allocationFromPayload> = null;
    try { allocation = allocationFromPayload(hold.requestPayload, hold.order.items); }
    catch (error) { if (!(error instanceof ConflictException)) throw error; }
    if (!allocation) {
      for (const item of hold.order.items) blocked.add(item.productId);
      continue;
    }
    for (const entry of allocation) {
      const items = byProduct.get(entry.productId) ?? [];
      items.push(entry);
      byProduct.set(entry.productId, items);
    }
  }
  const storeIds = new Set<string>();
  for (const product of products) if (Array.isArray(product.stockByStore)) {
    for (const entry of product.stockByStore) if (entry && typeof entry === 'object' && !Array.isArray(entry) && typeof entry.storeId === 'string') storeIds.add(entry.storeId);
  }
  const active = new Set((await db.showroom.findMany({ where: { status: 'ACTIVE', id: { in: [...storeIds] } }, select: { id: true } })).map((store) => store.id));
  return products.map((product) => {
    const reserved = held.get(product.id) ?? new Prisma.Decimal(0);
    const original = applyStockAvailability(product, reserved);
    let available = new Prisma.Decimal(0);
    let reason: 'LEGACY_HOLD' | 'INVALID_STOCK' | 'INACTIVE_STORE' | null = null;
    if (blocked.has(product.id)) reason = 'LEGACY_HOLD';
    else {
      try {
        const stores = storesFromJson(product.stockByStore ?? null);
        const total = stores.reduce((sum, store) => sum.plus(store.quantity), new Prisma.Decimal(0));
        const allocations = byProduct.get(product.id) ?? [];
        const allocated = allocations.reduce((sum, entry) => sum.plus(entry.quantity), new Prisma.Decimal(0));
        if (!total.equals(product.stock ?? 0) || !allocated.equals(reserved) || allocations.some((entry) => !stores.some((store) => store.storeId === entry.storeId))) throw new ConflictException('Tồn kho không nhất quán.');
        for (const store of stores) {
          const localHeld = allocations.filter((entry) => entry.storeId === store.storeId).reduce((sum, entry) => sum.plus(entry.quantity), new Prisma.Decimal(0));
          const remaining = new Prisma.Decimal(store.quantity).minus(localHeld);
          if (remaining.lt(0)) throw new ConflictException('Số lượng giữ vượt tồn.');
          if (active.has(store.storeId)) available = available.plus(remaining);
        }
        if (available.lt(original.availableStock)) reason = 'INACTIVE_STORE';
      } catch (error) {
        if (!(error instanceof ConflictException)) throw error;
        reason = 'INVALID_STOCK';
        available = new Prisma.Decimal(0);
      }
    }
    return { ...original, physicalAvailableStock: original.availableStock, availableStock: available.toNumber(), stockAvailabilityReason: reason };
  });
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
    if (quantity) assertStockQuantityPrecision(quantity);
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

// Caller holds the order and reservation locks. Validate every product before
// making changes so a rejected payment can be recorded for reconciliation.
export async function consumeLocalReservation(
  tx: Db,
  orderId: string,
  items: Array<{ productId: number; quantity: Quantity }>,
) {
  const quantities = quantityByProduct(items);
  const ids = [...quantities.keys()];
  if (!ids.length) throw new ConflictException('Đơn hàng không có sản phẩm để xuất kho.');
  await lockProducts(tx, ids);
  const reservation = await tx.warehouseReservation.findUnique({ where: { orderId }, select: { status: true, source: true, requestPayload: true } });
  if (reservation?.source !== 'LOCAL' || reservation.status !== 'RESERVED') throw new ConflictException('Đơn không có giữ hàng hợp lệ.');
  const allocation = allocationFromPayload(reservation.requestPayload, items);
  if (!allocation) throw new ConflictException('Đơn cũ chưa có phân bổ cửa hàng, cần đối soát trước khi xuất.');
  const products = await tx.product.findMany({ where: { id: { in: ids } } });
  if (products.length !== ids.length) throw new ConflictException('Dữ liệu sản phẩm xuất kho không còn đầy đủ.');
  const allHolds = await activeAllocations(tx, ids);
  const changes = products.map((product) => {
    const quantity = quantities.get(product.id)!;
    assertStockQuantityPrecision(quantity);
    const onHand = new Prisma.Decimal(product.stock ?? 0);
    const stores = storesFromJson(product.stockByStore);
    if (!stores.reduce((sum, store) => sum.plus(store.quantity), new Prisma.Decimal(0)).equals(onHand)) throw new ConflictException('Tồn tổng và tồn cửa hàng không khớp.');
    const stockByStore = stores.map((store) => {
      const held = allHolds.filter((a) => a.productId === product.id && a.storeId === store.storeId).reduce((sum, a) => sum.plus(a.quantity), new Prisma.Decimal(0));
      const own = allocation.filter((a) => a.productId === product.id && a.storeId === store.storeId).reduce((sum, a) => sum.plus(a.quantity), new Prisma.Decimal(0));
      if (new Prisma.Decimal(store.quantity).lt(held) || held.lt(own)) throw new ConflictException('Tồn theo cửa hàng không đủ. Hãy đối soát trước khi xuất.');
      return { storeId: store.storeId, quantity: new Prisma.Decimal(store.quantity).minus(own).toNumber() };
    });
    if (allocation.some((a) => a.productId === product.id && !stores.some((s) => s.storeId === a.storeId))) throw new ConflictException('Cửa hàng phân bổ không còn trong dữ liệu tồn kho.');
    return { id: product.id, stock: onHand.minus(quantity), stockByStore };
  });
  for (const change of changes) {
    await tx.product.update({ where: { id: change.id }, data: { stock: change.stock, stockByStore: change.stockByStore } });
  }
  await tx.warehouseReservation.update({ where: { orderId }, data: { status: 'CONSUMED', expiresAt: null } });
}
