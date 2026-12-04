import { useState } from "react";
import type { AdminEditableRecord } from "./ThanhPhanCoBanQuanTri";

const storageKey = "cmid.local-catalog-samples.v1";
const samplesEnabled = import.meta.env.DEV && import.meta.env.VITE_ADMIN_CATALOG_SAMPLES === "true";
type CatalogCollection = "brands" | "materials" | "suppliers";
type CatalogSamples = Record<CatalogCollection, AdminEditableRecord[]>;

const brands = [
  ["moc-an", "Mộc An", "Nội thất gỗ và phụ kiện hoàn thiện."],
  ["van-da-minh", "Vân Đá Minh", "Bề mặt đá trang trí cho nội thất."],
  ["gach-bac", "Gạch Bạc", "Gạch hoàn thiện cho sàn và tường."],
  ["be-mat-hai-van", "Bề Mặt Hải Vân", "Bề mặt kỹ thuật cho bếp và phòng tắm."],
  ["son-suoi", "Sơn Suối", "Sơn nước cho tường nội thất."],
  ["viet-hinh", "Việt Hình", "Nội thất lắp ghép và tấm trang trí."],
  ["kim-lam", "Kim Lam", "Phụ kiện kim loại cho tủ và cửa."],
  ["su-thanh", "Sứ Thanh", "Thiết bị phòng tắm và phụ kiện."],
  ["chieu-sang-tan", "Chiếu Sáng Tán", "Đèn trang trí và chiếu sáng điểm."],
  ["vang-moc", "Vàng Mộc", "Veneer và bề mặt vân gỗ."],
];

const materials = [
  ["da-travertine", "Đá Travertine", "Ý", "Vân lớp, có lỗ rỗng tự nhiên; có thể trám và mài mờ."],
  ["da-quartzite", "Đá Quartzite", "Brazil", "Đá tự nhiên cứng với vân khoáng."],
  ["da-thach-anh-nhan-tao", "Đá thạch anh nhân tạo", "Việt Nam", "Bề mặt đồng đều, phù hợp cho bàn và quầy bếp."],
  ["da-terrazzo", "Đá Terrazzo", "Việt Nam", "Hạt cốt liệu tạo hoa văn trên nền chất kết dính."],
  ["da-limestone", "Đá Limestone", "Bồ Đào Nha", "Tông kem tự nhiên, hợp với bề mặt mài mờ."],
  ["go-soi-trang", "Gỗ sồi trắng", "Hoa Kỳ", "Vân gỗ rõ, dùng cho cánh tủ và đồ nội thất."],
  ["go-veneer-oc-cho", "Veneer óc chó", "Hoa Kỳ", "Lớp gỗ mỏng màu nâu ấm, thường ép trên cốt gỗ."],
  ["tam-hpl", "Tấm laminate HPL", "Việt Nam", "Bề mặt ép áp suất cao dùng cho cánh tủ và mặt bàn."],
  ["tam-solid-surface", "Tấm Solid Surface", "Hàn Quốc", "Có thể tạo hình và xử lý mối nối theo quy cách thi công."],
  ["tam-fiber-cement", "Tấm xi măng sợi", "Việt Nam", "Tấm gốc xi măng gia cường sợi, chọn loại theo vị trí lắp đặt."],
];

const suppliers = [
  ["kho-da-ben-thanh", "Kho Đá Bến Thành", "Bộ phận cung ứng đá", "TP. Hồ Chí Minh"],
  ["go-hoan-thien-dong-nai", "Gỗ Hoàn Thiện Đồng Nai", "Phòng vật tư gỗ", "Đồng Nai"],
  ["gach-mien-dong", "Gạch Miền Đông", "Bộ phận kinh doanh gạch", "Bình Dương"],
  ["phu-kien-tan-cang", "Phụ Kiện Tân Cảng", "Đầu mối phụ kiện", "TP. Hồ Chí Minh"],
  ["be-mat-hai-chau", "Bề Mặt Hải Châu", "Bộ phận tấm ốp", "Đà Nẵng"],
  ["vat-tu-tay-ho", "Vật Tư Tây Hồ", "Phòng dự án", "Hà Nội"],
  ["thiet-bi-gia-dung-long-an", "Thiết Bị Gia Dụng Long An", "Bộ phận thiết bị", "Long An"],
  ["son-hoan-thien-mien-tay", "Sơn Hoàn Thiện Miền Tây", "Phòng kinh doanh sơn", "Cần Thơ"],
  ["tam-op-khanh-hoa", "Tấm Ốp Khánh Hòa", "Đầu mối giao nhận", "Khánh Hòa"],
  ["anh-sang-bac-ninh", "Ánh Sáng Bắc Ninh", "Bộ phận đèn nội thất", "Bắc Ninh"],
];

function sampleRecord(collection: CatalogCollection, slug: string, name: string, description: string) {
  return {
    id: `cmid-sample-${collection}-${slug}`,
    name: `[Mẫu] ${name}`,
    slug: `mau-${slug}`,
    description,
    status: "ACTIVE",
    updatedAt: "2026-12-03T00:00:00.000Z",
  };
}

function createInitialSamples(): CatalogSamples {
  return {
    brands: brands.map(([slug, name, description]) => ({
      ...sampleRecord("brands", slug, name, description),
      logo: "",
      website: `https://${slug}.example`,
    })),
    materials: materials.map(([slug, name, origin, properties]) => ({
      ...sampleRecord("materials", slug, name, "Vật liệu mẫu dùng để kiểm tra danh sách."),
      origin,
      properties,
      image: "",
    })),
    suppliers: suppliers.map(([slug, name, contactName, address]) => ({
      ...sampleRecord("suppliers", slug, name, "Nhà cung cấp mẫu với địa chỉ email kiểm thử."),
      contactName,
      email: `lien-he@${slug}.example`,
      phone: "",
      address,
    })),
  };
}

function readLocalSamples(): CatalogSamples {
  try {
    const saved = window.localStorage.getItem(storageKey);
    if (saved) {
      const parsed = JSON.parse(saved) as Partial<CatalogSamples>;
      if ([parsed.brands, parsed.materials, parsed.suppliers].every(Array.isArray)) {
        return parsed as CatalogSamples;
      }
    }
  } catch {
    // Fall back to the sample catalogue when storage is unavailable.
  }
  return createInitialSamples();
}

export function useLocalCatalogSamples() {
  const [samples, setSamples] = useState<CatalogSamples | null>(() => {
    if (!samplesEnabled) return null;
    if (!["localhost", "127.0.0.1", "[::1]"].includes(window.location.hostname)) return null;
    return readLocalSamples();
  });

  function updateSample(collection: CatalogCollection, id: string, replacement?: AdminEditableRecord) {
    if (!samplesEnabled || !samples || !id.startsWith(`cmid-sample-${collection}-`)) return false;
    const current = readLocalSamples();
    const next = {
      ...current,
      [collection]: replacement
        ? current[collection].map((row) => row.id === id ? replacement : row)
        : current[collection].filter((row) => row.id !== id),
    };
    window.localStorage.setItem(storageKey, JSON.stringify(next));
    setSamples(next);
    return true;
  }

  return { samples, updateSample };
}
