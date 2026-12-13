import { BadRequestException } from '@nestjs/common';
import {
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
  RefundStatus,
  Prisma,
} from '../generated/prisma/client';
import type { PrismaService } from '../prisma/prisma.service';
import type { PromotionsService } from '../promotions/promotions.service';
import { OrdersService } from './orders.service';

type PrismaMock = {
  product: { findMany: jest.Mock };
  order: {
    findMany: jest.Mock;
    findUnique: jest.Mock;
    create: jest.Mock;
    update: jest.Mock;
  };
  refund: {
    create: jest.Mock;
    findUnique: jest.Mock;
    update: jest.Mock;
  };
  $transaction: jest.Mock;
};

function createPrismaMock() {
  const product = {
    update: jest.fn(),
    findMany: jest
      .fn()
      .mockResolvedValue([{ id: 7, name: 'Đá ốp', stock: 100, stockByStore: [{ storeId: 'test', quantity: 100 }] }]),
  };
  const order = {
    update: jest.fn(),
    create: jest.fn(),
    findMany: jest.fn(),
    findUnique: jest.fn(),
  };
  const refundCreate = jest.fn();
  const transaction = {
    $queryRaw: jest.fn().mockResolvedValue([]),
    product,
    orderItem: { groupBy: jest.fn().mockResolvedValue([]) },
    warehouseReservation: {
      findMany: jest.fn().mockResolvedValue([]),
      findUnique: jest.fn().mockResolvedValue(null),
      updateMany: jest.fn(),
      update: jest.fn(),
    },
    auditLog: { create: jest.fn(), findFirst: jest.fn() },
    siteSetting: { findUnique: jest.fn().mockResolvedValue(null) },
    showroom: { findMany: jest.fn().mockResolvedValue([{ id: 'test' }]) },
    paymentTransaction: { create: jest.fn(), updateMany: jest.fn() },
    refund: {
      create: refundCreate,
      findUnique: jest.fn(),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    order,
    quotation: { findUnique: jest.fn(), update: jest.fn() },
  };
  const prisma: PrismaMock = {
    product,
    order,
    refund: {
      create: refundCreate,
      findUnique: jest.fn(),
      update: jest.fn(),
    },
    $transaction: jest.fn((operation: unknown) => {
      if (typeof operation === 'function') {
        return (operation as (value: typeof transaction) => unknown)(
          transaction,
        );
      }
      return operation;
    }),
  };

  return { prisma, transaction };
}

function orderRecord(overrides: Record<string, unknown> = {}) {
  return {
    id: 'CMID-TEST',
    total: 11_000,
    refundedAmount: 0,
    paymentMethod: PaymentMethod.BANK_TRANSFER,
    paymentStatus: PaymentStatus.PENDING,
    status: OrderStatus.PENDING_PAYMENT,
    refunds: [],
    items: [],
    statusHistory: [],
    warehouseReservation: { source: 'LOCAL', status: 'RESERVED' },
    ...overrides,
  };
}

function createService(
  prisma: PrismaMock,
  promotions?: Pick<PromotionsService, 'apply'>,
) {
  return {
    service: new OrdersService(
      prisma as unknown as PrismaService,
      promotions as PromotionsService | undefined,
    ),
  };
}

describe('OrdersService workflow', () => {
  it('returns only the available next statuses for admin orders', async () => {
    const { prisma } = createPrismaMock();
    const { service } = createService(prisma);
    prisma.order.findMany.mockResolvedValue([
      orderRecord({ status: OrderStatus.PENDING_CONFIRMATION, paymentStatus: PaymentStatus.PAID }),
      orderRecord({ status: OrderStatus.PENDING_CONFIRMATION }),
      orderRecord({ status: OrderStatus.SHIPPING, paymentStatus: PaymentStatus.PAID }),
      orderRecord({ status: OrderStatus.PENDING_PAYMENT, legacyPaymentReviewRequired: true }),
      orderRecord({
        status: OrderStatus.AWAITING_PICKUP,
        paymentStatus: PaymentStatus.PAID,
        warehouseReservation: { source: 'LOCAL', status: 'RELEASED' },
      }),
    ]);

    const rows = await service.findAll();
    expect(rows.map((order) => order.allowedNextStatuses)).toEqual([
      [OrderStatus.PROCESSING],
      [OrderStatus.CANCELLED],
      [OrderStatus.COMPLETED, OrderStatus.RETURNED],
      [],
      [],
    ]);
  });

  it('rejects completing a paid order before the shipping steps', async () => {
    const { prisma } = createPrismaMock();
    const { service } = createService(prisma);
    prisma.order.findUnique.mockResolvedValue(
      orderRecord({ status: OrderStatus.PENDING_CONFIRMATION, paymentStatus: PaymentStatus.PAID }),
    );

    await expect(service.updateStatus(
      'CMID-TEST',
      { status: OrderStatus.COMPLETED },
      'admin@example.com',
    )).rejects.toThrow('Hãy chọn trạng thái tiếp theo của đơn hàng.');
    expect(prisma.order.update).not.toHaveBeenCalled();
  });

  it('does not allow even an override to complete an unpaid order', async () => {
    const { prisma } = createPrismaMock();
    const { service } = createService(prisma);
    prisma.order.findUnique.mockResolvedValue(orderRecord({ status: OrderStatus.SHIPPING, paymentMethod: PaymentMethod.COD }));
    await expect(service.updateStatus('CMID-TEST', { status: OrderStatus.COMPLETED }, 'admin@example.com', true))
      .rejects.toThrow('sau khi xác nhận đã thu tiền');
    expect(prisma.order.update).not.toHaveBeenCalled();
  });

  it('does not allow an override to skip delivery steps for a paid order', async () => {
    const { prisma } = createPrismaMock();
    const { service } = createService(prisma);
    prisma.order.findUnique.mockResolvedValue(orderRecord({ status: OrderStatus.PENDING_CONFIRMATION, paymentStatus: PaymentStatus.PAID }));
    await expect(service.updateStatus('CMID-TEST', { status: OrderStatus.COMPLETED }, 'admin@example.com', true))
      .rejects.toThrow('Hãy chọn trạng thái tiếp theo của đơn hàng');
    expect(prisma.order.update).not.toHaveBeenCalled();
  });

  it.each([PaymentStatus.PAID, PaymentStatus.PARTIALLY_REFUNDED, PaymentStatus.REFUNDED])(
    'does not move a collected order back to pending payment, even with override: %s',
    async (paymentStatus) => {
      const { prisma } = createPrismaMock();
      const { service } = createService(prisma);
      prisma.order.findUnique.mockResolvedValue(orderRecord({ status: OrderStatus.COMPLETED, paymentStatus }));
      await expect(service.updateStatus('CMID-TEST', { status: OrderStatus.PENDING_PAYMENT }, 'admin@example.com', true))
        .rejects.toThrow('không thể chuyển về chờ thanh toán');
      expect(prisma.order.update).not.toHaveBeenCalled();
    },
  );

  it('creates a COD order in confirmation state with server-calculated totals', async () => {
    const { prisma } = createPrismaMock();
    const { service } = createService(prisma);
    prisma.product.findMany.mockResolvedValue([
      {
        id: 7,
        name: 'Ghế thử nghiệm',
        sku: 'GHE-01',
        price: 100_000,
        stock: 10,
        stockByStore: [{ storeId: 'test', quantity: 10 }],
      },
    ]);
    prisma.order.create.mockImplementation((input: unknown) => input);

    await service.createCheckoutOrder({
      customerName: 'Khách hàng',
      customerEmail: 'KHACH@example.com',
      customerPhone: '0909000000',
      address: 'TP. Hồ Chí Minh',
      paymentMethod: 'COD',
      items: [{ productId: 7, quantity: 2 }],
    });

    const createCalls = prisma.order.create.mock.calls as unknown[][];
    const input = createCalls[0][0] as {
      data: {
        subtotal: number;
        vat: number;
        total: number;
        status: OrderStatus;
        paymentMethod: PaymentMethod;
        customerEmail: string;
        statusHistory: { create: { toStatus: OrderStatus } };
      };
    };
    expect(input.data).toMatchObject({
      subtotal: 200_000,
      vat: 20_000,
      total: 220_000,
      status: OrderStatus.PENDING_CONFIRMATION,
      paymentMethod: PaymentMethod.COD,
      customerEmail: 'khach@example.com',
    });
    expect(input.data.statusHistory.create.toStatus).toBe(
      OrderStatus.PENDING_CONFIRMATION,
    );
  });

  it('links an authenticated checkout to the customer account and uses its verified email', async () => {
    const { prisma } = createPrismaMock();
    const { service } = createService(prisma);
    prisma.product.findMany.mockResolvedValue([
      {
        id: 7,
        name: 'Ghế thử nghiệm',
        sku: 'GHE-01',
        price: 100_000,
        stock: 10,
        stockByStore: [{ storeId: 'test', quantity: 10 }],
      },
    ]);
    prisma.order.create.mockImplementation((input: unknown) => input);

    await service.createCheckoutOrder(
      {
        customerName: 'Khách hàng',
        customerEmail: 'untrusted@example.com',
        customerPhone: '0909000000',
        address: 'TP. Hồ Chí Minh',
        paymentMethod: 'COD',
        items: [{ productId: 7, quantity: 1 }],
      },
      { id: 17, email: 'Owner@Example.com' },
    );

    const createCalls = prisma.order.create.mock.calls as unknown[][];
    const input = createCalls[0][0] as {
      data: { customerId: number; customerEmail: string };
    };
    expect(input.data).toMatchObject({
      customerId: 17,
      customerEmail: 'owner@example.com',
    });
  });

  it('recalculates the order total on the server when a promotion is applied', async () => {
    const { prisma } = createPrismaMock();
    const promotions = {
      apply: jest.fn().mockResolvedValue({
        code: 'CMIDNEW',
        name: 'Ưu đãi thành viên mới',
        type: 'PERCENT',
        discount: 10_000,
      }),
    };
    const { service } = createService(prisma, promotions);
    prisma.product.findMany.mockResolvedValue([
      {
        id: 7,
        name: 'Ghế thử nghiệm',
        sku: 'GHE-01',
        price: 100_000,
        stock: 10,
        stockByStore: [{ storeId: 'test', quantity: 10 }],
      },
    ]);
    prisma.order.create.mockImplementation((input: unknown) => input);

    await service.createCheckoutOrder({
      customerName: 'Khách hàng',
      customerEmail: 'khach@example.com',
      customerPhone: '0909000000',
      address: 'TP. Hồ Chí Minh',
      promotionCode: 'cmidnew',
      paymentMethod: 'COD',
      items: [{ productId: 7, quantity: 2 }],
    });

    expect(promotions.apply).toHaveBeenCalledWith(
      'cmidnew',
      200_000,
      undefined,
    );
    const createCalls = prisma.order.create.mock.calls as unknown[][];
    const input = createCalls[0][0] as {
      data: {
        discount: number;
        promotionCode: string | null;
        vat: number;
        total: number;
      };
    };
    expect(input.data).toMatchObject({
      discount: 10_000,
      promotionCode: 'CMIDNEW',
      vat: 19_000,
      total: 209_000,
    });
  });

  it('finds orders linked to the customer and legacy orders with the same email', async () => {
    const { prisma } = createPrismaMock();
    const { service } = createService(prisma);
    prisma.order.findMany.mockResolvedValue([]);

    await service.findOrdersForCustomer({
      id: 17,
      email: 'Owner@Example.com',
    });

    expect(prisma.order.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          OR: [
            { customerId: 17 },
            {
              customerId: null,
              customerEmail: {
                equals: 'owner@example.com',
                mode: 'insensitive',
              },
            },
          ],
        },
      }),
    );
  });

  it('converts one sent quotation into an immutable linked COD order', async () => {
    const { prisma, transaction } = createPrismaMock();
    const { service } = createService(prisma);
    transaction.quotation.findUnique.mockResolvedValue({
      id: 'QUOTE-01',
      status: 'SENT',
      validUntil: new Date(Date.now() + 60_000),
      order: null,
    });
    transaction.order.create.mockResolvedValue({ id: 'CMID-FROM-QUOTE' });

    await service.createOrderFromQuotation(
      {
        quotationId: 'QUOTE-01',
        customerId: 17,
        customerName: 'Khách hàng',
        customerEmail: 'khach@example.com',
        customerPhone: '0909000000',
        address: 'TP. Hồ Chí Minh',
        subtotal: 190_000,
        vat: 19_000,
        shippingFee: 5_000,
        total: 214_000,
        items: [
          {
            productId: 7,
            productName: 'Đá ốp',
            sku: 'DA-01',
            unit: 'm²',
            quantity: 2.5,
            unitPrice: 80_000,
            lineTotal: 190_000,
          },
        ],
      },
      'khach@example.com',
    );

    const createCalls = transaction.order.create.mock.calls as unknown[][];
    const createInput = createCalls[0][0] as {
      data: {
        quotationId: string;
        customerId: number;
        paymentMethod: PaymentMethod;
        total: number;
        items: { create: Array<{ quantity: number; unit?: string }> };
      };
    };
    expect(createInput.data).toMatchObject({
      quotationId: 'QUOTE-01',
      customerId: 17,
      paymentMethod: PaymentMethod.COD,
      total: 214_000,
    });
    expect(createInput.data.items.create).toEqual([
      expect.objectContaining({ quantity: 2.5, unit: 'm²' }),
    ]);
    const quotationUpdates = transaction.quotation.update.mock
      .calls as unknown[][];
    const quotationUpdate = quotationUpdates[0][0] as {
      where: { id: string };
      data: { status: string; request: { update: { status: string } } };
    };
    expect(quotationUpdate).toMatchObject({
      where: { id: 'QUOTE-01' },
      data: { status: 'CONVERTED', request: { update: { status: 'CLOSED' } } },
    });
  });

  it('rejects a second conversion for a quotation that already has an order', async () => {
    const { prisma, transaction } = createPrismaMock();
    const { service } = createService(prisma);
    transaction.quotation.findUnique.mockResolvedValue({
      id: 'QUOTE-01',
      status: 'SENT',
      validUntil: new Date(Date.now() + 60_000),
      order: { id: 'CMID-EXISTS' },
    });

    await expect(
      service.createOrderFromQuotation(
        {
          quotationId: 'QUOTE-01',
          customerId: 17,
          customerName: 'Khách hàng',
          customerEmail: 'khach@example.com',
          customerPhone: '0909000000',
          address: 'TP. Hồ Chí Minh',
          subtotal: 1,
          vat: 0,
          shippingFee: 0,
          total: 1,
          items: [
            {
              productId: 7,
              productName: 'Đá ốp',
              sku: 'DA-01',
              quantity: 1,
              unitPrice: 1,
              lineTotal: 1,
            },
          ],
        },
        'khach@example.com',
      ),
    ).rejects.toThrow('đã được chuyển thành đơn hàng');
    expect(transaction.order.create).not.toHaveBeenCalled();
  });

  it('blocks processing for an unpaid non-COD order', async () => {
    const { prisma } = createPrismaMock();
    const { service } = createService(prisma);
    prisma.order.findUnique.mockResolvedValue(
      orderRecord({ status: OrderStatus.PENDING_CONFIRMATION }),
    );

    await expect(
      service.updateStatus(
        'CMID-TEST',
        { status: OrderStatus.PROCESSING },
        'admin@example.com',
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.order.update).not.toHaveBeenCalled();
  });

  it('moves a paid processed order into the pickup queue', async () => {
    const { prisma } = createPrismaMock();
    const { service } = createService(prisma);
    prisma.order.findUnique.mockResolvedValue(
      orderRecord({
        paymentStatus: PaymentStatus.PAID,
        status: OrderStatus.PROCESSING,
      }),
    );
    prisma.order.update.mockResolvedValue(orderRecord());

    await service.updateStatus(
      'CMID-TEST',
      { status: OrderStatus.AWAITING_PICKUP },
      'admin@example.com',
    );

    const updateCalls = prisma.order.update.mock.calls as unknown[][];
    const input = updateCalls[0][0] as {
      data: {
        status: OrderStatus;
        statusHistory: {
          create: { fromStatus: OrderStatus; toStatus: OrderStatus };
        };
      };
    };
    expect(input.data.status).toBe(OrderStatus.AWAITING_PICKUP);
    expect(input.data.statusHistory.create).toMatchObject({
      fromStatus: OrderStatus.PROCESSING,
      toStatus: OrderStatus.AWAITING_PICKUP,
    });
  });

  it('marks a bank-transfer order paid and advances it to confirmation', async () => {
    const { prisma, transaction } = createPrismaMock();
    const { service } = createService(prisma);
    prisma.order.findUnique.mockResolvedValue(orderRecord({ items: [{ productId: 7, quantity: 1 }] }));
    transaction.orderItem.groupBy.mockResolvedValue([{ productId: 7, _sum: { quantity: new Prisma.Decimal(1) } }]);
    const payload = { cmidAllocationV1: [{ productId: 7, storeId: 'test', quantity: 1 }] };
    transaction.warehouseReservation.findUnique.mockResolvedValue({ source: 'LOCAL', status: 'RESERVED', requestPayload: payload });
    transaction.warehouseReservation.findMany.mockResolvedValue([{ requestPayload: payload, order: { items: [{ productId: 7, quantity: new Prisma.Decimal(1) }] } }]);
    prisma.order.update.mockResolvedValue(orderRecord());

    await service.updatePaymentStatus('CMID-TEST', 'PAID', 'admin@example.com');

    const updateCalls = prisma.order.update.mock.calls as unknown[][];
    const input = updateCalls[0][0] as {
      data: {
        paymentStatus: PaymentStatus;
        status: OrderStatus;
        statusHistory: {
          create: { fromStatus: OrderStatus; toStatus: OrderStatus };
        };
      };
    };
    expect(input.data.paymentStatus).toBe(PaymentStatus.PAID);
    expect(input.data.status).toBe(OrderStatus.PENDING_CONFIRMATION);
    expect(input.data.statusHistory.create).toEqual({
      fromStatus: OrderStatus.PENDING_PAYMENT,
      toStatus: OrderStatus.PENDING_CONFIRMATION,
      actor: 'admin@example.com',
      note: 'Thanh toán được cập nhật thành PAID.',
    });
  });

  it('does not mark a cancelled order as paid', async () => {
    const { prisma } = createPrismaMock();
    const { service } = createService(prisma);
    prisma.order.findUnique.mockResolvedValue(
      orderRecord({ status: OrderStatus.CANCELLED }),
    );

    await expect(
      service.updatePaymentStatus('CMID-TEST', 'PAID', 'admin@example.com'),
    ).rejects.toThrow('đơn đã hủy hoặc đã trả hàng');
    expect(prisma.order.update).not.toHaveBeenCalled();
  });

  it('creates a pending manual refund without changing payment totals early', async () => {
    const { prisma } = createPrismaMock();
    const { service } = createService(prisma);
    const paidOrder = orderRecord({
      paymentStatus: PaymentStatus.PAID,
      status: OrderStatus.COMPLETED,
    });
    prisma.order.findUnique.mockResolvedValue(paidOrder);
    prisma.refund.create.mockResolvedValue({ id: 'REF-TEST' });

    await service.createRefund(
      'CMID-TEST',
      { amount: 5_000, reason: 'Khách trả lại một phần hàng' },
      'admin@example.com',
    );

    const refundCreateCalls = prisma.refund.create.mock.calls as unknown[][];
    const input = refundCreateCalls[0][0] as { data: Record<string, unknown> };
    expect(input.data).toMatchObject({
      orderId: 'CMID-TEST',
      amount: 5_000,
      provider: 'MANUAL',
      status: RefundStatus.PENDING,
      requestedBy: 'admin@example.com',
    });
    expect(prisma.order.update).not.toHaveBeenCalled();
  });

  it('completes a full manual refund without declaring goods returned', async () => {
    const { prisma, transaction } = createPrismaMock();
    const { service } = createService(prisma);
    const completedOrder = orderRecord({
      paymentStatus: PaymentStatus.PAID,
      status: OrderStatus.COMPLETED,
    });
    prisma.refund.findUnique.mockResolvedValue({
      id: 'REF-TEST',
      orderId: 'CMID-TEST',
      provider: 'MANUAL',
      status: RefundStatus.PROCESSING,
      order: completedOrder,
    });
    transaction.refund.findUnique.mockResolvedValue({
      id: 'REF-TEST',
      orderId: 'CMID-TEST',
      amount: 11_000,
      status: RefundStatus.PROCESSING,
      order: completedOrder,
    });
    prisma.order.findUnique.mockResolvedValue(completedOrder);

    await service.updateRefundStatus(
      'REF-TEST',
      RefundStatus.COMPLETED,
      'admin@example.com',
      'TEST-REFUND-PROOF',
    );

    const refundUpdateCalls = transaction.refund.updateMany.mock
      .calls as unknown[][];
    const refundInput = refundUpdateCalls[0][0] as {
      where: { id: string };
      data: Record<string, unknown>;
    };
    expect(refundInput.where).toEqual({
      id: 'REF-TEST',
      status: RefundStatus.PROCESSING,
    });
    expect(refundInput.data).toMatchObject({
      status: RefundStatus.COMPLETED,
      processedBy: 'admin@example.com',
    });

    const orderUpdateCalls = transaction.order.update.mock.calls as unknown[][];
    const orderInput = orderUpdateCalls[0][0] as {
      where: { id: string };
      data: {
        refundedAmount: number;
        paymentStatus: PaymentStatus;
        status: OrderStatus;
        statusHistory?: unknown;
      };
    };
    expect(orderInput.where).toEqual({ id: 'CMID-TEST' });
    expect(orderInput.data).toMatchObject({
      refundedAmount: 11_000,
      paymentStatus: PaymentStatus.REFUNDED,
      status: OrderStatus.COMPLETED,
    });
    expect(orderInput.data.statusHistory).toBeUndefined();
  });
});
