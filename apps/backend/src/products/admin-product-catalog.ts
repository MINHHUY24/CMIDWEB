import {
  Prisma,
  type Brand,
  type Category,
  type Product,
  type Product3DModel,
  type ProductImage,
} from '../generated/prisma/client';
import type { PrismaService } from '../prisma/prisma.service';
import {
  applyStockAvailability,
  localStockHold,
} from '../warehouse/local-inventory';

type JsonDates<T> = { [K in keyof T]: T[K] extends Date ? string : T[K] };

type AdminCatalogRow = Product & {
  category: JsonDates<Category> | null;
  brand: JsonDates<Brand> | null;
  images: JsonDates<ProductImage>[];
  models3D: JsonDates<Product3DModel>[];
  heldQuantity: Prisma.Decimal | null;
};

export async function readAdminProductCatalog(
  db: PrismaService,
  excludedSkus: string[],
) {
  // Keep the editor's full catalogue in one database snapshot and one round trip.
  const rows = await db.$queryRaw<AdminCatalogRow[]>`
    SELECT
      p.id, p.sku, p.name, p."nameEn", p.slug, p.description, p."descriptionEn",
      p."descriptionHighlights", p."technicalSpecifications", p."usageGuide",
      p."usageGuidePoints", p."salesPolicy", p."salesPolicyPoints", p.price,
      p.unit, p.stock, p."stockByStore", p."isFeatured", p."materialIds",
      p."supplierId", p."saleType", p.status, p."categoryId", p."brandId",
      p."createdAt", p."updatedAt",
      CASE WHEN c.id IS NOT NULL THEN jsonb_build_object(
        'id', c.id, 'name', c.name, 'slug', c.slug, 'description', c.description,
        'isActive', c."isActive", 'createdAt', c."createdAt", 'updatedAt', c."updatedAt"
      ) END AS category,
      CASE WHEN b.id IS NOT NULL THEN jsonb_build_object(
        'id', b.id, 'name', b.name, 'slug', b.slug, 'description', b.description,
        'logoUrl', b."logoUrl", 'isActive', b."isActive",
        'createdAt', b."createdAt", 'updatedAt', b."updatedAt"
      ) END AS brand,
      COALESCE(gallery.images, '[]'::jsonb) AS images,
      CASE WHEN m.id IS NULL THEN '[]'::jsonb ELSE jsonb_build_array(jsonb_build_object(
        'id', m.id, 'productId', m."productId", 'modelUrl', m."modelUrl",
        'posterUrl', m."posterUrl", 'format', m.format, 'version', m.version,
        'lodLevel', m."lodLevel", 'mobileReady', m."mobileReady", 'isActive', m."isActive",
        'createdAt', m."createdAt", 'updatedAt', m."updatedAt"
      )) END AS "models3D",
      holds.quantity AS "heldQuantity"
    FROM products p
    LEFT JOIN categories c ON c.id = p."categoryId"
    LEFT JOIN brands b ON b.id = p."brandId"
    LEFT JOIN product_3d_models m ON m."productId" = p.id
    LEFT JOIN LATERAL (
      SELECT jsonb_agg(jsonb_build_object(
        'id', i.id, 'productId', i."productId", 'imageUrl', i."imageUrl",
        'altText', i."altText", 'isPrimary', i."isPrimary", 'sortOrder', i."sortOrder",
        'view', i.view, 'createdAt', i."createdAt"
      ) ORDER BY i."sortOrder", i.id) AS images
      FROM product_images i
      WHERE i."productId" = p.id
    ) gallery ON true
    LEFT JOIN (
      SELECT item."productId", SUM(item.quantity) AS quantity
      FROM warehouse_reservations hold
      JOIN order_items item ON item."orderId" = hold.order_id
      WHERE hold.source = ${localStockHold.source}::"WarehouseReservationSource"
        AND hold.status = ${localStockHold.status}::"WarehouseReservationStatus"
      GROUP BY item."productId"
    ) holds ON holds."productId" = p.id
    WHERE p.sku NOT IN (${Prisma.join(excludedSkus)})
    ORDER BY p."createdAt" DESC
  `;

  return rows.map(
    ({ category, brand, images, models3D, heldQuantity, ...product }) =>
      applyStockAvailability(
        {
          ...product,
          category: category && restoreTimestamps(category),
          brand: brand && restoreTimestamps(brand),
          images: images.map((image) => ({
            ...image,
            createdAt: utcDate(image.createdAt),
          })),
          models3D: models3D.map(restoreTimestamps),
        },
        heldQuantity ?? 0,
      ),
  );
}

function restoreTimestamps<T extends { createdAt: string; updatedAt: string }>(
  row: T,
) {
  const { createdAt, updatedAt, ...fields } = row;
  return {
    ...fields,
    createdAt: utcDate(createdAt),
    updatedAt: utcDate(updatedAt),
  };
}

function utcDate(timestamp: string) {
  // Prisma DateTime columns are UTC timestamps without a time zone in this schema.
  return new Date(`${timestamp}Z`);
}
