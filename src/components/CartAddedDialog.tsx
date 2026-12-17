import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link, useLocation } from 'react-router-dom'
import type { CartItem } from '../data/cart'
import { CART_ITEM_ADDED_EVENT } from '../services/cartService'
import Dialog from './Dialog/Dialog'
import ImageWithFallback from './ImageWithFallback/ImageWithFallback'
import '../styles/components/CartAddedDialog.css'

export default function CartAddedDialog() {
  const [item, setItem] = useState<CartItem | null>(null)
  const location = useLocation()
  useEffect(() => {
    const receive = (event: Event) => setItem((event as CustomEvent<CartItem>).detail)
    window.addEventListener(CART_ITEM_ADDED_EVENT, receive)
    return () => window.removeEventListener(CART_ITEM_ADDED_EVENT, receive)
  }, [])
  useEffect(() => setItem(null), [location.key])
  if (!item) return null

  const cartUrl = item.prescriptionId ? `/cart?prescription=${encodeURIComponent(item.prescriptionId)}` : '/cart'

  return createPortal(<div className="cart-added-overlay" onClick={event => { if (event.target === event.currentTarget) setItem(null) }}>
    <Dialog className="cart-added" onClose={() => setItem(null)} role="dialog" aria-modal="true" aria-labelledby="cart-added-title" aria-describedby="cart-added-description">
      <button className="cart-added__close" type="button" onClick={() => setItem(null)} aria-label="Close cart confirmation">
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="m6 6 12 12M6 18 18 6" /></svg>
      </button>
      <div className="cart-added__heading">
        <span className="cart-added__success" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m6 12 4 4 8-8" /></svg>
        </span>
        <div><h2 id="cart-added-title">Added to your cart</h2><p id="cart-added-description">Review your items before checkout.</p></div>
      </div>
      <div className="cart-added__product">
        <div className="cart-added__image"><ImageWithFallback key={item.image} src={item.image} alt={item.name} /></div>
        <div className="cart-added__details">
          <h3>{item.name}</h3>
          <div className="cart-added__meta">
            <span className="cart-added__quantity" aria-label={`Quantity added: ${item.quantity}`}>Qty {item.quantity}</span>
            <strong>KSh {(item.price * item.quantity).toLocaleString('en-KE', { maximumFractionDigits: 2 })}</strong>
          </div>
        </div>
      </div>
      <div className="cart-added__actions">
        <Link className="cart-added__cart" to={cartUrl} onClick={() => setItem(null)}>
          View cart
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14m-6-6 6 6-6 6" /></svg>
        </Link>
        <button type="button" className="cart-added__continue" onClick={() => setItem(null)}>Continue shopping</button>
      </div>
    </Dialog>
  </div>, document.body)
}
