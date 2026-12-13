import { returnPricing } from './return-quote';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '../generated/prisma/client';
import type { AuthenticatedUser } from '../auth/auth.types';
import { grantsPermission } from '../auth/guards/permissions.guard';
import { lockOrderAndReservation } from '../warehouse/local-inventory';
import { receiveReturn, returnSummary } from './return-receipt';
import {
  activeRequest,
  assertNoActiveRequest,
  requestState,
  type RequestState,
} from './order-request-state';
import {
  CreateOrderRequestDto,
  ProcessOrderRequestDto,
} from './dto/order-request.dto';
import type { ReceiveOrderRequestDto } from './dto/order-request.dto';

type Db = Prisma.TransactionClient;
const include = {
  items: {
    include: {
      product: {
        select: { images: { select: { imageUrl: true, isPrimary: true } } },
      },
    },
  },
  refunds: true,
  paymentTransactions: true,
  warehouseReservation: true,
} as const;
function money(value: Prisma.Decimal | number | string) {
  return new Prisma.Decimal(value);
}
export function confirmedReceipts(order: {
  total: Prisma.Decimal;
  paymentTransactions: Array<{ status: string; amount: Prisma.Decimal }>;
}) {
  const paid = order.paymentTransactions
    .filter((t) =>
      ['PAID', 'PARTIALLY_REFUNDED', 'REFUNDED'].includes(t.status),
    )
    .reduce((sum, t) => sum.plus(t.amount), money(0));
  if (paid.gt(order.total))
    throw new ConflictException(
      'Giao dịch thu tiền vượt tổng đơn, cần đối soát trước khi hoàn.',
    );
  return paid;
}
@Injectable()
export class OrderRequestsService {
  constructor(private readonly db: PrismaService) {}
  private async receiptForDisplay(orderId: string) {
    try {
      return {
        receipt: await this.db.$transaction(
          (tx) => returnSummary(tx, orderId),
          { isolationLevel: 'RepeatableRead' },
        ),
        stockReviewRequired: false,
      };
    } catch (error) {
      if (!(error instanceof ConflictException)) throw error;
      return { receipt: null, stockReviewRequired: true };
    }
  }
  private owner(
    order: { customerId: number | null; customerEmail: string },
    actor: AuthenticatedUser,
  ) {
    if (
      actor.role === 'CUSTOMER' &&
      !(
        order.customerId === actor.id ||
        (order.customerId === null &&
          order.customerEmail.toLowerCase() === actor.email.toLowerCase())
      )
    )
      throw new NotFoundException('Không tìm thấy đơn hàng.');
  }
  private permission(actor: AuthenticatedUser, permission: string) {
    if (!actor.permissions.some((p) => grantsPermission(p, permission)))
      throw new ForbiddenException('Bạn không có quyền xử lý yêu cầu này.');
  }
  async cancelUnpaid(
    orderId: string,
    reason: string,
    actor: AuthenticatedUser,
  ) {
    return this.db.$transaction(async (tx) => {
      await lockOrderAndReservation(tx, orderId);
      const order = await tx.order.findUnique({
        where: { id: orderId },
        include,
      });
      if (!order) throw new NotFoundException('Không tìm thấy đơn hàng.');
      this.owner(order, actor);
      if (order.status === 'CANCELLED')
        return { id: orderId, status: 'CANCELLED' };
      assertNoActiveRequest(order.refunds);
      if (
        !reason.trim() ||
        order.legacyPaymentReviewRequired ||
        ![
          'PENDING_PAYMENT',
          'PENDING_CONFIRMATION',
          'PROCESSING',
          'AWAITING_PICKUP',
        ].includes(order.status) ||
        !confirmedReceipts(order).eq(0) ||
        !['PENDING', 'FAILED'].includes(order.paymentStatus) ||
        order.warehouseReservation?.source !== 'LOCAL' ||
        order.warehouseReservation.status !== 'RESERVED'
      )
        throw new ConflictException(
          'Đơn không đủ điều kiện hủy trực tiếp. Hãy gửi yêu cầu.',
        );
      await tx.warehouseReservation.update({
        where: { orderId },
        data: { status: 'RELEASED' },
      });
      await tx.paymentTransaction.updateMany({
        where: { orderId, status: 'PENDING' },
        data: { status: 'FAILED' },
      });
      await tx.order.update({
        where: { id: orderId },
        data: {
          status: 'CANCELLED',
          ...(order.paymentMethod === 'BANK_TRANSFER'
            ? { paymentStatus: 'FAILED' as const }
            : {}),
          statusHistory: {
            create: {
              fromStatus: order.status,
              toStatus: 'CANCELLED',
              actor: actor.email,
              note: reason.trim(),
            },
          },
        },
      });
      await tx.auditLog.create({
        data: {
          actorId: actor.id,
          actorEmail: actor.email,
          action: 'order.customer.cancel',
          module: 'orders',
          entityType: 'order',
          entityId: orderId,
          afterData: { reason: reason.trim() },
        },
      });
      return { id: orderId, status: 'CANCELLED' };
    });
  }
  async options(orderId: string, actor: AuthenticatedUser) {
    const order = await this.db.order.findUnique({
      where: { id: orderId },
      include,
    });
    if (!order) throw new NotFoundException('Không tìm thấy đơn hàng.');
    this.owner(order, actor);
    const paid = confirmedReceipts(order),
      reserved = order.refunds
        .filter((r) => !['COMPLETED', 'REJECTED'].includes(r.status))
        .reduce((s, r) => s.plus(r.amount), money(0));
    let receipt: Awaited<ReturnType<typeof returnSummary>> | null = null;
    let stockReviewRequired = false;
    if (
      (!order.warehouseReservation && order.status === 'COMPLETED') ||
      (order.warehouseReservation?.source === 'LOCAL' &&
        order.warehouseReservation.status === 'CONSUMED')
    )
      ({ receipt, stockReviewRequired } =
        await this.receiptForDisplay(orderId));
    return {
      paid: paid.toNumber(),
      refunded: Number(order.refundedAmount),
      remainingRefund: Prisma.Decimal.max(
        0,
        paid.minus(order.refundedAmount).minus(reserved),
      ).toNumber(),
      requiresStockVerification: receipt?.requiresStockVerification ?? false,
      stockReviewRequired,
      locked: order.refunds.some((r) => {
        const state = requestState(r.providerResponse);
        return state
          ? !['COMPLETED', 'REJECTED'].includes(state.phase)
          : !['COMPLETED', 'REJECTED'].includes(r.status);
      }),
      canCancelDirect:
        [
          'PENDING_PAYMENT',
          'PENDING_CONFIRMATION',
          'PROCESSING',
          'AWAITING_PICKUP',
        ].includes(order.status) &&
        paid.eq(0) &&
        ['PENDING', 'FAILED'].includes(order.paymentStatus) &&
        order.warehouseReservation?.source === 'LOCAL' &&
        order.warehouseReservation.status === 'RESERVED' &&
        !order.legacyPaymentReviewRequired,
      canRequestCancel:
        !['COMPLETED', 'CANCELLED', 'RETURNED', 'PAYMENT_FAILED'].includes(
          order.status,
        ) &&
        !order.legacyPaymentReviewRequired &&
        order.warehouseReservation?.source === 'LOCAL' &&
        ['RESERVED', 'CONSUMED'].includes(order.warehouseReservation.status),
      canRequestReturn:
        order.status === 'COMPLETED' &&
        !!receipt &&
        receipt.items.some((i) => i.remaining > 0),
      returnPricing: receipt
        ? ((p) => ({
            subtotal: p.subtotal,
            goods: p.goods,
            returnedValue: p.returnedValue,
          }))(
            returnPricing(
              order,
              receipt.items.map((i) => ({
                productId: i.productId,
                quantity: i.returned,
              })),
            ),
          )
        : null,
      items: order.items.map((i) => ({
        productId: i.productId,
        name: i.productName,
        sku: i.sku,
        unit: i.unit,
        price: Number(i.unitPrice),
        lineTotal: Number(i.lineTotal),
        quantity: Number(i.quantity),
        returned: receipt?.items.find((p) => p.productId === i.productId)?.returned,
        remaining:
          receipt?.items.find((p) => p.productId === i.productId)?.remaining ??
          Number(i.quantity),
        image:
          i.product.images.find((p) => p.isPrimary)?.imageUrl ??
          i.product.images[0]?.imageUrl ??
          '',
      })),
    };
  }
  private present<
    T extends {
      providerResponse: string | null;
      requestedBy: string;
      processedBy: string | null;
    },
  >(row: T, actor: AuthenticatedUser) {
    const { providerResponse, ...safe } = row;
    const state = requestState(providerResponse);
    const request =
      state && actor.role === 'CUSTOMER'
        ? {
            ...state,
            fingerprint: undefined,
            history: state.history.map((event) => ({
              ...event,
              actor:
                event.actor.toLowerCase() === actor.email.toLowerCase()
                  ? 'Khách hàng'
                  : 'CMID',
            })),
            moneyConfirmed: state.moneyConfirmed
              ? { ...state.moneyConfirmed, actor: 'CMID' }
              : undefined,
          }
        : state;
    return {
      ...safe,
      requestedBy:
        actor.role === 'CUSTOMER'
          ? row.requestedBy.toLowerCase() === actor.email.toLowerCase()
            ? 'Khách hàng'
            : 'CMID'
          : row.requestedBy,
      processedBy:
        actor.role === 'CUSTOMER' && row.processedBy ? 'CMID' : row.processedBy,
      request,
    };
  }
  async list(actor: AuthenticatedUser, orderId?: string) {
    const rows = await this.db.refund.findMany({
      where: {
        ...(orderId ? { orderId } : {}),
        ...(actor.role === 'CUSTOMER'
          ? {
              order: {
                OR: [
                  { customerId: actor.id },
                  {
                    customerId: null,
                    customerEmail: {
                      equals: actor.email,
                      mode: 'insensitive' as const,
                    },
                  },
                ],
              },
            }
          : {}),
      },
      include: {
        order: {
          select: { customerName: true, customerId: true, customerEmail: true },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((row) =>
      this.present(
        { ...row, order: { customerName: row.order.customerName } },
        actor,
      ),
    );
  }
  async detail(id: string, actor: AuthenticatedUser) {
    const row = await this.db.refund.findUnique({
      where: { id },
      include: { order: { include } },
    });
    if (!row) throw new NotFoundException('Không tìm thấy yêu cầu.');
    this.owner(row.order, actor);
    const paid = confirmedReceipts(row.order),
      active = row.order.refunds
        .filter((r) => !['COMPLETED', 'REJECTED'].includes(r.status))
        .reduce((s, r) => s.plus(r.amount), money(0));
    let receipt: Awaited<ReturnType<typeof returnSummary>> | null = null;
    let stockReviewRequired = false;
    if (
      (!row.order.warehouseReservation &&
        ['COMPLETED', 'RETURNED'].includes(row.order.status)) ||
      (row.order.warehouseReservation?.source === 'LOCAL' &&
        row.order.warehouseReservation.status === 'CONSUMED')
    )
      ({ receipt, stockReviewRequired } = await this.receiptForDisplay(
        row.orderId,
      ));
    const { order: rawOrder, ...record } = row;
    const state = requestState(row.providerResponse);
    const requestReceipts =
      receipt?.receipts.filter((entry) => entry.key.startsWith(`RQ-${id}-`)) ??
      [];
    const hasReceivedItems =
      requestReceipts.length > 0 ||
      !!state?.history.some((event) => event.action === 'RECEIVE');
    const goodsRequired =
      !!state &&
      (state.kind === 'RETURN' ||
        (state.kind === 'CANCEL' &&
          row.order.warehouseReservation?.status === 'CONSUMED'));
    const goodsReceived =
      !goodsRequired ||
      (!!receipt &&
        !!state &&
        state.items.every((item) =>
          requestReceipts
            .flatMap((entry) => entry.items)
            .filter((entry) => entry.productId === item.productId)
            .reduce((sum, entry) => sum.plus(entry.quantity), money(0))
            .gte(item.quantity),
        ));
    const refundRequired = row.amount.gt(0);
    const refundConfirmed = !refundRequired || !!state?.moneyConfirmed;
    const inProgress =
      !!state && ['APPROVED', 'PROCESSING'].includes(state.phase);
    const cancelReady =
      state?.kind !== 'CANCEL' ||
      (row.order.warehouseReservation?.source === 'LOCAL' &&
        paid.lte(row.order.refundedAmount));
    const workflow = {
      goodsRequired,
      goodsReceived,
      hasReceivedItems,
      refundRequired,
      refundConfirmed,
      canComplete:
        inProgress && goodsReceived && refundConfirmed && cancelReady,
      canReject:
        !!state &&
        ['PENDING', 'APPROVED', 'PROCESSING'].includes(state.phase) &&
        !state.moneyConfirmed &&
        !hasReceivedItems &&
        (!goodsRequired || !!receipt),
    };
    const order = {
      id: rawOrder.id,
      customerName: rawOrder.customerName,
      customerEmail: rawOrder.customerEmail,
      customerPhone: rawOrder.customerPhone,
      address: rawOrder.address,
      paymentMethod: rawOrder.paymentMethod,
      paymentStatus: rawOrder.paymentStatus,
      status: rawOrder.status,
      total: rawOrder.total,
      refundedAmount: rawOrder.refundedAmount,
      items: rawOrder.items,
    };
    return {
      ...this.present(record, actor),
      order,
      paid: paid.toNumber(),
      unrefundedAmount: Prisma.Decimal.max(
        0,
        paid.minus(row.order.refundedAmount),
      ).toNumber(),
      currentRequestAmount: row.amount.toNumber(),
      unreservedAmount: Prisma.Decimal.max(
        0,
        paid.minus(row.order.refundedAmount).minus(active),
      ).toNumber(),
      availableForNewRequests: activeRequest(row.order.refunds)
        ? 0
        : Prisma.Decimal.max(
            0,
            paid.minus(row.order.refundedAmount).minus(active),
          ).toNumber(),
      remainingRefund: Prisma.Decimal.max(
        0,
        paid.minus(row.order.refundedAmount).minus(active),
      ).toNumber(),
      receipt: actor.role === 'CUSTOMER' ? null : receipt,
      stockReviewRequired,
      workflow,
    };
  }
  async create(
    orderId: string,
    input: CreateOrderRequestDto,
    actor: AuthenticatedUser,
  ) {
    const key = `CMID-RQ-${actor.id}-${input.requestKey}`;
    const fingerprint = createHash('sha256')
      .update(
        JSON.stringify({
          orderId,
          kind: input.kind,
          items: input.items,
          reason: input.reason.trim(),
          note: input.note?.trim() || '',
          evidence: input.evidence || [],
        }),
      )
      .digest('hex');
    return this.db.$transaction(async (tx) => {
      await lockOrderAndReservation(tx, orderId);
      const order = await tx.order.findUnique({
        where: { id: orderId },
        include,
      });
      if (!order) throw new NotFoundException('Không tìm thấy đơn hàng.');
      this.owner(order, actor);
      const prior = await tx.refund.findUnique({
        where: { providerRequestId: key },
      });
      if (prior) {
        if (requestState(prior.providerResponse)?.fingerprint !== fingerprint)
          throw new ConflictException('Mã yêu cầu đã dùng cho nội dung khác.');
        return this.present(prior, actor);
      }
      assertNoActiveRequest(order.refunds);
      if (order.legacyPaymentReviewRequired)
        throw new ConflictException(
          'Đơn cũ cần đối soát trước khi tạo yêu cầu.',
        );
      if (
        input.kind === 'CANCEL' &&
        ['COMPLETED', 'RETURNED', 'CANCELLED', 'PAYMENT_FAILED'].includes(
          order.status,
        )
      )
        throw new ConflictException(
          'Đơn đã kết thúc; hãy sử dụng trả hàng hoặc hoàn tiền.',
        );
      if (input.kind === 'RETURN' && order.status !== 'COMPLETED')
        throw new ConflictException(
          'Chỉ yêu cầu trả hàng sau khi giao thành công.',
        );
      const paid = confirmedReceipts(order),
        available = Prisma.Decimal.max(0, paid.minus(order.refundedAmount));
      if (input.kind === 'REFUND_ONLY' && available.lte(0))
        throw new ConflictException('Không có khoản đã thu còn có thể hoàn.');
      if (
        input.evidence?.some((url) => {
          try {
            return new URL(url).protocol !== 'https:';
          } catch {
            return true;
          }
        })
      )
        throw new BadRequestException(
          'Minh chứng cần là liên kết HTTPS hợp lệ.',
        );
      if (
        input.kind === 'CANCEL' &&
        (!order.warehouseReservation ||
          order.warehouseReservation.source !== 'LOCAL')
      )
        throw new ConflictException(
          'Đơn cũ thiếu chứng từ kho cục bộ, cần đối soát trước khi hủy.',
        );
      if (input.kind === 'REFUND_ONLY' && input.items.length)
        throw new BadRequestException(
          'Yêu cầu chỉ hoàn tiền không kèm hàng trả.',
        );
      let chosen =
        input.kind === 'CANCEL'
          ? order.items.map((i) => ({
              productId: i.productId,
              quantity: Number(i.quantity),
            }))
          : input.items;
      if (
        input.kind === 'CANCEL' &&
        order.warehouseReservation?.status === 'CONSUMED'
      ) {
        const summary = await returnSummary(tx, orderId);
        chosen = summary.items
          .filter((i) => i.remaining > 0)
          .map((i) => ({ productId: i.productId, quantity: i.remaining }));
      }
      let amount = available;
      if (input.kind === 'RETURN') {
        if (
          !chosen.length ||
          new Set(chosen.map((i) => i.productId)).size !== chosen.length
        )
          throw new BadRequestException(
            'Chọn sản phẩm và số lượng không trùng.',
          );
        const summary = await returnSummary(tx, orderId);
        for (const item of chosen) {
          const line = summary.items.find(
            (i) => i.productId === item.productId,
          );
          if (!line || money(item.quantity).gt(line.remaining))
            throw new ConflictException(
              'Số lượng yêu cầu vượt số còn được trả.',
            );
        }
        amount = returnPricing(
          order,
          summary.items.map((i) => ({
            productId: i.productId,
            quantity: i.returned,
          })),
        ).quote(chosen, available);
      }
      const state: RequestState = {
        version: 'CMID_REQUEST_V1',
        kind: input.kind,
        phase: 'PENDING',
        items: chosen,
        originalStatus: order.status,
        note: input.note?.trim() || '',
        evidence: input.evidence || [],
        fingerprint,
        ...(input.kind === 'RETURN'
          ? { goodsRefund: amount.toNumber(), shippingRefund: 0 }
          : {}),
        history: [
          {
            at: new Date().toISOString(),
            actor: actor.email,
            action: 'CREATE',
            note: input.reason.trim(),
          },
        ],
      };
      const request = await tx.refund.create({
        data: {
          id: `REF-${randomUUID()}`,
          orderId,
          provider: 'MANUAL',
          providerRequestId: key,
          providerResponse: JSON.stringify(state),
          amount,
          reason: input.reason.trim(),
          requestedBy: actor.email,
          status: 'PENDING',
        },
      });
      await this.audit(tx, request.id, actor, 'CREATE', state);
      return this.present(request, actor);
    });
  }
  /** Old generic refunds need an explicit human classification, never an automatic inference. */
  async classify(
    id: string,
    input: CreateOrderRequestDto,
    actor: AuthenticatedUser,
  ) {
    this.permission(actor, 'order.update');
    const found = await this.db.refund.findUnique({ where: { id } });
    if (!found) throw new NotFoundException('Không tìm thấy yêu cầu.');
    await this.db.$transaction(async (tx) => {
      await lockOrderAndReservation(tx, found.orderId);
      await this.classifyInTransaction(tx, id, input, actor);
    });
    return this.detail(id, actor);
  }
  private async classifyInTransaction(
    tx: Db,
    id: string,
    input: CreateOrderRequestDto,
    actor: AuthenticatedUser,
  ) {
    const row = await tx.refund.findUniqueOrThrow({
      where: { id },
      include: { order: { include } },
    });
    if (requestState(row.providerResponse)) return;
    if (
      ['COMPLETED', 'REJECTED'].includes(row.status) ||
      row.order.legacyPaymentReviewRequired
    )
      throw new ConflictException(
        'Yêu cầu đã kết thúc hoặc đơn cũ còn chờ đối soát thanh toán.',
      );
    assertNoActiveRequest(row.order.refunds.filter((r) => r.id !== id));
    const available = Prisma.Decimal.max(
      0,
      confirmedReceipts(row.order).minus(row.order.refundedAmount),
    );
    if (row.amount.gt(available))
      throw new ConflictException(
        'Số tiền yêu cầu cũ vượt khoản thực thu; cần xác minh giao dịch trước.',
      );
    if (
      input.kind === 'CANCEL' &&
      (['COMPLETED', 'RETURNED', 'CANCELLED', 'PAYMENT_FAILED'].includes(
        row.order.status,
      ) ||
        row.order.warehouseReservation?.source !== 'LOCAL')
    )
      throw new ConflictException('Đơn không đủ điều kiện hủy.');
    if (input.evidence?.length)
      throw new BadRequestException(
        'Giữ nguyên minh chứng cũ; chỉ phân loại và ghi căn cứ đối soát.',
      );
    let items =
      input.kind === 'CANCEL'
        ? row.order.items.map((i) => ({
            productId: i.productId,
            quantity: Number(i.quantity),
          }))
        : input.items;
    if (
      input.kind === 'CANCEL' &&
      row.order.warehouseReservation?.status === 'CONSUMED'
    ) {
      const summary = await returnSummary(tx, row.orderId);
      items = summary.items
        .filter((i) => i.remaining > 0)
        .map((i) => ({ productId: i.productId, quantity: i.remaining }));
    }
    let goodsRefund: number | undefined;
    if (input.kind === 'RETURN') {
      if (
        row.order.status !== 'COMPLETED' ||
        !items.length ||
        new Set(items.map((i) => i.productId)).size !== items.length
      )
        throw new ConflictException('Chọn hàng của đơn đã giao thành công.');
      const summary = await returnSummary(tx, row.orderId);
      for (const i of items)
        if (
          !summary.items.some(
            (line) =>
              line.productId === i.productId &&
              money(i.quantity).lte(line.remaining),
          )
        )
          throw new ConflictException('Số lượng vượt hàng còn được trả.');
      goodsRefund = Prisma.Decimal.min(
        row.amount,
        returnPricing(
          row.order,
          summary.items.map((i) => ({
            productId: i.productId,
            quantity: i.returned,
          })),
        ).quote(items, available),
      ).toNumber();
    } else if (input.kind === 'REFUND_ONLY') items = [];
    const state: RequestState = {
      version: 'CMID_REQUEST_V1',
      kind: input.kind,
      phase: 'PENDING',
      items,
      originalStatus: row.order.status,
      note: input.note?.trim() || '',
      evidence: [],
      fingerprint: createHash('sha256')
        .update(id + input.requestKey)
        .digest('hex'),
      ...(goodsRefund !== undefined ? { goodsRefund, shippingRefund: 0 } : {}),
      history: [
        {
          at: new Date().toISOString(),
          actor: actor.email,
          action: 'CLASSIFY',
          note: `Đối soát yêu cầu cũ (${row.status}), giữ nguyên số tiền ban đầu ${row.amount.toString()} đồng. ${input.reason.trim()}`,
        },
      ],
    };
    // Preserve the old provider receipt verbatim in the immutable audit record.
    await tx.auditLog.create({
      data: {
        actorId: actor.id,
        actorEmail: actor.email,
        action: 'order.request.classify',
        module: 'orders',
        entityType: 'refund',
        entityId: id,
        beforeData: {
          providerResponse: row.providerResponse,
          status: row.status,
          amount: row.amount.toString(),
        },
        afterData: state,
      },
    });
    await tx.refund.update({
      where: { id },
      data: { providerResponse: JSON.stringify(state), status: 'PENDING' },
    });
  }
  async process(
    id: string,
    input: ProcessOrderRequestDto,
    actor: AuthenticatedUser,
  ) {
    this.permission(actor, 'order.update');
    if (input.action === 'CONFIRM_REFUND')
      this.permission(actor, 'payment.update');
    const found = await this.db.refund.findUnique({ where: { id } });
    if (!found) throw new NotFoundException('Không tìm thấy yêu cầu.');
    await this.db.$transaction(async (tx) => {
      await lockOrderAndReservation(tx, found.orderId);
      let row = await tx.refund.findUniqueOrThrow({
        where: { id },
        include: { order: { include } },
      });
      let state = requestState(row.providerResponse);
      if (!state && input.action === 'REJECT') {
        if (!input.note?.trim())
          throw new BadRequestException('Bắt buộc nhập lý do từ chối.');
        if (row.status === 'REJECTED') return;
        if (row.status === 'COMPLETED')
          throw new ConflictException('Yêu cầu đã hoàn tất.');
        if (row.providerRefundId)
          throw new ConflictException(
            'Yêu cầu đã có thông tin giao dịch hoàn tiền; cần kiểm tra trước khi từ chối.',
          );
        await tx.refund.update({
          where: { id },
          data: {
            status: 'REJECTED',
            processedBy: actor.email,
            processedAt: new Date(),
          },
        });
        await tx.auditLog.create({
          data: {
            actorId: actor.id,
            actorEmail: actor.email,
            action: 'order.request.reject',
            module: 'orders',
            entityType: 'refund',
            entityId: id,
            beforeData: {
              status: row.status,
              providerResponse: row.providerResponse,
            },
            afterData: { status: 'REJECTED', note: input.note.trim() },
          },
        });
        return;
      }
      if (!state && input.action === 'APPROVE') {
        if (!input.legacyKind)
          throw new BadRequestException('Hãy chọn hình thức xử lý.');
        await this.classifyInTransaction(
          tx,
          id,
          {
            kind: input.legacyKind,
            items: input.legacyItems ?? [],
            requestKey: id,
            reason:
              input.note?.trim() || 'Xác nhận hình thức xử lý khi phê duyệt',
            note: input.note?.trim() || '',
          },
          actor,
        );
        row = await tx.refund.findUniqueOrThrow({
          where: { id },
          include: { order: { include } },
        });
        state = requestState(row.providerResponse);
      }
      if (!state)
        throw new ConflictException(
          'Yêu cầu cũ chưa có loại và dữ liệu quy trình. Cần đối soát, không tự chuyển trạng thái.',
        );
      if (input.legacyKind && state.kind !== input.legacyKind)
        throw new ConflictException(
          'Yêu cầu đã được chọn hình thức xử lý khác. Hãy tải lại.',
        );
      if (
        input.legacyKind === 'RETURN' &&
        input.legacyItems &&
        JSON.stringify(
          [...input.legacyItems].sort((a, b) => a.productId - b.productId),
        ) !==
          JSON.stringify(
            [...state.items].sort((a, b) => a.productId - b.productId),
          )
      )
        throw new ConflictException(
          'Số lượng đã được xác nhận khác. Hãy tải lại.',
        );
      if (input.action === 'REJECT') {
        if (!input.note?.trim())
          throw new BadRequestException('Bắt buộc nhập lý do từ chối.');
        if (state.phase === 'REJECTED') return;
        if (state.moneyConfirmed)
          throw new ConflictException('Đã hoàn tiền, không thể từ chối.');
        if (
          state.kind === 'RETURN' ||
          (state.kind === 'CANCEL' &&
            row.order.warehouseReservation?.status === 'CONSUMED')
        ) {
          const summary = await returnSummary(tx, row.orderId);
          if (summary.receipts.some((r) => r.key.startsWith(`RQ-${id}-`)))
            throw new ConflictException('Đã nhận hàng, không thể từ chối.');
        }
        if (state.phase === 'COMPLETED')
          throw new ConflictException('Yêu cầu đã hoàn tất.');
        state.phase = 'REJECTED';
        await tx.refund.update({
          where: { id },
          data: {
            status: 'REJECTED',
            processedBy: actor.email,
            processedAt: new Date(),
          },
        });
      } else if (input.action === 'APPROVE') {
        if (state.phase === 'APPROVED' || state.phase === 'PROCESSING') return;
        if (state.phase !== 'PENDING')
          throw new ConflictException('Yêu cầu không còn chờ duyệt.');
        const available = Prisma.Decimal.max(
          0,
          confirmedReceipts(row.order).minus(row.order.refundedAmount),
        );
        let approved = row.amount;
        if (state.kind === 'CANCEL') approved = available;
        if (state.kind === 'RETURN') {
          const shipping = money(input.shippingRefundAmount ?? 0);
          const priorShipping = row.order.refunds
            .filter((r) => r.id !== id && r.status !== 'REJECTED')
            .reduce(
              (sum, r) =>
                sum.plus(requestState(r.providerResponse)?.shippingRefund ?? 0),
              money(0),
            );
          if (shipping.gt(0) && !input.note?.trim())
            throw new BadRequestException(
              'Ghi rõ kết quả đối soát phí vận chuyển.',
            );
          if (shipping.plus(priorShipping).gt(row.order.shippingFee))
            throw new ConflictException(
              'Hoàn phí vượt phí vận chuyển chưa hoàn.',
            );
          state.shippingRefund = shipping.toNumber();
          approved = money(state.goodsRefund ?? row.amount).plus(shipping);
        } else if (input.shippingRefundAmount)
          throw new BadRequestException(
            'Chỉ đối soát phí riêng cho yêu cầu trả hàng.',
          );
        if (state.kind === 'REFUND_ONLY' && input.amount !== undefined) {
          if (!input.note?.trim())
            throw new BadRequestException('Ghi rõ căn cứ số tiền hoàn.');
          approved = money(input.amount);
        } else if (input.amount !== undefined)
          throw new BadRequestException(
            'Tiền hàng trả do Backend tính từ đơn gốc.',
          );
        if (approved.gt(available))
          throw new ConflictException(
            'Số tiền được duyệt vượt số thực thu còn lại.',
          );
        state.phase = 'APPROVED';
        await tx.refund.update({
          where: { id },
          data: {
            status: 'APPROVED',
            amount: approved,
            processedBy: actor.email,
          },
        });
      } else if (input.action === 'REASSESS_CANCEL') {
        if (
          state.kind !== 'CANCEL' ||
          state.moneyConfirmed ||
          !['PENDING', 'APPROVED', 'PROCESSING'].includes(state.phase) ||
          !input.note?.trim()
        )
          throw new ConflictException(
            'Chỉ đối soát lại yêu cầu hủy chưa hoàn tiền, kèm ghi chú.',
          );
        const amount = Prisma.Decimal.max(
          0,
          confirmedReceipts(row.order).minus(row.order.refundedAmount),
        );
        await tx.refund.update({ where: { id }, data: { amount } });
      } else if (input.action === 'CONFIRM_REFUND') {
        if (state.moneyConfirmed) {
          if (state.moneyConfirmed.proof === input.proof?.trim()) return;
          throw new ConflictException(
            'Khoản hoàn đã xác nhận với chứng từ khác.',
          );
        }
        if (
          !['APPROVED', 'PROCESSING'].includes(state.phase) ||
          !input.proof?.trim() ||
          row.amount.lte(0)
        )
          throw new ConflictException(
            'Cần phê duyệt và chứng từ chuyển tiền thực tế.',
          );
        if (state.kind === 'RETURN') {
          const summary = await returnSummary(tx, row.orderId);
          const received = summary.receipts
            .filter((r) => r.key.startsWith(`RQ-${id}-`))
            .flatMap((r) => r.items);
          for (const item of state.items)
            if (
              received
                .filter((r) => r.productId === item.productId)
                .reduce((s, r) => s.plus(r.quantity), money(0))
                .lt(item.quantity)
            )
              throw new ConflictException(
                'Cần nhận đủ hàng của yêu cầu trước khi xác nhận hoàn tiền.',
              );
        }
        if (
          await tx.refund.findFirst({
            where: { providerRefundId: input.proof.trim(), id: { not: id } },
          })
        )
          throw new ConflictException(
            'Chứng từ chuyển tiền đã được sử dụng cho một khoản hoàn khác.',
          );
        const paid = confirmedReceipts(row.order),
          next = money(row.order.refundedAmount).plus(row.amount);
        if (next.gt(paid))
          throw new ConflictException('Tiền hoàn vượt số thực thu.');
        state.moneyConfirmed = {
          at: new Date().toISOString(),
          actor: actor.email,
          proof: input.proof.trim(),
        };
        state.phase = 'PROCESSING';
        const status = next.eq(paid) ? 'REFUNDED' : 'PARTIALLY_REFUNDED';
        await tx.refund.update({
          where: { id },
          data: {
            status: 'COMPLETED',
            providerRefundId: input.proof.trim(),
            processedBy: actor.email,
            processedAt: new Date(),
          },
        });
        await tx.order.update({
          where: { id: row.orderId },
          data: { refundedAmount: next, paymentStatus: status },
        });
        await tx.paymentTransaction.updateMany({
          where: {
            orderId: row.orderId,
            status: { in: ['PAID', 'PARTIALLY_REFUNDED'] },
          },
          data: { status },
        });
      } else {
        if (state.phase === 'COMPLETED') return;
        if (!['APPROVED', 'PROCESSING'].includes(state.phase))
          throw new ConflictException('Cần phê duyệt trước khi hoàn tất.');
        if (row.amount.gt(0) && !state.moneyConfirmed)
          throw new ConflictException('Chưa xác nhận hoàn tiền thực tế.');
        if (
          state.kind === 'RETURN' ||
          (state.kind === 'CANCEL' &&
            row.order.warehouseReservation?.status === 'CONSUMED')
        ) {
          const summary = await returnSummary(tx, row.orderId);
          const received = summary.receipts
            .filter((r) => r.key.startsWith(`RQ-${id}-`))
            .flatMap((r) => r.items);
          for (const item of state.items)
            if (
              received
                .filter((r) => r.productId === item.productId)
                .reduce((s, r) => s.plus(r.quantity), money(0))
                .lt(item.quantity)
            )
              throw new ConflictException('Chưa xác nhận đủ hàng thực nhận.');
        }
        if (state.kind === 'CANCEL') {
          if (confirmedReceipts(row.order).gt(row.order.refundedAmount))
            throw new ConflictException(
              'Còn tiền thực thu chưa hoàn. Đối soát lại tiền hoàn trước khi đóng đơn.',
            );
          if (row.order.warehouseReservation?.source !== 'LOCAL')
            throw new ConflictException(
              'Cần đối soát chứng từ kho cục bộ trước khi đóng đơn.',
            );
          await tx.warehouseReservation.updateMany({
            where: {
              orderId: row.orderId,
              source: 'LOCAL',
              status: 'RESERVED',
            },
            data: { status: 'RELEASED' },
          });
          await tx.paymentTransaction.updateMany({
            where: { orderId: row.orderId, status: 'PENDING' },
            data: { status: 'FAILED' },
          });
          await tx.order.update({
            where: { id: row.orderId },
            data: {
              status: 'CANCELLED',
              ...(confirmedReceipts(row.order).eq(0) &&
              row.order.paymentMethod === 'BANK_TRANSFER'
                ? { paymentStatus: 'FAILED' as const }
                : {}),
              statusHistory: {
                create: {
                  fromStatus: row.order.status,
                  toStatus: 'CANCELLED',
                  actor: actor.email,
                  note: `Hoàn tất yêu cầu ${id}`,
                },
              },
            },
          });
        } else if (state.kind === 'RETURN') {
          // Receipt records, not the refunded amount, establish whether every
          // purchased item has actually been returned.
          const summary = await returnSummary(tx, row.orderId);
          if (
            summary.items.length > 0 &&
            summary.items.every((item) => item.returned === item.purchased) &&
            row.order.status !== 'RETURNED'
          ) {
            await tx.order.update({
              where: { id: row.orderId },
              data: {
                status: 'RETURNED',
                statusHistory: {
                  create: {
                    fromStatus: row.order.status,
                    toStatus: 'RETURNED',
                    actor: actor.email,
                    note: `Hoàn tất trả đủ hàng, yêu cầu ${id}`,
                  },
                },
              },
            });
          }
        }
        state.phase = 'COMPLETED';
        await tx.refund.update({
          where: { id },
          data: {
            status: 'COMPLETED',
            processedAt: new Date(),
            processedBy: actor.email,
          },
        });
      }
      state.history.push({
        at: new Date().toISOString(),
        actor: actor.email,
        action: input.action,
        note: input.note?.trim() || '',
      });
      await tx.refund.update({
        where: { id },
        data: { providerResponse: JSON.stringify(state) },
      });
      await this.audit(tx, id, actor, input.action, state);
    });
    return this.detail(id, actor);
  }
  async receive(
    id: string,
    input: ReceiveOrderRequestDto,
    actor: AuthenticatedUser,
  ) {
    this.permission(actor, 'order.update');
    this.permission(actor, 'inventory.update');
    const found = await this.db.refund.findUnique({ where: { id } });
    if (!found) throw new NotFoundException('Không tìm thấy yêu cầu.');
    await this.db.$transaction(
      async (tx) => {
        await lockOrderAndReservation(tx, found.orderId);
        const row = await tx.refund.findUniqueOrThrow({
            where: { id },
            include: { order: { include } },
          }),
          state = requestState(row.providerResponse);
        if (!state || state.kind === 'REFUND_ONLY')
          throw new ConflictException('Yêu cầu không có nghiệp vụ nhận hàng.');
        const summary = await returnSummary(tx, row.orderId),
          key = `RQ-${id}-${input.receiptKey}`;
        const prior = summary.receipts.find((r) => r.key === key);
        if (!prior) {
          if (state.phase === 'PENDING' && input.approve === true) {
            const available = Prisma.Decimal.max(
              0,
              confirmedReceipts(row.order).minus(row.order.refundedAmount),
            );
            const amount =
              state.kind === 'CANCEL'
                ? available
                : money(state.goodsRefund ?? row.amount);
            if (amount.gt(available))
              throw new ConflictException(
                'Tiền hàng cần đối soát trước khi phê duyệt.',
              );
            state.phase = 'APPROVED';
            state.shippingRefund = 0;
            state.history.push({
              at: new Date().toISOString(),
              actor: actor.email,
              action: 'APPROVE',
              note: 'Phê duyệt đồng thời nhận hàng; chưa cộng phí vận chuyển.',
            });
            await tx.refund.update({
              where: { id },
              data: { status: 'APPROVED', amount, processedBy: actor.email },
            });
          }
          if (!['APPROVED', 'PROCESSING'].includes(state.phase))
            throw new ConflictException('Cần phê duyệt trước khi nhận hàng.');
          const already = summary.receipts
            .filter((r) => r.key.startsWith(`RQ-${id}-`))
            .flatMap((r) => r.items);
          for (const pid of new Set(input.items.map((i) => i.productId))) {
            const requested =
              state.items.find((i) => i.productId === pid)?.quantity ?? 0;
            const amount = [...already, ...input.items]
              .filter((i) => i.productId === pid)
              .reduce((s, i) => s.plus(i.quantity), money(0));
            if (amount.gt(requested))
              throw new ConflictException(
                'Số thực nhận vượt yêu cầu đã phê duyệt.',
              );
          }
        }
        const result = await receiveReturn(
          tx,
          row.orderId,
          {
            receiptKey: key,
            items: input.items,
            stockDeductionVerified: input.stockDeductionVerified,
            verificationNote: input.verificationNote,
          },
          actor,
        );
        if (prior) return;
        state.phase = 'PROCESSING';
        state.history.push({
          at: new Date().toISOString(),
          actor: actor.email,
          action: 'RECEIVE',
          note: input.receiptKey,
        });
        await tx.refund.update({
          where: { id },
          data: { providerResponse: JSON.stringify(state) },
        });
        if (
          state.kind === 'RETURN' &&
          result.items.length > 0 &&
          result.items.every((i) => i.returned === i.purchased)
        ) {
          const order = await tx.order.findUniqueOrThrow({
            where: { id: row.orderId },
          });
          await tx.order.update({
            where: { id: row.orderId },
            data: {
              status: 'RETURNED',
              statusHistory: {
                create: {
                  fromStatus: order.status,
                  toStatus: 'RETURNED',
                  actor: actor.email,
                  note: `Đã nhận đủ hàng, yêu cầu ${id}`,
                },
              },
            },
          });
        }
        await this.audit(tx, id, actor, 'RECEIVE', state);
      },
      { maxWait: 12000, timeout: 15000 },
    );
    return this.detail(id, actor);
  }
  private audit(
    tx: Db,
    id: string,
    actor: AuthenticatedUser,
    action: string,
    state: RequestState,
  ) {
    return tx.auditLog.create({
      data: {
        actorId: actor.id,
        actorEmail: actor.email,
        action: `order.request.${action.toLowerCase()}`,
        module: 'orders',
        entityType: 'refund',
        entityId: id,
        afterData: state,
      },
    });
  }
}
