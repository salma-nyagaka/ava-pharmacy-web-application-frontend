import { orderPaymentReference } from '../../utils/orderPaymentReference'
import { useEffect, useRef, useState } from 'react'
import { useParams, Link, useNavigate } from 'react-router-dom'
import { cancelOrder, fetchOrder, type Order } from '../../services/orderService'
import { apiClient, resolveMediaUrl } from '../../lib/apiClient'
import { cartService } from '../../services/cartService'
import { STATUS_CFG, isPlacedApiOrder, mapApiOrder } from '../../data/ordersData'
import { formatPaymentMethod, formatStatus } from '../../utils/formatStatus'
import Dialog from '../../components/Dialog/Dialog'
import ImageWithFallback from '../../components/ImageWithFallback/ImageWithFallback'
import '../../styles/pages/CustomerOrderDetails.css'

const money = (value: string | number) => `KSh ${Number(value).toLocaleString('en-KE', { minimumFractionDigits: 2 })}`
const date = (value: string) => new Date(value).toLocaleString('en-KE', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
const stages = ['Order received', 'Payment confirmed', 'Preparing order', 'On the way', 'Delivered']
const eventLabels: Record<string, string> = { order_created: 'Order received', checkout_finalized: 'Order placed', payment_succeeded: 'Payment confirmed', status_paid: 'Payment confirmed', status_processing: 'Your order is being prepared', status_shipped: 'Your order was dispatched', status_delivered: 'Your order was delivered', order_cancelled: 'Order cancelled', status_cancelled: 'Order cancelled', refunded: 'Refund recorded by an administrator' }

export default function OrderDetailPage() {
  const { id } = useParams<{ id: string }>(); const navigate = useNavigate()
  const [order, setOrder] = useState<Order | null>(null)
  const [loading, setLoading] = useState(true); const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState(''); const [refreshError, setRefreshError] = useState('')
  const [actionError, setActionError] = useState(''); const [lastUpdated, setLastUpdated] = useState<Date | null>(null)
  const [confirmCancel, setConfirmCancel] = useState(false); const [cancelling, setCancelling] = useState(false)
  const [downloading, setDownloading] = useState(false); const [reordering, setReordering] = useState(false)
  const [copied, setCopied] = useState(false); const [attempt, setAttempt] = useState(0)
  const refreshingRef = useRef(false); const mutationRef = useRef(false)
  useEffect(() => {
    let active = true; let inFlight = false
    setLoading(true); setOrder(null); setError(''); setActionError(''); setConfirmCancel(false)
    const load = async (initial = false) => {
      if (inFlight || mutationRef.current) return
      if (!Number.isInteger(Number(id)) || Number(id) <= 0) { setError('Order not found.'); setLoading(false); return }
      inFlight = true
      try {
        const latest = await fetchOrder(Number(id))
        if (!active) return
        if (!isPlacedApiOrder(latest)) { setError('Order not found.'); setOrder(null); return }
        setOrder(latest); setError(''); setRefreshError(''); setLastUpdated(new Date())
      } catch { if (active) { if (initial) setError('We could not load this order. Please try again.'); else setRefreshError('Updates are temporarily delayed. We’ll retry automatically.') } }
      finally { inFlight = false; if (active) setLoading(false) }
    }
    void load(true)
    const onVisible = () => { if (document.visibilityState === 'visible') void load() }
    const timer = window.setInterval(onVisible, 15000)
    window.addEventListener('focus', onVisible); window.addEventListener('online', onVisible)
    document.addEventListener('visibilitychange', onVisible)
    return () => { active = false; window.clearInterval(timer); window.removeEventListener('focus', onVisible); window.removeEventListener('online', onVisible); document.removeEventListener('visibilitychange', onVisible) }
  }, [id, attempt])
  async function refresh() {
    if (!order || refreshingRef.current || mutationRef.current) return
    refreshingRef.current = true; setRefreshing(true)
    try { setOrder(await fetchOrder(order.id)); setLastUpdated(new Date()); setRefreshError('') }
    catch { setRefreshError('Unable to refresh right now. We’ll retry automatically.') }
    finally { refreshingRef.current = false; setRefreshing(false) }
  }
  async function download() {
    if (!order || downloading) return
    setDownloading(true); setActionError('')
    try { const response = await apiClient.get(`/orders/${order.id}/invoice/`, { responseType: 'blob' }); const url = URL.createObjectURL(response.data); const a = document.createElement('a'); a.href = url; a.download = `invoice-${order.order_number}.pdf`; a.click(); window.setTimeout(() => URL.revokeObjectURL(url), 1000) }
    catch { setActionError('Unable to download your invoice. Please try again.') }
    finally { setDownloading(false) }
  }
  async function cancel() {
    if (!order || cancelling) return
    mutationRef.current = true; setCancelling(true); setActionError('')
    try { await cancelOrder(order.id); setOrder(await fetchOrder(order.id)); setConfirmCancel(false); setLastUpdated(new Date()) }
    catch { setActionError('Unable to cancel this order. Its status may have changed. Refresh and try again.') }
    finally { mutationRef.current = false; setCancelling(false) }
  }
  async function reorder() {
    if (!order || reordering) return
    setReordering(true); setActionError('')
    try {
      if (order.items.some(item => !item.product_id || !item.variant?.id)) throw new Error('Some items are no longer available to reorder. Browse the catalogue for alternatives.')
      for (const item of order.items) await cartService.add({ id: item.variant!.id, variantId: item.variant!.id, productId: item.product_id!, name: item.product_name, brand: '', price: Number(item.unit_price), image: item.variant?.image ?? undefined }, item.quantity)
      navigate('/cart')
    } catch (e) { setActionError(e instanceof Error ? e.message : 'Unable to reorder these items.') }
    finally { setReordering(false) }
  }
  async function copy() {
    if (!order) return
    try { await navigator.clipboard.writeText(order.order_number); setCopied(true); window.setTimeout(() => setCopied(false), 2000) }
    catch { setActionError('Unable to copy the order number. You can select and copy it manually.') }
  }
  if (loading) return <div className="corder corder-empty" role="status"><h1>Loading your order…</h1><p>Fetching the latest delivery and payment details.</p></div>
  if (!order) return <div className="corder corder-empty"><h1>Unable to display this order</h1><p role="alert">{error || 'Order not found.'}</p><button onClick={() => setAttempt(value => value + 1)} className="corder-btn">Try again</button><Link to="/account/orders">Back to my orders</Link></div>
  const mapped = mapApiOrder(order); const cfg = STATUS_CFG[mapped.status]
  const terminal = ['cancelled', 'refunded'].includes(order.status)
  const step = cfg.step
  const { receipt, trackingId } = orderPaymentReference(order)
  const guidance: Record<string, string> = { Pending: 'We’ve received your order. Payment confirmation is needed before preparation begins.', Confirmed: 'Your payment is confirmed. The pharmacy will prepare your items next.', Processing: 'The pharmacy is checking and preparing your items for dispatch.', 'In Transit': 'Your order has been dispatched and is on its way to you.', Delivered: 'Your order has been delivered. Thank you for shopping with AVA Pharmacy.', Cancelled: 'This order has been cancelled and will not be dispatched.', Refunded: 'An administrator has recorded a refund for this order.' }
  const events = (order.events ?? []).filter(event => eventLabels[event.event_type]).sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))
  const name = `${order.shipping_first_name} ${order.shipping_last_name}`.trim()
  return <div className="corder">
    <nav className="corder-breadcrumb" aria-label="Breadcrumb"><Link to="/account">Account</Link><span>/</span><Link to="/account/orders">My orders</Link><span>/</span><span>{order.order_number}</span></nav>
    <header className="corder-header"><div><p className="corder-eyebrow">ORDER DETAILS</p><h1>{order.order_number}<button onClick={() => void copy()} aria-label="Copy order number" className="corder-copy">{copied ? 'Copied' : 'Copy'}</button></h1><p>Placed {date(order.placed_at || order.created_at)}</p></div><button className="corder-btn" onClick={() => void download()} disabled={downloading}>{downloading ? 'Downloading…' : 'Download invoice (PDF)'}</button></header>
    {(actionError || error) && <p role="alert" className="corder-alert">{actionError || error}</p>}
    <section className="corder-progress corder-card" aria-labelledby="corder-progress-title">
      <div className="corder-section-head"><div><span className="corder-badge" style={{ color: cfg.color, background: cfg.bg }}>{mapped.status}</span><h2 id="corder-progress-title">{cfg.desc}</h2><p>{guidance[mapped.status]}</p></div><button className="corder-btn corder-btn--small" onClick={() => void refresh()} disabled={refreshing || cancelling}>{refreshing ? 'Refreshing…' : 'Refresh status'}</button></div>
      {!terminal && <ol className="corder-steps" aria-label="Order progress">{stages.map((label, index) => <li key={label} className={`${index < step || order.status === 'delivered' ? 'is-done' : ''} ${index === step ? 'is-current' : ''}`} aria-current={index === step ? 'step' : undefined}><span aria-hidden="true">{index < step || order.status === 'delivered' ? '✓' : index + 1}</span><strong>{label}</strong></li>)}</ol>}
      <p className="corder-live" role="status">{refreshError || `Updates automatically every 15 seconds${lastUpdated ? `. Last checked ${lastUpdated.toLocaleTimeString('en-KE', { hour: '2-digit', minute: '2-digit' })}` : ''}.`}</p>
    </section>
    <div className="corder-grid"><div className="corder-main">
      <section className="corder-card"><div className="corder-section-head"><h2>Items ordered</h2><span>{order.items.reduce((sum, item) => sum + item.quantity, 0)} units</span></div>
        <ul className="corder-items">{order.items.map(item => <li key={item.id}><ImageWithFallback src={resolveMediaUrl(item.variant?.image) ?? undefined} alt={item.product_name}/><div><h3>{item.product_name}</h3><p>{money(item.unit_price)} each · Qty {item.quantity}</p>{item.product_id && <Link to={`/product/${item.product_id}${item.variant?.id ? `?variant=${item.variant.id}` : ''}`}>View product</Link>}</div><strong>{money(item.subtotal)}</strong></li>)}</ul>
        <dl className="corder-totals"><div><dt>Subtotal</dt><dd>{money(order.subtotal)}</dd></div>{Number(order.discount_total) > 0 && <div><dt>Discount</dt><dd>-{money(order.discount_total)}</dd></div>}<div><dt>Delivery</dt><dd>{Number(order.shipping_fee) === 0 ? 'Free' : money(order.shipping_fee)}</dd></div><div className="corder-total"><dt>{order.payment_status === 'refunded' ? 'Order total (refunded)' : order.payment_status === 'paid' ? 'Total paid' : 'Order total'}</dt><dd>{money(order.total)}</dd></div></dl>
      </section>
      <section className="corder-card"><div className="corder-section-head"><h2>Order activity</h2><span>Latest first</span></div><ol className="corder-activity">{events.length ? events.map(event => <li key={event.id}><span aria-hidden="true"/><div><strong>{eventLabels[event.event_type]}</strong><time dateTime={event.created_at}>{date(event.created_at)}</time></div></li>) : <li><span aria-hidden="true"/><div><strong>Order received</strong><time dateTime={order.created_at}>{date(order.created_at)}</time></div></li>}</ol></section>
    </div><aside className="corder-side">
      <section className="corder-card"><h2>Delivery details</h2><p className="corder-recipient">{name}</p><p>{mapped.address}</p>{order.shipping_phone && <p>{order.shipping_phone}</p>}<dl className="corder-facts"><div><dt>Delivery method</dt><dd>{order.shipping_method?.name || formatStatus(order.delivery_method || 'delivery')}</dd></div>{order.shipping_method?.estimated_delivery_window && !terminal && order.status !== 'delivered' && <div><dt>Estimated delivery</dt><dd>{order.shipping_method.estimated_delivery_window}</dd></div>}</dl></section>
      <section className="corder-card"><h2>Payment details</h2><dl className="corder-facts"><div><dt>Method</dt><dd>{formatPaymentMethod(order.payment_method)}</dd></div><div><dt>Status</dt><dd className={order.payment_status === 'paid' ? 'corder-paid' : ''}>{formatStatus(order.payment_status)}</dd></div><div><dt>Payment reference</dt><dd>{receipt || 'Not supplied by payment provider'}</dd></div>{trackingId && <div><dt>Payment tracking ID</dt><dd>{trackingId}</dd></div>}</dl>{order.payment_status === 'refunded' && <p className="corder-help">The refund has been recorded by an administrator.</p>}</section>
      <section className="corder-card"><h2>Order actions</h2><div className="corder-actions">{order.status === 'delivered' && <button className="corder-btn corder-btn--primary" disabled={reordering} onClick={() => void reorder()}>{reordering ? 'Adding items…' : 'Reorder items'}</button>}{mapped.canCancel && <button className="corder-btn" disabled={cancelling} onClick={() => { setActionError(''); setConfirmCancel(true) }}>Cancel order</button>}<Link className="corder-btn" to="/account/orders">Back to my orders</Link><Link className="corder-help-link" to="/help">Get help with this order</Link></div>{mapped.canCancel && <p className="corder-help">You can cancel before the pharmacy starts preparing your order. Cancelling does not automatically issue a refund.</p>}</section>
    </aside></div>
    {confirmCancel && mapped.canCancel && <div className="corder-modal-overlay"><Dialog className="corder-modal" onClose={() => setConfirmCancel(false)} busy={cancelling} role="dialog" aria-modal="true" aria-labelledby="corder-cancel-title"><h2 id="corder-cancel-title">Cancel this order?</h2><p>Order {order.order_number} will no longer be prepared or dispatched. Any refund is handled separately by an administrator.</p>{actionError && <p role="alert">{actionError}</p>}<div><button className="corder-btn" onClick={() => setConfirmCancel(false)} disabled={cancelling}>Keep order</button><button className="corder-btn corder-btn--danger" onClick={() => void cancel()} disabled={cancelling}>{cancelling ? 'Cancelling…' : 'Confirm cancellation'}</button></div></Dialog></div>}
  </div>
}
