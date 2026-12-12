import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeftIcon, ArrowRightIcon, CalculatorIcon, CaretDownIcon, CaretRightIcon, FilePdfIcon, FloppyDiskIcon, PlusIcon, ShoppingCartSimpleIcon, TrashIcon } from '@phosphor-icons/react'
import { useProductsController } from '../../controllers/catalog/useProductsController'
import { useCart } from '../../controllers/state/GioHangContext'
import { useUser } from '../../controllers/state/NguoiDungContext'
import { availableUnits } from '../../models/product-availability'
import { calculateCost, calculateMaterial } from '../../models/planning/material-calculator'
import { lineArea, roomAreas } from '../../models/planning/estimate-room'
import { productMatchesRoom } from '../../models/planning/estimate-product-filter'
import { RoomChoices, RoomEditor, RoomTabs } from '../components/estimator/EstimatorRoom'
import { EstimatorSheet } from '../components/estimator/EstimatorSheet'
import { EstimatorCategoryDropdown } from '../components/estimator/EstimatorCategoryDropdown'
import { emptyEstimate, estimateRequestKey, estimateStorageKey, readEstimate, type EstimateDraft as Draft, type EstimateLine as Line, type EstimateRoom as Room } from '../../models/planning/estimate-draft'
import { getProductById } from '../../services/product.service'
import { createQuotationRequest } from '../../services/quotation.service'
import { ApiError } from '../../services/api'
import { formatCurrency } from '../utils/formatCurrency'
import { BannerImage } from '../components/common/BannerImage'
import { routeBanners } from '../../models/assets/banner-images'

const uid = () => crypto.randomUUID()
const CATALOGUE_PAGE_SIZE = 8

export function TrangDuToan() {
  const [draft, setDraft] = useState<Draft>(readEstimate)
  const [notice, setNotice] = useState('')
  const [step, setStep] = useState<1 | 2 | 3>(1)
  const [activeRoomId, setActiveRoomId] = useState(() => draft.rooms[0]?.id ?? '')
  const [roomFilterId, setRoomFilterId] = useState('all')
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState('all')
  const [cataloguePage, setCataloguePage] = useState({ filter: '', page: 1 })
  const catalogueStart = useRef<HTMLParagraphElement>(null)
  const [sheetOpen, setSheetOpen] = useState(false)
  const [address, setAddress] = useState('')
  const [busy, setBusy] = useState(false)
  const [cartSignature, setCartSignature] = useState(() => { try { return localStorage.getItem('cmid-estimator-cart-attempt') ?? '' } catch { return '' } })
  const [quoteSignature, setQuoteSignature] = useState(() => { try { return localStorage.getItem('cmid-estimator-quote-attempt') ?? '' } catch { return '' } })
  const { products, isLoading, errorMessage, retry } = useProductsController()
  const { addItem, items } = useCart()
  const { user } = useUser()
  useEffect(() => { try { localStorage.setItem(estimateStorageKey, JSON.stringify(draft)) } catch { /* browsing still works */ } }, [draft])
  useEffect(() => { if (!sheetOpen) return; const closeOnDesktop = () => { if (window.innerWidth > 760) setSheetOpen(false) }; window.addEventListener('resize', closeOnDesktop); return () => window.removeEventListener('resize', closeOnDesktop) }, [sheetOpen])
  const catalogue = products.filter((p) => ['ACTIVE', 'OUT_OF_STOCK'].includes(p.status))
  const evaluated = useMemo(() => draft.rooms.flatMap((room) => room.lines.map((line) => {
    const product = products.find((item) => item.id === line.productId)
    const config = product?.materialCalculatorEnabled ? product.materialCalculatorConfig : null
    const resolved = lineArea(room, line)
    const calc = config && product?.unit && config.unit === product.unit ? calculateMaterial(config, { areas: [resolved.area.trim() ? Number(resolved.area) : NaN], exclusions: [resolved.exclusion.trim() ? Number(resolved.exclusion) : NaN], wastePercent: line.waste.trim() ? Number(line.waste) : NaN, coats: line.coats.trim() ? Number(line.coats) : undefined }) : null
    const manual = line.quantity.trim() ? Number(line.quantity) : NaN
    const quantity = config ? calc?.quantity ?? null : Number.isSafeInteger(manual) && manual > 0 ? manual : null
    const cost = quantity && product?.saleType === 'DIRECT_ORDER' ? calculateCost(product.price, quantity) : null
    return { room, line, product, config, calc, quantity, cost, resolved }
  })), [draft.rooms, products])
  const totalCents = evaluated.reduce((sum, item) => sum + Math.round((item.cost ?? 0) * 100), 0)
  const total = Number.isSafeInteger(totalCents) ? totalCents / 100 : null
  const unknown = evaluated.filter((item) => item.cost === null).length
  const signature = JSON.stringify([draft, user?.id ?? 'guest'])
  const quoteAttemptSignature = JSON.stringify([signature, address.trim()])
  const activeRoom = draft.rooms.find((room) => room.id === activeRoomId) ?? draft.rooms[0]
  const floorTotal = draft.rooms.reduce((sum, room) => sum + (roomAreas(room).floor ?? 0), 0)
  const categories = [...new Map(catalogue.filter((product) => product.category).map((product) => [String(product.category!.id), product.category!.name])).entries()]
  const filterRoom = draft.rooms.find((room) => room.id === roomFilterId)
  const filteredCatalogue = catalogue.filter((product) => (!filterRoom || productMatchesRoom(product, filterRoom)) && (category === 'all' || String(product.category?.id) === category) && `${product.name} ${product.sku ?? ''}`.toLocaleLowerCase('vi').includes(search.trim().toLocaleLowerCase('vi')))
  const filterKey = JSON.stringify([roomFilterId, filterRoom?.kind ?? '', category, search])
  const pageCount = Math.max(1, Math.ceil(filteredCatalogue.length / CATALOGUE_PAGE_SIZE))
  const currentPage = cataloguePage.filter === filterKey ? Math.min(cataloguePage.page, pageCount) : 1
  const startIndex = (currentPage - 1) * CATALOGUE_PAGE_SIZE
  const visibleCatalogue = filteredCatalogue.slice(startIndex, startIndex + CATALOGUE_PAGE_SIZE)
  const pageNumbers = [...new Set([1, currentPage - 1, currentPage, currentPage + 1, pageCount].filter((page) => page >= 1 && page <= pageCount))].sort((a, b) => a - b)
  const changeCataloguePage = (page: number) => {
    setCataloguePage({ filter: filterKey, page })
    catalogueStart.current?.scrollIntoView?.({ behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' })
  }
  const updateRoom = (id: string, change: (room: Room) => Room) => setDraft((current) => ({ ...current, rooms: current.rooms.map((room) => room.id === id ? change(room) : room) }))
  const updateLine = (roomId: string, lineId: string, change: Partial<Line>) => updateRoom(roomId, (room) => ({ ...room, lines: room.lines.map((line) => line.id === lineId ? { ...line, ...change } : line) }))
  function addProduct(roomId: string, productId: number) {
    const product = catalogue.find((item) => item.id === productId)
    if (!product) return
    updateRoom(roomId, (room) => ({ ...room, lines: [...room.lines, { id: uid(), productId, area: '', exclusion: '0', waste: String(product.materialCalculatorConfig?.wastePercent ?? 0), coats: String(product.materialCalculatorConfig?.coats ?? 1), quantity: '', surface: 'floor', areaMode: 'room' }] }))
  }
  async function addToCart() {
    const direct = evaluated.filter((entry) => entry.product?.saleType === 'DIRECT_ORDER')
    if (!direct.length || evaluated.some((entry) => !entry.product || !entry.quantity)) { setNotice('Kiểm tra tất cả sản phẩm và số lượng trước khi tiếp tục.'); return }
    const grouped = new Map<number, number>()
    direct.forEach((entry) => grouped.set(entry.line.productId, (grouped.get(entry.line.productId) ?? 0) + entry.quantity!))
    setBusy(true); setNotice('')
    try {
      const latest = await Promise.all([...grouped.keys()].map(getProductById))
      for (const product of latest) {
        const quantity = grouped.get(product.id)!
        const existing = items.find((item) => item.product.id === product.id)?.quantity ?? 0
        const previous = products.find((item) => item.id === product.id)
        if (!previous || previous.price !== product.price || previous.unit !== product.unit || previous.materialCalculatorEnabled !== product.materialCalculatorEnabled || JSON.stringify(previous.materialCalculatorConfig) !== JSON.stringify(product.materialCalculatorConfig)) throw new Error(`${product.name}: giá hoặc cấu hình đã thay đổi. Hãy tải lại và kiểm tra dự toán.`)
        if (product.status !== 'ACTIVE' || product.saleType !== 'DIRECT_ORDER' || quantity + existing > availableUnits(product)) throw new Error(`${product.name}: không đủ tồn khả dụng hoặc không còn được bán.`)
      }
      latest.forEach((product) => addItem(product, grouped.get(product.id)!))
      setCartSignature(signature)
      try { localStorage.setItem('cmid-estimator-cart-attempt', signature) } catch { /* retain the in-memory guard */ }
      setNotice(`Đã thêm ${latest.length} sản phẩm mua trực tiếp vào giỏ. ${evaluated.some((entry) => entry.product?.saleType === 'REQUEST_QUOTE') ? 'Các hạng mục báo giá cần gửi riêng.' : ''}`)
    } catch (error) { setNotice(error instanceof Error ? error.message : 'Không thể kiểm tra sản phẩm.') } finally { setBusy(false) }
  }
  async function sendQuote() {
    const quote = evaluated.filter((entry) => entry.product?.saleType === 'REQUEST_QUOTE')
    if (!user) { setNotice('Vui lòng đăng nhập trước khi gửi yêu cầu báo giá.'); return }
    if (!address.trim() || !quote.length || evaluated.some((entry) => !entry.product || !entry.quantity)) { setNotice('Nhập địa chỉ công trình và kiểm tra tất cả sản phẩm, số lượng.'); return }
    const grouped = new Map<number, { productId: number; quantity: number; unit?: string }>()
    quote.forEach((entry) => { const previous = grouped.get(entry.line.productId); grouped.set(entry.line.productId, { productId: entry.line.productId, quantity: (previous?.quantity ?? 0) + entry.quantity!, unit: entry.product?.unit ?? undefined }) })
    const note = quote.map((entry) => `${entry.room.name}: ${entry.product?.name}, ${entry.line.surface === 'floor' ? 'sàn' : entry.line.surface === 'wall' ? 'tường' : 'trần'}, ${entry.resolved.area || 'chưa nhập'} m², hao hụt ${entry.line.waste || '0'}%, ${entry.quantity} ${entry.product?.unit ?? ''}`).join('\n')
    if (note.length > 2000) { setNotice('Ghi chú dự toán quá dài để gửi báo giá.'); return }
    setBusy(true); setNotice('')
    let requestStarted = false
    try {
      const latest = await Promise.all([...grouped.keys()].map(getProductById))
      for (const product of latest) {
        const previous = products.find((item) => item.id === product.id)
        if (!previous || product.status !== 'ACTIVE' || product.saleType !== 'REQUEST_QUOTE' || previous.unit !== product.unit || previous.materialCalculatorEnabled !== product.materialCalculatorEnabled || JSON.stringify(previous.materialCalculatorConfig) !== JSON.stringify(product.materialCalculatorConfig)) throw new Error(`${product.name}: sản phẩm hoặc cấu hình đã thay đổi. Hãy tải lại và kiểm tra dự toán.`)
      }
      const requestKey = await estimateRequestKey(quoteAttemptSignature)
      requestStarted = true
      const response = await createQuotationRequest({ requestKey, siteAddress: address.trim(), note, items: [...grouped.values()] })
      setQuoteSignature(quoteAttemptSignature)
      try { localStorage.setItem('cmid-estimator-quote-attempt', quoteAttemptSignature) } catch { /* retain the in-memory guard */ }
      setNotice(`Đã gửi yêu cầu ${response.request.code}.`)
    } catch (error) {
      const uncertain = requestStarted && (!(error instanceof ApiError) || error.status === undefined || error.status >= 500)
      setNotice(uncertain ? 'Chưa xác nhận được kết quả gửi. Bạn có thể thử lại cùng thông tin; hệ thống sẽ kiểm tra yêu cầu trước đó.' : error instanceof Error ? error.message : 'Không thể gửi yêu cầu báo giá.')
    } finally { setBusy(false) }
  }
  async function exportPdf() {
    const [{ default: pdfmake }, { default: fonts }] = await Promise.all([import('pdfmake/build/pdfmake.js'), import('pdfmake/build/vfs_fonts.js')])
    pdfmake.addVirtualFileSystem(fonts)
    const rows = evaluated.map((entry) => [entry.room.name, entry.product?.name ?? 'Sản phẩm không còn công khai', entry.quantity ? `${entry.quantity} ${entry.product?.unit ?? ''}` : 'Chưa tính', entry.cost === null ? 'Chờ báo giá / chưa xác định' : formatCurrency(entry.cost)])
    const blob = await pdfmake.createPdf({ content: [{ text: 'DỰ TOÁN CÔNG TRÌNH', style: 'header' }, draft.name || 'Chưa đặt tên', new Date().toLocaleDateString('vi-VN'), { table: { headerRows: 1, widths: ['*', '*', 'auto', 'auto'], body: [['Khu vực', 'Sản phẩm', 'Số lượng', 'Chi phí'], ...rows] }, margin: [0, 16, 0, 16] }, `Chi phí đã xác định: ${formatCurrency(total)}`, `Hạng mục chưa xác định: ${unknown}`, 'Dự toán tham khảo, không phải báo giá chính thức. Chưa giả định VAT, vận chuyển hay nhân công.'], styles: { header: { fontSize: 18, bold: true } }, defaultStyle: { font: 'Roboto' } }).getBlob()
    const url = URL.createObjectURL(blob); const anchor = document.createElement('a'); anchor.href = url; anchor.download = 'cmid-du-toan.pdf'; anchor.click(); setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  const addRoom = (kind = 'custom', name?: string) => { const id = uid(); setDraft((current) => ({ ...current, rooms: [...current.rooms, { id, name: name ?? `Khu vực ${current.rooms.length + 1}`, kind, length: '', width: '', height: '', openings: '0', lines: [] }] })); setActiveRoomId(id); setRoomFilterId('all'); setStep(1) }
  const chooseRoom = (kind: string, name: string) => { if (!activeRoom) { addRoom(kind, name); return }; updateRoom(activeRoom.id, (room) => ({ ...room, kind, name: ['Phòng khách', 'Phòng ngủ', 'Nhà bếp', 'Phòng tắm', 'Phòng ăn', 'Văn phòng', 'Ban công', 'Khu vực tùy chỉnh'].includes(room.name) || /^Khu vực \d+$/.test(room.name) ? name : room.name })) }
  const saveDraft = () => { try { localStorage.setItem(estimateStorageKey, JSON.stringify(draft)); setNotice('Đã lưu bản dự toán trên thiết bị này.') } catch { setNotice('Không thể lưu bản dự toán trên thiết bị này.') } }
  const directCount = evaluated.filter((entry) => entry.product?.saleType === 'DIRECT_ORDER').length
  const quoteCount = evaluated.filter((entry) => entry.product?.saleType === 'REQUEST_QUOTE').length

  const summary = <aside className="estimator-summary" aria-label="Tổng quan dự toán">
    <div className="estimator-summary__heading"><span className="estimator-summary__icon"><CalculatorIcon size={23} weight="light" /></span><div><h2>Tổng quan dự toán</h2><span className="estimator-kicker">DỰ TOÁN CỦA BẠN</span></div></div>
    <label className="estimator-field estimator-page__project-name"><span>Công trình</span><input value={draft.name} maxLength={200} placeholder="Đặt tên công trình" onChange={(event) => setDraft((current) => ({ ...current, name: event.target.value }))} /></label>
    <div className="estimator-summary__counts"><div><span>Khu vực</span><strong>{draft.rooms.length}</strong></div><div><span>Diện tích sàn</span><strong>{new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 }).format(floorTotal)} m²</strong></div><div><span>Hạng mục</span><strong>{evaluated.length}</strong></div></div>
    <div className="estimator-summary__total"><span>Chi phí dự kiến</span><strong key={total}>{formatCurrency(total)}</strong><small>{unknown ? `${unknown} hạng mục chưa xác định chi phí` : evaluated.length ? 'Chưa bao gồm chi phí phát sinh' : 'Chưa có vật liệu nào được chọn.'}</small></div>
    <p className="estimator-summary__disclaimer">Dự toán tham khảo, không phải báo giá chính thức.</p>
    <div className="estimator-summary__actions">
      <button className="button estimator-action estimator-action--outline" type="button" disabled={!directCount || busy || isLoading || !!errorMessage || cartSignature === signature} onClick={() => { void addToCart() }}><ShoppingCartSimpleIcon size={19} /> Thêm hàng mua trực tiếp vào giỏ</button>
      {cartSignature === signature ? <Link className="estimator-summary__link" to="/gio-hang">Xem giỏ hàng <ArrowRightIcon size={15} /></Link> : null}
      <button className="button estimator-action estimator-action--outline" type="button" disabled={!evaluated.length} onClick={() => { void exportPdf().catch(() => setNotice('Không thể xuất PDF.')) }}><FilePdfIcon size={19} /> Xuất PDF dự toán</button>
      <button className="button estimator-action estimator-action--outline" type="button" onClick={saveDraft}><FloppyDiskIcon size={19} /> Lưu bản dự toán</button>
      <div className="estimator-summary__quote"><div className="estimator-summary__quote-heading"><strong>Yêu cầu báo giá</strong><span>{quoteCount} hạng mục</span></div><label className="estimator-field"><span>Địa chỉ công trình để báo giá</span><input value={address} placeholder="Nhập địa chỉ công trình" onChange={(event) => setAddress(event.target.value)} /></label><button className="button button--gold estimator-action estimator-action--primary" type="button" disabled={!quoteCount || busy || isLoading || !!errorMessage || quoteSignature === quoteAttemptSignature} onClick={() => { void sendQuote() }}>Gửi hạng mục yêu cầu báo giá <ArrowRightIcon size={16} /></button>{quoteSignature === quoteAttemptSignature ? <Link className="estimator-summary__link" to="/bao-gia-cua-toi">Xem yêu cầu báo giá đã gửi <ArrowRightIcon size={15} /></Link> : null}</div>
    </div>{sheetOpen && notice ? <p className="estimator-summary__notice" role="status">{notice}</p> : null}
  </aside>

  return <main className="estimator-page">
    <section className="estimator-hero" aria-labelledby="estimator-title"><BannerImage className="estimator-hero__image" name={routeBanners['/']} alt="" /><div className="estimator-hero__content"><nav className="estimator-breadcrumb" aria-label="Đường dẫn"><Link to="/">Trang chủ</Link><CaretRightIcon size={13} aria-hidden="true" /><Link to="/du-an">Dự án</Link><CaretRightIcon size={13} aria-hidden="true" /><span>Dự toán công trình</span></nav><div className="estimator-hero__copy"><span className="estimator-hero__eyebrow">DỰ TOÁN CÔNG TRÌNH</span><h1 id="estimator-title">Kiến tạo không gian của bạn</h1><p>Lựa chọn không gian, tính toán vật liệu và dự kiến chi phí cho công trình cùng CMID.</p></div></div></section>
    <div className="estimator-workspace">
      <nav className="estimator-page__steps" aria-label="Các bước dự toán">{(['Thiết lập không gian', 'Lựa chọn vật liệu', 'Tổng hợp dự toán'] as const).map((name, index) => <button type="button" key={name} className={step === index + 1 ? 'is-active' : ''} aria-current={step === index + 1 ? 'step' : undefined} onClick={() => { if (index > 0 && !draft.rooms.length) { setNotice('Hãy thêm ít nhất một khu vực để tiếp tục.'); return }; if (index === 1) { setRoomFilterId('all'); setCategory('all'); setSearch(''); setCataloguePage({ filter: '', page: 1 }) }; setStep((index + 1) as 1 | 2 | 3) }}><span>{index + 1}</span>{name}</button>)}</nav>
      {!sheetOpen && notice ? <div className="estimator-feedback" role="status">{notice}</div> : null}
      {isLoading ? <div className="estimator-feedback" role="status">Đang tải danh mục sản phẩm…</div> : null}{errorMessage ? <div className="estimator-feedback" role="alert"><span>Không thể tải dữ liệu mới nhất.</span><button type="button" onClick={retry}>Thử lại</button></div> : null}
      <div className="estimator-page__layout"><section className="estimator-editor" aria-label="Nội dung dự toán">
        <div className="estimator-areas estimator-page__stage" key={step}>
          {step === 1 ? <><div className="estimator-areas__heading"><div><h2>Chọn không gian cần dự toán</h2><p>Chọn một hoặc nhiều khu vực trong công trình của bạn.</p></div></div>
            <RoomChoices selected={activeRoom?.kind} onChoose={chooseRoom} />
            {draft.rooms.length ? <RoomTabs rooms={draft.rooms} selected={activeRoom?.id} label="Danh sách khu vực" onSelect={setActiveRoomId} /> : null}
            {activeRoom ? <RoomEditor room={activeRoom} index={draft.rooms.findIndex((room) => room.id === activeRoom.id)} onChange={(change) => updateRoom(activeRoom.id, (room) => ({ ...room, ...change }))} onDelete={() => { const next = draft.rooms.filter((room) => room.id !== activeRoom.id); setDraft((current) => ({ ...current, rooms: current.rooms.filter((room) => room.id !== activeRoom.id) })); setActiveRoomId(next[0]?.id ?? '') }} /> : <p className="estimator-page__empty">Chọn một loại không gian để bắt đầu.</p>}
            <div className="estimator-page__stage-actions"><button type="button" className="estimator-add-room" onClick={() => addRoom()}><PlusIcon size={18} /> Thêm khu vực khác</button><button type="button" className="button button--gold estimator-page__next" onClick={() => { if (!draft.rooms.length) { setNotice('Hãy thêm ít nhất một khu vực để tiếp tục.'); return }; setNotice(''); setRoomFilterId('all'); setCategory('all'); setSearch(''); setCataloguePage({ filter: '', page: 1 }); setStep(2) }}>Tiếp tục chọn vật liệu <ArrowRightIcon size={18} /></button></div>
          </> : null}
          {step === 2 ? <><div className="estimator-areas__heading"><div><h2>Lựa chọn vật liệu</h2><p>Chọn khu vực, tìm sản phẩm và điều chỉnh phạm vi thi công.</p></div></div>
            <RoomTabs rooms={draft.rooms} selected={filterRoom ? roomFilterId : 'all'} label="Lọc theo không gian" showAll onSelect={(id) => { setRoomFilterId(id); if (id !== 'all') setActiveRoomId(id); setCategory('all'); setSearch(''); setCataloguePage({ filter: '', page: 1 }) }} />
            {activeRoom ? <><div className="estimator-page__filters"><label className="estimator-field"><span>Tìm sản phẩm</span><input type="search" value={search} placeholder="Tên sản phẩm hoặc mã SKU" onChange={(event) => { setSearch(event.target.value); setCataloguePage({ filter: '', page: 1 }) }} /></label><EstimatorCategoryDropdown value={category} categories={categories} onChange={(value) => { setCategory(value); setCataloguePage({ filter: '', page: 1 }) }} /></div>
              <p ref={catalogueStart} className="estimator-page__catalogue-target">Thêm sản phẩm vào: <strong>{activeRoom.name || 'Khu vực chưa đặt tên'}</strong>{!filterRoom ? ' · Chọn một khu vực phía trên để thay đổi.' : !filterRoom.kind || filterRoom.kind === 'custom' ? ' · Không gian tùy chỉnh hiển thị toàn bộ sản phẩm.' : ' · Gợi ý theo loại không gian; chọn Tất cả để xem toàn bộ.'}</p>
              <div className="estimator-page__catalogue" aria-label="Danh sách sản phẩm">{visibleCatalogue.map((product) => { const image = product.images?.find((item) => item.isPrimary) ?? product.images?.[0]; return <article className="estimator-page__catalogue-item" key={product.id}><div className="estimator-page__catalogue-image">{image ? <img src={image.imageUrl} alt="" loading="lazy" /> : <CalculatorIcon size={25} />}</div><div><strong>{product.name}</strong><span>{product.saleType === 'REQUEST_QUOTE' ? 'Liên hệ báo giá' : formatCurrency(product.price)}{product.unit ? ` / ${product.unit}` : ''}</span><small>{product.materialCalculatorEnabled && product.materialCalculatorConfig ? `${product.materialCalculatorConfig.coveragePerUnit} m² / ${product.materialCalculatorConfig.unit}` : 'Nhập số lượng thủ công'}</small></div><button type="button" onClick={() => addProduct(activeRoom.id, product.id)} aria-label={`Thêm ${product.name}`}><PlusIcon size={18} /> Thêm</button></article> })}{!isLoading && !errorMessage && !filteredCatalogue.length ? <p className="estimator-page__empty">Không tìm thấy sản phẩm phù hợp. Chọn Tất cả để xem toàn bộ catalogue.</p> : null}</div>
              {pageCount > 1 ? <nav className="estimator-page__pagination" aria-label="Phân trang sản phẩm"><span>Hiển thị {startIndex + 1}–{Math.min(startIndex + CATALOGUE_PAGE_SIZE, filteredCatalogue.length)} / {filteredCatalogue.length} sản phẩm</span><div><button type="button" disabled={currentPage === 1} aria-label="Trang trước" onClick={() => changeCataloguePage(currentPage - 1)}><ArrowLeftIcon size={16} /></button>{pageNumbers.map((page, index) => <span className="estimator-page__pagination-group" key={page}>{index > 0 && page - pageNumbers[index - 1] > 1 ? <span className="estimator-page__pagination-ellipsis" aria-hidden="true">…</span> : null}<button type="button" className={page === currentPage ? 'is-current' : ''} aria-current={page === currentPage ? 'page' : undefined} aria-label={`Trang ${page}`} onClick={() => changeCataloguePage(page)}>{page}</button></span>)}<button type="button" disabled={currentPage === pageCount} aria-label="Trang sau" onClick={() => changeCataloguePage(currentPage + 1)}><ArrowRightIcon size={16} /></button></div></nav> : null}
              <h3 className="estimator-page__selected-heading">Hạng mục · {activeRoom.name}</h3><div className="estimator-room__items">{activeRoom.lines.map((line) => { const entry = evaluated.find((item) => item.line.id === line.id)!; const image = entry.product?.images?.find((item) => item.isPrimary) ?? entry.product?.images?.[0]; return <div className="estimator-line" key={line.id}><div className="estimator-line__top"><div className="estimator-line__image">{image ? <img src={image.imageUrl} alt="" /> : <CalculatorIcon size={24} />}</div><div className="estimator-line__identity"><span>{entry.config ? `QUY CÁCH ${entry.config.coveragePerUnit} M² / ${entry.config.unit}` : 'NHẬP SỐ LƯỢNG'}</span><strong>{entry.product?.name ?? 'Sản phẩm không còn công khai'}</strong></div><button type="button" className="estimator-icon-button" onClick={() => updateRoom(activeRoom.id, (current) => ({ ...current, lines: current.lines.filter((item) => item.id !== line.id) }))} aria-label={`Xóa ${entry.product?.name ?? 'hạng mục'}`}><TrashIcon size={18} /></button></div>
                {entry.config ? <><div className="estimator-line__fields"><label className="estimator-field"><span>Phạm vi thi công</span><span className="estimator-page__select-wrap"><select value={line.surface} onChange={(event) => updateLine(activeRoom.id, line.id, { surface: event.target.value as Line['surface'] })}><option value="floor">Sàn</option><option value="wall">Tường</option><option value="ceiling">Trần</option></select><CaretDownIcon size={18} aria-hidden="true" /></span></label><label className="estimator-field"><span>Cách tính diện tích</span><span className="estimator-page__select-wrap"><select value={line.areaMode ?? 'manual'} onChange={(event) => updateLine(activeRoom.id, line.id, { areaMode: event.target.value as 'room' | 'manual', area: entry.resolved.area, exclusion: entry.resolved.exclusion })}><option value="room">Theo không gian</option><option value="manual">Nhập trực tiếp</option></select><CaretDownIcon size={18} aria-hidden="true" /></span></label><label className="estimator-field"><span>Diện tích (m²)</span><input type="number" min="0" value={entry.resolved.area} readOnly={line.areaMode === 'room'} onChange={(event) => updateLine(activeRoom.id, line.id, { area: event.target.value })} /></label><label className="estimator-field"><span>Loại trừ (m²)</span><input type="number" min="0" value={entry.resolved.exclusion} readOnly={line.areaMode === 'room'} onChange={(event) => updateLine(activeRoom.id, line.id, { exclusion: event.target.value })} /></label><label className="estimator-field"><span>Hao hụt (%)</span><input type="number" min="0" max="100" value={line.waste} onChange={(event) => updateLine(activeRoom.id, line.id, { waste: event.target.value })} /></label>{entry.config.method === 'PAINT' ? <label className="estimator-field"><span>Số lớp</span><input type="number" min="1" value={line.coats} onChange={(event) => updateLine(activeRoom.id, line.id, { coats: event.target.value })} /></label> : null}</div>{line.areaMode === 'room' && !entry.quantity ? <small className="estimator-page__validation">Nhập kích thước hợp lệ ở bước thiết lập không gian hoặc chọn nhập diện tích trực tiếp.</small> : null}</> : <label className="estimator-field estimator-line__manual"><span>Số lượng nhập thủ công</span><input type="number" min="1" step="1" value={line.quantity} onChange={(event) => updateLine(activeRoom.id, line.id, { quantity: event.target.value })} /></label>}
                <div className="estimator-line__result"><span>{entry.quantity ? `${entry.quantity} ${entry.product?.unit ?? ''}` : 'Chưa xác định số lượng'}</span><strong>{entry.cost === null ? 'Chưa xác định chi phí' : formatCurrency(entry.cost)}</strong></div></div> })}{!activeRoom.lines.length ? <p className="estimator-page__empty">Chưa có vật liệu trong khu vực này.</p> : null}</div></> : null}
            <div className="estimator-page__stage-actions"><button type="button" className="estimator-page__back" onClick={() => setStep(1)}><ArrowLeftIcon size={17} /> Quay lại</button><button type="button" className="button button--gold estimator-page__next" onClick={() => setStep(3)}>Xem tổng hợp <ArrowRightIcon size={18} /></button></div>
          </> : null}
          {step === 3 ? <><div className="estimator-areas__heading"><div><h2>Tổng hợp dự toán</h2><p>Kiểm tra từng khu vực và các hạng mục đã chọn.</p></div></div><div className="estimator-page__review">{draft.rooms.map((room) => <section key={room.id}><div className="estimator-page__review-head"><h3>{room.name || 'Khu vực chưa đặt tên'}</h3><button type="button" onClick={() => { setActiveRoomId(room.id); setRoomFilterId(room.id); setCategory('all'); setSearch(''); setCataloguePage({ filter: '', page: 1 }); setStep(2) }}>Chỉnh sửa</button></div>{room.lines.length ? room.lines.map((line) => { const entry = evaluated.find((item) => item.line.id === line.id)!; return <div key={line.id} className="estimator-page__review-line"><span>{entry.product?.name ?? 'Sản phẩm không còn công khai'}<small>{entry.quantity ? `${entry.quantity} ${entry.product?.unit ?? ''}` : 'Chưa xác định số lượng'}</small></span><strong>{entry.cost === null ? 'Chưa xác định' : formatCurrency(entry.cost)}</strong><button type="button" aria-label={`Xóa ${entry.product?.name ?? 'hạng mục'} khỏi ${room.name}`} onClick={() => updateRoom(room.id, (current) => ({ ...current, lines: current.lines.filter((item) => item.id !== line.id) }))}><TrashIcon size={18} /></button></div> }) : <p>Chưa chọn hạng mục.</p>}</section>)}</div><div className="estimator-note"><span className="estimator-note__mark" /><p>Mỗi khu vực được làm tròn riêng; phần dư không tự cộng sang khu vực khác. Chưa giả định VAT, vận chuyển hoặc nhân công.</p></div><div className="estimator-page__stage-actions"><button type="button" className="estimator-page__back" onClick={() => setStep(2)}><ArrowLeftIcon size={17} /> Quay lại vật liệu</button><button type="button" className="estimator-page__back" onClick={() => { setDraft(emptyEstimate()); setActiveRoomId(''); setStep(1); setNotice('Đã xóa bản nháp.') }}><TrashIcon size={16} /> Xóa bản nháp</button></div></> : null}
        </div>
      </section><div className="estimator-page__desktop-summary">{summary}</div></div>
    </div>
    <div className="estimator-page__mobile-summary"><div><span>Chi phí dự kiến</span><strong>{formatCurrency(total)}</strong></div><button type="button" onClick={() => setSheetOpen(true)}>Xem tổng quan <ArrowRightIcon size={16} /></button></div>
    {sheetOpen ? <EstimatorSheet onClose={() => setSheetOpen(false)}>{summary}</EstimatorSheet> : null}
  </main>
}
