import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import ExcelJS from "exceljs";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Product } from "../src/models/product";
import {
  getManagedCustomers,
  type ManagedCustomer,
} from "../src/services/admin-customer.service";
import {
  getHelpdeskOptions,
  getHelpdeskTickets,
  type HelpdeskTicket,
} from "../src/services/helpdesk.service";
import { getAdminDatabase, type AdminDatabase, type AdminOrder } from "../src/views/pages/admin/CoSoDuLieuQuanTri";
import { AdminHelpdeskView } from "../src/views/pages/admin/GiaoDienHoTroQuanTri";
import {
  AdminOrdersView,
  AdminProductsListView,
  AdminReportsView,
} from "../src/views/pages/admin/GiaoDienThuongMaiQuanTri";
import { AdminOperationalView } from "../src/views/pages/admin/GiaoDienVanHanhQuanTri";

vi.mock("../src/controllers/state/useQuanTriAuth", () => ({
  useAdminAuth: () => ({ adminUser: null }),
}));
vi.mock("../src/services/admin-customer.service", () => ({
  getManagedCustomers: vi.fn(),
}));
vi.mock("../src/services/helpdesk.service", () => ({
  getHelpdeskOptions: vi.fn(),
  getHelpdeskTickets: vi.fn(),
}));

const createdAt = "2026-12-01T20:00:00.000Z";
const customer: ManagedCustomer = {
  id: "1",
  name: "Nguyễn An",
  email: "an@example.test",
  phone: "0900123456",
  isActive: true,
  lastLoginAt: null,
  createdAt,
  orderCount: 3,
  totalSpent: 1_200_000,
};
const ticket: HelpdeskTicket = {
  id: "1",
  code: "KD-00001",
  subject: "Máy in phòng họp",
  description: null,
  category: "DEVICE",
  tags: [],
  priority: "HIGH",
  status: "OPEN",
  requester: { id: "1", name: "Nguyễn An", email: "an@example.test", avatarUrl: null },
  assignee: null,
  team: null,
  slaDeadline: null,
  slaStatus: null,
  lastMessage: null,
  lastMessageAt: createdAt,
  resolvedAt: null,
  closedAt: null,
  createdAt,
  updatedAt: createdAt,
};
const order: AdminOrder = {
  id: "DH-001",
  customer: customer.name,
  email: customer.email,
  phone: customer.phone ?? "",
  address: "",
  items: [{ productId: 1, name: "Ghế phòng họp", sku: "GHE-01", quantity: 2, price: 500_000, image: "" }],
  subtotal: 1_000_000,
  vat: 100_000,
  total: 1_100_000,
  paymentMethod: "Chuyển khoản",
  paymentStatus: "Hoàn tiền một phần",
  status: "Hoàn thành",
  refundedAmount: 200_000,
  refunds: [],
  statusHistory: [],
  note: "",
  createdAt,
};

let downloadedFile: { name: string; blob: Blob } | undefined;

beforeEach(() => {
  downloadedFile = undefined;
  let downloadBlob: Blob;
  vi.stubGlobal("URL", class extends URL {
    static createObjectURL(blob: Blob) {
      downloadBlob = blob;
      return "blob:admin-excel-test";
    }
    static revokeObjectURL() {}
  });
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    downloadedFile = { name: this.download, blob: downloadBlob };
  });
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  vi.mocked(getHelpdeskOptions).mockResolvedValue({ agents: [], teams: [] });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function readDownloadedFile(filePrefix: string, extension: "xlsx" | "pdf") {
  await waitFor(() => expect(downloadedFile).toBeDefined(), { timeout: 3000 });
  if (!downloadedFile) throw new Error("Missing report download");
  expect(downloadedFile.name).toMatch(new RegExp(`^${filePrefix}-[0-9-]+\\.${extension}$`));
  return downloadedFile.blob;
}

async function readDownloadedSheet(filePrefix: string, sheetName: string) {
  const file = await readDownloadedFile(filePrefix, "xlsx");
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(await file.arrayBuffer());
  const sheet = workbook.getWorksheet(sheetName);
  if (!sheet) throw new Error(`Missing Excel sheet ${sheetName}`);
  return sheet;
}

async function chooseExportFormat(format: "excel" | "pdf") {
  const button = await screen.findByRole<HTMLButtonElement>("button", { name: "Xuất Excel/PDF" });
  await waitFor(() => expect(button.disabled).toBe(false));
  fireEvent.click(button);
  const option = await screen.findByRole("option", {
    name: format === "excel" ? "Excel (.xlsx)" : "PDF (.pdf)",
  });
  expect(downloadedFile).toBeUndefined();
  fireEvent.click(option);
}

async function expectPdfExport(filePrefix: string) {
  downloadedFile = undefined;
  await chooseExportFormat("pdf");
  const pdf = await readDownloadedFile(filePrefix, "pdf");
  expect(await pdf.slice(0, 5).text()).toBe("%PDF-");
}

it("exports searched customers and keeps contact, count, currency and date cell types", async () => {
  const qaCustomers = [0, 1].map((index) => ({
    ...customer,
    id: `qa-${index}`,
    name: "[TEST] CMID-QA-DEPLOY-MX0IU2SG",
    email: `cmid-qa-deploy-mx0iu2sg-${index}@example.test`,
  }));
  vi.mocked(getManagedCustomers).mockResolvedValue({
    customers: [
      customer,
      { ...customer, id: "2", name: "Trần Bình", email: "binh@example.test" },
      ...qaCustomers,
    ],
  });
  render(<AdminOperationalView view="customers" database={getAdminDatabase()} onToast={vi.fn()} />);

  const exportButton = await screen.findByRole("button", { name: "Xuất Excel/PDF" });
  const search = screen.getByPlaceholderText("Tìm kiếm...");
  const toolbar = search.closest(".admin-toolbar");
  const total = screen.getByText("Tổng khách hàng").closest(".admin-customer-total");
  expect(toolbar?.lastElementChild).toBe(total);
  expect(exportButton.closest(".admin-page-heading")).not.toBeNull();
  expect(screen.queryByText(qaCustomers[0].name)).toBeNull();
  fireEvent.change(search, { target: { value: qaCustomers[0].email } });
  expect((exportButton as HTMLButtonElement).disabled).toBe(true);
  expect(total?.querySelector("strong")?.textContent).toBe("2");
  fireEvent.change(search, { target: { value: "Nguyễn An" } });
  await chooseExportFormat("excel");

  const sheet = await readDownloadedSheet("cmid-bao-cao-khach-hang", "Khách hàng");
  expect(sheet.rowCount).toBe(5);
  expect(sheet.getCell("B5").value).toBe(customer.name);
  expect(sheet.getCell("A1").isMerged).toBe(true);
  expect(sheet.views[0]).toMatchObject({ state: "frozen", ySplit: 4 });
  expect(sheet.autoFilter).toBe("A4:H5");
  expect(sheet.getCell("D5").value).toBe("0900123456");
  expect(sheet.getCell("E5").value).toBe(3);
  expect(sheet.getCell("F5").value).toBe(1_200_000);
  expect(sheet.getCell("H5").value).toEqual(new Date("2026-12-02T03:00:00.000Z"));
  await expectPdfExport("cmid-bao-cao-khach-hang");
});

it("exports only tickets in the selected helpdesk scope", async () => {
  vi.mocked(getHelpdeskTickets).mockResolvedValue({
    canManage: true,
    tickets: [
      ticket,
      { ...ticket, id: "2", code: "KD-00002", assignee: ticket.requester },
    ],
  });
  render(<AdminHelpdeskView onToast={vi.fn()} />);

  const exportButton = await screen.findByRole("button", { name: "Xuất Excel/PDF" });
  const createButton = screen.getByRole("button", { name: "Tạo yêu cầu" });
  expect(exportButton.closest(".admin-heading-actions")).toBe(createButton.parentElement);
  fireEvent.click(screen.getByRole("button", { name: "Chưa phân công 1" }));
  await chooseExportFormat("excel");

  const sheet = await readDownloadedSheet("cmid-bao-cao-ho-tro-it", "Hỗ trợ IT");
  expect(sheet.rowCount).toBe(5);
  expect(sheet.getCell("A5").value).toBe("KD-00001");
  expect(sheet.getCell("B5").value).toBe(ticket.subject);
  expect(sheet.getCell("C5").value).toBe("Thiết bị");
  expect(sheet.getCell("G5").value).toBe("Chưa phân công");
  expect(sheet.getCell("J5").value).toBeNull();
  await expectPdfExport("cmid-bao-cao-ho-tro-it");
});

it("exports the selected report period with matching net revenue and a PDF download", async () => {
  vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-12-02T03:00:00Z"));
  const database: AdminDatabase = {
    ...getAdminDatabase(),
    orders: [
      order,
      { ...order, id: "DH-002", paymentStatus: "Chưa thanh toán", status: "Chờ thanh toán" },
      { ...order, id: "DH-OLD", createdAt: "2026-10-01T03:00:00Z" },
    ],
  };
  render(<AdminReportsView products={[]} database={database} isLoading={false} />);
  fireEvent.click(screen.getByRole("button", { name: "Kỳ báo cáo" }));
  fireEvent.click(await screen.findByRole("option", { name: "30 ngày gần nhất" }));
  fireEvent.click(screen.getByRole("button", { name: "Ngày" }));
  await chooseExportFormat("excel");

  const summary = await readDownloadedSheet("cmid-bao-cao-thong-ke", "Tổng quan");
  expect(summary.getCell("A2").value).toContain("30 ngày gần nhất");
  expect(summary.getCell("B5").value).toBe(900_000);
  expect(summary.getCell("B6").value).toBe(2);
  expect(summary.getCell("B8").value).toBe(0.5);
  expect(summary.getCell("B8").numFmt).toBe("0%");
  const revenue = summary.workbook.getWorksheet("Doanh thu");
  expect(revenue?.getCell("A5").value).toEqual(new Date("2026-12-02"));
  expect(revenue?.getCell("C5").value).toBe(900_000);
  const orders = summary.workbook.getWorksheet("Báo cáo đơn hàng");
  expect(orders?.rowCount).toBe(6);
  expect(orders?.getCell("F5").value).toBe("0900123456");
  expect(orders?.getCell("F5").numFmt).toBe("@");
  expect(orders?.getCell("L5").value).toBe(900_000);
  expect(orders?.getCell("L6").value).toBe(0);

  await expectPdfExport("cmid-bao-cao-thong-ke");
});

it("offers both formats for filtered products", async () => {
  const product: Product = {
    id: 1, name: "Ghế phòng họp", sku: "GHE-01", slug: "ghe-phong-hop",
    description: null, price: "500000", unit: "cái", stock: 4,
    reservedStock: 4, availableStock: 0,
    status: "ACTIVE", saleType: "DIRECT_ORDER",
    category: null, brand: null, images: [], models3D: [],
  };
  render(
    <AdminProductsListView
      products={[product, { ...product, id: 2, sku: "GHE-02", name: "Ghế làm việc" }]}
      filters={{ search: "GHE-01", status: "ALL", category: "ALL", saleType: "ALL" }}
      isLoading={false}
      errorMessage={null}
      onRetry={vi.fn()}
      onFiltersChange={vi.fn()}
      onCreate={vi.fn()}
      onEdit={vi.fn()}
      onDelete={vi.fn()}
      onStatusChange={vi.fn()}
      canChangeStatus={false}
    />,
  );
  await chooseExportFormat("excel");
  const sheet = await readDownloadedSheet("cmid-bao-cao-san-pham", "Báo cáo sản phẩm");
  expect(sheet.rowCount).toBe(5);
  expect(sheet.getCell("B5").value).toBe("GHE-01");
  expect(sheet.getCell("G5").value).toBe(4);
  expect(sheet.getCell("H5").value).toBe(0);
  expect(sheet.getCell("J5").value).toBe("Hết hàng");
  await expectPdfExport("cmid-bao-cao-san-pham");
});

it("offers both formats for the orders list", async () => {
  render(
    <AdminOrdersView
      database={{ ...getAdminDatabase(), orders: [order] }}
      isLoading={false}
      errorMessage={null}
      selectedOrderId={null}
      onRetry={vi.fn()}
      onCloseOrderDetail={vi.fn()}
      onStatusChange={vi.fn()}
      onMarkPaid={vi.fn()}
      onCreateRefund={vi.fn()}
      onRefundStatusChange={vi.fn()}
    />,
  );
  await chooseExportFormat("excel");
  const sheet = await readDownloadedSheet("cmid-bao-cao-don-hang", "Báo cáo đơn hàng");
  expect(sheet.getCell("L5").value).toBe(900_000);
  await expectPdfExport("cmid-bao-cao-don-hang");
});

it("keeps the refund form collapsed until requested and preserves its submission behavior", async () => {
  const createRefund = vi.fn().mockResolvedValue(order);
  render(
    <AdminOrdersView
      database={{ ...getAdminDatabase(), orders: [order] }}
      isLoading={false}
      errorMessage={null}
      selectedOrderId={order.id}
      onRetry={vi.fn()}
      onCloseOrderDetail={vi.fn()}
      onStatusChange={vi.fn()}
      onMarkPaid={vi.fn()}
      onCreateRefund={createRefund}
      onRefundStatusChange={vi.fn()}
    />,
  );
  const toggle = screen.getByRole("button", { name: "Tạo yêu cầu hoàn tiền" });
  expect(toggle.getAttribute("aria-expanded")).toBe("false");
  expect(screen.queryByRole("spinbutton", { name: /Số tiền hoàn/ })).toBeNull();
  fireEvent.click(toggle);
  expect(toggle.getAttribute("aria-expanded")).toBe("true");
  fireEvent.change(screen.getByRole("spinbutton", { name: /Số tiền hoàn/ }), { target: { value: "10000" } });
  fireEvent.change(screen.getByRole("textbox", { name: /Lý do hoàn tiền/ }), { target: { value: "Sản phẩm lỗi" } });
  fireEvent.click(toggle);
  expect(screen.queryByRole("spinbutton", { name: /Số tiền hoàn/ })).toBeNull();
  fireEvent.click(toggle);
  expect((screen.getByRole("textbox", { name: /Lý do hoàn tiền/ }) as HTMLInputElement).value).toBe("Sản phẩm lỗi");
  const submit = screen.getAllByRole("button", { name: "Tạo yêu cầu hoàn tiền" }).find((button) => button.getAttribute("type") === "submit")!;
  expect(createRefund).not.toHaveBeenCalled();
  fireEvent.click(submit);
  await waitFor(() => expect(createRefund).toHaveBeenCalledWith(order.id, 10000, "Sản phẩm lỗi"));
  fireEvent.click(screen.getByRole("button", { name: "Đóng" }));
  fireEvent.click(screen.getByRole("button", { name: `Xem đơn ${order.id}` }));
  expect(screen.getByRole("button", { name: "Tạo yêu cầu hoàn tiền" }).getAttribute("aria-expanded")).toBe("false");
});
