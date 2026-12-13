import JSZip from 'jszip';
import { companyContact } from '../../../../models/company-contact';
import { printItemTotal, printMetadata, printMoney, printText, printTotals, type OrderPrintData } from './OrderPrintData';
import type { PrintOptions } from './OrderPrintDocument';
import type { PrintAssets } from './SalesDocumentPdf';

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const children = (el: Element, name: string) => Array.from(el.children).filter(child => child.localName === name);
const first = (el: Element, name: string) => el.getElementsByTagNameNS(W, name)[0];

/** Modify a sanitized copy of the supplied CMID template, retaining its table and page components. */
export async function buildSalesDocx(data: OrderPrintData, options: PrintOptions, assets: PrintAssets, template: ArrayBuffer): Promise<Uint8Array> {
  const zip = await JSZip.loadAsync(template);
  const parser = new DOMParser(), serializer = new XMLSerializer();
  const doc = parser.parseFromString(await zip.file('word/document.xml')!.async('string'), 'application/xml');
  const body = first(doc.documentElement, 'body'), tables = children(body, 'tbl');
  const [cancel, info, products, totals, signatures] = tables;
  const create = (name: string, attrs: Record<string, string> = {}) => {
    const el = doc.createElementNS(W, `w:${name}`);
    for (const [key, value] of Object.entries(attrs)) el.setAttributeNS(W, `w:${key}`, value);
    return el;
  };
  const property = (el: Element, name: string) => {
    let prop = children(el, name)[0];
    if (!prop) { prop = create(name); el.prepend(prop); }
    return prop;
  };
  const text = (p: Element, value: string, { bold = false, italic = false, size = 20, align = 'left', keep = false } = {}) => {
    const pr = property(p, 'pPr');
    for (const name of ['jc', 'keepNext', 'spacing']) for (const el of children(pr, name)) el.remove();
    pr.append(create('jc', { val: align }), create('keepNext', { val: keep ? '1' : '0' }), create('spacing', { before: '0', after: '30', line: '240', lineRule: 'auto' }));
    for (const el of Array.from(p.children)) if (el !== pr) el.remove();
    const run = create('r'), rPr = create('rPr');
    rPr.append(create('rFonts', { ascii: 'Arial', hAnsi: 'Arial', eastAsia: 'Arial', cs: 'Arial' }), create('sz', { val: String(size) }));
    if (bold) rPr.append(create('b')); if (italic) rPr.append(create('i')); run.append(rPr);
    value.split('\n').forEach((line, index) => { if (index) run.append(create('br')); const t = create('t'); t.setAttribute('xml:space', 'preserve'); t.textContent = line; run.append(t); });
    p.append(run); return p;
  };
  const paragraph = (value: string, config?: Parameters<typeof text>[2]) => text(create('p'), value, config);
  const fillCell = (cell: Element, value: string, config?: Parameters<typeof text>[2]) => {
    for (const el of Array.from(cell.children)) if (el.localName !== 'tcPr') el.remove();
    cell.append(paragraph(value, config));
  };
  const keepRow = (row: Element) => { const pr = property(row, 'trPr'); if (!children(pr, 'cantSplit').length) pr.append(create('cantSplit')); };
  const bodyParagraphs = children(body, 'p');
  text(bodyParagraphs[0], printText(data.company.businessName), { bold: true, size: 28, align: 'center' });
  const contact = paragraph(`${printText(data.company.address)}\nĐT: ${printText(data.company.phone)} · ${printText(data.company.email)}\n${companyContact.website} · MST: ${companyContact.registrationNumber}`, { size: 17, align: 'center' });
  bodyParagraphs[0].after(contact);
  text(bodyParagraphs[1], 'PHIẾU BÁN HÀNG', { bold: true, size: 38, align: 'center', keep: true });
  text(bodyParagraphs[2], '(Phiếu xác nhận đơn hàng)', { italic: true, align: 'center' });
  if (data.order.status === 'Đã hủy') text(first(cancel, 'p'), 'ĐƠN HÀNG ĐÃ HỦY', { bold: true, align: 'center' }); else cancel.remove();

  const metadata = printMetadata(data), infoCells = children(children(info, 'tr')[0], 'tc');
  for (const [index, rows] of [metadata.order, metadata.customer].entries()) {
    const cell = infoCells[index];
    fillCell(cell, index ? 'KHÁCH HÀNG / NHẬN HÀNG' : 'THÔNG TIN ĐƠN HÀNG', { bold: true, keep: true });
    for (const [label, value] of rows) {
      const line = paragraph(`${label}: ${value}`, { size: 19 });
      first(line, 'spacing').setAttributeNS(W, 'w:after', '0'); cell.append(line);
    }
  }
  const rows = children(products, 'tr'), model = rows[1].cloneNode(true) as Element;
  for (const row of rows.slice(1)) row.remove();
  const headers = ['STT', 'Sản phẩm / SKU', 'ĐVT', 'SL', 'Đơn giá', 'Thành tiền'];
  for (const [index, cell] of children(rows[0], 'tc').entries()) fillCell(cell, headers[index], { bold: true, size: 19, align: index === 1 ? 'left' : index >= 4 ? 'right' : 'center' });
  const rels = parser.parseFromString(await zip.file('word/_rels/document.xml.rels')!.async('string'), 'application/xml');
  const contentTypes = parser.parseFromString(await zip.file('[Content_Types].xml')!.async('string'), 'application/xml');
  if (!Array.from(contentTypes.documentElement.children).some(el => el.getAttribute('Extension') === 'png')) {
    const el = contentTypes.createElementNS(contentTypes.documentElement.namespaceURI, 'Default'); el.setAttribute('Extension', 'png'); el.setAttribute('ContentType', 'image/png'); contentTypes.documentElement.append(el);
  }
  for (const [index, item] of data.order.items.entries()) {
    const row = model.cloneNode(true) as Element, cells = children(row, 'tc'); keepRow(row);
    const values = [String(index + 1), printText(item.name), item.unit || '—', String(item.quantity), printMoney(item.price), printItemTotal(item)];
    for (const [i, cell] of cells.entries()) {
      fillCell(cell, values[i], { size: 19, bold: i === 1, align: i === 1 ? 'left' : i >= 4 ? 'right' : 'center' });
      const pr = property(cell, 'tcPr'), mar = property(pr, 'tcMar');
      for (const el of Array.from(mar.children)) el.remove();
      for (const side of ['top','bottom','left','right']) mar.append(create(side, { w: ['top','bottom'].includes(side) ? '113' : '130', type: 'dxa' }));
      const v = property(pr, 'vAlign'); v.setAttributeNS(W, 'w:val', 'center');
    }
    cells[1].append(paragraph(`SKU: ${printText(item.sku)}`, { size: 16 }));
    if (options.images && assets.items[index]) {
      const id = `cmidImage${index}`, path = `media/cmid-item-${index}.png`;
      zip.file(`word/${path}`, assets.items[index].split(',')[1], { base64: true });
      const rel = rels.createElementNS(rels.documentElement.namespaceURI, 'Relationship'); rel.setAttribute('Id', id); rel.setAttribute('Type', `${R}/image`); rel.setAttribute('Target', path); rels.documentElement.append(rel);
      const drawing = parser.parseFromString(`<w:r xmlns:w="${W}" xmlns:r="${R}" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><w:drawing><wp:inline><wp:extent cx="432000" cy="432000"/><wp:docPr id="${1000 + index}" name="Ảnh sản phẩm ${index + 1}"/><wp:cNvGraphicFramePr/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="0" name="Sản phẩm"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${id}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="432000" cy="432000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`, 'application/xml').documentElement;
      const p = paragraph(''); p.append(doc.importNode(drawing, true)); cells[1].insertBefore(p, cells[1].children[1]);
    }
    products.append(row);
  }
  const totalLines = printTotals(data);
  const totalRows = children(totals, 'tr');
  for (const row of totalRows.slice(totalLines.length)) row.remove();
  for (const [index, row] of totalRows.slice(0, totalLines.length).entries()) {
    const cells = children(row, 'tc'), [label, value] = totalLines[index];
    fillCell(cells[0], ''); fillCell(cells[1], label, { bold: index === 4 }); fillCell(cells[2], value, { bold: true, align: 'right' }); keepRow(row);
    for (const cell of cells) first(cell, 'spacing').setAttributeNS(W, 'w:after', '0');
    if (index === 4) for (const cell of cells.slice(1)) {
      const borders = property(property(cell, 'tcPr'), 'tcBorders');
      for (const top of children(borders, 'top')) top.remove();
      borders.append(create('top', { val: 'single', sz: '6', color: '666666' }));
    }
  }
  // Nest the existing totals in a single non-splitting row, rather than linking all following content.
  const wrapper = totals.cloneNode(false) as Element;
  wrapper.append(totals.children[0].cloneNode(true));
  const grid = create('tblGrid'); grid.append(create('gridCol', { w: '10091' })); wrapper.append(grid);
  const outerRow = create('tr'), outerCell = create('tc'); keepRow(outerRow);
  const cellPr = create('tcPr'), outerMar = create('tcMar');
  for (const side of ['top','bottom','left','right']) outerMar.append(create(side, { w: '0', type: 'dxa' }));
  cellPr.append(create('tcW', { w: '10091', type: 'dxa' }), outerMar); outerCell.append(cellPr);
  totals.replaceWith(wrapper); outerCell.append(totals, paragraph('', { size: 2 })); outerRow.append(outerCell); wrapper.append(outerRow);
  if (data.refundInProgress) wrapper.after(paragraph('Đang có yêu cầu hoàn tiền chưa hoàn tất.'));
  if (options.note && data.order.note.trim()) signatures.before(paragraph(`Ghi chú: ${data.order.note}`));
  if (options.signature) {
    const signatureGap = paragraph('\n\n');
    const gapSpacing = first(signatureGap, 'spacing');
    gapSpacing.setAttributeNS(W, 'w:line', '240');
    gapSpacing.setAttributeNS(W, 'w:lineRule', 'exact');
    signatures.before(signatureGap);
    for (const [index, cell] of children(children(signatures, 'tr')[0], 'tc').entries()) {
      fillCell(cell, index ? 'Người bán hàng' : 'Người mua hàng', { bold: true, align: 'center' });
      cell.append(paragraph('(Ký và ghi rõ họ tên)', { italic: true, align: 'center' }));
      const space = paragraph(' ', { align: 'center' });
      const spacing = first(space, 'spacing'); spacing.setAttributeNS(W, 'w:line', '2268'); spacing.setAttributeNS(W, 'w:lineRule', 'exact');
      cell.append(space);
    }
  } else signatures.remove();
  const anchor = bodyParagraphs[bodyParagraphs.length - 1], shape = anchor.getElementsByTagNameNS('urn:schemas-microsoft-com:vml', 'shape')[0];
  shape.setAttribute('style', 'position:absolute;margin-left:45.35pt;margin-top:752pt;width:504.57pt;height:45pt;z-index:2;mso-position-horizontal-relative:page;mso-position-vertical-relative:page;mso-wrap-style:none');
  const footerParagraphs = Array.from(shape.getElementsByTagNameNS(W, 'p'));
  ['CẢM ƠN QUÝ KHÁCH!', 'Hẹn gặp lại quý khách tại CMID.', `${printText(data.company.phone)} · ${companyContact.website}`].forEach((value, index) => text(footerParagraphs[index], value, { align: 'center', bold: index === 0, size: index ? 18 : 20 }));
  const anchorRun = first(anchor, 'r'); anchor.remove();
  let tail = body.children[body.children.length - 2];
  while (tail?.localName === 'p' && !tail.textContent?.trim()) {
    tail.remove(); tail = body.children[body.children.length - 2];
  }
  // Anchor to an existing final paragraph: no standalone thank-you paragraph can spill to a new page.
  const paragraphs = Array.from(body.getElementsByTagNameNS(W, 'p'));
  paragraphs[paragraphs.length - 1].append(anchorRun);
  const mar = first(body, 'pgMar'); mar.setAttributeNS(W, 'w:bottom', '1814');
  for (const side of ['top','left','right']) mar.setAttributeNS(W, `w:${side}`, '907');
  zip.file('word/document.xml', serializer.serializeToString(doc));
  zip.file('word/_rels/document.xml.rels', serializer.serializeToString(rels));
  zip.file('[Content_Types].xml', serializer.serializeToString(contentTypes));
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}
