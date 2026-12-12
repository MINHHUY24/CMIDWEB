import { useEffect, useRef, type PointerEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

export function EstimatorSheet({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  const panel = useRef<HTMLDivElement>(null)
  const start = useRef<{ y: number; at: number } | null>(null)
  const moved = useRef(false)
  const closeRef = useRef(onClose)
  useEffect(() => { closeRef.current = onClose }, [onClose])
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null
    const oldOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    panel.current?.focus()
    const keydown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); closeRef.current(); return }
      if (event.key !== 'Tab' || !panel.current) return
      const focusable = [...panel.current.querySelectorAll<HTMLElement>('button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), [tabindex="0"]')]
      if (!focusable.length) { event.preventDefault(); panel.current.focus(); return }
      if (event.shiftKey && (document.activeElement === focusable[0] || document.activeElement === panel.current)) { event.preventDefault(); focusable.at(-1)?.focus() }
      else if (!event.shiftKey && document.activeElement === focusable.at(-1)) { event.preventDefault(); focusable[0].focus() }
    }
    document.addEventListener('keydown', keydown)
    return () => { document.body.style.overflow = oldOverflow; document.removeEventListener('keydown', keydown); previous?.focus() }
  }, [])
  const down = (event: PointerEvent<HTMLButtonElement>) => { moved.current = false; start.current = { y: event.clientY, at: performance.now() }; event.currentTarget.setPointerCapture(event.pointerId); if (panel.current) panel.current.style.transition = 'none' }
  const move = (event: PointerEvent<HTMLButtonElement>) => { if (!start.current || !panel.current) return; const distance = Math.max(0, event.clientY - start.current.y); if (distance > 5) moved.current = true; panel.current.style.transform = `translateY(${distance}px)` }
  const end = (event: PointerEvent<HTMLButtonElement>) => { if (!start.current || !panel.current) return; const distance = Math.max(0, event.clientY - start.current.y); const velocity = distance / Math.max(1, performance.now() - start.current.at); start.current = null; panel.current.style.transition = ''; panel.current.style.transform = ''; if (distance > 100 || (distance > 30 && velocity > .65)) closeRef.current() }
  const cancel = () => { start.current = null; moved.current = true; if (panel.current) { panel.current.style.transition = ''; panel.current.style.transform = '' } }
  return createPortal(<div className="estimator-page estimator-page__sheet-root"><div className="estimator-page__sheet"><div className="estimator-page__sheet-backdrop" onClick={onClose} /><div className="estimator-page__sheet-panel" role="dialog" aria-modal="true" aria-label="Tổng quan dự toán" tabIndex={-1} ref={panel}><button type="button" className="estimator-page__sheet-handle" aria-label="Đóng tổng quan" onPointerDown={down} onPointerMove={move} onPointerUp={end} onPointerCancel={cancel} onClick={() => { if (!moved.current) onClose() }}><span /></button><div className="estimator-page__sheet-content">{children}</div></div></div></div>, document.getElementById('site-modal-root') ?? document.body)
}
