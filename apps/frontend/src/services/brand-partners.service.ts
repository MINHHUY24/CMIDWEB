import type { BrandPartner } from "../models/brand-partners";
import { apiFetch } from "./api";

export function getBrandPartners() {
  return apiFetch<{ brands: BrandPartner[] | null }>("/brand-partners", {
    skipAuth: true,
    dedupe: true,
    credentials: "omit",
  });
}
