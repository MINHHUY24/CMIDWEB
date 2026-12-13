import type { Content, TableCell, TDocumentDefinitions } from 'pdfmake/interfaces';
import { companyContact } from '../../../../models/company-contact';
import { printItemTotal, printMetadata, printMoney, printText, printTotals, type OrderPrintData } from './OrderPrintData';
import type { Paper, PrintOptions } from './OrderPrintDocument';

export type PrintAssets = { logo?: string; items: Record<number, string> };
const mm = (value: number) => value * 72 / 25.4;
const center = (text: string): TableCell => ({ text, alignment: 'center' });
const right = (text: string): TableCell => ({ text, alignment: 'right' });

export function buildSalesPdf(data: OrderPrintData, paper: Paper, options: PrintOptions, assets: PrintAssets = { items: {} }): TDocumentDefinitions {
  const { order, company } = data, thermal = paper !== 'A4';
  const metadata = printMetadata(data);
  const thanks: Content = { stack: [
    { text: 'CẢM ƠN QUÝ KHÁCH!', bold: true },
    { text: 'Hẹn gặp lại quý khách tại CMID.' },
    { text: `${printText(company.phone)} · ${companyContact.website}` },
  ], alignment: 'center', fontSize: thermal ? 8 : 9, lineHeight: 1.2 };
  const info = (title: string, rows: string[][]): Content => ({ stack: [
    { text: title, bold: true, margin: [0, 0, 0, 4] },
    ...rows.map(([label, value]): Content => ({ text: [{ text: `${label}: ` }, { text: value }], margin: [0, 0, 0, 2] })),
  ] });
  const content: Content[] = [
    { text: printText(company.businessName), bold: true, fontSize: thermal ? 11 : 14, alignment: 'center' },
    { text: `${printText(company.address)}\nĐT: ${printText(company.phone)} · ${printText(company.email)}\n${companyContact.website} · MST: ${companyContact.registrationNumber}`, alignment: 'center', fontSize: thermal ? 8 : 9, margin: [0, 3, 0, 9] },
    { text: 'PHIẾU BÁN HÀNG', fontSize: thermal ? 12 : 19, bold: true, alignment: 'center' },
    { text: '(Phiếu xác nhận đơn hàng)', italics: true, alignment: 'center', margin: [0, 2, 0, 10] },
  ];
  if (order.status === 'Đã hủy') content.push({ text: 'ĐƠN HÀNG ĐÃ HỦY', bold: true, alignment: 'center', margin: [0, 0, 0, 8] });
  if (thermal) content.push(info('THÔNG TIN ĐƠN HÀNG', metadata.order), { text: '', margin: [0, 3] }, info('KHÁCH HÀNG / NHẬN HÀNG', metadata.customer));
  else content.push({ columns: [info('THÔNG TIN ĐƠN HÀNG', metadata.order), info('KHÁCH HÀNG / NHẬN HÀNG', metadata.customer)], columnGap: 16, margin: [0, 0, 0, 12] });

  if (thermal) {
    content.push({ text: 'SẢN PHẨM', bold: true, margin: [0, 10, 0, 4] });
    for (const item of order.items) content.push({ unbreakable: true, stack: [
      { text: printText(item.name), bold: true }, { text: `SKU: ${printText(item.sku)}`, fontSize: 8 },
      { text: `${item.quantity} ${item.unit || ''} × ${printMoney(item.price)}` },
      { text: printItemTotal(item), bold: true, alignment: 'right' },
    ], margin: [0, 3, 0, 5] });
  } else {
    const body: TableCell[][] = [
      ['STT', 'Sản phẩm / SKU', 'ĐVT', 'SL', 'Đơn giá', 'Thành tiền'].map((text, i) => ({ text, bold: true, fillColor: '#f0f0ee', alignment: i === 1 ? 'left' : i >= 4 ? 'right' : 'center' })),
      ...order.items.map((item, index): TableCell[] => [
        center(String(index + 1)),
        { stack: [
          ...(options.images && assets.items[index] ? [{ image: assets.items[index], fit: [32, 32] as [number, number], margin: [0, 0, 0, 4] as [number, number, number, number] }] : []),
          { text: printText(item.name), bold: true }, { text: `SKU: ${printText(item.sku)}`, fontSize: 8, color: '#555555' },
        ] }, center(item.unit || '—'), center(String(item.quantity)), right(printMoney(item.price)), right(printItemTotal(item)),
      ]),
    ];
    // Widths include padding and borders: never let large currency touch a cell edge.
    const width = mm(178), widths = [23, width - 23 - 29 - 24 - 78 - 85 - 6 * 2 * mm(2.2) - 7 * .5, 29, 24, 78, 85];
    content.push({ table: { headerRows: 1, keepWithHeaderRows: 1, dontBreakRows: true, widths, body }, fontSize: 9,
      layout: { hLineWidth: () => .5, vLineWidth: () => .5, hLineColor: () => '#b4b4b4', vLineColor: () => '#b4b4b4', paddingLeft: () => mm(2.2), paddingRight: () => mm(2.2), paddingTop: () => mm(2), paddingBottom: () => mm(2) } });
  }
  const totals: Content = { unbreakable: true, table: { widths: ['*', 'auto'], body: printTotals(data).map(([label, value]) => [
    { text: label, bold: label === 'Tổng thanh toán' }, { text: value, alignment: 'right', bold: true, noWrap: thermal },
  ]) }, layout: { hLineWidth: index => index === 4 ? .6 : 0, hLineColor: () => '#666666', vLineWidth: () => 0, paddingLeft: () => thermal ? 2 : 0, paddingRight: () => thermal ? 4 : 0, paddingTop: () => 1, paddingBottom: () => 1 } };
  const closing: Content[] = [thermal ? { ...totals, margin: [0, 8, 0, 0] } : { columns: [{ text: '', width: '*' }, { ...totals, width: 255 }], margin: [0, 10, 0, 0] }];
  if (data.refundInProgress) closing.push({ text: 'Đang có yêu cầu hoàn tiền chưa hoàn tất.', margin: [0, 5, 0, 0] });
  if (options.note && order.note.trim()) closing.push({ text: `Ghi chú: ${order.note}`, margin: [0, 8, 0, 0] });
  if (!thermal && options.signature) closing.push({ unbreakable: true, columns: ['Người mua hàng', 'Người bán hàng'].map(text => ({ stack: [
    { text, bold: true }, { text: '(Ký và ghi rõ họ tên)', italics: true, fontSize: 9 },
    { canvas: [{ type: 'rect', x: 0, y: 0, w: 1, h: mm(40), color: '#ffffff', lineWidth: 0 }] },
  ], alignment: 'center' })), margin: [0, 36, 0, 0] });
  // Totals and signatures each stay intact, but may use separate pages.
  // Grouping both would push prices off a page that still has room for them.
  content.push({ stack: closing });
  if (thermal) content.push({ ...thanks, margin: [0, 12, 0, 0] });
  return {
    info: { title: `CMID ${paper} ${order.id}`, author: 'CMID', subject: 'Phiếu bán hàng, không phải hóa đơn điện tử VAT', creationDate: data.printedAt },
    pageSize: thermal ? { width: mm(paper === 'K80' ? 80 : 58), height: 'auto' } : 'A4',
    pageMargins: thermal ? [mm(3), mm(4), mm(3), mm(4)] : [mm(16), mm(16), mm(16), mm(32)],
    defaultStyle: { font: 'Arial', fontSize: thermal ? 9 : 9.5, lineHeight: 1.1 },
    content,
    ...(!thermal ? { footer: (page: number, count: number): Content => page === count ? { ...thanks, margin: [mm(16), mm(3), mm(16), 0] } : { text: '' } } : {}),
  };
}
