import LabPaymentPanel from '../../components/Lab/LabPaymentPanel'
import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  LabRequest,
  downloadLabResultFile,
  fetchMyLabRequests,
  issueLabCollectionCode,
  updateLabRequest,
} from '../../services/labService'
import '../../styles/pages/AccountLabTestsPage.css'

type FilterTab = 'All' | 'Active' | 'Completed' | 'Cancelled'

type LabRequestStatus = LabRequest['status']

const FILTER_TABS: readonly FilterTab[] = ['All', 'Active', 'Completed', 'Cancelled']

const STATUS_CFG: Record<LabRequestStatus, { color: string; bg: string; step: number }> = {
  awaiting_sample: { color: '#d97706', bg: 'rgba(217,119,6,0.1)', step: 0 },
  sample_collected: { color: '#0f766e', bg: 'rgba(15,118,110,0.1)', step: 1 },
  samples_sent: { color: '#2563eb', bg: 'rgba(37,99,235,0.1)', step: 2 },
  sample_received: { color: '#0f766e', bg: 'rgba(15,118,110,0.1)', step: 3 },
  processing: { color: '#2563eb', bg: 'rgba(37,99,235,0.1)', step: 4 },
  result_ready: { color: '#7c3aed', bg: 'rgba(124,58,237,0.1)', step: 5 },
  completed: { color: '#16a34a', bg: 'rgba(22,163,74,0.1)', step: 6 },
  cancelled: { color: '#dc2626', bg: 'rgba(220,38,38,0.1)', step: -1 },
}

const CATEGORY_COLORS: Record<string, string> = {
  blood: '#ef4444',
  cardiac: '#ec4899',
  infectious: '#f59e0b',
  wellness: '#10b981',
  metabolic: '#8b5cf6',
}

const LAB_STEPS = ['Awaiting sample', 'Collected', 'Sent to lab', 'Received at lab', 'Processing', 'Results ready', 'Completed']

function formatDateTime(value?: string | null) {
  if (!value) return '-'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '-'
  return date.toLocaleString('en-KE', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function formatPrice(price: number) {
  return `KSh ${price.toLocaleString()}`
}

function sortRequests(items: LabRequest[]) {
  return [...items].sort((a, b) => new Date(b.requestedAt).getTime() - new Date(a.requestedAt).getTime())
}

function buildWaitingCopy(request: LabRequest) {
  if (request.status === 'cancelled') {
    return 'This lab request has been cancelled.'
  }
  if (request.status === 'awaiting_sample') {
    return `We are waiting to receive your sample${request.scheduledAt ? ` on ${formatDateTime(request.scheduledAt)}` : ''}.`
  }
  if (request.status === 'sample_collected') {
    return 'Your sample has been collected. AVA is arranging delivery to the laboratory.'
  }
  if (request.status === 'samples_sent') return 'Your sample is on the way to the laboratory.'
  if (request.status === 'sample_received') return 'The laboratory has received your sample. Your technician will begin processing it shortly.'
  if (request.status === 'processing') {
    return 'Your sample is being processed by the lab team. Results will be uploaded once verified.'
  }
  if (request.status === 'result_ready') {
    return 'Your result is ready for review and will remain available in your account.'
  }
  return 'This request is currently being handled by the lab team.'
}

function AccountLabTestsPage() {
  const [requests, setRequests] = useState<LabRequest[]>([])
  const [activeFilter, setActiveFilter] = useState<FilterTab>('All')
  const [expandedId, setExpandedId] = useState<number | null>(() => Number(new URLSearchParams(window.location.search).get('request')) || null)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState('')
  const [collectionCodes, setCollectionCodes] = useState<Record<number, { code: string; expiresAt: string }>>({})
  const [codeLoadingId, setCodeLoadingId] = useState<number | null>(null)

  useEffect(() => {
    let isMounted = true

    let refreshing = false
    const loadRequests = async (silent = false) => {
      if (refreshing) return
      refreshing = true
      if (!silent) { setIsLoading(true); setError('') }
      try {
        const data = await fetchMyLabRequests()
        if (!isMounted) return
        setRequests(sortRequests(data))
      } catch {
        if (!isMounted) return
        if (!silent) setError('Unable to load your lab requests right now.')
      } finally {
        refreshing = false
        if (isMounted && !silent) setIsLoading(false)
      }
    }

    void loadRequests()
    const refresh = () => { if (document.visibilityState === 'visible') void loadRequests(true) }
    const timer = window.setInterval(refresh, 15000)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
      isMounted = false
    }
  }, [])

  const filtered = useMemo(() => {
    if (activeFilter === 'All') return requests
    if (activeFilter === 'Completed') return requests.filter((request) => request.status === 'completed')
    if (activeFilter === 'Cancelled') return requests.filter((request) => request.status === 'cancelled')
    return requests.filter((request) => !['completed', 'cancelled'].includes(request.status))
  }, [activeFilter, requests])

  const counts = useMemo(() => ({
    All: requests.length,
    Active: requests.filter((request) => !['completed', 'cancelled'].includes(request.status)).length,
    Completed: requests.filter((request) => request.status === 'completed').length,
    Cancelled: requests.filter((request) => request.status === 'cancelled').length,
  }), [requests])

  const toggle = (id: number) => setExpandedId((prev) => (prev === id ? null : id))

  const [cancelId, setCancelId] = useState<number | null>(null)
  const [cancelling, setCancelling] = useState(false)
  const cancelRequest = async (request: LabRequest) => {
    setCancelling(true)
    setError('')
    try {
      const updated = await updateLabRequest(request.id, { status: 'cancelled' })
      setRequests((current) => current.map((item) => item.id === updated.id ? updated : item))
      setCancelId(null)
    } catch { setError('Unable to cancel this request. Contact your coordinator if collection has started or payment is recorded.') }
    finally { setCancelling(false) }
  }

  const generateCollectionCode = async (request: LabRequest) => {
    setCodeLoadingId(request.id)
    setError('')
    try {
      const issued = await issueLabCollectionCode(request.id)
      setCollectionCodes((current) => ({ ...current, [request.id]: issued }))
      setRequests((current) => current.map((item) => item.id === request.id
        ? { ...item, collectionCodeActive: true, collectionCodeExpiresAt: issued.expiresAt }
        : item))
    } catch (requestError) {
      const data = (requestError as { response?: { data?: { detail?: string; error?: { details?: { detail?: string } } } } })?.response?.data
      setError(data?.detail || data?.error?.details?.detail || 'Unable to generate the collection verification code.')
    } finally {
      setCodeLoadingId(null)
    }
  }

  return (
    <div className="alt-page">
        <div className="alt-header">
          <div>
            <p className="alt-header__eyebrow">My Account</p>
            <h1 className="alt-header__title">Lab Tests</h1>
            <p className="alt-header__sub">Track clinician-ordered tests, sample progress, payments, and uploaded results.</p>
          </div>
          <div className="alt-header__actions">
            <Link to="/consultation" className="btn btn--primary btn--sm">Consult a doctor</Link>
          </div>
        </div>

        <div className="alt-tabs">
          {FILTER_TABS.map((tab) => (
            <button
              key={tab}
              type="button"
              className={`alt-tab${activeFilter === tab ? ' alt-tab--active' : ''}`}
              onClick={() => setActiveFilter(tab)}
            >
              {tab}
              <span className="alt-tab__count">{counts[tab]}</span>
            </button>
          ))}
        </div>

        {error && (
          <div className="alt-empty" style={{ marginBottom: '1.5rem' }}>
            <p className="alt-empty__title">Unable to load lab requests</p>
            <p className="alt-empty__sub">{error}</p>
          </div>
        )}

        {isLoading ? (
          <div className="alt-empty">
            <p className="alt-empty__title">Loading lab requests…</p>
            <p className="alt-empty__sub">Please wait while we fetch your lab history.</p>
          </div>
        ) : filtered.length === 0 ? (
          <div className="alt-empty">
            <div className="alt-empty__icon">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
                <path d="M9 3H5a2 2 0 0 0-2 2v4m6-6h10a2 2 0 0 1 2 2v4M9 3v18m0 0h10a2 2 0 0 0 2-2v-4M9 21H5a2 2 0 0 1-2-2v-4m0 0h18"/>
              </svg>
            </div>
            <p className="alt-empty__title">No lab tests found</p>
            <p className="alt-empty__sub">Tests ordered by your doctor or paediatrician will appear here.</p>
            <Link to="/consultation" className="btn btn--primary btn--sm" style={{ marginTop: '0.75rem' }}>
              Consult a doctor
            </Link>
          </div>
        ) : (
          <ul className="alt-list">
            {filtered.map((request) => {
              const status = STATUS_CFG[request.status]
              const categoryColor = CATEGORY_COLORS[request.testCategory] ?? '#6366f1'
              const isExpanded = expandedId === request.id

              return (
                <li key={request.id} className="alt-card">
                  <button
                    type="button"
                    className="alt-card__header"
                    onClick={() => toggle(request.id)}
                    aria-expanded={isExpanded}
                    aria-controls={`lab-request-${request.id}`}
                  >
                    <div className="alt-card__left">
                      <div className="alt-card__icon" style={{ background: `${categoryColor}18`, color: categoryColor }}>
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                          <path d="M9 3H5a2 2 0 0 0-2 2v4m6-6h10a2 2 0 0 1 2 2v4M9 3v18m0 0h10a2 2 0 0 0 2-2v-4M9 21H5a2 2 0 0 1-2-2v-4m0 0h18"/>
                        </svg>
                      </div>
                      <div className="alt-card__meta">
                        <div className="alt-card__name-row">
                          <span className="alt-card__name">{request.testName || 'Lab request'}</span>
                          <span className="alt-card__category" style={{ background: `${categoryColor}18`, color: categoryColor }}>
                            {request.testCategoryLabel}
                          </span>
                        </div>
                        <p className="alt-card__detail">
                          {request.reference} · Requested {formatDateTime(request.requestedAt)}
                          {request.orderingDoctor ? ` · ${request.orderingDoctor}` : ''}
                        </p>
                        <p className="alt-card__price-row">
                          <span className="alt-card__price">{formatPrice(request.testPrice)}</span>
                          <span className="alt-card__payment" style={{ color: request.paymentStatus === 'paid' ? '#16a34a' : '#d97706' }}>
                            {request.paymentStatusLabel}
                          </span>
                        </p>
                      </div>
                    </div>

                    <div className="alt-card__right">
                      <span className="alt-card__status" style={{ color: status.color, background: status.bg }}>
                        {request.statusLabel}
                      </span>
                      {request.result?.isAbnormal && <span className="alt-card__flag">⚠ Review</span>}
                      <svg
                        className={`alt-card__chevron${isExpanded ? ' alt-card__chevron--open' : ''}`}
                        viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"
                      >
                        <path d="M6 9l6 6 6-6"/>
                      </svg>
                    </div>
                  </button>

                  {isExpanded && (
                    <div className="alt-card__body" id={`lab-request-${request.id}`}>
                      <LabPaymentPanel request={request} />
                      {request.status === 'awaiting_sample' && request.paymentStatus === 'pending' && (
                        <div className="alt-cancel-actions">
                          {cancelId === request.id ? <>
                            <p>Cancel this unpaid lab request?</p>
                            <button type="button" disabled={cancelling} onClick={() => { void cancelRequest(request) }}>Confirm cancellation</button>
                            <button type="button" disabled={cancelling} onClick={() => setCancelId(null)}>Keep request</button>
                          </> : <button type="button" onClick={() => setCancelId(request.id)}>Cancel request</button>}
                        </div>
                      )}
                      {request.status !== 'cancelled' && (
                        <div className="alt-track">
                          {LAB_STEPS.map((label, index) => {
                            const isDone = index <= status.step
                            const isActive = index === status.step
                            return (
                              <div key={label} className={`alt-track__step${isDone ? ' alt-track__step--done' : ''}${isActive ? ' alt-track__step--active' : ''}`}>
                                <div className="alt-track__node">
                                  {index < status.step && (
                                    <svg viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="2.5">
                                      <path d="M2 6l3 3 5-5"/>
                                    </svg>
                                  )}
                                  {isActive && <div className="alt-track__dot" />}
                                </div>
                                <span className="alt-track__label">{label}</span>
                              </div>
                            )
                          })}
                        </div>
                      )}

                      {request.channel === 'collection' && request.status === 'awaiting_sample' && (
                        <div className="alt-result alt-collection">
                          <div className="alt-result__header">
                            <div className="alt-result__title-row"><span className="alt-result__title">Home sample collection</span></div>
                            <p className="alt-result__date">Laboratory: {request.laboratoryName || 'Awaiting assignment'} · Rider: {request.riderDispatchedAt ? 'Dispatched' : 'Awaiting dispatch'}</p>
                          </div>
                          {collectionCodes[request.id] ? (
                            <div>
                              <p className="alt-result__summary" style={{ fontSize: '2rem', letterSpacing: '.35rem', fontWeight: 800 }}>{collectionCodes[request.id].code}</p>
                              <p>Share this code with AVA admin only after the rider arrives and identifies themselves. It expires {formatDateTime(collectionCodes[request.id].expiresAt)}.</p>
                            </div>
                          ) : (
                            <p>{request.collectionCodeActive ? 'A code is already active. Generate a new one if you no longer have it.' : !request.riderDispatchedAt ? 'AVA is arranging your rider. You can generate a code after dispatch, once the rider arrives.' : 'Your rider has been dispatched. Generate a code only when they arrive, then share it with AVA admin to confirm collection.'}</p>
                          )}
                          <div className="alt-result__actions">
                            <button className="btn btn--primary btn--sm" type="button" disabled={!request.riderDispatchedAt || codeLoadingId === request.id} onClick={() => { void generateCollectionCode(request) }}>
                              {codeLoadingId === request.id ? 'Generating…' : request.collectionCodeActive ? 'Generate new code' : 'Generate collection code'}
                            </button>
                          </div>
                        </div>
                      )}

                      {request.result ? (
                        <div className={`alt-result${request.result.isAbnormal ? ' alt-result--abnormal' : ''}`}>
                          <div className="alt-result__header">
                            <div className="alt-result__title-row">
                              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/>
                                <polyline points="22 4 12 14.01 9 11.01"/>
                              </svg>
                              <span className="alt-result__title">Test result</span>
                              {request.result.isAbnormal && <span className="alt-result__abnormal-badge">⚠ Needs attention</span>}
                            </div>
                            <p className="alt-result__date">
                              Uploaded {formatDateTime(request.result.uploadedAt)}
                              {request.result.reviewedByName ? ` · Reviewed by ${request.result.reviewedByName}` : ''}
                            </p>
                          </div>

                          <p className="alt-result__summary">{request.result.summary}</p>

                          {request.result.flags.length > 0 && (
                            <div className="alt-result__flags">
                              <p className="alt-result__flags-label">Flagged values</p>
                              <div className="alt-result__flags-list">
                                {request.result.flags.map((flag) => (
                                  <span key={flag} className="alt-result__flag-chip">{flag}</span>
                                ))}
                              </div>
                            </div>
                          )}

                          <div className="alt-result__recommendation">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                              <circle cx="12" cy="12" r="10"/>
                              <line x1="12" y1="8" x2="12" y2="12"/>
                              <line x1="12" y1="16" x2="12.01" y2="16"/>
                            </svg>
                            <p>{request.result.recommendation || 'No recommendation recorded yet.'}</p>
                          </div>

                          <div className="alt-result__actions">
                            {request.result.file && (
                              <button className="btn btn--outline btn--sm" type="button" onClick={() => { void downloadLabResultFile(request.result!) }}>
                                Download result file
                              </button>
                            )}
                            <Link to="/doctor-consultation" className="btn btn--primary btn--sm">
                              Discuss with a doctor
                            </Link>
                          </div>
                        </div>
                      ) : (
                        <div className="alt-no-result">
                          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
                            <circle cx="12" cy="12" r="10"/>
                            <polyline points="12 6 12 12 16 14"/>
                          </svg>
                          <p>{buildWaitingCopy(request)}</p>
                        </div>
                      )}
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        )}

        <div className="alt-cta">
          <div className="alt-cta__icon">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
              <path d="M9 3H5a2 2 0 0 0-2 2v4m6-6h10a2 2 0 0 1 2 2v4M9 3v18m0 0h10a2 2 0 0 0 2-2v-4M9 21H5a2 2 0 0 1-2-2v-4m0 0h18"/>
            </svg>
          </div>
          <div>
            <h3>Need a new lab test?</h3>
            <p>Your doctor or paediatrician can order tests during a consultation. Track the request and view results here.</p>
          </div>
          <Link to="/consultation" className="btn btn--primary alt-cta__btn">Consult a doctor</Link>
        </div>
    </div>
  )
}

export default AccountLabTestsPage
