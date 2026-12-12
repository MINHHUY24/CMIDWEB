import { ArrowRightIcon, CalculatorIcon } from '@phosphor-icons/react'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import type { Product } from '../../../models/product'
import { calculateCost, calculateMaterial } from '../../../models/planning/material-calculator'
import { appendEstimateLine, readEstimate } from '../../../models/planning/estimate-draft'
import { formatCurrency } from '../../utils/formatCurrency'
import { BottomSheet } from '../common/BottomSheet'

export function MaterialCalculator({ product, available, onApply }: { product: Product; available: number; onApply: (quantity: number) => void }) {
  const config = product.materialCalculatorConfig
  const [open, setOpen] = useState(false)
  const [areas, setAreas] = useState([''])
  const [mode, setMode] = useState<'area' | 'dimensions'>('area')
  const [dimensions, setDimensions] = useState([{ length: '', width: '' }])
  const [excluded, setExcluded] = useState('0')
  const [waste, setWaste] = useState(String(config?.wastePercent ?? ''))
  const [coats, setCoats] = useState(String(config?.coats ?? ''))
  const [message, setMessage] = useState('')
  const [rooms, setRooms] = useState(() => readEstimate().rooms)
  const [roomId, setRoomId] = useState('')
  const [roomName, setRoomName] = useState('')
  const [surface, setSurface] = useState<'floor' | 'wall'>('floor')
  const [mobile, setMobile] = useState(() => typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 700px)').matches)
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return
    const query = window.matchMedia('(max-width: 700px)')
    const change = () => setMobile(query.matches)
    query.addEventListener('change', change)
    return () => query.removeEventListener('change', change)
  }, [])
  if (!product.materialCalculatorEnabled || !config || !product.unit || typeof config.unit !== 'string' || config.unit.trim().toLocaleLowerCase('vi') !== product.unit.trim().toLocaleLowerCase('vi') || !calculateMaterial(config, { areas: [1], exclusions: [], wastePercent: config.wastePercent })) return null
  const parsedAreas = mode === 'area' ? areas.map((area) => area.trim() === '' ? NaN : Number(area)) : dimensions.map(({ length, width }) => length.trim() === '' || width.trim() === '' || Number(length) <= 0 || Number(width) <= 0 ? NaN : Number(length) * Number(width))
  const result = calculateMaterial(config, { areas: parsedAreas, exclusions: [excluded.trim() === '' ? NaN : Number(excluded)], wastePercent: waste.trim() === '' ? NaN : Number(waste), coats: coats.trim() === '' ? undefined : Number(coats) })
  const cost = result && product.saleType === 'DIRECT_ORDER' ? calculateCost(product.price, result.quantity) : null
  const number = (value: number) => new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 3 }).format(value)
  const content = <div className="material-calculator__content">
      <p>Nhập diện tích từng khu vực. Độ phủ áp dụng cho một {config.unit}{config.method === 'PAINT' ? ' trên một lớp sơn' : ''}.</p>
      <div className="material-calculator__buttons"><button type="button" aria-pressed={mode === 'area'} onClick={() => setMode('area')}>Nhập diện tích</button><button type="button" aria-pressed={mode === 'dimensions'} onClick={() => setMode('dimensions')}>Nhập kích thước</button></div>
      {mode === 'area' ? areas.map((area, index) => <label key={index}>Diện tích khu vực {index + 1} (m²)<input type="number" min="0" max="1000000" step="any" value={area} onChange={(event) => setAreas(areas.map((item, i) => i === index ? event.target.value : item))} /></label>) : dimensions.map((dimension, index) => <div className="material-calculator__dimensions" key={index}><label>Chiều dài {index + 1} (m)<input type="number" min="0" max="1000000" step="any" value={dimension.length} onChange={(event) => setDimensions(dimensions.map((item, i) => i === index ? { ...item, length: event.target.value } : item))} /></label><label>Chiều rộng / cao {index + 1} (m)<input type="number" min="0" max="1000000" step="any" value={dimension.width} onChange={(event) => setDimensions(dimensions.map((item, i) => i === index ? { ...item, width: event.target.value } : item))} /></label></div>)}
      <div className="material-calculator__buttons"><button type="button" onClick={() => mode === 'area' ? setAreas([...areas, '']) : setDimensions([...dimensions, { length: '', width: '' }])}>+ Thêm khu vực</button>{(mode === 'area' ? areas.length : dimensions.length) > 1 ? <button type="button" onClick={() => mode === 'area' ? setAreas(areas.slice(0, -1)) : setDimensions(dimensions.slice(0, -1))}>Bỏ khu vực cuối</button> : null}</div>
      <label>Diện tích loại trừ (m²)<input type="number" min="0" max="1000000" step="any" value={excluded} onChange={(event) => setExcluded(event.target.value)} /></label>
      <label>Hao hụt (%)<input type="number" min="0" max="100" step="any" value={waste} onChange={(event) => setWaste(event.target.value)} /></label>
      {config.method === 'PAINT' ? <label>Số lớp<input type="number" min="1" step="1" value={coats} onChange={(event) => setCoats(event.target.value)} /></label> : null}
      <p>Độ phủ: {number(config.coveragePerUnit)} m² / {config.unit}{config.method === 'PAINT' ? ' / lớp' : ''}</p>
      {result ? <div className="material-calculator__result" aria-live="polite">
        <p>Diện tích thực tế <strong>{number(result.netArea)} m²</strong></p>
        <p>Diện tích gồm hao hụt <strong>{number(result.requiredArea)} m²</strong></p>
        <p>Số lượng cần mua <strong>{number(result.quantity)} {config.unit}</strong></p>
        <p>Độ phủ mua thực tế{config.method === 'PAINT' ? ' (một lớp)' : ''} <strong>{number(result.purchasedCoverage)} m²</strong></p>
        <p>Độ phủ dư do làm tròn <strong>{number(result.surplusCoverage)} m²</strong></p>
        <p>Chi phí dự kiến <strong>{cost === null ? 'Liên hệ báo giá' : formatCurrency(cost)}</strong></p>
        {product.saleType === 'DIRECT_ORDER' ? <p>Khả dụng <strong>{number(available)} {config.unit}</strong></p> : null}
        {product.saleType === 'DIRECT_ORDER' ? <button className="button button--small button--gold" type="button" disabled={result.quantity > available} onClick={() => { onApply(result.quantity); setMessage('Đã áp dụng số lượng vào sản phẩm.') }}>Áp dụng số lượng</button> : null}
        {product.saleType === 'REQUEST_QUOTE' ? <Link className="button button--small button--gold" to={`/yeu-cau-bao-gia?${new URLSearchParams({ productId: String(product.id), quantity: String(result.quantity), note: `Diện tích thực ${number(result.netArea)} m²; hao hụt ${waste}%; ${config.method === 'PAINT' ? `số lớp ${result.coats}; ` : ''}số lượng ${result.quantity} ${config.unit}.` }).toString()}`}>Yêu cầu báo giá</Link> : null}
        {product.saleType === 'DIRECT_ORDER' && result.quantity > available ? <p>Số lượng vượt tồn khả dụng ({available} {config.unit}).</p> : null}
        <label>Khu vực dự toán<select value={roomId} onChange={(event) => setRoomId(event.target.value)}><option value="">Tạo khu vực mới</option>{rooms.map((room) => <option key={room.id} value={room.id}>{room.name}</option>)}</select></label>
        {!roomId ? <label>Tên khu vực mới<input value={roomName} maxLength={100} onChange={(event) => setRoomName(event.target.value)} /></label> : null}
        <label>Bề mặt<select value={surface} onChange={(event) => setSurface(event.target.value as 'floor' | 'wall')}><option value="floor">Sàn</option><option value="wall">Tường</option></select></label>
        <button className="material-calculator__estimate" type="button" onClick={() => { try { appendEstimateLine(roomId, roomName, { productId: product.id, area: String(result.grossArea), exclusion: String(result.excludedArea), waste, coats, quantity: '', surface }); setRooms(readEstimate().rooms); setMessage('Đã thêm vào dự toán.') } catch (error) { setMessage(error instanceof Error ? error.message : 'Không thể lưu dự toán.') } }}>Thêm vào dự toán</button>
        <Link className="material-calculator__link" to="/du-an/du-toan">Mở dự toán <ArrowRightIcon size={15} /></Link>
        <button className="material-calculator__copy" type="button" onClick={() => { void navigator.clipboard.writeText(`${product.name}: ${number(result.netArea)} m², hao hụt ${waste}%, ${result.quantity} ${config.unit}${cost === null ? ', liên hệ báo giá' : `, ${formatCurrency(cost)}`}`).then(() => setMessage('Đã sao chép kết quả.'), () => setMessage('Không thể sao chép kết quả.')) }}>Sao chép kết quả</button>
      </div> : <p>Nhập diện tích, hao hụt và số lớp hợp lệ để xem kết quả.</p>}
      <button className="material-calculator__reset" type="button" onClick={() => { setAreas(['']); setDimensions([{ length: '', width: '' }]); setExcluded('0'); setWaste(String(config.wastePercent)); setCoats(String(config.coats ?? '')); setMessage('') }}>Đặt lại</button>
      <p role="status">{message}</p>
    </div>
  return <section className="material-calculator">
    <button type="button" className="material-calculator__toggle" aria-expanded={open} onClick={() => setOpen(!open)}><CalculatorIcon size={20} /> Tính toán vật liệu <span aria-hidden="true">{open ? '−' : '+'}</span></button>
    {open ? mobile ? <BottomSheet title="Tính toán vật liệu" onClose={() => setOpen(false)}>{content}</BottomSheet> : content : null}
  </section>
}
