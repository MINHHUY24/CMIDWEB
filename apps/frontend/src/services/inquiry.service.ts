/*
 * Vai trò: Gửi form liên hệ/báo giá và quản lý yêu cầu liên hệ trong Admin.
 */
/* HTTP client dùng cho form công khai và endpoint nội bộ cần quyền Admin. */
import { apiFetch } from "./api";
import { openAdminEventStream } from "./admin-event-stream";

/* Mã trạng thái vòng đời và nguồn phát sinh yêu cầu tư vấn. */
export type InquiryStatus = "NEW" | "IN_PROGRESS" | "RESPONDED" | "CLOSED";
export type InquirySource = "CONTACT" | "SHOWROOM" | "QUOTE";

export interface InquiryEmployee {
  id: number;
  fullName: string;
}

/* Bản ghi yêu cầu liên hệ/báo giá dùng ở cả trang công khai lẫn Admin. */
export interface ContactInquiry {
  id: string;
  name: string;
  email: string;
  phone: string;
  subject: string;
  message: string;
  source: InquirySource;
  status: InquiryStatus;
  createdAt: string;
  updatedAt: string;
}

export interface ManagedInquiry extends ContactInquiry {
  assignedToId: number | null;
  assignedTo: InquiryEmployee | null;
}

export interface ManagedInquiries {
  inquiries: ManagedInquiry[];
  assignees: InquiryEmployee[];
  canAssign: boolean;
  canClaim: boolean;
  canDelete: boolean;
}

/* Gửi form công khai không cần token, nhưng cần cờ đồng ý của khách. */
export function createContactInquiry(body: {
  name: string;
  email: string;
  phone: string;
  subject: string;
  message: string;
  consent: boolean;
}) {
  return apiFetch<{ inquiry: ContactInquiry }>("/inquiries", {
    method: "POST",
    skipAuth: true,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

/* Lấy yêu cầu trong phạm vi của người dùng và các lựa chọn phân công. */
export function getManagedInquiries(signal?: AbortSignal) {
  return apiFetch<ManagedInquiries>("/inquiries/admin", {
    authScope: "admin",
    cache: "no-store",
    signal,
  });
}

export function subscribeToInquiryChanges(onChange: () => void) {
  const source = openAdminEventStream("/inquiries/admin/events");
  if (!source) return () => undefined;

  source.addEventListener("open", onChange);
  source.addEventListener("inquiries.changed", onChange);
  return () => source.close();
}

export function updateManagedInquiry(id: string, changes: { status?: InquiryStatus; assignedToId?: number | null }) {
  return apiFetch<{ inquiry: ManagedInquiry }>(`/inquiries/admin/${id}`, {
    method: "PATCH",
    authScope: "admin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(changes),
  });
}

/* Xoá yêu cầu đã chọn trong khu vực quản trị. */
export function deleteManagedInquiry(id: string) {
  return apiFetch<void>(`/inquiries/admin/${id}`, {
    method: "DELETE",
    authScope: "admin",
  });
}
