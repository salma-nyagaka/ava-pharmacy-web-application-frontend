import { isOwnChatMessage } from '../../utils/chatMessageOwnership'
import { useSupportRead } from '../../hooks/useSupportRead'
import { Link, useSearchParams } from 'react-router-dom'
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { useAuth } from '../../context/AuthContext'
import { supportService } from '../../services/supportService'
import type { SupportTicket } from '../../data/support'
import '../../styles/pages/AccountSupportPage.css'

const statusClass = (value: string) => value.toLowerCase().replace(/ /g, '-')
export default function AccountSupportPage() {
  const { user } = useAuth()
  const [params, setParams] = useSearchParams()
  const selected = Number(params.get('ticket')) || null
  const [tickets, setTickets] = useState<SupportTicket[]>([])
  const [loaded, setLoaded] = useState(false); const [loadError, setLoadError] = useState('')
  const [error, setError] = useState(''); const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false); const [refreshing, setRefreshing] = useState(false)
  const [subject, setSubject] = useState(''); const [channel, setChannel] = useState(params.get('reference') ? 'order' : 'other')
  const [reference, setReference] = useState(params.get('reference') || '')
  const [description, setDescription] = useState(''); const [reply, setReply] = useState('')
  const [search, setSearch] = useState(''); const [filter, setFilter] = useState('all')
  const [composing, setComposing] = useState(!selected)
  const pending = useRef(false); const loading = useRef(false)
  const headingRef = useRef<HTMLHeadingElement>(null)
  const chatRef = useRef<HTMLDivElement>(null)
  const followLatest = useRef(true)
  const lastChat = useRef<number | null>(null)
  const load = useCallback(async () => {
    if (loading.current) return
    loading.current = true
    try { setTickets((await supportService.list()).data.filter(ticket => ticket.email.toLowerCase() === user?.email?.toLowerCase())); setLoadError('') }
    catch { setLoadError('Unable to refresh your support requests. Your current conversation is still shown. Please try again.') }
    finally { loading.current = false; setLoaded(true) }
  }, [user?.email])
  useEffect(() => {
    void load()
    const update = () => { if (document.visibilityState === 'visible' && !pending.current) void load() }
    const timer = window.setInterval(update, 15000)
    window.addEventListener('focus', update); window.addEventListener('online', update)
    return () => { window.clearInterval(timer); window.removeEventListener('focus', update); window.removeEventListener('online', update) }
  }, [load])
  useEffect(() => { setReply(''); setError(''); setNotice(''); setComposing(!selected) }, [selected])
  const ticket = tickets.find(item => item.backendId === selected)
  useSupportRead(composing ? null : ticket?.backendId, Math.max(0, ...(ticket?.notes.map(note => note.id || 0) ?? [])))
  useEffect(() => {
    const history = chatRef.current
    if (!history || !ticket || composing) return
    if (lastChat.current !== ticket.backendId || followLatest.current) {
      history.scrollTop = history.scrollHeight
      followLatest.current = true
    }
    lastChat.current = ticket.backendId
  }, [ticket?.backendId, ticket?.notes.length, composing])
  const visible = tickets.filter(item => (filter === 'all' || item.status === filter) && `${item.id} ${item.subject} ${item.referenceId}`.toLowerCase().includes(search.toLowerCase()))
  const activeCount = tickets.filter(item => item.status !== 'Resolved').length
  function choose(item: SupportTicket) {
    setComposing(false)
    setParams(current => { const next = new URLSearchParams(current); next.set('ticket', String(item.backendId)); return next })
    window.setTimeout(() => headingRef.current?.focus(), 0)
  }
  function startNew() { setComposing(true); setError(''); setNotice('') }
  async function create(event: FormEvent) {
    event.preventDefault(); if (pending.current || !subject.trim() || !description.trim()) return
    pending.current = true; setBusy(true); setError(''); setNotice('')
    try {
      const created = await supportService.create({ subject: subject.trim(), channel, reference_id: reference.trim() })
      // Retain the created ticket even if its initial message cannot be saved.
      setTickets(current => [created, ...current.filter(item => item.backendId !== created.backendId)])
      setParams(current => { const next = new URLSearchParams(current); next.set('ticket', String(created.backendId)); return next })
      setComposing(false); setSubject(''); setReference('')
      try { const updated = await supportService.reply(created.backendId, description.trim()); setTickets(current => current.map(item => item.backendId === updated.backendId ? updated : item)); setDescription(''); setNotice(`Request ${created.id} submitted. You can follow replies here.`) }
      catch { setReply(description); setDescription(''); setError(`Request ${created.id} was created, but your message was not saved. It is preserved below; send it again without creating another request.`) }
      await load(); window.setTimeout(() => headingRef.current?.focus(), 0)
    } catch { setError('Your request could not be created. Your details are saved on this page; please try again.') }
    finally { pending.current = false; setBusy(false) }
  }
  async function send(event: FormEvent) {
    event.preventDefault(); if (!ticket || pending.current || !reply.trim()) return
    pending.current = true; followLatest.current = true; setBusy(true); setError(''); setNotice('')
    try { const updated = await supportService.reply(ticket.backendId, reply.trim()); setTickets(current => current.map(item => item.backendId === updated.backendId ? updated : item)); setReply(''); await load(); setNotice('Your reply has been sent.') }
    catch { setError('Your reply was not saved. Please try again; your message is still here.') }
    finally { pending.current = false; setBusy(false) }
  }
  async function refresh() { if (refreshing) return; setRefreshing(true); await load(); setRefreshing(false) }
  return <section className="asupport">
    <header className="asupport-header"><div><p className="asupport-eyebrow">WE’RE HERE TO HELP</p><h1>Support centre</h1><p>Ask a question and follow your requests in one place.</p></div><button className="asupport-button asupport-button--primary" onClick={startNew} disabled={busy}>+ New request</button></header>
    <div className="asupport-shortcuts"><Link to="/account/orders"><span aria-hidden="true">↗</span><div><strong>Track an order</strong><small>View payment and delivery updates</small></div></Link><Link to="/faqs"><span aria-hidden="true">?</span><div><strong>Find a quick answer</strong><small>Browse frequently asked questions</small></div></Link><div className="asupport-summary"><strong>{loaded ? activeCount : '…'}</strong><div><span>Active requests</span><small>{loaded ? `${tickets.filter(item => item.status === 'Resolved').length} resolved` : 'Loading your history'}</small></div></div></div>
    {loadError && <div className="asupport-alert" role="alert">{loadError}<button onClick={() => void refresh()} disabled={refreshing}>Try again</button></div>}
    <div className="asupport-layout">
      <aside className="asupport-card asupport-requests" aria-label="Your support requests"><div className="asupport-section-head"><h2>Your requests <span>{tickets.length}</span></h2><button className="asupport-text-button" onClick={() => void refresh()} disabled={refreshing || busy}>{refreshing ? 'Refreshing…' : 'Refresh'}</button></div>
        <label className="asupport-search"><span className="asupport-sr-only">Search requests</span><input type="search" placeholder="Search subject or reference" value={search} onChange={event => setSearch(event.target.value)}/></label>
        <label className="asupport-filter"><span>Status</span><select value={filter} onChange={event => setFilter(event.target.value)}><option value="all">All requests</option><option>Open</option><option>In Progress</option><option>Resolved</option></select></label>
        <div className="asupport-ticket-list">{!loaded ? <p className="asupport-empty" role="status">Loading requests…</p> : visible.length ? visible.map(item => <button key={item.backendId} className={`asupport-ticket ${!composing && selected === item.backendId ? 'is-selected' : ''}`} aria-pressed={!composing && selected === item.backendId} onClick={() => choose(item)} disabled={busy}><span className="asupport-ticket-meta"><span>{item.id}</span><span className={`asupport-status asupport-status--${statusClass(item.status)}`}>{item.status}</span></span><strong>{item.subject}</strong><span className="asupport-ticket-footer">{item.channel} · {item.createdAt}</span></button>) : <div className="asupport-empty"><strong>{tickets.length ? 'No matching requests' : 'No requests yet'}</strong><p>{tickets.length ? 'Try another search or status.' : 'Your conversations with our team will appear here.'}</p></div>}</div>
        <p className="asupport-refresh-note">Replies refresh automatically every 15 seconds.</p>
      </aside>
      <section className={`asupport-card asupport-detail${!composing && ticket ? ' asupport-detail--chat' : ''}`} aria-label="Support conversation or new request">
        {composing ? <><div className="asupport-section-head"><div><h2>How can we help?</h2><p>Tell us what happened so our team can assist you.</p></div></div>
          <form onSubmit={event => void create(event)} className="asupport-form" aria-busy={busy}><fieldset disabled={busy}>
            <div className="asupport-form-row"><label>Topic<select value={channel} onChange={event => setChannel(event.target.value)}><option value="other">General question</option><option value="order">Order or payment</option><option value="prescription">Prescription</option><option value="consultation">Consultation</option></select></label><label>Related reference <small>(optional)</small><input maxLength={50} value={reference} onChange={event => setReference(event.target.value)} placeholder={channel === 'order' ? 'e.g. ORD-DA6453AB' : 'Order, prescription or booking reference'}/></label></div>
            <label>Subject<input required maxLength={500} value={subject} onChange={event => setSubject(event.target.value)} placeholder="Briefly describe what you need help with"/></label>
            <label>Your message<textarea required rows={6} maxLength={10000} value={description} onChange={event => setDescription(event.target.value)} placeholder="Include the details that will help us understand your request."/></label>
            <p className="asupport-privacy">Never share passwords, M-Pesa PINs or full card details.</p>
            {error && <p className="asupport-alert" role="alert">{error}</p>}
            <div className="asupport-form-actions">{ticket && <button type="button" className="asupport-button" onClick={() => setComposing(false)}>Back to conversation</button>}<button className="asupport-button asupport-button--primary" disabled={busy || !subject.trim() || !description.trim()}>{busy ? 'Submitting…' : 'Submit request'}</button></div>
          </fieldset></form>
        </> : ticket ? <>
          <header className="asupport-conversation-head"><div><p className="asupport-eyebrow">{ticket.id} · {ticket.channel}</p><h2 tabIndex={-1} ref={headingRef}>{ticket.subject}</h2><p>Created {ticket.createdAt}{ticket.referenceId && ` · Reference: ${ticket.referenceId}`}</p></div><div className="asupport-conversation-tools"><span className={`asupport-status asupport-status--${statusClass(ticket.status)}`}>{ticket.status}</span><button type="button" className="asupport-text-button" onClick={() => { followLatest.current = true; if (chatRef.current) chatRef.current.scrollTop = chatRef.current.scrollHeight }}>Latest messages ↓</button></div></header>
          {ticket.status === 'Resolved' && <p className="asupport-resolved">This request is marked resolved. If you still need help, reply below.</p>}
          <div className="asupport-messages" ref={chatRef} tabIndex={0} role="log" aria-label="Conversation" onScroll={() => { const history = chatRef.current; if (history) followLatest.current = history.scrollHeight - history.scrollTop - history.clientHeight < 80 }}>{ticket.notes.filter(note => !note.isInternal).length ? ticket.notes.filter(note => !note.isInternal).map((note, index) => <article key={`${note.time}-${index}`} data-chat-side={isOwnChatMessage(note.authorId, user?.id, note.author, user?.name) ? 'outgoing' : 'incoming'} className={`asupport-message ${isOwnChatMessage(note.authorId, user?.id, note.author, user?.name) ? 'asupport-message--own' : ''}`}><div><strong>{isOwnChatMessage(note.authorId, user?.id, note.author, user?.name) ? 'You' : note.author}</strong><span>{note.time}</span></div><p>{note.message}</p></article>) : <div className="asupport-empty"><strong>Your request has been received</strong><p>Add any helpful details below. Replies from our team will appear here.</p></div>}</div>
          {notice && <p className="asupport-notice" role="status">{notice}</p>}{error && <p className="asupport-alert" role="alert">{error}</p>}
          <form onSubmit={event => void send(event)} className="asupport-reply" aria-busy={busy}><label htmlFor="support-reply">Your reply</label><textarea id="support-reply" rows={4} maxLength={10000} required readOnly={busy} value={reply} onChange={event => setReply(event.target.value)} placeholder="Write a message to our support team…"/><div><span>Keep all updates in this conversation.</span><button className="asupport-button asupport-button--primary" disabled={busy || !reply.trim()}>{busy ? 'Sending…' : 'Send reply'}</button></div></form>
        </> : <div className="asupport-empty asupport-empty--conversation"><span aria-hidden="true">☰</span><h2>{selected && loaded ? 'Request unavailable' : 'Your conversations, together'}</h2><p>{selected && loaded ? 'This request could not be found in your account. Select another request or create a new one.' : 'Select a request to read replies and send updates.'}</p><button className="asupport-button asupport-button--primary" onClick={startNew}>Create a request</button></div>}
      </section>
    </div>
  </section>
}
