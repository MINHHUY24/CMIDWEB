/*
 * Vai trò: Tóm tắt sản phẩm, số lượng, phí và tổng tiền trước thanh toán.
 */
import { CaretDownIcon, GiftIcon, LockKeyIcon, ShieldCheckIcon } from '@phosphor-icons/react'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import type { CartItem } from '../../../controllers/state/GioHangContext'
import { formatCurrency } from '../../utils/formatCurrency'
import { getOrderCosts, getProductPrice } from '../../../models/order'
import { useLanguage } from '../../../controllers/state/NgonNguContext'
import { useUser } from '../../../controllers/state/NguoiDungContext'
import { getProductName } from '../../utils/localizeProduct'
import { getAccountPromotions, previewPromotion, type AccountPromotion, type AppliedPromotion } from '../../../services/promotion.service'

interface DonHangTomTatProps {
  items: CartItem[]
  actionLabel: string
  actionTo?: string
  formId?: string
  onAction?: () => void
  showProducts?: boolean
  disabled?: boolean
}

export function DonHangTomTat({ items, actionLabel, actionTo, formId, onAction, showProducts = false, disabled = false }: DonHangTomTatProps) {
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
  const subtotal = items.reduce((total, item) => total + getProductPrice(item.product.price) * item.quantity, 0)
  const promotion = appliedPromotion?.subtotal === subtotal ? appliedPromotion.promotion : null
  const costs = getOrderCosts(subtotal, promotion?.discount)
  const customerId = user?.id
  const emptyMessage = content.cart.accountPromotionsEmpty
  const promotionQuery = customerId ? JSON.stringify([customerId, subtotal, emptyMessage]) : null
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
    void getAccountPromotions(subtotal)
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
  }, [emptyMessage, promotionQuery, subtotal])

  async function applyPromotion(codeValue = promotionCode) {
    const code = codeValue.trim()

    if (!code) {
      setPromotionError(content.cart.promotionRequired)
      return
    }

    setIsApplyingPromotion(true)
    setPromotionError('')

    try {
      const appliedPromotion = await previewPromotion({ code, subtotal })
      setAppliedPromotion({ promotion: appliedPromotion, subtotal })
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

  return (
    <aside className="order-summary" aria-label={content.cart.summary}>
      <h2>{showProducts ? content.cart.itemSummary(items.length) : content.cart.summary}</h2>

      {showProducts ? (
        <div className="order-summary__items">
          {items.map((item) => {
            const productName = getProductName(item.product, language)
            const image = item.product.images.find((productImage) => productImage.isPrimary) ?? item.product.images[0]

            return (
              <article key={item.product.id} className="order-summary__item">
                {image ? <img src={image.imageUrl} alt="" /> : <span aria-hidden="true" />}
                <div>
                  <h3>{productName}</h3>
                  <p>
                    {item.quantity} {item.product.unit ?? content.common.product}
                  </p>
                </div>
                <strong>{formatCurrency(getProductPrice(item.product.price) * item.quantity, language)}</strong>
              </article>
            )
          })}
        </div>
      ) : null}

      <div className="order-summary__promotion">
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
      </div>

      <dl className="order-summary__costs">
        <div>
          <dt>{content.cart.subtotal}</dt>
          <dd>{formatCurrency(subtotal, language)}</dd>
        </div>
        {promotion ? (
          <div>
            <dt>{content.cart.discount}</dt>
            <dd className="order-summary__discount">-{formatCurrency(costs.discount, language)}</dd>
          </div>
        ) : null}
        <div>
          <dt>{content.cart.shipping}</dt>
          <dd className="order-summary__free">{content.cart.free}</dd>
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

      {actionTo && !onAction ? (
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
      <p className="order-summary__assurance">
        <ShieldCheckIcon size={28} weight="thin" aria-hidden="true" />
        {content.cart.assurance}
      </p>
    </aside>
  )
}
