import { readFileSync } from 'node:fs';
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import type { AdminOrder } from '../src/models/admin-workspace';
import { defaultSiteSettings } from '../src/services/site-settings.service';
import { makeOrderPrintData, printItemTotal, printTotals } from '../src/views/pages/admin/order-print/OrderPrintData';
import { buildSalesPdf } from '../src/views/pages/admin/order-print/SalesDocumentPdf';
import { buildSalesDocx } from '../src/views/pages/admin/order-print/SalesDocumentWord';

const base: AdminOrder = {
  id: 'CMID-TEST<&>', customer: 'Nguyễn Ánh', email: 'qa@example.test', phone: '0900000000', address: 'Địa chỉ tiếng Việt rất dài '.repeat(8),
  items: [{ productId: 1, name: 'Sản phẩm đã chốt <không lấy giá mới>', sku: 'SNAPSHOT-001', quantity: 2, unit: 'thùng', price: 200000, lineTotal: 400000, image: '' }],
  subtotal: 400000, discount: 20000, shippingFee: 10000, vat: 39000, total: 429000, confirmedPaidAmount: 0, refundedAmount: 0,
  paymentMethod: 'COD', paymentStatus: 'Chưa thanh toán', status: 'Chờ xác nhận', refunds: [], statusHistory: [], note: 'Ghi chú giữ nguyên', createdAt: '2026-12-13T00:00:00Z',
};
const options = { images: true, signature: true, note: true };
const template = Uint8Array.from(readFileSync('src/views/pages/admin/order-print/assets/cmid-sales-template.docx')).buffer;

const cases: Array<[string, Partial<AdminOrder>, string]> = [
  ['Chờ thanh toán', { status: 'Chờ thanh toán' }, '429.000 đ'],
  ['SePay', { paymentMethod: 'Chuyển khoản SePay', paymentStatus: 'Đã thanh toán', confirmedPaidAmount: 429000 }, '0 đ'],
  ['Casso', { paymentMethod: 'Chuyển khoản Casso', paymentStatus: 'Đã thanh toán', confirmedPaidAmount: 429000 }, '0 đ'],
  ['COD', {}, '429.000 đ'],
  ['Thanh toán thất bại', { paymentStatus: 'Thanh toán thất bại', status: 'Thanh toán thất bại' }, '429.000 đ'],
  ['Đã hủy', { status: 'Đã hủy' }, 'Không áp dụng'],
  ['Hoàn tiền một phần', { paymentStatus: 'Hoàn tiền một phần', confirmedPaidAmount: 429000, refundedAmount: 100000 }, 'Chưa cập nhật'],
  ['Hoàn tiền toàn bộ', { paymentStatus: 'Đã hoàn tiền', confirmedPaidAmount: 429000, refundedAmount: 429000 }, 'Chưa cập nhật'],
];

describe('one snapshot across PDF and Word', () => {
  it('shows the same eight payment lines on A4, thermal PDFs and Word without exposing net receipts', async () => {
    const data = makeOrderPrintData({ ...base, confirmedPaidAmount: 429000, refundedAmount: 100000, paymentStatus: 'Hoàn tiền một phần' }, defaultSiteSettings, '', new Date());
    const labels = ['Tạm tính', 'Giảm giá', 'Phí vận chuyển', 'Thuế VAT', 'Tổng thanh toán', 'Đã thanh toán', 'Đã hoàn tiền', 'Còn phải thanh toán'];
    expect(printTotals(data).map(([label]) => label)).toEqual(labels);
    expect(data.net).toBe(329000);
    for (const paper of ['A4', 'K80', 'K58'] as const) {
      const pdf = JSON.stringify(buildSalesPdf(data, paper, options));
      for (const label of labels) expect(pdf).toContain(label);
      expect(pdf).not.toContain('Thu ròng');
    }
    const zip = await JSZip.loadAsync(await buildSalesDocx(data, options, { items: {} }, template));
    const xml = await zip.file('word/document.xml')!.async('string');
    const text = new DOMParser().parseFromString(xml, 'application/xml').documentElement.textContent ?? '';
    for (const label of labels) expect(text).toContain(label);
    expect(text).not.toContain('Thu ròng');
  });
  it('prefers the saved line amount and does not infer debt from a legacy refund status with missing amounts', () => {
    expect(printItemTotal({ ...base.items[0], lineTotal: 350000 })).toBe('350.000 đ');
    const data = makeOrderPrintData({ ...base, paymentStatus: 'Hoàn tiền một phần', refundedAmount: 0 }, defaultSiteSettings, '', new Date());
    expect(data.due).toBeUndefined();
  });
  it.each(cases)('%s keeps confirmed receipts, refunds and outstanding obligations consistent', async (_name, patch, due) => {
    const order = { ...base, ...patch }, before = structuredClone(order);
    const data = makeOrderPrintData(order, defaultSiteSettings, 'Nhân viên', new Date('2026-12-13T01:00:00Z'));
    expect(printTotals(data).at(-1)).toEqual(['Còn phải thanh toán', due]);
    const pdf = JSON.stringify(buildSalesPdf(data, 'A4', options));
    const zip = await JSZip.loadAsync(await buildSalesDocx(data, options, { items: {} }, template));
    const xml = await zip.file('word/document.xml')!.async('string');
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    expect(doc.querySelector('parsererror')).toBeNull();
    expect(doc.documentElement.textContent).toContain(order.customer);
    expect(doc.documentElement.textContent).toContain(order.items[0].name);
    expect(doc.documentElement.textContent).toContain(due);
    expect(pdf).toContain(order.items[0].name);
    expect(pdf).toContain(due);
    expect(pdf).not.toContain('........');
    expect(doc.documentElement.textContent).not.toContain('........');
    expect(xml).toContain('w:tblHeader'); expect(xml).toContain('w:cantSplit');
    expect(doc.documentElement.textContent?.match(/CẢM ƠN QUÝ KHÁCH!/g)).toHaveLength(1);
    expect(order).toEqual(before);
  });

  it('has a last-page-only PDF footer, A4 portrait and content-driven thermal lengths', () => {
    const data = makeOrderPrintData(base, defaultSiteSettings, '', new Date());
    const a4 = buildSalesPdf(data, 'A4', options);
    expect(a4.pageSize).toBe('A4');
    if (typeof a4.footer !== 'function') throw new Error('Missing last-page footer');
    expect(JSON.stringify(a4.footer(1, 2, { width: 595, height: 842, orientation: 'portrait' }))).not.toContain('CẢM ƠN');
    expect(JSON.stringify(a4.footer(2, 2, { width: 595, height: 842, orientation: 'portrait' }))).toContain('CẢM ƠN');
    for (const paper of ['K80', 'K58'] as const) {
      const pdf = buildSalesPdf(data, paper, options);
      expect(pdf.pageSize).toEqual({ width: (paper === 'K80' ? 80 : 58) * 72 / 25.4, height: 'auto' });
      expect(pdf.footer).toBeUndefined();
    }
  });

  it('omits signatures and notes on request and embeds uniform PNG snapshots without the original sample data', async () => {
    const data = makeOrderPrintData(base, defaultSiteSettings, '', new Date());
    const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l4cAAAAASUVORK5CYII=';
    const zip = await JSZip.loadAsync(await buildSalesDocx(data, { images: true, signature: false, note: false }, { items: { 0: png } }, template));
    const xml = await zip.file('word/document.xml')!.async('string');
    expect(xml).not.toContain('Người mua hàng'); expect(xml).not.toContain(base.note);
    expect(xml).toContain('cx="432000"');
    expect(zip.file('word/media/cmid-item-0.png')).not.toBeNull();
    expect(zip.file('docProps/thumbnail.jpeg')).toBeNull();
    const templateZip = await JSZip.loadAsync(template);
    expect((await templateZip.file('word/document.xml')!.async('string')).replace(/<[^>]+>/g, '').trim()).toBe('');
  });
});

it('generates the actual browser PDF with embedded Arial and downloads a valid Word package', async () => {
  const { vi } = await import('vitest');
  const { createSalesPdf, createSalesWord } = await import('../src/views/pages/admin/order-print/SalesDocumentExport');
  const fetchFile = vi.fn(async (url: string) => {
    const name = String(url).split('/').pop()!.split('?')[0];
    const bytes = Uint8Array.from(readFileSync(`src/views/pages/admin/order-print/assets/${name}`)).buffer;
    return { ok: true, arrayBuffer: async () => bytes };
  });
  vi.stubGlobal('fetch', fetchFile);
  try {
    const data = makeOrderPrintData(base, defaultSiteSettings, 'CMID QA', new Date());
    const pdf = await createSalesPdf(data, 'A4', options, { items: {} });
    expect(pdf.type).toBe('application/pdf'); expect(pdf.size).toBeGreaterThan(1000);
    const word = await createSalesWord(data, options, { items: {} });
    expect(word.type).toContain('wordprocessingml.document'); expect(word.size).toBeGreaterThan(1000);
    expect(fetchFile.mock.calls.some(([url]) => String(url).includes('Arial.ttf'))).toBe(true);
  } finally { vi.unstubAllGlobals(); }
});
