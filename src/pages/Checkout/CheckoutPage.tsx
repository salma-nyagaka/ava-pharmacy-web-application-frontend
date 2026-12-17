import mpesaLogo from '../../assets/images/payments/mpesa.png'
import { useCallback, useEffect, useMemo, useState, useRef } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { TurnstileChallenge } from '../../components/Security/TurnstileChallenge'
import { CartItem } from '../../data/cart'
import { kenyaCounties, kenyaCountyCities } from '../../data/kenyaLocations'
import { useAuth } from '../../context/AuthContext'
import { useSiteSettings } from '../../context/SiteSettingsContext'
import { cartService } from '../../services/cartService'
import { fetchSavedAddresses, type SavedAddress } from '../../services/addressService'
import {
  cancelPaymentIntent,
  createCheckoutDraft,
  createPaymentIntent,
  fetchOrder,
  fetchShippingMethods,
  finalizeCheckout,
  initiateFlutterwavePayment,
  syncPaymentIntent,
  type Order,
  type PaymentIntent,
  type ShippingMethod,
} from '../../services/orderService'
import { isBotChallengeEnabled } from '../../services/botProtectionService'
import { fetchAvailability } from '../../services/productService'
import '../../styles/pages/CheckoutPage.css'

type PaymentStatus = 'idle' | 'waiting' | 'confirmed' | 'failed' | 'cancelled'
type DeliveryMethodOption = 'store_pickup' | 'doorstep_delivery'
type MpesaFlow = 'stk' | 'paybill'
const CHECKOUT_ORDER_STORAGE_KEY = 'ava_checkout_order_id'
const supportedCountries = ['Kenya']

const deliveryMethodLabels: Record<DeliveryMethodOption, string> = {
  store_pickup: 'Store Pickup',
  doorstep_delivery: 'Doorstep Delivery',
}

const matchesShippingMethod = (method: ShippingMethod, patterns: string[]) => {
  const haystack = `${method.code} ${method.name} ${method.description}`.toLowerCase()
  return patterns.some((pattern) => haystack.includes(pattern))
}

const MpesaIcon = () => <img src={mpesaLogo} alt="M-Pesa" className="co-mpesa-logo" />

const CheckIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" width="14" height="14">
    <polyline points="20 6 9 17 4 12"/>
  </svg>
)

const CopyIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" width="14" height="14">
    <rect x="9" y="9" width="11" height="11" rx="2" />
    <path d="M6 15H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v1" />
  </svg>
)

function parseThrottleSeconds(message: string): number | null {
  const match = message.match(/available in\s+(\d+)\s+seconds?/i)
  if (!match) return null
  const seconds = Number(match[1])
  return Number.isFinite(seconds) && seconds > 0 ? seconds : null
}

function formatRetryTime(seconds: number): string {
  if (seconds < 60) return `${seconds} second${seconds === 1 ? '' : 's'}`
  const minutes = Math.ceil(seconds / 60)
  return `${minutes} minute${minutes === 1 ? '' : 's'}`
}

function paymentIntentErrorMessage(intent: PaymentIntent | null | undefined): string {
  return intent?.last_error || 'Payment failed. Try again.'
}

function isOrderPaymentPaid(order: Order | null | undefined): boolean {
  return ['paid', 'succeeded', 'success', 'confirmed', 'complete', 'completed'].includes(String(order?.payment_status ?? '').toLowerCase())
}

function isIntentSuccessful(intent: PaymentIntent | null | undefined): boolean {
  return intent?.status === 'succeeded'
}

function CheckoutPage() {
  const navigate = useNavigate()
  const { user } = useAuth()
  const { settings } = useSiteSettings()
  const [searchParams] = useSearchParams()
  const focusedPrescriptionId = searchParams.get('prescription')?.trim() || ''
  const [currentStep, setCurrentStep] = useState(1)
  const [paymentMethod, setPaymentMethod] = useState<'mpesa' | 'card'>('mpesa')
  const [mpesaFlow, setMpesaFlow] = useState<MpesaFlow>('stk')
  const [paymentStatus, setPaymentStatus] = useState<PaymentStatus>('idle')
  const [paymentNotice, setPaymentNotice] = useState('')
  const [paymentRetryAvailableAt, setPaymentRetryAvailableAt] = useState<number | null>(null)
  const [manualConfirmAvailableAt, setManualConfirmAvailableAt] = useState<number | null>(null)
  const [nowMs, setNowMs] = useState(() => Date.now())
  const [mpesaPhone, setMpesaPhone] = useState('')
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('')
  const [firstName, setFirstName] = useState('')
  const [lastName, setLastName] = useState('')
  const [street, setStreet] = useState('')
  const [country, setCountry] = useState('Kenya')
  const [city, setCity] = useState('')
  const [county, setCounty] = useState('')
  const [validationError, setValidationError] = useState('')
  const [challengeToken, setChallengeToken] = useState('')
  const [challengeResetKey, setChallengeResetKey] = useState(0)
  const [cartItems, setCartItems] = useState<CartItem[]>([])
  const [shippingMethods, setShippingMethods] = useState<ShippingMethod[]>([])
  const [deliveryMethod, setDeliveryMethod] = useState<DeliveryMethodOption>('doorstep_delivery')
  const [draftOrder, setDraftOrder] = useState<Order | null>(null)
  const [paymentIntent, setPaymentIntent] = useState<PaymentIntent | null>(null)
  const [availabilityErrors, setAvailabilityErrors] = useState<string[]>([])
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [savedAddresses, setSavedAddresses] = useState<SavedAddress[]>([])
  const [selectedAddressId, setSelectedAddressId] = useState<string>('new')
  const [addressLabel, setAddressLabel] = useState('Home')
  const [saveAddress, setSaveAddress] = useState(false)
  const [setDefaultAddress, setSetDefaultAddress] = useState(false)
  const [isLoadingAddresses, setIsLoadingAddresses] = useState(true)
  const [copiedField, setCopiedField] = useState<'paybill-number' | 'paybill-account' | null>(null)
  const draftRequest = useRef<Promise<Order> | null>(null)
  const checkoutItems = useMemo<CartItem[]>(() => {
    if (draftOrder && isOrderPaymentPaid(draftOrder)) {
      return draftOrder.items.map((item) => ({
        id: item.variant?.id ?? item.product_id ?? item.id,
        variantId: item.variant?.id, productId: item.product_id ?? undefined,
        name: item.variant?.name ?? item.variant_name ?? item.product_name,
        brand: '', price: Number(item.unit_price), quantity: item.quantity,
        image: item.variant?.image ?? undefined,
        prescriptionId: item.prescription_id ?? undefined,
      }))
    }
    return focusedPrescriptionId ? cartItems.filter((item) => item.prescriptionId === focusedPrescriptionId) : cartItems
  }, [cartItems, focusedPrescriptionId, draftOrder])
  const checkoutOrderStorageKey = focusedPrescriptionId
    ? `${CHECKOUT_ORDER_STORAGE_KEY}:${focusedPrescriptionId}`
    : CHECKOUT_ORDER_STORAGE_KEY
  const isPaymentLocked = paymentStatus === 'confirmed'
  const activeDeliveryCounties = useMemo(
    () => kenyaCounties.filter((countyName) => settings.activeDeliveryZones.includes(countyName)),
    [settings.activeDeliveryZones],
  )
  const countyOptions = useMemo(() => (country === 'Kenya' ? activeDeliveryCounties : []), [activeDeliveryCounties, country])
  const areaOptions = useMemo(() => (country === 'Kenya' ? kenyaCountyCities[county] ?? [] : []), [country, county])
  const deliverableSavedAddresses = useMemo(
    () => savedAddresses.filter((address) => countyOptions.includes(address.county)),
    [countyOptions, savedAddresses],
  )
  const inactiveSavedAddressCount = savedAddresses.length - deliverableSavedAddresses.length
  const areaLabel = county === 'Nairobi' ? 'Area *' : 'City / Town *'
  const challengeRequired = isBotChallengeEnabled()

  const resetChallenge = () => {
    setChallengeToken('')
    setChallengeResetKey((key) => key + 1)
  }

  const applySavedAddress = (address: SavedAddress) => {
    setSelectedAddressId(String(address.id))
    setStreet(address.street)
    setCountry('Kenya')
    setCity(address.city)
    setCounty(address.county)
    setAddressLabel(address.label || 'Home')
    setSaveAddress(false)
    setSetDefaultAddress(address.is_default)
    setValidationError('')
  }

  const switchToManualAddress = useCallback(() => {
    if (selectedAddressId === 'new') return
    setSelectedAddressId('new')
    setAddressLabel('')
    setSaveAddress(true)
    setSetDefaultAddress(savedAddresses.length === 0)
  }, [savedAddresses.length, selectedAddressId])

  const applyRestoredPaymentState = (order: Order, latestIntent: PaymentIntent | null) => {
    setPaymentIntent(latestIntent)
    if (order.payment_method === 'cash_on_delivery') {
      setPaymentMethod('mpesa')
      setMpesaFlow('stk')
      setPaymentStatus('idle')
      setPaymentNotice('')
      setCurrentStep(2)
      return
    }
    if (latestIntent?.provider === 'paybill' || order.payment_method === 'mpesa_paybill') {
      setMpesaFlow('paybill')
    } else if (order.payment_method === 'mpesa_stk' || latestIntent?.provider === 'mpesa') {
      setMpesaFlow('stk')
    }

    if (isIntentSuccessful(latestIntent) || isOrderPaymentPaid(order)) {
      setPaymentStatus('confirmed')
      setPaymentNotice('Payment made successfully.')
      setCurrentStep(3)
      return
    }
    if (latestIntent?.status === 'requires_action' || order.payment_status === 'requires_action') {
      setPaymentStatus('waiting')
      setPaymentNotice('Waiting for payment confirmation.')
      setCurrentStep(3)
      return
    }
    if (latestIntent?.status === 'cancelled') {
      setPaymentStatus('cancelled')
      setPaymentNotice('Payment cancelled. Choose another payment method or try again.')
      setCurrentStep(2)
      return
    }
    if (latestIntent?.status === 'failed' || order.payment_status === 'failed') {
      setPaymentStatus('failed')
      setPaymentNotice(paymentIntentErrorMessage(latestIntent))
      setCurrentStep(3)
      return
    }
    setPaymentStatus('idle')
    setPaymentNotice('')
  }

  useEffect(() => {
    const refresh = () => {
      void cartService.list().then((response) => setCartItems(response.data))
    }
    refresh()
    void fetchShippingMethods().then((methods) => {
      setShippingMethods(methods)
    }).catch(() => {})
    const unsubscribe = cartService.subscribe(refresh)
    return unsubscribe
  }, [])

  useEffect(() => {
    const storedOrderId = searchParams.get('order_id') || window.localStorage.getItem(checkoutOrderStorageKey)
    if (!storedOrderId) return
    let active = true
    void fetchOrder(Number(storedOrderId))
      .then((order) => {
        if (!active) return
        if (!['mpesa_stk', 'mpesa_paybill'].includes(order.payment_method)) {
          setValidationError('This order uses a payment method that is no longer supported. Start a new M-Pesa checkout.')
          window.localStorage.removeItem(checkoutOrderStorageKey)
          return
        }
        if (focusedPrescriptionId && !order.items.every((item) => item.prescription_id === focusedPrescriptionId)) {
          window.localStorage.removeItem(checkoutOrderStorageKey)
          return
        }
        setDraftOrder(order)
        setFirstName(order.shipping_first_name ?? '')
        setLastName(order.shipping_last_name ?? '')
        setEmail(order.shipping_email ?? '')
        setPhone(order.shipping_phone ?? '')
        setMpesaPhone(order.shipping_phone ?? '')
        setStreet(order.shipping_street ?? '')
        setCity(order.shipping_city ?? '')
        setCounty(order.shipping_county ?? '')
        setDeliveryMethod(order.delivery_method === 'store_pickup' ? 'store_pickup' : 'doorstep_delivery')
        setPaymentMethod('mpesa')

        const latestIntent = order.payment_intents?.[0] ?? null
        applyRestoredPaymentState(order, latestIntent)
      })
      .catch(() => {
        if (!active) return
        window.localStorage.removeItem(checkoutOrderStorageKey)
      })
    return () => {
      active = false
    }
  }, [checkoutOrderStorageKey, focusedPrescriptionId, searchParams])

  useEffect(() => {
    if (!user) return
    const trimmedName = user.name.trim()
    const [givenName, ...rest] = trimmedName.split(/\s+/).filter(Boolean)
    if (!firstName && givenName) setFirstName(givenName)
    if (!lastName && rest.length) setLastName(rest.join(' '))
    if (!email && user.email) setEmail(user.email)
    if (!phone && user.phone) setPhone(user.phone)
    if (!mpesaPhone && user.phone) setMpesaPhone(user.phone)
  }, [user, firstName, lastName, email, phone, mpesaPhone])

  useEffect(() => {
    let active = true
    void fetchSavedAddresses()
      .then((addresses) => {
        if (!active) return
        setSavedAddresses(addresses)
        const initial =
          addresses.find((address) => address.is_default && activeDeliveryCounties.includes(address.county))
          ?? addresses.find((address) => activeDeliveryCounties.includes(address.county))
          ?? null
        if (initial) {
          applySavedAddress(initial)
        } else {
          setSelectedAddressId('new')
          setAddressLabel('Home')
          setSaveAddress(true)
          setSetDefaultAddress(true)
        }
      })
      .catch(() => {
        if (!active) return
        setSavedAddresses([])
        setSelectedAddressId('new')
        setSaveAddress(true)
        setSetDefaultAddress(true)
      })
      .finally(() => {
        if (active) setIsLoadingAddresses(false)
      })

    return () => {
      active = false
    }
  }, [activeDeliveryCounties])

  useEffect(() => {
    const hasCardCallback = !!searchParams.get('tx_ref') && !!searchParams.get('transaction_id')
    if (hasCardCallback || isOrderPaymentPaid(draftOrder)) return
    // Restoring an order must retain the provider's waiting/failure outcome.
    const restoredDelivery = draftOrder?.delivery_method === 'store_pickup' ? 'store_pickup' : 'doorstep_delivery'
    const selectedMethod = mpesaFlow === 'stk' ? 'mpesa_stk' : 'mpesa_paybill'
    if (draftOrder && paymentMethod === 'mpesa' && draftOrder.payment_method === selectedMethod && restoredDelivery === deliveryMethod) return
    setPaymentStatus('idle')
    setPaymentNotice('')
    setValidationError('')
  }, [deliveryMethod, paymentMethod, searchParams, draftOrder?.payment_status])

  useEffect(() => {
    const hasCardCallback = !!searchParams.get('tx_ref') && !!searchParams.get('transaction_id')
    if (hasCardCallback || isOrderPaymentPaid(draftOrder)) return
    // Restoring an order must retain the provider's waiting/failure outcome.
    const restoredDelivery = draftOrder?.delivery_method === 'store_pickup' ? 'store_pickup' : 'doorstep_delivery'
    const selectedMethod = mpesaFlow === 'stk' ? 'mpesa_stk' : 'mpesa_paybill'
    if (draftOrder && paymentMethod === 'mpesa' && draftOrder.payment_method === selectedMethod && restoredDelivery === deliveryMethod) return
    if (paymentMethod !== 'mpesa') return
    setPaymentStatus('idle')
    setPaymentNotice('')
    setValidationError('')
  }, [paymentMethod, mpesaFlow, searchParams, draftOrder?.payment_status])

  useEffect(() => {
    if (!paymentIntent || paymentIntent.provider !== 'mpesa' || paymentStatus !== 'waiting') return
    let active = true
    const intervalId = window.setInterval(() => {
      void (async () => {
        let order = draftOrder?.id ? await fetchOrder(draftOrder.id) : null
        if (!active) return
        let intent = order?.payment_intents?.[0] ?? paymentIntent
        if (order) {
          setDraftOrder(order)
          if (intent) setPaymentIntent(intent)
          if (isOrderPaymentPaid(order) || isIntentSuccessful(intent)) {
            applyRestoredPaymentState(order, intent ?? null)
            window.clearInterval(intervalId)
            return
          }
        }
        const retryAt = (intent.payload?.status_sync as { next_allowed_at?: string } | undefined)?.next_allowed_at
        if (retryAt && Date.parse(retryAt) > Date.now()) {
          setPaymentNotice('M-Pesa confirmation is delayed. We’re checking automatically. Please do not pay again.')
          return
        }
        intent = await syncPaymentIntent(paymentIntent.id)
        if (!active) return
        setPaymentIntent(intent)
        if (intent.status === 'succeeded') {
          order = draftOrder?.id ? await fetchOrder(draftOrder.id) : null
          if (!active) return
          if (order) {
            setDraftOrder(order)
            applyRestoredPaymentState(order, order.payment_intents?.[0] ?? intent)
          } else {
            setPaymentStatus('confirmed')
            setPaymentNotice('Payment made successfully.')
            setValidationError('')
          }
          window.clearInterval(intervalId)
          return
        }
        if (intent.status === 'cancelled') {
          setPaymentStatus('cancelled')
          setPaymentNotice('Payment cancelled. Choose another payment method or try again.')
          setValidationError('')
          window.clearInterval(intervalId)
          return
        }
        if (intent.status === 'failed') {
          const message = paymentIntentErrorMessage(intent)
          setPaymentStatus('failed')
          setPaymentNotice(message)
          setValidationError(message)
          window.clearInterval(intervalId)
          return
        }
        setPaymentNotice('Waiting for payment confirmation. If you have paid, use Confirm payment made.')
      })().catch(() => {})
    }, 2500)
    return () => {
      active = false
      window.clearInterval(intervalId)
    }
  }, [draftOrder?.id, paymentIntent?.id, paymentStatus])

  useEffect(() => {
    if (!draftOrder || paymentMethod !== 'mpesa' || mpesaFlow !== 'paybill' || paymentStatus !== 'waiting') return
    const intervalId = window.setInterval(() => {
      void fetchOrder(draftOrder.id)
        .then((order) => {
          setDraftOrder(order)
          applyRestoredPaymentState(order, order.payment_intents?.[0] ?? null)
        })
        .catch(() => {})
    }, 10000)
    return () => window.clearInterval(intervalId)
  }, [draftOrder, paymentMethod, mpesaFlow, paymentStatus])

  useEffect(() => {
    if (!checkoutItems.length) {
      setAvailabilityErrors([])
      return
    }
    let active = true
    const loadAvailability = () => {
      const variantIds = checkoutItems.map(item => item.variantId ?? item.id)
      void fetchAvailability([], variantIds)
        .then((rows) => {
          if (!active) return
          const byId = new Map(rows.map((row) => [row.variant_id, row]))
          const quantities = new Map<number, number>()
          checkoutItems.forEach(item => {
            const id = item.variantId ?? item.id
            quantities.set(id, (quantities.get(id) ?? 0) + item.quantity)
          })
          const nextErrors = [...quantities].flatMap(([id, requested]) => {
            const item = checkoutItems.find(item => (item.variantId ?? item.id) === id)!
            const availability = byId.get(id)
            if (!availability) return [`${item.name} is no longer available. Remove it from your cart to continue.`]
            const quantity = availability.available_quantity ?? availability.quantity ?? 0
            if (availability.is_available && quantity >= requested) return []
            if (!availability.is_available || quantity === 0) return [`${item.name} is currently out of stock. Remove it from your cart to continue.`]
            return [`${item.name}: only ${quantity} available, but your cart contains ${requested}. Reduce the quantity to continue.`]
          })
          setAvailabilityErrors(nextErrors)
        })
        .catch(() => {})
    }
    loadAvailability()
    const intervalId = window.setInterval(loadAvailability, 30000)
    return () => {
      active = false
      window.clearInterval(intervalId)
    }
  }, [checkoutItems])

  const pickupShippingMethod = useMemo(
    () => shippingMethods.find((method) => matchesShippingMethod(method, ['pickup', 'collect'])) ?? null,
    [shippingMethods],
  )
  const doorstepShippingMethod = useMemo(
    () =>
      shippingMethods.find((method) => matchesShippingMethod(method, ['doorstep', 'delivery', 'standard', 'shipping', 'courier']))
      ?? shippingMethods[0]
      ?? null,
    [shippingMethods],
  )
  const selectedShippingMethod = useMemo(
    () => {
      const restoredDelivery = draftOrder?.delivery_method === 'store_pickup' ? 'store_pickup' : 'doorstep_delivery'
      if (draftOrder?.shipping_method && restoredDelivery === deliveryMethod) {
        const restoredMethod = shippingMethods.find(method => method.id === draftOrder.shipping_method?.id)
        if (restoredMethod) return restoredMethod
      }
      return deliveryMethod === 'store_pickup' ? pickupShippingMethod : doorstepShippingMethod
    },
    [deliveryMethod, doorstepShippingMethod, pickupShippingMethod, draftOrder?.shipping_method, draftOrder?.delivery_method, shippingMethods],
  )
  const deliveryMethodLabel = deliveryMethodLabels[deliveryMethod]
  const subtotal = checkoutItems.reduce((sum, item) => sum + item.price * item.quantity, 0)
  const threshold = selectedShippingMethod
    ? selectedShippingMethod.free_shipping_threshold === null ? null : Number(selectedShippingMethod.free_shipping_threshold)
    : settings.freeDeliveryThreshold
  const qualifiesForFreeDelivery = checkoutItems.length === 0 || (threshold !== null && subtotal >= threshold)
  const quotedDelivery = deliveryMethod === 'store_pickup' || qualifiesForFreeDelivery
    ? 0 : selectedShippingMethod ? Number(selectedShippingMethod.fee) : settings.baseDeliveryFee
  const delivery = draftOrder && isOrderPaymentPaid(draftOrder) ? Number(draftOrder.shipping_fee) : quotedDelivery
  const total = draftOrder && isOrderPaymentPaid(draftOrder) ? Number(draftOrder.total) : subtotal + delivery
  const itemCount = checkoutItems.reduce((s, i) => s + i.quantity, 0)
  const paymentNoticeTone = paymentStatus === 'confirmed' || paymentNotice.toLowerCase().includes('initiated') || paymentNotice.toLowerCase().includes('success')
    ? 'success'
    : paymentStatus === 'failed'
      ? 'error'
      : 'info'
  const paymentStatusMessage =
    paymentStatus === 'confirmed'
      ? 'Payment made successfully.'
      : paymentStatus === 'cancelled'
        ? 'Payment cancelled.'
      : paymentStatus === 'failed'
        ? 'Payment failed. Try again.'
        : paymentStatus === 'waiting'
          ? 'Waiting for payment confirmation.'
          : 'Payment not started'
  const paymentRetryRemainingSeconds = paymentRetryAvailableAt
    ? Math.max(0, Math.ceil((paymentRetryAvailableAt - nowMs) / 1000))
    : 0
  const manualConfirmRemainingSeconds = manualConfirmAvailableAt
    ? Math.max(0, Math.ceil((manualConfirmAvailableAt - nowMs) / 1000))
    : 0
  const isPaymentRetryBlocked = paymentRetryRemainingSeconds > 0
  const canManuallyConfirmPayment = paymentStatus === 'waiting' && manualConfirmAvailableAt !== null && manualConfirmRemainingSeconds === 0
  const visiblePaymentNotice = isPaymentRetryBlocked
    ? `Payment request was throttled. Try again in ${formatRetryTime(paymentRetryRemainingSeconds)}.`
    : paymentNotice

  const selectedMethodTone = paymentMethod === 'card' ? 'card' : 'mpesa'

  const fmt = (price: number) => `KSh ${price.toLocaleString()}`

  useEffect(() => {
    if (!paymentRetryAvailableAt && paymentStatus !== 'waiting') return
    setNowMs(Date.now())
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [manualConfirmAvailableAt, paymentRetryAvailableAt, paymentStatus])

  useEffect(() => {
    if (paymentStatus === 'waiting') {
      setManualConfirmAvailableAt((current) => current ?? Date.now() + 60000)
      return
    }
    setManualConfirmAvailableAt(null)
  }, [paymentStatus])

  useEffect(() => {
    if (!paymentRetryAvailableAt || paymentRetryRemainingSeconds > 0) return
    setPaymentRetryAvailableAt(null)
  }, [paymentRetryAvailableAt, paymentRetryRemainingSeconds])

  useEffect(() => {
    if (isOrderPaymentPaid(draftOrder)) return
    if (!county) return
    if (countyOptions.includes(county)) return
    setCounty('')
    setCity('')
  }, [county, countyOptions, draftOrder?.payment_status])

  useEffect(() => {
    if (isOrderPaymentPaid(draftOrder)) return
    if (!city) return
    if (areaOptions.includes(city)) return
    setCity('')
  }, [city, areaOptions, draftOrder?.payment_status])

  useEffect(() => {
    if (selectedAddressId === 'new') return
    const selectedAddress = deliverableSavedAddresses.find((address) => String(address.id) === selectedAddressId)
    if (selectedAddress) return

    const fallbackAddress = deliverableSavedAddresses.find((address) => address.is_default) ?? deliverableSavedAddresses[0] ?? null
    if (fallbackAddress) {
      applySavedAddress(fallbackAddress)
      return
    }

    switchToManualAddress()
  }, [deliverableSavedAddresses, savedAddresses.length, selectedAddressId, switchToManualAddress])

  const validateCardDetails = () => {
    setValidationError('')
    return true
  }

  async function checkPaymentConfirmation({ silent = false }: { silent?: boolean } = {}) {
    let order = draftOrder
    let intent = paymentIntent

    if (!silent) {
      setValidationError('')
      setPaymentNotice('Checking payment confirmation...')
    }

    if (order?.id) {
      order = await fetchOrder(order.id)
      setDraftOrder(order)
      intent = order.payment_intents?.[0] ?? intent
      if (intent) setPaymentIntent(intent)
      if (isOrderPaymentPaid(order) || isIntentSuccessful(intent)) {
        applyRestoredPaymentState(order, intent ?? null)
        setValidationError('')
        return true
      }
      if (intent?.status === 'failed') {
        const message = paymentIntentErrorMessage(intent)
        setPaymentStatus('failed')
        setPaymentNotice(message)
        setValidationError(message)
        return true
      }
      if (intent?.status === 'cancelled') {
        setPaymentStatus('cancelled')
        setPaymentNotice('Payment cancelled. Choose another payment method or try again.')
        setValidationError('')
        return true
      }
    }

    if (intent?.id) {
      intent = await syncPaymentIntent(intent.id)
      setPaymentIntent(intent)
      if (intent.status === 'succeeded') {
        if (order?.id) {
          order = await fetchOrder(order.id)
          setDraftOrder(order)
          applyRestoredPaymentState(order, order.payment_intents?.[0] ?? intent)
        } else {
          setPaymentStatus('confirmed')
          setPaymentNotice('Payment made successfully.')
          setValidationError('')
        }
        return true
      }
      if (intent.status === 'failed') {
        const message = paymentIntentErrorMessage(intent)
        setPaymentStatus('failed')
        setPaymentNotice(message)
        setValidationError(message)
        return true
      }
      if (intent.status === 'cancelled') {
        setPaymentStatus('cancelled')
        setPaymentNotice('Payment cancelled. Choose another payment method or try again.')
        setValidationError('')
        return true
      }
    }

    if (order?.id) {
      order = await fetchOrder(order.id)
      setDraftOrder(order)
      intent = order.payment_intents?.[0] ?? intent
      if (intent) setPaymentIntent(intent)
      if (isOrderPaymentPaid(order) || isIntentSuccessful(intent)) {
        applyRestoredPaymentState(order, intent ?? null)
        setValidationError('')
        return true
      }
    }

    setPaymentStatus('waiting')
    setPaymentNotice('Waiting for payment confirmation. If you have paid, use Confirm payment made.')
    return false
  }

  const handleCancelPayment = async () => {
    if (!paymentIntent || isSubmitting) return
    setIsSubmitting(true)
    setValidationError('')
    try {
      const cancelledIntent = await cancelPaymentIntent(paymentIntent.id)
      setPaymentIntent(cancelledIntent)
      if (draftOrder) {
        const refreshedOrder = await fetchOrder(draftOrder.id)
        setDraftOrder(refreshedOrder)
      }
      setPaymentStatus('cancelled')
      setPaymentNotice('Payment cancelled. Choose another payment method or try again.')
      setCurrentStep(2)
    } catch (error) {
      resetChallenge()
      type ApiErr = { response?: { data?: { error?: { message?: string }; detail?: string } } }
      const message = (error as ApiErr)?.response?.data?.error?.message
        ?? (error as ApiErr)?.response?.data?.detail
        ?? 'Unable to cancel the payment right now.'
      setValidationError(message)
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleConfirmPaymentMade = async () => {
    if (isSubmitting) return
    setIsSubmitting(true)
    try {
      const confirmed = await checkPaymentConfirmation()
      if (!confirmed) {
        setValidationError('Payment is still being confirmed. Please wait a moment and try again.')
      }
    } catch (error) {
      resetChallenge()
      type ApiErr = { response?: { data?: { error?: { message?: string }; detail?: string | string[] } } }
      const detail = (error as ApiErr)?.response?.data?.error?.message
        ?? (error as ApiErr)?.response?.data?.detail
      const message = Array.isArray(detail) ? detail[0] : detail ?? 'Unable to confirm payment right now.'
      setPaymentNotice(message)
      setValidationError(message)
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleCopyValue = async (value: string, field: 'paybill-number' | 'paybill-account') => {
    if (!value.trim()) return
    try {
      await navigator.clipboard.writeText(value)
      setCopiedField(field)
      window.setTimeout(() => {
        setCopiedField((current) => (current === field ? null : current))
      }, 1600)
    } catch {
      setValidationError('Copy failed. Please copy the value manually.')
    }
  }

  const validatePaybillDetails = (order: Order | null) => {
    if (!order?.paybill_number) {
      setValidationError('M-Pesa paybill is not configured yet.')
      return false
    }
    setValidationError('')
    return true
  }

  const steps = [
    { number: 1, title: 'Shipping' },
    { number: 2, title: 'Payment' },
    { number: 3, title: 'Review' },
  ]

  const validateStepOne = () => {
    if (!firstName.trim() || !lastName.trim() || !email.trim() || !phone.trim() || !street.trim() || !city.trim() || !county.trim()) {
      setValidationError('Complete all required shipping fields to continue.')
      return false
    }
    if (country === 'Kenya' && !countyOptions.includes(county)) {
      setValidationError('Select an active delivery county to continue.')
      return false
    }
    if (availabilityErrors.length > 0) {
      setValidationError(availabilityErrors[0])
      return false
    }
    setValidationError('')
    return true
  }

  useEffect(() => {
    if (selectedAddressId !== 'new') return
    if (!saveAddress) {
      setSetDefaultAddress(false)
      return
    }
    if (savedAddresses.length === 0) {
      setSetDefaultAddress(true)
    }
  }, [saveAddress, savedAddresses.length, selectedAddressId])

  const handleContinueToPayment = () => {
    if (isPaymentLocked) return
    if (!validateStepOne()) return
    if (challengeRequired && !challengeToken) {
      setValidationError('Complete the security check before continuing.')
      return
    }
    if (!mpesaPhone.trim() && phone.trim()) setMpesaPhone(phone.trim())
    setCurrentStep(2)
  }

  const handlePaymentMethodChange = (method: 'mpesa' | 'card') => {
    if (method !== 'mpesa') return
    setPaymentMethod(method)
    setPaymentNotice('')
    setValidationError('')
    setPaymentRetryAvailableAt(null)
  }

  const buildCheckoutPayload = () => ({
    first_name: firstName.trim(),
    last_name: lastName.trim(),
    email: email.trim(),
    phone: phone.trim(),
    street: street.trim(),
    city: city.trim(),
    county: county.trim(),
    address_id: selectedAddressId !== 'new' ? Number(selectedAddressId) : null,
    save_address: selectedAddressId === 'new' && saveAddress,
    address_label: selectedAddressId === 'new' ? addressLabel.trim() : '',
    set_default_address: selectedAddressId === 'new' && saveAddress && setDefaultAddress,
    payment_method:
      paymentMethod === 'mpesa'
        ? (mpesaFlow === 'paybill' ? 'mpesa_paybill' : 'mpesa_stk')
        : paymentMethod === 'card'
        ? 'card'
        : 'mpesa_stk',
    shipping_method_id: selectedShippingMethod?.id ?? null,
    delivery_method: deliveryMethod,
    prescription_reference: focusedPrescriptionId,
  } as const)

  const doesDraftMatchCheckoutPayload = (order: Order) => {
    const payload = buildCheckoutPayload()
    return (
      order.payment_method === payload.payment_method &&
      order.delivery_method === payload.delivery_method &&
      (order.shipping_first_name ?? '') === payload.first_name &&
      (order.shipping_last_name ?? '') === payload.last_name &&
      (order.shipping_email ?? '') === payload.email &&
      (order.shipping_phone ?? '') === payload.phone &&
      (order.shipping_street ?? '') === payload.street &&
      (order.shipping_city ?? '') === payload.city &&
      (order.shipping_county ?? '') === payload.county &&
      Number(order.shipping_fee ?? 0) === delivery &&
      String(order.shipping_method?.id ?? '') === String(payload.shipping_method_id ?? '')
      && (
        !focusedPrescriptionId ||
        (order.items.length > 0 && order.items.every((item) => item.prescription_id === focusedPrescriptionId))
      )
    )
  }

  const ensureDraftOrder = async () => {
    if (
      draftOrder &&
      [ 'draft', 'pending', 'paid' ].includes(String(draftOrder.status).toLowerCase()) &&
      doesDraftMatchCheckoutPayload(draftOrder)
    ) {
      return draftOrder
    }
    if (draftRequest.current) return draftRequest.current
    const pending = createCheckoutDraft(buildCheckoutPayload(), challengeToken)
    draftRequest.current = pending
    try {
      const order = await pending
      setDraftOrder(order)
      window.localStorage.setItem(checkoutOrderStorageKey, String(order.id))
      return order
    } finally {
      if (draftRequest.current === pending) draftRequest.current = null
    }
  }

  useEffect(() => {
    if (currentStep !== 2 || paymentMethod !== 'mpesa' || mpesaFlow !== 'paybill' || isSubmitting) return
    if (!firstName.trim() || !lastName.trim() || !email.trim() || !phone.trim() || !street.trim() || !city.trim() || !county.trim()) return
    if (draftOrder && doesDraftMatchCheckoutPayload(draftOrder)) return
    void ensureDraftOrder().catch(() => {})
  }, [currentStep, paymentMethod, mpesaFlow, draftOrder, isSubmitting, firstName, lastName, email, phone, street, city, county])

  const handleInitiatePayment = async () => {
    if (isPaymentLocked) return false
    if (paymentStatus === 'waiting' || isSubmitting) return false
    if (isPaymentRetryBlocked) {
      const waitText = formatRetryTime(paymentRetryRemainingSeconds)
      const message = `Payment request was throttled. Try again in ${waitText}.`
      setPaymentStatus('failed')
      setPaymentNotice(message)
      setValidationError(message)
      return false
    }
    if (!validateStepOne()) return false
    if (paymentMethod === 'mpesa') {
      if (mpesaFlow === 'stk') {
        const normalized = mpesaPhone.trim().replace(/\s+/g, '')
        if (!/^(\+254|254|0)7\d{8}$/.test(normalized)) {
          setValidationError('Enter a valid M-Pesa number (e.g. 07XXXXXXXX or +2547XXXXXXXX).')
          return false
        }
      }
    }
    if (paymentMethod === 'card' && !validateCardDetails()) return false
    setIsSubmitting(true)
    setValidationError('')
    try {
      const order = await ensureDraftOrder()
      if (paymentMethod === 'mpesa') {
        if (mpesaFlow === 'paybill') {
          if (!validatePaybillDetails(order)) return false
          const intent = await createPaymentIntent({
            order_id: order.id,
            provider: 'paybill',
            metadata: {
              account_reference: order.paybill_account_reference ?? draftOrder?.paybill_account_reference ?? '',
              paybill_number: order.paybill_number ?? draftOrder?.paybill_number ?? '',
            },
          })
          setPaymentIntent(intent)
          setDraftOrder(order)
          if (intent.status === 'succeeded') {
            setPaymentNotice('Payment made successfully.')
            setPaymentStatus('confirmed')
          } else if (intent.status === 'failed' || intent.status === 'cancelled') {
            setPaymentNotice(paymentIntentErrorMessage(intent))
            setPaymentStatus('failed')
          } else {
            setPaymentNotice('Waiting for payment confirmation.')
            setPaymentStatus('waiting')
          }
          setCurrentStep(3)
          return true
        }
        const intent = await createPaymentIntent({
          order_id: order.id,
          provider: 'mpesa',
          phone: mpesaPhone.trim(),
        })
        setPaymentIntent(intent)
        setPaymentNotice('Payment request initiated.')
        setPaymentStatus('waiting')
        setCurrentStep(3)
        return true
      }
      const intent = await initiateFlutterwavePayment({
        order_id: order.id,
        return_url: `${window.location.origin}/checkout`,
      })
      setPaymentIntent(intent)
      setPaymentStatus('waiting')
      setPaymentNotice('Redirecting to secure card payment…')
      if (intent.next_action_url) {
        window.location.assign(intent.next_action_url)
        return true
      }
      setPaymentStatus('failed')
      setPaymentNotice('Payment failed. Try again.')
      setValidationError('')
      return false
    } catch (error) {
      type ApiErr = { response?: { data?: { error?: { message?: string }; detail?: string } } }
      const message = (error as ApiErr)?.response?.data?.error?.message
        ?? (error as ApiErr)?.response?.data?.detail
        ?? 'Payment failed. Try again.'
      const throttleSeconds = parseThrottleSeconds(message)
      const paidOrderMessage = 'This order is no longer awaiting payment.'
      if (message.includes(paidOrderMessage) && draftOrder) {
        try {
          const refreshedOrder = await fetchOrder(draftOrder.id)
          setDraftOrder(refreshedOrder)
          applyRestoredPaymentState(refreshedOrder, refreshedOrder.payment_intents?.[0] ?? null)
          setValidationError('')
          return true
        } catch {
          // fall through to the generic failure state below if refresh fails
        }
      }
      if (throttleSeconds) {
        setPaymentRetryAvailableAt(Date.now() + throttleSeconds * 1000)
      } else {
        setPaymentRetryAvailableAt(null)
      }
      setPaymentStatus('failed')
      setPaymentNotice(message)
      setValidationError(message)
      return false
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleStkFromPaymentStep = async () => { if (await handleInitiatePayment()) setCurrentStep(3) }
  const handlePaybillContinueToReview = async () => { if (await handleInitiatePayment()) setCurrentStep(3) }
  const handleCardContinueToConfirm = async () => { if (await handleInitiatePayment()) setCurrentStep(3) }

  const handlePlaceOrder = async () => {
    if ((paymentMethod === 'mpesa' || paymentMethod === 'card') && paymentStatus !== 'confirmed') {
      setValidationError('')
      setPaymentNotice(paymentStatus === 'failed' ? 'Payment failed. Try again.' : 'Waiting for payment confirmation.')
      return
    }
    if (!isOrderPaymentPaid(draftOrder) && !validateStepOne()) return
    setIsSubmitting(true)
    try {
      let order = draftOrder
      const requiresConfirmedOnlinePayment = paymentMethod === 'mpesa' || paymentMethod === 'card'

      if (!order || !requiresConfirmedOnlinePayment) {
        order = await ensureDraftOrder()
      }

      if (requiresConfirmedOnlinePayment) {
        if (!order) {
          setValidationError('Unable to find the order linked to this payment. Please try again.')
          return
        }
        order = await fetchOrder(order.id)
        let latestIntent = order.payment_intents?.[0] ?? paymentIntent

        if (latestIntent?.id && latestIntent.status !== 'succeeded' && order.payment_status !== 'paid') {
          latestIntent = await syncPaymentIntent(latestIntent.id)
          setPaymentIntent(latestIntent)
          order = await fetchOrder(order.id)
        }

        setDraftOrder(order)
        applyRestoredPaymentState(order, order.payment_intents?.[0] ?? latestIntent ?? null)

        if (order.payment_status !== 'paid' && (order.payment_intents?.[0]?.status ?? latestIntent?.status) !== 'succeeded') {
          setValidationError('Payment is still being confirmed. Please wait a moment and try again.')
          return
        }
      }

      const finalized = await finalizeCheckout(order.id)
      setDraftOrder(finalized)
      window.localStorage.removeItem(checkoutOrderStorageKey)
      navigate('/order-confirmation', { state: { orderId: finalized.id } })
    } catch (error) {
      type ApiErr = { response?: { data?: { error?: { message?: string }; detail?: string | string[] } } }
      const detail = (error as ApiErr)?.response?.data?.error?.message
        ?? (error as ApiErr)?.response?.data?.detail
      setValidationError(Array.isArray(detail) ? detail[0] : detail ?? 'Unable to place your order.')
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <div className="co-page">
      <div className="container">

        <nav className="co-breadcrumbs">
          <Link to="/">Home</Link>
          <span>/</span>
          <Link to="/cart">Cart</Link>
          <span>/</span>
          <span>Checkout</span>
        </nav>

        <div className="co-header">
          <h1 className="co-header__title">Checkout</h1>
          {itemCount > 0 && <span className="co-header__count">{itemCount} item{itemCount !== 1 ? 's' : ''}</span>}
        </div>

        {/* Step indicator */}
        <div className="co-steps">
          <div className="co-steps__track" />
          {steps.map((step) => (
            <div
              key={step.number}
              className={`co-step ${currentStep >= step.number ? 'co-step--active' : ''} ${currentStep > step.number ? 'co-step--done' : ''}`}
            >
              <div className="co-step__bubble">
                {currentStep > step.number ? <CheckIcon /> : step.number}
              </div>
              <span className="co-step__label">{step.title}</span>
            </div>
          ))}
        </div>

        {checkoutItems.length === 0 && (
          <div className="co-empty">
            <p>Your cart is empty.</p>
            <Link to="/products" className="btn btn--outline btn--sm">Browse Products</Link>
          </div>
        )}

        <div className="co-layout">

          {/* ── Main column ── */}
          <div className="co-main">

            {/* Step 1: Shipping */}
            {currentStep === 1 && (
              <div className="co-section">
                <div className="co-section__head">
                  <div className="co-section__icon">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" width="18" height="18"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg>
                  </div>
                  <h2 className="co-section__title">Shipping Information</h2>
                </div>
                <form className="co-form">
                  {savedAddresses.length > 0 && (
                    <div className="co-field">
                      <label htmlFor="field-checkoutpage-1072-42787" className="co-field__label">Saved Address</label>
                      <select id="field-checkoutpage-1072-42787"
                        className="co-field__input"
                        value={selectedAddressId}
                        onChange={(e) => {
                          const nextValue = e.target.value
                          setSelectedAddressId(nextValue)
                          if (nextValue === 'new') {
                            setStreet('')
                            setCity('')
                            setCounty('')
                            setAddressLabel('')
                            setSaveAddress(true)
                            setSetDefaultAddress(savedAddresses.length === 0)
                            return
                          }
                          const selected = deliverableSavedAddresses.find((address) => String(address.id) === nextValue)
                          if (!selected) return
                          applySavedAddress(selected)
                        }}
                        disabled={isLoadingAddresses}
                      >
                        <option value="new">Use a new address</option>
                        {deliverableSavedAddresses.map((address) => (
                          <option key={address.id} value={address.id}>
                            {address.label || 'Saved address'} · {address.street}, {address.city}, {address.county}
                          </option>
                        ))}
                      </select>
                      <p className="co-note">Select a saved address in an active delivery county or switch to a new address for this order.</p>
                      {inactiveSavedAddressCount > 0 && (
                        <p className="co-note">
                          {inactiveSavedAddressCount} saved {inactiveSavedAddressCount === 1 ? 'address is' : 'addresses are'} hidden because the county is not active for delivery.
                        </p>
                      )}
                    </div>
                  )}

                  {savedAddresses.length === 0 && !isLoadingAddresses && (
                    <p className="co-note co-note--strong">
                      You do not have a saved address yet. The address you enter below will be saved to your account.
                    </p>
                  )}

                  <div className="co-form__row">
                    <div className="co-field">
                      <label htmlFor="field-checkoutpage-1118-45318" className="co-field__label">First Name *</label>
                      <input id="field-checkoutpage-1118-45318" className="co-field__input" type="text" required value={firstName} onChange={(e) => setFirstName(e.target.value)} />
                    </div>
                    <div className="co-field">
                      <label htmlFor="field-checkoutpage-1122-45679" className="co-field__label">Last Name *</label>
                      <input id="field-checkoutpage-1122-45679" className="co-field__input" type="text" required value={lastName} onChange={(e) => setLastName(e.target.value)} />
                    </div>
                  </div>
                  <div className="co-field">
                    <label htmlFor="field-checkoutpage-1127-46058" className="co-field__label">Email Address *</label>
                    <input id="field-checkoutpage-1127-46058" className="co-field__input" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
                  </div>
                  <div className="co-field">
                    <label htmlFor="field-checkoutpage-1131-46407" className="co-field__label">Phone Number *</label>
                    <input id="field-checkoutpage-1131-46407" className="co-field__input" type="tel" required value={phone} onChange={(e) => setPhone(e.target.value)} />
                  </div>
                  <div className="co-field">
                    <label htmlFor="field-checkoutpage-1135-46753" className="co-field__label">Street Address *</label>
                    <input id="field-checkoutpage-1135-46753"
                      className="co-field__input"
                      type="text"
                      required
                      value={street}
                      onChange={(e) => {
                        switchToManualAddress()
                        setStreet(e.target.value)
                      }}
                    />
                  </div>
                  <div className="co-form__row">
                    <div className="co-field">
                      <label htmlFor="field-checkoutpage-1149-47385" className="co-field__label">Country *</label>
                      <select id="field-checkoutpage-1149-47385"
                        className="co-field__input"
                        required
                        value={country}
                        onChange={(e) => {
                          switchToManualAddress()
                          setCountry(e.target.value)
                          setCounty('')
                          setCity('')
                        }}
                      >
                        {supportedCountries.map((countryName) => (
                          <option key={countryName} value={countryName}>
                            {countryName}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="co-field">
                      <label htmlFor="field-checkoutpage-1169-48305" className="co-field__label">County *</label>
                      <select id="field-checkoutpage-1169-48305"
                        className="co-field__input"
                        required
                        value={county}
                        onChange={(e) => {
                          switchToManualAddress()
                          setCounty(e.target.value)
                          setCity('')
                        }}
                        disabled={countyOptions.length === 0}
                      >
                        <option value="">{country ? 'Select delivery county' : 'Select country first'}</option>
                        {countyOptions.map((countyName) => (
                          <option key={countyName} value={countyName}>
                            {countyName}
                          </option>
                        ))}
                      </select>
                      <p className="co-note">
                        {countyOptions.length > 0
                          ? `Delivery is currently available in ${countyOptions.length} active ${countyOptions.length === 1 ? 'county' : 'counties'}.`
                          : 'No delivery counties are active right now. You can still continue with store pickup.'}
                      </p>
                    </div>
                  </div>
                  <div className="co-field">
                    <label htmlFor="field-checkoutpage-1196-49758" className="co-field__label">{areaLabel}</label>
                    <select id="field-checkoutpage-1196-49758"
                      className="co-field__input"
                      required
                      value={city}
                      onChange={(e) => {
                        switchToManualAddress()
                        setCity(e.target.value)
                      }}
                      disabled={areaOptions.length === 0}
                    >
                      <option value="">{county ? (county === 'Nairobi' ? 'Select area' : 'Select city / town') : 'Select county first'}</option>
                      {areaOptions.map((cityName) => (
                        <option key={cityName} value={cityName}>
                          {cityName}
                        </option>
                      ))}
                    </select>
                  </div>
                  {selectedAddressId === 'new' && (
                    <>
                      <div className="co-field">
                        <label htmlFor="field-checkoutpage-1218-50827" className="co-field__label">Address Label</label>
                        <input id="field-checkoutpage-1218-50827"
                          className="co-field__input"
                          type="text"
                          value={addressLabel}
                          onChange={(e) => setAddressLabel(e.target.value)}
                          placeholder="e.g. Home, Office"
                        />
                      </div>
                      <div className="co-address-prefs">
                        <label className="co-check">
                          <input
                            type="checkbox"
                            checked={saveAddress}
                            onChange={(e) => setSaveAddress(e.target.checked)}
                          />
                          <span>Save this address to my account</span>
                        </label>
                        <label className="co-check">
                          <input
                            type="checkbox"
                            checked={setDefaultAddress}
                            onChange={(e) => setSetDefaultAddress(e.target.checked)}
                            disabled={!saveAddress || savedAddresses.length === 0}
                          />
                          <span>Set as default address</span>
                        </label>
                        {savedAddresses.length === 0 && (
                          <p className="co-note co-note--strong">
                            Your first saved address becomes the default address automatically.
                          </p>
                        )}
                      </div>
                    </>
                  )}
                  <div className="co-field">
                    <label htmlFor="field-checkoutpage-1254-52651" className="co-field__label">Delivery Method</label>
                    <select id="field-checkoutpage-1254-52651"
                      className="co-field__input"
                      value={deliveryMethod}
                      onChange={(e) => setDeliveryMethod(e.target.value as DeliveryMethodOption)}
                    >
                      <option value="store_pickup">Store Pickup</option>
                      <option value="doorstep_delivery">Doorstep Delivery</option>
                    </select>
                    <p className="co-note">
                      {deliveryMethod === 'store_pickup'
                        ? 'Pick up your order from the store. No delivery fee will be charged.'
                        : `Doorstep delivery fee: ${delivery === 0 ? 'Free' : fmt(delivery)}.`}
                    </p>
                  </div>
                  {availabilityErrors.length > 0 && <p className="co-error">{availabilityErrors[0]}</p>}
                  <TurnstileChallenge action="checkout" onToken={setChallengeToken} resetKey={challengeResetKey} />
                  {validationError && validationError !== visiblePaymentNotice && <p className="co-error">{validationError}</p>}
                  <div className="co-form__actions">
                    <button type="button" onClick={handleContinueToPayment} className="btn btn--primary btn--lg" disabled={checkoutItems.length === 0 || isSubmitting || (challengeRequired && !challengeToken)}>
                      Continue to Payment
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" width="16" height="16"><path d="M5 12h14M12 5l7 7-7 7"/></svg>
                    </button>
                  </div>
                </form>
              </div>
            )}

            {/* Step 2: Payment */}
            {currentStep === 2 && (
              <div className="co-section">
                <div className="co-section__head">
                  <div className="co-section__icon">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" width="18" height="18"><rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20"/></svg>
                  </div>
                  <h2 className="co-section__title">Pay with M-Pesa</h2>
                  <img src={mpesaLogo} alt="M-Pesa" className="co-mpesa-logo co-mpesa-logo--heading" />
                </div>

                <div className="co-payment-methods">
                  <label className={`co-pm ${paymentMethod === 'mpesa' ? 'co-pm--selected co-pm--selected-mpesa' : ''}`}>
                    <input type="radio" name="payment" checked={paymentMethod === 'mpesa'} onChange={() => handlePaymentMethodChange('mpesa')} />
                    <div className="co-pm__icon co-pm__icon--mpesa"><MpesaIcon /></div>
                    <div className="co-pm__text">
                      <strong>M-Pesa</strong>
                      <span>{mpesaFlow === 'paybill' ? 'Choose M-Pesa prompt or pay via paybill number' : 'Choose M-Pesa prompt or pay via paybill number'}</span>
                    </div>
                    <div className="co-pm__radio" />
                  </label>

                  {/* Checkout supports M-Pesa STK and Paybill only. */}
                </div>

                {paymentMethod === 'mpesa' && (
                  <div className="co-mpesa-flow">
                    <div className="co-mpesa-flow__label">Choose how to pay</div>
                    <div className="co-mpesa-opts">
                    <label className={`co-mpesa-opt ${mpesaFlow === 'stk' ? 'co-mpesa-opt--active' : ''}`}>
                      <input type="radio" name="mpesa-flow" checked={mpesaFlow === 'stk'} onChange={() => setMpesaFlow('stk')} />
                      <div>
                        <strong>M-Pesa prompt</strong>
                        <p>Send a payment prompt to your phone</p>
                      </div>
                    </label>
                    <label className={`co-mpesa-opt ${mpesaFlow === 'paybill' ? 'co-mpesa-opt--active' : ''}`}>
                      <input type="radio" name="mpesa-flow" checked={mpesaFlow === 'paybill'} onChange={() => setMpesaFlow('paybill')} />
                      <div>
                        <strong>Paybill Number</strong>
                        <p>Pay manually and submit code</p>
                      </div>
                    </label>
                  </div>
                  </div>
                )}

                {paymentMethod === 'mpesa' && mpesaFlow === 'stk' && (
                  <div className="co-field co-payment-extra">
                    <label htmlFor="field-checkoutpage-1330-57168" className="co-field__label">M-Pesa Number *</label>
                    <input id="field-checkoutpage-1330-57168" className="co-field__input" type="tel" placeholder="e.g. 0712345678 or +254712345678" value={mpesaPhone} onChange={(e) => setMpesaPhone(e.target.value)} />
                  </div>
                )}

                {paymentMethod === 'mpesa' && mpesaFlow === 'stk' && (
                  <div className={`co-paybill-box co-paybill-box--${selectedMethodTone}`} aria-live="polite">
                    <p className="co-paybill-box__label">M-Pesa prompt</p>
                    <div className="co-paybill-box__rows">
                      <div className="co-paybill-box__row"><span>Flow</span><strong>{paymentStatus === 'waiting' ? 'Waiting for confirmation on your phone' : paymentStatus === 'confirmed' ? 'Payment confirmed' : 'Send M-Pesa prompt to send a prompt'}</strong></div>
                      <div className="co-paybill-box__row"><span>Number</span><strong>{mpesaPhone || 'Enter M-Pesa number above'}</strong></div>
                      <div className="co-paybill-box__row"><span>Amount</span><strong>{fmt(total)}</strong></div>
                    </div>
                  </div>
                )}

                {paymentMethod === 'mpesa' && mpesaFlow === 'paybill' && (
                  <>
                    <div className={`co-paybill-box co-paybill-box--${selectedMethodTone}`} aria-live="polite">
                      <p className="co-paybill-box__label">M-Pesa Paybill</p>
                      <div className="co-paybill-box__rows">
                        <div className="co-paybill-box__row">
                          <span>Paybill Number</span>
                          <strong>
                            {draftOrder?.paybill_number || 'Not configured'}
                            {!!draftOrder?.paybill_number && (
                              <button
                                type="button"
                                className="co-copy-btn"
                                onClick={() => void handleCopyValue(draftOrder.paybill_number || '', 'paybill-number')}
                                aria-label="Copy M-Pesa paybill number"
                              >
                                {copiedField === 'paybill-number' ? <CheckIcon /> : <CopyIcon />}
                              </button>
                            )}
                          </strong>
                        </div>
                        <div className="co-paybill-box__row">
                          <span>{draftOrder?.paybill_account_label || 'Account Number'}</span>
                          <strong>
                            {draftOrder?.paybill_account_reference || 'Generating order reference…'}
                            {!!draftOrder?.paybill_account_reference && (
                              <button
                                type="button"
                                className="co-copy-btn"
                                onClick={() => void handleCopyValue(draftOrder.paybill_account_reference || '', 'paybill-account')}
                                aria-label="Copy M-Pesa account number"
                              >
                                {copiedField === 'paybill-account' ? <CheckIcon /> : <CopyIcon />}
                              </button>
                            )}
                          </strong>
                        </div>
                        <div className="co-paybill-box__row"><span>Amount</span><strong>{fmt(total)}</strong></div>
                      </div>
                      <p className="co-note" style={{ marginTop: '0.75rem' }}>
                        {draftOrder?.paybill_instructions || 'Pay using the details above. We confirm the payment automatically once it is reconciled.'}
                      </p>
                    </div>
                  </>
                )}

                {paymentMethod === 'card' && (
                  <div className={`co-paybill-box co-paybill-box--${selectedMethodTone}`} aria-live="polite">
                    <p className="co-paybill-box__label">Secure Card Checkout</p>
                    <div className="co-paybill-box__rows">
                      <div className="co-paybill-box__row"><span>Provider</span><strong>Flutterwave</strong></div>
                      <div className="co-paybill-box__row"><span>Supported cards</span><strong>Visa / Mastercard</strong></div>
                      <div className="co-paybill-box__row"><span>Next step</span><strong>You will be redirected to a secure card page</strong></div>
                    </div>
                  </div>
                )}

                {visiblePaymentNotice && <p className={`co-payment-notice co-payment-notice--${paymentNoticeTone}`}>{visiblePaymentNotice}</p>}
                {validationError && validationError !== visiblePaymentNotice && <p className="co-error">{validationError}</p>}

                <div className="co-actions">
                  <button onClick={() => setCurrentStep(1)} className="btn btn--outline" type="button" disabled={isPaymentLocked}>Back</button>
                  {paymentMethod === 'mpesa' && mpesaFlow === 'stk' && (
                    <button onClick={handleStkFromPaymentStep} className="btn btn--primary btn--lg" type="button" disabled={isSubmitting || isPaymentLocked || isPaymentRetryBlocked}>{isSubmitting ? 'Starting…' : 'Send M-Pesa prompt'}</button>
                  )}
                  {paymentMethod === 'mpesa' && mpesaFlow === 'paybill' && (
                    <button onClick={handlePaybillContinueToReview} className="btn btn--primary btn--lg" type="button" disabled={isSubmitting || isPaymentLocked || isPaymentRetryBlocked}>
                      {isSubmitting ? 'Checking…' : 'Continue to Review'}
                    </button>
                  )}
                  {paymentMethod === 'card' && (
                    <button onClick={handleCardContinueToConfirm} className="btn btn--primary btn--lg" type="button" disabled={isSubmitting || isPaymentLocked}>{isSubmitting ? 'Redirecting…' : 'Continue to Secure Card Payment'}</button>
                  )}
                </div>
              </div>
            )}

            {/* Step 3: Review */}
            {currentStep === 3 && (
              <div className="co-section">
                <div className="co-section__head">
                  <div className="co-section__icon">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" width="18" height="18"><path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>
                  </div>
                  <h2 className="co-section__title">Review Your Order</h2>
                </div>

                <div className="co-review-grid">
                  <div className="co-review-block">
                    <h3 className="co-review-block__title">
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" width="14" height="14"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>
                      Shipping Address
                    </h3>
                    <p className="co-review-block__text">
                      {firstName} {lastName}<br />
                      {street}<br />
                      {city}, {county}<br />
                      {country}
                    </p>
                    <p className="co-review-block__meta">
                      {deliveryMethodLabel} {delivery === 0 ? '· Free' : `· ${fmt(delivery)}`}
                    </p>
                  </div>

                  <div className="co-review-block">
                    <h3 className="co-review-block__title">
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" width="14" height="14"><rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20"/></svg>
                      Payment
                    </h3>
                    <p className="co-review-block__text">
                      {paymentMethod === 'mpesa' ? `M-Pesa ${mpesaFlow === 'paybill' ? 'Paybill' : 'prompt'}` : 'Credit/Debit Card'}
                    </p>
                    {paymentMethod === 'mpesa' && mpesaFlow === 'stk' && (
                      <p className="co-review-block__meta">
                        {mpesaPhone || 'No number provided'} · M-Pesa prompt
                      </p>
                    )}
                    {paymentMethod === 'mpesa' && mpesaFlow === 'paybill' && (
                      <p className="co-review-block__meta">
                        {draftOrder?.paybill_number || 'Paybill'} · {draftOrder?.paybill_account_reference || 'Reference pending'}
                      </p>
                    )}
                    {paymentMethod === 'card' && (
                      <p className="co-review-block__meta">
                        Secure hosted checkout via Flutterwave
                      </p>
                    )}
                  </div>
                </div>

                {(paymentMethod === 'mpesa' || paymentMethod === 'card') && (
                  <div className={`co-payment-status co-payment-status--${paymentStatus}`} aria-live="polite">
                    {paymentStatus === 'idle' && (
                      <><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" width="14" height="14"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg> Payment not started</>
                    )}
                    {paymentStatus === 'waiting' && (
                      <>
                        <span className="co-payment-status__spinner" />
                        {paymentStatusMessage}
                      </>
                    )}
                    {paymentStatus === 'confirmed' && (
                      <><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" width="14" height="14"><polyline points="20 6 9 17 4 12"/></svg> {paymentStatusMessage}</>
                    )}
                    {paymentStatus === 'failed' && (
                      <><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" width="14" height="14"><line x1="6" y1="6" x2="18" y2="18"/><line x1="18" y1="6" x2="6" y2="18"/></svg> {paymentStatusMessage}</>
                    )}
                    {paymentStatus === 'cancelled' && (
                      <><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" width="14" height="14"><path d="M6 6l12 12"/><path d="M18 6L6 18"/></svg> {paymentStatusMessage}</>
                    )}
                  </div>
                )}

                {visiblePaymentNotice && <p className={`co-payment-notice co-payment-notice--${paymentNoticeTone}`}>{visiblePaymentNotice}</p>}

                {paymentMethod === 'mpesa' && mpesaFlow === 'paybill' && (
                  <div className={`co-paybill-box co-paybill-box--${selectedMethodTone}`} aria-live="polite">
                    <p className="co-paybill-box__label">Paybill Confirmation</p>
                    <div className="co-paybill-box__rows">
                      <div className="co-paybill-box__row">
                        <span>Paybill Number</span>
                        <strong>
                          {draftOrder?.paybill_number || 'Not configured'}
                          {!!draftOrder?.paybill_number && (
                            <button
                              type="button"
                              className="co-copy-btn"
                              onClick={() => void handleCopyValue(draftOrder.paybill_number || '', 'paybill-number')}
                              aria-label="Copy M-Pesa paybill number"
                            >
                              {copiedField === 'paybill-number' ? <CheckIcon /> : <CopyIcon />}
                            </button>
                          )}
                        </strong>
                      </div>
                      <div className="co-paybill-box__row">
                        <span>{draftOrder?.paybill_account_label || 'Account Number'}</span>
                        <strong>
                          {draftOrder?.paybill_account_reference || 'Generating order reference…'}
                          {!!draftOrder?.paybill_account_reference && (
                            <button
                              type="button"
                              className="co-copy-btn"
                              onClick={() => void handleCopyValue(draftOrder.paybill_account_reference || '', 'paybill-account')}
                              aria-label="Copy M-Pesa account number"
                            >
                              {copiedField === 'paybill-account' ? <CheckIcon /> : <CopyIcon />}
                            </button>
                          )}
                        </strong>
                      </div>
                      <div className="co-paybill-box__row"><span>Status</span><strong>{paymentStatus === 'confirmed' ? 'Confirmed' : 'Awaiting reconciliation'}</strong></div>
                    </div>
                    <p className="co-note" style={{ marginTop: '0.75rem' }}>
                      Payment confirmation is handled automatically after the paybill transaction is reconciled.
                    </p>
                  </div>
                )}

                <div className="co-review-items">
                  <h3 className="co-review-items__title">Order Items</h3>
                  {checkoutItems.map((item) => (
                    <div key={`${item.id}-${item.prescriptionId ?? 'direct'}`} className="co-review-item">
                      <span className="co-review-item__name">{item.name} <em>×{item.quantity}</em></span>
                      <span className="co-review-item__price">{fmt(item.price * item.quantity)}</span>
                    </div>
                  ))}
                </div>

                {validationError && validationError !== visiblePaymentNotice && <p className="co-error">{validationError}</p>}

                <div className="co-actions">
                  {!isPaymentLocked && <button onClick={() => setCurrentStep(2)} className="btn btn--outline" type="button">Back</button>}
                  {paymentIntent && paymentStatus === 'waiting' && !isPaymentLocked && (
                    <button className="btn btn--outline" type="button" onClick={() => void handleCancelPayment()} disabled={isSubmitting}>
                      {isSubmitting ? 'Cancelling…' : 'Cancel Payment'}
                    </button>
                  )}
                  {paymentStatus === 'waiting' && !canManuallyConfirmPayment && !isPaymentLocked && (
                    <p className="co-actions__hint">
                      Manual confirmation appears in {formatRetryTime(manualConfirmRemainingSeconds)} if automatic confirmation has not arrived.
                    </p>
                  )}
                  {paymentStatus === 'waiting' && canManuallyConfirmPayment && !isPaymentLocked && (
                    <button className="btn btn--outline co-actions__confirm" type="button" onClick={() => void handleConfirmPaymentMade()} disabled={isSubmitting}>
                      {isSubmitting ? 'Checking…' : 'Confirm payment made'}
                    </button>
                  )}
                  {((paymentMethod === 'card') || (paymentMethod === 'mpesa' && mpesaFlow === 'stk')) && (paymentStatus === 'idle' || paymentStatus === 'failed') && !isPaymentLocked && (
                    <button className="btn btn--outline btn--lg" type="button" onClick={() => void handleInitiatePayment()} disabled={isSubmitting || (paymentMethod === 'mpesa' && isPaymentRetryBlocked)}>
                      {paymentMethod === 'card'
                        ? (isSubmitting ? 'Redirecting…' : 'Continue to Secure Card Payment')
                        : (isSubmitting ? 'Starting…' : 'Send M-Pesa prompt')}
                    </button>
                  )}
                  <button
                    className="btn btn--primary co-actions__place"
                    type="button"
                    onClick={() => void handlePlaceOrder()}
                    disabled={isSubmitting || checkoutItems.length === 0 || availabilityErrors.length > 0 || ((paymentMethod === 'mpesa' || paymentMethod === 'card') && paymentStatus !== 'confirmed')}
                  >
                    {isSubmitting ? 'Processing…' : 'Complete & Place Order'}
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" width="16" height="16"><path d="M5 12h14M12 5l7 7-7 7"/></svg>
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* ── Summary sidebar ── */}
          <aside className="co-summary">
            <h2 className="co-summary__title">Order Summary</h2>

            <div className="co-summary__items">
              {checkoutItems.map((item) => (
                <div key={`${item.id}-${item.prescriptionId ?? 'direct'}`} className="co-summary__item">
                  <span className="co-summary__item-name">{item.name} <em>×{item.quantity}</em></span>
                  <span className="co-summary__item-price">{fmt(item.price * item.quantity)}</span>
                </div>
              ))}
            </div>

            <div className="co-summary__rows">
              <div className="co-summary__row">
                <span>Subtotal ({itemCount} item{itemCount !== 1 ? 's' : ''})</span>
                <span>{fmt(subtotal)}</span>
              </div>
              <div className="co-summary__row">
                <span>{deliveryMethodLabel}</span>
                <span className={delivery === 0 ? 'co-summary__free' : ''}>{delivery === 0 ? 'Free' : fmt(delivery)}</span>
              </div>
              <div className="co-summary__row co-summary__row--total">
                <span>Total</span>
                <span>{fmt(total)}</span>
              </div>
            </div>
            {availabilityErrors.length > 0 && <p className="co-error">{availabilityErrors[0]}</p>}

            <p className="co-summary__note">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" width="12" height="12"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>
              Secure checkout · SSL encrypted
            </p>
          </aside>

        </div>
      </div>
    </div>
  )
}

export default CheckoutPage
