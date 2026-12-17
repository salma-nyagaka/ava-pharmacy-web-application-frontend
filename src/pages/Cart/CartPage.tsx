import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import ImageWithFallback from '../../components/ImageWithFallback/ImageWithFallback'
import { useAuth } from '../../context/AuthContext'
import { useSiteSettings } from '../../context/SiteSettingsContext'
import { CartItem } from '../../data/cart'
import { PrescriptionRecord } from '../../data/prescriptions'
import { cartService } from '../../services/cartService'
import { cartItemKey, createCartQuantityUpdater } from '../../services/cartQuantityUpdater'
import { prescriptionService } from '../../services/prescriptionService'
import '../../styles/pages/CartPage.css'

function CartPage() {
  const { isLoggedIn } = useAuth()
  const { settings } = useSiteSettings()
  const [searchParams] = useSearchParams()
  const focusedPrescriptionId = searchParams.get('prescription')?.trim() || ''
  const [mergeWarning] = useState(() => sessionStorage.getItem('ava_cart_merge_warning') || '')
  const [cartItems, setCartItems] = useState<CartItem[]>([])
  const [quantitiesPending, setQuantitiesPending] = useState(false)
  const [cartLoading, setCartLoading] = useState(true)
  const [cartError, setCartError] = useState('')
  const [itemErrors, setItemErrors] = useState<Record<string, string>>({})
  const itemKey = cartItemKey
  const clearItemError = (item: CartItem) => setItemErrors(current => {
    const next = { ...current }; delete next[itemKey(item)]; return next
  })
  const showItemError = (item: CartItem, error: unknown) => setItemErrors(current => ({
    ...current, [itemKey(item)]: error instanceof Error ? error.message : 'Unable to update this product. Please try again.',
  }))
  const showCartError = (error: unknown) => setCartError(error instanceof Error ? error.message : 'Unable to update cart. Please try again.')
  const [quantityUpdater] = useState(() => createCartQuantityUpdater({
    update: (item, quantity) => cartService.updateQuantity(item.serverItemId ?? item.id, quantity, item.prescriptionId),
    onChange: (items, pending) => { setCartItems(items); setQuantitiesPending(pending) },
    onError: showItemError,
  }))
  const [movedId, setMovedId] = useState<number | null>(null)
  const [prescriptions, setPrescriptions] = useState<PrescriptionRecord[]>([])
  const [addingPrescriptionItemId, setAddingPrescriptionItemId] = useState<number | null>(null)
  const [prescriptionCartMessage, setPrescriptionCartMessage] = useState('')

  useEffect(() => {
    let active = true
    let requestId = 0
    const refresh = () => {
      if (quantityUpdater.isPending) return
      const currentRequest = ++requestId
      const revision = quantityUpdater.revision
      void cartService.list().then(response => {
        if (!active || currentRequest !== requestId) return
        quantityUpdater.replaceItems(response.data, revision)
        setCartError('')
      }).catch(error => { if (active && currentRequest === requestId) showCartError(error) })
        .finally(() => { if (active) setCartLoading(false) })
    }
    refresh()
    const unsubscribe = cartService.subscribe(refresh)
    return () => { active = false; unsubscribe() }
  }, [quantityUpdater])

  useEffect(() => {
    if (!isLoggedIn) {
      setPrescriptions([])
      return
    }
    void prescriptionService.list({ scope: 'patient' }).then((response) => {
      setPrescriptions(response.data)
    }).catch(() => setPrescriptions([]))
  }, [isLoggedIn])

  const visibleCartItems = useMemo(
    () => focusedPrescriptionId
      ? cartItems.filter((item) => item.prescriptionId === focusedPrescriptionId)
      : cartItems,
    [cartItems, focusedPrescriptionId],
  )
  const focusedPrescription = useMemo(
    () => focusedPrescriptionId
      ? prescriptions.find((rx) => rx.id === focusedPrescriptionId)
      : null,
    [focusedPrescriptionId, prescriptions],
  )
  const subtotal = useMemo(() => visibleCartItems.reduce((s, i) => s + i.price * i.quantity, 0), [visibleCartItems])
  const delivery = subtotal >= settings.freeDeliveryThreshold || visibleCartItems.length === 0 ? 0 : settings.baseDeliveryFee
  const total = subtotal + delivery
  const deliveryProgress = settings.freeDeliveryThreshold > 0
    ? Math.min(100, (subtotal / settings.freeDeliveryThreshold) * 100)
    : 100
  const amountToFree = Math.max(0, settings.freeDeliveryThreshold - subtotal)
  const itemCount = visibleCartItems.reduce((s, i) => s + i.quantity, 0)
  const prescriptionItemCount = cartItems.filter((item) => !!item.prescriptionId).length
  const hasHiddenCartItems = focusedPrescriptionId ? cartItems.length !== visibleCartItems.length : false
  const approvedPrescriptionItems = useMemo(() => {
    const cartKeys = new Set(cartItems.map((item) => `${item.prescriptionId || ''}:${item.prescriptionItemId || ''}:${item.variantId || item.productId || item.id}`))
    return prescriptions
      .filter((rx) => !focusedPrescriptionId || rx.id === focusedPrescriptionId)
      .filter((rx) => rx.status === 'Approved')
      .flatMap((rx) => rx.items
        .filter((item) => !item.isPaidFor && item.backendId && (item.variantId || item.productId))
        .filter((item) => !cartKeys.has(`${rx.id}:${item.backendId || ''}:${item.variantId || item.productId}`))
        .map((item) => ({ rx, item })))
  }, [cartItems, focusedPrescriptionId, prescriptions])

  const fmt = (n: number) => `KSh ${n.toLocaleString()}`

  const changeQty = (item: CartItem, delta: number) => {
    clearItemError(item)
    quantityUpdater.change(item, delta)
  }

  const removeItem = (item: CartItem) =>
    void cartService.remove(item.serverItemId ?? item.id, item.prescriptionId).then((r) => { quantityUpdater.replaceItems(r.data); clearItemError(item) }).catch(error => showItemError(item, error))

  const moveToWishlist = (item: CartItem) => {
    void cartService.moveToWishlist(item).then((r) => { quantityUpdater.replaceItems(r.data); clearItemError(item); setMovedId(item.id) }).catch(error => showItemError(item, error))
    window.setTimeout(() => setMovedId(null), 1500)
  }

  const addPrescriptionItem = async (rx: PrescriptionRecord, itemId: number, quantity: number) => {
    if (!rx.backendId) return
    setAddingPrescriptionItemId(itemId)
    setPrescriptionCartMessage('')
    try {
      await prescriptionService.addApprovedItemToCart(rx.id, itemId, quantity)
      const cart = await cartService.list()
      quantityUpdater.replaceItems(cart.data)
      setPrescriptionCartMessage('Prescription item added to cart.')
    } catch (error) {
      setPrescriptionCartMessage(error instanceof Error ? error.message : 'Unable to add prescription item to cart.')
    } finally {
      setAddingPrescriptionItemId(null)
      window.setTimeout(() => setPrescriptionCartMessage(''), 3500)
    }
  }

  return (
    <div className={`cart-page${focusedPrescriptionId ? ' cart-page--prescription' : ''}`}>
      <div className="container">
        {cartError && <p role="alert">{cartError}</p>}
        {mergeWarning && <p role="alert">{mergeWarning}</p>}

        <nav className="cart-breadcrumbs">
          <Link to="/">Home</Link>
          <span>/</span>
          <span>Cart</span>
        </nav>

        <div className="cart-header">
          <h1 className="cart-header__title">
            {focusedPrescriptionId ? 'Prescription Cart' : 'Shopping Cart'}
            {itemCount > 0 && <span className="cart-header__count">{itemCount} item{itemCount !== 1 ? 's' : ''}</span>}
          </h1>
          {visibleCartItems.length > 0 && (
            <Link to="/products" className="cart-header__continue">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" width="15" height="15"><path d="M19 12H5M12 5l-7 7 7 7"/></svg>
              Continue shopping
            </Link>
          )}
        </div>

        {focusedPrescriptionId && (
          <div className="cart-rx-banner">
            <div className="cart-rx-banner__icon">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
                <path d="M14 2v6h6"/>
              </svg>
            </div>
            <div>
              <p className="cart-rx-banner__title">Prescription {focusedPrescriptionId}</p>
              <p className="cart-rx-banner__text">
                Approved items{focusedPrescription ? ` for ${focusedPrescription.patient}` : ''}. Add them below to continue.
              </p>
            </div>
          </div>
        )}

        {cartLoading ? <p role="status">Loading your cart…</p> : visibleCartItems.length === 0 && approvedPrescriptionItems.length === 0 ? (
          <div className="cart-empty">
            <div className="cart-empty__icon">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
                <circle cx="9" cy="21" r="1"/><circle cx="20" cy="21" r="1"/>
                <path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6"/>
              </svg>
            </div>
            <h2 className="cart-empty__title">Your cart is empty</h2>
            <p className="cart-empty__sub">Browse our products or upload a prescription to add items.</p>
            <div className="cart-empty__actions">
              <Link to="/products" className="btn btn--primary">Browse Products</Link>
              <Link to="/prescriptions" className="btn btn--outline">Upload Prescription</Link>
            </div>
          </div>
        ) : (
          <div className="cart-layout">
            <div className="cart-items">
              {approvedPrescriptionItems.length > 0 && (
                <div className="cart-prescribed">
                  <div className="cart-prescribed__head">
                    <div>
                      <p className="cart-prescribed__eyebrow">Approved prescriptions</p>
                      <h2>Ready to add</h2>
                    </div>
                    <span>{approvedPrescriptionItems.length} item{approvedPrescriptionItems.length === 1 ? '' : 's'}</span>
                  </div>
                  {prescriptionCartMessage && <p className="cart-prescribed__message">{prescriptionCartMessage}</p>}
                  <ul className="cart-prescribed__list">
                    {approvedPrescriptionItems.map(({ rx, item }) => (
                      <li key={`${rx.id}-${item.backendId}`} className="cart-prescribed__item">
                        <div>
                          <p className="cart-prescribed__name">{item.productName || item.name}</p>
                          <p className="cart-prescribed__meta">
                            {!focusedPrescriptionId ? `${rx.id} · ` : ''}
                            {item.variantName && item.variantName.trim().toLowerCase() !== (item.productName || item.name).trim().toLowerCase() ? `${item.variantName} · ` : ''}
                            {item.variantSku ? ` · SKU ${item.variantSku}` : ''}
                            {` · Qty ${item.qty}`}
                          </p>
                        </div>
                        <button
                          className="btn btn--primary btn--sm"
                          type="button"
                          disabled={!rx.backendId || addingPrescriptionItemId === item.backendId}
                          onClick={() => item.backendId && void addPrescriptionItem(rx, item.backendId, item.qty)}
                        >
                          {addingPrescriptionItemId === item.backendId ? 'Adding...' : 'Add to cart'}
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {!focusedPrescriptionId && prescriptionItemCount > 0 && (
                <div className="cart-rx-banner">
                  <div className="cart-rx-banner__icon">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <path d="M12 2v20M7 7h6a4 4 0 0 1 0 8H7l10 7" />
                    </svg>
                  </div>
                  <div>
                    <p className="cart-rx-banner__title">Prescription-linked items in cart</p>
                    <p className="cart-rx-banner__text">
                      These items were added from an approved prescription and stay tied to the prescription reference shown on each line item.
                    </p>
                  </div>
                </div>
              )}
              {visibleCartItems.length > 0 && (
                <div className="cart-items__head">
                  <span>Product</span>
                  <span>Qty</span>
                  <span>Total</span>
                </div>
              )}

              {visibleCartItems.map((item) => (
                <div key={`${item.serverItemId ?? item.id}-${item.prescriptionId ?? 'direct'}`} className="cart-item">
                  <Link to={`/product/${item.id}`} className="cart-item__img-wrap">
                    <ImageWithFallback src={item.image} alt={item.name} className="cart-item__image" />
                  </Link>

                  <div className="cart-item__details">
                    <Link to={`/product/${item.id}`} className="cart-item__name">{item.name}</Link>
                    <p className="cart-item__brand">{item.brand}</p>
                    <p className="cart-item__unit-price">{fmt(item.price)} / unit</p>
                    {item.stockSource && (
                      <span className={`cart-item__stock cart-item__stock--${item.stockSource}`}>
                        {item.stockSource === 'branch' ? 'Branch stock' : 'Central warehouse'}
                      </span>
                    )}
                    {item.prescriptionId && (
                      <span className="cart-item__rx">Rx #{item.prescriptionId}</span>
                    )}
                    {itemErrors[itemKey(item)] && <p id={`cart-item-error-${itemKey(item)}`} className="cart-item__error" role="alert">{itemErrors[itemKey(item)]}</p>}
                  </div>

                  <div className="cart-item__qty" aria-describedby={itemErrors[itemKey(item)] ? `cart-item-error-${itemKey(item)}` : undefined}>
                    <button type="button" className="cart-item__qty-btn" onClick={() => changeQty(item, -1)} disabled={item.quantity <= 1} aria-label="Decrease">
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" width="13" height="13"><line x1="5" y1="12" x2="19" y2="12"/></svg>
                    </button>
                    <span className="cart-item__qty-val" aria-live="polite" aria-atomic="true">{item.quantity}</span>
                    <button type="button" className="cart-item__qty-btn" onClick={() => changeQty(item, 1)} aria-label="Increase">
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" width="13" height="13"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
                    </button>
                  </div>

                  <div className="cart-item__right">
                    <span className="cart-item__total">{fmt(item.price * item.quantity)}</span>
                    <div className="cart-item__action-row">
                      <button
                        className={`cart-item__move ${movedId === item.id ? 'cart-item__move--done' : ''}`}
                        type="button"
                        onClick={() => moveToWishlist(item)}
                        disabled={quantityUpdater.isUpdating(item)}
                        aria-label={movedId === item.id ? 'Moved to favourites' : 'Move to favourites'}
                        title={movedId === item.id ? 'Moved to favourites' : 'Move to favourites'}
                      >
                        <svg viewBox="0 0 24 24" fill={movedId === item.id ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" width="15" height="15" aria-hidden="true">
                          <path d="M20.84 4.61c-1.54-1.67-4.06-1.82-5.77-.35L12 7.06l-3.07-2.8c-1.71-1.47-4.23-1.32-5.77.35-1.72 1.86-1.61 4.79.24 6.65l8.6 8.6 8.6-8.6c1.85-1.86 1.96-4.79.24-6.65z" />
                        </svg>
                      </button>
                      <button className="cart-item__remove" type="button" onClick={() => removeItem(item)} disabled={quantityUpdater.isUpdating(item)} aria-label="Remove">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" width="15" height="15">
                          <polyline points="3 6 5 6 21 6"/>
                          <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/>
                          <path d="M10 11v6M14 11v6M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/>
                        </svg>
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            <div className="cart-summary">
              <h2 className="cart-summary__title">Order Summary</h2>

              {visibleCartItems.length > 0 && <div className="cart-delivery-bar">
                {amountToFree > 0 ? (
                  <>
                    <p className="cart-delivery-bar__label">Add <strong>{fmt(amountToFree)}</strong> more for free delivery</p>
                    <div className="cart-delivery-bar__track">
                      <div className="cart-delivery-bar__fill" style={{ width: `${deliveryProgress}%` }} />
                    </div>
                  </>
                ) : (
                  <p className="cart-delivery-bar__free">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" width="14" height="14"><polyline points="20 6 9 17 4 12"/></svg>
                    Free delivery applied!
                  </p>
                )}
              </div>}

              {visibleCartItems.length === 0 && <p className="cart-summary__empty">Add your approved items to see prices, delivery, and your order total.</p>}
              {visibleCartItems.length > 0 && <div className="cart-summary__rows">
                <div className="cart-summary__row">
                  <span>Subtotal ({itemCount} item{itemCount !== 1 ? 's' : ''})</span>
                  <span>{fmt(subtotal)}</span>
                </div>
                <div className="cart-summary__row">
                  <span>Delivery</span>
                  <span className={delivery === 0 ? 'cart-summary__free' : ''}>{delivery === 0 ? 'Free' : fmt(delivery)}</span>
                </div>
                <div className="cart-summary__row cart-summary__row--total">
                  <span>Total</span>
                  <span>{fmt(total)}</span>
                </div>
              </div>}

              {quantitiesPending ? (
                <button className="btn btn--primary btn--lg cart-summary__cta" type="button" disabled aria-live="polite">Updating cart…</button>
              ) : isLoggedIn && visibleCartItems.length > 0 ? (
                <Link
                  to={focusedPrescriptionId ? `/checkout?prescription=${encodeURIComponent(focusedPrescriptionId)}` : '/checkout'}
                  className="btn btn--primary btn--lg cart-summary__cta"
                >
                  {hasHiddenCartItems ? 'Checkout this prescription only' : 'Proceed to Checkout'}
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" width="16" height="16"><path d="M5 12h14M12 5l7 7-7 7"/></svg>
                </Link>
              ) : isLoggedIn ? (
                <button className="btn btn--primary btn--lg cart-summary__cta" type="button" disabled>
                  Add an item to continue
                </button>
              ) : (
                <div className="cart-auth-gate">
                  <p className="cart-auth-gate__title">Sign in to continue to checkout</p>
                  <p className="cart-auth-gate__text">Use your AVA Health account or create one to continue with delivery and payment.</p>
                  <div className="cart-auth-gate__actions">
                    <Link to="/login?redirect=%2Fcheckout" className="btn btn--primary btn--lg cart-summary__cta">
                      Sign In
                    </Link>
                    <Link to="/register?redirect=%2Fcheckout" className="btn btn--outline btn--lg">
                      Create Account
                    </Link>
                  </div>
                </div>
              )}
              {isLoggedIn && visibleCartItems.length > 0 && hasHiddenCartItems && (
                  <p className="cart-summary__note cart-summary__note--rx">
                    Only {focusedPrescriptionId} will be included. Other cart items stay in your cart.
                  </p>
              )}

              <p className="cart-summary__note">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" width="12" height="12"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>
                Stock and prices are checked again at checkout
              </p>
              {!focusedPrescriptionId && <p className="cart-summary__note cart-summary__note--rx">
                Need a prescription medicine? Upload your prescription first, then continue once it has been approved.
              </p>}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

export default CartPage
