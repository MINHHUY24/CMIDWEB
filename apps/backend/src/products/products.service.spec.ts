import { expect } from '@jest/globals';
import { BadRequestException, ConflictException } from '@nestjs/common';
import {
  OrderStatus,
  ProductStatus,
  SaleType,
} from '../generated/prisma/client';
import type { PrismaService } from '../prisma/prisma.service';
import type { SaveProductDto } from './dto/save-product.dto';
import { ProductsService } from './products.service';

type PrismaMock = {
  createdProductInputs: unknown[];
  category: { findUnique: jest.Mock };
  brand: { findUnique: jest.Mock };
  product3DModel: { findFirst: jest.Mock };
  orderItem: { findMany: jest.Mock; deleteMany: jest.Mock };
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

  return {
    createdProductInputs,
    category: { findUnique: jest.fn() },
    brand: { findUnique: jest.fn() },
    product3DModel: { findFirst: jest.fn().mockResolvedValue(null) },
    orderItem: {
      findMany: jest.fn().mockResolvedValue([]),
      deleteMany: jest.fn(),
    },
    $transaction: jest
      .fn()
      .mockImplementation((operations: unknown[]) => Promise.all(operations)),
    product: {
      findMany: jest.fn(),
      findUnique: jest.fn(),
      create: jest.fn((input: unknown) => {
        createdProductInputs.push(input);
        return input;
      }),
      update: jest.fn(),
      delete: jest.fn(),
    },
  };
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
  it('keeps model records out of the public catalogue response while preserving the 3D flag', async () => {
    const prisma = createPrismaMock();
    prisma.product.findMany.mockResolvedValue([
      { id: 5, name: 'Sofa thử nghiệm', _count: { models3D: 1 } },
      { id: 6, name: 'Bàn thử nghiệm', _count: { models3D: 0 } },
    ]);
    const service = new ProductsService(prisma as unknown as PrismaService);

    await expect(service.findAll()).resolves.toEqual([
      { id: 5, name: 'Sofa thử nghiệm', models3D: [], has3DModel: true },
      { id: 6, name: 'Bàn thử nghiệm', models3D: [], has3DModel: false },
    ]);
    expect(prisma.product.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        include: expect.objectContaining({
          _count: { select: { models3D: true } },
          images: expect.objectContaining({ take: 1 }),
        }),
      }),
    );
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
    });
    expect(prisma.product.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 5 },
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
