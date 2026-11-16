import {
  BadRequestException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import {
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
  RefundStatus,
} from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { PromotionsService } from '../promotions/promotions.service';
import {
  WarehouseReservationStatus,
  type Prisma,
} from '../generated/prisma/client';
import { WarehouseService } from '../warehouse/warehouse.service';
import { CreateCheckoutOrderDto } from './dto/create-checkout-order.dto';
import { CreateRefundDto } from './dto/create-refund.dto';
import { UpdateOrderStatusDto } from './dto/update-order-status.dto';

const orderInclude = {
  items: {
    include: {
      product: {
        select: {
          images: {
            orderBy: { sortOrder: 'asc' as const },
            select: { imageUrl: true, isPrimary: true },
          },
        },
      },
    },
  },
  refunds: { orderBy: { createdAt: 'desc' as const } },
  statusHistory: { orderBy: { createdAt: 'desc' as const } },
} as const;

const allowedOrderTransitions: Record<OrderStatus, readonly OrderStatus[]> = {
  PENDING_PAYMENT: [OrderStatus.CANCELLED],
  PAYMENT_FAILED: [OrderStatus.CANCELLED],
  PENDING_CONFIRMATION: [OrderStatus.PROCESSING, OrderStatus.CANCELLED],
  PROCESSING: [OrderStatus.AWAITING_PICKUP, OrderStatus.CANCELLED],
  AWAITING_PICKUP: [OrderStatus.AWAITING_DELIVERY, OrderStatus.CANCELLED],
  AWAITING_DELIVERY: [OrderStatus.SHIPPING, OrderStatus.CANCELLED],
  SHIPPING: [OrderStatus.COMPLETED, OrderStatus.RETURNED],
  COMPLETED: [OrderStatus.RETURNED],
  CANCELLED: [],
  RETURNED: [],
};

const allowedRefundTransitions: Record<RefundStatus, readonly RefundStatus[]> =
  {
    PENDING: [RefundStatus.APPROVED, RefundStatus.REJECTED],
    APPROVED: [RefundStatus.PROCESSING, RefundStatus.REJECTED],
    PROCESSING: [RefundStatus.COMPLETED, RefundStatus.REJECTED],
    COMPLETED: [],
    REJECTED: [],
  };

type CheckoutCustomer = {
  id: number;
  email: string;
};

export type QuotationOrderInput = {
  quotationId: string;
  customerId: number;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  address: string;
  note?: string | null;
  subtotal: number;
  vat: number;
  shippingFee: number;
  total: number;
  items: Array<{
    productId: number;
    productName: string;
    sku: string;
    unit?: string | null;
    quantity: number;
    unitPrice: number;
    lineTotal: number;
  }>;
};

@Injectable()
export class OrdersService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly promotions?: PromotionsService,
    @Optional() private readonly warehouse?: WarehouseService,
  ) {}

  findAll() {
    return this.prisma.order.findMany({
      include: orderInclude,
      orderBy: { createdAt: 'desc' },
    });
  }

  findOrdersForCustomer(customer: CheckoutCustomer) {
    const email = customer.email.trim().toLocaleLowerCase('en-US');

    return this.prisma.order.findMany({
      where: {
        OR: [
          { customerId: customer.id },
          // The migration links prior orders by email. Keep this fallback for
          // orders created before the migration has been applied everywhere.
          { customerEmail: { equals: email, mode: 'insensitive' } },
        ],
      },
      include: orderInclude,
      orderBy: { createdAt: 'desc' },
    });
  }

  async createCheckoutOrder(
    input: CreateCheckoutOrderDto,
    customer?: CheckoutCustomer,
  ) {
    const requestedItems = combineItems(input.items);
    const productIds = [...requestedItems.keys()];
    const products = await this.prisma.product.findMany({
      where: {
        id: { in: productIds },
        status: 'ACTIVE',
        saleType: 'DIRECT_ORDER',
      },
    });

    if (products.length !== productIds.length) {
      throw new BadRequestException(
        'Giỏ hàng có sản phẩm không còn khả dụng để đặt hàng.',
      );
    }

    const productsById = new Map(
      products.map((product) => [product.id, product]),
    );
    const items = productIds.map((productId) => {
      const product = productsById.get(productId);
      const quantity = requestedItems.get(productId);
      if (!product || !quantity || product.price === null) {
        throw new BadRequestException('Không thể xác định giá sản phẩm.');
      }

      const unitPrice = Math.round(Number(product.price));
      if (!Number.isSafeInteger(unitPrice) || unitPrice <= 0) {
        throw new BadRequestException('Giá sản phẩm không hợp lệ.');
      }

      return {
        productId,
        productName: product.name,
        sku: product.sku,
        unitPrice,
        quantity,
        lineTotal: unitPrice * quantity,
      };
    });
    const subtotal = items.reduce((sum, item) => sum + item.lineTotal, 0);
    const promotion = input.promotionCode?.trim()
      ? await this.getPromotion(input.promotionCode, subtotal, customer)
      : null;
    const discount = promotion?.discount ?? 0;
    const taxableSubtotal = subtotal - discount;
    const vat = Math.round(taxableSubtotal * 0.1);
    const total = taxableSubtotal + vat;
    const status =
      input.paymentMethod === 'COD'
        ? OrderStatus.PENDING_CONFIRMATION
        : OrderStatus.PENDING_PAYMENT;
    const orderId = createId('CMID');
    const customerEmail = customer
      ? customer.email.trim().toLocaleLowerCase('en-US')
      : input.customerEmail.trim().toLocaleLowerCase('en-US');

    const reservation = this.warehouse
      ? await this.warehouse.reserve(
          orderId,
          items.map((item) => ({
            sku: item.sku,
            quantity: item.quantity,
            unit: productsById.get(item.productId)?.unit,
          })),
        )
      : null;
    if (
      reservation &&
      reservation.status !== WarehouseReservationStatus.RESERVED
    ) {
      throw new BadRequestException(
        reservation.errorMessage ?? 'Kho không thể giữ hàng cho đơn này.',
      );
    }

    const order = await this.prisma.order.create({
      data: {
        id: orderId,
        ...(customer ? { customerId: customer.id } : {}),
        customerName: input.customerName.trim(),
        customerEmail,
        customerPhone: input.customerPhone.trim(),
        address: input.address.trim(),
        note: input.note?.trim() || null,
        subtotal,
        discount,
        promotionCode: promotion?.code ?? null,
        vat,
        total,
        paymentMethod: input.paymentMethod,
        status,
        items: {
          create: items.map((item) => ({
            ...item,
            unit: productsById.get(item.productId)?.unit ?? null,
          })),
        },
        statusHistory: {
          create: {
            toStatus: status,
            actor: customerEmail,
            note: 'Đơn hàng được tạo từ website.',
          },
        },
        ...(reservation
          ? {
              warehouseReservation: {
                create: {
                  requestId: reservation.requestId,
                  warehouseReservationId:
                    reservation.warehouseReservationId ?? null,
                  status: reservation.status,
                  requestPayload: reservation.payload as Prisma.InputJsonValue,
                  responsePayload: reservation.payload as Prisma.InputJsonValue,
                  errorMessage: reservation.errorMessage ?? null,
                  expiresAt: reservation.expiresAt ?? null,
                },
              },
            }
          : {}),
      },
      include: orderInclude,
    });
    return order;
  }

  private async getPromotion(
    code: string,
    subtotal: number,
    customer?: CheckoutCustomer,
  ) {
    if (!this.promotions) {
      throw new BadRequestException('Không thể kiểm tra mã giảm giá lúc này.');
    }

    return this.promotions.apply(code, subtotal, customer);
  }

  async createOrderFromQuotation(input: QuotationOrderInput, actor: string) {
    const orderId = createId('CMID');
    const reservation = this.warehouse
      ? await this.warehouse.reserve(
          orderId,
          input.items.map((item) => ({
            sku: item.sku,
            quantity: item.quantity,
            unit: item.unit,
          })),
          `QUOTE-${input.quotationId}`,
        )
      : null;
    if (
      reservation &&
      reservation.status !== WarehouseReservationStatus.RESERVED
    ) {
      throw new BadRequestException(
        reservation.errorMessage ?? 'Kho không thể giữ hàng cho báo giá này.',
      );
    }

    return this.prisma.$transaction(async (transaction) => {
      const quotation = await transaction.quotation.findUnique({
        where: { id: input.quotationId },
        select: { id: true, status: true, validUntil: true, order: true },
      });
      if (!quotation) throw new NotFoundException('Không tìm thấy báo giá.');
      if (quotation.order) {
        throw new BadRequestException(
          'Báo giá này đã được chuyển thành đơn hàng.',
        );
      }
      if (quotation.validUntil.getTime() <= Date.now()) {
        await transaction.quotation.update({
          where: { id: quotation.id },
          data: { status: 'EXPIRED' },
        });
        throw new BadRequestException('Báo giá đã hết hiệu lực.');
      }
      if (quotation.status !== 'SENT') {
        throw new BadRequestException(
          'Báo giá chưa sẵn sàng để khách chấp nhận.',
        );
      }

      const order = await transaction.order.create({
        data: {
          id: orderId,
          quotationId: input.quotationId,
          customerId: input.customerId,
          customerName: input.customerName,
          customerEmail: input.customerEmail,
          customerPhone: input.customerPhone,
          address: input.address,
          note: input.note?.trim() || null,
          subtotal: input.subtotal,
          vat: input.vat,
          shippingFee: input.shippingFee,
          total: input.total,
          paymentMethod: PaymentMethod.COD,
          status: OrderStatus.PENDING_CONFIRMATION,
          items: { create: input.items },
          statusHistory: {
            create: {
              toStatus: OrderStatus.PENDING_CONFIRMATION,
              actor,
              note: `Đơn được tạo từ báo giá ${input.quotationId}.`,
            },
          },
          ...(reservation
            ? {
                warehouseReservation: {
                  create: {
                    requestId: reservation.requestId,
                    warehouseReservationId:
                      reservation.warehouseReservationId ?? null,
                    status: reservation.status,
                    requestPayload:
                      reservation.payload as Prisma.InputJsonValue,
                    responsePayload:
                      reservation.payload as Prisma.InputJsonValue,
                    errorMessage: reservation.errorMessage ?? null,
                    expiresAt: reservation.expiresAt ?? null,
                  },
                },
              }
            : {}),
        },
        include: orderInclude,
      });
      await transaction.quotation.update({
        where: { id: quotation.id },
        data: {
          status: 'CONVERTED',
          acceptedAt: new Date(),
          history: {
            create: [
              {
                fromStatus: 'SENT',
                toStatus: 'ACCEPTED',
                actor,
                note: 'Khách hàng chấp nhận báo giá.',
              },
              {
                fromStatus: 'ACCEPTED',
                toStatus: 'CONVERTED',
                actor,
                note: `Chuyển thành đơn ${order.id}.`,
              },
            ],
          },
          request: { update: { status: 'CLOSED' } },
        },
      });
      return order;
    });
  }

  async updateStatus(id: string, input: UpdateOrderStatusDto, actor: string) {
    const order = await this.getOrder(id);
    if (order.status === input.status) return order;

    if (!allowedOrderTransitions[order.status].includes(input.status)) {
      throw new BadRequestException(
        `Không thể chuyển đơn từ ${order.status} sang ${input.status}.`,
      );
    }

    if (
      new Set<OrderStatus>([
        OrderStatus.PROCESSING,
        OrderStatus.AWAITING_PICKUP,
        OrderStatus.AWAITING_DELIVERY,
        OrderStatus.SHIPPING,
        OrderStatus.COMPLETED,
      ]).has(input.status) &&
      order.paymentStatus !== PaymentStatus.PAID &&
      order.paymentMethod !== PaymentMethod.COD
    ) {
      throw new BadRequestException(
        'Đơn không phải COD phải được thanh toán trước khi xử lý hoặc giao hàng.',
      );
    }

    if (input.status === OrderStatus.CANCELLED && this.warehouse) {
      await this.warehouse.releaseReservation(
        order.id,
        input.note?.trim() || 'Đơn hàng bị hủy.',
      );
    }
    if (input.status === OrderStatus.AWAITING_PICKUP && this.warehouse) {
      await this.warehouse.requestOutbound({
        id: order.id,
        items: order.items.map((item) => ({
          sku: item.sku,
          quantity: Number(item.quantity),
          productName: item.productName,
        })),
      });
    }

    return this.prisma.order.update({
      where: { id: order.id },
      data: {
        status: input.status,
        statusHistory: {
          create: {
            fromStatus: order.status,
            toStatus: input.status,
            actor,
            note: input.note?.trim() || null,
          },
        },
      },
      include: orderInclude,
    });
  }

  async updatePaymentStatus(
    id: string,
    status: 'PAID' | 'FAILED',
    actor: string,
  ) {
    const order = await this.getOrder(id);
    if (
      order.paymentStatus === PaymentStatus.REFUNDED ||
      order.paymentStatus === PaymentStatus.PARTIALLY_REFUNDED
    ) {
      throw new BadRequestException(
        'Không thể thay đổi trực tiếp một đơn đã phát sinh hoàn tiền.',
      );
    }

    const nextPaymentStatus =
      status === 'PAID' ? PaymentStatus.PAID : PaymentStatus.FAILED;
    if (order.paymentStatus === nextPaymentStatus) return order;

    if (
      order.status === OrderStatus.CANCELLED ||
      order.status === OrderStatus.RETURNED
    ) {
      throw new BadRequestException(
        'Không thể thay đổi thanh toán của đơn đã hủy hoặc đã trả hàng.',
      );
    }

    if (status === 'FAILED' && order.status !== OrderStatus.PENDING_PAYMENT) {
      throw new BadRequestException(
        'Chỉ có thể đánh dấu thất bại khi đơn đang chờ thanh toán.',
      );
    }

    const nextOrderStatus =
      status === 'PAID' &&
      new Set<OrderStatus>([
        OrderStatus.PENDING_PAYMENT,
        OrderStatus.PAYMENT_FAILED,
      ]).has(order.status)
        ? OrderStatus.PENDING_CONFIRMATION
        : status === 'FAILED'
          ? OrderStatus.PAYMENT_FAILED
          : order.status;

    return this.prisma.order.update({
      where: { id: order.id },
      data: {
        paymentStatus: nextPaymentStatus,
        status: nextOrderStatus,
        ...(nextOrderStatus !== order.status
          ? {
              statusHistory: {
                create: {
                  fromStatus: order.status,
                  toStatus: nextOrderStatus,
                  actor,
                  note: `Thanh toán được cập nhật thành ${nextPaymentStatus}.`,
                },
              },
            }
          : {}),
      },
      include: orderInclude,
    });
  }

  async createRefund(id: string, input: CreateRefundDto, actor: string) {
    const order = await this.getOrder(id);
    if (
      order.paymentStatus !== PaymentStatus.PAID &&
      order.paymentStatus !== PaymentStatus.PARTIALLY_REFUNDED
    ) {
      throw new BadRequestException(
        'Chỉ có thể hoàn tiền cho đơn đã thanh toán.',
      );
    }

    const reservedAmount = order.refunds
      .filter((refund) => refund.status !== RefundStatus.REJECTED)
      .reduce((sum, refund) => sum + Math.round(Number(refund.amount)), 0);
    const remainingAmount = Math.round(Number(order.total)) - reservedAmount;
    if (input.amount > remainingAmount) {
      throw new BadRequestException(
        `Số tiền hoàn vượt quá số dư ${remainingAmount.toLocaleString('vi-VN')}đ.`,
      );
    }

    const refundId = createId('REF');
    const requestId = createId('MANUAL-REF');
    await this.prisma.refund.create({
      data: {
        id: refundId,
        orderId: order.id,
        amount: input.amount,
        reason: input.reason.trim(),
        provider: 'MANUAL',
        providerRequestId: requestId,
        status: RefundStatus.PENDING,
        requestedBy: actor,
      },
    });
    return this.getOrder(order.id);
  }

  async updateRefundStatus(id: string, status: RefundStatus, actor: string) {
    const refund = await this.prisma.refund.findUnique({
      where: { id },
      include: { order: true },
    });
    if (!refund) {
      throw new NotFoundException('Không tìm thấy yêu cầu hoàn tiền.');
    }
    if (refund.status === status) return this.getOrder(refund.orderId);
    if (!allowedRefundTransitions[refund.status].includes(status)) {
      throw new BadRequestException(
        `Không thể chuyển hoàn tiền từ ${refund.status} sang ${status}.`,
      );
    }

    if (status === RefundStatus.COMPLETED) {
      await this.completeRefund(refund.id, actor);
    } else {
      await this.prisma.refund.update({
        where: { id: refund.id },
        data: {
          status,
          processedBy: actor,
          ...(status === RefundStatus.REJECTED
            ? { processedAt: new Date() }
            : {}),
        },
      });
    }
    return this.getOrder(refund.orderId);
  }

  private async completeRefund(refundId: string, actor: string) {
    await this.prisma.$transaction(async (transaction) => {
      const refund = await transaction.refund.findUnique({
        where: { id: refundId },
        include: { order: true },
      });
      if (!refund) {
        throw new NotFoundException('Không tìm thấy yêu cầu hoàn tiền.');
      }
      if (refund.status === RefundStatus.COMPLETED) return;

      const nextRefundedAmount =
        Math.round(Number(refund.order.refundedAmount)) +
        Math.round(Number(refund.amount));
      const total = Math.round(Number(refund.order.total));
      if (nextRefundedAmount > total) {
        throw new BadRequestException(
          'Tổng tiền hoàn vượt quá giá trị đơn hàng.',
        );
      }

      const isFullRefund = nextRefundedAmount === total;
      const nextOrderStatus = isFullRefund
        ? getStatusAfterFullRefund(refund.order.status)
        : refund.order.status;

      await transaction.refund.update({
        where: { id: refund.id },
        data: {
          status: RefundStatus.COMPLETED,
          processedBy: actor,
          processedAt: new Date(),
        },
      });
      await transaction.order.update({
        where: { id: refund.orderId },
        data: {
          refundedAmount: nextRefundedAmount,
          paymentStatus: isFullRefund
            ? PaymentStatus.REFUNDED
            : PaymentStatus.PARTIALLY_REFUNDED,
          status: nextOrderStatus,
          ...(nextOrderStatus !== refund.order.status
            ? {
                statusHistory: {
                  create: {
                    fromStatus: refund.order.status,
                    toStatus: nextOrderStatus,
                    actor,
                    note: `Đơn được cập nhật tự động sau khi hoàn đủ ${total.toLocaleString('vi-VN')}đ.`,
                  },
                },
              }
            : {}),
        },
      });
    });
  }

  private async getOrder(id: string) {
    const normalizedId = id.trim();
    if (!normalizedId) {
      throw new BadRequestException('Mã đơn hàng không hợp lệ.');
    }
    const order = await this.prisma.order.findUnique({
      where: { id: normalizedId },
      include: orderInclude,
    });
    if (!order) throw new NotFoundException('Không tìm thấy đơn hàng.');
    return order;
  }
}

function combineItems(items: CreateCheckoutOrderDto['items']) {
  const combined = new Map<number, number>();
  for (const item of items) {
    const quantity = (combined.get(item.productId) ?? 0) + item.quantity;
    if (!Number.isSafeInteger(quantity) || quantity > 999) {
      throw new BadRequestException('Số lượng sản phẩm không hợp lệ.');
    }
    combined.set(item.productId, quantity);
  }
  return combined;
}

function createId(prefix: string) {
  return `${prefix}-${randomUUID().replace(/-/g, '')}`;
}

function getStatusAfterFullRefund(status: OrderStatus): OrderStatus {
  if (
    status === OrderStatus.SHIPPING ||
    status === OrderStatus.COMPLETED ||
    status === OrderStatus.RETURNED
  ) {
    return OrderStatus.RETURNED;
  }

  return OrderStatus.CANCELLED;
}
