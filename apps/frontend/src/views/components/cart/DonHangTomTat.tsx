/*
 * Vai trò: Tóm tắt sản phẩm, số lượng, phí và tổng tiền trước thanh toán.
 */
import { CaretDownIcon, ClockIcon, GiftIcon, LockKeyIcon, QrCodeIcon, ShieldCheckIcon } from '@phosphor-icons/react'
import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import type { CartItem } from '../../../controllers/state/GioHangContext'
import { formatCurrency } from '../../utils/formatCurrency'
import { getOrderCosts, getProductPrice } from '../../../models/order'
import { useLanguage } from '../../../controllers/state/NgonNguContext'
import { useUser } from '../../../controllers/state/NguoiDungContext'
import { getProductName } from '../../utils/localizeProduct'
import { getAccountPromotions, previewPromotion, type AccountPromotion, type AppliedPromotion } from '../../../services/promotion.service'
import type { CheckoutOrder } from '../../../services/order.service'
import { formatRemainingTime } from '../../utils/formatRemainingTime'

interface DonHangTomTatProps {
  items: CartItem[]
  actionLabel: string
  actionTo?: string
  formId?: string
  onAction?: () => void
  showProducts?: boolean
  disabled?: boolean
  pendingPayment?: {
    order: CheckoutOrder
    remainingSeconds: number
    isCancelling: boolean
    error: string
    focusReopen: boolean
    onReopen: () => void
    onCancel: () => void
  }
}

export function DonHangTomTat({ items, actionLabel, actionTo, formId, onAction, showProducts = false, disabled = false, pendingPayment }: DonHangTomTatProps) {
  const { content, language } = useLanguage()
  const { user } = useUser()
  const [promotionCode, setPromotionCode] = useState('')
  const [appliedPromotion, setAppliedPromotion] = useState<{
    promotion: AppliedPromotion
    subtotal: number
  } | null>(null)
  const [promotionError, setPromotionError] = useState('')
  const [isApplyingPromotion, setIsApplyingPromotion] = useState(false)
  const [isAccountPromotionsOpen, setIsAccountPromotionsOpen] = useState(false)
  const reopenButtonRef = useRef<HTMLButtonElement>(null)
  const focusReopen = pendingPayment?.focusReopen

  useEffect(() => {
    if (focusReopen) reopenButtonRef.current?.focus()
  }, [focusReopen])

  const cartSubtotal = items.reduce((total, item) => total + getProductPrice(item.product.price) * item.quantity, 0)
  const promotion = appliedPromotion?.subtotal === cartSubtotal ? appliedPromotion.promotion : null
  const order = pendingPayment?.order
  const subtotal = order?.subtotal ?? cartSubtotal
  const costs = order ?? getOrderCosts(cartSubtotal, promotion?.discount)
  const shippingFee = order?.shippingFee ?? 0
  const visibleCartItems = showProducts ? items : []
  const summaryItems = order?.items ?? visibleCartItems.map(({ product, quantity }) => ({
    productId: product.id,
    name: getProductName(product, language),
    image: (product.images.find((image) => image.isPrimary) ?? product.images[0])?.imageUrl,
    unit: product.unit,
    price: getProductPrice(product.price),
    quantity,
  }))
  const customerId = user?.id
  const emptyMessage = content.cart.accountPromotionsEmpty
  const promotionQuery = customerId && !order ? JSON.stringify([customerId, cartSubtotal, emptyMessage]) : null
  const [promotionResult, setPromotionResult] = useState<{
    query: string
    promotions: AccountPromotion[]
    error: string
  } | null>(null)
  const currentResult = promotionResult?.query === promotionQuery ? promotionResult : null
  const accountPromotions = currentResult?.promotions ?? []
  const accountPromotionsError = currentResult?.error ?? ''
  const isAccountPromotionsLoading = promotionQuery !== null && currentResult === null

  useEffect(() => {
    if (!promotionQuery) return

    let isCurrent = true
    void getAccountPromotions(cartSubtotal)
      .then((promotions) => {
        if (isCurrent) setPromotionResult({ query: promotionQuery, promotions, error: '' })
      })
      .catch((error: unknown) => {
        if (!isCurrent) return
        setPromotionResult({
          query: promotionQuery,
          promotions: [],
          error: error instanceof Error ? error.message : emptyMessage,
        })
      })

    return () => {
      isCurrent = false
    }
  }, [cartSubtotal, emptyMessage, promotionQuery])

  async function applyPromotion(codeValue = promotionCode) {
    const code = codeValue.trim()

    if (!code) {
      setPromotionError(content.cart.promotionRequired)
      return
    }

    setIsApplyingPromotion(true)
    setPromotionError('')

    try {
      const appliedPromotion = await previewPromotion({ code, subtotal: cartSubtotal })
      setAppliedPromotion({ promotion: appliedPromotion, subtotal: cartSubtotal })
      setPromotionCode(appliedPromotion.code)
    } catch (error) {
      setAppliedPromotion(null)
      setPromotionError(error instanceof Error ? error.message : content.cart.promotionRequired)
    } finally {
      setIsApplyingPromotion(false)
    }
  }

  function removePromotion() {
    setAppliedPromotion(null)
    setPromotionCode('')
    setPromotionError('')
  }

  function toggleAccountPromotions() {
    setIsAccountPromotionsOpen((isOpen) => !isOpen)
  }

  async function applyAccountPromotion(option: AccountPromotion) {
    if (!option.isEligible) return
    setPromotionCode(option.code)
    await applyPromotion(option.code)
  }

  const heading = showProducts || order ? content.cart.itemSummary : content.cart.summary

  return (
    <aside className="order-summary" aria-label={heading}>
      <h2>{heading}</h2>

      {showProducts || order ? (
        <div className="order-summary__items">
          {summaryItems.map((item) => (
            <article key={item.productId} className="order-summary__item">
              {item.image ? <img src={item.image} alt="" loading="lazy" decoding="async" /> : <span aria-hidden="true" />}
              <div>
                <h3>{item.name}</h3>
                <p>{item.quantity} {item.unit ?? content.common.product}</p>
              </div>
              <strong>{formatCurrency(item.price * item.quantity, language)}</strong>
            </article>
          ))}
        </div>
      ) : null}

      {!order ? <div className="order-summary__promotion">
        <label htmlFor={`promotion-code-${formId ?? 'cart'}`}>{content.cart.promotionCode}</label>
        <div className="order-summary__promotion-field">
          <input
            id={`promotion-code-${formId ?? 'cart'}`}
            type="text"
            autoCapitalize="characters"
            autoComplete="off"
            placeholder={content.cart.promotionCodePlaceholder}
            value={promotionCode}
            onChange={(event) => {
              setPromotionCode(event.target.value.toLocaleUpperCase(language === 'vi' ? 'vi-VN' : 'en-US'))
              setAppliedPromotion(null)
              setPromotionError('')
            }}
            disabled={isApplyingPromotion}
            aria-describedby={promotionError ? `promotion-status-${formId ?? 'cart'}` : undefined}
          />
          <button
            className="button button--outline order-summary__promotion-action"
            type="button"
            onClick={promotion ? removePromotion : () => void applyPromotion()}
            disabled={isApplyingPromotion}
          >
            {promotion ? content.cart.removePromotion : content.cart.applyPromotion}
          </button>
        </div>
        <div
          className={promotion || promotionError ? 'order-summary__promotion-feedback is-visible' : 'order-summary__promotion-feedback'}
          id={`promotion-status-${formId ?? 'cart'}`}
          aria-live="polite"
          aria-atomic="true"
        >
          <div className="order-summary__promotion-feedback-inner">
            {promotion ? <p className="order-summary__promotion-success">{content.cart.promotionApplied(promotion.code)}</p> : null}
            {promotionError ? <p className="order-summary__promotion-error">{promotionError}</p> : null}
          </div>
        </div>
        {user ? (
          <div className="order-summary__account-promotions">
            <button
              className={isAccountPromotionsOpen ? 'order-summary__account-promotions-toggle is-open' : 'order-summary__account-promotions-toggle'}
              type="button"
              onClick={toggleAccountPromotions}
              aria-expanded={isAccountPromotionsOpen}
              aria-controls={`account-promotions-${formId ?? 'cart'}`}
            >
              <span><GiftIcon size={17} weight="regular" aria-hidden="true" />{content.cart.chooseAccountPromotion}</span>
              <CaretDownIcon size={16} aria-hidden="true" />
            </button>
            <div
              className={isAccountPromotionsOpen ? 'order-summary__account-promotions-panel is-open' : 'order-summary__account-promotions-panel'}
              id={`account-promotions-${formId ?? 'cart'}`}
              aria-hidden={!isAccountPromotionsOpen}
              inert={!isAccountPromotionsOpen}
            >
              <div className="order-summary__account-promotions-panel-inner">
                <div className="order-summary__account-promotions-list" aria-label={content.cart.accountPromotions}>
                {isAccountPromotionsLoading && accountPromotions.length === 0 ? <p>{content.cart.accountPromotionsLoading}</p> : null}
                {accountPromotionsError ? <p className="order-summary__promotion-error" role="alert">{accountPromotionsError}</p> : null}
                {!isAccountPromotionsLoading && !accountPromotionsError && accountPromotions.length === 0 ? <p>{content.cart.accountPromotionsEmpty}</p> : null}
                {accountPromotions.map((option) => (
                  <button
                    key={option.code}
                    className={option.isEligible ? 'order-summary__account-promotion order-summary__account-promotion--eligible' : 'order-summary__account-promotion'}
                    type="button"
                    disabled={!option.isEligible || isApplyingPromotion}
                    onClick={() => void applyAccountPromotion(option)}
                  >
                    <strong>{option.code}</strong>
                    <span>{option.name}</span>
                    <small className={option.isEligible ? undefined : 'order-summary__account-promotion-reason'}>{option.message}</small>
                  </button>
                ))}
                </div>
              </div>
            </div>
          </div>
        ) : null}
        {promotion && formId ? <input form={formId} name="promotionCode" type="hidden" value={promotion.code} /> : null}
      </div> : null}

      <dl className="order-summary__costs">
        <div>
          <dt>{content.cart.subtotal}</dt>
          <dd>{formatCurrency(subtotal, language)}</dd>
        </div>
        {(order ? costs.discount > 0 : promotion) ? (
          <div>
            <dt>{content.cart.discount}</dt>
            <dd className="order-summary__discount">-{formatCurrency(costs.discount, language)}</dd>
          </div>
        ) : null}
        <div>
          <dt>{content.cart.shipping}</dt>
          {shippingFee === 0 ? (
            <dd className="order-summary__free">{content.cart.free}</dd>
          ) : (
            <dd>{formatCurrency(shippingFee, language)}</dd>
          )}
        </div>
        <div>
          <dt>VAT (10%)</dt>
          <dd>{formatCurrency(costs.vat, language)}</dd>
        </div>
      </dl>

      <div className="order-summary__total">
        <span>{content.cart.total}</span>
        <strong>{formatCurrency(costs.total, language)}</strong>
      </div>

      {pendingPayment ? (
        <div className="order-summary__payment-actions">
          <div className="order-summary__payment-status">
            <p className="order-summary__payment-heading">
              <ClockIcon size={18} aria-hidden="true" />
              {content.checkout.paymentQrWaiting}
            </p>
            <div className="order-summary__payment-time">
              <span>{content.checkout.paymentTimeRemaining}</span>
              <strong role="timer">{formatRemainingTime(pendingPayment.remainingSeconds)}</strong>
            </div>
            <p className="order-summary__payment-note">
              {pendingPayment.remainingSeconds > 0 ? content.checkout.paymentItemsHeld : content.checkout.paymentQrExpired}
            </p>
          </div>
          <button
            ref={reopenButtonRef}
            className="button button--gold order-summary__action"
            type="button"
            onClick={pendingPayment.onReopen}
            disabled={pendingPayment.isCancelling || pendingPayment.remainingSeconds <= 0}
          >
            <QrCodeIcon size={18} aria-hidden="true" />
            {content.checkout.paymentReopenQr}
          </button>
          <button
            className="button button--ghost order-summary__action"
            type="button"
            onClick={pendingPayment.onCancel}
            disabled={pendingPayment.isCancelling}
          >
            {content.checkout.paymentCancelPendingOrder}
          </button>
          {pendingPayment.error ? <p className="checkout-form__payment-error" role="alert">{pendingPayment.error}</p> : null}
        </div>
      ) : actionTo && !onAction ? (
        <Link className="button button--gold order-summary__action" to={actionTo}>
          {actionLabel}
        </Link>
      ) : (
        <button
          className="button button--gold order-summary__action"
          type={onAction ? 'button' : 'submit'}
          form={onAction ? undefined : formId}
          onClick={onAction}
          disabled={disabled}
        >
          {actionLabel}
        </button>
      )}

      <p className="order-summary__privacy">
        <LockKeyIcon size={16} aria-hidden="true" />
        {content.cart.privacy}
      </p>
      {!showProducts && !order ? (
        <p className="order-summary__assurance">
          <ShieldCheckIcon size={28} weight="thin" aria-hidden="true" />
          {content.cart.assurance}
        </p>
      ) : null}
    </aside>
  )
}
