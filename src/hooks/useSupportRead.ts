import { useEffect } from 'react'
import { useAuth } from '../context/AuthContext'
import { supportService } from '../services/supportService'

export const SUPPORT_UNREAD_CHANGED = 'ava:support-unread-changed'

export function useSupportRead(ticketId?: number | null, throughNoteId?: number) {
  const { user } = useAuth()
  useEffect(() => {
    if (!user || !ticketId || !throughNoteId) return
    let cancelled = false
    let pending = false
    let completed = false
    const markRead = async () => {
      if (cancelled || completed || pending || document.visibilityState !== 'visible') return
      pending = true
      try {
        await supportService.markRead(ticketId, throughNoteId)
        completed = true
        if (!cancelled) window.dispatchEvent(new Event(SUPPORT_UNREAD_CHANGED))
      } catch { /* Keep the badge unread and retry after reconnecting. */ }
      finally { pending = false }
    }
    void markRead()
    const update = () => { void markRead() }
    const timer = window.setInterval(update, 15000)
    document.addEventListener('visibilitychange', update)
    window.addEventListener('online', update)
    return () => { cancelled = true; window.clearInterval(timer); document.removeEventListener('visibilitychange', update); window.removeEventListener('online', update) }
  }, [user?.id, ticketId, throughNoteId])
}
