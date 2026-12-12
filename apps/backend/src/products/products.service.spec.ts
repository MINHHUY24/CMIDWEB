import { expect } from '@jest/globals';
import { BadRequestException, ConflictException } from '@nestjs/common';
import {
  OrderStatus,
  Prisma,
  ProductStatus,
  SaleType,
} from '../generated/prisma/client';
import type { PrismaService } from '../prisma/prisma.service';
import type { SaveProductDto } from './dto/save-product.dto';
import { ProductsService } from './products.service';
import { assertAvailable } from '../warehouse/local-inventory';

type PrismaMock = {
  createdProductInputs: unknown[];
  category: { findUnique: jest.Mock };
  brand: { findUnique: jest.Mock };
  product3DModel: { findFirst: jest.Mock };
  orderItem: { findMany: jest.Mock; deleteMany: jest.Mock; groupBy: jest.Mock };
  warehouseReservation: { findMany: jest.Mock };
  showroom: { findMany: jest.Mock };
  $queryRaw: jest.Mock;
  $transaction: jest.Mock;
  product: {
    findMany: jest.Mock;
    findUnique: jest.Mock;
    create: jest.Mock;
    update: jest.Mock;
    delete: jest.Mock;
  };
};

function createPrismaMock(): PrismaMock {
  const createdProductInputs: unknown[] = [];

  const mock: PrismaMock = {
    createdProductInputs,
    warehouseReservation: { findMany: jest.fn().mockResolvedValue([]) },
    showroom: { findMany: jest.fn().mockResolvedValue([]) },
    category: { findUnique: jest.fn() },
    brand: { findUnique: jest.fn() },
    product3DModel: { findFirst: jest.fn().mockResolvedValue(null) },
    orderItem: {
      findMany: jest.fn().mockResolvedValue([]),
      deleteMany: jest.fn(),
      groupBy: jest.fn().mockResolvedValue([]),
    },
    $queryRaw: jest.fn().mockResolvedValue([]),
    $transaction: jest.fn(
      (operation: unknown[] | ((tx: PrismaMock) => unknown)) =>
        typeof operation === 'function'
          ? operation(mock)
          : Promise.all(operation),
    ),
    product: {
      findMany: jest.fn(),
      findUnique: jest.fn(),
      create: jest.fn((input: unknown) => {
        createdProductInputs.push(input);
        return { id: 5, ...(input as { data: object }).data };
      }),
      update: jest.fn().mockResolvedValue({ id: 5, stock: null }),
      delete: jest.fn(),
    },
  };
  return mock;
}

function productInput(overrides: Partial<SaveProductDto> = {}): SaveProductDto {
  return {
    sku: 'SOFA-TEST',
    name: 'Sofa thử nghiệm',
    slug: 'sofa-thu-nghiem',
    saleType: SaleType.DIRECT_ORDER,
    status: ProductStatus.ACTIVE,
    images: [],
    models3D: [],
    ...overrides,
  };
}

describe('ProductsService relation references', () => {
  it('validates comparison identifiers, filters unavailable rows, and retains requested order', async () => {
    const prisma = createPrismaMock();
    prisma.product.findMany.mockResolvedValue([
      { id: 2, categoryId: 7, saleType: SaleType.REQUEST_QUOTE, price: '123' },
      { id: 1, categoryId: 7, saleType: SaleType.DIRECT_ORDER, price: '10' },
    ]);
    const service = new ProductsService(prisma as unknown as PrismaService);
    await expect(service.findComparison('1,2,3')).resolves.toEqual({
      products: [
        { id: 1, categoryId: 7, saleType: SaleType.DIRECT_ORDER, price: '10' },
        { id: 2, categoryId: 7, saleType: SaleType.REQUEST_QUOTE, price: null },
      ],
      removedIds: [3],
    });
    const calls = prisma.product.findMany.mock.calls as unknown[][];
    const query = calls[0][0] as { where: Record<string, unknown> };
    expect(query.where).toEqual(
      expect.objectContaining({
        status: { in: [ProductStatus.ACTIVE, ProductStatus.OUT_OF_STOCK] },
        isComparable: true,
      }),
    );
    await expect(service.findComparison('1,1')).rejects.toThrow(
      BadRequestException,
    );
    await expect(service.findComparison('1,2,3,4')).rejects.toThrow(
      BadRequestException,
    );
    await expect(service.findComparison('1,abc')).rejects.toThrow(
      BadRequestException,
    );
  });

  it('compares eligible products from different categories', async () => {
    const prisma = createPrismaMock();
    prisma.product.findMany.mockResolvedValue([
      { id: 1, categoryId: 7, saleType: SaleType.DIRECT_ORDER, price: '10' },
      { id: 2, categoryId: 8, saleType: SaleType.DIRECT_ORDER, price: '20' },
    ]);
    const service = new ProductsService(prisma as unknown as PrismaService);
    await expect(service.findComparison('1,2')).resolves.toEqual({
      products: [
        { id: 1, categoryId: 7, saleType: SaleType.DIRECT_ORDER, price: '10' },
        { id: 2, categoryId: 8, saleType: SaleType.DIRECT_ORDER, price: '20' },
      ],
      removedIds: [],
    });
  });

  it('rejects incomplete calculator configuration and a mismatched sales unit', async () => {
    const prisma = createPrismaMock();
    const service = new ProductsService(prisma as unknown as PrismaService);
    await expect(
      service.save(
        productInput({ unit: 'thùng', materialCalculatorEnabled: true }),
      ),
    ).rejects.toThrow(BadRequestException);
    await expect(
      service.save(
        productInput({
          unit: 'viên',
          materialCalculatorEnabled: true,
          materialCalculatorConfig: {
            method: 'AREA',
            unit: 'thùng',
            coveragePerUnit: 1.44,
            wastePercent: 10,
          },
        }),
      ),
    ).rejects.toThrow(BadRequestException);
    await expect(
      service.save(
        productInput({
          unit: 'thùng',
          materialCalculatorEnabled: true,
          materialCalculatorConfig: {
            method: 'PAINT',
            unit: 'thùng',
            coveragePerUnit: 10,
            wastePercent: 5,
            coats: 1.5,
          },
        }),
      ),
    ).rejects.toThrow(BadRequestException);
  });
  it('keeps model records out of the public catalogue response while preserving the 3D flag', async () => {
    const prisma = createPrismaMock();
    prisma.product.findMany.mockResolvedValue([
      { id: 5, name: 'Sofa thử nghiệm', _count: { models3D: 1 } },
      { id: 6, name: 'Bàn thử nghiệm', _count: { models3D: 0 } },
    ]);
    const service = new ProductsService(prisma as unknown as PrismaService);

    await expect(service.findAll()).resolves.toEqual([
      {
        id: 5,
        name: 'Sofa thử nghiệm',
        models3D: [],
        has3DModel: true,
        stock: null,
        reservedStock: 0,
        availableStock: 0,
        physicalAvailableStock: 0,
        stockAvailabilityReason: null,
      },
      {
        id: 6,
        name: 'Bàn thử nghiệm',
        models3D: [],
        has3DModel: false,
        stock: null,
        reservedStock: 0,
        availableStock: 0,
        physicalAvailableStock: 0,
        stockAvailabilityReason: null,
      },
    ]);
    expect(prisma.product.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          status: { not: ProductStatus.DRAFT },
        }),
        include: expect.objectContaining({
          _count: { select: { models3D: true } },
          images: expect.objectContaining({ take: 1 }),
        }),
      }),
    );
  });

  it('omits the seven deployment test SKUs from the full public catalogue', async () => {
    const prisma = createPrismaMock();
    prisma.product.findMany.mockResolvedValue([]);
    const service = new ProductsService(prisma as unknown as PrismaService);

    await service.findAll({ includeModels: true });

    const sku = {
      notIn: [
        'CMID-QA-DEPLOY-MX0IU2SG-expiry',
        'CMID-QA-DEPLOY-MX0IU2SG-last',
        'CMID-QA-DEPLOY-MX0IU2SG-zero',
        'CMID-QA-DEPLOY-MX0IU2SG-retry',
        'CMID-QA-DEPLOY-MX0IU2SG-mixed',
        'CMID-QA-DEPLOY-MX0IU2SG-edit',
        'CMID-QA-DEPLOY-MX0IU2SG-quote',
      ],
    };
    expect(prisma.product.findMany).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        where: { sku, status: { not: ProductStatus.DRAFT } },
      }),
    );
  });

  it('loads the full admin catalogue and store availability in one snapshot', async () => {
    const prisma = createPrismaMock();
    const createdAt = '2026-12-01T09:00:01.234';
    const utc = new Date('2026-12-01T09:00:01.234Z');
    prisma.$queryRaw.mockResolvedValue([
      {
        id: 5,
        status: ProductStatus.DRAFT,
        category: null,
        brand: null,
        images: [
          { id: 9, createdAt },
          { id: 10, createdAt },
        ],
        models3D: [{ id: 11, createdAt, updatedAt: createdAt }],
        stock: new Prisma.Decimal('5.25'),
        stockByStore: [{ storeId: 'test', quantity: 5.25 }],
      },
    ]);
    prisma.showroom.findMany.mockResolvedValue([{ id: 'test' }]);
    prisma.orderItem.groupBy.mockResolvedValue([
      { productId: 5, _sum: { quantity: new Prisma.Decimal('1.10') } },
    ]);
    prisma.warehouseReservation.findMany.mockResolvedValue([
      {
        requestPayload: {
          cmidAllocationV1: [{ productId: 5, storeId: 'test', quantity: 1.1 }],
        },
        order: {
          items: [{ productId: 5, quantity: new Prisma.Decimal('1.1') }],
        },
      },
    ]);
    const service = new ProductsService(prisma as unknown as PrismaService);

    await expect(service.findAllForAdmin()).resolves.toEqual([
      {
        id: 5,
        status: ProductStatus.DRAFT,
        category: null,
        brand: null,
        images: [
          { id: 9, createdAt: utc },
          { id: 10, createdAt: utc },
        ],
        models3D: [{ id: 11, createdAt: utc, updatedAt: utc }],
        stock: 5.25,
        stockByStore: [{ storeId: 'test', quantity: 5.25 }],
        reservedStock: 1.1,
        availableStock: 4.15,
        physicalAvailableStock: 4.15,
        stockAvailabilityReason: null,
      },
    ]);
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
    const rawCalls = prisma.$queryRaw.mock.calls as unknown[][];
    const [, excludedValue] = rawCalls[0];
    const excludedSkus = excludedValue as { values: string[] };
    expect(prisma.$transaction).toHaveBeenCalledWith(expect.any(Function), {
      isolationLevel: 'RepeatableRead',
    });
    expect(excludedSkus.values).toEqual([
      'CMID-QA-DEPLOY-MX0IU2SG-expiry',
      'CMID-QA-DEPLOY-MX0IU2SG-last',
      'CMID-QA-DEPLOY-MX0IU2SG-zero',
      'CMID-QA-DEPLOY-MX0IU2SG-retry',
      'CMID-QA-DEPLOY-MX0IU2SG-mixed',
      'CMID-QA-DEPLOY-MX0IU2SG-edit',
      'CMID-QA-DEPLOY-MX0IU2SG-quote',
    ]);
  });

  it('loads a product with its model only when its detail is requested', async () => {
    const prisma = createPrismaMock();
    prisma.product.findUnique.mockResolvedValue({
      id: 5,
      models3D: [{ modelUrl: '/models/sofa.glb' }],
    });
    const service = new ProductsService(prisma as unknown as PrismaService);

    await expect(service.findOne(5)).resolves.toEqual({
      id: 5,
      models3D: [{ modelUrl: '/models/sofa.glb' }],
      stock: null,
      reservedStock: 0,
      availableStock: 0,
      physicalAvailableStock: 0,
      stockAvailabilityReason: null,
    });
    expect(prisma.product.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: 5,
          AND: expect.objectContaining({
            status: { not: ProductStatus.DRAFT },
          }),
        },
        include: expect.objectContaining({ models3D: true }),
      }),
    );
  });

  it('resolves category and brand slugs to their real database IDs', async () => {
    const prisma = createPrismaMock();
    prisma.category.findUnique.mockResolvedValue({ id: 5 });
    prisma.brand.findUnique.mockResolvedValue({ id: 3 });
    const service = new ProductsService(prisma as unknown as PrismaService);

    await service.save(
      productInput({
        categoryId: 8,
        categorySlug: 'noi-that-phong-khach',
        brandId: 1,
        brandSlug: 'toto',
      }),
    );

    expect(prisma.category.findUnique).toHaveBeenCalledWith({
      where: { slug: 'noi-that-phong-khach' },
      select: { id: true },
    });
    expect(prisma.brand.findUnique).toHaveBeenCalledWith({
      where: { slug: 'toto' },
      select: { id: true },
    });
    const createInput = prisma.createdProductInputs[0] as {
      data: { categoryId: number | null; brandId: number | null };
    };
    expect(createInput.data.categoryId).toBe(5);
    expect(createInput.data.brandId).toBe(3);
  });

  it('keeps accepting numeric IDs for older API clients', async () => {
    const prisma = createPrismaMock();
    prisma.category.findUnique.mockResolvedValue({ id: 5 });
    prisma.brand.findUnique.mockResolvedValue(null);
    const service = new ProductsService(prisma as unknown as PrismaService);

    await service.save(productInput({ categoryId: 5 }));

    expect(prisma.category.findUnique).toHaveBeenCalledWith({
      where: { id: 5 },
      select: { id: true },
    });
    const createInput = prisma.createdProductInputs[0] as {
      data: { categoryId: number | null; brandId: number | null };
    };
    expect(createInput.data.categoryId).toBe(5);
    expect(createInput.data.brandId).toBeNull();
  });

  it('stores stock quantities for each selected store and derives the total', async () => {
    const prisma = createPrismaMock();
    prisma.category.findUnique.mockResolvedValue(null);
    prisma.brand.findUnique.mockResolvedValue(null);
    const service = new ProductsService(prisma as unknown as PrismaService);

    await service.save(
      productInput({
        stockByStore: [
          { storeId: 'showroom-quan-1', quantity: 10 },
          { storeId: 'showroom-quan-2', quantity: 5 },
        ],
      }),
    );

    const createInput = prisma.createdProductInputs[0] as {
      data: { stock: number | null; stockByStore: unknown };
    };
    expect(createInput.data.stock).toBe(15);
    expect(createInput.data.stockByStore).toEqual([
      { storeId: 'showroom-quan-1', quantity: 10 },
      { storeId: 'showroom-quan-2', quantity: 5 },
    ]);
  });

  it('rejects a stock change below the quantity already held', async () => {
    const prisma = createPrismaMock();
    prisma.product.findUnique.mockResolvedValue({ id: 5, stock: 6 });
    prisma.product.update.mockResolvedValue({ id: 5, name: 'Sofa', stock: 1 });
    prisma.orderItem.groupBy.mockResolvedValue([
      { productId: 5, _sum: { quantity: new Prisma.Decimal(5) } },
    ]);
    const service = new ProductsService(prisma as unknown as PrismaService);

    await expect(
      service.save(
        productInput({
          id: 5,
          stockByStore: [{ storeId: 'showroom-quan-1', quantity: 1 }],
        }),
      ),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(prisma.product.update).not.toHaveBeenCalled();
    await expect(
      assertAvailable(
        prisma as never,
        [{ id: 5, name: 'Sofa', stock: 1 }],
        new Map([[5, new Prisma.Decimal(1)]]),
      ),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('rejects a slug that is not present in the server catalogue', async () => {
    const prisma = createPrismaMock();
    prisma.category.findUnique.mockResolvedValue(null);
    prisma.brand.findUnique.mockResolvedValue(null);
    const service = new ProductsService(prisma as unknown as PrismaService);

    await expect(
      service.save(productInput({ categorySlug: 'khong-ton-tai' })),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.product.create).not.toHaveBeenCalled();
  });

  it('deletes an existing product by its database ID', async () => {
    const prisma = createPrismaMock();
    prisma.product.findUnique.mockResolvedValue({ id: 5 });
    const service = new ProductsService(prisma as unknown as PrismaService);

    await service.remove(5);

    expect(prisma.product.delete).toHaveBeenCalledWith({ where: { id: 5 } });
  });

  it('deletes a product and items from its cancelled or returned orders', async () => {
    const prisma = createPrismaMock();
    prisma.product.findUnique.mockResolvedValue({ id: 5 });
    prisma.orderItem.findMany.mockResolvedValue([
      { order: { status: OrderStatus.CANCELLED } },
      { order: { status: OrderStatus.RETURNED } },
    ]);
    const service = new ProductsService(prisma as unknown as PrismaService);

    await service.remove(5);

    expect(prisma.orderItem.deleteMany).toHaveBeenCalledWith({
      where: { productId: 5 },
    });
    expect(prisma.product.delete).toHaveBeenCalledWith({ where: { id: 5 } });
  });

  it('rejects deleting a product used by an order that is not cancelled', async () => {
    const prisma = createPrismaMock();
    prisma.product.findUnique.mockResolvedValue({ id: 5 });
    prisma.orderItem.findMany.mockResolvedValue([
      { order: { status: OrderStatus.PROCESSING } },
    ]);
    const service = new ProductsService(prisma as unknown as PrismaService);

    await expect(service.remove(5)).rejects.toBeInstanceOf(ConflictException);
    await expect(service.remove(5)).rejects.toThrow(
      'Không thể xóa sản phẩm vì vẫn còn đơn hàng chưa kết thúc dùng sản phẩm này.',
    );
    expect(prisma.product.delete).not.toHaveBeenCalled();
  });

  it('translates a concurrent order foreign-key violation into a conflict', async () => {
    const prisma = createPrismaMock();
    prisma.product.findUnique.mockResolvedValue({ id: 5 });
    prisma.product.delete.mockRejectedValue({ code: 'P2003' });
    const service = new ProductsService(prisma as unknown as PrismaService);

    await expect(service.remove(5)).rejects.toThrow(
      'Không thể xóa sản phẩm vì vừa có đơn hàng mới dùng sản phẩm này.',
    );
  });

  it('rejects a legacy timestamp ID before querying PostgreSQL', async () => {
    const prisma = createPrismaMock();
    const service = new ProductsService(prisma as unknown as PrismaService);

    await expect(service.remove(1_757_000_000_000)).rejects.toThrow(
      'Mã sản phẩm không hợp lệ.',
    );
    expect(prisma.product.findUnique).not.toHaveBeenCalled();
    expect(prisma.product.delete).not.toHaveBeenCalled();
  });

  it('rejects a model URL that is already owned by another product', async () => {
    const prisma = createPrismaMock();
    prisma.product3DModel.findFirst.mockResolvedValue({ productId: 8 });
    const service = new ProductsService(prisma as unknown as PrismaService);

    await expect(
      service.save(
        productInput({
          id: 5,
          models3D: [
            {
              modelUrl: '/models/generated/shared.glb',
              mobileReady: false,
              isActive: true,
            },
          ],
        }),
      ),
    ).rejects.toThrow('Mô hình 3D này đã thuộc về một sản phẩm khác.');
    expect(prisma.product.create).not.toHaveBeenCalled();
    expect(prisma.product.update).not.toHaveBeenCalled();
  });

  it('allows a product to keep its own existing model URL', async () => {
    const prisma = createPrismaMock();
    prisma.product3DModel.findFirst.mockResolvedValue({ productId: 5 });
    prisma.product.findUnique.mockResolvedValue({ id: 5 });
    prisma.product.update.mockResolvedValue({ id: 5 });
    const service = new ProductsService(prisma as unknown as PrismaService);

    await service.save(
      productInput({
        id: 5,
        models3D: [
          {
            modelUrl: '/models/generated/owned.glb',
            mobileReady: false,
            isActive: true,
          },
        ],
      }),
    );

    expect(prisma.product.update).toHaveBeenCalled();
  });
});
