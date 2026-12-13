import { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { FilePdfIcon, FileDocIcon, SpinnerGapIcon, MinusIcon, PlusIcon, PrinterIcon, XIcon } from '@phosphor-icons/react';
import type { AdminOrder } from '../../../../models/admin-workspace';
import { AdminAuthContext } from '../../../../controllers/state/QuanTriAuthContext';
import { SiteSettingsContext } from '../../../../controllers/state/useThongTinWebsite';
import { defaultSiteSettings } from '../../../../services/site-settings.service';
import type { PublicSiteSettings } from '../../../../services/site-settings.service';
import { AdminModalPortal } from '../ThanhPhanCoBanQuanTri';
import { makeOrderPrintData } from './OrderPrintData';
import { OrderPrintDocument, type Paper } from './OrderPrintDocument';
import type { PrintAssets } from './SalesDocumentPdf';
import './order-print-document.css';
import './order-print-preview.css';

const papers: { value: Paper; title: string; description: string }[] = [
  { value: 'A4', title: 'A4', description: '210 × 297 mm · Phiếu bán hàng' },
  { value: 'K80', title: 'Bill K80', description: '80 mm · Máy in nhiệt' },
  { value: 'K58', title: 'Bill K58', description: '58 mm · Máy in nhiệt nhỏ' },
];
const zooms = [0.5, 0.75, 1, 1.25, 1.5, 2];

export function OrderPrintPreview({ order, onClose }: { order: AdminOrder; onClose: () => void }) {
  const auth = useContext(AdminAuthContext);
  const site = useContext(SiteSettingsContext);
  const [printedAt] = useState(() => new Date());
  // Polling replaces the order object even when none of its values changed.
  // Keep the print snapshot stable in that case, but rebuild it for real edits.
  const orderSnapshot = JSON.stringify(order);
  const companySnapshot = JSON.stringify(site?.settings ?? defaultSiteSettings);
  const printedBy = auth?.adminUser?.name ?? '';
  const data = useMemo(() => makeOrderPrintData(
    JSON.parse(orderSnapshot) as AdminOrder,
    JSON.parse(companySnapshot) as PublicSiteSettings,
    printedBy,
    printedAt,
  ), [orderSnapshot, companySnapshot, printedBy, printedAt]);
  const [paper, setPaper] = useState<Paper>(() => {
    try { const saved = localStorage.getItem('cmid-order-print-paper'); return saved === 'K80' || saved === 'K58' ? saved : 'A4'; } catch { return 'A4'; }
  });
  const [options, setOptions] = useState({ images: true, signature: true, note: true });
  const hasNote = Boolean(order.note?.trim());
  const [zoom, setZoom] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const canvas = useRef<HTMLDivElement>(null);
  const [pdf, setPdf] = useState<{ blob: Blob; url: string; assets: PrintAssets; data: typeof data; paper: Paper; options: typeof options } | null>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onClose(); }
      if (event.key === 'Tab') {
        const dialog = closeRef.current?.closest('[role="dialog"]');
        const focusable = dialog?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), [tabindex="0"]');
        if (!focusable?.length) return;
        const first = focusable[0], last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => { document.removeEventListener('keydown', onKey, true); previous?.focus(); };
  }, [onClose]);
  useEffect(() => {
    let active = true, objectUrl = '';
    void (async () => {
      try {
        const exporter = await import('./SalesDocumentExport');
        if (!active) return;
        setError('');
        const assets = await exporter.loadPrintAssets(data, { ...options, images: paper === 'A4' && options.images });
        const blob = await exporter.createSalesPdf(data, paper, options, assets);
        if (!active) return;
        objectUrl = URL.createObjectURL(blob);
        setPdf({ blob, url: objectUrl, assets, data, paper, options });
      } catch (cause) { if (active) setError(cause instanceof Error ? cause.message : 'Không tạo được bản xem trước.'); }
    })();
    return () => { active = false; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [data, paper, options]);
  const ready = pdf?.data === data && pdf?.paper === paper && pdf?.options === options;
  function choosePaper(next: Paper) { setPaper(next); try { localStorage.setItem('cmid-order-print-paper', next); } catch { /* Storage is optional. */ } }
  function changeZoom(direction: number) {
    const next = direction > 0 ? zooms.find(value => value > zoom + 0.001) : [...zooms].reverse().find(value => value < zoom - 0.001);
    if (next) setZoom(next);
  }
  async function exportDocument(action: 'print' | 'pdf' | 'word') {
    if (busy || !ready || !pdf) return;
    setBusy(true); setError('');
    try {
      const exporter = await import('./SalesDocumentExport');
      if (action === 'print') await exporter.printSalesPdf(pdf.url);
      else if (action === 'pdf') exporter.downloadSalesFile(pdf.blob, order.id, paper, 'pdf');
      else exporter.downloadSalesFile(await exporter.createSalesWord(data, options, pdf.assets), order.id, paper, 'docx');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Không xuất được chứng từ. Vui lòng thử lại.'); }
    finally { setBusy(false); }
  }
  return <AdminModalPortal><div className="admin-dialog-backdrop admin-dialog-backdrop--nested order-print-backdrop" onMouseDown={onClose}>
    <section className="admin-dialog order-print-dialog" role="dialog" aria-modal="true" aria-labelledby="order-print-title" onMouseDown={event => event.stopPropagation()}>
      <header><div><h2 id="order-print-title"><PrinterIcon size={22} /> Xem trước bản in</h2><p>Đơn hàng {order.id}</p></div><button ref={closeRef} type="button" onClick={onClose} aria-label="Đóng xem trước"><XIcon size={19}/></button></header>
      <div className="order-print-layout"><div className="order-print-workspace">
        <div className="order-print-toolbar" aria-label="Công cụ xem trước"><button type="button" onClick={() => changeZoom(-1)} aria-label="Thu nhỏ"><MinusIcon /></button><output>{Math.round(zoom * 100)}%</output><button type="button" onClick={() => changeZoom(1)} aria-label="Phóng to"><PlusIcon /></button><button type="button" onClick={() => setZoom(Math.max(.25, Math.min(2, ((canvas.current?.clientWidth ?? 842) - 48) / (paper === 'A4' ? 794 : paper === 'K80' ? 302 : 219))))}>Vừa màn hình</button><button type="button" onClick={() => setZoom(1)}>100%</button></div>
        <div className="order-print-canvas" ref={canvas}>
          {ready && pdf ? <iframe className="order-print-pdf" title={`Xem trước PDF ${paper} — ${order.id}`} src={`${pdf.url}#toolbar=0&navpanes=0&zoom=${Math.round(zoom * 100)}`} /> : <p className="order-print-progress" role="status">{error ? 'Bản xem trước chưa sẵn sàng.' : <><SpinnerGapIcon size={22} /> Đang tạo và phân trang chứng từ…</>}</p>}
          <div className="sr-only"><OrderPrintDocument data={data} paper={paper} options={{ ...options, images: false }} /></div>
        </div>
      </div><aside className="order-print-settings"><h3>Cấu hình bản in</h3><fieldset><legend>Khổ giấy</legend>{papers.map(item => <label className="order-print-choice" key={item.value}><input type="radio" name="order-print-paper" disabled={busy} checked={paper === item.value} onChange={() => choosePaper(item.value)} /><span><strong>{item.title}</strong><small>{item.description}</small></span></label>)}</fieldset>{(paper === 'A4' || hasNote) && <fieldset><legend>Nội dung</legend>{paper === 'A4' && <><label className="order-print-check"><input type="checkbox" disabled={busy} checked={options.images} onChange={event => setOptions({ ...options, images: event.target.checked })}/> Hình ảnh sản phẩm</label><label className="order-print-check"><input type="checkbox" disabled={busy} checked={options.signature} onChange={event => setOptions({ ...options, signature: event.target.checked })}/> Khu vực chữ ký</label></>}{hasNote && <label className="order-print-check"><input type="checkbox" disabled={busy} checked={options.note} onChange={event => setOptions({ ...options, note: event.target.checked })}/> Ghi chú đơn hàng</label>}</fieldset>}<p className="order-print-hint">Xem trước, PDF và in trực tiếp dùng cùng một tệp đã phân trang. Bill nhiệt có chiều dài theo nội dung; chọn đúng khổ 80 mm hoặc 58 mm khi in.</p></aside></div>
      {error && <p role="alert" className="admin-form-error">{error}</p>}
      <footer><p>Phiếu bán hàng không thay thế hóa đơn điện tử VAT.</p><button className="admin-button" type="button" onClick={onClose}>Đóng</button><button className="admin-button" type="button" disabled={busy || !ready} onClick={() => void exportDocument('pdf')}><FilePdfIcon size={17}/> Tải PDF</button>{paper === 'A4' && <button className="admin-button" type="button" disabled={busy || !ready} onClick={() => void exportDocument('word')}><FileDocIcon size={17}/> Tải Word</button>}<button className="admin-button admin-button--primary" type="button" disabled={busy || !ready} onClick={() => void exportDocument('print')}><PrinterIcon size={17}/> {busy ? 'Đang xử lý…' : 'In ngay'}</button></footer>
    </section></div></AdminModalPortal>;
}
