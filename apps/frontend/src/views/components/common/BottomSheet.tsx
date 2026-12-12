import { useEffect, useRef, type PointerEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

export function BottomSheet({ children, onClose, title }: { children: ReactNode; onClose: () => void; title: string }) {
  const panel = useRef<HTMLDivElement>(null)
  const backdrop = useRef<HTMLDivElement>(null)
  const start = useRef<{ y: number; at: number } | null>(null)
  const dragged = useRef(false)
  const closeRef = useRef(onClose)
  useEffect(() => { closeRef.current = onClose }, [onClose])
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    panel.current?.focus()
    const keydown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); closeRef.current(); return }
      if (event.key !== 'Tab' || !panel.current) return
      const focusable = [...panel.current.querySelectorAll<HTMLElement>('button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex="0"]')]
      if (!focusable.length) { event.preventDefault(); panel.current.focus(); return }
      if (event.shiftKey && (document.activeElement === focusable[0] || document.activeElement === panel.current)) { event.preventDefault(); focusable[focusable.length - 1].focus() }
      else if (!event.shiftKey && document.activeElement === focusable[focusable.length - 1]) { event.preventDefault(); focusable[0].focus() }
    }
    document.addEventListener('keydown', keydown)
    return () => { document.body.style.overflow = overflow; document.removeEventListener('keydown', keydown); previous?.focus() }
  }, [])
  const pointerDown = (event: PointerEvent<HTMLButtonElement>) => { dragged.current = false; start.current = { y: event.clientY, at: performance.now() }; event.currentTarget.setPointerCapture(event.pointerId); if (panel.current) panel.current.style.transition = 'none'; if (backdrop.current) backdrop.current.style.transition = 'none' }
  const pointerMove = (event: PointerEvent<HTMLButtonElement>) => {
    if (!start.current || !panel.current || !backdrop.current) return
    const distance = Math.max(0, event.clientY - start.current.y)
    if (distance > 5) dragged.current = true
    panel.current.style.transform = `translateY(${distance}px)`
    backdrop.current.style.opacity = String(Math.max(0, 1 - distance / Math.max(panel.current.offsetHeight, 1)))
  }
  const pointerEnd = (event: PointerEvent<HTMLButtonElement>) => {
    if (!start.current || !panel.current || !backdrop.current) return
    const distance = Math.max(0, event.clientY - start.current.y)
    const velocity = distance / Math.max(1, performance.now() - start.current.at)
    start.current = null
    panel.current.style.transition = ''; backdrop.current.style.transition = ''
    panel.current.style.transform = ''; backdrop.current.style.opacity = ''
    if (distance > 100 || (distance > 30 && velocity > .65)) closeRef.current()
  }
  return createPortal(<div className="cmid-sheet"><div className="cmid-sheet__backdrop" ref={backdrop} onClick={onClose} /><div className="cmid-sheet__panel" ref={panel} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1}><button className="cmid-sheet__handle" type="button" aria-label="Đóng" onClick={() => { if (!dragged.current) onClose() }} onPointerDown={pointerDown} onPointerMove={pointerMove} onPointerUp={pointerEnd} onPointerCancel={pointerEnd}><span /></button><div className="cmid-sheet__scroll">{children}</div></div></div>, document.getElementById('site-modal-root') ?? document.body)
}
