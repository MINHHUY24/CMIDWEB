import type { AdminBrand } from "./admin-workspace";

export type BrandPartner = Pick<AdminBrand, "id" | "name" | "logo" | "website">;

/* Shared with the admin seed when a workspace has not been initialized. */
export const defaultAdminBrands: AdminBrand[] = [
  ["TOTO", "toto", "https://vn.toto.com"],
  ["Dulux", "dulux", "https://www.dulux.vn"],
  ["INSEE", "insee", "https://insee.com.vn"],
  ["VICOSTONE", "vicostone", "https://vicostone.com"],
].map(([name, slug, website], index) => ({
  id: `brand-${index + 1}`,
  name,
  slug,
  website,
  logo: "",
  description: "",
  status: "ACTIVE",
  updatedAt: "2026-08-14T09:30:00.000Z",
}));
