import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useLocation, useSearchParams } from 'react-router-dom'
import { pharmacyOverviewService, type PharmacyOverview, type OverviewOrders, type SalesDay } from '../../services/pharmacyOverviewService'
import Reports from './Reports'
import '../../styles/admin/PharmacyOverview.css'

const PERIODS = [{ days: 1, label: 'Today' }, { days: 7, label: 'Last 7 days' }, { days: 30, label: 'Last 30 days' }]
const STATUS_LABELS: Record<string, string> = {
  pending: 'Awaiting processing', paid: 'Paid — ready to process', processing: 'Being prepared',
  shipped: 'On the way', delivered: 'Delivered', cancelled: 'Cancelled', refunded: 'Refunded',
}
const ORDER_STATUSES = ['pending', 'paid', 'processing', 'shipped', 'delivered', 'cancelled', 'refunded']
const statusTone = (status: string) => ['delivered', 'paid'].includes(status) ? 'success'
  : ['cancelled', 'refunded', 'failed'].includes(status) ? 'danger'
    : status === 'pending' ? 'warning' : 'info'

function Icon({ name }: { name: 'sales' | 'orders' | 'prescriptions' | 'stock' | 'check' | 'refresh' }) {
  const paths = {
    sales: <><path d="M12 3v18M17 7H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" /></>,
    orders: <><rect x="4" y="6" width="16" height="15" rx="2" /><path d="M8 6V4h8v2M8 11h8M8 15h5" /></>,
    prescriptions: <><rect x="5" y="4" width="14" height="17" rx="2" /><path d="M9 2h6v4H9zM9 11h6M9 15h4" /></>,
    stock: <><path d="m12 3 9 5v9l-9 5-9-5V8zM3 8l9 5 9-5M12 13v9M8 5l9 5" /></>,
    check: <><circle cx="12" cy="12" r="9" /><path d="m8 12 3 3 5-6" /></>,
    refresh: <><path d="M20 7a9 9 0 1 0 1 8M20 3v5h-5" /></>,
  }
  return <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">{paths[name]}</svg>
}
function money(value: string | number, currency: string, compact = false) {
  return new Intl.NumberFormat('en-KE', { style: 'currency', currency,
    maximumFractionDigits: compact ? 1 : 2, minimumFractionDigits: compact ? 0 : 2,
    ...(compact ? { notation: 'compact' as const } : {}),
  }).format(Number(value))
}
function calendarDate(value: string) {
  return new Date(`${value}T12:00:00`).toLocaleDateString('en-KE', { day: 'numeric', month: 'short' })
}

function SalesChart({ days, currency, selected, onSelect }: {
  days: SalesDay[]; currency: string; selected: string; onSelect: (day: string) => void
}) {
  const chartContainer = useRef<HTMLDivElement>(null)
  const [containerWidth, setContainerWidth] = useState(660)
  useEffect(() => {
    const container = chartContainer.current
    if (!container) return
    const observer = new ResizeObserver(([entry]) => setContainerWidth(Math.floor(entry.contentRect.width)))
    observer.observe(container)
    return () => observer.disconnect()
  }, [])
  const width = Math.max(days.length > 14 ? 1060 : 360, containerWidth)
  const left = 88, right = 16, top = 18, bottom = 180
  const values = days.map(day => Number(day.net))
  const min = Math.min(0, ...values), max = Math.max(1, ...values)
  const y = (value: number) => bottom - (value - min) / (max - min) * (bottom - top)
  const step = (width - left - right) / days.length
  const selectedDay = days.find(day => day.date === selected)
  return <>
    <div ref={chartContainer} className="po-chart-scroll" tabIndex={0} role="region" aria-label="Daily net sales chart. On small screens, scroll sideways to see all dates.">
      <svg viewBox={`0 0 ${width} 226`} style={{ minWidth: width }} className="po-chart" role="group" aria-label="Daily sales after recorded refunds. Select a bar to see payments for that day.">
        {[0, 0.5, 1].map(fraction => {
          const value = min + (max - min) * fraction
          return <g key={fraction}><line x1={left} x2={width - right} y1={y(value)} y2={y(value)} className="po-chart-grid" />
            <text x={left - 12} y={y(value) + 5} textAnchor="end" className="po-axis">{money(value, currency, true)}</text></g>
        })}
        <line x1={left} x2={width - right} y1={y(0)} y2={y(0)} className="po-chart-zero" />
        {days.map((day, index) => {
          const value = Number(day.net), x = left + index * step
          const label = `${calendarDate(day.date)}: collected ${money(day.collected, currency)}, refunded ${money(day.refunded, currency)}, net ${money(day.net, currency)}. View payments.`
          return <g key={day.date} role="button" tabIndex={0} aria-label={label} aria-pressed={day.date === selected}
            className={`po-chart-day${day.date === selected ? ' po-chart-day--selected' : ''}`}
            onClick={() => onSelect(day.date)} onKeyDown={event => {
              if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onSelect(day.date) }
            }}>
            <title>{label}</title>
            <rect x={x + 1} y={top - 8} width={step - 2} height={bottom - top + 19} rx="5" className="po-chart-hit" />
            <rect x={x + (step - Math.min(40, step * .54)) / 2} y={value >= 0 ? y(value) : y(0)} width={Math.min(40, step * .54)}
              height={Math.max(3, Math.abs(y(value) - y(0)))} rx="3" className={value < 0 ? 'po-bar po-bar--negative' : 'po-bar'} />
            {(days.length <= 7 || index % Math.ceil(days.length / 7) === 0 || index === days.length - 1)
              && <text x={x + step / 2} y="215" textAnchor="middle" className="po-axis">{calendarDate(day.date)}</text>}
          </g>
        })}
      </svg>
    </div>
    <p className="po-chart-hint" role="status">{selectedDay
      ? `${calendarDate(selectedDay.date)}: ${money(selectedDay.collected, currency)} collected, ${money(selectedDay.refunded, currency)} refunded. Payments are listed below.`
      : 'Select a day to see its payments. Refunds can make a day’s net sales negative.'}</p>
    <details className="po-help"><summary>View sales as a table</summary>
      <div className="po-table-scroll po-sales-table-scroll" tabIndex={0} role="region" aria-label="Daily sales table"><table className="po-data-table"><caption className="po-sr-only">Daily sales in {currency}</caption><thead><tr><th scope="col">Date</th><th scope="col">Collected</th><th scope="col">Refunded</th><th scope="col">Net sales</th></tr></thead><tbody>
        {days.map(day => <tr key={day.date}><th scope="row">{calendarDate(day.date)}</th><td>{money(day.collected, currency)}</td><td>{money(day.refunded, currency)}</td><td>{money(day.net, currency)}</td></tr>)}
      </tbody></table></div>
    </details>
  </>
}

function OverviewDashboard() {
  const [params, setParams] = useSearchParams()
  const location = useLocation()
  const orderLinkState = { overviewReturnTo: location.pathname + location.search }
  const rawRange = Number(params.get('range') || 7)
  const range = [1, 7, 30].includes(rawRange) ? rawRange : 7
  const salesView = params.get('view') === 'sales'
  const query = params.get('q') || ''
  const status = ORDER_STATUSES.includes(params.get('status') || '') ? params.get('status')! : 'all'
  const ordering = ['created_at', '-created_at', 'total', '-total', 'order_number'].includes(params.get('sort') || '') ? params.get('sort')! : '-created_at'
  const page = Math.max(1, Math.floor(Number(params.get('page')) || 1))
  const day = salesView ? params.get('day') || '' : ''
  const [searchDraft, setSearchDraft] = useState(query)
  const [overview, setOverview] = useState<PharmacyOverview | null>(null)
  const [orders, setOrders] = useState<OverviewOrders | null>(null)
  const [loading, setLoading] = useState(true)
  const [ordersLoading, setOrdersLoading] = useState(true)
  const [overviewError, setOverviewError] = useState('')
  const [ordersError, setOrdersError] = useState('')
  const [refresh, setRefresh] = useState(0)
  const [ordersRefresh, setOrdersRefresh] = useState(0)
  const [showAllAlerts, setShowAllAlerts] = useState(false)
  const ordersHeading = useRef<HTMLHeadingElement>(null)
  const updateQuery = useCallback((changes: Record<string, string | null>, replace = false) => {
    setParams(current => {
      const next = new URLSearchParams(current)
      next.delete('page')
      Object.entries(changes).forEach(([key, value]) => value ? next.set(key, value) : next.delete(key))
      return next
    }, { replace, preventScrollReset: true })
  }, [setParams])

  useEffect(() => { setSearchDraft(query) }, [query])
  useEffect(() => {
    if (searchDraft === query) return
    const timer = window.setTimeout(() => updateQuery({ q: searchDraft.trim() || null }, true), 300)
    return () => window.clearTimeout(timer)
  }, [searchDraft, query, updateQuery])
  useEffect(() => {
    const controller = new AbortController()
    setLoading(true); setOverviewError(''); setOverview(null)
    void pharmacyOverviewService.getOverview(range, controller.signal).then(data => {
      if (!controller.signal.aborted) setOverview(data)
    }).catch(() => {
      if (!controller.signal.aborted) setOverviewError('Your pharmacy overview could not be loaded. Check your connection and try again.')
    }).finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [range, refresh])
  useEffect(() => {
    const controller = new AbortController()
    setOrdersLoading(true); setOrdersError('')
    void pharmacyOverviewService.getOrders({ range, page, search: query, status, ordering,
      bucket: salesView ? 'collected' : 'all', ...(day ? { day } : {}),
    }, controller.signal).then(data => {
      if (!controller.signal.aborted) setOrders(data)
    }).catch(() => {
      if (!controller.signal.aborted) setOrdersError('These orders could not be loaded. Try again, or clear the filters.')
    }).finally(() => { if (!controller.signal.aborted) setOrdersLoading(false) })
    return () => controller.abort()
  }, [range, page, query, status, ordering, day, salesView, refresh, ordersRefresh])

  const currency = overview?.currency || 'KES'
  const businessTimezone = overview?.timezone || 'Africa/Nairobi'
  const periodLabel = PERIODS.find(period => period.days === range)!.label
  const fullDate = new Date().toLocaleDateString('en-KE', { timeZone: businessTimezone, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
  const filtered = !!(query || status !== 'all' || day)
  const salesUrl = `?view=sales&range=${range}`
  const homeUrl = `?range=${range}`
  const cards = [
    { title: range === 1 ? 'Sales today' : 'Sales collected', value: overview ? money(overview.sales.net, currency) : null,
      displayValue: overview ? money(overview.sales.net, currency, Math.abs(Number(overview.sales.net)) >= 100_000) : null,
      detail: 'Confirmed payments, less recorded refunds', period: periodLabel, icon: 'sales' as const, url: salesUrl, action: 'View payments' },
    { title: 'Orders to process', value: overview?.current.orders_to_process.toLocaleString(),
      detail: 'Awaiting a next step from your team', period: 'Current', icon: 'orders' as const, url: '/admin/orders?queue=to_process', action: 'Process orders' },
    { title: 'Prescriptions to review', value: overview?.current.prescriptions_to_review.toLocaleString(),
      detail: 'Waiting for pharmacist review', period: 'Current', icon: 'prescriptions' as const, url: '/admin/prescriptions?status=Pending', action: 'View prescriptions' },
    { title: 'Medicines running low', value: overview?.current.medicines_running_low.toLocaleString(),
      detail: 'Medicine variants with a low-stock batch', period: 'Current stock', icon: 'stock' as const, url: '/admin/products-stock?view=stock&attention=low', action: 'Check stock' },
  ]
  function selectDay(date: string) {
    updateQuery({ view: 'sales', day: date, status: null, q: null })
    window.requestAnimationFrame(() => ordersHeading.current?.focus())
  }

  return <div className="pharmacy-overview">
    <header className="po-header"><div>
      <h1>Pharmacy overview</h1>
      <p className="po-date">{fullDate}</p></div>
      <div className="po-header-actions"><button type="button" className="po-button po-button--secondary" disabled={loading || ordersLoading}
        onClick={() => setRefresh(value => value + 1)}><Icon name="refresh" />{loading ? 'Refreshing…' : 'Refresh'}</button>
        <Link className="po-button po-button--primary" to="/admin/dashboard?view=reports">View reports</Link></div>
    </header>
    {overviewError && <div className="po-error" role="alert"><div><strong>Overview unavailable</strong><p>{overviewError}</p></div>
      <button type="button" className="po-button po-button--secondary" onClick={() => setRefresh(value => value + 1)}>Try again</button></div>}
    <section className="po-metrics" aria-label="Pharmacy summary" aria-busy={loading}>
      {cards.map(card => <Link key={card.title} className="po-metric" to={card.url} title={card.value ? `${card.title}: ${card.value}` : undefined} aria-label={`${card.title}: ${loading ? 'loading' : card.value ?? 'unavailable'}. ${card.detail}. ${card.action}.`}>
        <div className="po-metric-top"><h2>{card.title}</h2><span className="po-metric-icon"><Icon name={card.icon} /></span></div>
        <strong className={`po-metric-value${loading ? ' po-skeleton' : ''}`}>{loading ? <span className="po-sr-only">Loading</span> : card.displayValue ?? card.value ?? 'Unavailable'}</strong>
        <div className="po-metric-footer"><span>{card.period}</span><span className="po-metric-action">{card.action}</span></div>
      </Link>)}
    </section>
    <div className="po-middle-grid"><section className="po-panel po-sales" aria-labelledby="po-sales-title" aria-busy={loading}>
      <div className="po-panel-heading"><h2 id="po-sales-title">Sales after refunds</h2>
        <fieldset className="po-period"><legend className="po-sr-only">Sales period</legend><div>
          {PERIODS.map(period => <button key={period.days} type="button" aria-pressed={range === period.days}
            onClick={() => updateQuery({ range: String(period.days), day: null })}>{period.label}</button>)}
        </div></fieldset></div>
      {loading ? <div className="po-chart-placeholder po-skeleton" role="status"><span className="po-sr-only">Loading sales chart</span></div>
        : overview ? <><div className="po-sales-totals"><div><span>Collected</span><strong>{money(overview.sales.collected, currency)}</strong></div>
          <div><span>Recorded refunds</span><strong>{money(overview.sales.refunded, currency)}</strong></div><div><span>Net sales</span><strong>{money(overview.sales.net, currency)}</strong></div></div>
          {overview.daily_sales.every(item => Number(item.collected) === 0 && Number(item.refunded) === 0)
            ? <div className="po-chart-placeholder"><Icon name="sales" /><strong>No recorded payments in this period</strong><p>Confirmed payments will appear here. You can also choose a different period.</p></div>
            : <SalesChart days={overview.daily_sales} currency={currency} selected={day} onSelect={selectDay} />}
          <details className="po-help"><summary>How are sales calculated?</summary><p>{overview.sales.definition}</p>
            <p>One confirmed receipt per order; duplicate payment attempts are counted once. All dates use {businessTimezone}. Collections from orders later refunded remain in their original payment period.</p>
            <p>This overview covers pharmacy orders. Consultation and laboratory fees are reported separately.</p></details>
          {(overview.sales.unmapped_orders > 0 || overview.sales.undated_refunds > 0) && <p className="po-data-note" role="note">Some records need checking: {overview.sales.unmapped_orders} paid or refunded orders lack a dated receipt in {currency}; {overview.sales.undated_refunds} refunds lack a dated refund record. They are excluded from the affected totals.</p>}
        </> : <p className="po-placeholder">Sales data is unavailable. Use “Try again” above to reload.</p>}
    </section><aside className="po-panel po-attention" aria-labelledby="po-attention-title" aria-busy={loading}>
      <div className="po-panel-heading"><h2 id="po-attention-title">Needs attention</h2>
        {overview && <span className="po-queue-count">{overview.alerts.length} {overview.alerts.length === 1 ? 'queue' : 'queues'}</span>}</div>
      {loading ? <p className="po-placeholder" role="status">Checking your tasks…</p>
        : !overview ? <p className="po-placeholder">Tasks will appear when the overview loads.</p>
          : overview.alerts.length === 0 ? <div className="po-all-clear"><Icon name="check" /><div><strong>You’re all caught up.</strong><p>No outstanding tasks.</p></div></div>
            : <div className="po-attention-list">{(showAllAlerts ? overview.alerts : overview.alerts.slice(0, 4)).map(alert => <div className="po-attention-item" key={alert.url}>
              <span className={`po-alert-count po-status--${alert.tone}`}>{alert.count.toLocaleString()}</span>
              <div><h3>{alert.title}</h3><p>{alert.detail}</p><Link className="po-task-link" to={alert.url}>{alert.action}</Link></div>
            </div>)}</div>}
      {overview && overview.alerts.length > 4 && <button type="button" className="po-text-button" aria-expanded={showAllAlerts}
        onClick={() => setShowAllAlerts(value => !value)}>{showAllAlerts ? 'Show fewer tasks' : `Show all ${overview.alerts.length} queues`}</button>}
    </aside></div>
    <section className="po-panel po-orders" aria-labelledby="po-orders-title" aria-busy={ordersLoading}>
      <div className="po-panel-heading"><div><h2 id="po-orders-title" ref={ordersHeading} tabIndex={-1}>{salesView ? 'Payments collected' : 'Recent orders'}</h2>
        <p>{salesView ? `${day ? calendarDate(day) : periodLabel} · confirmed collections before refunds.` : 'The latest placed orders. Search to find an earlier order.'}</p></div>
        <Link className="po-task-link" to={salesView ? homeUrl : '/admin/orders'}>{salesView ? 'Back to recent orders' : 'View all orders'}</Link></div>
      <div className="po-order-toolbar"><label className="po-search"><span>Find an order</span><input type="search" value={searchDraft} maxLength={100} placeholder="Order number or customer name" onChange={event => setSearchDraft(event.target.value)} /></label>
        <label><span>Status</span><select value={status} onChange={event => updateQuery({ status: event.target.value === 'all' ? null : event.target.value })}><option value="all">All statuses</option>{ORDER_STATUSES.map(value => <option key={value} value={value}>{STATUS_LABELS[value]}</option>)}</select></label>
        <label><span>Sort by</span><select value={ordering} onChange={event => updateQuery({ sort: event.target.value })}><option value="-created_at">Newest first</option><option value="created_at">Oldest first</option><option value="-total">Amount: high to low</option><option value="total">Amount: low to high</option><option value="order_number">Order number</option></select></label>
        {(filtered || searchDraft) && <button type="button" className="po-text-button" onClick={() => { setSearchDraft(''); updateQuery({ q: null, status: null, day: null }) }}>Clear filters</button>}</div>
      {ordersError ? <div className="po-error" role="alert"><p>{ordersError}</p><button type="button" className="po-button po-button--secondary" onClick={() => setOrdersRefresh(value => value + 1)}>Try again</button></div>
        : <><div className="po-table-scroll"><table className="po-orders-table"><caption className="po-sr-only">{salesView ? 'Confirmed collections' : 'Recent orders'}. All amounts in {currency}.</caption>
          <thead><tr><th scope="col">Order number</th><th scope="col">Customer</th><th scope="col">{salesView ? 'Payment date' : 'Order date'}</th><th scope="col">{salesView ? 'Collected' : 'Total'}</th><th scope="col">Status</th><th scope="col"><span className="po-sr-only">Action</span></th></tr></thead>
          <tbody>{ordersLoading ? <tr className="po-table-message"><td colSpan={6}><p role="status">Loading orders…</p></td></tr>
            : !orders?.results.length ? <tr className="po-table-message"><td colSpan={6}><strong>{filtered ? 'No orders match these filters' : salesView ? 'No payments recorded in this period' : 'No orders yet'}</strong><p>{filtered ? 'Try another search or clear the filters.' : 'New records will appear here when they are available.'}</p></td></tr>
              : orders.results.map(order => <tr key={order.id}><th scope="row" data-label="Order"><Link className="po-order-number" to={`/admin/orders/${order.id}`} state={orderLinkState}>{order.order_number}</Link></th><td data-label="Customer">{order.customer_name}</td>
                <td data-label={salesView ? 'Payment date' : 'Order date'}>{new Date(salesView ? order.collected_at! : order.created_at).toLocaleDateString('en-KE', { timeZone: businessTimezone, day: 'numeric', month: 'short', year: 'numeric' })}</td>
                <td data-label={salesView ? 'Collected' : 'Total'} className="po-amount">{money(salesView ? order.collected_amount! : order.total, currency)}</td>
                <td data-label="Status"><span className={`po-status po-status--${statusTone(order.status)}`}>{STATUS_LABELS[order.status] || order.status}</span></td>
                <td className="po-row-action"><Link className="po-task-link" to={`/admin/orders/${order.id}`} state={orderLinkState} aria-label={`View order ${order.order_number}`}>View order</Link></td></tr>)}</tbody></table></div>
          <div className="po-pagination"><p role="status">{ordersLoading ? 'Updating results…' : orders && orders.count > 0 ? `Showing ${(orders.page - 1) * 5 + 1}–${Math.min(orders.page * 5, orders.count)} of ${orders.count.toLocaleString()} ${salesView ? 'payments' : 'orders'}` : '0 results'}</p>
            <div><button type="button" className="po-button po-button--secondary" disabled={ordersLoading || !orders || orders.page <= 1} onClick={() => updateQuery({ page: String((orders?.page || 1) - 1) })}>Previous</button>
              <span>Page {ordersLoading ? '…' : orders?.page || 1} of {orders?.pages || 1}</span>
              <button type="button" className="po-button po-button--secondary" disabled={ordersLoading || !orders || orders.page >= orders.pages} onClick={() => updateQuery({ page: String((orders?.page || 1) + 1) })}>Next</button></div></div></>}
    </section>
    <footer className="po-footer" aria-live="polite">{overview ? `Updated ${new Date(overview.generated_at).toLocaleTimeString('en-KE', { timeZone: businessTimezone, hour: '2-digit', minute: '2-digit' })} · ${businessTimezone}. Use Refresh to check for new activity.` : 'Live business data will appear once the overview loads.'}</footer>
  </div>
}

export default function AdminOverview() {
  const [params] = useSearchParams()
  if (params.get('view') === 'reports') return <><div className="po-report-back"><Link to="/admin/dashboard">Back to pharmacy overview</Link></div><Reports /></>
  return <OverviewDashboard />
}
