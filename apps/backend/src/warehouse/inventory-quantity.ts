import { ConflictException } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client';

export function quantityByProduct(
  items: Array<{ productId: number; quantity: number | Prisma.Decimal }>,
) {
  const quantities = new Map<number, Prisma.Decimal>();
  for (const item of items)
    quantities.set(
      item.productId,
      new Prisma.Decimal(quantities.get(item.productId) ?? 0).plus(
        item.quantity,
      ),
    );
  return quantities;
}

export function assertStockQuantityPrecision(quantity: Prisma.Decimal) {
  if (!quantity.isFinite() || quantity.lte(0) || quantity.decimalPlaces() > 2) {
    throw new ConflictException(
      'Số lượng xuất kho phải dương và có tối đa hai chữ số thập phân.',
    );
  }
}
