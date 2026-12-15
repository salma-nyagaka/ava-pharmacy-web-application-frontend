import { useEffect, useState } from 'react'
import { useAuth } from '../context/AuthContext'
import { supportService } from '../services/supportService'
import { SUPPORT_UNREAD_CHANGED } from '../hooks/useSupportRead'
import './SupportUnreadBadge.css'

export default function SupportUnreadBadge() {
  const { user } = useAuth()
  const [unread, setUnread] = useState({ userId: 0, count: 0 })
  useEffect(() => {
    if (!user) return
    let cancelled = false
    let version = 0
    const refresh = async () => {
      if (document.visibilityState !== 'visible') return
      const requested = ++version
      try {
        const count = await supportService.unreadCount()
        if (!cancelled && requested === version) setUnread({ userId: user.id, count })
      } catch { /* Preserve the last confirmed count during temporary outages. */ }
    }
    const update = () => { void refresh() }
    update()
    const timer = window.setInterval(update, 15000)
    window.addEventListener(SUPPORT_UNREAD_CHANGED, update)
    window.addEventListener('focus', update)
    window.addEventListener('online', update)
    document.addEventListener('visibilitychange', update)
    return () => {
      cancelled = true; window.clearInterval(timer)
      window.removeEventListener(SUPPORT_UNREAD_CHANGED, update)
      window.removeEventListener('focus', update); window.removeEventListener('online', update)
      document.removeEventListener('visibilitychange', update)
    }
  }, [user?.id])
  const count = unread.userId === user?.id ? unread.count : 0
  return <span className="support-unread-announcement" role="status" aria-live="polite" aria-atomic="true">
    <span className={`support-unread-badge${count === 0 ? ' support-unread-badge--empty' : ''}`} title={count === 0 ? 'All support messages are read' : `${count} unread support ${count === 1 ? 'message' : 'messages'}`}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/></svg>
      <span aria-hidden="true">{count > 99 ? '99+' : count}</span><span className="support-unread-sr">{count} unread support {count === 1 ? 'message' : 'messages'}</span>
    </span>
  </span>
}
