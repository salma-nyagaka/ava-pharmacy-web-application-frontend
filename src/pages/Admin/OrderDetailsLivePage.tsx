import { orderPaymentReference } from '../../utils/orderPaymentReference'
import { useAuth } from '../../context/AuthContext'
import { recordDeliveryConfirmation, orderUpdateError, type DeliveryConfirmation } from '../../services/adminOrderService'
import OrderStatusConfirmation from '../../components/OrderStatusConfirmation'
import '../../styles/admin/RefundModal.css'
import { formatPaymentMethod, formatStatus } from '../../utils/formatStatus'
import Dialog from '../../components/Dialog/Dialog'
import { useEffect, useMemo, useState } from 'react'
import { Link, useLocation, useParams } from 'react-router-dom'
import {
  addAdminOrderNote,
  fetchAdminOrder,
  reconcilePaybillIntent,
  refundAdminOrder,
  type AdminOrder,
  updateAdminOrder,
} from '../../services/adminOrderService'
import type { PaymentIntent } from '../../services/orderService'
import '../../styles/admin/AdminShared.css'
import '../../styles/admin/OrderDetailsPage.css'

const formatCurrency = (value: string | number) => `KSh ${Number(value || 0).toLocaleString()}`
const formatDate = (value?: string | null) => value ? new Date(value).toLocaleString() : '-'

const STATUS_FLOW = ['pending', 'processing', 'shipped', 'delivered'] as const
type FlowStatus = typeof STATUS_FLOW[number]

const STATUS_LABELS: Record<string, string> = {
  draft: 'Draft',
  pending: 'Pending',
  paid: 'Paid',
  processing: 'Processing',
  shipped: 'Shipped',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
  refunded: 'Refunded',
}



function buildTrackingSteps(order: AdminOrder) {
  const currentIndex = STATUS_FLOW.indexOf((order.status === 'paid' ? 'pending' : order.status) as FlowStatus)
  return STATUS_FLOW.map((status, index) => {
    const statusEvent = order.events.find((event) => event.event_type === `status_${status}`)
    return {
      status,
      label: STATUS_LABELS[status] ?? status,
      isDone: currentIndex > index || order.status === 'delivered' && index === STATUS_FLOW.length - 1,
      isCurrent: currentIndex === index && order.status !== 'delivered',
      at: statusEvent?.created_at ?? (index === 0 ? order.created_at : null),
    }
  })
}



function buildTimelineEntries(order: AdminOrder) {
  if (order.events.length > 0) {
    return order.events.map((event, index) => ({
      id: event.id,
      title: event.event_type.replace(/_/g, ' '),
      description: event.message,
      when: event.created_at,
      tone: index === 0 ? 'current' : 'done',
    }))
  }

  return buildTrackingSteps(order).map((step, index) => ({
    id: `${step.status}-${index}`,
    title: step.label,
    description: step.at ? 'Step completed.' : 'Awaiting update.',
    when: step.at,
    tone: step.isCurrent ? 'current' : step.isDone ? 'done' : 'upcoming',
  }))
}

function getInitials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return '?'
  if (parts.length === 1) return parts[0][0]?.toUpperCase() ?? '?'
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
}

function OrderDetailsLivePage({ backTo = '/admin/orders' }: { backTo?: string }) {
  const { user } = useAuth()
  const location = useLocation()
  const overviewReturnTo = (location.state as { overviewReturnTo?: unknown } | null)?.overviewReturnTo
  const fromOverview = typeof overviewReturnTo === 'string' && /^\/admin\/dashboard(?:\?|$)/.test(overviewReturnTo)
  const returnTo = fromOverview ? overviewReturnTo : backTo
  const canRefund = user?.role === 'admin'
  const canProcess = user?.role === 'pharmacist'
  const { id } = useParams<{ id: string }>()
  const [order, setOrder] = useState<AdminOrder | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [pendingStatus, setPendingStatus] = useState<'processing' | 'shipped' | 'delivered' | null>(null)
  const [showInvoice, setShowInvoice] = useState(false)
  const [showCancel, setShowCancel] = useState(false)
  const [showRefund, setShowRefund] = useState(false)
  const [actionNote, setActionNote] = useState('')
  const [refundReasonError, setRefundReasonError] = useState(false)
  const [newNote, setNewNote] = useState('')
  const [isSaving, setIsSaving] = useState(false)

  const loadOrder = async () => {
    if (!id) return
    setLoading(true)
    setError('')
    try {
      setOrder(await fetchAdminOrder(id))
    } catch {
      setError('Failed to load order details.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadOrder()
  }, [id])

  const updateOrderStatus = async (status: 'processing' | 'shipped' | 'delivered' | 'cancelled', delivery?: DeliveryConfirmation) => {
    if (!order || isSaving) return
    setIsSaving(true)
    setError('')
    try {
      if (status === 'delivered' && delivery) await recordDeliveryConfirmation(order.id, delivery)
      let updated = await updateAdminOrder(order.id, { status })
      if (actionNote.trim()) {
        updated = await addAdminOrderNote(order.id, actionNote.trim())
      }
      setOrder(updated)
      setActionNote('')
      setShowCancel(false)
      setPendingStatus(null)
    } catch (err) {
      setError(orderUpdateError(err))
    } finally {
      setIsSaving(false)
    }
  }

  const handleRefund = async () => {
    if (!canRefund || !order) return
    if (!actionNote.trim()) {
      setRefundReasonError(true)
      return
    }
    setIsSaving(true)
    setError('')
    try {
      const updated = await refundAdminOrder(order.id, actionNote.trim())
      setOrder(updated)
      setActionNote('')
      setRefundReasonError(false)
      setShowRefund(false)
    } catch {
      setError('Failed to issue refund.')
    } finally {
      setIsSaving(false)
    }
  }

  const handleAddNote = async () => {
    if (!order || !newNote.trim()) return
    setIsSaving(true)
    setError('')
    try {
      setOrder(await addAdminOrderNote(order.id, newNote.trim()))
      setNewNote('')
    } catch {
      setError('Failed to save note.')
    } finally {
      setIsSaving(false)
    }
  }

  const handlePaybillDecision = async (intent: PaymentIntent, status: 'succeeded' | 'failed') => {
    if (!order || !canRefund) return
    setIsSaving(true)
    setError('')
    try {
      await reconcilePaybillIntent(intent.id, {
        status,
        provider_reference: intent.provider_reference || intent.submitted_reference,
        message: status === 'succeeded'
          ? 'Paybill payment confirmed by admin.'
          : 'Paybill payment was rejected. Please retry with the correct reference.',
      })
      await loadOrder()
    } catch {
      setError('Failed to reconcile paybill payment.')
    } finally {
      setIsSaving(false)
    }
  }

  const pendingPaybillIntent = useMemo(
    () => order?.payment_intents.find((intent) => intent.provider === 'paybill' && ['pending', 'requires_action'].includes(intent.status)) ?? null,
    [order],
  )

  if (loading) {
    return (
      <div className="admin-page">
        <div className="od-empty">
          <h2>Loading order…</h2>
        </div>
      </div>
    )
  }

  if (!order) {
    return (
      <div className="admin-page">
        <div className="od-empty">
          <p className="od-empty__icon">📦</p>
          <h2>Order not found</h2>
          <p>No order with ID <strong>{id}</strong>.</p>
        </div>
      </div>
    )
  }

  const nextStatus = order.status === 'pending' || order.status === 'paid' ? 'processing' : order.status === 'processing' ? 'shipped' : order.status === 'shipped' ? 'delivered' : null
  const nextAction = nextStatus === 'processing' ? 'Start processing' : nextStatus === 'shipped' ? 'Dispatch order' : 'Confirm delivery'
  const { receipt, trackingId } = orderPaymentReference(order)
  const itemCount = order.items.reduce((sum, item) => sum + item.quantity, 0)
  const flowIndex = STATUS_FLOW.indexOf((order.status === 'paid' ? 'pending' : order.status) as FlowStatus)
  const isTerminal = order.status === 'cancelled' || order.status === 'refunded'
  const timelineEntries = buildTimelineEntries(order)
  const customerName = order.customer_name || `${order.shipping_first_name} ${order.shipping_last_name}`.trim() || 'Guest customer'
  const customerEmail = order.customer_email || order.shipping_email || '-'
  const customerPhone = order.customer_phone || order.shipping_phone || '-'

  return (
    <div className="admin-page od-page staff-order-details">
      <Link to={returnTo} className="od-back-link">{fromOverview ? 'Back to pharmacy overview' : 'Back to orders'}</Link>
      <div className="od-header">
        <div className="od-header__left">
          <div className="od-header__title">
            <h1>{order.order_number}</h1>
            <span className={`od-status-badge od-status-badge--${order.status}`}>{STATUS_LABELS[order.status] ?? order.status}</span>
          </div>
          <p className="od-header__meta">{canProcess ? 'Review & manage order · ' : ''}Placed on {formatDate(order.created_at)}</p>
        </div>
        <div className="od-header__actions">
          <button className="btn btn--outline btn--sm" type="button" onClick={() => setShowInvoice(true)}>Download Invoice</button>
          {canRefund && !['cancelled', 'refunded', 'delivered'].includes(order.status) && (
            <button className="btn btn--outline btn--sm od-btn--cancel" type="button" onClick={() => setShowCancel(true)}>Cancel Order</button>
          )}
          {canRefund && order.payment_status === 'paid' && order.status !== 'refunded' && (
            <button className="btn btn--primary btn--sm" type="button" onClick={() => setShowRefund(true)}>Record external refund</button>
          )}
        </div>
      </div>

      {error && <div className="od-terminal-banner od-terminal-banner--cancelled"><span>{error}</span></div>}

      {!isTerminal && (
        <div className="od-timeline">
          {STATUS_FLOW.map((step, index) => {
            const done = flowIndex > index
            const active = flowIndex === index
            return (
              <div key={step} className={`od-step ${done ? 'od-step--done' : ''} ${active ? 'od-step--active' : ''}`}>
                <div className="od-step__dot">{done ? '✓' : index + 1}</div>
                <span className="od-step__label">{STATUS_LABELS[step]}</span>
                {index < STATUS_FLOW.length - 1 && <div className={`od-step__line ${done ? 'od-step__line--done' : ''}`} />}
              </div>
            )
          })}
        </div>
      )}

      {isTerminal && (
        <div className={`od-terminal-banner od-terminal-banner--${order.status}`}>
          <span>{order.status === 'cancelled' ? '✗ This order has been cancelled' : '↩ This order has been refunded'}</span>
        </div>
      )}

      <div className="od-grid">
        <div className="od-main">
          <div className="od-card">
            <div className="od-card__header">
              <p className="od-card__title">Order Items</p>
              <span className="od-card__meta">{itemCount} {itemCount === 1 ? 'unit' : 'units'} · {order.items.length} {order.items.length === 1 ? 'product' : 'products'}</span>
            </div>
            <div className="od-items od-items--scrollable" tabIndex={0} role="region" aria-label="Order items">
              {order.items.map((item) => (
                <div key={item.id} className="od-item">
                  
                  <div className="od-item__info">
                    <span className="od-item__name">{item.product_name}</span>
                    <span className="od-item__qty">{item.quantity} × {formatCurrency(item.unit_price)}</span>
                  </div>
                  <span className="od-item__total">{formatCurrency(item.subtotal)}</span>
                </div>
              ))}
            </div>
            <div className="od-summary">
              <div className="od-summary__row"><span>Subtotal</span><span>{formatCurrency(order.subtotal)}</span></div>
              <div className="od-summary__row"><span>Shipping</span><span>{formatCurrency(order.shipping_fee)}</span></div>
              <div className="od-summary__row od-summary__row--total"><span>Total</span><span>{formatCurrency(order.total)}</span></div>
            </div>
          </div>

          <details className="od-card od-disclosure" open={canProcess}>
            <summary className="od-card__header">
              <p className="od-card__title">Fulfilment Activity</p>
              <span className="od-card__meta">{timelineEntries.length} updates</span>
            </summary>
            <div className="od-activity-list" tabIndex={0} role="region" aria-label="Fulfilment activity updates">
              {timelineEntries.map((entry) => (
                <div key={entry.id} className={`od-activity-item od-activity-item--${entry.tone}`}>
                  <div className="od-activity-item__copy">
                    <strong>{entry.title}</strong>
                    <p>{entry.description}</p>
                  </div>
                  <span>{formatDate(entry.when)}</span>
                </div>
              ))}
            </div>
          </details>
        </div>

        <div className="od-side">
          <div className="od-card od-card--sticky">
            <div className="od-card__header">
              <p className="od-card__title">Manage order</p>
            </div>
            <div className="od-actions-panel">
              {canProcess ? <>
                <p className="od-manage-state">{isTerminal ? 'This order is closed. You can review its details and history.' : order.status === 'delivered' ? 'Delivery is complete. Review the order history below.' : order.payment_status !== 'paid' ? 'Waiting for confirmed payment. Fulfilment is available once payment is received.' : 'Check the items and delivery details, then move this order to its next stage.'}</p>
                {nextStatus && !isTerminal && <button className="btn btn--primary" type="button" disabled={isSaving || order.payment_status !== 'paid'} onClick={() => setPendingStatus(nextStatus)}>{isSaving ? 'Saving…' : nextAction}</button>}
                <p className="od-manage-hint">Refunds and payment approvals are handled by administrators.</p>
              </> : <p className="od-manage-state">Pharmacists process and fulfil orders. Review payments, progress and staff notes here.</p>}
            </div>
            <div className="form-group od-note-form">
              <label htmlFor="admin-note">Add note</label>
              <textarea id="admin-note" value={newNote} onChange={(event) => setNewNote(event.target.value)} rows={3} placeholder="Add fulfilment or customer-service context…" />
            </div>
            <button className="btn btn--primary btn--sm" type="button" disabled={isSaving || !newNote.trim()} onClick={() => void handleAddNote()}>
              Save note
            </button>
          </div>

          <div className="od-card">
            <div className="od-card__header">
              <p className="od-card__title">Customer & Delivery</p>
            </div>
            <div className="od-customer">
              <div className="od-customer__avatar">{getInitials(customerName)}</div>
              <div>
                <p className="od-customer__name">{customerName}</p>
                {customerEmail !== '-' ? (
                  <a className="od-customer__contact" href={`mailto:${customerEmail}`}>{customerEmail}</a>
                ) : (
                  <span className="od-customer__contact">-</span>
                )}
                {customerPhone !== '-' ? (
                  <a className="od-customer__contact" href={`tel:${customerPhone}`}>{customerPhone}</a>
                ) : (
                  <span className="od-customer__contact">-</span>
                )}
              </div>
            </div>
            <div className="od-detail-list">
              <div className="od-detail-row"><span>Address</span><strong>{order.shipping_address}</strong></div>
              <div className="od-detail-row"><span>Delivery method</span><strong>{order.delivery_method.replace(/_/g, ' ')}</strong></div>
            </div>
          </div>

          <div className="od-card">
            <div className="od-card__header">
              <p className="od-card__title">Payment</p>
            </div>
            <div className="od-detail-list">
              <div className="od-detail-row"><span>Method</span><strong>{formatPaymentMethod(order.payment_method)}</strong></div>
              <div className="od-detail-row"><span>Status</span><strong>{formatStatus(order.payment_status)}</strong></div>
              <div className="od-detail-row"><span>Payment reference</span><strong>{receipt || 'Not supplied by payment provider'}</strong></div>
              {trackingId && <div className="od-detail-row"><span>Payment tracking ID</span><strong>{trackingId}</strong></div>}
              {order.payment_method === 'mpesa_paybill' && (
                <>
                  <div className="od-detail-row"><span>Paybill</span><strong>{order.paybill_number || '-'}</strong></div>
                  <div className="od-detail-row"><span>{order.paybill_account_label || 'Account Number'}</span><strong>{order.paybill_account_reference || '-'}</strong></div>
                </>
              )}
            </div>
          </div>

          {canRefund && pendingPaybillIntent && (
            <div className="od-card">
              <div className="od-card__header">
                <p className="od-card__title">Paybill Confirmation</p>
              </div>
              <div className="od-detail-list">
                <div className="od-detail-row"><span>Submitted reference</span><strong>{pendingPaybillIntent.submitted_reference || pendingPaybillIntent.provider_reference || '-'}</strong></div>
                <div className="od-detail-row"><span>Payer phone</span><strong>{pendingPaybillIntent.phone_number || '-'}</strong></div>
              </div>
              <div className="od-actions-panel od-actions-panel--split">
                <button className="btn btn--primary btn--sm" type="button" disabled={isSaving} onClick={() => void handlePaybillDecision(pendingPaybillIntent, 'succeeded')}>
                  Confirm paybill
                </button>
                <button className="btn btn--outline btn--sm od-btn--cancel" type="button" disabled={isSaving} onClick={() => void handlePaybillDecision(pendingPaybillIntent, 'failed')}>
                  Reject paybill
                </button>
              </div>
            </div>
          )}

          {(order.notes.length > 0 || order.payment_intents.length > 0) && (
            <details className="od-card od-disclosure">
              <summary className="od-card__header">
                <p className="od-card__title">Notes & payment logs</p>
              </summary>
              {order.notes.length > 0 && (
                <ul className="od-notes">
                  {order.notes.map((note) => (
                    <li key={note.id}>{note.content}</li>
                  ))}
                </ul>
              )}
              {order.payment_intents.length > 0 && (
                <div className="od-log-list">
                  {order.payment_intents.map((intent) => (
                    <div key={intent.id} className="od-payment-log">
                      <div className="od-payment-log__head">
                        <strong>{intent.provider}</strong>
                        <span className={`status status--${intent.status}`}>{intent.status.replace(/_/g, ' ')}</span>
                      </div>
                      <p>Reference: <strong>{intent.reference}</strong></p>
                      <p>Provider Ref: <strong>{intent.provider_reference || '-'}</strong></p>
                      {intent.last_error && <p className="od-payment-log__error">Latest error: {intent.last_error}</p>}
                    </div>
                  ))}
                </div>
              )}
            </details>
          )}
        </div>
      </div>

      {pendingStatus && <OrderStatusConfirmation orderNumber={order.order_number} status={STATUS_LABELS[pendingStatus]} busy={isSaving} error={error} onClose={() => setPendingStatus(null)} onConfirm={(delivery) => void updateOrderStatus(pendingStatus, delivery)} />}

      {showInvoice && (
        <div className="modal-overlay" onClick={() => setShowInvoice(false)}>
          <Dialog onClose={() => setShowInvoice(false)} className="modal" onClick={(event) => event.stopPropagation()}>
            <div className="modal__header">
              <h2>Invoice - {order.order_number}</h2>
              <button aria-label="Close dialog" className="modal__close" type="button" onClick={() => setShowInvoice(false)}>×</button>
            </div>
            <div className="modal__content">
              <div className="od-invoice">
                <div className="od-invoice__meta">
                  <div className="od-invoice__row"><span>Customer</span><span>{order.customer_name}</span></div>
                  <div className="od-invoice__row"><span>Date</span><span>{formatDate(order.created_at)}</span></div>
                  <div className="od-invoice__row"><span>Payment</span><span>{formatPaymentMethod(order.payment_method)}</span></div>
                </div>
                <div className="od-invoice__divider" />
                {order.items.map((item) => (
                  <div key={item.id} className="od-invoice__row">
                    <span>{item.product_name} × {item.quantity}</span>
                    <span>{formatCurrency(item.subtotal)}</span>
                  </div>
                ))}
                <div className="od-invoice__divider" />
                <div className="od-invoice__row"><span>Subtotal</span><span>{formatCurrency(order.subtotal)}</span></div>
                <div className="od-invoice__row"><span>Shipping</span><span>{formatCurrency(order.shipping_fee)}</span></div>
                <div className="od-invoice__row od-invoice__row--total"><strong>Total</strong><strong>{formatCurrency(order.total)}</strong></div>
              </div>
            </div>
            <div className="modal__footer">
              <button className="btn btn--outline btn--sm" type="button" onClick={() => setShowInvoice(false)}>Close</button>
              <button className="btn btn--primary btn--sm" type="button" onClick={() => window.print()}>Print Invoice</button>
            </div>
          </Dialog>
        </div>
      )}

      {showCancel && (
        <div className="modal-overlay" onClick={() => setShowCancel(false)}>
          <Dialog busy={isSaving} onClose={() => setShowCancel(false)} className="modal" onClick={(event) => event.stopPropagation()}>
            <div className="modal__header">
              <h2>Cancel order</h2>
              <button aria-label="Close dialog" className="modal__close" type="button" onClick={() => setShowCancel(false)}>×</button>
            </div>
            <div className="modal__content">
              <p className="od-modal-warning">This will mark <strong>{order.order_number}</strong> as cancelled.</p>
              <div className="form-group" style={{ marginTop: '1rem' }}>
                <label htmlFor="cancel-note">Reason <span className="od-optional">Optional</span></label>
                <input id="cancel-note" type="text" value={actionNote} onChange={(event) => setActionNote(event.target.value)} placeholder="Customer requested cancellation" />
              </div>
            </div>
            <div className="modal__footer">
              <button className="btn btn--outline btn--sm" type="button" onClick={() => setShowCancel(false)}>Keep order</button>
              <button className="btn btn--sm od-btn--cancel-confirm" type="button" disabled={isSaving} onClick={() => void updateOrderStatus('cancelled')}>
                Cancel order
              </button>
            </div>
          </Dialog>
        </div>
      )}

      {canRefund && showRefund && (
        <div className="modal-overlay" onClick={() => { setShowRefund(false); setRefundReasonError(false) }}>
          <Dialog busy={isSaving} onClose={() => { setShowRefund(false); setRefundReasonError(false) }} className="modal refund-modal" role="dialog" aria-modal="true" aria-labelledby="refund-modal-title" onClick={(event) => event.stopPropagation()}>
            <div className="modal__header">
              <div className="refund-modal__heading">
                <h2 id="refund-modal-title">Record external refund</h2>
                <p>Log a refund already completed outside this application.</p>
              </div>
              <button aria-label="Close dialog" className="modal__close" type="button" onClick={() => { setShowRefund(false); setRefundReasonError(false) }}>×</button>
            </div>
            <div className="modal__content">
              <p className="refund-modal__notice">No money is transferred by this action. Include the external payment reference in your reason.</p>
              <p className="od-modal-warning">Refund <strong>{formatCurrency(order.total)}</strong> to <strong>{order.customer_name}</strong>?</p>
              <div className="form-group" style={{ marginTop: '1rem' }}>
                <label htmlFor="refund-note">Reason & payment reference <span className="od-required">*</span></label>
                <input
                  id="refund-note"
                  type="text"
                  required
                  aria-invalid={refundReasonError}
                  aria-describedby={refundReasonError ? 'refund-note-error' : undefined}
                  value={actionNote}
                  onChange={(event) => { setActionNote(event.target.value); setRefundReasonError(false) }}
                  placeholder="e.g. Duplicate paybill submission"
                  style={{ borderColor: refundReasonError ? '#dc2626' : undefined }}
                />
                {refundReasonError && <p id="refund-note-error" role="alert" className="od-field-error">A reason and external payment reference are required for the refund record.</p>}
              </div>
            </div>
            <div className="modal__footer">
              <button className="btn btn--outline btn--sm" type="button" onClick={() => { setShowRefund(false); setRefundReasonError(false) }}>Cancel</button>
              <button className="btn btn--primary btn--sm" type="button" disabled={isSaving} onClick={() => void handleRefund()}>
                Record refund
              </button>
            </div>
          </Dialog>
        </div>
      )}
    </div>
  )
}

export default OrderDetailsLivePage
