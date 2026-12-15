import PrescriptionClarificationChat from '../../components/PrescriptionClarificationChat'
import { buildClarificationThread } from '../../utils/prescriptionConversation'
import { useSearchParams } from 'react-router-dom'
import PrescriptionVerificationPanel from '../../components/PrescriptionVerificationPanel'
import { useAdminRecordStats } from '../../hooks/useAdminRecordStats'
import { formatStatus } from '../../utils/formatStatus'
import Dialog from '../../components/Dialog/Dialog'
import { useEffect, useMemo, useState } from 'react'
import { useAuth } from '../../context/AuthContext'
import { logAdminAction } from '../../data/adminAudit'
import { DispatchStatus, PrescriptionRecord, PrescriptionStatus } from '../../data/prescriptions'
import { prescriptionService } from '../../services/prescriptionService'
import '../../styles/admin/AdminShared.css'
import '../../styles/admin/shared/AdminEntityManagement.css'
import '../../styles/admin/PrescriptionManagement.css'

const DISPATCH_STEPS: DispatchStatus[] = ['Not started', 'Queued', 'Packed', 'Dispatched', 'Delivered']

function PrescriptionManagement() {
  const { user } = useAuth()
  const [params, setParams] = useSearchParams()
  const overdueOnly = params.get('overdue') === '1'
  const [prescriptions, setPrescriptions] = useState<PrescriptionRecord[]>([])
  const [searchTerm, setSearchTerm] = useState('')
  const initialStatus = params.get('status') as PrescriptionStatus
  const [selectedStatus, setSelectedStatus] = useState<'all' | PrescriptionStatus>(['Pending', 'Approved', 'Clarification', 'Rejected'].includes(initialStatus) ? initialStatus : 'all')
  const [selectedDispatch, setSelectedDispatch] = useState<'all' | DispatchStatus>('all')
  const [selectedPharmacist, setSelectedPharmacist] = useState('all')
  const [currentPage, setCurrentPage] = useState(1)
  const [activeRx, setActiveRx] = useState<PrescriptionRecord | null>(null)
  const [overrideStatus, setOverrideStatus] = useState<PrescriptionStatus>('Approved')
  const [overrideReason, setOverrideReason] = useState('')
  const [showOverride, setShowOverride] = useState(false)
  const [showClarificationInput, setShowClarificationInput] = useState(false)
  const [clarificationNote, setClarificationNote] = useState('')
  const [isClarifying, setIsClarifying] = useState(false)

  useEffect(() => {
    void prescriptionService.list().then((r) => setPrescriptions(r.data))
  }, [])

  useEffect(() => {
    if (!activeRx) return
    const timer = window.setInterval(() => {
      void prescriptionService.list().then((response) => setPrescriptions(response.data)).catch(() => undefined)
    }, 5000)
    return () => window.clearInterval(timer)
  }, [activeRx?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { setCurrentPage(1) }, [searchTerm, selectedStatus, selectedDispatch, selectedPharmacist])

  useEffect(() => {
    if (!activeRx) return
    const updated = prescriptions.find((p) => p.id === activeRx.id)
    setActiveRx(updated ?? null)
  }, [prescriptions]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!activeRx) { setShowOverride(false); return }
    setOverrideStatus(activeRx.status)
    setOverrideReason('')
    setShowClarificationInput(false)
    setClarificationNote('')
  }, [activeRx?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const updateRx = async (id: string, updates: Partial<PrescriptionRecord>, auditAction: string) => {
    const r = await prescriptionService.update(id, updates, auditAction)
    setPrescriptions(r.data)
    logAdminAction({ action: auditAction, entity: 'Prescription', entityId: id, detail: auditAction })
  }

  const actor = user?.name ?? 'Staff'

  const handleApprove = () => {
    if (!activeRx) return
    void updateRx(activeRx.id, { status: 'Approved', pharmacist: actor }, `Approved by ${actor}`)
  }

  const handleClarification = async (note: string) => {
    if (!activeRx || isClarifying) return
    const trimmed = note.trim()
    if (!trimmed) return
    setIsClarifying(true)
    try {
      if (activeRx.backendId) {
        const response = await prescriptionService.adminClarification(activeRx.backendId, trimmed)
        setPrescriptions((current) => current.map((rx) => rx.id === response.data.id ? response.data : rx))
        logAdminAction({ action: 'Clarification requested', entity: 'Prescription', entityId: activeRx.id, detail: trimmed })
      } else {
        await updateRx(activeRx.id, { status: 'Clarification', dispatchStatus: 'Not started', pharmacist: actor, notes: trimmed, clarificationMessage: trimmed }, `Clarification requested by ${actor}: ${trimmed}`)
      }
    } finally {
      setIsClarifying(false)
    }
  }

  const handleReject = () => {
    if (!activeRx) return
    void updateRx(activeRx.id, { status: 'Rejected', dispatchStatus: 'Not started', pharmacist: actor }, `Rejected by ${actor}`)
  }

  const handleOverride = () => {
    if (!activeRx) return
    const updates: Partial<PrescriptionRecord> = { status: overrideStatus }
    if (overrideStatus !== 'Approved') updates.dispatchStatus = 'Not started'
    void updateRx(activeRx.id, updates, `Override: ${overrideStatus}${overrideReason ? ' · ' + overrideReason : ''}`)
    setShowOverride(false)
  }

  const advanceDispatch = () => {
    if (!activeRx) return
    const idx = DISPATCH_STEPS.indexOf(activeRx.dispatchStatus)
    const next = DISPATCH_STEPS[idx + 1]
    if (next) void updateRx(activeRx.id, { dispatchStatus: next }, `Dispatch: ${next}`)
  }

  const filteredPrescriptions = useMemo(() => {
    const q = searchTerm.trim().toLowerCase()
    return prescriptions.filter((rx) => {
      if (selectedStatus !== 'all' && rx.status !== selectedStatus) return false
      if (overdueOnly && (rx.status !== 'Pending' || !rx.submittedAt || new Date(rx.submittedAt).getTime() > Date.now() - 86400000)) return false
      if (selectedDispatch !== 'all' && rx.dispatchStatus !== selectedDispatch) return false
      if (selectedPharmacist !== 'all' && rx.pharmacist !== selectedPharmacist) return false
      if (!q) return true
      return [rx.id, rx.patient, rx.pharmacist, rx.doctor].some((v) => v.toLowerCase().includes(q))
    })
  }, [prescriptions, searchTerm, selectedStatus, selectedDispatch, selectedPharmacist, overdueOnly])

  const PAGE_SIZE = 8
  const totalPages = Math.max(1, Math.ceil(filteredPrescriptions.length / PAGE_SIZE))
  const pagedPrescriptions = filteredPrescriptions.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE)

  const { count: databaseCount } = useAdminRecordStats('prescriptions', 'all', prescriptions)


  const dispatchStepIndex = activeRx ? DISPATCH_STEPS.indexOf(activeRx.dispatchStatus) : -1
  const nextDispatch = activeRx && dispatchStepIndex < DISPATCH_STEPS.length - 1 ? DISPATCH_STEPS[dispatchStepIndex + 1] : null

  const statusClass = (status: PrescriptionStatus) =>
    status === 'Approved' ? 'admin-status--success'
    : status === 'Pending' ? 'admin-status--warning'
    : status === 'Clarification' ? 'admin-status--warning'
    : 'admin-status--danger'

  const isImageFile = (f: string) =>
    f.startsWith('data:image') || /\.(jpg|jpeg|png|gif|webp)$/i.test(f)

  const isPdfFile = (f: string) =>
    f.startsWith('data:application/pdf') || /\.pdf$/i.test(f)

  return (
    <div className="category-management admin-page">
      <div className="category-management__header">
        <div>

            <h1>Prescription Management</h1>
          <p className="px-subtitle">Review, approve, and track prescription fulfilment.</p>
        </div>

      </div>

      {/* Stats */}
      <div className="cm-kpi-grid">
        <div className="cm-kpi-card" onClick={() => setSelectedStatus('Pending')} role="button" tabIndex={0} style={{ cursor: 'pointer' }}>
          <div className="cm-kpi-card__icon cm-kpi-card__icon--amber">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" width="18" height="18"><circle cx="12" cy="12" r="10"/><polyline points="12,6 12,12 16,14"/></svg>
          </div>
          <div className="cm-kpi-card__body">
            <span className="cm-kpi-card__label">Pending</span>
            <strong className="cm-kpi-card__value cm-kpi-card__value--amber">{databaseCount('pending')}</strong>
          </div>
        </div>
        <div className="cm-kpi-card" onClick={() => setSelectedStatus('Approved')} role="button" tabIndex={0} style={{ cursor: 'pointer' }}>
          <div className="cm-kpi-card__icon cm-kpi-card__icon--green">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" width="18" height="18"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>
          </div>
          <div className="cm-kpi-card__body">
            <span className="cm-kpi-card__label">Approved</span>
            <strong className="cm-kpi-card__value cm-kpi-card__value--green">{databaseCount('approved')}</strong>
          </div>
        </div>
        <div className="cm-kpi-card" onClick={() => setSelectedStatus('Clarification')} role="button" tabIndex={0} style={{ cursor: 'pointer' }}>
          <div className="cm-kpi-card__icon cm-kpi-card__icon--blue">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" width="18" height="18"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
          </div>
          <div className="cm-kpi-card__body">
            <span className="cm-kpi-card__label">Clarification</span>
            <strong className="cm-kpi-card__value">{databaseCount('clarification')}</strong>
          </div>
        </div>
        <div className="cm-kpi-card" onClick={() => setSelectedStatus('Rejected')} role="button" tabIndex={0} style={{ cursor: 'pointer' }}>
          <div className="cm-kpi-card__icon cm-kpi-card__icon--red">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" width="18" height="18"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>
          </div>
          <div className="cm-kpi-card__body">
            <span className="cm-kpi-card__label">Rejected</span>
            <strong className="cm-kpi-card__value cm-kpi-card__value--red">{databaseCount('rejected')}</strong>
          </div>
        </div>
        <div className="cm-kpi-card">
          <div className="cm-kpi-card__icon cm-kpi-card__icon--teal">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" width="18" height="18"><path d="M5 12h14"/><path d="m12 5 7 7-7 7"/></svg>
          </div>
          <div className="cm-kpi-card__body">
            <span className="cm-kpi-card__label">In Transit</span>
            <strong className="cm-kpi-card__value">{databaseCount('inTransit')}</strong>
          </div>
        </div>
      </div>

      {/* Pending banner */}
      {Number(databaseCount('pending')) > 0 && (
        <div className="px-pending-banner">
          <span>⏳ <strong>{databaseCount('pending')}</strong> prescription{Number(databaseCount('pending')) > 1 ? 's' : ''} awaiting review</span>
          <button className="px-pending-banner__btn" type="button" onClick={() => setSelectedStatus('Pending')}>
            Filter pending →
          </button>
        </div>
      )}

      {overdueOnly && <div className="px-pending-banner" role="status"><span>Pending prescriptions waiting over 24 hours.</span><button type="button" className="cm-clear-filter" onClick={() => setParams(current => { const next = new URLSearchParams(current); next.delete('overdue'); return next })}>Show all pending prescriptions</button></div>}
      {/* Filters */}
      <div className="cm-toolbar">
        <div className="cm-toolbar__right" style={{ marginLeft: 'auto' }}>
          <div className="cm-search-box">
            <svg className="cm-search-box__icon" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden><circle cx="9" cy="9" r="5.75" /><path d="M13.5 13.5L17 17" strokeLinecap="round" /></svg>
            <input aria-label="Search by ID, patient, doctor, pharmacist" type="search" placeholder="Search by ID, patient, doctor, pharmacist…" value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)} />
          </div>
          <select aria-label="Filter by status" className="cm-filter-select" value={selectedStatus} onChange={(e) => setSelectedStatus(e.target.value as 'all' | PrescriptionStatus)}>
            <option value="all">All statuses</option>
            <option value="Pending">Pending</option>
            <option value="Approved">Approved</option>
            <option value="Clarification">Clarification</option>
            <option value="Rejected">Rejected</option>
          </select>
          <select aria-label="Filter by dispatch status" className="cm-filter-select" value={selectedDispatch} onChange={(e) => setSelectedDispatch(e.target.value as 'all' | DispatchStatus)}>
            <option value="all">All dispatch stages</option>
            {DISPATCH_STEPS.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
          <select aria-label="Filter by pharmacist" className="cm-filter-select" value={selectedPharmacist} onChange={(e) => setSelectedPharmacist(e.target.value)}>
            <option value="all">All handlers</option>
            <option value="Unassigned">Unhandled</option>
          </select>
          {selectedStatus !== 'all' && (
            <button className="cm-clear-filter" type="button" onClick={() => setSelectedStatus('all')}>Clear filter</button>
          )}
        </div>
      </div>

      {/* Table */}
      <div className="cm-panel">
        <div className="cm-table-wrap">
        <table className="cm-table">
          <thead>
            <tr>
              <th>ID</th>
              <th>Patient · Doctor</th>
              <th>Handled by</th>
              <th>Status</th>
              <th>Dispatch</th>
              <th>Submitted</th>
              <th className="cm-th-actions">Actions</th>
            </tr>
          </thead>
          <tbody>
            {pagedPrescriptions.map((rx) => (
              <tr key={rx.id} className={rx.status === 'Pending' ? 'px-row--pending' : ''}>
                <td><span className="px-rx-id">{rx.id}</span></td>
                <td>
                  <p className="px-patient">{rx.patient}</p>
                  <p className="px-doctor-name">{rx.doctor || '-'}</p>
                </td>
                <td>
                  <span className={rx.pharmacist === 'Unassigned' ? 'px-unassigned' : 'px-pharmacist'}>{rx.pharmacist}</span>
                </td>
                <td>
                  <span className={`admin-status ${statusClass(rx.status)}`}>{formatStatus(rx.status)}</span>
                </td>
                <td><span className="admin-status admin-status--info">{rx.dispatchStatus}</span></td>
                <td className="px-date">{rx.submitted}</td>
                <td>
                  <div className="cm-row-actions">
                    <button className="cm-row-btn cm-row-btn--edit" type="button" onClick={() => setActiveRx(rx)}>Review</button>
                  </div>
                </td>
              </tr>
            ))}
            {filteredPrescriptions.length === 0 && (
              <tr><td colSpan={7} className="prescription-empty">No prescriptions match your filters.</td></tr>
            )}
          </tbody>
        </table>
        </div>
      </div>

      {/* Pagination */}
      {filteredPrescriptions.length > PAGE_SIZE && (
        <div className="prescription-pagination">
          <button className="pagination__button" type="button" onClick={() => setCurrentPage((p) => Math.max(1, p - 1))} disabled={currentPage === 1}>Prev</button>
          <div className="pagination__pages">
            {Array.from({ length: totalPages }, (_, i) => i + 1).map((page) => (
              <button key={page} className={`pagination__page ${page === currentPage ? 'pagination__page--active' : ''}`} type="button" onClick={() => setCurrentPage(page)}>{page}</button>
            ))}
          </div>
          <button className="pagination__button" type="button" onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))} disabled={currentPage === totalPages}>Next</button>
        </div>
      )}

      {/* ── Prescription Detail Modal ── */}
      {activeRx && (
        <div className="modal-overlay" onClick={() => { if (!isClarifying) setActiveRx(null) }}>
          <Dialog busy={isClarifying} onClose={() => { if (!isClarifying) setActiveRx(null) }} className="px-modal" onClick={(e) => e.stopPropagation()}>

            {/* Modal header */}
            <div className="px-modal__header">
              <div className="px-modal__header-left">
                <span className="px-modal__rx-id">{activeRx.id}</span>
                <span className={`admin-status ${statusClass(activeRx.status)}`}>{formatStatus(activeRx.status)}</span>
                {activeRx.pharmacist !== 'Unassigned' && (
                  <span className="px-modal__assigned-pill">Fulfilled by {activeRx.pharmacist}</span>
                )}
              </div>
              <div className="px-modal__header-right">
                <span className="px-modal__submitted">Submitted {activeRx.submitted}</span>
                <button aria-label="Close dialog" className="modal__close" type="button" onClick={() => { if (!isClarifying) setActiveRx(null) }}>×</button>
              </div>
            </div>

            {/* Two-panel body */}
            <div className="px-modal__body">

              {/* ── Left: prescription content ── */}
              <div className="px-modal__left">

                {/* Patient & doctor */}
                <div className="px-detail-row">
                  <div className="px-detail-cell">
                    <span className="px-info-label">Patient</span>
                    <span className="px-info-value">{activeRx.patient}</span>
                  </div>
                  <div className="px-detail-cell">
                    <span className="px-info-label">Prescribing doctor</span>
                    <span className="px-info-value">{activeRx.doctor || '-'}</span>
                  </div>
                </div>

                {activeRx.backendId && <PrescriptionVerificationPanel id={activeRx.backendId} onSaved={async () => {
                  const response = await prescriptionService.list()
                  setPrescriptions(response.data)
                }} />}

                {/* Files with preview */}
                {activeRx.files.length > 0 && (
                  <div className="px-modal__section">
                    <p className="px-section-label">Prescription documents</p>
                    <div className="px-doc-list">
                      {activeRx.files.map((f, i) => (
                        isImageFile(f) ? (
                          <div key={i} className="px-doc-preview">
                            <img src={f} alt={`Prescription document ${i + 1}`} className="px-doc-img" />
                            <a href={f} download={`prescription-doc-${i + 1}`} className="px-doc-download">↓ Download</a>
                          </div>
                        ) : (
                          <div key={i} className="px-doc-card">
                            <div className="px-doc-card__icon">
                              {isPdfFile(f) ? (
                                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#dc2626" strokeWidth="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/><polyline points="10 9 9 9 8 9"/></svg>
                              ) : (
                                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#4338ca" strokeWidth="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>
                              )}
                            </div>
                            <span className="px-doc-card__name">
                              {f.length > 60 || f.startsWith('data:') ? `Document ${i + 1}` : f}
                            </span>
                            <a href={f} download={`prescription-doc-${i + 1}`} className="px-doc-card__view">Download</a>
                          </div>
                        )
                      ))}
                    </div>
                  </div>
                )}

                {/* Items */}
                {activeRx.items.length > 0 && (
                  <div className="px-modal__section">
                    <p className="px-section-label">Prescribed items</p>
                    <div className="px-items-list">
                      {activeRx.items.map((item) => (
                        <div key={item.name} className="px-item">
                          <div>
                            <p className="px-item__name">{item.name}</p>
                            <p className="px-item__meta">{item.dose} · {item.frequency}</p>
                            {(item.variantName || item.variantSku) && (
                              <p className="px-item__variant">
                                {item.variantName || 'Selected variant'}{item.variantSku ? ` · SKU ${item.variantSku}` : ''}
                              </p>
                            )}
                          </div>
                          <span className="px-item__qty">Qty {item.qty}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Notes */}
                {activeRx.notes && (
                  <div className="px-modal__section">
                    <p className="px-section-label">Patient notes</p>
                    <p className="px-notes-text">{activeRx.notes}</p>
                  </div>
                )}

                {/* Fulfilled by */}
                {activeRx.pharmacist !== 'Unassigned' && (
                  <div className="px-modal__section">
                    <p className="px-section-label">Fulfilled by</p>
                    <p className="px-fulfilled-by">
                      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>
                      {activeRx.pharmacist}
                    </p>
                  </div>
                )}
              </div>

              {/* ── Right: workflow panel ── */}
              <div className="px-modal__right">

                {/* Decision */}
                <div className="px-workflow-section">
                  <p className="px-section-label">Decision</p>
                  <div className="px-decision-btns">
                    <button
                      className={`px-decision-btn px-decision-btn--approve ${activeRx.status === 'Approved' ? 'px-decision-btn--active' : ''}`}
                      type="button"
                      disabled={isClarifying}
                      onClick={handleApprove}
                    >
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><polyline points="20 6 9 17 4 12"/></svg>
                      Approve
                    </button>
                    <button
                      className={`px-decision-btn px-decision-btn--clarify ${activeRx.status === 'Clarification' ? 'px-decision-btn--active' : ''}`}
                      type="button"
                      disabled={isClarifying}
                      aria-expanded={showClarificationInput || activeRx.status === 'Clarification' || buildClarificationThread(activeRx).length > 0}
                      onClick={() => setShowClarificationInput(true)}
                    >
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
                      Clarification
                    </button>
                    <button
                      className={`px-decision-btn px-decision-btn--reject ${activeRx.status === 'Rejected' ? 'px-decision-btn--active' : ''}`}
                      type="button"
                      disabled={isClarifying}
                      onClick={handleReject}
                    >
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
                      Reject
                    </button>
                  </div>

                  {(showClarificationInput || activeRx.status === 'Clarification' || buildClarificationThread(activeRx).length > 0) && (
                    <PrescriptionClarificationChat currentUser={user} key={activeRx.id} prescription={activeRx} viewer="staff" value={clarificationNote} onChange={setClarificationNote} onSend={handleClarification} focusComposer={showClarificationInput} />
                  )}
                </div>

                {/* Dispatch */}
                {activeRx.status === 'Approved' && (
                  <div className="px-workflow-section">
                    <p className="px-section-label">Dispatch progress</p>
                    <div className="px-stepper">
                      {DISPATCH_STEPS.map((step, i) => (
                        <div key={step} className={`px-step ${i <= dispatchStepIndex ? 'px-step--done' : ''} ${i === dispatchStepIndex ? 'px-step--active' : ''}`}>
                          <div className="px-step__track">
                            {i > 0 && <div className={`px-step__line px-step__line--left ${i <= dispatchStepIndex ? 'px-step__line--done' : ''}`} />}
                            <div className="px-step__dot">
                              {i < dispatchStepIndex && <span className="px-step__check">✓</span>}
                            </div>
                            {i < DISPATCH_STEPS.length - 1 && <div className={`px-step__line px-step__line--right ${i < dispatchStepIndex ? 'px-step__line--done' : ''}`} />}
                          </div>
                          <span className="px-step__label">{step}</span>
                        </div>
                      ))}
                    </div>
                    {nextDispatch ? (
                      <button className="btn btn--primary btn--sm px-advance-btn" type="button" onClick={advanceDispatch}>
                        Mark as {nextDispatch} →
                      </button>
                    ) : (
                      <p className="px-delivered-msg">✓ Delivered to patient</p>
                    )}
                  </div>
                )}

                {/* Override */}
                <div className="px-workflow-section px-workflow-section--override">
                  <button className="px-override-toggle" type="button" onClick={() => setShowOverride((p) => !p)}>
                    {showOverride ? '▲ Hide override' : '▼ Override decision'}
                  </button>
                  {showOverride && (
                    <div className="px-override-fields">
                      <div className="form-group">
                        <label htmlFor="field-prescriptionmanagement-494-26009">New status</label>
                        <select id="field-prescriptionmanagement-494-26009" value={overrideStatus} onChange={(e) => setOverrideStatus(e.target.value as PrescriptionStatus)}>
                          <option value="Approved">Approved</option>
                          <option value="Pending">Pending</option>
                          <option value="Clarification">Clarification</option>
                          <option value="Rejected">Rejected</option>
                        </select>
                      </div>
                      <div className="form-group">
                        <label htmlFor="field-prescriptionmanagement-503-26668">Justification</label>
                        <input id="field-prescriptionmanagement-503-26668" type="text" placeholder="Reason…" value={overrideReason} onChange={(e) => setOverrideReason(e.target.value)} />
                      </div>
                      <button className="btn btn--primary btn--sm" type="button" onClick={handleOverride}>Apply override</button>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Footer */}
            <div className="px-modal__footer">
              <button className="btn btn--outline btn--sm" type="button" onClick={() => { if (!isClarifying) setActiveRx(null) }}>Close</button>
            </div>
          </Dialog>
        </div>
      )}
    </div>
  )
}

export default PrescriptionManagement
