import { ArrowsLeftRightIcon, CheckIcon, MagnifyingGlassIcon, PlusCircleIcon, XIcon } from '@phosphor-icons/react'
import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { MAX_COMPARISON_PRODUCTS, useComparison } from '../../../controllers/state/comparison-context'
import { useProductsController } from '../../../controllers/catalog/useProductsController'
import type { Product } from '../../../models/product'

export function CompareButton({ product }: { product: Product }) {
  const comparison = useComparison()
  if (!comparison || product.isComparable === false || !product.category || !['ACTIVE', 'OUT_OF_STOCK'].includes(product.status)) return null
  const selected = comparison.ids.includes(product.id)
  return <button type="button" className="compare-button" aria-pressed={selected} aria-label={`${selected ? 'Bỏ khỏi so sánh' : 'Thêm vào so sánh'}: ${product.name}`} title={selected ? 'Bỏ khỏi so sánh' : 'Thêm vào so sánh'} onClick={() => comparison.toggle(product)}>{selected ? <CheckIcon size={16} /> : <ArrowsLeftRightIcon size={16} />} {selected ? 'Đã chọn' : 'So sánh'}</button>
}

export function ComparisonTray() {
  const comparison = useComparison()
  const [open, setOpen] = useState(false)
  const [activeSlot, setActiveSlot] = useState<number | null>(null)
  const [search, setSearch] = useState('')
  const trayRef = useRef<HTMLElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const pickerTriggerRef = useRef<HTMLButtonElement>(null)
  const previousRect = useRef<DOMRect | null>(null)
  const dragRef = useRef<{ y: number; time: number } | null>(null)
  const didDrag = useRef(false)
  const { pathname } = useLocation()
  const { products: catalogue, isLoading: loadingCatalogue, errorMessage: catalogueError, retry: retryCatalogue } = useProductsController({ enabled: open && activeSlot !== null })
  const changeOpen = (next: boolean) => { previousRect.current = trayRef.current?.getBoundingClientRect() ?? null; setOpen(next); if (!next) setActiveSlot(null) }
  useLayoutEffect(() => {
    const element = trayRef.current
    const before = previousRect.current
    previousRect.current = null
    if (!element || !before || typeof element.animate !== 'function' || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
    const after = element.getBoundingClientRect()
    if (!after.width || !after.height) return
    const base = open ? 'translateX(-50%)' : 'translateX(0)'
    element.animate([
      { transform: `translate(${before.left - after.left}px, ${before.top - after.top}px) ${base} scale(${before.width / after.width}, ${before.height / after.height})`, transformOrigin: 'top left' },
      { transform: base, transformOrigin: 'top left' },
    ], { duration: 300, easing: 'cubic-bezier(.2,.8,.2,1)' })
  }, [open])
  useEffect(() => {
    if (!open) return
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape') { if (activeSlot !== null) { setActiveSlot(null); pickerTriggerRef.current?.focus(); return }; previousRect.current = trayRef.current?.getBoundingClientRect() ?? null; setOpen(false) } }
    document.addEventListener('keydown', close)
    return () => document.removeEventListener('keydown', close)
  }, [open, activeSlot])
  useEffect(() => {
    if (activeSlot === null) return
    searchRef.current?.focus()
    const closeOutside = (event: globalThis.PointerEvent) => { if (!trayRef.current?.contains(event.target as Node)) setActiveSlot(null) }
    document.addEventListener('pointerdown', closeOutside)
    return () => document.removeEventListener('pointerdown', closeOutside)
  }, [activeSlot])
  const startDrag = (event: PointerEvent<HTMLButtonElement>) => {
    dragRef.current = { y: event.clientY, time: performance.now() }
    didDrag.current = false
    event.currentTarget.setPointerCapture(event.pointerId)
    if (trayRef.current) trayRef.current.style.transition = 'none'
  }
  const moveDrag = (event: PointerEvent<HTMLButtonElement>) => {
    if (dragRef.current && trayRef.current) { const distance = Math.max(0, event.clientY - dragRef.current.y); if (distance > 5) didDrag.current = true; trayRef.current.style.translate = `0 ${distance}px` }
  }
  const endDrag = (event: PointerEvent<HTMLButtonElement>) => {
    const start = dragRef.current
    if (!start) return
    const distance = Math.max(0, event.clientY - start.y)
    const velocity = distance / Math.max(1, performance.now() - start.time)
    dragRef.current = null
    if (trayRef.current) { trayRef.current.style.transition = ''; trayRef.current.style.translate = '' }
    if (distance > 90 || (distance > 25 && velocity > .65)) changeOpen(false)
  }
  if (!comparison || ['/thanh-toan', '/gio-hang'].includes(pathname)) return null
  const { ids, products, message, remove, retry, dismissMessage } = comparison
  const options = catalogue.filter((product) => product.category && product.isComparable !== false && ['ACTIVE', 'OUT_OF_STOCK'].includes(product.status) && !ids.includes(product.id) && product.name.toLocaleLowerCase('vi').includes(search.trim().toLocaleLowerCase('vi')))
  return <>
    {message ? <div className="comparison-message" role="status"><span>{message}</span>{ids.length && /không thể|chưa tải/i.test(message) ? <button type="button" onClick={retry}>Thử lại</button> : null}<button type="button" onClick={dismissMessage} aria-label="Đóng thông báo"><XIcon size={16} /></button></div> : null}
    {ids.length ? <aside ref={trayRef} tabIndex={-1} className={`comparison-tray${open ? ' comparison-tray--open' : ''}`} aria-label="Danh sách so sánh">
      {!open ? <button type="button" className="comparison-tray__pill" onClick={() => changeOpen(true)}><span className="comparison-tray__pill-icon"><ArrowsLeftRightIcon size={20} /></span><span>So sánh <strong>({ids.length})</strong></span></button> : <>
        <button type="button" className="comparison-tray__handle" aria-label="Thu gọn danh sách so sánh" onPointerDown={startDrag} onPointerMove={moveDrag} onPointerUp={endDrag} onPointerCancel={endDrag} onClick={() => { if (!didDrag.current) changeOpen(false) }}><span /></button>
        <div className="comparison-tray__products">{ids.map((id) => { const product = products.find((item) => item.id === id); return product ? <div className="comparison-tray__product" key={id}>{product.images[0] ? <img src={product.images[0].imageUrl} alt="" /> : <span className="comparison-tray__image-placeholder" />}<span title={product.name}>{product.name}</span><button type="button" onClick={() => remove(product.id)} aria-label={`Bỏ ${product.name}`}><XIcon size={14} /></button></div> : <div className="comparison-tray__product comparison-tray__loading" key={id}>{message ? 'Chưa tải được sản phẩm.' : 'Đang tải sản phẩm…'}</div> })}{Array.from({ length: MAX_COMPARISON_PRODUCTS - ids.length }, (_, index) => <button className="comparison-tray__empty" type="button" key={index} disabled={products.length !== ids.length} aria-label={`Chọn sản phẩm so sánh ${ids.length + index + 1}`} aria-expanded={activeSlot === index} aria-controls="comparison-product-picker" onClick={(event) => { pickerTriggerRef.current = event.currentTarget; setSearch(''); setActiveSlot(activeSlot === index ? null : index) }}><PlusCircleIcon size={24} weight="light" /><span>Chọn sản phẩm<br />so sánh</span></button>)}</div>
        {activeSlot !== null ? <div id="comparison-product-picker" className="comparison-picker" role="group" aria-label="Chọn sản phẩm so sánh"><div className="comparison-picker__heading"><strong>Chọn sản phẩm so sánh</strong><button type="button" aria-label="Đóng chọn sản phẩm" onClick={() => { setActiveSlot(null); pickerTriggerRef.current?.focus() }}><XIcon size={18} /></button></div><label className="comparison-picker__search"><MagnifyingGlassIcon size={18} aria-hidden="true" /><span className="sr-only">Tìm sản phẩm</span><input ref={searchRef} value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Tìm sản phẩm" /></label><div className="comparison-picker__list">{loadingCatalogue ? <p>Đang tải sản phẩm…</p> : catalogueError ? <p>Không thể tải sản phẩm. <button type="button" onClick={retryCatalogue}>Thử lại</button></p> : options.length ? options.map((product) => <button type="button" className="comparison-picker__option" key={product.id} onClick={() => { comparison.toggle(product); setActiveSlot(null); if (ids.length + 1 >= MAX_COMPARISON_PRODUCTS) trayRef.current?.focus(); else pickerTriggerRef.current?.focus() }}>{product.images[0] ? <img src={product.images[0].imageUrl} alt="" /> : <span className="comparison-picker__placeholder" />}<span>{product.name}</span></button>) : <p>Không tìm thấy sản phẩm phù hợp.</p>}</div></div> : null}
        <div className="comparison-tray__actions"><strong>Đã chọn {ids.length} sản phẩm</strong><div><button type="button" className="comparison-tray__collapse" onClick={() => changeOpen(false)}>Thu gọn</button>{ids.length >= 2 && products.length === ids.length ? <Link className="button button--small comparison-tray__confirm" to="/so-sanh" onClick={() => changeOpen(false)}>So sánh</Link> : <button className="button button--small comparison-tray__confirm" type="button" disabled>So sánh</button>}</div></div>
      </>}
    </aside> : null}
  </>
}
