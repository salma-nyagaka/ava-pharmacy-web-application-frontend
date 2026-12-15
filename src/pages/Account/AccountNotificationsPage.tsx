import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { formatStatus } from '../../utils/formatStatus'
import { notificationService, noticeLink, type Notice, type Preferences, type Delivery } from '../../services/notificationService'
import '../../styles/pages/AccountNotificationsPage.css'

type Section = 'inbox' | 'preferences' | 'delivery'
type ReadFilter = 'all' | 'unread' | 'read'
const categories: Record<string, string> = {
  order_status: 'Orders', prescription_status: 'Prescriptions', support_update: 'Support',
  consultation_message: 'Consultation messages', new_consultation: 'Consultation requests', consultation_status: 'Consultations',
  lab_result: 'Lab results', lab_status: 'Lab requests', payout_status: 'Payouts', doctor_verified: 'Profile verification',
  consent_request: 'Consent requests', system: 'Account', marketing: 'Offers',
}
const preferenceLabels: Record<keyof Preferences, { title: string; hint: string }> = {
  email_enabled: { title: 'Email updates', hint: 'Receive updates at your account email address.' },
  sms_enabled: { title: 'SMS updates', hint: 'Receive text updates on your registered phone.' },
  push_enabled: { title: 'Live account alerts', hint: 'Get alerts while using AVA Pharmacy.' },
  marketing_enabled: { title: 'Offers and news', hint: 'Hear about optional promotions and new services.' },
  order_updates_email: { title: 'Order updates by email', hint: 'Follow payment, preparation and delivery by email.' },
  order_updates_sms: { title: 'Order updates by SMS', hint: 'Follow order progress by text message.' },
}
const dateTime = (value: string) => new Date(value).toLocaleString('en-KE', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
function Bell() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/></svg>
}
function recordLabel(notice: Notice) {
  if (notice.type === 'support_update') return 'View conversation'
  if (notice.type === 'order_status') return 'View order'
  if (notice.type.startsWith('lab_')) return 'View lab request'
  if (notice.type.includes('consultation')) return 'View consultation'
  return 'View details'
}

export default function AccountNotificationsPage() {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const requestedSection = params.get('section')
  const [section, setSection] = useState<Section>(requestedSection === 'preferences' ? 'preferences' : 'inbox')
  useEffect(() => { if (requestedSection === 'preferences') setSection('preferences') }, [requestedSection])
  const [notices, setNotices] = useState<Notice[]>([])
  const [unread, setUnread] = useState(0)
  const [preferences, setPreferences] = useState<Preferences | null>(null)
  const [deliveries, setDeliveries] = useState<Delivery[]>([])
  const [search, setSearch] = useState('')
  const [query, setQuery] = useState('')
  const [readFilter, setReadFilter] = useState<ReadFilter>('all')
  const [category, setCategory] = useState('')
  const [page, setPage] = useState(1)
  const [hasNext, setHasNext] = useState(false)
  const [deliveryPage, setDeliveryPage] = useState(1)
  const [deliveryNext, setDeliveryNext] = useState(false)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const dirty = useRef(false)
  const pending = useRef(false)
  const requestId = useRef(0)
  useEffect(() => {
    const timer = window.setTimeout(() => { setPage(1); setQuery(search.trim()) }, 300)
    return () => window.clearTimeout(timer)
  }, [search])
  const load = useCallback(async () => {
    const request = ++requestId.current
    try {
      const count = await notificationService.count()
      if (request !== requestId.current) return
      setUnread(count)
      if (section === 'inbox') {
        const result = await notificationService.list(page, query, { ...(readFilter !== 'all' ? { is_read: readFilter === 'read' } : {}), ...(category ? { type: category } : {}) })
        if (request !== requestId.current) return
        setNotices(result.items); setHasNext(result.next)
        if (!result.items.length && page > 1) setPage(current => current - 1)
      } else if (section === 'preferences') {
        const result = await notificationService.preferences()
        if (request !== requestId.current) return
        if (!dirty.current) setPreferences(result)
      } else {
        const result = await notificationService.deliveries(deliveryPage)
        if (request !== requestId.current) return
        setDeliveries(result.items); setDeliveryNext(result.next)
      }
      setError('')
    } catch { if (request === requestId.current) setError('Unable to refresh this page. Please try again.') }
    finally { if (request === requestId.current) setLoading(false) }
  }, [section, page, query, readFilter, category, deliveryPage])
  useEffect(() => {
    setLoading(true); void load()
    const update = () => { if (document.visibilityState === 'visible' && !pending.current) void load() }
    const timer = window.setInterval(update, 15000)
    window.addEventListener('focus', update); window.addEventListener('online', update)
    return () => { requestId.current += 1; window.clearInterval(timer); window.removeEventListener('focus', update); window.removeEventListener('online', update) }
  }, [load])
  async function run(work: () => Promise<unknown>, success = '') {
    if (pending.current) return
    pending.current = true; requestId.current += 1; setBusy(true); setError(''); setMessage('')
    try { await work(); await load(); setMessage(success) }
    catch { setError('Your change could not be saved. Please try again.') }
    finally { pending.current = false; setBusy(false) }
  }
  async function openNotice(notice: Notice) {
    const target = noticeLink(notice)
    if (!target || pending.current) return
    if (notice.is_read) { navigate(target); return }
    await run(async () => { await notificationService.read(notice.id); navigate(target) })
  }
  return <section className="anotice">
    <header className="anotice-header">
      <div><p className="anotice-eyebrow">YOUR ACCOUNT</p><h1>Notifications</h1><p>Stay up to date with your orders, care and conversations.</p></div>
      <div className="anotice-header-actions"><button className="anotice-button" disabled={busy || loading} onClick={() => { setLoading(true); void load() }}>Refresh</button><button className="anotice-button anotice-button--primary" disabled={busy || unread === 0} onClick={() => void run(() => notificationService.readAll(), 'All notifications marked as read.')}>Mark all as read</button></div>
    </header>
    <div className="anotice-overview"><span className="anotice-overview-icon"><Bell/></span><div><strong>{unread > 0 ? `${unread} unread ${unread === 1 ? 'notification' : 'notifications'}` : 'You’re all caught up'}</strong><p>{unread > 0 ? 'Open an update to see the details, or mark it as read.' : 'New updates will appear here automatically.'}</p></div><span className="anotice-live"><span aria-hidden="true"/>Updates automatically</span></div>
    <nav className="anotice-sections" aria-label="Notification sections">{([['inbox', 'Inbox'], ['preferences', 'Preferences'], ['delivery', 'Delivery history']] as const).map(([value, label]) => <button key={value} disabled={busy} aria-current={section === value ? 'page' : undefined} onClick={() => { setSection(value); setError(''); setMessage('') }}>{label}{value === 'inbox' && unread > 0 && <span>{unread}</span>}</button>)}</nav>
    {error && <p className="anotice-alert" role="alert">{error}</p>}{message && <p className="anotice-success" role="status">{message}</p>}
    {section === 'inbox' && <div className="anotice-inbox">
      <div className="anotice-toolbar"><div className="anotice-filters" role="group" aria-label="Read status">{(['all', 'unread', 'read'] as const).map(value => <button key={value} disabled={busy} aria-pressed={readFilter === value} onClick={() => { setPage(1); setReadFilter(value) }}>{formatStatus(value)}</button>)}</div><label className="anotice-search"><span className="anotice-sr">Search notifications</span><input type="search" placeholder="Search notifications…" value={search} disabled={busy} onChange={event => setSearch(event.target.value)}/></label><label><span className="anotice-sr">Notification category</span><select value={category} disabled={busy} onChange={event => { setPage(1); setCategory(event.target.value) }}><option value="">All categories</option>{Object.entries(categories).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label></div>
      <div className="anotice-list" tabIndex={0} role="region" aria-label="Notification list" aria-busy={loading}>
        {loading ? <p className="anotice-empty" role="status">Loading notifications…</p> : notices.length === 0 ? <div className="anotice-empty"><Bell/><h2>{query || category ? 'No matching notifications' : readFilter === 'unread' ? 'No unread notifications' : 'No notifications yet'}</h2><p>{query || category ? 'Try a different search or category.' : 'Updates will appear here when there is something new.'}</p>{(query || category || readFilter !== 'all') && <button className="anotice-button" onClick={() => { setSearch(''); setQuery(''); setCategory(''); setReadFilter('all'); setPage(1) }}>Show all notifications</button>}</div> : notices.map(notice => <article key={notice.id} className={`anotice-row${!notice.is_read ? ' anotice-row--unread' : ''}`}>
          <span className="anotice-row-icon"><Bell/></span><div className="anotice-row-content"><div className="anotice-row-meta"><span>{categories[notice.type] || 'Account'}</span><time dateTime={notice.created_at}>{dateTime(notice.created_at)}</time>{!notice.is_read && <span className="anotice-unread">Unread</span>}</div><h2>{notice.title}</h2><p>{notice.message}</p><div className="anotice-row-actions">{noticeLink(notice) && <button className="anotice-text-button" disabled={busy} onClick={() => void openNotice(notice)}>{recordLabel(notice)} <span aria-hidden="true">→</span></button>}{!notice.is_read && <button className="anotice-mark" disabled={busy} aria-label={`Mark ${notice.title} as read`} onClick={() => void run(() => notificationService.read(notice.id), 'Notification marked as read.')}>✓ Mark as read</button>}</div></div>
        </article>)}
      </div>
      <div className="anotice-pagination"><span>Newest first · Page {page}</span><div><button className="anotice-button" disabled={page === 1 || busy || loading} onClick={() => setPage(page - 1)}>Previous</button><button className="anotice-button" disabled={!hasNext || busy || loading} onClick={() => setPage(page + 1)}>Next</button></div></div>
    </div>}
    {section === 'preferences' && <section className="anotice-panel anotice-panel--preferences" tabIndex={0} aria-label="Notification preferences"><h2>Choose how we keep in touch</h2><p>Manage your email, SMS and account alerts. Your notifications stay available in your inbox.</p>{loading ? <p role="status">Loading preferences…</p> : preferences && <form onSubmit={event => { event.preventDefault(); void run(async () => { const saved = await notificationService.save(preferences); dirty.current = false; setPreferences(saved) }, 'Notification preferences saved.') }}><div className="anotice-preferences">{Object.entries(preferenceLabels).map(([key, value]) => <label key={key} className="anotice-toggle"><div><strong>{value.title}</strong><span>{value.hint}</span></div><input type="checkbox" disabled={busy} checked={preferences[key as keyof Preferences]} onChange={event => { dirty.current = true; setPreferences({ ...preferences, [key]: event.target.checked }) }}/></label>)}</div><p className="anotice-hint">Essential verification, password and payment messages follow their own delivery settings.</p><button className="anotice-button anotice-button--primary" disabled={busy}>{busy ? 'Saving…' : 'Save preferences'}</button></form>}</section>}
    {section === 'delivery' && <section className="anotice-panel anotice-panel--delivery" tabIndex={0} aria-label="Notification delivery history"><h2>Email and SMS history</h2><p>Check the delivery status of messages sent to you. Sent means the delivery service accepted the message.</p>{loading ? <p role="status">Loading delivery history…</p> : deliveries.length === 0 ? <p className="anotice-empty">No delivery records yet.</p> : <div className="anotice-deliveries">{deliveries.map(delivery => <article key={delivery.id}><div><span className="anotice-delivery-channel">{delivery.channel.toUpperCase()}</span><h3>{delivery.subject || 'Account update'}</h3><time dateTime={delivery.created_at}>{dateTime(delivery.created_at)}</time></div><div className="anotice-delivery-state"><span className={`anotice-delivery-status anotice-delivery-status--${delivery.status}`}>{formatStatus(delivery.status)}</span>{delivery.status === 'failed' && <button className="anotice-button" disabled={busy || (delivery.metadata.attempts?.length || 1) >= 3} onClick={() => void run(() => notificationService.retry(delivery.id), 'Delivery retry requested.')}>Retry delivery</button>}</div></article>)}</div>}<div className="anotice-pagination"><span>Page {deliveryPage}</span><div><button className="anotice-button" disabled={deliveryPage === 1 || busy || loading} onClick={() => setDeliveryPage(deliveryPage - 1)}>Previous</button><button className="anotice-button" disabled={!deliveryNext || busy || loading} onClick={() => setDeliveryPage(deliveryPage + 1)}>Next</button></div></div></section>}
  </section>
}
