import { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { FilePdfIcon, MinusIcon, PlusIcon, PrinterIcon, XIcon } from '@phosphor-icons/react';
import type { AdminOrder } from '../../../../models/admin-workspace';
import { AdminAuthContext } from '../../../../controllers/state/QuanTriAuthContext';
import { SiteSettingsContext } from '../../../../controllers/state/useThongTinWebsite';
import { defaultSiteSettings } from '../../../../services/site-settings.service';
import { AdminModalPortal } from '../ThanhPhanCoBanQuanTri';
import { makeOrderPrintData } from './OrderPrintData';
import { OrderPrintDocument, type Paper } from './OrderPrintDocument';
import documentStyles from './order-print-document.css?raw';
import './order-print-document.css';
import './order-print-preview.css';

const papers: { value: Paper; title: string; description: string }[] = [
  { value: 'A4', title: 'A4', description: '210 × 297 mm · Phiếu bán hàng' },
  { value: 'K80', title: 'Bill K80', description: '80 mm · Máy in nhiệt' },
  { value: 'K58', title: 'Bill K58', description: '58 mm · Máy in nhiệt nhỏ' },
];
const zooms = [0.5, 0.75, 1, 1.25, 1.5, 2];

async function printDocument(source: HTMLElement, paper: Paper) {
  const frame = document.createElement('iframe');
  frame.title = 'Bản in phiếu bán hàng';
  Object.assign(frame.style, { position: 'fixed', width: '1px', height: '1px', left: '-10000px', top: '0', border: '0' });
  document.body.appendChild(frame);
  const doc = frame.contentDocument;
  const target = frame.contentWindow;
  if (!doc || !target) { frame.remove(); throw new Error('Không thể mở bản in. Vui lòng thử lại.'); }
  try {
    doc.open(); doc.write('<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>Phiếu bán hàng</title></head><body></body></html>'); doc.close();
    const style = doc.createElement('style');
    style.textContent = `${documentStyles}\n@page { ${paper === 'A4' ? 'size: 210mm 297mm;' : ''} margin: 0; }\nhtml,body { margin:0; padding:0; background:white; } @media print { .op-document { box-shadow:none; } }`;
    doc.head.appendChild(style);
    doc.body.appendChild(source.cloneNode(true));
    const images = Array.from(doc.images);
    await Promise.all(images.map(image => image.complete ? Promise.resolve() : new Promise<void>(resolve => {
      const done = () => resolve(); image.addEventListener('load', done, { once: true }); image.addEventListener('error', done, { once: true });
      setTimeout(done, 5000);
    })));
    if (doc.fonts) await Promise.race([doc.fonts.ready, new Promise(resolve => setTimeout(resolve, 3000))]);
    target.addEventListener('afterprint', () => frame.remove(), { once: true });
    target.focus(); target.print();
    setTimeout(() => frame.remove(), 120000);
  } catch (error) { frame.remove(); throw error; }
}

export function OrderPrintPreview({ order, onClose }: { order: AdminOrder; onClose: () => void }) {
  const auth = useContext(AdminAuthContext);
  const site = useContext(SiteSettingsContext);
  const [printedAt, setPrintedAt] = useState(() => new Date());
  const data = useMemo(() => makeOrderPrintData(order, site?.settings ?? defaultSiteSettings, auth?.adminUser?.name ?? '', printedAt), [order, site, auth, printedAt]);
  const [paper, setPaper] = useState<Paper>(() => {
    try { const saved = localStorage.getItem('cmid-order-print-paper'); return saved === 'K80' || saved === 'K58' ? saved : 'A4'; } catch { return 'A4'; }
  });
  const [options, setOptions] = useState({ images: true, signature: true, note: true });
  const [zoom, setZoom] = useState(1);
  const [size, setSize] = useState({ width: 794, height: 1123 });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const canvas = useRef<HTMLDivElement>(null);
  const documentRef = useRef<HTMLDivElement>(null);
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
    const node = documentRef.current?.firstElementChild as HTMLElement | null;
    if (!node) return;
    const measure = () => setSize({ width: node.offsetWidth, height: node.offsetHeight });
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure); observer.observe(node); return () => observer.disconnect();
  }, [paper, options, order]);
  function choosePaper(next: Paper) { setPaper(next); try { localStorage.setItem('cmid-order-print-paper', next); } catch { /* Storage is optional. */ } }
  function changeZoom(direction: number) {
    const next = direction > 0 ? zooms.find(value => value > zoom + 0.001) : [...zooms].reverse().find(value => value < zoom - 0.001);
    if (next) setZoom(next);
  }
  async function print() {
    if (busy) return;
    flushSync(() => setPrintedAt(new Date()));
    const node = documentRef.current?.firstElementChild as HTMLElement | null;
    if (!node) return;
    setBusy(true); setError('');
    try { await printDocument(node, paper); } catch { setError('Không thể mở hộp thoại in. Vui lòng thử lại.'); } finally { setBusy(false); }
  }
  return <AdminModalPortal><div className="admin-dialog-backdrop admin-dialog-backdrop--nested order-print-backdrop" onMouseDown={onClose}>
    <section className="admin-dialog order-print-dialog" role="dialog" aria-modal="true" aria-labelledby="order-print-title" onMouseDown={event => event.stopPropagation()}>
      <header><div><h2 id="order-print-title"><PrinterIcon size={22} /> Xem trước bản in</h2><p>Đơn hàng {order.id}</p></div><button ref={closeRef} type="button" onClick={onClose} aria-label="Đóng xem trước"><XIcon size={19}/></button></header>
      <div className="order-print-layout"><div className="order-print-workspace">
        <div className="order-print-toolbar" aria-label="Công cụ xem trước"><button type="button" onClick={() => changeZoom(-1)} aria-label="Thu nhỏ"><MinusIcon /></button><output>{Math.round(zoom * 100)}%</output><button type="button" onClick={() => changeZoom(1)} aria-label="Phóng to"><PlusIcon /></button><button type="button" onClick={() => setZoom(Math.max(.25, Math.min(2, ((canvas.current?.clientWidth ?? size.width) - 48) / size.width)))}>Vừa màn hình</button><button type="button" onClick={() => setZoom(1)}>100%</button></div>
        <div className="order-print-canvas" ref={canvas}><div className="order-print-paper-space" style={{ width: size.width * zoom, height: size.height * zoom }}><div className="order-print-paper" ref={documentRef} style={{ transform: `scale(${zoom})`, width: size.width }}><OrderPrintDocument data={data} paper={paper} options={options}/></div></div></div>
      </div><aside className="order-print-settings"><h3>Cấu hình bản in</h3><fieldset><legend>Khổ giấy</legend>{papers.map(item => <label className="order-print-choice" key={item.value}><input type="radio" name="order-print-paper" checked={paper === item.value} onChange={() => choosePaper(item.value)} /><span><strong>{item.title}</strong><small>{item.description}</small></span></label>)}</fieldset><fieldset><legend>Nội dung</legend>{paper === 'A4' && <><label className="order-print-check"><input type="checkbox" checked={options.images} onChange={event => setOptions({ ...options, images: event.target.checked })}/> Hình ảnh sản phẩm</label><label className="order-print-check"><input type="checkbox" checked={options.signature} onChange={event => setOptions({ ...options, signature: event.target.checked })}/> Khu vực chữ ký</label></>}<label className="order-print-check"><input type="checkbox" checked={options.note} onChange={event => setOptions({ ...options, note: event.target.checked })}/> Ghi chú đơn hàng</label></fieldset><p className="order-print-hint">Bản in dùng dữ liệu đã lưu của đơn hàng. Với máy in nhiệt, hãy chọn đúng khổ giấy trong hộp thoại máy in.</p></aside></div>
      {error && <p role="alert" className="admin-form-error">{error}</p>}
      <footer><p>Để lưu PDF, chọn “Lưu dưới dạng PDF” trong hộp thoại in.</p><button className="admin-button" type="button" onClick={onClose}>Đóng</button><button className="admin-button" type="button" disabled={busy} onClick={() => void print()}><FilePdfIcon size={17}/> LƯU PDF</button><button className="admin-button admin-button--primary" type="button" disabled={busy} onClick={() => void print()}><PrinterIcon size={17}/> IN NGAY</button></footer>
    </section></div></AdminModalPortal>;
}
