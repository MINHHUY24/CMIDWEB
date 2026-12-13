import { CancelOrderConfirmation } from '../components/orders/CancelOrderConfirmation';
import { getPaymentMethods, type PaymentMethods } from '../../services/payment-settings.service'
/*
 * Vai trò: Checkout: thông tin người mua, địa chỉ, phương thức thanh toán, tạo đơn và QR.
 */
import { BankIcon, CaretDownIcon, CheckIcon, CheckCircleIcon, MagnifyingGlassIcon, TruckIcon, WarningCircleIcon, XIcon } from '@phosphor-icons/react'
import { useCallback, useEffect, useId, useMemo, useRef, useState, type FormEvent } from 'react'
import { createPortal } from 'react-dom'
import { Link, useSearchParams } from 'react-router-dom'
import { DonHangTomTat } from '../components/cart/DonHangTomTat'
import { KhungXuong } from '../components/common/KhungXuong'
import { TrangThaiPhienDangNhap } from '../components/common/TrangThaiPhienDangNhap'
import { PaymentQrDialog } from '../components/payment/PaymentQrDialog'
import { useCart } from '../../controllers/state/GioHangContext'
import { useLanguage } from '../../controllers/state/NgonNguContext'
import { useUser } from '../../controllers/state/NguoiDungContext'
import { ApiError } from '../../services/api'
import { cancelPendingCheckout, createCheckoutOrder, getCheckoutPaymentStatus, getPendingCheckout, type CheckoutOrder } from '../../services/order.service'
import { checkoutAttemptKey, finishCheckoutAttempt } from './checkout-attempt'
import { availableUnits } from '../../models/product-availability'
import { formatCurrency } from '../utils/formatCurrency'
import { getPaymentErrorMessage } from './TrangThanhToan.helpers'

type PaymentMethod = 'bank' | 'cod'

type PendingPayment = CheckoutOrder & { deadline: number; ownerId: string }

type CheckoutDropdownOption = {
  value: string
  label: string
  searchText?: string
}

type AdministrativeProvince = {
  idProvince: string
  name: string
}

type AdministrativeDistrict = {
  idProvince: string
  idDistrict: string
  name: string
}

type AdministrativeWard = {
  idDistrict: string
  idCommune: string
  name: string
}

type AdministrativeData = {
  provinces: AdministrativeProvince[]
  districts: AdministrativeDistrict[]
  wards: AdministrativeWard[]
}

function normalizeSearchText(value: string) {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd')
    .toLocaleLowerCase('vi-VN')
    .trim()
}

function compareAdministrativeLabels(left: string, right: string) {
  return left.localeCompare(right, 'vi', {
    numeric: true,
    sensitivity: 'base',
  })
}

function getAdministrativeDisplayName(value: string) {
  return value.replace(/^(?:Thành phố|Tỉnh|TP\.?|Quận|Huyện|Thị xã|Thị trấn|Phường|Xã)\s+/iu, '')
}

function matchesAdministrativeValue(name: string, value: string) {
  const normalizedValue = normalizeSearchText(getAdministrativeDisplayName(value))

  return (
    Boolean(normalizedValue) && (normalizeSearchText(name) === normalizedValue || normalizeSearchText(getAdministrativeDisplayName(name)) === normalizedValue)
  )
}

function toAdministrativeOption(unit: { name: string }): CheckoutDropdownOption {
  const label = getAdministrativeDisplayName(unit.name)

  return {
    value: label,
    label,
    searchText: unit.name,
  }
}

export function TrangThanhToanPage() {
  const { clearCart, items, refreshAvailability } = useCart()
  const { content, language } = useLanguage()
  const { user, profile, isAuthLoading, updateProfile } = useUser()
  const [searchParams] = useSearchParams()
  const requestedOrder = searchParams.get('order') || undefined
  const customerId = user?.id
  const resumeKey = customerId && `${customerId}:${requestedOrder ?? ''}`
  const [resumedKey, setResumedKey] = useState<string>()
  const [resumeFailed, setResumeFailed] = useState(false)
  const submission = useRef(false)
  const cartRef = useRef(items)
  const { checkout, common } = content
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('bank')
  const [methods, setMethods] = useState<PaymentMethods | null>(null)
  const [methodsError, setMethodsError] = useState('')
  const [isSubmitted, setIsSubmitted] = useState(false)
  const [isPaymentConfirmed, setIsPaymentConfirmed] = useState(false)
  const [isPaymentStarting, setIsPaymentStarting] = useState(false)
  const [paymentError, setPaymentError] = useState('')
  const [paymentNotice, setPaymentNotice] = useState('')
  const [activePayment, setPendingPayment] = useState<PendingPayment | null>(null)
  const [cancelConfirmation,setCancelConfirmation]=useState(false)
  const pendingPayment = activePayment?.ownerId === customerId ? activePayment : null
  const [isQrDismissed, setIsQrDismissed] = useState(false)
  const [paymentCountdown, setPaymentCountdown] = useState(0)
  const [isLoginDialogOpen, setIsLoginDialogOpen] = useState(false)
  const [administrativeData, setAdministrativeData] = useState<AdministrativeData | null>(null)
  const [isAdministrativeDataLoading, setIsAdministrativeDataLoading] = useState(true)
  const [isAdministrativeDataUnavailable, setIsAdministrativeDataUnavailable] = useState(false)
  const [deliveryLocation, setDeliveryLocation] = useState(() => ({
    city: getAdministrativeDisplayName(profile.city) || 'Hồ Chí Minh',
    district: getAdministrativeDisplayName(profile.district),
    ward: getAdministrativeDisplayName(profile.ward),
  }))
  const [customerDetails, setCustomerDetails] = useState(() => ({
    fullName: profile.fullName || user?.name || '',
    phone: profile.phone,
    address: profile.address,
  }))
  const checkoutProfileUserIdRef = useRef<string | null>(null)
  const hasEditedCustomerDetailsRef = useRef(false)
  const hasEditedDeliveryLocationRef = useRef(false)
  const [locationError, setLocationError] = useState('')
  const siteToastRoot = typeof document !== 'undefined' ? document.getElementById('site-toast-root') : null

  useEffect(() => { cartRef.current = items }, [items])

  useEffect(() => {
    const abort = new AbortController()
    void getPaymentMethods(abort.signal).then(value => {
      if (abort.signal.aborted) return
      setMethods(value)
      setPaymentMethod(current => current === 'bank' && !value.bankTransferEnabled && value.codEnabled ? 'cod' : current === 'cod' && !value.codEnabled && value.bankTransferEnabled ? 'bank' : current)
    }).catch(() => { if (!abort.signal.aborted) setMethodsError('Không tải được phương thức thanh toán. Vui lòng tải lại trang.') })
    return () => abort.abort()
  }, [])

  useEffect(() => {
    if (!resumeKey || !customerId) return
    const controller = new AbortController()
    void getPendingCheckout(requestedOrder, controller.signal)
      .then(order => {
        if (controller.signal.aborted) return
        setResumeFailed(false)
        if (!order) {
          setPendingPayment(null)
          return
        }
        const deadline = Date.parse(order.paymentExpiresAt ?? order.bankPayment?.expiresAt ?? '')
        if (!Number.isFinite(deadline)) return
        setIsQrDismissed(false)
        setPendingPayment({ ...order, deadline, ownerId: customerId })
      })
      .catch(() => {
        if (!controller.signal.aborted) setResumeFailed(true)
      })
      .finally(() => { if (!controller.signal.aborted) setResumedKey(resumeKey) })
    return () => controller.abort()
  }, [customerId, requestedOrder, resumeKey])

  useEffect(() => {
    let isCurrent = true

    void Promise.all([import('vietnam-divisions-js/provinces'), import('vietnam-divisions-js/districts'), import('vietnam-divisions-js/communes')])
      .then(async ([provinceModule, districtModule, communeModule]) => {
        const [provinces, districts, wards] = await Promise.all([
          provinceModule.getAllProvince() as Promise<AdministrativeProvince[]>,
          districtModule.getAllDistricts() as Promise<AdministrativeDistrict[]>,
          communeModule.getAllCommunes() as Promise<AdministrativeWard[]>,
        ])

        if (isCurrent) {
          setAdministrativeData({ provinces, districts, wards })
        }
      })
      .catch(() => {
        if (isCurrent) {
          setIsAdministrativeDataUnavailable(true)
        }
      })
      .finally(() => {
        if (isCurrent) {
          setIsAdministrativeDataLoading(false)
        }
      })

    return () => {
      isCurrent = false
    }
  }, [])

  useEffect(() => {
    const userId = user?.id
    if (!userId) {
      checkoutProfileUserIdRef.current = null
      hasEditedCustomerDetailsRef.current = false
      hasEditedDeliveryLocationRef.current = false
      return undefined
    }

    if (checkoutProfileUserIdRef.current !== userId) {
      checkoutProfileUserIdRef.current = userId
      hasEditedCustomerDetailsRef.current = false
      hasEditedDeliveryLocationRef.current = false
    }

    if (isAuthLoading) return undefined

    const savedCustomerDetails = {
      fullName: profile.fullName || user.name,
      phone: profile.phone,
      address: profile.address,
    }
    const savedLocation = {
      city: getAdministrativeDisplayName(profile.city) || 'Hồ Chí Minh',
      district: getAdministrativeDisplayName(profile.district),
      ward: getAdministrativeDisplayName(profile.ward),
    }
    const shouldSyncCustomerDetails = !hasEditedCustomerDetailsRef.current
    const shouldSyncDeliveryLocation = !hasEditedDeliveryLocationRef.current

    // The remote profile can arrive after the access session. Populate the
    // checkout from it unless the shopper has already started entering a
    // different address in this visit.
    void Promise.resolve().then(() => {
      if (checkoutProfileUserIdRef.current !== userId) return
      if (shouldSyncCustomerDetails) setCustomerDetails(savedCustomerDetails)
      if (shouldSyncDeliveryLocation) setDeliveryLocation(savedLocation)
    })
    return undefined
  }, [isAuthLoading, profile.address, profile.city, profile.district, profile.fullName, profile.phone, profile.ward, user?.id, user?.name])

  useEffect(() => {
    if (!paymentNotice) return undefined

    const noticeTimer = window.setTimeout(() => setPaymentNotice(''), 4_500)
    return () => window.clearTimeout(noticeTimer)
  }, [paymentNotice])

  const dismissPaymentQr = useCallback(() => {
    setIsQrDismissed(true)
  }, [])

  async function cancelHeldOrder(reason:string) {
    if (!pendingPayment || submission.current) return
    submission.current = true
    setIsPaymentStarting(true)
    setPaymentError('')
    try {
      await cancelPendingCheckout(pendingPayment.id,reason)
      setCancelConfirmation(false)
      if (customerId) finishCheckoutAttempt(customerId)
      setPendingPayment(null)
      setPaymentNotice(language === 'vi' ? 'Đã hủy đơn và giải phóng giữ hàng.' : 'The order and its hold were cancelled.')
      await refreshAvailability?.()
    } catch (error) {
      setPaymentError(getPaymentErrorMessage(error))
    } finally {
      submission.current = false
      setIsPaymentStarting(false)
    }
  }

  useEffect(() => {
    if (!pendingPayment) {
      return undefined
    }

    const { deadline } = pendingPayment
    const updateCountdown = () => {
      const nextCountdown = Math.max(0, Math.ceil((deadline - Date.now()) / 1_000))
      setPaymentCountdown(nextCountdown)

      if (nextCountdown === 0) {
        window.clearInterval(countdownTimer)
        setPaymentNotice(checkout.paymentQrExpired)
      }
    }

    const countdownTimer = window.setInterval(updateCountdown, 250)
    updateCountdown()

    return () => window.clearInterval(countdownTimer)
  }, [checkout.paymentQrExpired, pendingPayment])

  const trackedOrderCode = pendingPayment?.id
  useEffect(() => {
    if (!trackedOrderCode || !customerId || !pendingPayment) return

    const controller = new AbortController()
    let timer: number | undefined
    const poll = async () => {
      try {
        const result = await getCheckoutPaymentStatus(trackedOrderCode, controller.signal)
        if (controller.signal.aborted) return
        if (result.status === 'CANCELLED' || result.paymentStatus === 'FAILED') {
          setPendingPayment(null)
          setPaymentNotice(checkout.paymentNoLongerPayable)
          finishCheckoutAttempt(customerId)
          void refreshAvailability?.()
          return
        }
        if (result.paymentStatus === 'PAID') {
          setPendingPayment(null)
          setPaymentNotice('')
          setIsPaymentConfirmed(true)
          setIsSubmitted(true)
          const currentItems = cartRef.current
          if (currentItems.length === pendingPayment.items.length &&
              currentItems.every(item => pendingPayment.items.some(line => line.productId === item.product.id && line.quantity === item.quantity))) clearCart()
          finishCheckoutAttempt(customerId)
          return
        }
      } catch (error) {
        if (error instanceof ApiError && error.status === 404) return
      }
      if (!controller.signal.aborted) timer = window.setTimeout(() => void poll(), 3_000)
    }
    void poll()
    return () => {
      controller.abort()
      window.clearTimeout(timer)
    }
  }, [checkout.paymentNoLongerPayable, clearCart, customerId, pendingPayment, refreshAvailability, trackedOrderCode])

  const provinceOptions = useMemo(
    () => administrativeData?.provinces.map(toAdministrativeOption).sort((left, right) => compareAdministrativeLabels(left.label, right.label)) ?? [],
    [administrativeData],
  )
  const selectedProvince = useMemo(
    () => administrativeData?.provinces.find((province) => matchesAdministrativeValue(province.name, deliveryLocation.city)) ?? null,
    [administrativeData, deliveryLocation.city],
  )
  const districtOptions = useMemo(
    () =>
      selectedProvince
        ? (administrativeData?.districts
            .filter((district) => district.idProvince === selectedProvince.idProvince)
            .map(toAdministrativeOption)
            .sort((left, right) => compareAdministrativeLabels(left.label, right.label)) ?? [])
        : [],
    [administrativeData, selectedProvince],
  )
  const selectedDistrict = useMemo(
    () =>
      selectedProvince
        ? (administrativeData?.districts.find(
            (district) => district.idProvince === selectedProvince.idProvince && matchesAdministrativeValue(district.name, deliveryLocation.district),
          ) ?? null)
        : null,
    [administrativeData, deliveryLocation.district, selectedProvince],
  )
  const wardOptions = useMemo(
    () =>
      selectedDistrict
        ? (administrativeData?.wards
            .filter((ward) => ward.idDistrict === selectedDistrict.idDistrict)
            .map(toAdministrativeOption)
            .sort((left, right) => compareAdministrativeLabels(left.label, right.label)) ?? [])
        : [],
    [administrativeData, selectedDistrict],
  )
  function handleProvinceChange(city: string) {
    hasEditedDeliveryLocationRef.current = true
    setDeliveryLocation({ city, district: '', ward: '' })
    setLocationError('')
  }

  function handleDistrictChange(district: string) {
    hasEditedDeliveryLocationRef.current = true
    setDeliveryLocation((currentLocation) => ({
      ...currentLocation,
      district,
      ward: '',
    }))
    setLocationError('')
  }

  function handleWardChange(ward: string) {
    hasEditedDeliveryLocationRef.current = true
    setDeliveryLocation((currentLocation) => ({ ...currentLocation, ward }))
    setLocationError('')
  }

  function handleCustomerDetailChange(field: keyof typeof customerDetails, value: string) {
    hasEditedCustomerDetailsRef.current = true
    setCustomerDetails((currentDetails) => ({
      ...currentDetails,
      [field]: value,
    }))
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()

    if (isAuthLoading || submission.current || pendingPayment || (resumeKey && resumedKey !== resumeKey) || resumeFailed) {
      return
    }

    if (!user) {
      setIsLoginDialogOpen(true)
      return
    }
    if (items.some(item => item.quantity > availableUnits(item.product))) {
      setPaymentError(language === 'vi' ? 'Giỏ hàng vượt số lượng khả dụng. Vui lòng cập nhật giỏ hàng.' : 'Adjust your cart to the available quantities.')
      return
    }

    if (!deliveryLocation.city || !deliveryLocation.district || !deliveryLocation.ward) {
      setLocationError('Vui lòng chọn đầy đủ Tỉnh/Thành phố, Quận/Huyện và Phường/Xã.')
      window.requestAnimationFrame(() => document.getElementById('checkout-city')?.focus())
      return
    }

    setLocationError('')
    setPaymentError('')
    setPaymentNotice('')

    const formData = new FormData(event.currentTarget)
    const getFieldValue = (fieldName: string) => String(formData.get(fieldName) ?? '').trim()
    const submittedPaymentMethod = getFieldValue('payment') as PaymentMethod
    if (!methods || (submittedPaymentMethod === 'bank' && !methods.bankTransferEnabled) || (submittedPaymentMethod === 'cod' && !methods.codEnabled) || !['bank', 'cod'].includes(submittedPaymentMethod)) {
      setPaymentError('Phương thức thanh toán chưa khả dụng. Vui lòng chọn phương thức khác.')
      return
    }
    const fullName = getFieldValue('name') || profile.fullName || user.name
    const phone = getFieldValue('phone')
    const address = getFieldValue('address')
    const submittedAddress = [address, deliveryLocation.ward, deliveryLocation.district, deliveryLocation.city].filter(Boolean).join(', ')

    const shouldSaveAddress = formData.get('save-address') === 'on'

    const nextProfile = {
      ...profile,
      fullName,
      phone,
      ...(shouldSaveAddress
        ? {
            city: deliveryLocation.city,
            district: deliveryLocation.district,
            ward: deliveryLocation.ward,
            address,
          }
        : {}),
    }

    const checkoutOrderInput = {
      customerName: fullName,
      // An authenticated checkout must always be associated with the signed-in
      // account. Keeping this out of an editable form field also makes the
      // account's order history deterministic.
      customerEmail: user.email,
      customerPhone: phone,
      address: submittedAddress,
      note: getFieldValue('note') || undefined,
      promotionCode: getFieldValue('promotionCode') || undefined,
      items: items.map((item) => ({
        productId: item.product.id,
        quantity: item.quantity,
      })),
    }

    if (submittedPaymentMethod === 'cod') {
      submission.current = true
      setIsPaymentStarting(true)
      try {
        const orderInput = {
          ...checkoutOrderInput,
          paymentMethod: 'COD' as const,
        }
        await createCheckoutOrder(orderInput, await checkoutAttemptKey(user.id, orderInput))
        finishCheckoutAttempt(user.id)
        await Promise.resolve(updateProfile(nextProfile))
        setIsSubmitted(true)
        clearCart()
      } catch (error) {
        setPaymentError(getPaymentErrorMessage(error))
        if (error instanceof ApiError && error.status === 409) void refreshAvailability?.()
      } finally {
        submission.current = false
        setIsPaymentStarting(false)
      }
      return
    }

    if (submittedPaymentMethod === 'bank') {
      submission.current = true
      setIsPaymentStarting(true)
      try {
        const orderInput = {
          ...checkoutOrderInput,
          paymentMethod: 'BANK_TRANSFER' as const,
        }
        const order = await createCheckoutOrder(orderInput, await checkoutAttemptKey(user.id, orderInput))
        const deadline = Date.parse(order.paymentExpiresAt ?? order.bankPayment?.expiresAt ?? '')
        if (!Number.isFinite(deadline) || deadline <= Date.now()) {
          finishCheckoutAttempt(user.id)
          setPaymentError(checkout.paymentNoLongerPayable)
          return
        }
        setPaymentCountdown(Math.max(0, Math.ceil((deadline - Date.now()) / 1_000)))
        setIsQrDismissed(false)
        setPendingPayment({ ...order, deadline, ownerId: user.id })
        await Promise.resolve(updateProfile(nextProfile))
      } catch (error) {
        setPaymentError(getPaymentErrorMessage(error))
        if (error instanceof ApiError && error.status === 409) void refreshAvailability?.()
      } finally {
        submission.current = false
        setIsPaymentStarting(false)
      }
      return
    }

    setPaymentError('Phương thức thanh toán không được hỗ trợ.')
  }

  if (isAuthLoading) {
    return <TrangThaiPhienDangNhap message={content.auth.restoringSession} variant="account" />
  }

  const bankPayment = pendingPayment?.bankPayment

  return (
    <main className="commerce-page checkout-page">
      <div className="commerce-shell">
        <nav className="commerce-breadcrumb" aria-label="Breadcrumb">
          <Link to="/">{common.home}</Link>
          <span aria-hidden="true">/</span>
          <Link to="/gio-hang">{content.cart.breadcrumb}</Link>
          <span aria-hidden="true">/</span>
          <span>{checkout.title}</span>
        </nav>
        <h1>{checkout.title}</h1>
        {resumeFailed ? (
          <p role="alert">{language === 'vi' ? 'Chưa kiểm tra được đơn đang giữ. Vui lòng tải lại trang.' : 'We could not check your pending order. Reload the page to retry.'}</p>
        ) : null}

        {isSubmitted ? (
          <section className="checkout-success" aria-live="polite">
            <CheckCircleIcon size={48} weight="thin" aria-hidden="true" />
            <h2>{isPaymentConfirmed ? checkout.paymentConfirmed : checkout.successTitle}</h2>
            <p>{checkout.successDescription}</p>
            <Link className="button button--gold" to="/products">
              {checkout.continueShopping}
            </Link>
          </section>
        ) : items.length === 0 && !pendingPayment ? (
          <section className="commerce-empty">
            <h2>{checkout.noItemsTitle}</h2>
            <p>{checkout.noItemsDescription}</p>
            <Link className="button button--gold" to="/products">
              {content.cart.browseProducts}
            </Link>
          </section>
        ) : (
          <div className="commerce-layout checkout-page__layout">
            <form id="checkout-form" className="checkout-form" onSubmit={handleSubmit}>
              <fieldset>
                <legend>
                  <span>1</span> {checkout.customerTitle}
                </legend>
                <div className="checkout-form__grid checkout-form__grid--three">
                  <label>
                    <span className="form-label-text">
                      {checkout.fullName} <b>*</b>
                    </span>
                    <input
                      name="name"
                      autoComplete="name"
                      value={customerDetails.fullName}
                      onChange={(event) => handleCustomerDetailChange('fullName', event.target.value)}
                      required
                    />
                  </label>
                  <label>
                    <span className="form-label-text">
                      {checkout.phone} <b>*</b>
                    </span>
                    <input
                      name="phone"
                      type="tel"
                      autoComplete="tel"
                      value={customerDetails.phone}
                      onChange={(event) => handleCustomerDetailChange('phone', event.target.value)}
                      required
                    />
                  </label>
                  <label>
                    <span className="form-label-text">
                      {checkout.email} <b>*</b>
                    </span>
                    <input name="email" type="email" autoComplete="email" value={user?.email ?? ''} readOnly required />
                  </label>
                </div>
              </fieldset>

              <fieldset>
                <legend>
                  <span>2</span> {checkout.deliveryTitle}
                </legend>
                <div className="checkout-form__grid checkout-form__grid--three">
                  <div className={locationError ? 'checkout-form__location-field checkout-form__location-field--invalid' : 'checkout-form__location-field'}>
                    <span id="checkout-city-label" className="form-label-text">
                      {checkout.province} <b>*</b>
                    </span>
                    <CheckoutLocationDropdown
                      id="checkout-city"
                      value={deliveryLocation.city}
                      placeholder={checkout.province}
                      options={provinceOptions}
                      searchPlaceholder={content.auth.searchOptions}
                      emptyMessage={content.auth.noOptionsFound}
                      statusLabel={isAdministrativeDataUnavailable ? content.auth.noOptionsFound : undefined}
                      loadingLabel={isAdministrativeDataLoading ? content.auth.loadingOptions : undefined}
                      disabled={!administrativeData}
                      invalid={Boolean(locationError)}
                      ariaLabelledBy="checkout-city-label"
                      ariaDescribedBy={locationError ? 'checkout-location-error' : undefined}
                      onChange={handleProvinceChange}
                    />
                    <input type="hidden" name="city" value={deliveryLocation.city} />
                  </div>
                  <div className={locationError ? 'checkout-form__location-field checkout-form__location-field--invalid' : 'checkout-form__location-field'}>
                    <span id="checkout-district-label" className="form-label-text">
                      {checkout.district} <b>*</b>
                    </span>
                    <CheckoutLocationDropdown
                      id="checkout-district"
                      value={deliveryLocation.district}
                      placeholder={checkout.selectDistrict}
                      options={districtOptions}
                      searchPlaceholder={content.auth.searchOptions}
                      emptyMessage={selectedProvince ? content.auth.noOptionsFound : content.auth.selectProvinceFirst}
                      statusLabel={content.auth.selectProvinceFirst}
                      loadingLabel={isAdministrativeDataLoading ? content.auth.loadingOptions : undefined}
                      disabled={!administrativeData || !selectedProvince}
                      invalid={Boolean(locationError)}
                      ariaLabelledBy="checkout-district-label"
                      ariaDescribedBy={locationError ? 'checkout-location-error' : undefined}
                      onChange={handleDistrictChange}
                    />
                    <input type="hidden" name="district" value={deliveryLocation.district} />
                  </div>
                  <div className={locationError ? 'checkout-form__location-field checkout-form__location-field--invalid' : 'checkout-form__location-field'}>
                    <span id="checkout-ward-label" className="form-label-text">
                      {checkout.ward} <b>*</b>
                    </span>
                    <CheckoutLocationDropdown
                      id="checkout-ward"
                      value={deliveryLocation.ward}
                      placeholder={checkout.selectWard}
                      options={wardOptions}
                      searchPlaceholder={content.auth.searchOptions}
                      emptyMessage={selectedDistrict ? content.auth.noOptionsFound : content.auth.selectDistrictFirst}
                      statusLabel={content.auth.selectDistrictFirst}
                      loadingLabel={isAdministrativeDataLoading ? content.auth.loadingOptions : undefined}
                      disabled={!administrativeData || !selectedDistrict}
                      invalid={Boolean(locationError)}
                      ariaLabelledBy="checkout-ward-label"
                      ariaDescribedBy={locationError ? 'checkout-location-error' : undefined}
                      onChange={handleWardChange}
                    />
                    <input type="hidden" name="ward" value={deliveryLocation.ward} />
                  </div>
                </div>
                {locationError ? (
                  <p id="checkout-location-error" className="checkout-form__location-error" role="alert">
                    {locationError}
                  </p>
                ) : null}
                <label className="checkout-form__full">
                  <span className="form-label-text">
                    {checkout.address} <b>*</b>
                  </span>
                  <input
                    name="address"
                    autoComplete="street-address"
                    value={customerDetails.address}
                    onChange={(event) => handleCustomerDetailChange('address', event.target.value)}
                    required
                  />
                </label>
                <label className="checkout-form__save-address">
                  <input name="save-address" type="checkbox" defaultChecked />
                  <span className="checkout-form__save-address-box" aria-hidden="true">
                    <CheckIcon size={13} weight="bold" />
                  </span>
                  <span>{checkout.saveAddress}</span>
                </label>
              </fieldset>

              <fieldset>
                <legend>
                  <span>3</span> {checkout.paymentTitle}
                </legend>
                <div className="payment-options">
                  <label className="payment-option">
                    <input type="radio" name="payment" value="bank" disabled={!methods?.bankTransferEnabled} checked={paymentMethod === 'bank'} onChange={() => setPaymentMethod('bank')} />
                    <BankIcon size={26} weight="thin" aria-hidden="true" />
                    <span>
                      <strong>{checkout.bank}</strong>
                      <small>{checkout.bankDescription}</small>
                    </span>
                  </label>
                  <label className="payment-option">
                    <input type="radio" name="payment" value="cod" disabled={!methods?.codEnabled} checked={paymentMethod === 'cod'} onChange={() => setPaymentMethod('cod')} />
                    <TruckIcon size={26} weight="thin" aria-hidden="true" />
                    <span>
                      <strong>{checkout.cod}</strong>
                      <small>{checkout.codDescription}</small>
                    </span>
                  </label>
                </div>
                {(methodsError || methods?.bankTransferReason) && <p className="checkout-form__payment-error" role="status">{methodsError || methods?.bankTransferReason}</p>}
                {paymentError && !pendingPayment ? (
                  <p className="checkout-form__payment-error" role="alert">
                    {paymentError}
                  </p>
                ) : null}
              </fieldset>

              <fieldset>
                <legend>
                  <span>4</span> {checkout.noteTitle}
                </legend>
                <label className="checkout-form__full">
                  <span className="sr-only">{checkout.noteTitle}</span>
                  <textarea name="note" rows={4} placeholder={checkout.notePlaceholder} />
                </label>
              </fieldset>
            </form>

            <DonHangTomTat
              items={items}
              actionLabel={checkout.placeOrder}
              formId="checkout-form"
              onAction={user ? undefined : () => setIsLoginDialogOpen(true)}
              showProducts
              disabled={!methods || (!methods.bankTransferEnabled && !methods.codEnabled) || isPaymentStarting || isAuthLoading || !!pendingPayment || resumeFailed ||
                (!!resumeKey && resumedKey !== resumeKey) || items.some(item => item.quantity > availableUnits(item.product))}
              pendingPayment={pendingPayment ? {
                order: pendingPayment,
                remainingSeconds: paymentCountdown,
                isCancelling: isPaymentStarting,
                error: paymentError,
                focusReopen: isQrDismissed,
                onReopen: () => setIsQrDismissed(false),
                onCancel: () => setCancelConfirmation(true),
              } : undefined}
            />
          </div>
        )}
      </div>

      {cancelConfirmation&&pendingPayment&&<CancelOrderConfirmation busy={isPaymentStarting} error={paymentError} onClose={()=>setCancelConfirmation(false)} onConfirm={reason=>void cancelHeldOrder(reason)}/>}
      {isLoginDialogOpen ? (
        <div className="auth-dialog-backdrop" role="presentation" onMouseDown={() => setIsLoginDialogOpen(false)}>
          <section
            className="auth-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="checkout-login-title"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <h2 id="checkout-login-title">{content.auth.checkoutTitle}</h2>
            <p>{content.auth.checkoutDescription}</p>
            <div className="auth-dialog__actions">
              <button type="button" className="button button--ghost" onClick={() => setIsLoginDialogOpen(false)}>
                {content.auth.cancel}
              </button>
              <Link className="button button--gold" to="/dang-nhap" state={{ from: '/thanh-toan' }} onClick={() => setIsLoginDialogOpen(false)}>
                {content.auth.continueToLogin}
              </Link>
            </div>
          </section>
        </div>
      ) : null}

      {pendingPayment && !isQrDismissed && paymentCountdown > 0 ? (
        <PaymentQrDialog
          amount={formatCurrency(pendingPayment.total, language)}
          orderCode={bankPayment?.code ?? pendingPayment.id}
          recipientName={bankPayment?.accountName}
          recipientDetail={bankPayment && `${bankPayment.bankName} • ${bankPayment.accountNumber}`}
          qrImageUrl={bankPayment?.qrImageUrl}
          labels={{
            title: checkout.vietQrTitle,
            amount: checkout.paymentQrAmount,
            orderCode: bankPayment ? checkout.paymentTransferCode : checkout.paymentQrOrderCode,
            recipient: checkout.paymentQrRecipient,
            waiting: checkout.paymentQrWaiting,
            waitingDescription: bankPayment && (bankPayment.requiresManualReview
              ? checkout.paymentManualReviewDescription
              : checkout.paymentKeepTransferCode),
            qrUnavailable: checkout.paymentQrUnavailable,
            timeRemaining: checkout.paymentQrTimeRemaining,
            cancel: checkout.paymentQrClose,
            close: checkout.paymentQrClose,
          }}
          remainingSeconds={paymentCountdown}
          onCancel={dismissPaymentQr}
        />
      ) : null}
      {paymentNotice && siteToastRoot
        ? createPortal(
            <div className="checkout-payment-toast" role="status" aria-live="polite">
              <span className="checkout-payment-toast__icon" aria-hidden="true">
                <WarningCircleIcon size={27} weight="fill" />
              </span>
              <div className="checkout-payment-toast__content">
                <strong>{checkout.paymentNoticeTitle}</strong>
                <p>{paymentNotice}</p>
              </div>
              <button type="button" aria-label={content.cart.closeNotification} onClick={() => setPaymentNotice('')}>
                <XIcon size={22} weight="bold" aria-hidden="true" />
              </button>
            </div>,
            siteToastRoot,
          )
        : null}
    </main>
  )
}

function CheckoutLocationDropdown({
  id,
  value,
  placeholder,
  options,
  searchPlaceholder,
  emptyMessage,
  statusLabel,
  loadingLabel,
  disabled = false,
  invalid = false,
  ariaLabelledBy,
  ariaDescribedBy,
  onChange,
}: {
  id: string
  value: string
  placeholder: string
  options: CheckoutDropdownOption[]
  searchPlaceholder: string
  emptyMessage: string
  statusLabel?: string
  loadingLabel?: string
  disabled?: boolean
  invalid?: boolean
  ariaLabelledBy?: string
  ariaDescribedBy?: string
  onChange: (value: string) => void
}) {
  const [isOpen, setIsOpen] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const dropdownRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const searchInputRef = useRef<HTMLInputElement>(null)
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([])
  const menuId = useId()
  const isDropdownOpen = isOpen && !disabled
  const displayOptions = useMemo(
    () => (value && !options.some((option) => option.value === value) ? [{ value, label: value }, ...options] : options),
    [options, value],
  )
  const selectedOption = displayOptions.find((option) => option.value === value)
  const filteredOptions = useMemo(() => {
    const normalizedQuery = normalizeSearchText(searchQuery)

    if (!normalizedQuery) {
      return displayOptions
    }

    return displayOptions.filter((option) => normalizeSearchText(`${option.label} ${option.searchText ?? ''}`).includes(normalizedQuery))
  }, [displayOptions, searchQuery])

  function closeDropdown(returnFocus = false) {
    setIsOpen(false)
    setSearchQuery('')

    if (returnFocus) {
      window.requestAnimationFrame(() => triggerRef.current?.focus())
    }
  }

  function selectOption(nextValue: string) {
    onChange(nextValue)
    closeDropdown(true)
  }

  useEffect(() => {
    if (!isOpen) {
      return
    }

    const frameId = window.requestAnimationFrame(() => searchInputRef.current?.focus())

    function handlePointerDown(event: PointerEvent) {
      if (!dropdownRef.current?.contains(event.target as Node)) {
        closeDropdown()
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        closeDropdown(true)
      }
    }

    document.addEventListener('pointerdown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)

    return () => {
      window.cancelAnimationFrame(frameId)
      document.removeEventListener('pointerdown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [isOpen])

  if (loadingLabel) {
    return (
      <div className="checkout-location-dropdown checkout-location-dropdown--loading" role="status" aria-live="polite" aria-busy="true">
        <span className="sr-only">{loadingLabel}</span>
        <KhungXuong className="checkout-location-dropdown__skeleton" />
      </div>
    )
  }

  return (
    <div ref={dropdownRef} className={isDropdownOpen ? 'checkout-location-dropdown checkout-location-dropdown--open' : 'checkout-location-dropdown'}>
      <button
        ref={triggerRef}
        id={id}
        className="checkout-location-dropdown__trigger"
        type="button"
        aria-controls={menuId}
        aria-expanded={isDropdownOpen}
        aria-haspopup="dialog"
        aria-invalid={invalid || undefined}
        aria-labelledby={ariaLabelledBy}
        aria-describedby={ariaDescribedBy}
        disabled={disabled}
        onClick={() => {
          setIsOpen((currentValue) => {
            if (!currentValue) {
              setSearchQuery('')
            }

            return !currentValue
          })
        }}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault()
            setSearchQuery('')
            setIsOpen(true)
          }
        }}
      >
        <span className={selectedOption ? '' : 'checkout-location-dropdown__placeholder'}>{selectedOption?.label || statusLabel || placeholder}</span>
        <CaretDownIcon size={16} weight="regular" aria-hidden="true" />
      </button>
      {isDropdownOpen ? (
        <div id={menuId} className="checkout-location-dropdown__menu" role="dialog" aria-label={placeholder}>
          <div className="checkout-location-dropdown__search">
            <MagnifyingGlassIcon size={16} weight="regular" aria-hidden="true" />
            <input
              ref={searchInputRef}
              type="text"
              inputMode="search"
              value={searchQuery}
              autoComplete="off"
              placeholder={searchPlaceholder}
              aria-label={searchPlaceholder}
              onChange={(event) => setSearchQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault()
                }

                if (event.key === 'ArrowDown') {
                  event.preventDefault()
                  optionRefs.current[0]?.focus()
                }

                if (event.key === 'Escape') {
                  event.preventDefault()
                  closeDropdown(true)
                }
              }}
            />
          </div>
          <div className="checkout-location-dropdown__options" role="listbox" aria-label={placeholder}>
            <button
              ref={(element) => {
                optionRefs.current[0] = element
              }}
              className={!value ? 'checkout-location-dropdown__option checkout-location-dropdown__option--selected' : 'checkout-location-dropdown__option'}
              type="button"
              role="option"
              aria-selected={!value}
              onClick={() => selectOption('')}
              onKeyDown={(event) => {
                if (event.key === 'ArrowUp') {
                  event.preventDefault()
                  searchInputRef.current?.focus()
                }

                if (event.key === 'ArrowDown' && filteredOptions.length > 0) {
                  event.preventDefault()
                  optionRefs.current[1]?.focus()
                }

                if (event.key === 'End' && filteredOptions.length > 0) {
                  event.preventDefault()
                  optionRefs.current[filteredOptions.length]?.focus()
                }

                if (event.key === 'Escape') {
                  event.preventDefault()
                  closeDropdown(true)
                }
              }}
            >
              {!value ? <CheckIcon size={16} weight="bold" aria-hidden="true" /> : <span aria-hidden="true" />}
              <span>{placeholder}</span>
            </button>
            {filteredOptions.length ? (
              filteredOptions.map((option, index) => {
                const isSelected = option.value === value
                const optionIndex = index + 1

                return (
                  <button
                    key={option.value}
                    ref={(element) => {
                      optionRefs.current[optionIndex] = element
                    }}
                    className={
                      isSelected ? 'checkout-location-dropdown__option checkout-location-dropdown__option--selected' : 'checkout-location-dropdown__option'
                    }
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onClick={() => selectOption(option.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'ArrowUp') {
                        event.preventDefault()
                        optionRefs.current[optionIndex - 1]?.focus()
                      }

                      if (event.key === 'ArrowDown' && optionIndex < filteredOptions.length) {
                        event.preventDefault()
                        optionRefs.current[optionIndex + 1]?.focus()
                      }

                      if (event.key === 'Home') {
                        event.preventDefault()
                        optionRefs.current[0]?.focus()
                      }

                      if (event.key === 'End') {
                        event.preventDefault()
                        optionRefs.current[filteredOptions.length]?.focus()
                      }

                      if (event.key === 'Escape') {
                        event.preventDefault()
                        closeDropdown(true)
                      }
                    }}
                  >
                    {isSelected ? <CheckIcon size={16} weight="bold" aria-hidden="true" /> : <span aria-hidden="true" />}
                    <span>{option.label}</span>
                  </button>
                )
              })
            ) : (
              <p className="checkout-location-dropdown__empty" role="status">
                {emptyMessage}
              </p>
            )}
          </div>
        </div>
      ) : null}
    </div>
  )
}
