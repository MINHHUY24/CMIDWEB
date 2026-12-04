export const companyContact = {
  businessName: "CÔNG TY CỔ PHẦN VẬT LIỆU XÂY DỰNG VÀ TRANG TRÍ NỘI THẤT THÀNH PHỐ HỒ CHÍ MINH",
  address: "215-217 Trần Hưng Đạo, Phường Cầu Ông Lãnh, TP.HCM",
  phone: "028 38368473",
  email: "cmidvlxd@gmail.com",
  website: "www.cmid.com.vn",
  registrationNumber: "0302495140",
  registration: {
    vi: "Giấy CNĐKDN số 0302495140 do Sở tài chính TP.HCM cấp thay đổi lần thứ 16 ngày 08/01/2026",
    en: "Enterprise Registration Certificate No. 0302495140, issued by the Ho Chi Minh City Department of Finance. Amendment No. 16 dated 8 January 2026.",
  },
} as const;

export const companyWebsiteUrl = `https://${companyContact.website}`;

export const companyDepartments = [
  { id: "sales", label: { vi: "Phòng kinh doanh", en: "Sales Department" }, phones: ["028 38365101"] },
  { id: "accounting", label: { vi: "Phòng kế toán", en: "Accounting Department" }, phones: ["028 38371027", "028 38386334"] },
  { id: "organization", label: { vi: "Phòng tổ chức", en: "Organization Department" }, phones: ["028 39205104"] },
] as const;

export function phoneHref(phone: string) {
  return `tel:${phone.replaceAll(/[^+\d]/g, "")}`;
}
