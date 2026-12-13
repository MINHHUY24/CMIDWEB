import { ConflictException, NotFoundException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { Prisma } from '../generated/prisma/client';
import {
  lockOrderAndReservation,
  lockProducts,
} from '../warehouse/local-inventory';
import {
  allocationFromPayload,
  storesFromJson,
} from '../warehouse/store-allocation';
import type { ReceiveReturnDto } from './dto/receive-return.dto';

type Db = Prisma.TransactionClient;
type ReceiptItem = {
  productId: number;
  quantity: number;
  storeId: string;
  condition: 'SELLABLE' | 'DAMAGED';
  note: string;
};
type Receipt = {
  key: string;
  fingerprint: string;
  at: string;
  actorId: number;
  actorEmail: string;
  items: ReceiptItem[];
};

function receiptPayload(value: Prisma.JsonValue): {
  root: Record<string, Prisma.JsonValue>;
  receipts: Receipt[];
} {
  if (value !== null && (typeof value !== 'object' || Array.isArray(value)))
    throw new ConflictException(
      'Nhật ký nhận hàng không hợp lệ, cần đối soát.',
    );
  const root = (value ?? {}) as Record<string, Prisma.JsonValue>;
  const raw = root.cmidReturnsV1;
  if (raw === undefined) return { root, receipts: [] };
  if (!Array.isArray(raw))
    throw new ConflictException(
      'Nhật ký nhận hàng không hợp lệ, cần đối soát.',
    );
  const receipts: Receipt[] = raw.map((entry) => {
    if (
      !entry ||
      typeof entry !== 'object' ||
      Array.isArray(entry) ||
      typeof entry.key !== 'string' ||
      typeof entry.fingerprint !== 'string' ||
      typeof entry.at !== 'string' ||
      typeof entry.actorId !== 'number' ||
      typeof entry.actorEmail !== 'string' ||
      !Array.isArray(entry.items)
    )
      throw new ConflictException(
        'Nhật ký nhận hàng không hợp lệ, cần đối soát.',
      );
    const items: ReceiptItem[] = entry.items.map((item) => {
      if (
        !item ||
        typeof item !== 'object' ||
        Array.isArray(item) ||
        typeof item.productId !== 'number' ||
        typeof item.quantity !== 'number' ||
        !Number.isFinite(item.quantity) ||
        item.quantity <= 0 ||
        new Prisma.Decimal(item.quantity).decimalPlaces() > 2 ||
        typeof item.storeId !== 'string' ||
        (item.condition !== 'SELLABLE' && item.condition !== 'DAMAGED') ||
        typeof item.note !== 'string'
      )
        throw new ConflictException(
          'Nhật ký nhận hàng không hợp lệ, cần đối soát.',
        );
      return {
        productId: item.productId,
        quantity: item.quantity,
        storeId: item.storeId,
        condition: item.condition,
        note: item.note,
      };
    });
    return {
      key: entry.key,
      fingerprint: entry.fingerprint,
      at: entry.at,
      actorId: entry.actorId,
      actorEmail: entry.actorEmail,
      items,
    };
  });
  return { root, receipts };
}

async function loadOrder(tx: Db, orderId: string) {
  const order = await tx.order.findUnique({
    where: { id: orderId },
    include: { items: true, warehouseReservation: true },
  });
  if (!order) throw new NotFoundException('Không tìm thấy đơn hàng.');
  const reservation = order.warehouseReservation;
  if (reservation && (reservation.source !== 'LOCAL' || reservation.status !== 'CONSUMED'))
    throw new ConflictException(
      'Cần kiểm tra tình trạng hàng trước khi xác nhận nhận lại.',
    );
  const allocation = reservation ? allocationFromPayload(reservation.requestPayload, order.items) : null;
  const stored = reservation ? receiptPayload(reservation.responsePayload) : null;
  const logs = await tx.auditLog.findMany({
    where: { action: 'inventory.return.legacy-receipt', entityId: orderId, entityType: 'order' },
    orderBy: { createdAt: 'asc' },
    select: { afterData: true },
  });
  const legacy = receiptPayload({ cmidReturnsV1: logs.map((log) => log.afterData) });
  const ledger = { root: stored?.root ?? {}, receipts: [...(stored?.receipts ?? []), ...legacy.receipts] };
  return {
    order,
    reservation,
    allocation,
    reservationReceipts: stored?.receipts ?? [],
    ...ledger,
  };
}

export async function returnSummary(tx: Db, orderId: string) {
  const { order, allocation, receipts } = await loadOrder(tx, orderId);
  const items = [
    ...new Map(order.items.map((item) => [item.productId, item])).values(),
  ].map((item) => {
    const returned = receipts
      .flatMap((r) => r.items)
      .filter((r) => r.productId === item.productId)
      .reduce((sum, r) => sum.plus(r.quantity), new Prisma.Decimal(0));
    const shipped = allocation
      ?.filter((a) => a.productId === item.productId)
      .reduce((sum, a) => sum.plus(a.quantity), new Prisma.Decimal(0));
    const purchased = order.items
      .filter((line) => line.productId === item.productId)
      .reduce((sum, line) => sum.plus(line.quantity), new Prisma.Decimal(0));
    const limit = shipped ?? purchased;
    if (returned.gt(limit) || limit.gt(purchased))
      throw new ConflictException('Nhật ký trả hàng vượt số lượng đã xuất.');
    return {
      productId: item.productId,
      name: item.productName,
      sku: item.sku,
      purchased: purchased.toNumber(),
      returned: returned.toNumber(),
      remaining: limit.minus(returned).toNumber(),
    };
  });
  return {
    allocation: allocation ?? [],
    requiresStockVerification: !allocation,
    items,
    receipts,
    canCancel:
      !!allocation && order.status !== 'CANCELLED' &&
      items.length > 0 &&
      items.every((item) => item.remaining === 0) &&
      (order.paymentStatus === 'REFUNDED' ||
        (order.paymentMethod === 'COD' &&
          ['PENDING', 'FAILED'].includes(order.paymentStatus))),
  };
}

export async function cancelAfterReturn(
  tx: Db,
  orderId: string,
  actor: { id: number; email: string },
  note: string,
) {
  await lockOrderAndReservation(tx, orderId);
  const { order } = await loadOrder(tx, orderId);
  const summary = await returnSummary(tx, orderId);
  if (order.status === 'CANCELLED') return summary;
  if (!summary.canCancel)
    throw new ConflictException(
      'Cần nhận đủ hàng và hoàn tiền hoặc xác nhận đơn COD chưa thu tiền trước khi hủy.',
    );
  await tx.order.update({
    where: { id: orderId },
    data: {
      status: 'CANCELLED',
      statusHistory: {
        create: {
          fromStatus: order.status,
          toStatus: 'CANCELLED',
          actor: actor.email,
          note: `Đã nhận đủ hàng; đối soát thanh toán: ${note.trim()}`,
        },
      },
    },
  });
  await tx.auditLog.create({
    data: {
      actorId: actor.id,
      actorEmail: actor.email,
      action: 'order.cancel.after-return',
      module: 'orders',
      entityType: 'order',
      entityId: orderId,
      afterData: { note: note.trim() },
    },
  });
  return returnSummary(tx, orderId);
}

export async function receiveReturn(
  tx: Db,
  orderId: string,
  input: ReceiveReturnDto,
  actor: { id: number; email: string },
) {
  await lockOrderAndReservation(tx, orderId);
  const { order, reservation, allocation, root, receipts, reservationReceipts } = await loadOrder(
    tx,
    orderId,
  );
  const items = input.items.map((item) => ({
    productId: item.productId,
    quantity: item.quantity,
    storeId: item.storeId.trim(),
    condition: item.condition,
    note: item.note?.trim() ?? '',
  }));
  const fingerprint = createHash('sha256')
    .update(JSON.stringify(items))
    .digest('hex');
  const previous = receipts.find((entry) => entry.key === input.receiptKey);
  if (previous) {
    if (previous.fingerprint !== fingerprint)
      throw new ConflictException(
        'Mã biên nhận đã được dùng cho nội dung khác.',
      );
    return returnSummary(tx, orderId);
  }
  if (!allocation && (!input.stockDeductionVerified || !input.verificationNote?.trim()))
    throw new ConflictException('Hãy xác nhận số lượng đã trừ kho và ghi căn cứ kiểm tra trước khi nhận hàng.');
  if (!allocation && !['COMPLETED', 'RETURNED'].includes(order.status))
    throw new ConflictException('Cần xác minh đơn đã giao trước khi nhận hàng.');
  const ids = [...new Set(items.map((item) => item.productId))];
  const stores = [...new Set(items.map((item) => item.storeId))];
  if (
    (await tx.showroom.count({
      where: { id: { in: stores }, status: 'ACTIVE' },
    })) !== stores.length
  )
    throw new ConflictException(
      'Cửa hàng nhận hàng không tồn tại hoặc đã ngừng hoạt động.',
    );
  for (const id of ids) {
    const purchased = order.items
      .filter((item) => item.productId === id)
      .reduce((sum, item) => sum.plus(item.quantity), new Prisma.Decimal(0));
    const shipped = allocation
      ? allocation.filter((item) => item.productId === id)
          .reduce((sum, item) => sum.plus(item.quantity), new Prisma.Decimal(0))
      : purchased;
    const returned = receipts
      .flatMap((receipt) => receipt.items)
      .filter((item) => item.productId === id)
      .reduce((sum, item) => sum.plus(item.quantity), new Prisma.Decimal(0));
    const received = items
      .filter((item) => item.productId === id)
      .reduce((sum, item) => sum.plus(item.quantity), new Prisma.Decimal(0));
    if (
      received.plus(returned).gt(shipped) ||
      received.plus(returned).gt(purchased)
    )
      throw new ConflictException(
        'Số lượng nhận lại vượt số hàng đã xuất và chưa trả.',
      );
  }
  await lockProducts(tx, ids);
  const products = await tx.product.findMany({ where: { id: { in: ids } } });
  if (products.length !== ids.length)
    throw new ConflictException('Sản phẩm không còn đầy đủ để nhập kho.');
  for (const product of products) {
    const additions = items.filter(
      (item) => item.productId === product.id && item.condition === 'SELLABLE',
    );
    if (!additions.length) continue;
    const storeStocks = storesFromJson(product.stockByStore);
    const onHand = new Prisma.Decimal(product.stock ?? 0);
    if (
      !storeStocks
        .reduce((sum, store) => sum.plus(store.quantity), new Prisma.Decimal(0))
        .equals(onHand)
    )
      throw new ConflictException(
        'Tồn tổng và tồn cửa hàng không khớp, cần đối soát.',
      );
    for (const item of additions) {
      let store = storeStocks.find((s) => s.storeId === item.storeId);
      if (!store) {
        store = { storeId: item.storeId, quantity: 0 };
        storeStocks.push(store);
      }
      store.quantity = new Prisma.Decimal(store.quantity)
        .plus(item.quantity)
        .toNumber();
    }
    const added = additions.reduce(
      (sum, item) => sum.plus(item.quantity),
      new Prisma.Decimal(0),
    );
    if (onHand.plus(added).gt(2147483647))
      throw new ConflictException('Tồn kho sau nhập vượt giới hạn cho phép.');
    await tx.product.update({
      where: { id: product.id },
      data: { stock: onHand.plus(added), stockByStore: storeStocks },
    });
  }
  const receipt: Receipt = {
    key: input.receiptKey,
    fingerprint,
    at: new Date().toISOString(),
    actorId: actor.id,
    actorEmail: actor.email,
    items,
  };
  if (reservation) await tx.warehouseReservation.update({
    where: { id: reservation.id },
    data: {
      responsePayload: {
        ...root,
        cmidReturnsV1: [...reservationReceipts, receipt],
      },
    },
  });
  else await tx.auditLog.create({ data: {
    actorId: actor.id, actorEmail: actor.email,
    action: 'inventory.return.legacy-receipt', module: 'orders',
    entityType: 'order', entityId: orderId, afterData: receipt,
  } });
  await tx.auditLog.create({
    data: {
      actorId: actor.id,
      actorEmail: actor.email,
      action: 'inventory.return.receive',
      module: 'orders',
      entityType: 'order',
      entityId: orderId,
      afterData: { receiptKey: input.receiptKey, items, ...(!allocation ? { stockDeductionVerified: true, verificationNote: input.verificationNote!.trim() } : {}) },
    },
  });
  return returnSummary(tx, orderId);
}
