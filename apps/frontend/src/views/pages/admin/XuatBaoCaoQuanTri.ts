import { exportAdminExcel, type AdminReportSheet } from "./BaoCaoExcelQuanTri";
import { exportAdminTablePdf } from "./BaoCaoPdfQuanTri";
import type { ReportFormat } from "./DuLieuBaoCaoQuanTri";

export function exportAdminTableReport(
  format: ReportFormat,
  filename: string,
  sheet: AdminReportSheet,
) {
  return format === "pdf"
    ? exportAdminTablePdf(filename, sheet)
    : exportAdminExcel(filename, [sheet]);
}
