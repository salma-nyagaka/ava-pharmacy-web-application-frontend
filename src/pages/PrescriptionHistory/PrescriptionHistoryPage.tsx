import { useAuth } from '../../context/AuthContext'
import PrescriptionClarificationChat from '../../components/PrescriptionClarificationChat'
import { buildClarificationThread } from '../../utils/prescriptionConversation'
import { preferredScrollBehavior } from '../../utils/motion'
import Dialog from '../../components/Dialog/Dialog'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { PrescriptionItem, PrescriptionRecord } from '../../data/prescriptions'
import { resolveMediaUrl } from '../../lib/apiClient'
import { prescriptionService } from '../../services/prescriptionService'
import '../../styles/pages/PrescriptionHistoryPage.css'

const PAGE_SIZE = 8

function PrescriptionDetailIcon({ name }: { name: 'prescription' | 'medicine' | 'file' | 'information' | 'clock' | 'check' | 'attention' | 'close' | 'upload' | 'arrow' }) {
  const paths = {
    prescription: <><path d="M9 4H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2h-3" /><rect x="9" y="2" width="6" height="4" rx="1" /><path d="M9 12h6M12 9v6M9 18h6" /></>,
    medicine: <><path d="m10 4-6 6a5.7 5.7 0 0 0 8 8l6-6a5.7 5.7 0 0 0-8-8Z" /><path d="m7 7 8 8" /></>,
    file: <><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9Z" /><path d="M14 3v6h6M8 13h8M8 17h5" /></>,
    information: <><circle cx="12" cy="12" r="9" /><path d="M12 11v6M12 7h.01" /></>,
    clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
    check: <><circle cx="12" cy="12" r="9" /><path d="m8 12 3 3 5-6" /></>,
    attention: <><path d="m10.3 4-8 14a2 2 0 0 0 1.7 3h16a2 2 0 0 0 1.7-3l-8-14a2 2 0 0 0-3.4 0Z" /><path d="M12 9v4M12 17h.01" /></>,
    close: <path d="m6 6 12 12M6 18 18 6" />,
    upload: <><path d="M12 16V3m-5 5 5-5 5 5M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" /></>,
    arrow: <path d="M5 12h14m-5-5 5 5-5 5" />,
  }
  return <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">{paths[name]}</svg>
}

function prescriptionUpdate(rx: PrescriptionRecord) {
  if (rx.status === 'Clarification') return {
    label: 'Please reply', tone: 'attention',
    help: 'Your pharmacist needs more information. Read their message and send a reply.',
  }
  if (rx.status === 'Pending') return {
    label: 'Being checked', tone: 'waiting',
    help: 'Your pharmacist will review your prescription. You do not need to do anything now.',
  }
  if (rx.status === 'Rejected') return {
    label: 'Not approved', tone: 'attention',
    help: 'Your pharmacist could not approve this prescription. Open the details to read their message.',
  }
  if (rx.dispatchStatus === 'Delivered') return {
    label: 'Delivered', tone: 'success', help: 'Your medicines have been delivered.',
  }
  if (rx.dispatchStatus === 'Dispatched') return {
    label: 'On the way', tone: 'success', help: 'Your medicines are on the way to you.',
  }
  if (rx.dispatchStatus === 'Packed' || rx.dispatchStatus === 'Queued') return {
    label: 'Preparing medicines', tone: 'waiting', help: 'The pharmacy is preparing your medicines.',
  }
  if (hasUnpaidApprovedItems(rx)) return {
    label: 'Ready to order', tone: 'success', help: 'Your prescription is approved. You can now order your medicines.',
  }
  if (rx.items.length > 0 && rx.items.every((item) => item.isPaidFor)) return {
    label: 'Paid', tone: 'success', help: 'Your medicines have been paid for. The pharmacy will update you when they are ready.',
  }
  return {
    label: 'Approved', tone: 'success', help: 'Your prescription is approved. The pharmacy will let you know when your medicines are ready to order.',
  }
}

function formatPrescriptionDate(value: string) {
  const parsed = new Date(`${value}T12:00:00`)
  if (Number.isNaN(parsed.getTime())) return value
  return parsed.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
}

function medicineDetails(item: PrescriptionItem) {
  return [
    { label: 'Dose', value: item.dose && item.dose !== '-' ? item.dose : '' },
    { label: 'How often', value: item.frequency && item.frequency !== '-' ? item.frequency : '' },
    { label: 'Duration', value: item.duration && item.duration !== '-' ? item.duration : '' },
    { label: 'Quantity', value: item.qty > 0 ? String(item.qty) : '' },
  ].filter((detail) => detail.value)
}

function prescriptionTitle(rx: PrescriptionRecord) {
  const medicines = rx.items.filter((item) => item.name !== 'Pending pharmacist review')
  if (medicines.length === 0) return 'Prescription for review'
  return medicines.map((item) => item.productName || item.name).join('; ')
}

function formatFileLabel(value: string, index: number) {
  const cleaned = value.split('?')[0]
  const name = cleaned.split('/').filter(Boolean).pop()
  if (!name) return `Prescription file ${index + 1}`
  try {
    return decodeURIComponent(name)
  } catch {
    return name
  }
}

function hasUnpaidApprovedItems(rx: PrescriptionRecord) {
  return rx.status === 'Approved' && rx.items.some((item) => !item.isPaidFor && item.backendId && (item.productId || item.variantId))
}

function PrescriptionHistoryPage() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const targetPrescription = searchParams.get('prescription')
  const openedNotificationTarget = useRef<string | null>(null)
  const cardRefs = useRef<Record<string, HTMLElement | null>>({})
  const [prescriptions, setPrescriptions] = useState<PrescriptionRecord[]>([])
  const [activeRx, setActiveRx] = useState<PrescriptionRecord | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [loadAttempt, setLoadAttempt] = useState(0)
  const [message, setMessage] = useState('')
  const [isAddingItemId, setIsAddingItemId] = useState<number | null>(null)
  const [isAddingPrescriptionId, setIsAddingPrescriptionId] = useState<string | null>(null)
  const [currentPage, setCurrentPage] = useState(1)
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({})
  const [sendingReplyId, setSendingReplyId] = useState<number | null>(null)

  useEffect(() => {
    let isMounted = true
    setIsLoading(true)
    setLoadError('')
    void prescriptionService
      .list({ scope: 'patient' })
      .then((response) => {
        if (isMounted) setPrescriptions(response.data)
      })
      .catch(() => {
        if (isMounted) setLoadError('Unable to load your prescriptions right now.')
      })
      .finally(() => {
        if (isMounted) setIsLoading(false)
      })
    return () => {
      isMounted = false
    }
  }, [loadAttempt])

  useEffect(() => {
    let isMounted = true
    const refresh = () => {
      void prescriptionService.list({ scope: 'patient' }).then((response) => {
        if (isMounted) setPrescriptions(response.data)
      }).catch(() => undefined)
    }
    const intervalId = window.setInterval(refresh, 10000)
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') refresh()
    }
    document.addEventListener('visibilitychange', handleVisibilityChange)
    return () => {
      isMounted = false
      window.clearInterval(intervalId)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
    }
  }, [])


  useEffect(() => {
    if (!activeRx) return
    const updated = prescriptions.find((rx) => rx.id === activeRx.id)
    if (updated && updated !== activeRx) {
      setActiveRx(updated)
    }
  }, [prescriptions, activeRx])

  const totalPages = Math.max(1, Math.ceil(prescriptions.length / PAGE_SIZE))
  const visiblePage = Math.min(currentPage, totalPages)
  const pageStart = (visiblePage - 1) * PAGE_SIZE
  const pagedPrescriptions = useMemo(() => prescriptions.slice(pageStart, pageStart + PAGE_SIZE), [prescriptions, pageStart])

  useEffect(() => {
    if (!targetPrescription || openedNotificationTarget.current === targetPrescription) return
    const targetIndex = prescriptions.findIndex((rx) => String(rx.backendId) === targetPrescription || rx.id === targetPrescription)
    if (targetIndex >= 0) {
      setCurrentPage(Math.floor(targetIndex / PAGE_SIZE) + 1)
    }
  }, [prescriptions, targetPrescription])

  useEffect(() => {
    if (!targetPrescription || openedNotificationTarget.current === targetPrescription) return
    const match = pagedPrescriptions.find((rx) => String(rx.backendId) === targetPrescription || rx.id === targetPrescription)
    if (!match) return
    openedNotificationTarget.current = targetPrescription
    setActiveRx(match)
    window.requestAnimationFrame(() => {
      cardRefs.current[match.id]?.scrollIntoView({ behavior: preferredScrollBehavior(), block: 'center' })
    })
  }, [pagedPrescriptions, targetPrescription])

  const handleAddApprovedItem = async (prescriptionId: string, itemId?: number, name?: string) => {
    if (!itemId) {
      setMessage('The pharmacy is still preparing this medicine. Please try again later.')
      return
    }
    setIsAddingItemId(itemId)
    try {
      await prescriptionService.addApprovedItemToCart(prescriptionId, itemId)
      setMessage(`${name || 'Item'} added to cart.`)
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Unable to add approved item to cart.')
    } finally {
      setIsAddingItemId(null)
    }
  }

  const handleAddApprovedPrescription = async (rx: PrescriptionRecord, proceedToCheckout = false) => {
    const eligibleItems = rx.items.filter((item) => !item.isPaidFor && item.backendId && (item.productId || item.variantId))
    if (rx.status !== 'Approved' || eligibleItems.length === 0) {
      setMessage('There are no medicines ready to order from this prescription yet.')
      return
    }

    setIsAddingPrescriptionId(rx.id)
    try {
      for (const item of eligibleItems) {
        await prescriptionService.addApprovedItemToCart(rx.id, item.backendId as number)
      }
      setMessage(`${eligibleItems.length} prescribed medicine${eligibleItems.length === 1 ? '' : 's'} added to cart.`)
      if (proceedToCheckout) navigate(`/cart?prescription=${encodeURIComponent(rx.id)}`)
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Unable to add the approved prescription to cart.')
    } finally {
      setIsAddingPrescriptionId(null)
    }
  }

  const handleReplySubmit = async (rx: PrescriptionRecord, reply: string, files: File[]) => {
    if (!rx.backendId) throw new Error('This prescription is not synced yet. Please try again shortly.')
    setSendingReplyId(rx.backendId)
    try {
      if (files.length) {
        await prescriptionService.resubmit(rx.backendId, files, reply)
      } else {
        await prescriptionService.replyToClarification(rx.backendId, reply)
      }
      const response = await prescriptionService.list({ scope: 'patient' })
      setPrescriptions(response.data)
      setMessage('Your response has been sent to the pharmacy team.')
    } finally {
      setSendingReplyId(null)
    }
  }

  const isBusy = isAddingItemId !== null || isAddingPrescriptionId !== null || sendingReplyId !== null

  const renderClarificationPanel = (rx: PrescriptionRecord) => {
    if (buildClarificationThread(rx).length === 0 && rx.status !== 'Clarification') return null
    return (
      <PrescriptionClarificationChat currentUser={user}
        key={rx.id}
        prescription={rx}
        viewer="patient"
        readOnly={isAddingItemId !== null || isAddingPrescriptionId !== null}
        value={replyDrafts[rx.id] || ''}
        onChange={(value) => setReplyDrafts((current) => ({ ...current, [rx.id]: value }))}
        onSend={(reply, files) => handleReplySubmit(rx, reply, files)}
      />
    )
  }

  const targetMatches = (rx: PrescriptionRecord) => Boolean(targetPrescription) && (String(rx.backendId) === targetPrescription || rx.id === targetPrescription)
  const activeUpdate = activeRx ? prescriptionUpdate(activeRx) : null
  const hasPrescriptionInformation = Boolean(activeRx && (activeRx.notes || (activeRx.doctor && activeRx.doctor !== 'Doctor not specified')))
  const hasPrescriptionSidebar = Boolean(activeRx && (activeRx.files.length > 0 || hasPrescriptionInformation))

  return (
    <div className="rx-page">
      <header className="rx-header">
        <div className="rx-header__intro">
          <span className="rx-header__icon"><PrescriptionDetailIcon name="prescription" /></span>
          <div>
            <h1>My prescriptions</h1>
            <p>Manage your medicines and follow updates from your pharmacist.</p>
          </div>
        </div>
        <Link className="btn btn--primary" to="/prescriptions"><PrescriptionDetailIcon name="upload" />Upload a prescription</Link>
      </header>

      {!activeRx && message && <p className="rx-feedback" role="status">{message}</p>}
      {isLoading && <div className="rx-empty" role="status"><span className="rx-empty__icon"><PrescriptionDetailIcon name="clock" /></span><p>Loading your prescriptions…</p></div>}
      {!isLoading && loadError && (
        <div className="rx-empty" role="alert">
          <p>{loadError}</p>
          <button className="btn btn--outline" type="button" onClick={() => setLoadAttempt((attempt) => attempt + 1)}>Try again</button>
        </div>
      )}
      {!isLoading && !loadError && pagedPrescriptions.length === 0 && (
        <div className="rx-empty">
          <span className="rx-empty__icon"><PrescriptionDetailIcon name="prescription" /></span>
          <h2>No prescriptions yet</h2>
          <p>Your prescriptions and pharmacy updates will appear here after your first upload.</p>
        </div>
      )}

      {!isLoading && !loadError && pagedPrescriptions.length > 0 && (
        <section className="rx-history" aria-labelledby="rx-history-heading">
          <div className="rx-history__heading">
            <h2 id="rx-history-heading">Prescription history <span>{prescriptions.length}</span></h2>
            <span>Updates from your pharmacy</span>
          </div>
          <div className="rx-list">
          {pagedPrescriptions.map((rx) => {
            const update = prescriptionUpdate(rx)
            const canOrder = hasUnpaidApprovedItems(rx)
            return (
              <article key={rx.id} className={`rx-card${rx.status === 'Clarification' ? ' rx-card--reply' : ''}${targetMatches(rx) ? ' rx-card--target' : ''}`} ref={(node) => { cardRefs.current[rx.id] = node }} aria-labelledby={`rx-title-${rx.id}`}>
                <div className="rx-card__main">
                  <span className="rx-card__icon"><PrescriptionDetailIcon name="prescription" /></span>
                  <div className="rx-card__summary">
                    <div className="rx-card__meta"><span className="rx-card__reference">{rx.id}</span><time dateTime={rx.submitted}>{formatPrescriptionDate(rx.submitted)}</time></div>
                    <h3 id={`rx-title-${rx.id}`}>{prescriptionTitle(rx)}</h3>
                  </div>
                </div>
                <div className="rx-card__aside">
                  <span className={`rx-status rx-status--${update.tone}`}><PrescriptionDetailIcon name={update.tone === 'success' ? 'check' : update.tone === 'attention' ? 'attention' : 'clock'} />{update.label}</span>
                  <div className="rx-card__actions">
                    <button className={`btn ${rx.status === 'Clarification' ? 'btn--primary' : 'btn--outline'}`} type="button" onClick={() => { setMessage(''); setActiveRx(rx) }} aria-label={`${rx.status === 'Clarification' ? 'Reply for' : 'View details for'} ${rx.id}`}>
                      {rx.status === 'Clarification' ? 'Reply' : 'View details'}<PrescriptionDetailIcon name="arrow" />
                    </button>
                    {canOrder && (
                      <button className="btn btn--primary" type="button" disabled={isBusy} onClick={() => void handleAddApprovedPrescription(rx, true)}>
                        {isAddingPrescriptionId === rx.id ? 'Adding…' : 'Order medicines'}
                      </button>
                    )}
                  </div>
                </div>
                <p className={`rx-card__note rx-card__note--${update.tone}`}><PrescriptionDetailIcon name={update.tone === 'attention' ? 'attention' : 'information'} />{update.help}</p>
              </article>
            )
          })}
          </div>
        </section>
      )}

      {!isLoading && !loadError && prescriptions.length > PAGE_SIZE && (
        <nav className="rx-pagination" aria-label="Prescription pages">
          <span>Showing {pageStart + 1}–{Math.min(pageStart + PAGE_SIZE, prescriptions.length)} of {prescriptions.length}</span>
          <div>
            <button className="btn btn--outline" type="button" onClick={() => setCurrentPage(visiblePage - 1)} disabled={visiblePage === 1}>Previous</button>
            <span>Page {visiblePage} of {totalPages}</span>
            <button className="btn btn--outline" type="button" onClick={() => setCurrentPage(visiblePage + 1)} disabled={visiblePage === totalPages}>Next</button>
          </div>
        </nav>
      )}

      {activeRx && activeUpdate && (
        <div className="rx-dialog-overlay" onClick={() => { if (!isBusy) setActiveRx(null) }}>
          <Dialog onClose={() => setActiveRx(null)} busy={isBusy} className="rx-dialog" onClick={(event) => event.stopPropagation()}>
            <header className="rx-dialog__header">
              <div className="rx-dialog__title">
                <span className="rx-dialog__icon"><PrescriptionDetailIcon name="prescription" /></span>
                <div>
                  <h2>Prescription details</h2>
                  <p><span className="rx-dialog__reference">{activeRx.id}</span><span>Submitted <time dateTime={activeRx.submitted}>{formatPrescriptionDate(activeRx.submitted)}</time></span></p>
                </div>
              </div>
              <button className="rx-dialog__close" type="button" aria-label="Close prescription details" disabled={isBusy} onClick={() => setActiveRx(null)}><PrescriptionDetailIcon name="close" /></button>
            </header>
            <div className="rx-dialog__body">
              <div className={`rx-update rx-update--${activeUpdate.tone}`}>
                <span className="rx-update__icon"><PrescriptionDetailIcon name={activeUpdate.tone === 'success' ? 'check' : activeUpdate.tone === 'attention' ? 'attention' : 'clock'} /></span>
                <div><strong>{activeUpdate.label}</strong><p>{activeUpdate.help}</p></div>
              </div>
              {message && <p className="rx-feedback" role="status">{message}</p>}
              {renderClarificationPanel(activeRx)}
              <div className={`rx-detail-grid${hasPrescriptionSidebar ? '' : ' rx-detail-grid--single'}`}>
                <section className="rx-detail-section" aria-labelledby="rx-medicines-heading">
                  <div className="rx-section-heading"><h3 id="rx-medicines-heading"><PrescriptionDetailIcon name="medicine" />Your medicines</h3><span className="rx-section-count">{activeRx.items.length}</span></div>
                  {activeRx.items.length === 0 ? <p>Your pharmacist will add medicine details after checking your prescription.</p> : (
                    <ul className="rx-medicines">
                      {activeRx.items.map((item, index) => (
                        <li key={`${item.backendId || item.name}-${index}`}>
                          <div className="rx-medicine-details">
                            <div className="rx-medicine-title"><span className="rx-medicine-number" aria-hidden="true">{String(index + 1).padStart(2, '0')}</span><h4>{item.name === 'Pending pharmacist review' ? 'Medicine details are being checked' : item.productName || item.name}</h4></div>
                            {medicineDetails(item).length > 0 && <dl className="rx-medicine-facts">{medicineDetails(item).map((detail) => <div key={detail.label}><dt>{detail.label}</dt><dd>{detail.value}</dd></div>)}</dl>}
                            {item.administrationRoute && <p>How to take it: {item.administrationRoute}</p>}
                            {item.instructions && <p>{item.instructions}</p>}
                            {item.isRefill && item.refillInterval && <p>Refill reminder every {item.refillInterval} {item.refillUnit}</p>}
                          </div>
                          <div className="rx-medicine-footer">{item.isPaidFor ? <span className="rx-status rx-status--success"><PrescriptionDetailIcon name="check" />Paid</span> : activeRx.status === 'Approved' && (item.productId || item.variantId) && item.backendId ? (
                            <button className="btn btn--outline" type="button" disabled={isBusy} onClick={() => void handleAddApprovedItem(activeRx.id, item.backendId, item.productName || item.name)}>
                              {isAddingItemId === item.backendId ? 'Adding…' : 'Add to cart'}
                            </button>
                          ) : <span className="rx-medicine-note"><PrescriptionDetailIcon name={activeRx.status === 'Rejected' || activeRx.status === 'Clarification' ? 'attention' : 'clock'} />{activeRx.status === 'Rejected' ? 'Not approved' : activeRx.status === 'Clarification' ? 'Waiting for your reply' : 'Being checked by the pharmacy'}</span>}</div>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
                {hasPrescriptionSidebar && (
                  <aside className="rx-detail-column" aria-label="Prescription documents and information">
                    {activeRx.files.length > 0 && (
                      <section className="rx-detail-section rx-document-section" aria-labelledby="rx-files-heading">
                        <div className="rx-section-heading"><h3 id="rx-files-heading"><PrescriptionDetailIcon name="file" />Prescription files</h3><span className="rx-section-count">{activeRx.files.length}</span></div>
                        <div className="rx-files">
                          {activeRx.files.map((file, index) => {
                            const fileName = formatFileLabel(file, index)
                            const extension = fileName.match(/\.([a-z0-9]{2,5})$/i)?.[1].toUpperCase() || 'FILE'
                            return <a key={`${file}-${index}`} href={resolveMediaUrl(file) || file} target="_blank" rel="noreferrer" title={fileName}>
                              <span className={`rx-file-icon${extension === 'PDF' ? ' rx-file-icon--pdf' : ''}`} aria-hidden="true"><PrescriptionDetailIcon name="file" /><span>{extension}</span></span>
                              <span className="rx-file-details"><span className="rx-file-name">{fileName}</span><small>File {index + 1} · {extension === 'FILE' ? 'Document' : extension}</small></span>
                              <span className="rx-files__hint">View<span className="visually-hidden"> file {index + 1} (opens in a new tab)</span></span>
                            </a>
                          })}
                        </div>
                        <p className="rx-files-caption">Files open in a new tab.</p>
                      </section>
                    )}
                    {hasPrescriptionInformation && (
                      <section className="rx-detail-section" aria-labelledby="rx-information-heading">
                        <div className="rx-section-heading"><h3 id="rx-information-heading"><PrescriptionDetailIcon name="information" />Prescription information</h3></div>
                        <div className="rx-prescription-information">
                          {activeRx.doctor && activeRx.doctor !== 'Doctor not specified' && <dl><div><dt>Prescribing doctor</dt><dd>{activeRx.doctor}</dd></div></dl>}
                          {activeRx.notes && <div className="rx-prescription-notes"><span>Additional notes</span><p className="rx-note">{activeRx.notes}</p></div>}
                        </div>
                      </section>
                    )}
                  </aside>
                )}
              </div>
            </div>
            {hasUnpaidApprovedItems(activeRx) && (
              <footer className="rx-dialog__footer">
                <p>Choose delivery and payment on the next screens.</p>
                <button className="btn btn--primary" type="button" disabled={isBusy} onClick={() => void handleAddApprovedPrescription(activeRx, true)}>
                  {isAddingPrescriptionId === activeRx.id ? 'Adding medicines…' : 'Order medicines'}
                </button>
              </footer>
            )}
          </Dialog>
        </div>
      )}
    </div>
  )
}

export default PrescriptionHistoryPage
