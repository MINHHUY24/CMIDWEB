import { ConflictException } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client';

type Money = Prisma.Decimal | number | string;
type Line = { productId: number; quantity: Money; lineTotal: Money };
type Quantity = { productId: number; quantity: number };
/** Snapshot prices only. Round cumulative credit down to whole VND so split returns
 * cannot accumulate rounding gains. The last return recovers the remaining dong. */
export function returnPricing(
  order: {
    subtotal: Money;
    discount: Money;
    vat: Money;
    items: Line[];
    total?: Money;
    shippingFee?: Money;
  },
  returned: Quantity[],
) {
  const subtotal = new Prisma.Decimal(order.subtotal);
  const lines = order.items.reduce(
    (sum, line) => sum.plus(line.lineTotal),
    new Prisma.Decimal(0),
  );
  const goods = subtotal.minus(order.discount).plus(order.vat);
  if (
    order.total !== undefined &&
    !goods.plus(order.shippingFee ?? 0).eq(order.total)
  )
    throw new ConflictException(
      'Tổng tiền đơn cũ chưa khớp chi phí, cần đối soát.',
    );
  if (!subtotal.gt(0) || !lines.eq(subtotal) || goods.lt(0))
    throw new ConflictException(
      'Giá trị hàng của đơn cũ cần đối soát trước khi tính tiền trả hàng.',
    );
  const value = (items: Quantity[]) =>
    items.reduce((sum, item) => {
      const line = order.items.find(
        (line) => line.productId === item.productId,
      );
      if (!line || new Prisma.Decimal(line.quantity).lte(0))
        throw new ConflictException('Sản phẩm trả không thuộc đơn hàng.');
      return sum.plus(
        new Prisma.Decimal(line.lineTotal)
          .mul(item.quantity)
          .div(line.quantity),
      );
    }, new Prisma.Decimal(0));
  const prior = value(returned);
  return {
    subtotal: subtotal.toNumber(),
    goods: goods.toNumber(),
    returnedValue: prior.toNumber(),
    quote: (selected: Quantity[], available: Prisma.Decimal) => {
      const credit = (gross: Prisma.Decimal) =>
        goods
          .mul(gross)
          .div(subtotal)
          .toDecimalPlaces(0, Prisma.Decimal.ROUND_DOWN);
      return Prisma.Decimal.min(
        available,
        Prisma.Decimal.max(
          0,
          credit(prior.plus(value(selected))).minus(credit(prior)),
        ),
      );
    },
  };
}
