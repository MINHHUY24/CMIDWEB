import logo from '../../../../models/assets/images/logo.webp';
import { companyContact } from '../../../../models/company-contact';
import { printDate, printMoney, printText, type OrderPrintData } from './OrderPrintData';

export type Paper = 'A4' | 'K80' | 'K58';
export type PrintOptions = { images: boolean; signature: boolean; note: boolean };

function Totals({ data }: { data: OrderPrintData }) {
  const { order } = data;
  const rows: Array<[string, number | undefined]> = [
    ['Tạm tính', order.subtotal], ['Giảm giá', order.discount], ['Phí vận chuyển', order.shippingFee],
    ['Thuế', order.vat], ['Tổng thanh toán', order.total], ['Đã thanh toán', data.paid],
    ['Đã hoàn tiền', data.refunded], ['Thu ròng', data.net], ['Còn phải thanh toán', data.due],
  ];
  return <div className="op-totals">{rows.map(([label, value]) => <div className={label === 'Tổng thanh toán' ? 'op-grand' : ''} key={label}><span>{label}</span><strong>{printMoney(value)}</strong></div>)}{data.refundInProgress && <p>Đang có yêu cầu hoàn tiền chưa hoàn tất.</p>}</div>;
}

export function OrderPrintDocument({ data, paper, options }: { data: OrderPrintData; paper: Paper; options: PrintOptions }) {
  const { order, company } = data;
  const thermal = paper !== 'A4';
  return <article className={`op-document op-document--${paper.toLowerCase()}`}>
    <header className="op-company">
      <img className="op-logo" src={logo} alt="CMID" />
      <div><strong>{printText(company.businessName)}</strong><div>{printText(company.address)}</div><div>ĐT: {printText(company.phone)} · {printText(company.email)}</div><div>{companyContact.website} · MST: {companyContact.registrationNumber}</div></div>
    </header>
    <h1>PHIẾU BÁN HÀNG</h1><p className="op-subtitle">(Phiếu xác nhận đơn hàng)</p>
    {order.status === 'Đã hủy' && <p className="op-cancelled">ĐƠN HÀNG ĐÃ HỦY</p>}
    <div className="op-info">
      <section><h2>Thông tin đơn hàng</h2><p>Mã đơn: <strong>{printText(order.id)}</strong></p><p>Ngày đặt: {printDate(order.createdAt)}</p><p>Ngày in: {printDate(data.printedAt)}</p><p>Nhân viên in: {data.printedBy}</p><p>Trạng thái đơn: {printText(order.status)}</p><p>Phương thức thanh toán: {printText(order.paymentMethod)}</p><p>Trạng thái thanh toán: <strong>{printText(order.paymentStatus)}</strong></p></section>
      <section><h2>Thông tin khách hàng / nhận hàng</h2><p>Họ tên: {printText(order.customer)}</p><p>Điện thoại: {printText(order.phone)}</p><p>Email: {printText(order.email)}</p><p>Địa chỉ nhận hàng: {printText(order.address)}</p></section>
    </div>
    {thermal ? <div className="op-thermal-items"><h2>Sản phẩm</h2>{order.items.map((item, index) => <div className="op-thermal-item" key={`${item.productId}-${index}`}><strong>{printText(item.name)}</strong><div>SKU: {printText(item.sku)}</div><div className="op-thermal-price"><span>{Number.isFinite(item.quantity) ? item.quantity : '—'} {item.unit || ''} × {printMoney(item.price)}</span><strong>{printMoney(item.lineTotal ?? (item.price * item.quantity))}</strong></div></div>)}</div> : <table className="op-table"><thead><tr><th>STT</th><th>Sản phẩm / SKU</th><th>ĐVT</th><th>SL</th><th>Đơn giá</th><th>Thành tiền</th></tr></thead><tbody>{order.items.map((item, index) => <tr key={`${item.productId}-${index}`}><td>{index + 1}</td><td><div className="op-product">{options.images && item.image && <img src={item.image} alt="" />}<div><strong>{printText(item.name)}</strong><small>SKU: {printText(item.sku)}</small></div></div></td><td>{item.unit || '—'}</td><td>{Number.isFinite(item.quantity) ? item.quantity : '—'}</td><td>{printMoney(item.price)}</td><td>{printMoney(item.lineTotal ?? (item.price * item.quantity))}</td></tr>)}</tbody></table>}
    <Totals data={data} />
    {options.note && order.note?.trim() && <p className="op-note"><strong>Ghi chú:</strong> {order.note}</p>}
    {!thermal && options.signature && <div className="op-signatures"><div><strong>Người mua hàng</strong><span>(Ký và ghi rõ họ tên)</span></div><div><strong>Người bán hàng</strong><span>(Ký và ghi rõ họ tên)</span></div></div>}
    <div className="op-thanks"><strong>CẢM ƠN QUÝ KHÁCH!</strong><div>Hẹn gặp lại quý khách tại CMID.</div><div>{printText(company.phone)} · {companyContact.website}</div></div>
  </article>;
}
