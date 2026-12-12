/*
 * Vai trò: CRUD sản phẩm catalogue và chuyển `Product` sang payload API.
 */
import { ApiError, apiFetch } from "./api";
import type { Product } from "../models/product";

export function getProducts(options?: {
  includeModels?: boolean;
  signal?: AbortSignal;
}): Promise<Product[]> {
  return options?.includeModels
    ? apiFetch<Product[]>("/products/admin", { authScope: "admin", signal: options.signal })
    : apiFetch<Product[]>("/products", { signal: options?.signal });
}

export function getProductById(id: number): Promise<Product> {
  return apiFetch<Product>(`/products/${id}`);
}

export function saveProduct(product: Product): Promise<Product> {
  return apiFetch<Product>("/products", {
    method: "POST",
    authScope: "admin",
    timeoutMs: 120_000,
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(toProductPayload(product)),
  });
}

export async function deleteProduct(productId: number): Promise<void> {
  // Older browser-only products used Date.now() as their ID. They have no
  // matching PostgreSQL row and exceed the database's signed Int range.
  if (!isDatabaseProductId(productId)) return;

  try {
    await apiFetch<void>(`/products/${productId}`, {
      method: "DELETE",
      authScope: "admin",
    });
  } catch (error) {
    // DELETE is idempotent: a stale browser cache should still be removable
    // when its server-side record has already disappeared.
    if (error instanceof ApiError && error.status === 404) return;
    throw error;
  }
}

function isDatabaseProductId(productId: number) {
  return (
    Number.isInteger(productId) && productId > 0 && productId <= 2_147_483_647
  );
}

function toProductPayload(product: Product) {
  return {
    ...(product.id > 0 && product.id <= 2_147_483_647
      ? { id: product.id }
      : {}),
    sku: product.sku,
    name: product.name,
    nameEn: product.nameEn ?? null,
    slug: product.slug,
    description: product.description,
    descriptionEn: product.descriptionEn ?? null,
    descriptionHighlights: product.descriptionHighlights ?? [],
    technicalSpecifications: product.technicalSpecifications ?? [],
    usageGuide: product.usageGuide ?? null,
    usageGuidePoints: product.usageGuidePoints ?? [],
    salesPolicy: product.salesPolicy ?? null,
    salesPolicyPoints: product.salesPolicyPoints ?? [],
    price: product.price,
    unit: product.unit,
    saleType: product.saleType,
    status: product.status,
    stock: product.stock ?? null,
    stockByStore: product.stockByStore ?? [],
    isFeatured: product.isFeatured ?? false,
    isComparable: product.isComparable ?? true,
    materialCalculatorEnabled: product.materialCalculatorEnabled ?? false,
    materialCalculatorConfig: product.materialCalculatorConfig ?? null,
    materialIds: product.materialIds ?? [],
    supplierId: product.supplierId ?? null,
    // The admin catalogue uses stable slugs while PostgreSQL owns the numeric
    // relation IDs. Sending a locally generated numeric ID (for example
    // `cat-8` -> `8`) can point at a different record or no record at all.
    categorySlug: product.category?.slug ?? null,
    brandSlug: product.brand?.slug ?? null,
    images: product.images.map((image) => ({
      imageUrl: image.imageUrl,
      altText: image.altText,
      isPrimary: image.isPrimary,
      sortOrder: image.sortOrder,
      view: image.view,
    })),
    models3D: product.models3D.map((model) => ({
      modelUrl: model.modelUrl,
      posterUrl: model.posterUrl,
      format: model.format,
      version: model.version,
      lodLevel: model.lodLevel,
      mobileReady: model.mobileReady,
      isActive: model.isActive,
    })),
  };
}
