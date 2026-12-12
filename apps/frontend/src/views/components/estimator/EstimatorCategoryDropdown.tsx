import { CaretDownIcon, CheckIcon } from '@phosphor-icons/react'
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'

export function EstimatorCategoryDropdown({ value, categories, onChange }: { value: string; categories: [string, string][]; onChange: (value: string) => void }) {
  const [open, setOpen] = useState(false)
  const [above, setAbove] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const id = useId()
  const options: [string, string][] = [['all', 'Tất cả danh mục'], ...categories]
  const selected = options.find(([key]) => key === value)?.[1] ?? 'Tất cả danh mục'
  useEffect(() => {
    if (!open) return
    list.current?.querySelector<HTMLButtonElement>('[aria-selected="true"]')?.focus()
    const outside = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false) }
    const focusOutside = (event: FocusEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false) }
    const escape = (event: globalThis.KeyboardEvent) => { if (event.key === 'Escape') { event.preventDefault(); setOpen(false); trigger.current?.focus() } }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('focusin', focusOutside)
    document.addEventListener('keydown', escape)
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('focusin', focusOutside); document.removeEventListener('keydown', escape) }
  }, [open])
  const move = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
    const buttons = Array.from(list.current?.querySelectorAll<HTMLButtonElement>('[role="option"]') ?? [])
    if (!buttons.length) return
    event.preventDefault()
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement)
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : Math.max(0, Math.min(buttons.length - 1, index + (event.key === 'ArrowDown' ? 1 : -1)))
    buttons[next].focus()
  }
  return <div className="estimator-field estimator-page__category" ref={root}>
    <span id={`${id}-label`}>Danh mục</span>
    <button ref={trigger} type="button" className="estimator-page__category-trigger" aria-labelledby={`${id}-label ${id}-value`} aria-haspopup="listbox" aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => { if (!open && trigger.current) { const rect = trigger.current.getBoundingClientRect(); setAbove(window.innerHeight - rect.bottom < 250 && rect.top > window.innerHeight - rect.bottom) }; setOpen(!open) }}><span id={`${id}-value`}>{selected}</span><CaretDownIcon size={18} aria-hidden="true" /></button>
    {open ? <div id={id} ref={list} className={`estimator-page__category-menu${above ? ' is-above' : ''}`} role="listbox" aria-label="Danh mục" onKeyDown={move}>{options.map(([key, name]) => <button key={key} type="button" role="option" aria-selected={value === key} onClick={() => { onChange(key); setOpen(false); trigger.current?.focus() }}><span>{name}</span>{value === key ? <CheckIcon size={17} aria-hidden="true" /> : null}</button>)}</div> : null}
  </div>
}
