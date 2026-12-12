import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import {
  QuotationRequestStatus,
  QuotationStatus,
  SaleType,
} from '../generated/prisma/client';
import type { AuthenticatedUser } from '../auth/auth.types';
import { OrdersService } from '../orders/orders.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  CreateQuotationDto,
  type QuotationItemDto,
} from './dto/create-quotation.dto';
import { CreateQuotationRequestDto } from './dto/create-quotation-request.dto';
import { UpdateQuotationRequestDto } from './dto/update-quotation-request.dto';
import { UpdateQuotationDto } from './dto/update-quotation.dto';

const quotationInclude = {
  request: {
    include: {
      items: true,
      customer: {
        select: { id: true, fullName: true, email: true, phone: true },
      },
    },
  },
  items: true,
  history: { orderBy: { createdAt: 'asc' as const } },
  order: { select: { id: true, status: true, createdAt: true } },
} as const;

const requestInclude = {
  items: true,
  customer: { select: { id: true, fullName: true, email: true, phone: true } },
  assignedTo: { select: { id: true, fullName: true, email: true } },
  quotations: {
    select: { id: true, code: true, status: true, validUntil: true },
  },
} as const;

@Injectable()
export class QuotationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly orders: OrdersService,
  ) {}

  async createRequest(
    input: CreateQuotationRequestDto,
    customer: AuthenticatedUser,
  ) {
    const profile = await this.prisma.user.findUnique({
      where: { id: customer.id },
      select: { fullName: true, email: true, phone: true, isActive: true },
    });
    if (!profile?.isActive) {
      throw new ForbiddenException('Tài khoản khách hàng không còn hoạt động.');
    }
    if (!profile.phone?.trim()) {
      throw new BadRequestException(
        'Vui lòng cập nhật số điện thoại trong hồ sơ trước khi gửi yêu cầu báo giá.',
      );
    }
    const requestHash = input.requestKey
      ? createHash('sha256')
          .update(
            JSON.stringify({
              siteAddress: input.siteAddress.trim(),
              note: input.note?.trim() || null,
              attachmentUrls: input.attachmentUrls ?? [],
              items: input.items,
            }),
          )
          .digest('hex')
      : null;
    const findExisting = async () => {
      if (!input.requestKey) return null;
      const existing = await this.prisma.quotationRequest.findFirst({
        where: { customerId: customer.id, requestKey: input.requestKey },
        include: requestInclude,
      });
      if (existing && existing.requestHash !== requestHash) {
        throw new ConflictException(
          'Mã yêu cầu đã được dùng với dữ liệu khác.',
        );
      }
      return existing;
    };
    const existing = await findExisting();
    if (existing) return existing;
    const productIds = [...new Set(input.items.map((item) => item.productId))];
    const products = await this.prisma.product.findMany({
      where: {
        id: { in: productIds },
        status: 'ACTIVE',
        saleType: SaleType.REQUEST_QUOTE,
      },
      select: { id: true, name: true, sku: true, unit: true },
    });
    if (products.length !== productIds.length) {
      throw new BadRequestException(
        'Một hoặc nhiều sản phẩm không còn nhận yêu cầu báo giá.',
      );
    }
    const productById = new Map(
      products.map((product) => [product.id, product]),
    );
    const items = mergeRequestItems(input.items).map((item) => {
      const product = productById.get(item.productId);
      if (!product)
        throw new BadRequestException('Sản phẩm báo giá không hợp lệ.');
      if (
        input.requestKey &&
        item.unit?.trim() &&
        item.unit.trim() !== product.unit?.trim()
      ) {
        throw new BadRequestException(
          'Đơn vị báo giá không khớp đơn vị sản phẩm.',
        );
      }
      return {
        productId: product.id,
        productName: product.name,
        sku: product.sku,
        unit: item.unit?.trim() || product.unit || null,
        quantity: normalizeQuantity(item.quantity),
      };
    });

    try {
      return await this.prisma.quotationRequest.create({
        data: {
          code: createCode('QREQ'),
          customerId: customer.id,
          customerName: profile.fullName,
          customerEmail: profile.email,
          customerPhone: profile.phone.trim(),
          siteAddress: input.siteAddress.trim(),
          note: input.note?.trim() || null,
          requestKey: input.requestKey ?? null,
          requestHash,
          attachmentUrls: input.attachmentUrls?.length
            ? input.attachmentUrls
            : undefined,
          items: { create: items },
        },
        include: requestInclude,
      });
    } catch (error) {
      if (
        input.requestKey &&
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        (error as { code?: unknown }).code === 'P2002'
      ) {
        const raced = await findExisting();
        if (raced) return raced;
      }
      throw error;
    }
  }

  findRequestsForCustomer(customerId: number) {
    return this.prisma.quotationRequest.findMany({
      where: { customerId },
      include: requestInclude,
      orderBy: { createdAt: 'desc' },
    });
  }

  async findRequestForCustomer(id: string, customerId: number) {
    const request = await this.prisma.quotationRequest.findFirst({
      where: { id, customerId },
      include: requestInclude,
    });
    if (!request)
      throw new NotFoundException('Không tìm thấy yêu cầu báo giá.');
    return request;
  }

  async findAdminRequests(search?: string, status?: string) {
    const normalizedSearch = search?.trim();
    const normalizedStatus = parseRequestStatus(status);
    return this.prisma.quotationRequest.findMany({
      where: {
        ...(normalizedStatus ? { status: normalizedStatus } : {}),
        ...(normalizedSearch
          ? {
              OR: [
                { code: { contains: normalizedSearch, mode: 'insensitive' } },
                {
                  customerName: {
                    contains: normalizedSearch,
                    mode: 'insensitive',
                  },
                },
                {
                  customerEmail: {
                    contains: normalizedSearch,
                    mode: 'insensitive',
                  },
                },
              ],
            }
          : {}),
      },
      include: requestInclude,
      orderBy: { createdAt: 'desc' },
    });
  }

  async findAdminRequest(id: string) {
    const request = await this.prisma.quotationRequest.findUnique({
      where: { id },
      include: requestInclude,
    });
    if (!request)
      throw new NotFoundException('Không tìm thấy yêu cầu báo giá.');
    return request;
  }

  async updateRequest(
    id: string,
    input: UpdateQuotationRequestDto,
    actor: AuthenticatedUser,
  ) {
    const request = await this.findAdminRequest(id);
    const allowed = requestTransitions[request.status];
    if (!allowed.includes(input.status)) {
      throw new BadRequestException(
        `Không thể chuyển yêu cầu từ ${request.status} sang ${input.status}.`,
      );
    }
    const assignedToId =
      input.assignedToId ??
      (input.status === QuotationRequestStatus.PROCESSING &&
      !request.assignedToId
        ? actor.id
        : undefined);
    if (assignedToId) {
      const assignee = await this.prisma.user.findUnique({
        where: { id: assignedToId },
        select: { id: true, isActive: true, role: true },
      });
      if (!assignee?.isActive || assignee.role === 'CUSTOMER') {
        throw new BadRequestException('Nhân viên phụ trách không hợp lệ.');
      }
    }
    return this.prisma.quotationRequest.update({
      where: { id: request.id },
      data: {
        status: input.status,
        ...(assignedToId ? { assignedToId } : {}),
        ...(input.status === QuotationRequestStatus.PROCESSING &&
        !request.receivedAt
          ? { receivedAt: new Date() }
          : {}),
        ...(input.status === QuotationRequestStatus.CANCELLED
          ? {
              cancelledAt: new Date(),
              cancellationNote: input.note?.trim() || null,
              quotations: {
                updateMany: {
                  where: {
                    status: {
                      in: [QuotationStatus.DRAFT, QuotationStatus.SENT],
                    },
                  },
                  data: { status: QuotationStatus.EXPIRED },
                },
              },
            }
          : {}),
      },
      include: requestInclude,
    });
  }

  async createQuotation(input: CreateQuotationDto, actor: AuthenticatedUser) {
    const request = await this.prisma.quotationRequest.findUnique({
      where: { id: input.requestId },
      include: { items: true },
    });
    if (!request)
      throw new NotFoundException('Không tìm thấy yêu cầu báo giá.');
    if (request.status !== QuotationRequestStatus.PROCESSING) {
      throw new BadRequestException(
        'Chỉ có thể lập báo giá cho yêu cầu đang được xử lý.',
      );
    }
    const validUntil = parseFutureDate(input.validUntil);
    const calculated = calculateQuotation(input.items, request.items, input);
    return this.prisma.quotation.create({
      data: {
        code: createCode('QUOTE'),
        requestId: request.id,
        customerId: request.customerId,
        validUntil,
        vatPercent: input.vatPercent ?? 10,
        shippingFee: normalizeMoney(input.shippingFee ?? 0),
        terms: input.terms?.trim() || null,
        note: input.note?.trim() || null,
        ...calculated,
        items: { create: calculated.items },
        history: {
          create: {
            toStatus: QuotationStatus.DRAFT,
            actor: actor.email,
            note: 'Sales lập báo giá.',
          },
        },
      },
      include: quotationInclude,
    });
  }

  async updateQuotation(
    id: string,
    input: UpdateQuotationDto,
    actor: AuthenticatedUser,
  ) {
    const quotation = await this.findAdminQuotation(id);
    if (quotation.status !== QuotationStatus.DRAFT) {
      throw new BadRequestException(
        'Chỉ có thể chỉnh sửa báo giá ở trạng thái DRAFT.',
      );
    }
    const validUntil = input.validUntil
      ? parseFutureDate(input.validUntil)
      : quotation.validUntil;
    const itemInput =
      input.items ??
      quotation.items.map((item) => ({
        productId: item.productId,
        quantity: Number(item.quantity),
        unit: item.unit ?? undefined,
        unitPrice: Number(item.unitPrice),
        discount: Number(item.discount),
      }));
    const calculated = calculateQuotation(itemInput, quotation.request.items, {
      vatPercent: input.vatPercent ?? quotation.vatPercent,
      shippingFee: input.shippingFee ?? Number(quotation.shippingFee),
    });
    return this.prisma.quotation.update({
      where: { id: quotation.id },
      data: {
        validUntil,
        vatPercent: input.vatPercent ?? quotation.vatPercent,
        shippingFee: normalizeMoney(
          input.shippingFee ?? Number(quotation.shippingFee),
        ),
        terms:
          input.terms === undefined
            ? quotation.terms
            : input.terms.trim() || null,
        note:
          input.note === undefined ? quotation.note : input.note.trim() || null,
        subtotal: calculated.subtotal,
        discount: calculated.discount,
        vat: calculated.vat,
        total: calculated.total,
        items: { deleteMany: {}, create: calculated.items },
        history: {
          create: {
            fromStatus: QuotationStatus.DRAFT,
            toStatus: QuotationStatus.DRAFT,
            actor: actor.email,
            note: 'Sales cập nhật báo giá nháp.',
          },
        },
      },
      include: quotationInclude,
    });
  }

  async sendQuotation(id: string, actor: AuthenticatedUser) {
    const quotation = await this.findAdminQuotation(id);
    if (quotation.validUntil.getTime() <= Date.now()) {
      return this.expireQuotation(quotation.id, actor.email);
    }
    if (quotation.status !== QuotationStatus.DRAFT) {
      throw new BadRequestException(
        'Chỉ có thể gửi báo giá ở trạng thái DRAFT.',
      );
    }
    return this.prisma.quotation.update({
      where: { id: quotation.id },
      data: {
        status: QuotationStatus.SENT,
        sentAt: new Date(),
        request: { update: { status: QuotationRequestStatus.QUOTED } },
        history: {
          create: {
            fromStatus: QuotationStatus.DRAFT,
            toStatus: QuotationStatus.SENT,
            actor: actor.email,
            note: 'Báo giá hiển thị trên tài khoản khách hàng.',
          },
        },
      },
      include: quotationInclude,
    });
  }

  async findQuotationsForCustomer(customerId: number) {
    const quotations = await this.prisma.quotation.findMany({
      where: { customerId },
      include: quotationInclude,
      orderBy: { createdAt: 'desc' },
    });
    return Promise.all(
      quotations.map((quotation) => this.expireIfNeeded(quotation)),
    );
  }

  async findQuotationForCustomer(id: string, customerId: number) {
    const quotation = await this.prisma.quotation.findFirst({
      where: { id, customerId },
      include: quotationInclude,
    });
    if (!quotation) throw new NotFoundException('Không tìm thấy báo giá.');
    return this.expireIfNeeded(quotation);
  }

  findAdminQuotations() {
    return this.prisma.quotation.findMany({
      include: quotationInclude,
      orderBy: { createdAt: 'desc' },
    });
  }

  async findAdminQuotation(id: string) {
    const quotation = await this.prisma.quotation.findUnique({
      where: { id },
      include: quotationInclude,
    });
    if (!quotation) throw new NotFoundException('Không tìm thấy báo giá.');
    return this.expireIfNeeded(quotation);
  }

  async acceptQuotation(id: string, customer: AuthenticatedUser) {
    const quotation = await this.findQuotationForCustomer(id, customer.id);
    if (quotation.status === QuotationStatus.EXPIRED) {
      throw new BadRequestException('Báo giá đã hết hiệu lực.');
    }
    if (quotation.status !== QuotationStatus.SENT) {
      throw new BadRequestException(
        'Báo giá không ở trạng thái có thể chấp nhận.',
      );
    }
    const order = await this.orders.createOrderFromQuotation(
      {
        quotationId: quotation.id,
        customerId: customer.id,
        customerName: quotation.request.customerName,
        customerEmail: quotation.request.customerEmail,
        customerPhone: quotation.request.customerPhone,
        address: quotation.request.siteAddress,
        note: quotation.note,
        subtotal: Number(quotation.subtotal),
        vat: Number(quotation.vat),
        shippingFee: Number(quotation.shippingFee),
        total: Number(quotation.total),
        items: quotation.items.map((item) => ({
          productId: item.productId,
          productName: item.productName,
          sku: item.sku,
          unit: item.unit,
          quantity: Number(item.quantity),
          unitPrice: Number(item.unitPrice),
          lineTotal: Number(item.lineTotal),
        })),
      },
      customer.email,
    );
    return {
      quotation: await this.findQuotationForCustomer(id, customer.id),
      order,
    };
  }

  async rejectQuotation(
    id: string,
    reason: string | undefined,
    customer: AuthenticatedUser,
  ) {
    const quotation = await this.findQuotationForCustomer(id, customer.id);
    if (quotation.status === QuotationStatus.EXPIRED) {
      throw new BadRequestException('Báo giá đã hết hiệu lực.');
    }
    if (quotation.status !== QuotationStatus.SENT) {
      throw new BadRequestException(
        'Báo giá không ở trạng thái có thể từ chối.',
      );
    }
    return this.prisma.quotation.update({
      where: { id: quotation.id },
      data: {
        status: QuotationStatus.REJECTED,
        rejectedAt: new Date(),
        rejectionReason: reason?.trim() || null,
        request: { update: { status: QuotationRequestStatus.CLOSED } },
        history: {
          create: {
            fromStatus: QuotationStatus.SENT,
            toStatus: QuotationStatus.REJECTED,
            actor: customer.email,
            note: reason?.trim() || 'Khách hàng từ chối báo giá.',
          },
        },
      },
      include: quotationInclude,
    });
  }

  private async expireIfNeeded<
    T extends { id: string; status: QuotationStatus; validUntil: Date },
  >(quotation: T) {
    if (
      quotation.status === QuotationStatus.SENT &&
      quotation.validUntil.getTime() <= Date.now()
    ) {
      return this.expireQuotation(quotation.id, 'system');
    }
    return quotation;
  }

  private expireQuotation(id: string, actor: string) {
    return this.prisma.quotation.update({
      where: { id },
      data: {
        status: QuotationStatus.EXPIRED,
        history: {
          create: {
            fromStatus: QuotationStatus.SENT,
            toStatus: QuotationStatus.EXPIRED,
            actor,
            note: 'Báo giá hết thời hạn hiệu lực.',
          },
        },
      },
      include: quotationInclude,
    });
  }
}

const requestTransitions: Record<
  QuotationRequestStatus,
  readonly QuotationRequestStatus[]
> = {
  NEW: [QuotationRequestStatus.PROCESSING, QuotationRequestStatus.CANCELLED],
  PROCESSING: [QuotationRequestStatus.QUOTED, QuotationRequestStatus.CANCELLED],
  QUOTED: [QuotationRequestStatus.CLOSED, QuotationRequestStatus.CANCELLED],
  CLOSED: [],
  CANCELLED: [],
};

function parseRequestStatus(value: string | undefined) {
  if (!value) return undefined;
  return Object.values(QuotationRequestStatus).includes(
    value as QuotationRequestStatus,
  )
    ? (value as QuotationRequestStatus)
    : undefined;
}

function mergeRequestItems(items: CreateQuotationRequestDto['items']) {
  const result = new Map<
    number,
    { productId: number; quantity: number; unit?: string }
  >();
  for (const item of items) {
    const current = result.get(item.productId);
    const quantity = normalizeQuantity(
      (current?.quantity ?? 0) + item.quantity,
    );
    result.set(item.productId, {
      productId: item.productId,
      quantity,
      unit: item.unit ?? current?.unit,
    });
  }
  return [...result.values()];
}

function calculateQuotation(
  items: QuotationItemDto[],
  requestItems: Array<{
    productId: number;
    productName: string;
    sku: string;
    unit: string | null;
  }>,
  values: { vatPercent?: number; shippingFee?: number },
) {
  const requestItemByProduct = new Map(
    requestItems.map((item) => [item.productId, item]),
  );
  const used = new Set<number>();
  const calculatedItems = items.map((item) => {
    if (used.has(item.productId))
      throw new BadRequestException(
        'Một sản phẩm chỉ được xuất hiện một lần trong báo giá.',
      );
    used.add(item.productId);
    const source = requestItemByProduct.get(item.productId);
    if (!source)
      throw new BadRequestException(
        'Báo giá chỉ được dùng sản phẩm trong yêu cầu của khách hàng.',
      );
    const quantity = normalizeQuantity(item.quantity);
    const unitPrice = normalizeMoney(item.unitPrice);
    const discount = normalizeMoney(item.discount ?? 0);
    const gross = normalizeMoney(unitPrice * quantity);
    if (discount > gross)
      throw new BadRequestException(
        'Chiết khấu dòng không thể lớn hơn thành tiền.',
      );
    return {
      productId: source.productId,
      productName: source.productName,
      sku: source.sku,
      unit: item.unit?.trim() || source.unit || null,
      quantity,
      unitPrice,
      discount,
      lineTotal: gross - discount,
    };
  });
  const subtotal = calculatedItems.reduce(
    (sum, item) => sum + item.lineTotal,
    0,
  );
  const discount = calculatedItems.reduce(
    (sum, item) => sum + item.discount,
    0,
  );
  const vatPercent = values.vatPercent ?? 10;
  const vat = normalizeMoney(subtotal * (vatPercent / 100));
  const shippingFee = normalizeMoney(values.shippingFee ?? 0);
  return {
    items: calculatedItems,
    subtotal,
    discount,
    vat,
    total: subtotal + vat + shippingFee,
  };
}

function normalizeMoney(value: number) {
  if (!Number.isSafeInteger(Math.round(value)) || value < 0)
    throw new BadRequestException('Giá trị tiền tệ không hợp lệ.');
  return Math.round(value);
}

function normalizeQuantity(value: number) {
  const normalized = Math.round(value * 100) / 100;
  if (!Number.isFinite(normalized) || normalized <= 0 || normalized > 999_999) {
    throw new BadRequestException('Số lượng hoặc diện tích không hợp lệ.');
  }
  return normalized;
}

function parseFutureDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime()) || date.getTime() <= Date.now()) {
    throw new BadRequestException('Thời hạn báo giá phải ở trong tương lai.');
  }
  return date;
}

function createCode(prefix: string) {
  const day = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  return `${prefix}-${day}-${randomUUID().replace(/-/g, '').slice(0, 10).toUpperCase()}`;
}
