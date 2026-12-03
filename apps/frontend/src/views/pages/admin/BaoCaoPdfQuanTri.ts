import type { Alignment, Content, TableCell, TDocumentDefinitions } from "pdfmake/interfaces";
import { formatCurrency } from "../../utils/formatCurrency";
import { downloadFile, excelCurrencyFormat, type AdminReportSheet } from "./BaoCaoExcelQuanTri";
import {
  formatReportTimestamp,
  reportFilename,
  revenueGroupingLabels,
  type CommerceReport,
} from "./DuLieuBaoCaoQuanTri";

const countFormat = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 2 });
const percentFormat = new Intl.NumberFormat("vi-VN", { style: "percent" });
const calendarDateFormat = new Intl.DateTimeFormat("vi-VN", {
  year: "numeric", month: "2-digit", day: "2-digit", timeZone: "UTC",
});
const localDateFormat = new Intl.DateTimeFormat("vi-VN", {
  year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", timeZone: "UTC",
});
const pageSideMargin = 38;
const tableCellPadding = 8;
const listCellPadding = 5;
const tableLineWidth = 0.5;

async function downloadReportPdf(
  filename: string,
  document: TDocumentDefinitions,
  exportedAt: Date,
) {
  const [{ default: pdfmake }, { default: fonts }] = await Promise.all([
    import("pdfmake/build/pdfmake.js"),
    import("pdfmake/build/vfs_fonts.js"),
  ]);
  pdfmake.addVirtualFileSystem(fonts);
  const pdf = await pdfmake.createPdf(document).getBlob();
  downloadFile(reportFilename(filename, exportedAt, "pdf"), pdf);
}

export function exportStatisticsPdf(report: CommerceReport) {
  const exportedAt = new Date();
  return downloadReportPdf("cmid-bao-cao-thong-ke", buildStatisticsPdf(report, exportedAt), exportedAt);
}

export function exportAdminTablePdf(filename: string, sheet: AdminReportSheet) {
  const exportedAt = new Date();
  const { title, context, recordLabel, columns, rows } = sheet;
  const pageSize = columns.length > 10 ? "A3" : "A4";
  const pageWidth = pageSize === "A3" ? 1190.55 : 841.89;
  const contentWidth = pageWidth - 2 * pageSideMargin
    - columns.length * (2 * listCellPadding + tableLineWidth) - tableLineWidth;
  const totalWeight = columns.reduce((total, column) => total + column.width, 0);
  const widths = columns.map(({ width }) => contentWidth * width / totalWeight);
  const alignments = columns.map((column, index) =>
    column.align ?? (rows.some((row) => typeof row[index] === "number") ? "right" : "left"),
  );
  const reportRows = rows.map((row) => columns.map((column, index) => {
    const value = row[index];
    if (value instanceof Date) {
      const formatter = column.style?.numFmt === "dd/mm/yyyy" ? calendarDateFormat : localDateFormat;
      return formatter.format(value);
    }
    if (typeof value === "number") {
      return column.style?.numFmt === excelCurrencyFormat
        ? formatCurrency(value)
        : countFormat.format(value);
    }
    return value ?? "";
  }));
  // An unusually long order can span several pages. Keep ordinary rows intact.
  const keepRowsTogether = reportRows.every((row) =>
    row.every((value) => value.length <= 500 && value.split("\n").length <= 30),
  );
  const details = [
    context,
    `Xuất ngày ${formatReportTimestamp(exportedAt)} (giờ VN) · ${rows.length} ${recordLabel}`,
  ].filter(Boolean).join("\n");
  const document: TDocumentDefinitions = {
    ...reportDocument(title, details, [
      reportTable(
        null, columns.map(({ header }) => header), widths, reportRows, alignments,
        { horizontalPadding: listCellPadding, keepRowsTogether },
      ),
    ]),
    pageSize,
    pageOrientation: "landscape",
  };
  return downloadReportPdf(filename, document, exportedAt);
}

function reportDocument(title: string, details: string, sections: Content[]): TDocumentDefinitions {
  return {
    info: { title, author: "CMID" },
    pageSize: "A4",
    pageMargins: [pageSideMargin, 42, pageSideMargin, 45],
    defaultStyle: { font: "Roboto", fontSize: 10, color: "#26211B" },
    footer: (page, count) => ({
      margin: [pageSideMargin, 12, pageSideMargin, 0],
      fontSize: 8,
      color: "#62574A",
      columns: [{ text: "CMID" }, { text: `Trang ${page} / ${count}`, alignment: "right" }],
    }),
    content: [
      {
        table: {
          widths: ["*"],
          body: [[{
            text: title,
            fillColor: "#815E2B",
            color: "#FFFFFF",
            alignment: "center",
            fontSize: 17,
            bold: true,
            margin: [10, 10, 10, 10],
          }]],
        },
        layout: "noBorders",
      },
      {
        text: details,
        margin: [0, 9, 0, 14],
        color: "#62574A",
        lineHeight: 1.25,
      },
      ...sections,
    ],
  };
}

function buildStatisticsPdf(report: CommerceReport, exportedAt: Date): TDocumentDefinitions {
  return reportDocument(
    "BÁO CÁO & THỐNG KÊ KINH DOANH",
    `Kỳ báo cáo: ${report.period}\nXuất ngày ${formatReportTimestamp(exportedAt)} (giờ VN)`,
    [
      reportTable(
        "Tổng quan",
        ["Chỉ số", "Giá trị", "Diễn giải"],
        [143, 102, "*"],
        report.metrics.map(({ label, value, note, unit }) => [
          label,
          unit === "currency" ? formatCurrency(value) : unit === "percent"
            ? percentFormat.format(value)
            : countFormat.format(value),
          note,
        ]),
        ["left", "right", "left"],
      ),
      reportTable(
        "Phân bổ trạng thái đơn",
        ["Trạng thái", "Số đơn"],
        ["*", 86],
        report.statusRows.map(({ status, count }) => [status, countFormat.format(count)]),
        ["left", "right"],
      ),
      reportTable(
        "Sản phẩm dẫn đầu theo doanh số dòng hàng",
        ["Mã SKU", "Sản phẩm", "Số lượng", "Doanh số dòng hàng"],
        [112, "*", 54, 106],
        report.productRows.slice(0, 6).map(({ sku, name, quantity, revenue }) => [
          sku || "-", name, countFormat.format(quantity), formatCurrency(revenue),
        ]),
        ["left", "left", "right", "right"],
      ),
      reportTable(
        `Doanh thu theo ${revenueGroupingLabels[report.revenueGrouping]}`,
        ["Kỳ", "Số đơn", "Doanh thu thuần"],
        ["*", 86, 139],
        report.revenueRows.map(({ label, orders, revenue }) => [
          label, countFormat.format(orders), formatCurrency(revenue),
        ]),
        ["left", "right", "right"],
      ),
    ],
  );
}

function reportTable(
  title: string | null,
  headers: string[],
  widths: Array<number | "*">,
  rows: string[][],
  alignments: Alignment[],
  { horizontalPadding = tableCellPadding, keepRowsTogether = true } = {},
): Content {
  const titleRows: TableCell[][] = title ? [[
    { text: title, colSpan: headers.length, bold: true, fillColor: "#F3EBDB", color: "#5F411B" },
    ...headers.slice(1).map(() => ({})),
  ]] : [];
  const headerRow: TableCell[] = headers.map((text) => ({
    text, color: "#FFFFFF", fillColor: "#9A6D2F", bold: true,
  }));
  const dataRows: TableCell[][] = rows.map((row, rowIndex) =>
    row.map((text, columnIndex) => ({
      text,
      alignment: alignments[columnIndex],
      fillColor: rowIndex % 2 === 0 ? "#FFF9F1" : "#FFFFFF",
    })),
  );
  const emptyRow: TableCell[] = [
    { text: "Chưa có dữ liệu trong kỳ.", colSpan: headers.length, italics: true },
    ...headers.slice(1).map(() => ({})),
  ];
  return {
    margin: [0, 0, 0, 13],
    table: {
      headerRows: titleRows.length + 1,
      keepWithHeaderRows: 1,
      dontBreakRows: keepRowsTogether,
      widths,
      body: [...titleRows, headerRow, ...(dataRows.length ? dataRows : [emptyRow])],
    },
    layout: {
      hLineWidth: () => tableLineWidth,
      vLineWidth: () => tableLineWidth,
      hLineColor: () => "#E1D8CA",
      vLineColor: () => "#E1D8CA",
      paddingLeft: () => horizontalPadding,
      paddingRight: () => horizontalPadding,
      paddingTop: () => 5,
      paddingBottom: () => 5,
    },
  };
}
