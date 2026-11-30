/*
 * Vai trò: Dialog QR thanh toán và đồng hồ đếm hạn giao dịch.
 */
import { CircleNotchIcon, XIcon } from '@phosphor-icons/react'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { formatRemainingTime } from '../../utils/formatRemainingTime'

type PaymentQrDialogLabels = {
  title: string
  amount: string
  orderCode: string
  recipient: string
  waiting: string
  waitingDescription?: string
  qrUnavailable: string
  timeRemaining: string
  cancel: string
  close: string
}

type PaymentQrDialogProps = {
  amount: string
  orderCode: string
  recipientName?: string
  recipientDetail?: string
  qrImageUrl?: string
  remainingSeconds: number
  labels: PaymentQrDialogLabels
  onCancel: () => void
}

export function PaymentQrDialog({
  amount,
  orderCode,
  recipientName,
  recipientDetail,
  qrImageUrl,
  remainingSeconds,
  labels,
  onCancel,
}: PaymentQrDialogProps) {
  const [failedQrUrl, setFailedQrUrl] = useState<string>()
  const closeButtonRef = useRef<HTMLButtonElement>(null)
  const onCancelRef = useRef(onCancel)

  useEffect(() => {
    onCancelRef.current = onCancel
  }, [onCancel])

  useEffect(() => {
    const previouslyFocusedElement = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null
    const previousOverflow = document.body.style.overflow
    const previousPaddingRight = document.body.style.paddingRight
    const scrollbarWidth = Math.max(0, window.innerWidth - document.documentElement.clientWidth)
    const focusFrame = window.requestAnimationFrame(() => closeButtonRef.current?.focus())

    document.body.style.overflow = 'hidden'
    if (scrollbarWidth > 0) document.body.style.paddingRight = `${scrollbarWidth}px`

    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      onCancelRef.current()
    }

    document.addEventListener('keydown', closeOnEscape)

    return () => {
      window.cancelAnimationFrame(focusFrame)
      document.removeEventListener('keydown', closeOnEscape)
      document.body.style.overflow = previousOverflow
      document.body.style.paddingRight = previousPaddingRight

      if (previouslyFocusedElement?.isConnected) {
        previouslyFocusedElement.focus({ preventScroll: true })
      }
    }
  }, [])

  const dialog = (
    <div className="payment-qr-dialog-backdrop" role="presentation" onMouseDown={onCancel}>
      <section
        className="payment-qr-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="payment-qr-dialog-title"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <button ref={closeButtonRef} type="button" className="payment-qr-dialog__close" aria-label={labels.close} onClick={onCancel}>
          <XIcon size={22} weight="regular" aria-hidden="true" />
        </button>

        <div className="payment-qr-dialog__code-side">
          {qrImageUrl && qrImageUrl !== failedQrUrl ? (
            <div className="payment-qr-dialog__qr-image-frame">
              <div className="payment-qr-dialog__bank-heading">VietinBank <span>VietQR</span></div>
              <img
                className="payment-qr-dialog__qr-image"
                src={qrImageUrl}
                alt="Mã QR thanh toán"
                referrerPolicy="no-referrer"
                onError={() => setFailedQrUrl(qrImageUrl)}
              />
              {recipientName && recipientDetail ? (
                <div className="payment-qr-dialog__bank-recipient">
                  <strong>{recipientName}</strong>
                  <span>{recipientDetail}</span>
                </div>
              ) : null}
            </div>
          ) : (
            <p className="payment-qr-dialog__qr-unavailable" role="status">{labels.qrUnavailable}</p>
          )}
        </div>

        <div className="payment-qr-dialog__details">
          <h2 id="payment-qr-dialog-title">{labels.title}</h2>
          <dl>
            <div className="payment-qr-dialog__amount-row">
              <dt>{labels.amount}</dt>
              <dd>{amount}</dd>
            </div>
            <div>
              <dt>{labels.orderCode}</dt>
              <dd>{orderCode}</dd>
            </div>
            {recipientName && recipientDetail && (!qrImageUrl || qrImageUrl === failedQrUrl) ? (
              <div>
                <dt>{labels.recipient}</dt>
                <dd>
                  <strong>{recipientName}</strong>
                  <span>{recipientDetail}</span>
                </dd>
              </div>
            ) : null}
          </dl>

          <div className="payment-qr-dialog__status" aria-live="polite">
            <CircleNotchIcon size={22} weight="bold" aria-hidden="true" />
            <div>
              <strong>{labels.waiting}</strong>
              {labels.waitingDescription ? <p>{labels.waitingDescription}</p> : null}
            </div>
          </div>

          <div className="payment-qr-dialog__timer" aria-live="polite">
            <span>{labels.timeRemaining}</span>
            <strong>{formatRemainingTime(remainingSeconds)}</strong>
          </div>

          <button type="button" className="button button--ghost payment-qr-dialog__cancel" onClick={onCancel}>
            {labels.cancel}
          </button>
        </div>
      </section>
    </div>
  )

  const modalRoot = typeof document === 'undefined'
    ? null
    : document.getElementById('site-modal-root') ?? document.body

  return modalRoot ? createPortal(dialog, modalRoot) : dialog
}
