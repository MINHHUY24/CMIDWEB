import { cleanup, fireEvent, render, screen, within, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdminOrder } from '../src/models/admin-workspace';
import { defaultSiteSettings } from '../src/services/site-settings.service';
import { makeOrderPrintData } from '../src/views/pages/admin/order-print/OrderPrintData';
import { OrderPrintPreview } from '../src/views/pages/admin/order-print/OrderPrintPreview';

const exporter = vi.hoisted(() => ({ loadPrintAssets: vi.fn(), createSalesPdf: vi.fn(), createSalesWord: vi.fn(), downloadSalesFile: vi.fn(), printSalesPdf: vi.fn(), revoke: vi.fn() }));
vi.mock('../src/views/pages/admin/order-print/SalesDocumentExport', () => exporter);
beforeEach(() => {
  exporter.loadPrintAssets.mockResolvedValue({ items: {} });
  exporter.createSalesPdf.mockResolvedValue(new Blob(['same snapshot'], { type: 'application/pdf' }));
  exporter.createSalesWord.mockResolvedValue(new Blob(['docx']));
  exporter.printSalesPdf.mockResolvedValue(undefined);
  vi.stubGlobal('URL', class extends URL { static createObjectURL() { return 'blob:cmid-preview'; } static revokeObjectURL = exporter.revoke; });
});

const order: AdminOrder = {
  id: 'DH-123', customer: 'Nguyễn An', email: 'an@example.test', phone: '0900123456', address: 'Địa chỉ nhận hàng dài',
  items: [{ productId: 1, name: 'Sản phẩm đã lưu', sku: 'SKU-1', price: 200000, lineTotal: 400000, quantity: 2, unit: 'thùng', image: '' }],
  subtotal: 400000, discount: 20000, shippingFee: 10000, vat: 39000, total: 429000,
  confirmedPaidAmount: 0, refundedAmount: 0, paymentMethod: 'COD', paymentStatus: 'Chưa thanh toán', status: 'Chờ xác nhận',
  refunds: [], statusHistory: [], note: 'Giao giờ hành chính', createdAt: '2026-12-01T00:00:00Z',
};
afterEach(() => { cleanup(); localStorage.clear(); vi.resetAllMocks(); vi.unstubAllGlobals(); });

describe('print data', () => {
  it('does not convert pending refunds into completed refunds or a new debt', () => {
    const data = makeOrderPrintData({ ...order, confirmedPaidAmount: 429000, paymentStatus: 'Đã thanh toán', refunds: [{ id: 'r', orderId: order.id, customer: order.customer, reason: '', amount: 100000, status: 'Đang hoàn tiền', createdAt: order.createdAt }] }, defaultSiteSettings, 'Nhân viên', new Date());
    expect(data.paid).toBe(429000); expect(data.refunded).toBe(0); expect(data.net).toBe(429000); expect(data.due).toBeUndefined();
  });
  it('does not infer a debt for cancelled or refunded orders and handles missing data', () => {
    const cancelled = makeOrderPrintData({ ...order, status: 'Đã hủy', confirmedPaidAmount: 0 }, defaultSiteSettings, '', new Date());
    expect(cancelled.due).toBeUndefined(); expect(cancelled.printedBy).toBe('Chưa cập nhật');
    const refunded = makeOrderPrintData({ ...order, status: 'Đã trả hàng', confirmedPaidAmount: 429000, refundedAmount: 100000, paymentStatus: 'Hoàn tiền một phần' }, defaultSiteSettings, 'A', new Date());
    expect(refunded.net).toBe(329000); expect(refunded.due).toBeUndefined();
    const unknown = makeOrderPrintData({ ...order, confirmedPaidAmount: undefined }, defaultSiteSettings, 'A', new Date());
    expect(unknown.paid).toBeUndefined(); expect(unknown.due).toBeUndefined();
  });
});

describe('print preview', () => {
  it('hides the note option when the order has no note, including on thermal paper', () => {
    render(<OrderPrintPreview order={{ ...order, note: '   ' }} onClose={vi.fn()} />);
    expect(screen.queryByLabelText('Ghi chú đơn hàng')).toBeNull();
    expect(screen.getByLabelText('Hình ảnh sản phẩm')).toBeTruthy();
    fireEvent.click(screen.getByRole('radio', { name: /Bill K80/ }));
    expect(screen.queryByLabelText('Ghi chú đơn hàng')).toBeNull();
    expect(screen.queryByText('Nội dung')).toBeNull();
  });
  it('keeps the existing PDF during identical order refreshes and updates it when the order changes', async () => {
    const close = vi.fn();
    const { rerender } = render(<OrderPrintPreview order={order} onClose={close} />);
    const preview = await screen.findByTitle(`Xem trước PDF A4 — ${order.id}`);
    expect(exporter.createSalesPdf).toHaveBeenCalledTimes(1);
    rerender(<OrderPrintPreview order={structuredClone(order)} onClose={close} />);
    expect(screen.getByTitle(`Xem trước PDF A4 — ${order.id}`)).toBe(preview);
    expect(exporter.createSalesPdf).toHaveBeenCalledTimes(1);
    rerender(<OrderPrintPreview order={{ ...order, customer: 'Khách đã cập nhật' }} onClose={close} />);
    await waitFor(() => expect(exporter.createSalesPdf).toHaveBeenCalledTimes(2));
    expect(await screen.findByText(/Khách đã cập nhật/)).toBeTruthy();
  });
  it('switches formats and content without changing the order', () => {
    const before = structuredClone(order); const close = vi.fn();
    render(<OrderPrintPreview order={order} onClose={close} />);
    const dialog = screen.getByRole('dialog', { name: 'Xem trước bản in' });
    expect(within(dialog).getByText('Sản phẩm đã lưu')).toBeTruthy();
    expect(within(dialog).getAllByText('400.000 đ')).toHaveLength(2);
    expect(within(dialog).getByText('Giao giờ hành chính', { exact: false })).toBeTruthy();
    fireEvent.click(screen.getByRole('radio', { name: /Bill K80/ }));
    expect(dialog.querySelector('.op-document--k80')).toBeTruthy();
    expect(screen.queryByLabelText('Khu vực chữ ký')).toBeNull();
    fireEvent.click(screen.getByRole('radio', { name: /Bill K58/ }));
    expect(dialog.querySelector('.op-document--k58')).toBeTruthy();
    expect(within(dialog).getByText('an@example.test', { exact: false })).toBeTruthy();
    fireEvent.click(screen.getByLabelText('Ghi chú đơn hàng'));
    expect(within(dialog).queryByText('Giao giờ hành chính', { exact: false })).toBeNull();
    fireEvent.click(screen.getByLabelText('Phóng to')); expect(screen.getByText('125%')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Đóng xem trước' })); expect(close).toHaveBeenCalledOnce();
    expect(order).toEqual(before);
  });
  it('previews the generated PDF and uses the same blob for download and URL for printing', async () => {
    render(<OrderPrintPreview order={order} onClose={vi.fn()} />);
    const pdf = await screen.findByTitle(`Xem trước PDF A4 — ${order.id}`);
    expect(pdf.getAttribute('src')).toContain('blob:cmid-preview');
    fireEvent.click(screen.getByRole('button', { name: 'Tải PDF' }));
    await waitFor(() => expect(exporter.downloadSalesFile).toHaveBeenCalledWith(expect.any(Blob), order.id, 'A4', 'pdf'));
    expect(exporter.downloadSalesFile.mock.calls[0][0]).toBe(await exporter.createSalesPdf.mock.results[0].value);
    fireEvent.click(screen.getByRole('button', { name: 'In ngay' }));
    await waitFor(() => expect(exporter.printSalesPdf).toHaveBeenCalledWith('blob:cmid-preview'));
    await waitFor(() => expect((screen.getByRole('button', { name: 'Tải Word' }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole('button', { name: 'Tải Word' }));
    await waitFor(() => expect(exporter.createSalesWord).toHaveBeenCalledWith(expect.objectContaining({ order }), expect.objectContaining({ signature: true }), { items: {} }));
    await waitFor(() => expect(exporter.downloadSalesFile).toHaveBeenCalledWith(expect.any(Blob), order.id, 'A4', 'docx'));
  });
  it('does not offer Word on thermal paper and reports export failures without opening print', async () => {
    exporter.createSalesPdf.mockRejectedValue(new Error('Không tải được font Arial.'));
    render(<OrderPrintPreview order={order} onClose={vi.fn()} />);
    await screen.findByRole('alert');
    expect((screen.getByRole('button', { name: 'Tải PDF' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('radio', { name: /Bill K80/ }));
    expect(screen.queryByRole('button', { name: 'Tải Word' })).toBeNull();
    expect(exporter.printSalesPdf).not.toHaveBeenCalled();
  });
});
