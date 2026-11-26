import { BadRequestException, Injectable } from '@nestjs/common';
import { AdminWorkspaceService } from '../admin-workspace/admin-workspace.service';
import type { AuthenticatedUser } from '../auth/auth.types';
import { PrismaService } from '../prisma/prisma.service';

type PromotionType = 'PERCENT' | 'FIXED' | 'GIFT';
type PromotionAudience =
  'NEW_CUSTOMERS' | 'ALL_CUSTOMERS' | 'SPECIFIC_CUSTOMERS';
type PromotionCustomer = Pick<AuthenticatedUser, 'id' | 'email'>;

type WorkspacePromotion = {
  code: string;
  name: string;
  type: PromotionType;
  value: number;
  minimumOrder: number;
  startAt: string;
  endAt: string;
  audience: PromotionAudience;
  specificCustomerEmail: string;
  status: string;
};

export type AppliedPromotion = {
  code: string;
  name: string;
  type: Exclude<PromotionType, 'GIFT'>;
  discount: number;
};

export type PromotionOption = {
  code: string;
  name: string;
  type: PromotionType;
  value: number;
  minimumOrder: number;
  startAt: string;
  endAt: string;
  isEligible: boolean;
  discount: number;
  message: string;
};

@Injectable()
export class PromotionsService {
  constructor(
    private readonly workspace: AdminWorkspaceService,
    private readonly prisma: PrismaService,
  ) {}

  async apply(
    code: string,
    subtotal: number,
    customer?: PromotionCustomer,
  ): Promise<AppliedPromotion> {
    const normalizedCode = code.trim().toLocaleUpperCase('en-US');
    const promotion = (await this.getPromotions()).find(
      (item) => item.code.toLocaleUpperCase('en-US') === normalizedCode,
    );

    if (!promotion) {
      throw new BadRequestException('Mã giảm giá không hợp lệ.');
    }

    const option = await this.toOption(promotion, subtotal, customer);
    if (!option.isEligible) throw new BadRequestException(option.message);
    if (promotion.type === 'GIFT') {
      throw new BadRequestException(option.message);
    }

    return {
      code: normalizedCode,
      name: promotion.name,
      type: promotion.type,
      discount: option.discount,
    };
  }

  async listOptions(
    subtotal: number,
    customer?: PromotionCustomer,
  ): Promise<PromotionOption[]> {
    const safeSubtotal = Math.max(0, Math.round(subtotal));
    return Promise.all(
      (await this.getPromotions()).map((promotion) =>
        this.toOption(promotion, safeSubtotal, customer),
      ),
    );
  }

  private async getPromotions(): Promise<WorkspacePromotion[]> {
    const state = await this.workspace.get();
    const gifts =
      this.isRecord(state.data) && Array.isArray(state.data.gifts)
        ? state.data.gifts
        : [];

    return gifts.flatMap((gift) => {
      const promotion = this.toPromotion(gift);
      return promotion ? [promotion] : [];
    });
  }

  private toPromotion(value: unknown): WorkspacePromotion | null {
    if (!this.isRecord(value)) return null;
    const type = value.type;
    const code = value.code;
    const name = value.name;
    const startAt =
      typeof value.startAt === 'string' ? value.startAt : '1970-01-01';
    const endAt =
      typeof value.endAt === 'string'
        ? value.endAt
        : typeof value.expiresAt === 'string'
          ? value.expiresAt
          : '';
    const status = value.status;
    const audience = this.toAudience(value.audience);
    const specificCustomerEmail =
      typeof value.specificCustomerEmail === 'string'
        ? value.specificCustomerEmail.trim()
        : '';
    const numericValue = Number(value.value);
    const minimumOrder = Number(value.minimumOrder);

    if (
      (type !== 'PERCENT' && type !== 'FIXED' && type !== 'GIFT') ||
      typeof code !== 'string' ||
      !code.trim() ||
      typeof name !== 'string' ||
      !endAt ||
      typeof status !== 'string' ||
      !Number.isFinite(numericValue) ||
      !Number.isFinite(minimumOrder)
    ) {
      return null;
    }

    return {
      code,
      name,
      type,
      value: numericValue,
      minimumOrder: Math.max(0, minimumOrder),
      startAt,
      endAt,
      audience,
      specificCustomerEmail,
      status,
    };
  }

  private isExpired(promotion: WorkspacePromotion) {
    const expiresAt = new Date(`${promotion.endAt}T23:59:59.999Z`);
    return (
      Number.isNaN(expiresAt.getTime()) || expiresAt.getTime() < Date.now()
    );
  }

  private hasNotStarted(promotion: WorkspacePromotion) {
    const startsAt = new Date(`${promotion.startAt}T00:00:00.000Z`);
    return Number.isNaN(startsAt.getTime()) || startsAt.getTime() > Date.now();
  }

  private async toOption(
    promotion: WorkspacePromotion,
    subtotal: number,
    customer?: PromotionCustomer,
  ): Promise<PromotionOption> {
    if (this.hasNotStarted(promotion)) {
      return this.unavailableOption(
        promotion,
        'Mã giảm giá chưa đến ngày bắt đầu.',
      );
    }

    if (this.isExpired(promotion)) {
      return this.unavailableOption(
        promotion,
        'Mã giảm giá đã hết hạn sử dụng.',
      );
    }

    if (promotion.status !== 'ACTIVE') {
      return this.unavailableOption(
        promotion,
        'Mã giảm giá hiện không khả dụng.',
      );
    }

    const audienceMessage = await this.getAudienceMessage(promotion, customer);
    if (audienceMessage) {
      return this.unavailableOption(promotion, audienceMessage);
    }

    if (promotion.type === 'GIFT') {
      return this.unavailableOption(
        promotion,
        'Mã quà tặng cần được xác nhận trực tiếp với CMID.',
      );
    }

    if (subtotal < promotion.minimumOrder) {
      return this.unavailableOption(
        promotion,
        `Cần đơn từ ${promotion.minimumOrder.toLocaleString('vi-VN')} đ để áp dụng.`,
      );
    }

    const discount =
      promotion.type === 'PERCENT'
        ? Math.round(
            subtotal * (Math.min(100, Math.max(0, promotion.value)) / 100),
          )
        : Math.min(subtotal, Math.max(0, Math.round(promotion.value)));

    return {
      code: promotion.code.toLocaleUpperCase('en-US'),
      name: promotion.name,
      type: promotion.type,
      value: promotion.value,
      minimumOrder: promotion.minimumOrder,
      startAt: promotion.startAt,
      endAt: promotion.endAt,
      isEligible: true,
      discount,
      message: 'Có thể áp dụng cho đơn hàng này.',
    };
  }

  private unavailableOption(
    promotion: WorkspacePromotion,
    message: string,
  ): PromotionOption {
    return {
      code: promotion.code.toLocaleUpperCase('en-US'),
      name: promotion.name,
      type: promotion.type,
      value: promotion.value,
      minimumOrder: promotion.minimumOrder,
      startAt: promotion.startAt,
      endAt: promotion.endAt,
      isEligible: false,
      discount: 0,
      message,
    };
  }

  private toAudience(value: unknown): PromotionAudience {
    return value === 'NEW_CUSTOMERS' ||
      value === 'SPECIFIC_CUSTOMERS' ||
      value === 'ALL_CUSTOMERS'
      ? value
      : 'ALL_CUSTOMERS';
  }

  private async getAudienceMessage(
    promotion: WorkspacePromotion,
    customer?: PromotionCustomer,
  ) {
    if (promotion.audience === 'ALL_CUSTOMERS') return null;

    if (!customer) {
      return 'Vui lòng đăng nhập để kiểm tra điều kiện ưu đãi.';
    }

    if (promotion.audience === 'SPECIFIC_CUSTOMERS') {
      const customerEmail = customer.email.trim().toLocaleLowerCase('en-US');
      const intendedEmail = promotion.specificCustomerEmail
        .trim()
        .toLocaleLowerCase('en-US');
      return intendedEmail && customerEmail === intendedEmail
        ? null
        : 'Mã giảm giá này chỉ áp dụng cho khách hàng được chọn.';
    }

    const completedOrderCount = await this.prisma.order.count({
      where: {
        OR: [
          { customerId: customer.id },
          {
            customerEmail: {
              equals: customer.email.trim().toLocaleLowerCase('en-US'),
              mode: 'insensitive',
            },
          },
        ],
      },
    });
    return completedOrderCount === 0
      ? null
      : 'Mã giảm giá này chỉ áp dụng cho khách hàng mới.';
  }

  private isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
  }
}
