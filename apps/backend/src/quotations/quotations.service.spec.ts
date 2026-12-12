import { BadRequestException } from '@nestjs/common';
import {
  QuotationRequestStatus,
  QuotationStatus,
} from '../generated/prisma/client';
import type { OrdersService } from '../orders/orders.service';
import type { PrismaService } from '../prisma/prisma.service';
import { QuotationsService } from './quotations.service';

function createService() {
  const prisma = {
    quotationRequest: {
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
    quotation: {
      create: jest.fn(),
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      update: jest.fn(),
      findMany: jest.fn(),
    },
    user: { findUnique: jest.fn() },
    product: { findMany: jest.fn() },
  };
  const orders = { createOrderFromQuotation: jest.fn() };
  return {
    prisma,
    orders,
    service: new QuotationsService(
      prisma as unknown as PrismaService,
      orders as unknown as OrdersService,
    ),
  };
}

const sales = {
  id: 2,
  email: 'sales@cmid.vn',
  role: 'SALES_STAFF',
  permissions: ['quotation.create'],
};
const customer = {
  id: 17,
  email: 'khach@example.com',
  role: 'CUSTOMER',
  permissions: [],
};

describe('QuotationsService workflow', () => {
  it('reuses an idempotent quotation request and rejects a changed payload', async () => {
    const { prisma, service } = createService();
    prisma.user.findUnique.mockResolvedValue({
      fullName: 'Khách',
      email: 'khach@example.com',
      phone: '0900000000',
      isActive: true,
    });
    prisma.product.findMany.mockResolvedValue([
      { id: 7, name: 'Sơn', sku: 'SON', unit: 'thùng' },
    ]);
    prisma.quotationRequest.findFirst.mockResolvedValueOnce(null);
    prisma.quotationRequest.create.mockImplementation(
      (args: { data: { requestHash: string } }) => ({
        id: 'QREQ-01',
        requestHash: args.data.requestHash,
      }),
    );
    const input = {
      requestKey: 'a70fc5d1-1207-5fa9-abcb-206224df9e83',
      siteAddress: 'Địa chỉ',
      items: [{ productId: 7, quantity: 2, unit: 'thùng' }],
    };
    const first = await service.createRequest(input, customer);
    prisma.quotationRequest.findFirst.mockResolvedValue(first);
    await expect(service.createRequest(input, customer)).resolves.toEqual(
      first,
    );
    await expect(
      service.createRequest(
        { ...input, siteAddress: 'Địa chỉ khác' },
        customer,
      ),
    ).rejects.toThrow('Mã yêu cầu đã được dùng với dữ liệu khác.');
    expect(prisma.quotationRequest.create).toHaveBeenCalledTimes(1);
  });
  it('assigns a newly received request to the sales user who accepts it', async () => {
    const { prisma, service } = createService();
    prisma.quotationRequest.findUnique.mockResolvedValue({
      id: 'QREQ-01',
      status: QuotationRequestStatus.NEW,
      assignedToId: null,
    });
    prisma.user.findUnique.mockResolvedValue({
      id: 2,
      isActive: true,
      role: 'SALES_STAFF',
    });
    prisma.quotationRequest.update.mockImplementation(
      (value: unknown) => value,
    );

    await service.updateRequest(
      'QREQ-01',
      { status: QuotationRequestStatus.PROCESSING },
      sales,
    );

    const updateCalls = prisma.quotationRequest.update.mock
      .calls as unknown[][];
    const updateInput = updateCalls[0][0] as {
      data: { assignedToId: number; status: QuotationRequestStatus };
    };
    expect(updateInput.data).toMatchObject({
      assignedToId: 2,
      status: QuotationRequestStatus.PROCESSING,
    });
  });

  it('invalidates draft and sent quotations when Sales cancels a request', async () => {
    const { prisma, service } = createService();
    prisma.quotationRequest.findUnique.mockResolvedValue({
      id: 'QREQ-01',
      status: QuotationRequestStatus.QUOTED,
      assignedToId: 2,
    });
    prisma.quotationRequest.update.mockImplementation(
      (value: unknown) => value,
    );

    await service.updateRequest(
      'QREQ-01',
      { status: QuotationRequestStatus.CANCELLED },
      sales,
    );

    const updateCalls = prisma.quotationRequest.update.mock
      .calls as unknown[][];
    const updateInput = updateCalls[0][0] as {
      data: {
        quotations: { updateMany: { data: { status: QuotationStatus } } };
      };
    };
    expect(updateInput.data.quotations.updateMany.data.status).toBe(
      QuotationStatus.EXPIRED,
    );
  });

  it('calculates quotation totals on the server from requested products only', async () => {
    const { prisma, service } = createService();
    prisma.quotationRequest.findUnique.mockResolvedValue({
      id: 'QREQ-01',
      customerId: 17,
      status: QuotationRequestStatus.PROCESSING,
      items: [{ productId: 7, productName: 'Đá ốp', sku: 'DA-01', unit: 'm²' }],
    });
    prisma.quotation.create.mockImplementation((value: unknown) => value);

    await service.createQuotation(
      {
        requestId: 'QREQ-01',
        validUntil: new Date(Date.now() + 60_000).toISOString(),
        vatPercent: 10,
        shippingFee: 5_000,
        items: [
          { productId: 7, quantity: 2.5, unitPrice: 80_000, discount: 10_000 },
        ],
      },
      sales,
    );

    const quotationCreateCalls = prisma.quotation.create.mock
      .calls as unknown[][];
    const input = quotationCreateCalls[0][0] as {
      data: Record<string, unknown>;
    };
    expect(input.data).toMatchObject({
      requestId: 'QREQ-01',
      subtotal: 190_000,
      discount: 10_000,
      vat: 19_000,
      shippingFee: 5_000,
      total: 214_000,
    });
    expect(input.data.items).toEqual({
      create: [
        expect.objectContaining({
          sku: 'DA-01',
          quantity: 2.5,
          lineTotal: 190_000,
        }),
      ],
    });
  });

  it('rejects a quotation line that was not requested by the customer', async () => {
    const { prisma, service } = createService();
    prisma.quotationRequest.findUnique.mockResolvedValue({
      id: 'QREQ-01',
      customerId: 17,
      status: QuotationRequestStatus.PROCESSING,
      items: [{ productId: 7, productName: 'Đá ốp', sku: 'DA-01', unit: 'm²' }],
    });

    await expect(
      service.createQuotation(
        {
          requestId: 'QREQ-01',
          validUntil: new Date(Date.now() + 60_000).toISOString(),
          items: [{ productId: 8, quantity: 1, unitPrice: 10_000 }],
        },
        sales,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.quotation.create).not.toHaveBeenCalled();
  });

  it('passes the persisted snapshot to atomic order conversion only for its customer', async () => {
    const { prisma, orders, service } = createService();
    const quote = {
      id: 'QUOTE-01',
      status: QuotationStatus.SENT,
      validUntil: new Date(Date.now() + 60_000),
      subtotal: 190_000,
      vat: 19_000,
      shippingFee: 5_000,
      total: 214_000,
      note: 'Giao giờ hành chính',
      request: {
        customerName: 'Khách hàng',
        customerEmail: 'khach@example.com',
        customerPhone: '0909000000',
        siteAddress: 'TP. Hồ Chí Minh',
      },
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
    };
    prisma.quotation.findFirst.mockResolvedValue(quote);
    orders.createOrderFromQuotation.mockResolvedValue({
      id: 'CMID-FROM-QUOTE',
    });

    const result = await service.acceptQuotation('QUOTE-01', customer);

    expect(orders.createOrderFromQuotation).toHaveBeenCalledWith(
      expect.objectContaining({
        quotationId: 'QUOTE-01',
        customerId: 17,
        total: 214_000,
        items: [expect.objectContaining({ sku: 'DA-01', quantity: 2.5 })],
      }),
      'khach@example.com',
    );
    expect(result.order.id).toBe('CMID-FROM-QUOTE');
  });
});
