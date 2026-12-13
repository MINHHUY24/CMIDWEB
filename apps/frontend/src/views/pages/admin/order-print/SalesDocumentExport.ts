import regular from './assets/Arial.ttf?url';
import bold from './assets/Arial-Bold.ttf?url';
import italic from './assets/Arial-Italic.ttf?url';
import boldItalic from './assets/Arial-BoldItalic.ttf?url';
import templateUrl from './assets/cmid-sales-template.docx?url';
import { buildSalesPdf, type PrintAssets } from './SalesDocumentPdf';
import { buildSalesDocx } from './SalesDocumentWord';
import type { OrderPrintData } from './OrderPrintData';
import type { Paper, PrintOptions } from './OrderPrintDocument';

async function productImage(url: string): Promise<string | undefined> {
  try {
    const parsed = new URL(url, window.location.href);
    if (!['http:', 'https:', 'data:'].includes(parsed.protocol)) return;
    if (parsed.protocol === 'data:' && !url.startsWith('data:image/')) return;
    const response = await fetch(parsed, { credentials: 'omit', signal: AbortSignal.timeout(5000) });
    if (!response.ok) return;
    const blob = await response.blob();
    if (!blob.type.startsWith('image/') || blob.size > 5 * 1024 * 1024) return;
    const bitmap = await createImageBitmap(blob);
    const canvas = document.createElement('canvas'); canvas.width = 128; canvas.height = 128;
    const context = canvas.getContext('2d');
    if (!context) { bitmap.close(); return; }
    const scale = Math.min(128 / bitmap.width, 128 / bitmap.height);
    context.drawImage(bitmap, (128 - bitmap.width * scale) / 2, (128 - bitmap.height * scale) / 2, bitmap.width * scale, bitmap.height * scale);
    bitmap.close(); return canvas.toDataURL('image/png');
  } catch { return undefined; }
}

export async function loadPrintAssets(data: OrderPrintData, options: PrintOptions): Promise<PrintAssets> {
  const assets: PrintAssets = { items: {} };
  if (!options.images) return assets;
  const pending = new Map<string, Promise<string | undefined>>();
  for (let index = 0; index < data.order.items.length; index += 4) {
    await Promise.all(data.order.items.slice(index, index + 4).map(async (item, offset) => {
      if (!item.image) return;
      if (!pending.has(item.image)) pending.set(item.image, productImage(item.image));
      const image = await pending.get(item.image);
      if (image) assets.items[index + offset] = image;
    }));
  }
  return assets;
}

let fontsReady: Promise<void> | undefined;
export async function createSalesPdf(data: OrderPrintData, paper: Paper, options: PrintOptions, assets: PrintAssets): Promise<Blob> {
  const { default: pdfmake } = await import('pdfmake/build/pdfmake.js');
  fontsReady ??= (async () => {
    const files = await Promise.all([regular, bold, italic, boldItalic].map(async (url, index) => {
      const response = await fetch(url); if (!response.ok) throw new Error('Không tải được font Arial. Vui lòng thử lại.');
      const bytes = new Uint8Array(await response.arrayBuffer());
      let binary = ''; for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
      return [`CMID-Arial-${index}.ttf`, btoa(binary)] as const;
    }));
    pdfmake.addVirtualFileSystem(Object.fromEntries(files));
    pdfmake.addFonts({ Arial: { normal: 'CMID-Arial-0.ttf', bold: 'CMID-Arial-1.ttf', italics: 'CMID-Arial-2.ttf', bolditalics: 'CMID-Arial-3.ttf' } });
  })().catch(cause => { fontsReady = undefined; throw cause; });
  await fontsReady;
  return pdfmake.createPdf(buildSalesPdf(data, paper, options, assets)).getBlob();
}

export async function createSalesWord(data: OrderPrintData, options: PrintOptions, assets: PrintAssets): Promise<Blob> {
  const response = await fetch(templateUrl); if (!response.ok) throw new Error('Không tải được mẫu Word CMID.');
  const bytes = await buildSalesDocx(data, options, assets, await response.arrayBuffer());
  return new Blob([new Uint8Array(bytes)], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
}

export function downloadSalesFile(blob: Blob, orderId: string, paper: Paper, extension: 'pdf' | 'docx') {
  const url = URL.createObjectURL(blob), link = document.createElement('a');
  link.href = url; link.download = `CMID-${orderId.replace(/[^\p{L}\p{N}_-]/gu, '_')}-${paper}.${extension}`;
  document.body.append(link); link.click(); link.remove(); window.setTimeout(() => URL.revokeObjectURL(url), 60000);
}

export async function printSalesPdf(url: string): Promise<void> {
  const frame = document.createElement('iframe'); frame.title = 'In chứng từ CMID';
  Object.assign(frame.style, { position: 'fixed', width: '1px', height: '1px', left: '-10000px', border: '0' });
  try {
    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => reject(new Error('Không mở được bản in PDF. Hãy tải PDF để in.')), 15000);
      frame.onload = () => { window.clearTimeout(timer); resolve(); }; frame.onerror = () => { window.clearTimeout(timer); reject(new Error('Không mở được bản in PDF.')); };
      frame.src = url; document.body.append(frame);
    });
    if (!frame.contentWindow) throw new Error('Trình duyệt không hỗ trợ in PDF trực tiếp. Hãy tải PDF để in.');
    frame.contentWindow.addEventListener('afterprint', () => frame.remove(), { once: true });
    frame.contentWindow.focus(); frame.contentWindow.print();
    window.setTimeout(() => frame.remove(), 120000);
  } catch (cause) { frame.remove(); throw cause; }
}
