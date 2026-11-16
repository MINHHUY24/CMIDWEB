import type { AdminWorkspaceService } from '../admin-workspace/admin-workspace.service';
import type { PrismaService } from '../prisma/prisma.service';
import { PromotionsService } from './promotions.service';

const activePercentPromotion = {
  code: 'CMIDNEW',
  name: 'Ưu đãi thành viên mới',
  type: 'PERCENT',
  value: 5,
  minimumOrder: 3_000_000,
  expiresAt: '2099-12-31',
  status: 'ACTIVE',
};

function createService(gifts: unknown[]) {
  const workspace = {
    get: jest.fn().mockResolvedValue({ data: { gifts }, updatedAt: null }),
  };
  const prisma = {
    order: { count: jest.fn().mockResolvedValue(0) },
  };

  return {
    service: new PromotionsService(
      workspace as unknown as AdminWorkspaceService,
      prisma as unknown as PrismaService,
    ),
    prisma,
  };
}

describe('PromotionsService', () => {
  it('marks a member offer as selectable only when the cart meets its condition', async () => {
    const { service } = createService([activePercentPromotion]);

    const [unavailable] = await service.listOptions(2_500_000);
    const [available] = await service.listOptions(3_000_000);

    expect(unavailable).toMatchObject({
      code: 'CMIDNEW',
      isEligible: false,
      discount: 0,
      message: 'Cần đơn từ 3.000.000 đ để áp dụng.',
    });
    expect(available).toMatchObject({
      code: 'CMIDNEW',
      isEligible: true,
      discount: 150_000,
    });
  });

  it('reports an expired promotion explicitly', async () => {
    const { service } = createService([
      { ...activePercentPromotion, expiresAt: '2000-01-01' },
    ]);

    await expect(service.apply('CMIDNEW', 3_000_000)).rejects.toThrow(
      'Mã giảm giá đã hết hạn sử dụng.',
    );
  });

  it('enforces the selected customer and new-customer audiences', async () => {
    const { service, prisma } = createService([
      {
        ...activePercentPromotion,
        startAt: '2026-01-01',
        endAt: '2099-12-31',
        audience: 'SPECIFIC_CUSTOMERS',
        specificCustomerEmail: 'member@cmid.vn',
      },
      {
        ...activePercentPromotion,
        code: 'CMIDFIRST',
        startAt: '2026-01-01',
        endAt: '2099-12-31',
        audience: 'NEW_CUSTOMERS',
      },
    ]);

    const [specificCustomerOnly] = await service.listOptions(3_000_000, {
      id: 12,
      email: 'other@cmid.vn',
    });
    expect(specificCustomerOnly.message).toBe(
      'Mã giảm giá này chỉ áp dụng cho khách hàng được chọn.',
    );

    prisma.order.count.mockResolvedValueOnce(1);
    const [, notNewCustomer] = await service.listOptions(3_000_000, {
      id: 12,
      email: 'member@cmid.vn',
    });
    expect(notNewCustomer.message).toBe(
      'Mã giảm giá này chỉ áp dụng cho khách hàng mới.',
    );
  });
});
