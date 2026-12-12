import { CaretDownIcon, MagnifyingGlassIcon } from '@phosphor-icons/react'
import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import type { Product } from '../../../models/product'

type PickerProduct = Pick<Product, 'id' | 'name'>

export function ComparisonProductPicker({ label, value, options, loading, error, onRetry, onSelect }: {
  label: string
  value?: PickerProduct
  options: PickerProduct[]
  loading: boolean
  error: string | null
  onRetry: () => void
  onSelect: (product: PickerProduct) => void
}) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [position, setPosition] = useState<CSSProperties>({ visibility: 'hidden' })
  const triggerRef = useRef<HTMLButtonElement>(null)
  const popupRef = useRef<HTMLDivElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const popupId = useId()
  const filtered = options.filter((product) => product.name.toLocaleLowerCase('vi').includes(query.trim().toLocaleLowerCase('vi')))

  useLayoutEffect(() => {
    if (!open) return
    const updatePosition = () => {
      const rect = triggerRef.current?.getBoundingClientRect()
      if (!rect) return
      const margin = 12
      const gap = 6
      const width = Math.min(Math.max(rect.width, 280), window.innerWidth - margin * 2)
      const below = Math.max(0, window.innerHeight - rect.bottom - gap - margin)
      const above = Math.max(0, rect.top - gap - margin)
      const showAbove = below < 220 && above > below
      const available = showAbove ? above : below
      setPosition({ left: Math.max(margin, Math.min(rect.left, window.innerWidth - margin - width)), width, maxHeight: Math.min(360, available), ...(showAbove ? { bottom: window.innerHeight - rect.top + gap } : { top: rect.bottom + gap }) })
    }
    updatePosition()
    window.addEventListener('resize', updatePosition)
    window.addEventListener('scroll', updatePosition, true)
    return () => { window.removeEventListener('resize', updatePosition); window.removeEventListener('scroll', updatePosition, true) }
  }, [open])

  useEffect(() => {
    if (!open) return
    searchRef.current?.focus()
    const outside = (event: PointerEvent) => {
      if (!triggerRef.current?.contains(event.target as Node) && !popupRef.current?.contains(event.target as Node)) setOpen(false)
    }
    const keydown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); setOpen(false); triggerRef.current?.focus() }
    }
    const focusOutside = (event: FocusEvent) => {
      if (!triggerRef.current?.contains(event.target as Node) && !popupRef.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', keydown)
    document.addEventListener('focusin', focusOutside)
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', keydown); document.removeEventListener('focusin', focusOutside) }
  }, [open])

  const moveOption = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    const buttons = Array.from(popupRef.current?.querySelectorAll<HTMLButtonElement>('.comparison-product-picker__option') ?? [])
    if (!buttons.length) return
    event.preventDefault()
    const current = buttons.indexOf(document.activeElement as HTMLButtonElement)
    const next = current < 0 ? (event.key === 'ArrowDown' ? 0 : buttons.length - 1) : Math.max(0, Math.min(buttons.length - 1, current + (event.key === 'ArrowDown' ? 1 : -1)))
    buttons[next].focus()
  }

  return <div className="comparison-product-picker">
    <span className="comparison-product-picker__label">{label}</span>
    <button ref={triggerRef} type="button" className="comparison-product-picker__trigger" aria-label={`${label}${value ? `: ${value.name}` : ''}`} aria-expanded={open} aria-controls={open ? popupId : undefined} onClick={() => { setQuery(''); setOpen(!open) }}>
      <span>{value?.name ?? 'Chọn sản phẩm'}</span><CaretDownIcon size={17} aria-hidden="true" />
    </button>
    {open ? createPortal(<div id={popupId} ref={popupRef} className="comparison-product-picker__popup" style={position} role="group" aria-label={label} onKeyDown={moveOption}>
      <label className="comparison-product-picker__search"><MagnifyingGlassIcon size={18} aria-hidden="true" /><span className="sr-only">Tìm sản phẩm</span><input ref={searchRef} type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Tìm sản phẩm" /></label>
      <div className="comparison-product-picker__list">
        {loading ? <p>Đang tải sản phẩm…</p> : error ? <p>Không thể tải sản phẩm. <button type="button" onClick={onRetry}>Thử lại</button></p> : filtered.length ? filtered.map((product) => <button type="button" key={product.id} className="comparison-product-picker__option" onClick={() => { setOpen(false); onSelect(product); triggerRef.current?.focus() }}>{product.name}</button>) : <p>Không tìm thấy sản phẩm phù hợp.</p>}
      </div>
    </div>, document.getElementById('site-modal-root') ?? document.body) : null}
  </div>
}
