import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext'
import { useHeaderPopover } from '../../hooks/useHeaderPopover'
import { notificationService, noticeLink, NOTIFICATIONS_CHANGED, type Notice } from '../../services/notificationService'
import './NavbarNotifications.css'

function Bell() { return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/></svg> }
export default function NavbarNotifications() {
  const { user } = useAuth()
  const location = useLocation()
  const menu = useHeaderPopover()
  const [count, setCount] = useState(0)
  const [notices, setNotices] = useState<Notice[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const request = useRef(0)
  const pending = useRef(false)
  const load = useCallback(async () => {
    const version = ++request.current
    try {
      const [number, result] = await Promise.all([notificationService.count(), notificationService.list()])
      if (version !== request.current) return
      setCount(number); setNotices(result.items.slice(0, 5)); setError('')
    } catch { if (version === request.current) setError('Unable to load notifications. Please try again.') }
    finally { if (version === request.current) setLoading(false) }
  }, [])
  useEffect(() => {
    setCount(0); setNotices([]); setLoading(true)
    const refresh = () => { if (document.visibilityState === 'visible' && !pending.current) void load() }
    refresh()
    const timer = window.setInterval(refresh, 15000)
    window.addEventListener(NOTIFICATIONS_CHANGED, refresh)
    window.addEventListener('focus', refresh); window.addEventListener('online', refresh)
    document.addEventListener('visibilitychange', refresh)
    return () => { request.current += 1; clearInterval(timer); window.removeEventListener(NOTIFICATIONS_CHANGED, refresh); window.removeEventListener('focus', refresh); window.removeEventListener('online', refresh); document.removeEventListener('visibilitychange', refresh) }
  }, [user?.id, load])
  const setOpen = menu.setOpen
  useEffect(() => { setOpen(false) }, [location.pathname, location.search, setOpen])
  useEffect(() => { if (menu.open) void load() }, [menu.open, load])
  async function readAll() {
    if (pending.current) return
    pending.current = true; request.current += 1; setBusy(true)
    try { await notificationService.readAll(); await load() }
    catch { setError('Unable to mark notifications as read. Please try again.') }
    finally { pending.current = false; setBusy(false) }
  }
  const active = location.pathname === '/account/notifications'
  return <div className="navbar-notifications" ref={menu.ref} onPointerEnter={menu.onPointerEnter} onPointerLeave={menu.onPointerLeave} onBlur={menu.onBlur}>
    <button ref={menu.triggerRef} type="button" className={`header__action-btn header__action-btn--notifications${active || menu.open ? ' header__action-btn--active' : ''}`} onClick={menu.toggle} aria-label={`Notifications, ${count} unread`} aria-expanded={menu.open} aria-controls="navbar-notifications-panel"><Bell/>{count > 0 && <span className="header__cart-badge header__notification-badge" aria-hidden="true">{count > 99 ? '99+' : count}</span>}<span className="header__action-text">Notifications</span></button>
    {menu.open && <section className="navbar-notifications__panel" id="navbar-notifications-panel" aria-label="Recent notifications">
      <header><div><h2>Notifications</h2><p>{count ? `${count} unread` : 'You’re all caught up'}</p></div><button type="button" disabled={busy || !count} onClick={() => void readAll()}>Mark all read</button></header>
      <div className="navbar-notifications__list" aria-busy={loading}>
        {error && <div className="navbar-notifications__error" role="alert">{error}<button type="button" disabled={busy} onClick={() => void load()}>Try again</button></div>}
        {loading ? <p className="navbar-notifications__empty" role="status">Loading notifications…</p> : !notices.length && !error ? <div className="navbar-notifications__empty"><Bell/><strong>No notifications yet</strong><p>Your order, care and support updates will appear here.</p></div> : notices.map(notice => {
          const target = noticeLink(notice)
          const content = <><span className={`navbar-notifications__dot${notice.is_read ? ' is-read' : ''}`} aria-label={notice.is_read ? 'Read' : 'Unread'}/><div><strong>{notice.title}</strong><p>{notice.message}</p><time dateTime={notice.created_at}>{new Date(notice.created_at).toLocaleString('en-KE', { day:'numeric', month:'short', hour:'2-digit', minute:'2-digit' })}</time></div>{target && <span aria-hidden="true">›</span>}</>
          return target ? <Link className="navbar-notifications__item" key={notice.id} to={target} onClick={() => { if (!notice.is_read) void notificationService.read(notice.id).catch(() => {}); setOpen(false) }}>{content}</Link> : <div className="navbar-notifications__item" key={notice.id}>{content}</div>
        })}
      </div>
      <footer><Link to="/account/notifications" onClick={() => setOpen(false)}>View all notifications <span aria-hidden="true">→</span></Link><Link to="/account/notifications?section=preferences" onClick={() => setOpen(false)}>Preferences</Link></footer>
    </section>}
  </div>
}
