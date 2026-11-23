import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { useLocation, useNavigate } from 'react-router-dom'
import type { CartItem } from '../data/cart'
import { CART_ITEM_ADDED_EVENT } from '../services/cartService'
import Dialog from './Dialog/Dialog'
import ImageWithFallback from './ImageWithFallback/ImageWithFallback'
import '../styles/components/CartAddedDialog.css'

export default function CartAddedDialog() {
  const [item, setItem] = useState<CartItem | null>(null)
  const navigate = useNavigate(); const location = useLocation()
  useEffect(() => {
    const receive = (event: Event) => setItem((event as CustomEvent<CartItem>).detail)
    window.addEventListener(CART_ITEM_ADDED_EVENT, receive)
    return () => window.removeEventListener(CART_ITEM_ADDED_EVENT, receive)
  }, [])
  useEffect(() => setItem(null), [location.key])
  if (!item) return null
  return createPortal(<div className="cart-added-overlay" onClick={event => { if (event.target === event.currentTarget) setItem(null) }}>
    <Dialog className="cart-added" onClose={() => setItem(null)} role="dialog" aria-modal="true" aria-labelledby="cart-added-title">
      <button className="cart-added__close" type="button" onClick={() => setItem(null)} aria-label="Close cart confirmation">×</button>
      <div className="cart-added__heading"><span aria-hidden="true">✓</span><div><h2 id="cart-added-title">Added to your cart!</h2><p>Your item is ready for checkout.</p></div></div>
      <div className="cart-added__product"><ImageWithFallback key={item.image} src={item.image} alt={item.name}/><div><h3>{item.name}</h3><p>Quantity added: {item.quantity}</p><strong>KSh {(item.price * item.quantity).toLocaleString('en-KE', { maximumFractionDigits: 2 })}</strong></div></div>
      <div className="cart-added__actions"><button type="button" className="cart-added__checkout" onClick={() => { setItem(null); navigate(item.prescriptionId ? `/checkout?prescription=${encodeURIComponent(item.prescriptionId)}` : '/checkout') }}>Go to checkout</button><button type="button" className="cart-added__continue" onClick={() => setItem(null)}>Continue shopping</button></div>
    </Dialog>
  </div>, document.body)
}
