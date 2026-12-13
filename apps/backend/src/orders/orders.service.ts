import {
  activeRequest,
  assertNoActiveRequest,
  requestState,
  requestDisplayStatus,
} from './order-request-state';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import {
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
  Prisma,
  RefundStatus,
  type Order,
  type WarehouseReservation,
} from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { PromotionsService } from '../promotions/promotions.service';
import {
  getConfiguredVietinBankRecipient,
  isCassoLive,
} from '../payments/casso.config';
import {
  assertPaymentMethod,
  loadPaymentConfiguration,
  paymentCode,
  bankQrUrl,
  readPaymentSnapshot,
  currentSepayReceipt,
} from '../payments/payment-configuration';
import { hasVerifiedBankPayment } from '../payments/bank-reconciliation';
import { WarehouseService } from '../warehouse/warehouse.service';
import {
  assertAvailable,
  assertLocalCheckout,
  consumeLocalReservation,
  inventoryMode,
  lockOrderAndReservation,
  lockProducts,
  quantityByProduct,
} from '../warehouse/local-inventory';
import { CreateCheckoutOrderDto } from './dto/create-checkout-order.dto';
import { CreateRefundDto } from './dto/create-refund.dto';
import { UpdateOrderStatusDto } from './dto/update-order-status.dto';
import { allocateStores, type Allocation } from '../warehouse/store-allocation';
import {
  cancelAfterReturn,
  receiveReturn,
  returnSummary,
} from './return-receipt';
import type { ReceiveReturnDto } from './dto/receive-return.dto';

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

const adminOrderInclude = {
  ...orderInclude,
  warehouseReservation: { select: { source: true, status: true } },
  paymentTransactions: {
    select: { amount: true, status: true },
  },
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

const fulfillmentStatuses: readonly OrderStatus[] = [
  'PROCESSING',
  'AWAITING_PICKUP',
  'AWAITING_DELIVERY',
  'SHIPPING',
  'COMPLETED',
];

const dispatchedStatuses: readonly OrderStatus[] = [
  'AWAITING_DELIVERY',
  'SHIPPING',
  'COMPLETED',
];

type OrderWorkflowState = Pick<
  Order,
  'status' | 'paymentMethod' | 'paymentStatus' | 'legacyPaymentReviewRequired'
> & {
  warehouseReservation?: Pick<WarehouseReservation, 'source' | 'status'> | null;
};

function getOrderTransitionError(
  order: OrderWorkflowState,
  status: OrderStatus,
) {
  if (!allowedOrderTransitions[order.status].includes(status)) {
    return new BadRequestException(
      'Bước này chưa khả dụng. Hãy chọn trạng thái tiếp theo của đơn hàng.',
    );
  }
  if (
    status === 'COMPLETED' &&
    !['PAID', 'PARTIALLY_REFUNDED'].includes(order.paymentStatus) &&
    !(
      order.paymentMethod === 'COD' &&
      order.paymentStatus === 'PENDING' &&
      order.status === 'SHIPPING'
    )
  ) {
    return new ConflictException(
      'Cần xác nhận thanh toán trước khi hoàn thành đơn hàng.',
    );
  }
  if (status === 'CANCELLED') {
    if (
      order.paymentStatus === 'PAID' ||
      order.paymentStatus === 'PARTIALLY_REFUNDED'
    ) {
      return new ConflictException(
        'Đơn đã thu tiền. Hãy đối soát và ghi nhận hoàn tiền thực tế trước khi hủy.',
      );
    }
    if (order.warehouseReservation?.status === 'CONSUMED') {
      return new ConflictException(
        'Đơn đã xuất kho. Cần xử lý trả hàng và nhập lại tồn thực tế.',
      );
    }
  }
  if (
    fulfillmentStatuses.includes(status) &&
    order.paymentMethod !== 'COD' &&
    order.paymentStatus !== 'PAID' &&
    order.paymentStatus !== 'PARTIALLY_REFUNDED'
  ) {
    return new BadRequestException(
      'Đơn không phải COD phải được thanh toán trước khi xử lý hoặc giao hàng.',
    );
  }
  if (
    status === 'AWAITING_DELIVERY' &&
    order.warehouseReservation?.source === 'LOCAL' &&
    order.warehouseReservation.status !== 'RESERVED' &&
    order.warehouseReservation.status !== 'CONSUMED'
  ) {
    return new ConflictException('Đơn chưa có giữ hàng hợp lệ để xuất kho.');
  }
}

function withAllowedNextStatuses<T extends OrderWorkflowState>(
  order: T,
  reservation?: OrderWorkflowState['warehouseReservation'],
) {
  const { warehouseReservation = reservation, ...details } = order;
  const workflow = { ...details, warehouseReservation };
  const refunds =
    (
      order as T & {
        refunds?: Array<{ status: string; providerResponse?: string | null }>;
      }
    ).refunds ?? [];
  const requestLocked = activeRequest(refunds);
  return {
    ...details,
    displayStatus: requestDisplayStatus(refunds, order.status),
    requestLocked,
    allowedNextStatuses:
      order.legacyPaymentReviewRequired || requestLocked
        ? []
        : allowedOrderTransitions[order.status].filter(
            (status) => !getOrderTransitionError(workflow, status),
          ),
  };
}

const allowedRefundTransitions: Record<RefundStatus, readonly RefundStatus[]> =
  {
    PENDING: [RefundStatus.APPROVED, RefundStatus.REJECTED],
    APPROVED: [RefundStatus.PROCESSING, RefundStatus.REJECTED],
    PROCESSING: [RefundStatus.COMPLETED, RefundStatus.REJECTED],
    COMPLETED: [],
    REJECTED: [],
  };

const checkoutInclude = {
  ...orderInclude,
  paymentTransactions: {
    where: { method: 'BANK_TRANSFER' as const },
    orderBy: { createdAt: 'asc' as const },
    select: {
      providerRequestId: true,
      provider: true,
      providerResponse: true,
      expiresAt: true,
      recipientAccount: true,
      recipientName: true,
    },
    take: 1,
  },
} as const;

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

  async findAll() {
    const orders = await this.prisma.order.findMany({
      include: adminOrderInclude,
      orderBy: { createdAt: 'desc' },
    });
    return orders.map((order) => withAllowedNextStatuses(order));
  }

  async findOrdersForCustomer(customer: CheckoutCustomer) {
    const email = customer.email.trim().toLocaleLowerCase('en-US');

    const orders = await this.prisma.order.findMany({
      where: {
        OR: [
          { customerId: customer.id },
          // The migration links prior orders by email. Keep this fallback for
          // orders created before the migration has been applied everywhere.
          {
            customerId: null,
            customerEmail: { equals: email, mode: 'insensitive' },
          },
        ],
      },
      include: {
        ...orderInclude,
        paymentTransactions: { select: { amount: true, status: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
    return orders.map((order) => {
      const result = withAllowedNextStatuses(order);
      return {
        ...result,
        refunds: result.refunds.map((refund) => ({
          ...refund,
          providerResponse: undefined,
        })),
      };
    });
  }

  async createCheckoutOrder(
    input: CreateCheckoutOrderDto,
    customer?: CheckoutCustomer,
    checkoutKey?: string,
  ) {
    const requested = [...combineItems(input.items)].sort(([a], [b]) => a - b);
    const fingerprint = createHash('sha256')
      .update(
        JSON.stringify({
          items: requested,
          customerName: input.customerName.trim(),
          customerEmail:
            customer?.email.toLowerCase() ??
            input.customerEmail.trim().toLowerCase(),
          customerPhone: input.customerPhone.trim(),
          address: input.address.trim(),
          note: input.note?.trim() || null,
          paymentMethod: input.paymentMethod,
          promotionCode: input.promotionCode?.trim().toUpperCase() || null,
        }),
      )
      .digest('hex');
    return this.prisma.$transaction(
      async (tx) => {
        if (customer && checkoutKey) {
          await tx.$queryRaw`SELECT "id" FROM "users" WHERE "id" = ${customer.id} FOR UPDATE`;
          const previous = await tx.order.findUnique({
            where: {
              customerId_checkoutKey: { customerId: customer.id, checkoutKey },
            },
            include: checkoutInclude,
          });
          if (previous) {
            if (previous.checkoutFingerprint !== fingerprint) {
              throw new ConflictException(
                'Idempotency-Key đã được sử dụng cho nội dung đơn khác.',
              );
            }
            return checkoutResponse(previous);
          }
        }
        assertLocalCheckout();
        const order = await this.createCheckoutInTransaction(
          tx,
          input,
          customer,
          checkoutKey,
          fingerprint,
        );
        return checkoutResponse(order);
      },
      { maxWait: 12_000, timeout: 15_000 },
    );
  }

  private async createCheckoutInTransaction(
    tx: Prisma.TransactionClient,
    input: CreateCheckoutOrderDto,
    customer: CheckoutCustomer | undefined,
    checkoutKey: string | undefined,
    checkoutFingerprint: string,
  ) {
    await tx.$queryRaw`SELECT id FROM site_settings WHERE id = 1 FOR SHARE`;
    const paymentConfig = await loadPaymentConfiguration(tx);
    assertPaymentMethod(paymentConfig, input.paymentMethod);
    if (
      input.paymentMethod === 'BANK_TRANSFER' &&
      paymentConfig.provider === 'SEPAY' &&
      !(await currentSepayReceipt(tx))
    ) {
      throw new ServiceUnavailableException(
        'Chuyển khoản ngân hàng chưa được kiểm tra bằng khóa hiện tại.',
      );
    }
    const requestedItems = combineItems(input.items);
    const productIds = [...requestedItems.keys()];
    await lockProducts(tx, productIds);
    const products = await tx.product.findMany({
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
    await assertAvailable(tx, products, quantityByProduct(input.items));
    const allocation = await allocateStores(
      tx,
      products,
      quantityByProduct(input.items),
    );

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
    const recipient =
      input.paymentMethod === 'BANK_TRANSFER' ? paymentConfig : null;
    if (
      recipient &&
      (!Number.isSafeInteger(total) || total <= 0 || total > 9_999_999_999_999)
    ) {
      throw new BadRequestException('Số tiền không hợp lệ để tạo mã VietQR.');
    }
    const paymentSettings =
      input.paymentMethod === 'BANK_TRANSFER'
        ? await tx.siteSetting.findUnique({
            where: { id: 1 },
            select: { paymentQrTimeoutSeconds: true },
          })
        : null;
    const status =
      input.paymentMethod === 'COD'
        ? OrderStatus.PENDING_CONFIRMATION
        : OrderStatus.PENDING_PAYMENT;
    const orderId = createId('CMID');
    const customerEmail = customer
      ? customer.email.trim().toLocaleLowerCase('en-US')
      : input.customerEmail.trim().toLocaleLowerCase('en-US');

    const paymentExpiresAt =
      input.paymentMethod === 'BANK_TRANSFER'
        ? new Date(
            Date.now() +
              (paymentSettings?.paymentQrTimeoutSeconds ?? 300) * 1_000,
          )
        : null;
    return tx.order.create({
      data: {
        id: orderId,
        ...(customer ? { customerId: customer.id } : {}),
        ...(customer && checkoutKey
          ? { checkoutKey, checkoutFingerprint }
          : {}),
        paymentExpiresAt,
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
        ...(recipient
          ? {
              paymentTransactions: {
                create: {
                  id: createId('PAY'),
                  provider: paymentConfig.provider,
                  method: 'BANK_TRANSFER',
                  providerRequestId: paymentCode(paymentConfig.provider),
                  providerResponse: JSON.stringify({
                    cmidPaymentV1: paymentConfig,
                  }),
                  amount: total,
                  expiresAt: paymentExpiresAt,
                  recipientAccount: recipient.accountNumber,
                  recipientName: recipient.accountName,
                },
              },
            }
          : {}),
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
        warehouseReservation: {
          create: localReservation(orderId, paymentExpiresAt, allocation),
        },
      },
      include: checkoutInclude,
    });
  }

  async findPendingCheckout(customerId: number, orderId?: string) {
    const order = await this.prisma.order.findFirst({
      where: {
        ...(orderId ? { id: orderId } : {}),
        customerId,
        status: 'PENDING_PAYMENT',
        paymentStatus: 'PENDING',
        legacyPaymentReviewRequired: false,
        paymentExpiresAt: { gt: new Date() },
        warehouseReservation: { status: 'RESERVED', source: 'LOCAL' },
      },
      include: checkoutInclude,
      orderBy: { createdAt: 'desc' },
    });
    return order ? checkoutResponse(order) : null;
  }

  async findCheckoutPaymentStatus(id: string, customerId: number) {
    const order = await this.prisma.order.findUnique({
      where: { id, customerId },
      select: { status: true, paymentStatus: true },
    });
    if (!order) throw new NotFoundException('Không tìm thấy đơn hàng.');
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
    assertLocalCheckout();
    const orderId = createId('CMID');
    return this.prisma.$transaction(async (transaction) => {
      await transaction.$queryRaw`SELECT "id" FROM "quotations" WHERE "id" = ${input.quotationId} FOR UPDATE`;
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
      const quantities = quantityByProduct(input.items);
      const ids = [...quantities.keys()];
      await lockProducts(transaction, ids);
      const products = await transaction.product.findMany({
        where: { id: { in: ids } },
      });
      if (products.length !== ids.length)
        throw new ConflictException('Báo giá có sản phẩm không còn khả dụng.');
      await assertAvailable(transaction, products, quantities);
      const allocation = await allocateStores(
        transaction,
        products,
        quantities,
      );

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
          warehouseReservation: {
            create: localReservation(orderId, null, allocation),
          },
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

  async updateStatus(
    id: string,
    input: UpdateOrderStatusDto,
    actor: string,
    canOverrideStatus = false,
  ) {
    return this.prisma.$transaction(async (tx) => {
      await lockOrderAndReservation(tx, id);
      const order = await tx.order.findUnique({
        where: { id },
        include: adminOrderInclude,
      });
      if (!order) throw new NotFoundException('Không tìm thấy đơn hàng.');
      assertNoActiveRequest(order.refunds);
      if (
        input.status === 'PENDING_PAYMENT' &&
        ['PAID', 'PARTIALLY_REFUNDED', 'REFUNDED'].includes(order.paymentStatus)
      )
        throw new ConflictException(
          'Đơn đã thu tiền không thể chuyển về chờ thanh toán. Cần đối soát lịch sử đơn hàng.',
        );
      if (order.status === 'RETURNED' && input.status !== 'RETURNED')
        throw new ConflictException(
          'Đơn đã trả hàng không thể đổi trạng thái trực tiếp.',
        );
      if (input.status === 'RETURNED')
        throw new ConflictException(
          'Xác nhận trả hàng tại trang Trả hàng / Hoàn tiền.',
        );
      const note = input.note?.trim();
      const reviewRequired = order.legacyPaymentReviewRequired;
      const closesLegacyReview =
        reviewRequired && input.status === 'CANCELLED' && !!note;
      const statusChanged = order.status !== input.status;
      if (!statusChanged && !closesLegacyReview)
        return withAllowedNextStatuses(order);
      const confirmsCod =
        input.status === 'COMPLETED' &&
        order.paymentMethod === 'COD' &&
        order.paymentStatus === 'PENDING';
      if (
        confirmsCod &&
        (input.confirmCodReceived !== true || order.status !== 'SHIPPING')
      ) {
        throw new ConflictException(
          'Chỉ hoàn thành đơn COD đang giao sau khi xác nhận đã thu tiền.',
        );
      }
      if (reviewRequired && !closesLegacyReview) {
        throw new ConflictException(
          'Cần ghi chú đối soát xác nhận chưa nhận tiền để đóng đơn cũ.',
        );
      }
      if (
        (input.status === 'CANCELLED' || input.status === 'PAYMENT_FAILED') &&
        (order.paymentStatus === 'PAID' ||
          order.paymentStatus === 'PARTIALLY_REFUNDED' ||
          order.warehouseReservation?.status === 'CONSUMED')
      ) {
        throw new ConflictException(
          'Đơn đã thu tiền hoặc trừ kho. Cần đối soát hoàn tiền và hàng thực tế.',
        );
      }
      if (
        input.status === 'COMPLETED' &&
        !['PAID', 'PARTIALLY_REFUNDED'].includes(order.paymentStatus) &&
        !confirmsCod
      ) {
        throw new ConflictException(
          'Cần xác nhận thanh toán trước khi hoàn thành đơn hàng.',
        );
      }
      if (statusChanged && !closesLegacyReview) {
        const transitionError = getOrderTransitionError(order, input.status);
        if (transitionError) throw transitionError;
      }
      if (
        input.status === 'COMPLETED' &&
        order.paymentMethod === 'BANK_TRANSFER'
      ) {
        if (!(await hasVerifiedBankPayment(tx, id, order.total))) {
          throw new ConflictException(
            'Đơn chuyển khoản chưa có bằng chứng xác minh thanh toán thành công.',
          );
        }
      }
      if (
        (input.status === 'CANCELLED' || input.status === 'PAYMENT_FAILED') &&
        (!reviewRequired || closesLegacyReview)
      ) {
        const closureNote =
          input.status === 'CANCELLED'
            ? 'Đơn hàng bị hủy.'
            : 'Đơn chuyển sang trạng thái thanh toán thất bại.';
        const closed = await this.closeUnpaidOrder(
          tx,
          order,
          input.status,
          actor,
          closesLegacyReview
            ? `Đã đối soát và xác nhận chưa nhận tiền. ${note}`
            : note || closureNote,
        );
        return withAllowedNextStatuses(closed);
      }

      const reservation = order.warehouseReservation;
      const dispatchesOrder = canOverrideStatus
        ? dispatchedStatuses.includes(input.status)
        : input.status === 'AWAITING_DELIVERY' || input.status === 'COMPLETED';
      if (
        dispatchesOrder &&
        order.paymentMethod === 'BANK_TRANSFER' &&
        !['PAID', 'PARTIALLY_REFUNDED'].includes(order.paymentStatus)
      ) {
        throw new ConflictException(
          'Cần xác nhận thanh toán trước khi xuất hàng chuyển khoản.',
        );
      }
      // Đơn chuyển khoản cũ tiếp tục giữ hàng trong thời gian đối soát.
      if (
        !reviewRequired &&
        reservation?.source === 'LOCAL' &&
        reservation.status !== 'CONSUMED' &&
        dispatchesOrder
      ) {
        await consumeLocalReservation(tx, id, order.items);
      } else if (
        !reviewRequired &&
        (reservation?.source === 'REMOTE' ||
          (reservation?.source === 'LEGACY' && inventoryMode() === 'remote')) &&
        (input.status === 'AWAITING_PICKUP' ||
          (canOverrideStatus && dispatchesOrder))
      ) {
        await this.warehouse?.requestOutbound({
          id,
          items: order.items.map((item) => ({
            sku: item.sku,
            quantity: Number(item.quantity),
            productName: item.productName,
          })),
        });
      }
      if (confirmsCod) {
        await tx.paymentTransaction.create({
          data: {
            id: createId('PAY'),
            orderId: id,
            provider: 'MANUAL',
            method: 'COD',
            providerRequestId: `MANUAL-PAY-${id}`,
            amount: order.total,
            status: 'PAID',
            providerResponse: 'COD_COLLECTION_CONFIRMED',
          },
        });
      }
      const updated = await tx.order.update({
        where: { id },
        data: {
          status: input.status,
          ...(confirmsCod ? { paymentStatus: 'PAID' as const } : {}),
          statusHistory: {
            create: {
              fromStatus: order.status,
              toStatus: input.status,
              actor,
              note: confirmsCod
                ? ['Đã xác nhận thu tiền COD.', note].filter(Boolean).join(' ')
                : note || null,
            },
          },
        },
        include: adminOrderInclude,
      });
      return withAllowedNextStatuses(updated);
    });
  }

  async cancelPendingCheckout(id: string, customer: CheckoutCustomer) {
    return this.prisma.$transaction(async (tx) => {
      await lockOrderAndReservation(tx, id);
      const order = await tx.order.findUnique({
        where: { id, customerId: customer.id },
      });
      const refunds = await tx.refund.findMany({ where: { orderId: id } });
      assertNoActiveRequest(refunds);
      if (!order) throw new NotFoundException('Không tìm thấy đơn hàng.');
      if (order.status === 'CANCELLED') return order;
      if (order.legacyPaymentReviewRequired) {
        throw new ConflictException(
          'Đơn cũ đang giữ hàng để CMID đối soát khoản chuyển tiền.',
        );
      }
      if (
        order.status !== 'PENDING_PAYMENT' ||
        order.paymentStatus !== 'PENDING'
      ) {
        throw new ConflictException(
          'Chỉ có thể hủy đơn chuyển khoản đang chờ thanh toán.',
        );
      }
      return this.closeUnpaidOrder(
        tx,
        order,
        'CANCELLED',
        customer.email,
        'Khách hủy đơn đang chờ thanh toán.',
      );
    });
  }

  async expirePendingCheckouts() {
    const now = new Date();
    const due = await this.prisma.order.findMany({
      where: {
        status: 'PENDING_PAYMENT',
        paymentStatus: 'PENDING',
        legacyPaymentReviewRequired: false,
        paymentExpiresAt: { lte: now },
      },
      select: { id: true },
      orderBy: { paymentExpiresAt: 'asc' },
      take: 50,
    });
    let count = 0;
    for (const { id } of due) {
      count += await this.prisma.$transaction(async (tx) => {
        await lockOrderAndReservation(tx, id);
        const order = await tx.order.findUnique({ where: { id } });
        if (
          !order ||
          order.legacyPaymentReviewRequired ||
          order.status !== 'PENDING_PAYMENT' ||
          order.paymentStatus !== 'PENDING' ||
          !order.paymentExpiresAt ||
          order.paymentExpiresAt > now
        )
          return 0;
        const refunds = await tx.refund.findMany({ where: { orderId: id } });
        if (activeRequest(refunds)) return 0;
        await this.closeUnpaidOrder(
          tx,
          order,
          'PAYMENT_FAILED',
          'SYSTEM',
          'Đơn hết hạn thanh toán.',
        );
        return 1;
      });
    }
    return count;
  }

  private async closeUnpaidOrder(
    tx: Prisma.TransactionClient,
    order: {
      id: string;
      status: OrderStatus;
      paymentStatus: PaymentStatus;
      paymentMethod: PaymentMethod;
      legacyPaymentReviewRequired?: boolean;
    },
    status: 'CANCELLED' | 'PAYMENT_FAILED',
    actor: string,
    note: string,
  ) {
    await this.releaseLocalHold(tx, order.id);
    await tx.paymentTransaction.updateMany({
      where: { orderId: order.id, status: 'PENDING' },
      data: { status: 'FAILED' },
    });
    return tx.order.update({
      where: { id: order.id },
      data: {
        status,
        ...(order.legacyPaymentReviewRequired
          ? { legacyPaymentReviewRequired: false }
          : {}),
        ...(order.paymentMethod === 'BANK_TRANSFER' &&
        order.paymentStatus === 'PENDING'
          ? { paymentStatus: 'FAILED' as const }
          : {}),
        statusHistory: {
          create: { fromStatus: order.status, toStatus: status, actor, note },
        },
      },
      include: orderInclude,
    });
  }

  private releaseLocalHold(tx: Prisma.TransactionClient, orderId: string) {
    return tx.warehouseReservation.updateMany({
      where: { orderId, source: 'LOCAL', status: 'RESERVED' },
      data: { status: 'RELEASED' },
    });
  }

  async updatePaymentStatus(
    id: string,
    status: 'PAID' | 'FAILED',
    actor: string,
  ) {
    return this.prisma.$transaction(async (tx) => {
      await lockOrderAndReservation(tx, id);
      const order = await tx.order.findUnique({
        where: { id },
        include: adminOrderInclude,
      });
      if (!order) throw new NotFoundException('Không tìm thấy đơn hàng.');
      assertNoActiveRequest(order.refunds);
      if (order.legacyPaymentReviewRequired) {
        throw new ConflictException(
          'Đơn cũ đang chờ đối soát. Dùng thao tác đóng đơn sau khi xác nhận chưa nhận tiền.',
        );
      }
      if (
        ['CANCELLED', 'RETURNED'].includes(order.status) ||
        ['REFUNDED', 'PARTIALLY_REFUNDED'].includes(order.paymentStatus)
      ) {
        throw new BadRequestException(
          'Không thể thay đổi thanh toán của đơn đã hủy hoặc đã trả hàng, hoặc đã hoàn tiền.',
        );
      }
      if (order.paymentStatus === status) return withAllowedNextStatuses(order);
      if (status === 'FAILED') {
        if (
          order.status !== 'PENDING_PAYMENT' ||
          order.paymentStatus !== 'PENDING'
        ) {
          throw new BadRequestException(
            'Chỉ có thể đánh dấu thất bại khi đơn đang chờ thanh toán.',
          );
        }
        const failed = await this.closeUnpaidOrder(
          tx,
          order,
          'PAYMENT_FAILED',
          actor,
          'Thanh toán được xác nhận thất bại.',
        );
        return withAllowedNextStatuses(failed, order.warehouseReservation);
      }
      if (
        order.paymentMethod === 'BANK_TRANSFER' &&
        (order.status !== 'PENDING_PAYMENT' ||
          order.warehouseReservation?.status !== 'RESERVED' ||
          (!!order.paymentExpiresAt && order.paymentExpiresAt <= new Date()))
      ) {
        throw new ConflictException(
          'Đơn không còn giữ hàng hợp lệ. Hãy đối soát khoản tiền ngoài đơn.',
        );
      }

      if (order.paymentMethod === 'BANK_TRANSFER') {
        if (order.warehouseReservation?.source !== 'LOCAL') {
          throw new ConflictException(
            'Cần đối soát kho trước khi xác nhận thanh toán.',
          );
        }
        await consumeLocalReservation(tx, id, order.items);
      }

      // Keep the original bank snapshot; record manual verification separately.
      await tx.paymentTransaction.updateMany({
        where: {
          orderId: id,
          provider: { in: ['CASSO', 'SEPAY', 'MANUAL'] },
          status: 'PENDING',
        },
        data: {
          status: 'FAILED',
        },
      });
      await tx.paymentTransaction.create({
        data: {
          id: createId('PAY'),
          orderId: id,
          provider: 'MANUAL',
          method: order.paymentMethod,
          providerRequestId: `MANUAL-PAY-${id}`,
          amount: order.total,
          status: 'PAID',
        },
      });
      if (order.paymentMethod === 'BANK_TRANSFER') {
        await tx.auditLog.create({
          data: {
            actorEmail: actor,
            action: 'payment.manual.verified',
            module: 'payments',
            entityType: 'order',
            entityId: id,
            afterData: { amount: Number(order.total), verifiedBy: actor },
          },
        });
      }
      await tx.warehouseReservation.updateMany({
        where: { orderId: id, source: 'LOCAL', status: 'RESERVED' },
        data: { expiresAt: null },
      });
      const next =
        order.status === 'PENDING_PAYMENT'
          ? OrderStatus.PENDING_CONFIRMATION
          : order.status;
      const updated = await tx.order.update({
        where: { id },
        data: {
          paymentStatus: 'PAID',
          status: next,
          statusHistory: {
            create: {
              fromStatus: order.status,
              toStatus: next,
              actor,
              note: 'Thanh toán được cập nhật thành PAID.',
            },
          },
        },
        include: adminOrderInclude,
      });
      return withAllowedNextStatuses(updated);
    });
  }

  async createRefund(id: string, input: CreateRefundDto, actor: string) {
    const orderId = id.trim();
    await this.prisma.$transaction(async (tx) => {
      await lockOrderAndReservation(tx, orderId);
      const order = await tx.order.findUnique({
        where: { id: orderId },
        include: { refunds: true },
      });
      if (!order) throw new NotFoundException('Không tìm thấy đơn hàng.');
      if (
        order.paymentStatus !== 'PAID' &&
        order.paymentStatus !== 'PARTIALLY_REFUNDED'
      ) {
        throw new BadRequestException(
          'Chỉ có thể hoàn tiền cho đơn đã thanh toán.',
        );
      }
      const reservedAmount = order.refunds
        .filter((refund) => refund.status !== 'REJECTED')
        .reduce(
          (sum, refund) => sum.plus(refund.amount),
          new Prisma.Decimal(0),
        );
      const remainingAmount = new Prisma.Decimal(order.total).minus(
        reservedAmount,
      );
      if (remainingAmount.lt(input.amount)) {
        throw new BadRequestException(
          `Số tiền hoàn vượt quá số dư ${remainingAmount.toNumber().toLocaleString('vi-VN')}đ.`,
        );
      }
      await tx.refund.create({
        data: {
          id: createId('REF'),
          orderId,
          amount: input.amount,
          reason: input.reason.trim(),
          provider: 'MANUAL',
          providerRequestId: createId('MANUAL-REF'),
          status: 'PENDING',
          requestedBy: actor,
        },
      });
    });
    return this.getOrder(orderId);
  }

  async updateRefundStatus(
    id: string,
    status: RefundStatus,
    actor: string,
    proof?: string,
  ) {
    const refund = await this.prisma.refund.findUnique({
      where: { id },
      include: { order: true },
    });
    if (!refund) {
      throw new NotFoundException('Không tìm thấy yêu cầu hoàn tiền.');
    }
    if (requestState(refund.providerResponse))
      throw new ConflictException(
        'Xử lý yêu cầu bằng API Trả hàng / Hoàn tiền.',
      );
    if (refund.status === status) return this.getOrder(refund.orderId);
    if (!allowedRefundTransitions[refund.status].includes(status)) {
      throw new BadRequestException(
        `Không thể chuyển hoàn tiền từ ${refund.status} sang ${status}.`,
      );
    }

    if (status === RefundStatus.COMPLETED) {
      if (!proof?.trim())
        throw new BadRequestException(
          'Cần mã chứng từ hoàn tiền đã thực hiện.',
        );
      await this.completeRefund(refund.id, refund.orderId, actor, proof.trim());
    } else {
      const updated = await this.prisma.refund.updateMany({
        where: { id: refund.id, status: refund.status },
        data: {
          status,
          processedBy: actor,
          ...(status === RefundStatus.REJECTED
            ? { processedAt: new Date() }
            : {}),
        },
      });
      if (!updated.count)
        throw new ConflictException(
          'Yêu cầu hoàn tiền vừa thay đổi trạng thái.',
        );
    }
    return this.getOrder(refund.orderId);
  }

  private async completeRefund(
    refundId: string,
    orderId: string,
    actor: string,
    proof: string,
  ) {
    await this.prisma.$transaction(async (transaction) => {
      await lockOrderAndReservation(transaction, orderId);
      const refund = await transaction.refund.findUnique({
        where: { id: refundId },
        include: { order: true },
      });
      if (!refund) {
        throw new NotFoundException('Không tìm thấy yêu cầu hoàn tiền.');
      }
      if (refund.status === RefundStatus.COMPLETED) return;
      if (
        !allowedRefundTransitions[refund.status].includes(
          RefundStatus.COMPLETED,
        )
      ) {
        throw new ConflictException(
          'Yêu cầu hoàn tiền vừa thay đổi trạng thái.',
        );
      }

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
        ? (
            await transaction.warehouseReservation.findUnique({
              where: { orderId },
            })
          )?.status === 'CONSUMED'
          ? refund.order.status
          : getStatusAfterFullRefund(refund.order.status)
        : refund.order.status;
      if (isFullRefund && nextOrderStatus === 'CANCELLED') {
        await this.releaseLocalHold(transaction, orderId);
      }

      const updated = await transaction.refund.updateMany({
        where: { id: refund.id, status: refund.status },
        data: {
          status: RefundStatus.COMPLETED,
          providerRefundId: proof,
          processedBy: actor,
          processedAt: new Date(),
        },
      });
      if (!updated.count)
        throw new ConflictException(
          'Yêu cầu hoàn tiền vừa thay đổi trạng thái.',
        );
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
      await transaction.paymentTransaction.updateMany({
        where: { orderId, status: { in: ['PAID', 'PARTIALLY_REFUNDED'] } },
        data: { status: isFullRefund ? 'REFUNDED' : 'PARTIALLY_REFUNDED' },
      });
    });
  }

  getReturnSummary(id: string) {
    return this.prisma.$transaction((tx) => returnSummary(tx, id), {
      isolationLevel: 'RepeatableRead',
    });
  }

  receiveReturnedItems(
    id: string,
    input: ReceiveReturnDto,
    actor: { id: number; email: string },
  ) {
    return this.prisma.$transaction(
      (tx) => receiveReturn(tx, id, input, actor),
      { maxWait: 12_000, timeout: 15_000 },
    );
  }

  cancelReturnedOrder(
    id: string,
    actor: { id: number; email: string },
    note: string,
  ) {
    return this.prisma.$transaction((tx) =>
      cancelAfterReturn(tx, id, actor, note),
    );
  }

  private async getOrder(id: string) {
    const normalizedId = id.trim();
    if (!normalizedId) {
      throw new BadRequestException('Mã đơn hàng không hợp lệ.');
    }
    const order = await this.prisma.order.findUnique({
      where: { id: normalizedId },
      include: adminOrderInclude,
    });
    if (!order) throw new NotFoundException('Không tìm thấy đơn hàng.');
    return withAllowedNextStatuses(order);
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

function localReservation(
  orderId: string,
  expiresAt: Date | null,
  allocation: Allocation[],
) {
  return {
    requestId: `LOCAL-${orderId}`,
    status: 'RESERVED' as const,
    source: 'LOCAL' as const,
    requestPayload: { mode: 'local', cmidAllocationV1: allocation },
    expiresAt,
  };
}

function checkoutResponse(
  order: Omit<
    Prisma.OrderGetPayload<{ include: typeof checkoutInclude }>,
    'legacyIdempotencyKey'
  >,
) {
  const {
    checkoutKey: _key,
    checkoutFingerprint: _fingerprint,
    paymentTransactions,
    ...publicOrder
  } = order;
  void _key;
  void _fingerprint;
  const payment = paymentTransactions?.[0];
  const snapshot = readPaymentSnapshot(payment?.providerResponse);
  if (
    order.status !== 'PENDING_PAYMENT' ||
    order.paymentMethod !== 'BANK_TRANSFER' ||
    (payment && (!payment.recipientAccount || !payment.expiresAt))
  ) {
    return publicOrder;
  }
  const recipient = payment?.recipientAccount
    ? {
        accountNumber: payment.recipientAccount,
        accountName: payment.recipientName ?? 'VietinBank',
        bankName: snapshot?.bankName ?? 'VietinBank',
      }
    : getConfiguredVietinBankRecipient();
  const expiresAt = payment?.expiresAt ?? order.paymentExpiresAt;
  if (!recipient || !expiresAt) return publicOrder;

  // VietQR removed the hyphen from the old 25-character reference.
  const code =
    payment?.providerRequestId ?? order.id.slice(0, 25).replace('-', '');
  return {
    ...publicOrder,
    bankPayment: {
      code,
      expiresAt,
      ...recipient,
      qrImageUrl: bankQrUrl(
        snapshot?.bankBin ?? '970415',
        recipient.accountNumber,
        recipient.accountName,
        Number(order.total),
        code,
      ),
      requiresManualReview:
        !payment ||
        payment.provider === 'MANUAL' ||
        (payment.provider === 'CASSO' && !isCassoLive()),
    },
  };
}

function getStatusAfterFullRefund(status: OrderStatus): OrderStatus {
  if (
    status === OrderStatus.SHIPPING ||
    status === OrderStatus.COMPLETED ||
    status === OrderStatus.RETURNED
  ) {
    return status;
  }

  return OrderStatus.CANCELLED;
}
