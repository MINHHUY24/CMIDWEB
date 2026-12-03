import type { ManagedCustomer } from "../../../services/admin-customer.service";
import type { HelpdeskTicket } from "../../../services/helpdesk.service";
import type { AdminOrder } from "./CoSoDuLieuQuanTri";
import {
  formatReportTimestamp,
  getRecognizedOrderRevenue,
  reportFilename,
  revenueGroupingLabels,
  toVietnamDate,
  type CommerceReport,
} from "./DuLieuBaoCaoQuanTri";
import { categoryLabel, priorityLabel, stageLabel } from "./helpdesk-utils";

const dateTimeFormat = "dd/mm/yyyy hh:mm";
const numberFormat = "#,##0";
export const excelCurrencyFormat = '#,##0 "₫"';
const reportNumberFormats = { currency: excelCurrencyFormat, number: numberFormat, percent: "0%" };
const reportPeriodFormats = { day: "dd/mm/yyyy", month: "mm/yyyy", year: "yyyy" };

const slaStatusLabels: Record<NonNullable<HelpdeskTicket["slaStatus"]>, string> = {
  NORMAL: "Trong hạn",
  WARNING: "Sắp quá hạn",
  OVERDUE: "Quá hạn",
  ACHIEVED: "Đạt SLA",
};

export function createCustomersSheet(customers: readonly ManagedCustomer[]): AdminReportSheet {
  return {
    sheetName: "Khách hàng",
    title: "BÁO CÁO KHÁCH HÀNG",
    recordLabel: "khách hàng",
    columns: [
      { header: "STT", width: 9, align: "center" },
      { header: "Khách hàng", width: 32 },
      { header: "Email", width: 38 },
      { header: "Điện thoại", width: 18, style: { numFmt: "@" } },
      { header: "Số đơn hàng", width: 16, style: { numFmt: "#,##0" } },
      { header: "Tổng chi tiêu (VNĐ)", width: 23, style: { numFmt: excelCurrencyFormat } },
      { header: "Trạng thái", width: 20 },
      { header: "Ngày đăng ký (giờ VN)", width: 27, style: { numFmt: dateTimeFormat } },
    ],
    rows: customers.map((customer, index) => [
      index + 1,
      customer.name,
      customer.email,
      customer.phone,
      customer.orderCount,
      customer.totalSpent,
      customer.isActive ? "Đang hoạt động" : "Đã khóa",
      toVietnamDate(customer.createdAt),
    ]),
  };
}

export function createHelpdeskSheet(tickets: readonly HelpdeskTicket[]): AdminReportSheet {
  return {
    sheetName: "Hỗ trợ IT",
    title: "BÁO CÁO HỖ TRỢ IT",
    recordLabel: "yêu cầu",
    columns: [
      { header: "Mã yêu cầu", width: 17 },
      { header: "Tiêu đề", width: 42 },
      { header: "Danh mục", width: 22 },
      { header: "Ưu tiên", width: 17 },
      { header: "Trạng thái", width: 22 },
      { header: "Người yêu cầu", width: 30 },
      { header: "Người phụ trách", width: 30 },
      { header: "Nhóm xử lý", width: 24 },
      { header: "Ngày tạo (giờ VN)", width: 24, style: { numFmt: dateTimeFormat } },
      { header: "Hạn SLA (giờ VN)", width: 24, style: { numFmt: dateTimeFormat } },
      { header: "Trạng thái SLA", width: 19 },
      { header: "Ngày giải quyết (giờ VN)", width: 28, style: { numFmt: dateTimeFormat } },
    ],
    rows: tickets.map((ticket) => [
      ticket.code,
      ticket.subject,
      categoryLabel(ticket.category),
      priorityLabel(ticket.priority),
      stageLabel(ticket.status),
      ticket.requester.name,
      ticket.assignee?.name ?? "Chưa phân công",
      ticket.team?.name ?? null,
      toVietnamDate(ticket.createdAt),
      toVietnamDate(ticket.slaDeadline),
      ticket.slaStatus ? slaStatusLabels[ticket.slaStatus] : null,
      toVietnamDate(ticket.resolvedAt),
    ]),
  };
}

export interface AdminReportSheet {
  sheetName: string;
  title: string;
  recordLabel: string;
  context?: string;
  cellFormats?: Record<string, string>;
  columns: Array<{
    header: string;
    width: number;
    style?: { numFmt: string };
    align?: "center" | "right";
  }>;
  rows: Array<Array<string | number | Date | null>>;
}

export function createOrdersSheet(orders: readonly AdminOrder[], context?: string): AdminReportSheet {
  return {
    sheetName: "Báo cáo đơn hàng",
    title: "BÁO CÁO ĐƠN HÀNG",
    recordLabel: "đơn hàng",
    context,
    columns: [
      { header: "STT", width: 9, align: "center" },
      { header: "Mã đơn", width: 20 },
      { header: "Ngày đặt (giờ VN)", width: 23, style: { numFmt: dateTimeFormat } },
      { header: "Khách hàng", width: 27 },
      { header: "Email", width: 33 },
      { header: "Điện thoại", width: 19, style: { numFmt: "@" } },
      { header: "Sản phẩm", width: 46 },
      { header: "Tạm tính (VNĐ)", width: 19, style: { numFmt: excelCurrencyFormat } },
      { header: "VAT (VNĐ)", width: 17, style: { numFmt: excelCurrencyFormat } },
      { header: "Tổng giá trị (VNĐ)", width: 22, style: { numFmt: excelCurrencyFormat } },
      { header: "Đã hoàn (VNĐ)", width: 20, style: { numFmt: excelCurrencyFormat } },
      { header: "Doanh thu thuần (VNĐ)", width: 26, style: { numFmt: excelCurrencyFormat } },
      { header: "Thanh toán", width: 22 },
      { header: "Trạng thái", width: 22 },
    ],
    rows: orders.map((order, index) => [
      index + 1, order.id, toVietnamDate(order.createdAt), order.customer,
      order.email, order.phone,
      order.items.map((item) => `${item.name} ×${item.quantity}`).join("; "),
      order.subtotal, order.vat, order.total, order.refundedAmount,
      getRecognizedOrderRevenue(order), order.paymentStatus, order.status,
    ]),
  };
}

export function exportStatisticsExcel(report: CommerceReport) {
  const context = `Kỳ báo cáo: ${report.period}`;
  const revenuePeriod = revenueGroupingLabels[report.revenueGrouping];
  const sheets: AdminReportSheet[] = [
    {
      sheetName: "Tổng quan",
      title: "BÁO CÁO & THỐNG KÊ KINH DOANH",
      recordLabel: "chỉ số",
      context,
      columns: [
        { header: "Chỉ số", width: 32 },
        { header: "Giá trị", width: 24, align: "right" },
        { header: "Diễn giải", width: 64 },
      ],
      rows: report.metrics.map(({ label, value, note }) => [label, value, note]),
      cellFormats: Object.fromEntries(report.metrics.map(({ unit }, index) => [
        `B${index + 5}`, reportNumberFormats[unit],
      ])),
    },
    {
      sheetName: "Doanh thu",
      title: `DOANH THU THEO ${revenuePeriod.toLocaleUpperCase("vi")}`,
      recordLabel: "kỳ có đơn",
      context,
      columns: [
        { header: "Kỳ", width: 23, style: { numFmt: reportPeriodFormats[report.revenueGrouping] } },
        { header: "Số đơn", width: 17, style: { numFmt: numberFormat } },
        { header: "Doanh thu thuần (VNĐ)", width: 30, style: { numFmt: excelCurrencyFormat } },
      ],
      rows: report.revenueRows.map(({ date, label, orders, revenue }) => [date ?? label, orders, revenue]),
    },
    {
      sheetName: "Trạng thái đơn",
      title: "PHÂN BỔ TRẠNG THÁI ĐƠN HÀNG",
      recordLabel: "trạng thái",
      context,
      columns: [
        { header: "Trạng thái", width: 40 },
        { header: "Số đơn", width: 22, style: { numFmt: numberFormat } },
      ],
      rows: report.statusRows.map(({ status, count }) => [status, count]),
    },
    {
      sheetName: "Sản phẩm trong đơn",
      title: "SẢN PHẨM TRONG ĐƠN HÀNG",
      recordLabel: "sản phẩm",
      context,
      columns: [
        { header: "Mã SKU", width: 24 },
        { header: "Tên sản phẩm", width: 48 },
        { header: "Số lượng", width: 15 },
        { header: "Doanh số dòng hàng (VNĐ)", width: 31, style: { numFmt: excelCurrencyFormat } },
      ],
      rows: report.productRows.map(({ sku, name, quantity, revenue }) => [sku, name, quantity, revenue]),
    },
    createOrdersSheet(report.orders, context),
  ];
  return exportAdminExcel("cmid-bao-cao-thong-ke", sheets);
}

export async function exportAdminExcel(
  filename: string,
  sheets: readonly AdminReportSheet[],
) {
  const { default: ExcelJS } = await import("exceljs");
  const workbook = new ExcelJS.Workbook();
  const exportedAt = new Date();
  const displayTime = formatReportTimestamp(exportedAt);
  for (const sheet of sheets) {
    writeAdminSheet(workbook, sheet, displayTime);
  }

  const buffer = await workbook.xlsx.writeBuffer();
  downloadFile(
    reportFilename(filename, exportedAt, "xlsx"),
    new Blob([buffer], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    }),
  );
}

function writeAdminSheet(
  workbook: import("exceljs").Workbook,
  { sheetName, title, recordLabel, context, cellFormats, columns, rows }: AdminReportSheet,
  displayTime: string,
) {
  const headerRowNumber = 4;
  const worksheet = workbook.addWorksheet(sheetName, {
    properties: { tabColor: { argb: "FF815E2B" }, defaultRowHeight: 20 },
    views: [{ showGridLines: false, state: "frozen", ySplit: headerRowNumber }],
    pageSetup: {
      paperSize: 9,
      orientation: "landscape",
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      printTitlesRow: "1:4",
    },
    headerFooter: { oddFooter: "&LCMID&RTrang &P / &N" },
  });

  worksheet.columns = columns.map(({ width, style }) => ({ width, style }));
  worksheet.mergeCells(1, 1, 1, columns.length);
  worksheet.mergeCells(2, 1, 2, columns.length);
  const titleCell = worksheet.getCell("A1");
  titleCell.value = title;
  titleCell.font = { name: "Arial", size: 16, bold: true, color: { argb: "FFFFFFFF" } };
  titleCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF815E2B" } };
  titleCell.alignment = { horizontal: "center", vertical: "middle" };
  worksheet.getRow(1).height = 31;
  const caption = worksheet.getCell("A2");
  caption.value = [
    `Xuất ngày ${displayTime}`, context, `${rows.length} ${recordLabel}`,
  ].filter(Boolean).join(" · ");
  caption.font = {
    name: "Arial", size: 10, italic: true, color: { argb: "FF766E63" },
  };
  caption.alignment = {
    horizontal: "center", vertical: "middle", wrapText: true,
  };
  worksheet.getRow(2).height = context ? 28 : 22;

  const header = worksheet.getRow(headerRowNumber);
  header.values = columns.map((column) => column.header);
  header.height = 31;
  header.eachCell((cell, columnNumber) => {
    cell.font = { name: "Arial", size: 10, bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF9A6D2F" } };
    cell.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
    if (columnNumber < columns.length) {
      cell.border = { right: { style: "thin", color: { argb: "FFFFFFFF" } } };
    }
  });
  const edge = { style: "thin" as const, color: { argb: "FFE1D8CA" } };
  for (const values of rows) {
    const row = worksheet.addRow(values);
    row.font = { name: "Arial", size: 10 };
    columns.forEach((column, index) => {
      const cell = row.getCell(index + 1);
      cell.alignment = {
        horizontal: column.align,
        vertical: "middle",
        wrapText: true,
      };
      cell.border = { bottom: edge, left: edge, right: edge };
      if (row.number % 2 !== 0) {
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFFCF7" } };
      }
    });
  }
  worksheet.autoFilter = {
    from: { row: headerRowNumber, column: 1 },
    to: { row: headerRowNumber + rows.length, column: columns.length },
  };
  if (cellFormats) {
    for (const [address, format] of Object.entries(cellFormats)) {
      worksheet.getCell(address).numFmt = format;
    }
  }
}

export function downloadFile(fileName: string, file: Blob) {
  const url = URL.createObjectURL(file);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}
