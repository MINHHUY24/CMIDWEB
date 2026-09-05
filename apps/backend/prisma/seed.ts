import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client';

const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error('DATABASE_URL is required to seed the database.');
}

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString }),
});

const categories = [
  { name: 'Xi măng & Vật liệu thô', slug: 'xi-mang-vat-lieu-tho' },
  { name: 'Gạch ốp lát', slug: 'gach-op-lat' },
  { name: 'Sơn & Chống thấm', slug: 'son-chong-tham' },
  { name: 'Thiết bị vệ sinh', slug: 'thiet-bi-ve-sinh' },
  { name: 'Nội thất phòng khách', slug: 'noi-that-phong-khach' },
  { name: 'Nội thất phòng ăn', slug: 'noi-that-phong-an' },
  { name: 'Nội thất văn phòng', slug: 'noi-that-van-phong' },
] as const;

const brands = [
  { name: 'INSEE', slug: 'insee' },
  { name: 'Dulux', slug: 'dulux' },
  { name: 'TOTO', slug: 'toto' },
  { name: 'CMID Living', slug: 'cmid-living' },
  { name: 'ErgoPro', slug: 'ergopro' },
] as const;

type ProductSeed = {
  sku: string;
  name: string;
  slug: string;
  price: number;
  unit: string;
  saleType: 'DIRECT_ORDER' | 'REQUEST_QUOTE';
  status: 'ACTIVE';
  categorySlug: string;
  brandSlug: string;
};

const products: ProductSeed[] = [
  {
    sku: 'INSEE-POWER-S-PCB40',
    name: 'Xi măng INSEE Power-S PCB 40',
    slug: 'xi-mang-insee-power-s-pcb-40',
    price: 105000,
    unit: 'bao',
    saleType: 'DIRECT_ORDER',
    status: 'ACTIVE',
    categorySlug: 'xi-mang-vat-lieu-tho',
    brandSlug: 'insee',
  },
  {
    sku: 'GACH-60120-SG',
    name: 'Gạch porcelain 60x120 Stone Gray',
    slug: 'gach-porcelain-60x120-stone-gray',
    price: 450000,
    unit: 'm²',
    saleType: 'DIRECT_ORDER',
    status: 'ACTIVE',
    categorySlug: 'gach-op-lat',
    brandSlug: 'cmid-living',
  },
  {
    sku: 'DULUX-INSPIRE-EXT',
    name: 'Sơn Dulux Inspire Ngoại thất',
    slug: 'son-dulux-inspire-ngoai-that',
    price: 1150000,
    unit: 'thùng',
    saleType: 'DIRECT_ORDER',
    status: 'ACTIVE',
    categorySlug: 'son-chong-tham',
    brandSlug: 'dulux',
  },
  {
    sku: 'TOTO-MS887RW12',
    name: 'Bồn cầu TOTO MS887RW12',
    slug: 'bon-cau-toto-ms887rw12',
    price: 5850000,
    unit: 'bộ',
    saleType: 'DIRECT_ORDER',
    status: 'ACTIVE',
    categorySlug: 'thiet-bi-ve-sinh',
    brandSlug: 'toto',
  },
  {
    sku: 'SOFA-ITALIA-3S',
    name: 'Sofa da cao cấp Italia',
    slug: 'sofa-da-cao-cap-italia',
    price: 28900000,
    unit: 'bộ',
    saleType: 'REQUEST_QUOTE',
    status: 'ACTIVE',
    categorySlug: 'noi-that-phong-khach',
    brandSlug: 'cmid-living',
  },
  {
    sku: 'DINING-OAK-6',
    name: 'Bộ bàn ăn gỗ sồi 6 ghế',
    slug: 'bo-ban-an-go-soi-6-ghe',
    price: 19500000,
    unit: 'bộ',
    saleType: 'REQUEST_QUOTE',
    status: 'ACTIVE',
    categorySlug: 'noi-that-phong-an',
    brandSlug: 'cmid-living',
  },
  {
    sku: 'ERGO-PRO-01',
    name: 'Ghế công thái học Ergonomic Pro',
    slug: 'ghe-cong-thai-hoc-ergonomic-pro',
    price: 4250000,
    unit: 'cái',
    saleType: 'DIRECT_ORDER',
    status: 'ACTIVE',
    categorySlug: 'noi-that-van-phong',
    brandSlug: 'ergopro',
  },
  {
    sku: 'TOTO-LTS548',
    name: 'Lavabo đặt bàn TOTO LTS548',
    slug: 'lavabo-dat-ban-toto-lts548',
    price: 3250000,
    unit: 'cái',
    saleType: 'DIRECT_ORDER',
    status: 'ACTIVE',
    categorySlug: 'thiet-bi-ve-sinh',
    brandSlug: 'toto',
  },
];

const threeDimensionalProductSlugs = new Set([
  'gach-porcelain-60x120-stone-gray',
  'bon-cau-toto-ms887rw12',
  'sofa-da-cao-cap-italia',
  'ghe-cong-thai-hoc-ergonomic-pro',
]);

async function upsertProductImage(productId: number, slug: string) {
  const imageUrl = `/images/products/${slug}.svg`;
  const data = {
    imageUrl,
    isPrimary: true,
    sortOrder: 0,
  };
  const image = await prisma.productImage.findFirst({
    where: { productId, isPrimary: true },
    orderBy: { sortOrder: 'asc' },
  });

  if (image) {
    await prisma.productImage.update({ where: { id: image.id }, data });
    return;
  }

  await prisma.productImage.create({ data: { productId, ...data } });
}

async function upsertProductModel(productId: number, slug: string) {
  const modelUrl = `/models/products/${slug}.glb`;
  const data = {
    modelUrl,
    posterUrl: `/images/products/${slug}.svg`,
    format: 'GLB',
    mobileReady: true,
    isActive: true,
  };
  const model = await prisma.product3DModel.findFirst({
    where: { productId, modelUrl },
  });

  if (model) {
    await prisma.product3DModel.update({ where: { id: model.id }, data });
    return;
  }

  await prisma.product3DModel.create({ data: { productId, ...data } });
}

async function main() {
  await prisma.$connect();

  const categoryIds = new Map<string, number>();
  for (const category of categories) {
    const record = await prisma.category.upsert({
      where: { slug: category.slug },
      update: { name: category.name, isActive: true },
      create: { ...category, isActive: true },
    });
    categoryIds.set(record.slug, record.id);
  }

  const brandIds = new Map<string, number>();
  for (const brand of brands) {
    const record = await prisma.brand.upsert({
      where: { slug: brand.slug },
      update: { name: brand.name, isActive: true },
      create: { ...brand, isActive: true },
    });
    brandIds.set(record.slug, record.id);
  }

  for (const product of products) {
    const categoryId = categoryIds.get(product.categorySlug);
    const brandId = brandIds.get(product.brandSlug);

    if (!categoryId || !brandId) {
      throw new Error(`Missing category or brand for product ${product.sku}.`);
    }

    const data = {
      name: product.name,
      slug: product.slug,
      price: product.price,
      unit: product.unit,
      saleType: product.saleType,
      status: product.status,
      categoryId,
      brandId,
    };
    const record = await prisma.product.upsert({
      where: { sku: product.sku },
      update: data,
      create: { sku: product.sku, ...data },
    });

    await upsertProductImage(record.id, record.slug);

    if (threeDimensionalProductSlugs.has(record.slug)) {
      await upsertProductModel(record.id, record.slug);
    }
  }

  const [categoryCount, brandCount, productCount] = await Promise.all([
    prisma.category.count(),
    prisma.brand.count(),
    prisma.product.count(),
  ]);

  console.log(
    `CMID seed complete: ${categoryCount} categories, ${brandCount} brands, ${productCount} products.`,
  );
}

main()
  .catch((error: unknown) => {
    console.error('CMID seed failed.', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
