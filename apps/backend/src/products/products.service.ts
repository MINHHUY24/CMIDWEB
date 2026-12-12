import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  OrderStatus,
  Prisma,
  ProductStatus,
  SaleType,
} from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { readAdminProductCatalog } from './admin-product-catalog';
import { SaveProductDto } from './dto/save-product.dto';
import {
  heldByProduct,
  lockProducts,
  withStockAvailability,
} from '../warehouse/local-inventory';
import { activeAllocations } from '../warehouse/store-allocation';

const productRemovalOrderStatuses = new Set<OrderStatus>([
  OrderStatus.CANCELLED,
  OrderStatus.RETURNED,
]);
// These deployment test products may still be referenced by order and quote history.
const deploymentTestSkus = [
  'expiry',
  'last',
  'zero',
  'retry',
  'mixed',
  'edit',
  'quote',
].map((suffix) => `CMID-QA-DEPLOY-MX0IU2SG-${suffix}`);
const catalogProductFilter = { sku: { notIn: deploymentTestSkus } };
const publicProductFilter = {
  ...catalogProductFilter,
  status: { not: ProductStatus.DRAFT },
};

@Injectable()
export class ProductsService {
  constructor(private readonly prisma: PrismaService) {}

  findAllForAdmin() {
    return this.prisma.$transaction(
      (tx) => readAdminProductCatalog(tx, deploymentTestSkus),
      { isolationLevel: 'RepeatableRead' },
    );
  }

  async findComparison(rawIds?: string) {
    const parts = rawIds?.split(',') ?? [];
    if (
      !parts.length ||
      parts.length > 3 ||
      parts.some((part) => !/^[1-9]\d{0,9}$/.test(part))
    ) {
      throw new BadRequestException('Chọn từ một đến ba sản phẩm hợp lệ.');
    }
    const ids = parts.map(Number);
    if (
      new Set(ids).size !== ids.length ||
      ids.some((id) => id > 2_147_483_647)
    ) {
      throw new BadRequestException('Danh sách sản phẩm không hợp lệ.');
    }
    const found = await this.prisma.product.findMany({
      where: {
        id: { in: ids },
        sku: { notIn: deploymentTestSkus },
        status: { in: [ProductStatus.ACTIVE, ProductStatus.OUT_OF_STOCK] },
        isComparable: true,
        categoryId: { not: null },
      },
      select: {
        id: true,
        sku: true,
        name: true,
        slug: true,
        price: true,
        unit: true,
        saleType: true,
        status: true,
        technicalSpecifications: true,
        categoryId: true,
        category: { select: { id: true, name: true, slug: true } },
        brand: { select: { name: true } },
        images: {
          select: { imageUrl: true, altText: true },
          orderBy: [{ isPrimary: 'desc' }, { sortOrder: 'asc' }],
          take: 1,
        },
      },
    });
    const byId = new Map(found.map((product) => [product.id, product]));
    const products = ids.flatMap((id) => (byId.get(id) ? [byId.get(id)!] : []));
    return {
      products: products.map((product) => ({
        ...product,
        price:
          product.saleType === SaleType.REQUEST_QUOTE ? null : product.price,
      })),
      removedIds: ids.filter((id) => !byId.has(id)),
    };
  }

  async findAll({ includeModels = false }: { includeModels?: boolean } = {}) {
    const where = publicProductFilter;
    return this.prisma.$transaction(
      async (tx) => {
        if (includeModels) {
          return withStockAvailability(
            tx,
            await tx.product.findMany({
              where,
              include: productRelations,
              orderBy: {
                createdAt: 'desc',
              },
            }),
          );
        }

        const products = await tx.product.findMany({
          where,
          include: {
            category: true,
            brand: true,
            // Product cards render a single cover image. The rest of the gallery
            // belongs to the detail response, where it is requested on demand.
            images: {
              orderBy: [{ isPrimary: 'desc' }, { sortOrder: 'asc' }],
              take: 1,
            },
            _count: {
              select: {
                models3D: true,
              },
            },
          },
          orderBy: {
            createdAt: 'desc',
          },
        });

        return withStockAvailability(
          tx,
          products.map(({ _count, ...product }) => ({
            ...product,
            // Keep the existing response shape stable for shared cart and card
            // components. `has3DModel` tells the catalogue whether to show a 3D
            // badge without serializing the model records themselves.
            models3D: [],
            has3DModel: _count.models3D > 0,
          })),
        );
      },
      { isolationLevel: 'RepeatableRead' },
    );
  }

  async findOne(id: number) {
    return this.prisma.$transaction(
      async (tx) => {
        const product = await tx.product.findUnique({
          where: { id, AND: publicProductFilter },
          include: productRelations,
        });

        if (!product) throw new NotFoundException('Không tìm thấy sản phẩm.');

        const [withAvailability] = await withStockAvailability(tx, [product]);
        return withAvailability;
      },
      { isolationLevel: 'RepeatableRead' },
    );
  }

  async save(input: SaveProductDto) {
    const existingPlanning = input.id
      ? await this.prisma.product.findUnique({
          where: { id: input.id },
          select: {
            materialCalculatorEnabled: true,
            materialCalculatorConfig: true,
          },
        })
      : null;
    if (
      input.materialCalculatorEnabled ??
      existingPlanning?.materialCalculatorEnabled
    ) {
      validateMaterialCalculatorConfig(
        input.materialCalculatorConfig === undefined
          ? existingPlanning?.materialCalculatorConfig
          : input.materialCalculatorConfig,
        input.unit,
      );
    }
    const references = await this.resolveReferences(input);
    await this.assertModelOwnership(input);
    const stockByStore = input.stockByStore?.map((storeStock) => ({
      storeId: storeStock.storeId.trim(),
      quantity: storeStock.quantity,
    }));
    if (stockByStore?.some((storeStock) => !storeStock.storeId)) {
      throw new BadRequestException('Cửa hàng có tồn kho không hợp lệ.');
    }
    if (
      stockByStore &&
      new Set(stockByStore.map((storeStock) => storeStock.storeId)).size !==
        stockByStore.length
    ) {
      throw new BadRequestException(
        'Mỗi cửa hàng chỉ được khai báo tồn kho một lần.',
      );
    }
    const totalStock = stockByStore?.length
      ? stockByStore.reduce(
          (total, item) => total.plus(item.quantity),
          new Prisma.Decimal(0),
        )
      : undefined;
    if (totalStock?.gt(2_147_483_647)) {
      throw new BadRequestException('Tổng tồn kho vượt quá giới hạn cho phép.');
    }

    const data = {
      sku: input.sku.trim(),
      name: input.name.trim(),
      nameEn: cleanText(input.nameEn),
      slug: input.slug.trim(),
      description: cleanText(input.description),
      descriptionEn: cleanText(input.descriptionEn),
      descriptionHighlights: toJson(input.descriptionHighlights),
      technicalSpecifications: toJson(input.technicalSpecifications),
      usageGuide: cleanText(input.usageGuide),
      usageGuidePoints: toJson(input.usageGuidePoints),
      salesPolicy: cleanText(input.salesPolicy),
      salesPolicyPoints: toJson(input.salesPolicyPoints),
      price: cleanText(input.price),
      unit: cleanText(input.unit),
      saleType: input.saleType,
      status: input.status,
      stock: totalStock?.toNumber() ?? input.stock,
      stockByStore: toJson(stockByStore),
      isFeatured: input.isFeatured ?? false,
      ...(typeof input.isComparable === 'boolean'
        ? { isComparable: input.isComparable }
        : {}),
      ...(typeof input.materialCalculatorEnabled === 'boolean'
        ? { materialCalculatorEnabled: input.materialCalculatorEnabled }
        : {}),
      ...(input.materialCalculatorConfig !== undefined
        ? {
            materialCalculatorConfig:
              input.materialCalculatorConfig === null
                ? Prisma.DbNull
                : toJson(input.materialCalculatorConfig),
          }
        : {}),
      materialIds: toJson(input.materialIds),
      supplierId: cleanText(input.supplierId),
      categoryId: references.categoryId,
      brandId: references.brandId,
    };
    const images = input.images.map((image) => ({
      imageUrl: image.imageUrl,
      altText: cleanText(image.altText),
      isPrimary: image.isPrimary,
      sortOrder: image.sortOrder,
      view: cleanText(image.view),
    }));
    const models3D = input.models3D.map((model) => ({
      modelUrl: model.modelUrl,
      posterUrl: cleanText(model.posterUrl),
      format: cleanText(model.format),
      version: cleanText(model.version),
      lodLevel: cleanText(model.lodLevel),
      mobileReady: model.mobileReady,
      isActive: model.isActive,
    }));

    if (input.id) {
      const id = input.id;
      const updated = await this.prisma.$transaction(async (tx) => {
        await lockProducts(tx, [id]);
        const existing = await tx.product.findUnique({
          where: { id },
          select: { id: true, stock: true, stockByStore: true },
        });

        if (existing) {
          if (
            stockByStore === undefined &&
            data.stock !== undefined &&
            Array.isArray(existing.stockByStore) &&
            existing.stockByStore.length > 0 &&
            !new Prisma.Decimal(data.stock ?? 0).equals(existing.stock ?? 0)
          ) {
            throw new ConflictException(
              'Sản phẩm có tồn theo cửa hàng; hãy cập nhật số lượng theo từng cửa hàng.',
            );
          }
          if (
            stockByStore &&
            !sameStoreStocks(stockByStore, existing.stockByStore)
          ) {
            const held = await activeAllocations(tx, [id]);
            for (const item of held) {
              const desired = stockByStore.find(
                (store) => store.storeId === item.storeId,
              );
              const total = held
                .filter((a) => a.storeId === item.storeId)
                .reduce(
                  (sum, a) => sum.plus(a.quantity),
                  new Prisma.Decimal(0),
                );
              if (!desired || new Prisma.Decimal(desired.quantity).lt(total))
                throw new ConflictException(
                  'Tồn của cửa hàng không được thấp hơn số đang giữ.',
                );
            }
          }
          if (data.stock !== undefined) {
            const nextStock = new Prisma.Decimal(data.stock ?? 0);
            const existingStock = new Prisma.Decimal(existing.stock ?? 0);
            if (!nextStock.equals(existingStock)) {
              const reserved =
                (await heldByProduct(tx, [id])).get(id) ??
                new Prisma.Decimal(0);
              if (nextStock.lt(reserved)) {
                throw new ConflictException(
                  'Tồn kho không được thấp hơn số lượng đang giữ. Hãy đối soát đơn hàng trước.',
                );
              }
            }
          }
          const saved = await tx.product.update({
            where: { id: existing.id },
            data: {
              ...data,
              images: { deleteMany: {}, create: images },
              models3D: { deleteMany: {}, create: models3D },
            },
            include: productRelations,
          });
          return (await withStockAvailability(tx, [saved]))[0];
        }
        return null;
      });
      if (updated) return updated;
    }

    return this.prisma.$transaction(async (tx) => {
      const saved = await tx.product.create({
        data: {
          ...data,
          images: { create: images },
          models3D: { create: models3D },
        },
        include: productRelations,
      });
      return (await withStockAvailability(tx, [saved]))[0];
    });
  }

  async remove(id: number) {
    if (!Number.isInteger(id) || id < 1 || id > 2_147_483_647) {
      throw new BadRequestException('Mã sản phẩm không hợp lệ.');
    }

    try {
      await this.prisma.$transaction(async (tx) => {
        await lockProducts(tx, [id]);
        const existing = await tx.product.findUnique({
          where: { id },
          select: { id: true },
        });
        if (!existing) throw new NotFoundException('Không tìm thấy sản phẩm.');
        const orderItems = await tx.orderItem.findMany({
          where: { productId: id },
          select: { order: { select: { status: true } } },
        });
        if (
          orderItems.some(
            (item) => !productRemovalOrderStatuses.has(item.order.status),
          )
        ) {
          throw new ConflictException(
            'Không thể xóa sản phẩm vì vẫn còn đơn hàng chưa kết thúc dùng sản phẩm này.',
          );
        }
        await tx.orderItem.deleteMany({ where: { productId: id } });
        await tx.product.delete({ where: { id } });
      });
    } catch (error) {
      if (isProductOrderItemConstraintError(error)) {
        throw new ConflictException(
          'Không thể xóa sản phẩm vì vừa có đơn hàng mới dùng sản phẩm này.',
        );
      }

      throw error;
    }
  }

  private async resolveReferences(input: SaveProductDto) {
    const categorySlug = cleanText(input.categorySlug);
    const brandSlug = cleanText(input.brandSlug);
    const hasCategoryReference = Boolean(categorySlug || input.categoryId);
    const hasBrandReference = Boolean(brandSlug || input.brandId);

    const [category, brand] = await Promise.all([
      categorySlug
        ? this.prisma.category.findUnique({
            where: { slug: categorySlug },
            select: { id: true },
          })
        : input.categoryId
          ? this.prisma.category.findUnique({
              where: { id: input.categoryId },
              select: { id: true },
            })
          : null,
      brandSlug
        ? this.prisma.brand.findUnique({
            where: { slug: brandSlug },
            select: { id: true },
          })
        : input.brandId
          ? this.prisma.brand.findUnique({
              where: { id: input.brandId },
              select: { id: true },
            })
          : null,
    ]);

    if (hasCategoryReference && !category) {
      throw new BadRequestException('Danh mục sản phẩm không tồn tại.');
    }
    if (hasBrandReference && !brand) {
      throw new BadRequestException('Thương hiệu sản phẩm không tồn tại.');
    }

    return {
      categoryId: category?.id ?? null,
      brandId: brand?.id ?? null,
    };
  }

  private async assertModelOwnership(input: SaveProductDto) {
    const modelUrl = cleanText(input.models3D[0]?.modelUrl);
    if (!modelUrl) return;

    const existingModel = await this.prisma.product3DModel.findFirst({
      where: { modelUrl },
      select: { productId: true },
    });

    if (existingModel && existingModel.productId !== input.id) {
      throw new BadRequestException(
        'Mô hình 3D này đã thuộc về một sản phẩm khác. Hãy tạo mô hình riêng cho sản phẩm hiện tại.',
      );
    }
  }
}

function validateMaterialCalculatorConfig(
  value: unknown,
  unit: string | null | undefined,
) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new BadRequestException('Cần cấu hình tính toán vật liệu hợp lệ.');
  }
  const config = value as Record<string, unknown>;
  const positive = (n: unknown) =>
    typeof n === 'number' && Number.isFinite(n) && n > 0 && n <= 1_000_000;
  if (
    !['AREA', 'PAINT'].includes(String(config.method)) ||
    typeof config.unit !== 'string' ||
    !unit?.trim() ||
    config.unit.trim().toLocaleLowerCase('vi') !==
      unit.trim().toLocaleLowerCase('vi') ||
    !positive(config.coveragePerUnit) ||
    typeof config.wastePercent !== 'number' ||
    !Number.isFinite(config.wastePercent) ||
    config.wastePercent < 0 ||
    config.wastePercent > 100 ||
    (config.method === 'PAINT' &&
      (!Number.isInteger(config.coats) || !positive(config.coats)))
  )
    throw new BadRequestException(
      'Cấu hình tính vật liệu hoặc đơn vị bán không hợp lệ.',
    );
}

function isProductOrderItemConstraintError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === 'P2003'
  );
}

const productRelations = {
  category: true,
  brand: true,
  images: true,
  models3D: true,
} as const;

function cleanText(value: string | null | undefined) {
  const normalized = value?.trim();
  return normalized || null;
}

function sameStoreStocks(
  next: Array<{ storeId: string; quantity: number }>,
  previous: Prisma.JsonValue,
) {
  if (!Array.isArray(previous) || previous.length !== next.length) return false;
  return next.every((store) =>
    previous.some(
      (entry) =>
        entry &&
        typeof entry === 'object' &&
        !Array.isArray(entry) &&
        entry.storeId === store.storeId &&
        entry.quantity === store.quantity,
    ),
  );
}

function toJson(value: unknown): Prisma.InputJsonValue | undefined {
  return value === undefined ? undefined : (value as Prisma.InputJsonValue);
}
