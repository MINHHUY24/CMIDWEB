import {
  BadGatewayException,
  BadRequestException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service';

type MomoMethod = 'MOMO_WALLET' | 'MOMO_CARD';

type CheckoutItemInput = {
  productId: number;
  quantity: number;
};

type CheckoutInput = {
  paymentMethod: MomoMethod;
  customer: {
    name: string;
    email: string;
    phone: string;
  };
  address: string;
  note?: string;
  items: CheckoutItemInput[];
};

type MomoConfig = {
  partnerCode: string;
  accessKey: string;
  secretKey: string;
  storeId: string;
  storeName: string;
  apiUrl: string;
  refundApiUrl: string;
  redirectUrl: string;
  ipnUrl: string;
};

type MomoCreateResponse = {
  resultCode?: unknown;
  message?: unknown;
  payUrl?: unknown;
  deeplink?: unknown;
  qrCodeUrl?: unknown;
  transId?: unknown;
};

type MomoRefundResponse = {
  resultCode?: unknown;
  message?: unknown;
  transId?: unknown;
};

export type MomoRefundInput = {
  refundId: string;
  requestId: string;
  originalTransactionId: string;
  amount: number;
  description: string;
};

export type AuthenticatedCheckoutCustomer = {
  id: number;
  email: string;
};

type MomoIpnPayload = {
  partnerCode: string;
  orderId: string;
  requestId: string;
  amount: number | string;
  orderInfo: string;
  orderType: string;
  transId: number | string;
  resultCode: number | string;
  message: string;
  payType: string;
  responseTime: number | string;
  extraData: string;
  signature: string;
};

const MINIMUM_MOMO_AMOUNT = 1_000;
const MAXIMUM_MOMO_AMOUNT = 50_000_000;

@Injectable()
export class PaymentsService {
  constructor(private readonly prisma: PrismaService) {}

  async createMomoPayment(
    payload: unknown,
    customer: AuthenticatedCheckoutCustomer,
  ) {
    const input = validateCheckoutInput(payload);
    const customerEmail = customer.email.trim().toLocaleLowerCase('en-US');
    const config = getMomoConfig();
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
        'Giỏ hàng có sản phẩm không còn khả dụng để đặt hàng. Vui lòng tải lại trang.',
      );
    }

    const productsById = new Map(
      products.map((product) => [product.id, product]),
    );
    const lineItems = productIds.map((productId) => {
      const product = productsById.get(productId);
      const quantity = requestedItems.get(productId);

      if (!product || !quantity || product.price === null) {
        throw new BadRequestException(
          'Không thể xác định giá của sản phẩm trong giỏ hàng.',
        );
      }

      const unitPrice = Math.round(Number(product.price));
      if (!Number.isSafeInteger(unitPrice) || unitPrice <= 0) {
        throw new BadRequestException('Giá sản phẩm không hợp lệ.');
      }

      return {
        product,
        quantity,
        unitPrice,
        lineTotal: unitPrice * quantity,
      };
    });
    const subtotal = lineItems.reduce((sum, item) => sum + item.lineTotal, 0);
    const vat = Math.round(subtotal * 0.1);
    const total = subtotal + vat;

    if (total < MINIMUM_MOMO_AMOUNT || total > MAXIMUM_MOMO_AMOUNT) {
      throw new BadRequestException(
        `MoMo chỉ hỗ trợ thanh toán từ ${MINIMUM_MOMO_AMOUNT.toLocaleString('vi-VN')}đ đến ${MAXIMUM_MOMO_AMOUNT.toLocaleString('vi-VN')}đ cho luồng này.`,
      );
    }

    const orderId = createId('CMID');
    const requestId = createId('MOMO');
    const paymentRequestType =
      input.paymentMethod === 'MOMO_WALLET' ? 'captureWallet' : 'payWithMethod';
    const orderInfo = `Thanh toan don hang CMID ${orderId}`;
    const redirectUrl = appendOrderId(config.redirectUrl, orderId);
    const extraData = Buffer.from(
      JSON.stringify({ source: 'cmid-web', orderId }),
      'utf8',
    ).toString('base64');

    await this.prisma.order.create({
      data: {
        id: orderId,
        customerId: customer.id,
        customerName: input.customer.name,
        customerEmail,
        customerPhone: input.customer.phone,
        address: input.address,
        note: input.note,
        subtotal,
        vat,
        shippingFee: 0,
        total,
        paymentMethod: input.paymentMethod,
        statusHistory: {
          create: {
            toStatus: 'PENDING_PAYMENT',
            actor: customerEmail,
            note: 'Đơn hàng MoMo được tạo từ website.',
          },
        },
        items: {
          create: lineItems.map(
            ({ product, quantity, unitPrice, lineTotal }) => ({
              productId: product.id,
              productName: product.name,
              sku: product.sku,
              unitPrice,
              quantity,
              lineTotal,
            }),
          ),
        },
        paymentTransactions: {
          create: {
            id: createId('PAY'),
            provider: 'MOMO',
            method: input.paymentMethod,
            providerRequestId: requestId,
            amount: total,
          },
        },
      },
    });

    const signature = createMomoSignature(
      config.secretKey,
      createMomoCreateSignatureData({
        accessKey: config.accessKey,
        amount: total,
        extraData,
        ipnUrl: config.ipnUrl,
        orderId,
        orderInfo,
        partnerCode: config.partnerCode,
        redirectUrl,
        requestId,
        requestType: paymentRequestType,
      }),
    );

    const requestBody = {
      partnerCode: config.partnerCode,
      partnerName: config.storeName,
      storeId: config.storeId,
      requestType: paymentRequestType,
      ipnUrl: config.ipnUrl,
      redirectUrl,
      orderId,
      amount: total,
      orderInfo,
      requestId,
      extraData,
      lang: 'vi',
      autoCapture: true,
      userInfo: {
        name: input.customer.name,
        phoneNumber: input.customer.phone,
        email: customerEmail,
      },
      deliveryInfo: {
        deliveryAddress: input.address,
        deliveryFee: '0',
        quantity: String(
          lineItems.reduce((sum, item) => sum + item.quantity, 0),
        ),
      },
      items: lineItems.map(({ product, quantity, unitPrice, lineTotal }) => ({
        id: product.sku,
        name: product.name,
        price: unitPrice,
        currency: 'VND',
        quantity,
        unit: product.unit ?? 'sản phẩm',
        totalPrice: lineTotal,
      })),
      signature,
    };

    let momoResponse: MomoCreateResponse;

    try {
      momoResponse = await postToMomo<MomoCreateResponse>(
        config.apiUrl,
        requestBody,
      );
    } catch {
      await this.markPaymentFailed(
        orderId,
        requestId,
        'Không thể kết nối đến MoMo.',
      );
      throw new BadGatewayException(
        'Không thể kết nối đến MoMo. Vui lòng thử lại sau.',
      );
    }

    const resultCode = toInteger(momoResponse.resultCode);
    const payUrl = toTrimmedString(momoResponse.payUrl);
    const providerResponse = JSON.stringify(momoResponse);

    if (resultCode !== 0 || !payUrl) {
      const message =
        toTrimmedString(momoResponse.message) ??
        'MoMo không thể khởi tạo thanh toán.';
      await this.markPaymentFailed(orderId, requestId, providerResponse);
      throw new BadGatewayException(message);
    }

    await this.prisma.paymentTransaction.update({
      where: { providerRequestId: requestId },
      data: { providerResponse },
    });

    return {
      orderId,
      payUrl,
      deeplink: toTrimmedString(momoResponse.deeplink),
      qrCodeUrl: toTrimmedString(momoResponse.qrCodeUrl),
    };
  }

  async receiveMomoIpn(payload: unknown): Promise<void> {
    const config = getMomoConfig();
    const ipn = validateMomoIpn(payload);

    if (ipn.partnerCode !== config.partnerCode) {
      throw new UnauthorizedException('MoMo partnerCode không hợp lệ.');
    }

    const signatureData = [
      `accessKey=${config.accessKey}`,
      `amount=${ipn.amount}`,
      `extraData=${ipn.extraData}`,
      `message=${ipn.message}`,
      `orderId=${ipn.orderId}`,
      `orderInfo=${ipn.orderInfo}`,
      `orderType=${ipn.orderType}`,
      `partnerCode=${ipn.partnerCode}`,
      `payType=${ipn.payType}`,
      `requestId=${ipn.requestId}`,
      `responseTime=${ipn.responseTime}`,
      `resultCode=${ipn.resultCode}`,
      `transId=${ipn.transId}`,
    ].join('&');
    const expectedSignature = createMomoSignature(
      config.secretKey,
      signatureData,
    );

    if (!signaturesMatch(expectedSignature, ipn.signature)) {
      throw new UnauthorizedException('Chữ ký IPN MoMo không hợp lệ.');
    }

    const payment = await this.prisma.paymentTransaction.findUnique({
      where: { providerRequestId: ipn.requestId },
      include: { order: true },
    });

    if (!payment || payment.orderId !== ipn.orderId) {
      throw new NotFoundException('Không tìm thấy giao dịch MoMo tương ứng.');
    }

    // MoMo can retry an IPN. A successful charge is final; ignoring later
    // duplicates also protects a later partial/full refund state on the order.
    if (payment.status === 'PAID') return;

    const expectedAmount = Math.round(Number(payment.amount));
    if (toInteger(ipn.amount) !== expectedAmount) {
      throw new BadRequestException(
        'Số tiền IPN MoMo không khớp với đơn hàng.',
      );
    }

    const resultCode = toInteger(ipn.resultCode);
    // This flow uses autoCapture=true. Result 9000 is only an authorization,
    // not collected money.
    const isPaid = resultCode === 0;
    const transactionId = toTrimmedString(ipn.transId);
    const providerResponse = JSON.stringify(ipn);
    const nextOrderStatus = isPaid ? 'PENDING_CONFIRMATION' : 'PAYMENT_FAILED';

    if (
      isPaid &&
      (!transactionId ||
        transactionId === '0' ||
        !Number.isSafeInteger(toInteger(transactionId)))
    ) {
      throw new BadRequestException(
        'IPN MoMo thành công nhưng không có mã giao dịch hợp lệ.',
      );
    }

    await this.prisma.$transaction([
      this.prisma.paymentTransaction.update({
        where: { providerRequestId: ipn.requestId },
        data: {
          status: isPaid ? 'PAID' : 'FAILED',
          providerTransactionId:
            transactionId && transactionId !== '0' ? transactionId : null,
          providerResponse,
        },
      }),
      this.prisma.order.update({
        where: { id: ipn.orderId },
        data: {
          paymentStatus: isPaid ? 'PAID' : 'FAILED',
          status: nextOrderStatus,
          ...(payment.order.status !== nextOrderStatus
            ? {
                statusHistory: {
                  create: {
                    fromStatus: payment.order.status,
                    toStatus: nextOrderStatus,
                    actor: 'MoMo IPN',
                    note: isPaid
                      ? 'MoMo xác nhận thanh toán thành công.'
                      : `MoMo báo thanh toán thất bại (mã ${resultCode}).`,
                  },
                },
              }
            : {}),
        },
      }),
    ]);
  }

  async getMomoPaymentStatus(
    orderId: string,
    customer: AuthenticatedCheckoutCustomer,
  ) {
    const normalizedOrderId = toTrimmedString(orderId);
    if (!normalizedOrderId) {
      throw new BadRequestException('Mã đơn hàng không hợp lệ.');
    }

    const order = await this.prisma.order.findUnique({
      where: { id: normalizedOrderId },
    });
    const customerEmail = customer.email.trim().toLocaleLowerCase('en-US');
    if (
      !order ||
      (order.customerId !== customer.id &&
        order.customerEmail.trim().toLocaleLowerCase('en-US') !== customerEmail)
    ) {
      throw new NotFoundException('Không tìm thấy đơn hàng.');
    }

    return {
      orderId: order.id,
      paymentStatus: order.paymentStatus,
      orderStatus: order.status,
      total: Math.round(Number(order.total)),
    };
  }

  async refundMomoPayment(input: MomoRefundInput) {
    const config = getMomoConfig();
    const originalTransactionId = toInteger(input.originalTransactionId);
    if (!Number.isSafeInteger(originalTransactionId)) {
      throw new BadRequestException('Mã giao dịch MoMo gốc không hợp lệ.');
    }
    if (!Number.isSafeInteger(input.amount) || input.amount < 1_000) {
      throw new BadRequestException('Số tiền hoàn MoMo không hợp lệ.');
    }

    const signatureData = [
      `accessKey=${config.accessKey}`,
      `amount=${input.amount}`,
      `description=${input.description}`,
      `orderId=${input.refundId}`,
      `partnerCode=${config.partnerCode}`,
      `requestId=${input.requestId}`,
      `transId=${originalTransactionId}`,
    ].join('&');
    const requestBody = {
      partnerCode: config.partnerCode,
      orderId: input.refundId,
      requestId: input.requestId,
      amount: input.amount,
      transId: originalTransactionId,
      lang: 'vi',
      description: input.description,
      signature: createMomoSignature(config.secretKey, signatureData),
    };
    let response: MomoRefundResponse;
    try {
      response = await postToMomo<MomoRefundResponse>(
        config.refundApiUrl,
        requestBody,
      );
    } catch {
      throw new BadGatewayException(
        'Không thể kết nối đến API hoàn tiền MoMo.',
      );
    }

    if (toInteger(response.resultCode) !== 0) {
      throw new BadGatewayException(
        toTrimmedString(response.message) || 'MoMo từ chối yêu cầu hoàn tiền.',
      );
    }

    return {
      providerRefundId: toTrimmedString(response.transId) || null,
      providerResponse: JSON.stringify(response),
    };
  }

  private async markPaymentFailed(
    orderId: string,
    requestId: string,
    providerResponse: string,
  ) {
    await this.prisma.$transaction([
      this.prisma.paymentTransaction.update({
        where: { providerRequestId: requestId },
        data: { status: 'FAILED', providerResponse },
      }),
      this.prisma.order.update({
        where: { id: orderId },
        data: {
          paymentStatus: 'FAILED',
          status: 'PAYMENT_FAILED',
          statusHistory: {
            create: {
              fromStatus: 'PENDING_PAYMENT',
              toStatus: 'PAYMENT_FAILED',
              actor: 'MoMo API',
              note: 'Không thể khởi tạo phiên thanh toán MoMo.',
            },
          },
        },
      }),
    ]);
  }
}

function validateCheckoutInput(value: unknown): CheckoutInput {
  if (!isRecord(value)) {
    throw new BadRequestException('Dữ liệu thanh toán không hợp lệ.');
  }

  const paymentMethod = value.paymentMethod;
  if (paymentMethod !== 'MOMO_WALLET' && paymentMethod !== 'MOMO_CARD') {
    throw new BadRequestException('Phương thức thanh toán MoMo không hợp lệ.');
  }

  if (!isRecord(value.customer)) {
    throw new BadRequestException('Thiếu thông tin khách hàng.');
  }

  const items = Array.isArray(value.items) ? value.items : [];
  if (items.length === 0 || items.length > 50) {
    throw new BadRequestException('Giỏ hàng phải có từ 1 đến 50 sản phẩm.');
  }

  return {
    paymentMethod,
    customer: {
      name: requiredString(value.customer.name, 'Họ và tên', 120),
      email: requiredEmail(value.customer.email),
      phone: requiredString(value.customer.phone, 'Số điện thoại', 30),
    },
    address: requiredString(value.address, 'Địa chỉ giao hàng', 500),
    note: optionalString(value.note, 1_000),
    items: items.map((item) => {
      if (!isRecord(item)) {
        throw new BadRequestException('Sản phẩm trong giỏ hàng không hợp lệ.');
      }

      const productId = toInteger(item.productId);
      const quantity = toInteger(item.quantity);
      if (
        !Number.isSafeInteger(productId) ||
        productId <= 0 ||
        !Number.isSafeInteger(quantity) ||
        quantity <= 0 ||
        quantity > 999
      ) {
        throw new BadRequestException('Số lượng sản phẩm không hợp lệ.');
      }

      return { productId, quantity };
    }),
  };
}

function validateMomoIpn(value: unknown): MomoIpnPayload {
  if (!isRecord(value)) {
    throw new BadRequestException('IPN MoMo không hợp lệ.');
  }

  const requiredFields = [
    'partnerCode',
    'orderId',
    'requestId',
    'amount',
    'orderInfo',
    'orderType',
    'transId',
    'resultCode',
    'message',
    'payType',
    'responseTime',
    'extraData',
    'signature',
  ] as const;

  for (const field of requiredFields) {
    if (value[field] === undefined || value[field] === null) {
      throw new BadRequestException(`IPN MoMo thiếu trường ${field}.`);
    }
  }

  return {
    partnerCode: requiredString(value.partnerCode, 'partnerCode', 100),
    orderId: requiredString(value.orderId, 'orderId', 200),
    requestId: requiredString(value.requestId, 'requestId', 100),
    amount: numberOrString(value.amount, 'amount'),
    orderInfo: requiredString(value.orderInfo, 'orderInfo', 255),
    orderType: requiredString(value.orderType, 'orderType', 100),
    transId: numberOrString(value.transId, 'transId'),
    resultCode: numberOrString(value.resultCode, 'resultCode'),
    message: requiredString(value.message, 'message', 1_000),
    payType: requiredString(value.payType, 'payType', 100),
    responseTime: numberOrString(value.responseTime, 'responseTime'),
    extraData: typeof value.extraData === 'string' ? value.extraData : '',
    signature: requiredString(value.signature, 'signature', 256),
  };
}

function combineItems(items: CheckoutItemInput[]) {
  return items.reduce((combined, item) => {
    const nextQuantity = (combined.get(item.productId) ?? 0) + item.quantity;
    if (nextQuantity > 999) {
      throw new BadRequestException(
        'Số lượng của một sản phẩm vượt quá giới hạn.',
      );
    }
    combined.set(item.productId, nextQuantity);
    return combined;
  }, new Map<number, number>());
}

function getMomoConfig(): MomoConfig {
  const required = {
    partnerCode: process.env.MOMO_PARTNER_CODE,
    accessKey: process.env.MOMO_ACCESS_KEY,
    secretKey: process.env.MOMO_SECRET_KEY,
    redirectUrl: process.env.MOMO_REDIRECT_URL,
    ipnUrl: process.env.MOMO_IPN_URL,
  };
  const missing = Object.entries(required)
    .filter(([, value]) => !value?.trim())
    .map(([name]) => name);

  if (missing.length > 0) {
    throw new ServiceUnavailableException(
      `MoMo chưa được cấu hình. Thiếu: ${missing.join(', ')}.`,
    );
  }

  const isProduction = process.env.MOMO_ENV === 'production';
  const apiUrl =
    process.env.MOMO_API_URL ??
    (isProduction
      ? 'https://payment.momo.vn/v2/gateway/api/create'
      : 'https://test-payment.momo.vn/v2/gateway/api/create');
  const refundApiUrl =
    process.env.MOMO_REFUND_API_URL ??
    (isProduction
      ? 'https://payment.momo.vn/v2/gateway/api/refund'
      : 'https://test-payment.momo.vn/v2/gateway/api/refund');
  const redirectUrl = required.redirectUrl!.trim();
  const ipnUrl = required.ipnUrl!.trim();

  try {
    new URL(apiUrl);
    new URL(refundApiUrl);
    new URL(redirectUrl);
    new URL(ipnUrl);
  } catch {
    throw new ServiceUnavailableException('URL cấu hình MoMo không hợp lệ.');
  }

  return {
    partnerCode: required.partnerCode!.trim(),
    accessKey: required.accessKey!.trim(),
    secretKey: required.secretKey!.trim(),
    storeId: process.env.MOMO_STORE_ID?.trim() || required.partnerCode!.trim(),
    storeName: process.env.MOMO_STORE_NAME?.trim() || 'CMID Stone & Interior',
    apiUrl,
    refundApiUrl,
    redirectUrl,
    ipnUrl,
  };
}

function appendOrderId(baseUrl: string, orderId: string) {
  const redirectUrl = new URL(baseUrl);
  redirectUrl.searchParams.set('momoOrderId', orderId);
  return redirectUrl.toString();
}

function createMomoCreateSignatureData(input: {
  accessKey: string;
  amount: number;
  extraData: string;
  ipnUrl: string;
  orderId: string;
  orderInfo: string;
  partnerCode: string;
  redirectUrl: string;
  requestId: string;
  requestType: string;
}) {
  return [
    `accessKey=${input.accessKey}`,
    `amount=${input.amount}`,
    `extraData=${input.extraData}`,
    `ipnUrl=${input.ipnUrl}`,
    `orderId=${input.orderId}`,
    `orderInfo=${input.orderInfo}`,
    `partnerCode=${input.partnerCode}`,
    `redirectUrl=${input.redirectUrl}`,
    `requestId=${input.requestId}`,
    `requestType=${input.requestType}`,
  ].join('&');
}

function createMomoSignature(secretKey: string, data: string) {
  return createHmac('sha256', secretKey).update(data).digest('hex');
}

function signaturesMatch(expected: string, received: string) {
  const expectedBuffer = Buffer.from(expected, 'utf8');
  const receivedBuffer = Buffer.from(received, 'utf8');
  return (
    expectedBuffer.length === receivedBuffer.length &&
    timingSafeEqual(expectedBuffer, receivedBuffer)
  );
}

async function postToMomo<T>(url: string, body: object): Promise<T> {
  const timeoutController = new AbortController();
  const timeout = setTimeout(() => timeoutController.abort(), 30_000);

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=UTF-8' },
      body: JSON.stringify(body),
      signal: timeoutController.signal,
    });

    if (!response.ok) {
      throw new Error(`MoMo returned HTTP ${response.status}`);
    }

    return (await response.json()) as T;
  } finally {
    clearTimeout(timeout);
  }
}

function createId(prefix: string) {
  return `${prefix}-${randomUUID().replace(/-/g, '')}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function requiredString(value: unknown, label: string, maxLength: number) {
  const normalized = toTrimmedString(value);
  if (!normalized || normalized.length > maxLength) {
    throw new BadRequestException(`${label} không hợp lệ.`);
  }
  return normalized;
}

function optionalString(value: unknown, maxLength: number) {
  const normalized = toTrimmedString(value);
  if (normalized && normalized.length > maxLength) {
    throw new BadRequestException('Ghi chú đơn hàng quá dài.');
  }
  return normalized;
}

function requiredEmail(value: unknown) {
  const email = requiredString(value, 'Email', 254).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(email)) {
    throw new BadRequestException('Email không hợp lệ.');
  }
  return email;
}

function toTrimmedString(value: unknown) {
  if (typeof value === 'string') return value.trim();
  if (
    typeof value === 'number' ||
    typeof value === 'boolean' ||
    typeof value === 'bigint'
  ) {
    return String(value).trim();
  }
  return '';
}

function toInteger(value: unknown) {
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isInteger(parsed) ? parsed : Number.NaN;
}

function numberOrString(value: unknown, label: string): number | string {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim()) return value.trim();
  throw new BadRequestException(`IPN MoMo có ${label} không hợp lệ.`);
}
