import { DownloadSimpleIcon } from "@phosphor-icons/react";
import { useState } from "react";
import type { ReportFormat } from "./DuLieuBaoCaoQuanTri";
import { useAdminCopy } from "./NguCanhNgonNguQuanTri";
import { AdminSelect } from "./ThanhPhanCoBanQuanTri";

const exportFormats = [
  { value: "excel", label: "Excel (.xlsx)" },
  { value: "pdf", label: "PDF (.pdf)" },
];

export function AdminExportButton({
  disabled = false,
  onExport,
  onError,
}: {
  disabled?: boolean;
  onExport: (format: ReportFormat) => Promise<void>;
  onError: (message: string) => void;
}) {
  const { t } = useAdminCopy();
  const [isExporting, setIsExporting] = useState(false);

  async function handleExport(format: ReportFormat) {
    if (disabled || isExporting) return;
    setIsExporting(true);
    try {
      await onExport(format);
    } catch {
      onError(t(format === "pdf"
        ? "Không thể tạo file PDF. Vui lòng thử lại."
        : "Không thể tạo file Excel. Vui lòng thử lại."));
    } finally {
      setIsExporting(false);
    }
  }

  return (
    <AdminSelect
      className="admin-inline-select admin-export-select"
      aria-label={t("Xuất Excel/PDF")}
      disabled={disabled || isExporting}
      value=""
      options={exportFormats}
      onChange={(format) => {
        if (format === "excel" || format === "pdf") void handleExport(format);
      }}
      triggerContent={
        <>
          <DownloadSimpleIcon size={17} weight="bold" aria-hidden="true" />
          {t(isExporting ? "Đang tạo file..." : "Xuất Excel/PDF")}
        </>
      }
    />
  );
}
