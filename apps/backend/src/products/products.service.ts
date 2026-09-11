import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { SaveProductDto } from './dto/save-product.dto';

@Injectable()
export class ProductsService {
  constructor(private readonly prisma: PrismaService) {}

  findAll() {
    return this.prisma.product.findMany({
      include: {
        category: true,
        brand: true,
        images: true,
        models3D: true,
      },
      orderBy: {
        createdAt: 'desc',
      },
    });
  }

  async save(input: SaveProductDto) {
    await this.assertReferences(input);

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
      stock: input.stock ?? null,
      isFeatured: input.isFeatured ?? false,
      materialIds: toJson(input.materialIds),
      supplierId: cleanText(input.supplierId),
      categoryId: input.categoryId ?? null,
      brandId: input.brandId ?? null,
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
      const existing = await this.prisma.product.findUnique({
        where: { id: input.id },
        select: { id: true },
      });

      if (existing) {
        return this.prisma.product.update({
          where: { id: existing.id },
          data: {
            ...data,
            images: { deleteMany: {}, create: images },
            models3D: { deleteMany: {}, create: models3D },
          },
          include: productRelations,
        });
      }
    }

    return this.prisma.product.create({
      data: {
        ...data,
        images: { create: images },
        models3D: { create: models3D },
      },
      include: productRelations,
    });
  }

  async remove(id: number) {
    const existing = await this.prisma.product.findUnique({
      where: { id },
      select: { id: true },
    });

    if (!existing) throw new NotFoundException('Không tìm thấy sản phẩm.');

    await this.prisma.product.delete({ where: { id: existing.id } });
  }

  private async assertReferences(input: SaveProductDto) {
    const [category, brand] = await Promise.all([
      input.categoryId
        ? this.prisma.category.findUnique({
            where: { id: input.categoryId },
            select: { id: true },
          })
        : null,
      input.brandId
        ? this.prisma.brand.findUnique({
            where: { id: input.brandId },
            select: { id: true },
          })
        : null,
    ]);

    if (input.categoryId && !category) {
      throw new BadRequestException('Danh mục sản phẩm không tồn tại.');
    }
    if (input.brandId && !brand) {
      throw new BadRequestException('Thương hiệu sản phẩm không tồn tại.');
    }
  }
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

function toJson(value: unknown): Prisma.InputJsonValue | undefined {
  return value === undefined ? undefined : (value as Prisma.InputJsonValue);
}
