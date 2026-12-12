import {
  BadGatewayException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { Prisma } from '../generated/prisma/client';
import {
  WarehouseOutboundStatus,
  WarehouseReservationStatus,
  WarehouseSyncStatus,
} from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { inventoryMode, withStockAvailability } from './local-inventory';

export type WarehouseLine = {
  sku: string;
  quantity: number;
  unit?: string | null;
};

export type WarehouseReservationResult = {
  requestId: string;
  status: WarehouseReservationStatus;
  warehouseReservationId?: string;
  expiresAt?: Date;
  payload: Record<string, unknown>;
  errorMessage?: string;
};

type InventoryResult = {
  sku: string;
  onHand: number;
  available: number;
  updatedAt?: Date;
};

@Injectable()
export class WarehouseService {
  constructor(private readonly prisma: PrismaService) {}

  async getStatus() {
    const mode = inventoryMode();
    const latestLog = await this.prisma.warehouseIntegrationLog.findFirst({
      orderBy: { createdAt: 'desc' },
      select: { success: true, message: true, createdAt: true },
    });
    return {
      mode,
      configured: mode !== 'unconfigured',
      verifiedWarehouse: false,
      lastActivity: latestLog ?? null,
    };
  }

  async getInventory(sku: string) {
    const normalizedSku = normalizeSku(sku);
    if (inventoryMode() === 'local') {
      const [inventory] = await this.localInventory([normalizedSku]);
      if (!inventory) throw new NotFoundException('Không tìm thấy SKU.');
      return inventory;
    }
    try {
      const inventory = await this.fetchInventory(normalizedSku);
      const snapshot = await this.upsertSnapshot(
        inventory,
        WarehouseSyncStatus.SUCCESS,
      );
      await this.writeLog('inventory.get', true, {
        entityType: 'inventory',
        entityId: normalizedSku,
        payload: inventory,
      });
      return { ...snapshot, source: 'live' as const };
    } catch (error) {
      const message = getErrorMessage(error);
      const snapshot = await this.prisma.inventorySnapshot.findUnique({
        where: { sku: normalizedSku },
      });
      await this.writeLog('inventory.get', false, {
        entityType: 'inventory',
        entityId: normalizedSku,
        message,
      });
      if (!snapshot) throw error;

      const stale = await this.prisma.inventorySnapshot.update({
        where: { sku: normalizedSku },
        data: { syncStatus: WarehouseSyncStatus.STALE, lastError: message },
      });
      return { ...stale, source: 'stale' as const };
    }
  }

  async syncInventory(skus: string[]) {
    const uniqueSkus = [...new Set(skus.map(normalizeSku))];
    if (inventoryMode() === 'local') return this.localInventory(uniqueSkus);
    try {
      const inventory = await this.fetchInventoryBatch(uniqueSkus);
      const snapshots = await Promise.all(
        inventory.map((item) =>
          this.upsertSnapshot(item, WarehouseSyncStatus.SUCCESS),
        ),
      );
      await this.writeLog('inventory.batch', true, {
        entityType: 'inventory',
        payload: { skus: uniqueSkus, received: snapshots.length },
      });
      return snapshots;
    } catch (error) {
      const message = getErrorMessage(error);
      await this.writeLog('inventory.batch', false, {
        entityType: 'inventory',
        message,
        payload: { skus: uniqueSkus },
      });
      throw error;
    }
  }

  async listInventory() {
    if (inventoryMode() === 'local') return this.localInventory();
    return this.prisma.inventorySnapshot.findMany({
      orderBy: { lastSyncedAt: 'desc' },
    });
  }

  private localInventory(skus?: string[]) {
    return this.prisma.$transaction(
      async (tx) => {
        const products = await tx.product.findMany({
          where: skus ? { sku: { in: skus } } : undefined,
          select: {
            id: true,
            sku: true,
            stock: true,
            stockByStore: true,
            updatedAt: true,
          },
          orderBy: { sku: 'asc' },
        });
        return (await withStockAvailability(tx, products)).map((p) => ({
          sku: p.sku,
          onHand: p.stock ?? 0,
          reserved: p.reservedStock,
          available: p.availableStock,
          lastSyncedAt: p.updatedAt,
          syncStatus: WarehouseSyncStatus.SUCCESS,
          source: 'local' as const,
        }));
      },
      { isolationLevel: 'RepeatableRead' },
    );
  }

  async reserve(
    orderCode: string,
    items: WarehouseLine[],
    requestId = `CMID-RES-${randomUUID()}`,
  ): Promise<WarehouseReservationResult> {
    const payload = {
      order_code: orderCode,
      request_id: requestId,
      items: items.map((item) => ({
        sku: normalizeSku(item.sku),
        quantity: item.quantity,
        ...(item.unit ? { unit: item.unit } : {}),
      })),
    };
    if (inventoryMode() !== 'remote') {
      throw new ServiceUnavailableException(
        'Giữ hàng cục bộ phải được thực hiện trong transaction tạo đơn.',
      );
    }

    try {
      const response = await this.requestJson('/api/v1/reservations', {
        method: 'POST',
        headers: { 'Idempotency-Key': requestId },
        body: JSON.stringify(payload),
      });
      return toReservationResult(requestId, payload, response);
    } catch (error) {
      const message = getErrorMessage(error);
      await this.writeLog('reservation.create', false, {
        entityType: 'order',
        entityId: orderCode,
        requestId,
        message,
        payload,
      });
      if (error instanceof ServiceUnavailableException) throw error;
      throw new ServiceUnavailableException(
        'Không thể xác minh giữ hàng với hệ thống kho. Đơn chưa được xác nhận.',
      );
    }
  }

  async persistReservation(
    orderId: string,
    result: WarehouseReservationResult,
  ) {
    const reservation = await this.prisma.warehouseReservation.create({
      data: {
        orderId,
        source: 'REMOTE',
        requestId: result.requestId,
        warehouseReservationId: result.warehouseReservationId ?? null,
        status: result.status,
        requestPayload: toJson(result.payload),
        responsePayload: toJson(result.payload),
        errorMessage: result.errorMessage ?? null,
        expiresAt: result.expiresAt ?? null,
      },
    });
    await this.writeLog(
      'reservation.create',
      result.status === WarehouseReservationStatus.RESERVED,
      {
        entityType: 'order',
        entityId: orderId,
        requestId: result.requestId,
        message: result.errorMessage,
        payload: result.payload,
      },
    );
    return reservation;
  }

  async releaseReservation(orderId: string, reason: string) {
    const reservation = await this.prisma.warehouseReservation.findUnique({
      where: { orderId },
    });
    if (
      !reservation ||
      reservation.source === 'LOCAL' ||
      reservation.status === WarehouseReservationStatus.RELEASED
    ) {
      return reservation;
    }
    if (
      reservation.status !== WarehouseReservationStatus.RESERVED &&
      reservation.status !== WarehouseReservationStatus.UNKNOWN
    ) {
      return reservation;
    }

    const payload = {
      order_code: orderId,
      request_id: `${reservation.requestId}:release`,
      reservation_id: reservation.warehouseReservationId,
      reason,
    };
    try {
      if (inventoryMode() !== 'remote') {
        throw new ServiceUnavailableException('Kho chưa được cấu hình.');
      }
      const response = await this.requestJson('/api/v1/reservations/release', {
        method: 'POST',
        headers: { 'Idempotency-Key': payload.request_id },
        body: JSON.stringify(payload),
      });
      if (readString(response, ['status'])?.toUpperCase() !== 'RELEASED') {
        throw new BadGatewayException('Kho chưa xác nhận đã giải phóng hàng.');
      }
      const updated = await this.prisma.warehouseReservation.update({
        where: { id: reservation.id },
        data: {
          status: WarehouseReservationStatus.RELEASED,
          responsePayload: toJson(response),
          errorMessage: null,
        },
      });
      await this.writeLog('reservation.release', true, {
        entityType: 'order',
        entityId: orderId,
        requestId: payload.request_id,
        payload: response,
      });
      return updated;
    } catch (error) {
      const message = getErrorMessage(error);
      await this.prisma.warehouseReservation.update({
        where: { id: reservation.id },
        data: {
          status: WarehouseReservationStatus.UNKNOWN,
          errorMessage: message,
        },
      });
      await this.writeLog('reservation.release', false, {
        entityType: 'order',
        entityId: orderId,
        requestId: payload.request_id,
        message,
        payload,
      });
      throw error;
    }
  }

  async retryClosedRemoteHolds() {
    if (inventoryMode() !== 'remote') return;
    const before = new Date(Date.now() - 15_000);
    const due = await this.prisma.warehouseReservation.findMany({
      where: {
        source: { in: ['REMOTE', 'LEGACY'] },
        warehouseReservationId: { not: null },
        NOT: { warehouseReservationId: { startsWith: 'mock-' } },
        status: { in: ['RESERVED', 'UNKNOWN'] },
        updatedAt: { lt: before },
        order: {
          status: { in: ['CANCELLED', 'PAYMENT_FAILED'] },
          paymentStatus: { notIn: ['PAID', 'PARTIALLY_REFUNDED'] },
        },
      },
      select: { id: true, orderId: true, updatedAt: true },
      take: 10,
    });
    for (const hold of due) {
      // Claim with the persisted timestamp. A crashed worker leaves a retryable
      // row, and every delivery uses the same external idempotency key.
      const claimed = await this.prisma.warehouseReservation.updateMany({
        where: {
          id: hold.id,
          updatedAt: hold.updatedAt,
          status: { in: ['RESERVED', 'UNKNOWN'] },
        },
        data: { updatedAt: new Date() },
      });
      if (claimed.count) {
        await this.releaseReservation(
          hold.orderId,
          'Đơn đã hủy hoặc hết hạn.',
        ).catch(() => undefined);
      }
    }
  }

  async requestOutbound(order: {
    id: string;
    items: Array<{ sku: string; quantity: number; productName: string }>;
  }) {
    const existing = await this.prisma.warehouseOutboundRequest.findUnique({
      where: { orderId: order.id },
    });
    if (existing) return existing;

    const requestId = `CMID-OUT-${randomUUID()}`;
    const payload = {
      order_code: order.id,
      request_id: requestId,
      items: order.items.map((item) => ({
        sku: normalizeSku(item.sku),
        quantity: item.quantity,
        name: item.productName,
      })),
    };
    if (inventoryMode() !== 'remote') {
      throw new ServiceUnavailableException(
        'Kho chưa được cấu hình. Không thể tạo yêu cầu xuất kho.',
      );
    }
    try {
      const response = await this.requestJson('/api/v1/outbound-requests', {
        method: 'POST',
        headers: { 'Idempotency-Key': requestId },
        body: JSON.stringify(payload),
      });
      const record = await this.prisma.warehouseOutboundRequest.create({
        data: {
          orderId: order.id,
          requestId,
          warehouseRequestId: readString(response, [
            'outbound_request_id',
            'request_id',
            'id',
          ]),
          status: toOutboundStatus(response),
          requestPayload: toJson(payload),
          responsePayload: toJson(response),
        },
      });
      await this.writeLog('outbound.create', true, {
        entityType: 'order',
        entityId: order.id,
        requestId,
        payload: response,
      });
      return record;
    } catch (error) {
      const message = getErrorMessage(error);
      await this.writeLog('outbound.create', false, {
        entityType: 'order',
        entityId: order.id,
        requestId,
        message,
        payload,
      });
      throw error;
    }
  }

  async refreshOutboundStatus(orderId: string) {
    const outbound = await this.prisma.warehouseOutboundRequest.findUnique({
      where: { orderId },
    });
    if (!outbound) return null;
    if (inventoryMode() !== 'remote') {
      throw new ServiceUnavailableException('Kho chưa được cấu hình.');
    }
    const response = await this.requestJson(
      `/api/v1/outbound-requests/${encodeURIComponent(orderId)}`,
      { method: 'GET' },
    );
    return this.prisma.warehouseOutboundRequest.update({
      where: { id: outbound.id },
      data: {
        status: toOutboundStatus(response),
        responsePayload: toJson(response),
        errorMessage: null,
      },
    });
  }

  async listReservations() {
    return this.prisma.warehouseReservation.findMany({
      where: { status: { in: ['PENDING', 'RESERVED'] } },
      orderBy: { updatedAt: 'desc' },
      take: 200,
      select: {
        id: true,
        orderId: true,
        source: true,
        status: true,
        expiresAt: true,
        order: {
          select: {
            status: true,
            paymentStatus: true,
            items: { select: { sku: true, quantity: true, unit: true } },
          },
        },
      },
    });
  }

  async listOutboundRequests() {
    return this.prisma.warehouseOutboundRequest.findMany({
      orderBy: { updatedAt: 'desc' },
      take: 200,
    });
  }

  async listLogs() {
    return this.prisma.warehouseIntegrationLog.findMany({
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
  }

  private async fetchInventory(sku: string): Promise<InventoryResult> {
    if (inventoryMode() !== 'remote')
      throw new ServiceUnavailableException('Kho remote chưa sẵn sàng.');
    const response = await this.requestJson(
      `/api/v1/inventory/${encodeURIComponent(sku)}`,
      { method: 'GET' },
    );
    return toInventoryResult(response, sku);
  }

  private async fetchInventoryBatch(
    skus: string[],
  ): Promise<InventoryResult[]> {
    if (inventoryMode() !== 'remote')
      throw new ServiceUnavailableException('Kho remote chưa sẵn sàng.');
    const response = await this.requestJson('/api/v1/inventory/batch', {
      method: 'POST',
      body: JSON.stringify({ skus }),
    });
    const list = Array.isArray(response)
      ? response
      : readArray(response, 'items');
    if (!list)
      throw new BadGatewayException('Kho trả dữ liệu tồn kho không hợp lệ.');
    return list.map((item) => toInventoryResult(item));
  }

  private async upsertSnapshot(
    item: InventoryResult,
    status: WarehouseSyncStatus,
  ) {
    return this.prisma.inventorySnapshot.upsert({
      where: { sku: item.sku },
      create: {
        sku: item.sku,
        onHand: item.onHand,
        available: item.available,
        warehouseUpdatedAt: item.updatedAt ?? null,
        syncStatus: status,
      },
      update: {
        onHand: item.onHand,
        available: item.available,
        warehouseUpdatedAt: item.updatedAt ?? null,
        lastSyncedAt: new Date(),
        syncStatus: status,
        lastError: null,
      },
    });
  }

  private async requestJson(path: string, init: RequestInit) {
    const baseUrl = process.env.WAREHOUSE_BASE_URL?.trim().replace(/\/$/, '');
    if (!baseUrl)
      throw new ServiceUnavailableException('Thiếu WAREHOUSE_BASE_URL.');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), getTimeoutMs());
    try {
      const response = await fetch(`${baseUrl}${path}`, {
        ...init,
        signal: controller.signal,
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          ...(process.env.WAREHOUSE_API_KEY
            ? { Authorization: `Bearer ${process.env.WAREHOUSE_API_KEY}` }
            : {}),
          ...init.headers,
        },
      });
      const payload: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        throw new BadGatewayException(`Kho trả HTTP ${response.status}.`);
      }
      return payload;
    } catch (error) {
      if (error instanceof BadGatewayException) throw error;
      throw new ServiceUnavailableException(
        'Không kết nối được Warehouse API.',
      );
    } finally {
      clearTimeout(timer);
    }
  }

  private async writeLog(
    operation: string,
    success: boolean,
    input: {
      entityType?: string;
      entityId?: string;
      requestId?: string;
      message?: string;
      payload?: unknown;
    },
  ) {
    await this.prisma.warehouseIntegrationLog.create({
      data: {
        operation,
        success,
        entityType: input.entityType ?? null,
        entityId: input.entityId ?? null,
        requestId: input.requestId ?? null,
        message: input.message ?? null,
        ...(input.payload === undefined
          ? {}
          : { payload: toJson(input.payload) }),
      },
    });
  }
}

function normalizeSku(value: string) {
  const sku = value.trim();
  if (!sku) throw new BadGatewayException('SKU kho không hợp lệ.');
  return sku;
}

function getTimeoutMs() {
  const parsed = Number(process.env.WAREHOUSE_TIMEOUT_MS ?? 5_000);
  return Number.isInteger(parsed) && parsed >= 500 && parsed <= 30_000
    ? parsed
    : 5_000;
}

function getErrorMessage(error: unknown) {
  return error instanceof Error
    ? error.message
    : 'Warehouse API trả lỗi không xác định.';
}

function toJson(value: unknown): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}

function readObject(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new BadGatewayException('Kho trả dữ liệu không hợp lệ.');
  }
  return value as Record<string, unknown>;
}

function readString(value: unknown, keys: string[]) {
  const object = readObject(value);
  for (const key of keys) {
    if (typeof object[key] === 'string' && object[key].trim())
      return object[key].trim();
  }
  return undefined;
}

function readArray(value: unknown, key: string) {
  const object = readObject(value);
  return Array.isArray(object[key]) ? object[key] : null;
}

function toInventoryResult(
  value: unknown,
  fallbackSku?: string,
): InventoryResult {
  const object = readObject(value);
  const sku = typeof object.sku === 'string' ? object.sku.trim() : fallbackSku;
  const onHand = Number(object.on_hand ?? object.onHand);
  const available = Number(object.available);
  if (
    !sku ||
    !Number.isInteger(onHand) ||
    onHand < 0 ||
    !Number.isInteger(available) ||
    available < 0
  ) {
    throw new BadGatewayException('Kho trả số lượng tồn không hợp lệ.');
  }
  const timestamp = object.updated_at ?? object.updatedAt;
  const updatedAt =
    typeof timestamp === 'string' && !Number.isNaN(Date.parse(timestamp))
      ? new Date(timestamp)
      : undefined;
  return { sku, onHand, available, updatedAt };
}

function toReservationResult(
  requestId: string,
  payload: Record<string, unknown>,
  response: unknown,
): WarehouseReservationResult {
  const object = readObject(response);
  const status =
    typeof object.status === 'string' ? object.status.toUpperCase() : '';
  const reserved = status === 'RESERVED' || status === 'SUCCESS';
  const failed =
    status === 'INSUFFICIENT' || status === 'REJECTED' || status === 'FAILED';
  const expiresAt =
    typeof object.expires_at === 'string' &&
    !Number.isNaN(Date.parse(object.expires_at))
      ? new Date(object.expires_at)
      : undefined;
  return {
    requestId,
    status: reserved
      ? WarehouseReservationStatus.RESERVED
      : failed
        ? WarehouseReservationStatus.FAILED
        : WarehouseReservationStatus.UNKNOWN,
    warehouseReservationId: readString(response, [
      'reservation_id',
      'reservationId',
      'id',
    ]),
    expiresAt,
    payload: { request: payload, response },
    ...(failed ? { errorMessage: 'Kho từ chối yêu cầu giữ hàng.' } : {}),
  };
}

function toOutboundStatus(response: unknown): WarehouseOutboundStatus {
  const rawStatus = readObject(response).status;
  const status =
    typeof rawStatus === 'string' ? rawStatus.toUpperCase() : 'UNKNOWN';
  const values: Record<string, WarehouseOutboundStatus> = {
    PENDING: WarehouseOutboundStatus.PENDING,
    REQUESTED: WarehouseOutboundStatus.REQUESTED,
    ACCEPTED: WarehouseOutboundStatus.ACCEPTED,
    PICKING: WarehouseOutboundStatus.PICKING,
    READY: WarehouseOutboundStatus.READY,
    DISPATCHED: WarehouseOutboundStatus.DISPATCHED,
    FAILED: WarehouseOutboundStatus.FAILED,
  };
  return values[status] ?? WarehouseOutboundStatus.UNKNOWN;
}
