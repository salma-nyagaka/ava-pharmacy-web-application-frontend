import PrescriptionClarificationChat from '../../components/PrescriptionClarificationChat'
import { buildClarificationThread } from '../../utils/prescriptionConversation'
import { fetchProducts, type Product } from '../../services/productService'
import { preferredScrollBehavior } from '../../utils/motion'
import Dialog from '../../components/Dialog/Dialog'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { TurnstileChallenge } from '../../components/Security/TurnstileChallenge'
import { useAuth } from '../../context/AuthContext'
import { PrescriptionRecord, PrescriptionStatus } from '../../data/prescriptions'
import { resolveMediaUrl } from '../../lib/apiClient'
import { prescriptionService, type PrescriptionUploadItem } from '../../services/prescriptionService'
import { mergePrescriptionFiles } from '../../utils/prescriptionFiles'
import { isBotChallengeEnabled } from '../../services/botProtectionService'
import '../../styles/pages/ConsultationPage.css'
import '../../styles/pages/AccountConsultationsPage.css'
import '../../styles/pages/PrescriptionHistoryPage.css'
import '../../styles/pages/PrescriptionUploadPage.css'

type SourceFilter = 'all' | 'upload' | 'doctor' | 'pediatrician'
type StatusFilter = 'all' | PrescriptionStatus

const SOURCE_TABS: readonly { key: SourceFilter; label: string }[] = [
  { key: 'all', label: 'All prescriptions' },
  { key: 'upload', label: 'Uploaded by you' },
  { key: 'doctor', label: 'From a doctor' },
  { key: 'pediatrician', label: 'From a pediatrician' },
]
const STATUS_FILTERS: readonly { key: StatusFilter; label: string }[] = [
  { key: 'all', label: 'All statuses' },
  { key: 'Pending', label: 'Pending review' },
  { key: 'Clarification', label: 'Needs clarification' },
  { key: 'Approved', label: 'Approved' },
  { key: 'Rejected', label: 'Rejected' },
]

const STATUS_CFG: Record<PrescriptionStatus, { label: string; color: string; bg: string; icon: string }> = {
  Approved: { label: 'Approved', color: '#16803c', bg: 'rgba(22,128,60,0.1)', icon: '✓' },
  Pending: { label: 'Pending', color: '#b45309', bg: 'rgba(180,83,9,0.1)', icon: '•' },
  Clarification: { label: 'Clarification', color: '#2563eb', bg: 'rgba(37,99,235,0.1)', icon: '•' },
  Rejected: { label: 'Rejected', color: '#dc2626', bg: 'rgba(220,38,38,0.1)', icon: '×' },
}
const PAID_STATUS_CFG = { label: 'Paid', color: '#047857', bg: 'rgba(4,120,87,0.12)', icon: '✓' }
const DISPATCH_CFG: Record<PrescriptionRecord['dispatchStatus'], { label: string; color: string; bg: string }> = {
  'Not started': { label: 'Not started', color: '#64748b', bg: 'rgba(100,116,139,0.12)' },
  Queued: { label: 'Queued', color: '#7c3aed', bg: 'rgba(124,58,237,0.12)' },
  Packed: { label: 'Packed', color: '#0369a1', bg: 'rgba(3,105,161,0.12)' },
  Dispatched: { label: 'Dispatched', color: '#0f766e', bg: 'rgba(15,118,110,0.12)' },
  Delivered: { label: 'Delivered', color: '#047857', bg: 'rgba(4,120,87,0.12)' },
}

function formatDate(value: string) {
  if (!value) return '-'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleDateString('en-KE', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })
}

function isEPrescription(rx: PrescriptionRecord) {
  return rx.source === 'e_prescription' || rx.notes?.toLowerCase().includes('e-prescription') || rx.doctor?.toLowerCase().includes('clinician')
}

function isPediatricianPrescription(rx: PrescriptionRecord) {
  const haystack = [rx.id, rx.doctor, rx.notes].join(' ').toLowerCase()
  return isEPrescription(rx) && (
    rx.clinicianType === 'pediatrician'
    || haystack.includes('pediatric')
    || haystack.includes('paediatric')
    || haystack.includes('ped-rx')
  )
}

function isDoctorPrescription(rx: PrescriptionRecord) {
  return isEPrescription(rx) && !isPediatricianPrescription(rx)
}

function hasUnpaidApprovedItems(rx: PrescriptionRecord) {
  return rx.status === 'Approved' && rx.items.some((item) => !item.isPaidFor && item.backendId && (item.productId || item.variantId))
}

function isPaidPrescription(rx: PrescriptionRecord) {
  return rx.status === 'Approved' && rx.items.length > 0 && rx.items.every((item) => item.isPaidFor)
}

function displayStatusForPrescription(rx: PrescriptionRecord) {
  return isPaidPrescription(rx) ? PAID_STATUS_CFG : STATUS_CFG[rx.status]
}

function dispatchStatusForPrescription(rx: PrescriptionRecord) {
  return DISPATCH_CFG[rx.dispatchStatus] ?? DISPATCH_CFG['Not started']
}

function sourceLabelForPrescription(rx: PrescriptionRecord) {
  if (isPediatricianPrescription(rx)) return 'Pediatrician Prescription'
  if (isDoctorPrescription(rx)) return 'Doctor Prescription'
  return 'Uploaded'
}

function formatFileLabel(value: string, index: number) {
  const cleaned = value.split('?')[0]
  const name = cleaned.split('/').filter(Boolean).pop()
  return name || `Prescription file ${index + 1}`
}

function rejectionReason(rx: PrescriptionRecord) {
  if (rx.status !== 'Rejected') return ''
  if (rx.pharmacistNotes?.trim()) return rx.pharmacistNotes.trim()
  if (rx.clarificationMessage?.trim()) return rx.clarificationMessage.trim()
  const auditReason = rx.audit.find((entry) => entry.action.toLowerCase().includes('rejected'))
  if (!auditReason) return ''
  const [, reason = ''] = auditReason.action.match(/rejected by [^:]+:?\s*(.*)$/i) || []
  return reason.trim() || auditReason.action
}

function PrescriptionUploadPage() {
  const { user, isLoggedIn } = useAuth()
  const [searchParams] = useSearchParams()
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [isDragging, setIsDragging] = useState(false)
  const [uploadedFiles, setUploadedFiles] = useState<File[]>([])
  const [doctorName, setDoctorName] = useState('')
  const [uploadNotes, setUploadNotes] = useState('')
  const [uploadError, setUploadError] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [submitted, setSubmitted] = useState(false)
  const [submittedId, setSubmittedId] = useState('')
  const [challengeToken, setChallengeToken] = useState('')
  const [challengeResetKey, setChallengeResetKey] = useState(0)
  const challengeRequired = isBotChallengeEnabled()
  const [selectedRxProducts, setSelectedRxProducts] = useState<PrescriptionUploadItem[]>(() => {
    const name = searchParams.get('product_name')?.trim() || ''
    const productId = Number(searchParams.get('product_id'))
    const variantId = Number(searchParams.get('variant_id'))
    return name && Number.isSafeInteger(productId) && productId > 0 && Number.isSafeInteger(variantId) && variantId > 0
      ? [{ name, productId, variantId, quantity: 1 }]
      : []
  })
  const [rxSearch, setRxSearch] = useState('')
  const [rxProducts, setRxProducts] = useState<Product[]>([])
  const [rxSearchError, setRxSearchError] = useState('')
  const [rxSearchLoading, setRxSearchLoading] = useState(false)
  const [rxOptionsOpen, setRxOptionsOpen] = useState(false)
  const [rxActiveOption, setRxActiveOption] = useState(-1)
  useEffect(() => {
    let live = true
    setRxProducts([])
    setRxSearchError('')
    setRxActiveOption(-1)
    if (!rxSearch.trim() || !rxOptionsOpen) { setRxSearchLoading(false); return }
    setRxSearchLoading(true)
    const timer = window.setTimeout(() => {
      void fetchProducts({ search: rxSearch.trim(), requires_prescription: true, page_size: 30 })
        .then(data => { if (live) setRxProducts(data.data) })
        .catch(() => { if (live) setRxSearchError('Unable to load prescription products. Try typing again.') })
        .finally(() => { if (live) setRxSearchLoading(false) })
    }, 200)
    return () => { live = false; window.clearTimeout(timer) }
  }, [rxSearch, rxOptionsOpen])
  const selectRxProduct = (product: Product) => {
    if (!product.product_id) {
      setRxSearchError('This medicine could not be selected. Please choose another result.')
      return
    }
    const selected = { name: product.name, productId: product.product_id, variantId: product.variant_id || product.id, quantity: 1 }
    setSelectedRxProducts((current) => current.some((item) => item.variantId === selected.variantId) ? current : [...current, selected])
    setRxSearch('')
    setRxProducts([])
    setUploadError('')
    setRxOptionsOpen(false)
    setRxActiveOption(-1)
  }
  const requestedProductName = selectedRxProducts.map((item) => item.name).join(', ')
  const [showUploadForm, setShowUploadForm] = useState(Boolean(searchParams.get('product_name')?.trim()))
  const [prescriptions, setPrescriptions] = useState<PrescriptionRecord[]>([])
  const [isLoadingPrescriptions, setIsLoadingPrescriptions] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [activeSource, setActiveSource] = useState<SourceFilter>('all')
  const [activeStatus, setActiveStatus] = useState<StatusFilter>('all')
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({})
  const [sendingReplyId, setSendingReplyId] = useState<number | null>(null)
  const [activeRx, setActiveRx] = useState<PrescriptionRecord | null>(null)

  const [isEditing, setIsEditing] = useState(false)
  const [isSavingEdit, setIsSavingEdit] = useState(false)
  const [editPatient, setEditPatient] = useState('')
  const [editDoctor, setEditDoctor] = useState('')
  const [editNotes, setEditNotes] = useState('')
  const [editFiles, setEditFiles] = useState<File[]>([])
  const [editError, setEditError] = useState('')

  useEffect(() => {
    setIsEditing(false)
    setEditError('')
    setEditFiles([])
  }, [activeRx?.id])

  const closePrescription = () => {
    if (!isSavingEdit) setActiveRx(null)
  }

  const startEditing = () => {
    if (!activeRx) return
    setEditPatient(activeRx.patient)
    setEditDoctor(activeRx.doctor === 'Doctor not specified' ? '' : activeRx.doctor)
    setEditNotes(activeRx.notes)
    setEditFiles([])
    setEditError('')
    setIsEditing(true)
  }

  const savePendingEdit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!activeRx?.backendId || isSavingEdit) return
    if (!editPatient.trim() || !editDoctor.trim()) {
      setEditError('Enter the patient’s name and prescribing doctor’s name.')
      return
    }
    if (activeRx.files.length + editFiles.length > 5) {
      setEditError('You can keep at most 5 files on a prescription.')
      return
    }
    if (editFiles.some((file) => file.size > 5 * 1024 * 1024 || !['application/pdf', 'image/jpeg', 'image/png'].includes(file.type))) {
      setEditError('Upload PDF, JPG, or PNG files no larger than 5 MB each.')
      return
    }
    setIsSavingEdit(true)
    setEditError('')
    try {
      const { data } = await prescriptionService.editPending(activeRx.backendId, {
        patient: editPatient, doctor: editDoctor, notes: editNotes, files: editFiles,
      })
      setPrescriptions((current) => current.map((rx) => rx.backendId === data.backendId ? data : rx))
      setActiveRx(data)
      setIsEditing(false)
      setEditFiles([])
    } catch (error) {
      const detail = (error as { response?: { data?: { error?: { message?: string }; detail?: string } } }).response?.data
      setEditError(detail?.error?.message || detail?.detail || 'Could not save your changes. Please try again.')
      loadPrescriptions()
    } finally {
      setIsSavingEdit(false)
    }
  }

  const patientName = user?.name ?? 'Guest'

  const loadPrescriptions = () => {
    if (!isLoggedIn) {
      setPrescriptions([])
      setIsLoadingPrescriptions(false)
      return
    }

    setIsLoadingPrescriptions(true)
    setLoadError('')
    void prescriptionService.list({ scope: 'patient' }).then((response) => {
      setPrescriptions(response.data)
    }).catch(() => {
      setLoadError('We could not load your prescriptions right now.')
    }).finally(() => {
      setIsLoadingPrescriptions(false)
    })
  }

  useEffect(() => {
    loadPrescriptions()
  }, [isLoggedIn])

  useEffect(() => {
    if (!isLoggedIn) return undefined

    let isMounted = true
    const refresh = () => {
      void prescriptionService.list({ scope: 'patient' })
        .then((response) => {
          if (isMounted) setPrescriptions(response.data)
        })
        .catch(() => undefined)
    }

    const timer = window.setInterval(refresh, 10000)
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') refresh()
    }
    const handleFocus = () => {
      refresh()
    }

    document.addEventListener('visibilitychange', handleVisibilityChange)
    window.addEventListener('focus', handleFocus)

    return () => {
      isMounted = false
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      window.removeEventListener('focus', handleFocus)
    }
  }, [isLoggedIn])

  const counts = useMemo(() => ({
    all: prescriptions.length,
    upload: prescriptions.filter((rx) => !isEPrescription(rx)).length,
    doctor: prescriptions.filter(isDoctorPrescription).length,
    pediatrician: prescriptions.filter(isPediatricianPrescription).length,
    pending: prescriptions.filter((rx) => rx.status === 'Pending').length,
    clarification: prescriptions.filter((rx) => rx.status === 'Clarification').length,
    approved: prescriptions.filter((rx) => rx.status === 'Approved').length,
  }), [prescriptions])

  const filteredPrescriptions = useMemo(() => prescriptions.filter((rx) => {
    if (activeSource === 'upload' && isEPrescription(rx)) return false
    if (activeSource === 'doctor' && !isDoctorPrescription(rx)) return false
    if (activeSource === 'pediatrician' && !isPediatricianPrescription(rx)) return false
    if (activeStatus !== 'all' && rx.status !== activeStatus) return false
    return true
  }), [activeSource, activeStatus, prescriptions])

  const activeThread = useMemo(() => {
    if (!activeRx) return []
    return buildClarificationThread(activeRx)
  }, [activeRx])

  useEffect(() => {
    if (!activeRx) return
    const updated = prescriptions.find((rx) => rx.id === activeRx.id)
    if (updated && updated !== activeRx) {
      setActiveRx(updated)
    }
  }, [activeRx, prescriptions])

  const addFiles = (files: File[]) => {
    if (!selectedRxProducts.length) { setUploadError('Select at least one prescription medicine before attaching files.'); return }
    try {
      setUploadedFiles(mergePrescriptionFiles(uploadedFiles, files))
      setUploadError('')
    } catch (error) {
      setUploadError((error as Error).message)
    }
  }

  const handleEditFileInput = (event: React.ChangeEvent<HTMLInputElement>) => {
    try {
      setEditFiles(mergePrescriptionFiles(editFiles, Array.from(event.target.files ?? []), activeRx?.files.length || 0))
      setEditError('')
    } catch (error) {
      setEditError((error as Error).message)
    }
    event.target.value = ''
  }

  const handleFileInput = (event: React.ChangeEvent<HTMLInputElement>) => {
    addFiles(Array.from(event.target.files ?? []))
    event.target.value = ''
  }

  const handleDrop = (event: React.DragEvent) => {
    event.preventDefault()
    setIsDragging(false)
    addFiles(Array.from(event.dataTransfer.files))
  }

  const removeFile = (index: number) => {
    setUploadedFiles((prev) => prev.filter((_, itemIndex) => itemIndex !== index))
  }

  const handleSubmit = () => {
    if (!selectedRxProducts.length) { setUploadError('Select at least one prescription medicine first.'); return }
    if (!doctorName.trim()) {
      setUploadError('Please enter the prescribing doctor’s name.')
      document.getElementById('rx-doctor')?.focus()
      return
    }
    if (uploadedFiles.length === 0) {
      setUploadError('Please attach at least one prescription file.')
      return
    }
    if (!isLoggedIn) {
      setUploadError('Please sign in before submitting a prescription.')
      return
    }

    setIsSubmitting(true)
    void prescriptionService.upload({
      patient: patientName,
      doctor: doctorName.trim(),
      notes: [
        uploadNotes.trim(),
        requestedProductName ? `Requested medicines: ${requestedProductName}` : '',
      ].filter(Boolean).join('\n'),
      files: uploadedFiles,
      requestedItems: selectedRxProducts,
      botChallengeToken: challengeToken,
    }).then((response) => {
      const created = response.data[0]
      setSubmittedId(created?.id ?? '')
      setSubmitted(true)
      setUploadedFiles([])
      setDoctorName('')
      setUploadNotes('')
      setUploadError('')
      loadPrescriptions()
    }).catch((error) => {
      setChallengeToken('')
      setChallengeResetKey((key) => key + 1)
      type ApiErr = { response?: { data?: { error?: { message?: string }; detail?: string | Record<string, string> } } }
      const detail = (error as ApiErr)?.response?.data?.error?.message
        ?? (error as ApiErr)?.response?.data?.detail
      setUploadError(typeof detail === 'string' ? detail : 'Failed to submit prescription.')
    }).finally(() => {
      setIsSubmitting(false)
    })
  }

  const resetForm = () => setSubmitted(false)

  const openUploadForm = () => {
    setSubmitted(false)
    setShowUploadForm(true)
    window.scrollTo({ top: 0, behavior: preferredScrollBehavior() })
  }

  const closeUploadForm = () => {
    setSubmitted(false)
    setShowUploadForm(false)
    window.scrollTo({ top: 0, behavior: preferredScrollBehavior() })
  }

  const handleClarificationReply = async (rx: PrescriptionRecord, reply: string, files: File[]) => {
    if (!rx.backendId) throw new Error('This prescription is still syncing. Please try again shortly.')
    setSendingReplyId(rx.backendId)
    try {
      if (files.length) await prescriptionService.resubmit(rx.backendId, files, reply)
      else await prescriptionService.replyToClarification(rx.backendId, reply)
      const response = await prescriptionService.list({ scope: 'patient' })
      setPrescriptions(response.data)
      setExpandedId(rx.id)
    } finally {
      setSendingReplyId(null)
    }
  }

  if (!showUploadForm) {
    return (
      <div className="dc-page ac-page dc-hub-page rup-hub-page">
        <div className="container">
          <div className="ac-header">
            <div>
              <p className="ac-header__eyebrow">Prescriptions</p>
              <h1 className="ac-header__title">My Prescriptions</h1>
              <p className="ac-header__sub">Track pharmacist reviews, respond to clarifications, and upload new prescriptions.</p>
            </div>
            <div className="dc-header-actions">
              <Link to="/health-services" className="dc-back-btn">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M19 12H5"/><path d="M12 19l-7-7 7-7"/></svg>
                Back to health services
              </Link>
              <button type="button" className="ac-header__action dc-link-button" onClick={openUploadForm}>
                New prescription
              </button>
            </div>
          </div>

          <div className="ac-overview">
            <div className="ac-overview__item">
              <span>Pending review</span>
              <strong>{counts.pending}</strong>
            </div>
            <div className="ac-overview__item">
              <span>Needs clarification</span>
              <strong>{counts.clarification}</strong>
            </div>
            <div className="ac-overview__item">
              <span>Approved</span>
              <strong>{counts.approved}</strong>
            </div>
          </div>

          <div className="rup-filters">
            <div className="rup-source-filter">
              <span className="rup-filter-label">Prescription source</span>
              <div className="rup-source-options" role="group" aria-label="Prescription source">
              {SOURCE_TABS.map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  className="rup-source-option"
                  aria-pressed={activeSource === tab.key}
                  onClick={() => setActiveSource(tab.key)}
                >
                  {tab.label}
                  <span className="rup-source-count">{counts[tab.key]}</span>
                </button>
              ))}
            </div>
            </div>
            <label className="rup-status-filter">
              <span className="rup-filter-label">Review status</span>
              <select value={activeStatus} onChange={(event) => setActiveStatus(event.target.value as StatusFilter)}>
                {STATUS_FILTERS.map((filter) => (
                  <option key={filter.key} value={filter.key}>{filter.label}</option>
                ))}
              </select>
            </label>
          </div>
          <p className="rup-results-summary" role="status">
            Showing {filteredPrescriptions.length} of {counts.all} prescriptions
            {activeSource !== 'all' || activeStatus !== 'all' ? (
              <button type="button" onClick={() => { setActiveSource('all'); setActiveStatus('all') }}>Clear filters</button>
            ) : null}
          </p>

          {loadError && (
            <div className="ac-empty dc-hub-error">
              <p className="ac-empty__title">Something went wrong</p>
              <p className="ac-empty__sub">{loadError}</p>
            </div>
          )}

          {isLoadingPrescriptions ? (
            <div className="ac-empty">
              <p className="ac-empty__title">Loading prescriptions</p>
              <p className="ac-empty__sub">Fetching your latest prescription activity.</p>
            </div>
          ) : loadError ? null : filteredPrescriptions.length === 0 ? (
            <div className="ac-empty">
              <div className="ac-empty__icon">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
                  <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
                  <path d="M14 2v6h6"/>
                  <path d="M12 18v-6"/>
                  <path d="M9 15h6"/>
                </svg>
              </div>
              <p className="ac-empty__title">{counts.all ? 'No matching prescriptions' : 'No prescriptions yet'}</p>
              <p className="ac-empty__sub">{counts.all ? 'Try another source or review status to find your prescription.' : 'Upload a prescription for pharmacist review, then track approval and fulfilment here.'}</p>
              <button type="button" className="btn btn--primary btn--sm dc-empty-cta" onClick={openUploadForm}>
                Upload prescription
              </button>
            </div>
          ) : (
            <ul className="ac-list">
              {filteredPrescriptions.map((rx) => {
                const status = displayStatusForPrescription(rx)
                const dispatchStatus = dispatchStatusForPrescription(rx)
                const isExpanded = expandedId === rx.id
                const sourceLabel = sourceLabelForPrescription(rx)
                const threadCount = rx.clarificationMessages.length || (rx.clarificationMessage ? 1 : 0)
                const latestThreadMessage = rx.clarificationMessages.length > 0
                  ? rx.clarificationMessages[rx.clarificationMessages.length - 1]
                  : null
                const rejectedReason = rejectionReason(rx)

                return (
                  <li key={rx.id} className="ac-card">
                    <button
                      type="button"
                      className="ac-card__header"
                      onClick={() => setExpandedId((current) => (current === rx.id ? null : rx.id))}
                      aria-expanded={isExpanded}
                    >
                      <div className="ac-card__left">
                        <div className="ac-card__avatar rup-rx-avatar">
                          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
                            <path d="M14 2v6h6"/>
                            <path d="M12 18v-6"/>
                            <path d="M9 15h6"/>
                          </svg>
                        </div>
                        <div className="ac-card__meta">
                          <div className="ac-card__top-row">
                            <span className="ac-card__doctor">{rx.id}</span>
                            <span className="ac-card__type-badge rup-source-badge">
                              {sourceLabel}
                            </span>
                          </div>
                          <p className="ac-card__specialty">{rx.doctor || 'Prescribing doctor not provided'}</p>
                          <p className="ac-card__datetime">{formatDate(rx.submitted)} · {rx.files.length} file{rx.files.length === 1 ? '' : 's'}</p>
                        </div>
                      </div>

                      <div className="ac-card__right">
                        <span className="ac-card__status" style={{ color: status.color, background: status.bg }}>
                          {status.icon} {status.label}
                        </span>
                        <span className="ac-card__status rup-dispatch-status" style={{ color: dispatchStatus.color, background: dispatchStatus.bg }}>
                          {dispatchStatus.label}
                        </span>
                        <svg
                          className={`ac-card__chevron${isExpanded ? ' ac-card__chevron--open' : ''}`}
                          viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"
                        >
                          <path d="M6 9l6 6 6-6"/>
                        </svg>
                      </div>
                    </button>

                    {isExpanded && (
                      <div className="ac-card__body">
                        <div className="ac-card__summary">
                          <p className="ac-card__summary-label">Notes</p>
                          <p className="ac-card__summary-text">{rx.notes || 'No notes recorded for this prescription.'}</p>
                        </div>

                        <div className="ac-card__info-grid">
                          <div>
                            <span>Status</span>
                            <strong>{status.label}</strong>
                          </div>
                          <div>
                            <span>Submitted</span>
                            <strong>{formatDate(rx.submitted)}</strong>
                          </div>
                          <div>
                            <span>Dispatch</span>
                            <strong>{rx.dispatchStatus}</strong>
                          </div>
                        </div>

                        {rx.clarificationMessage && (
                          <div className="ac-card__followup rup-clarification-note">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                              <circle cx="12" cy="12" r="10"/>
                              <path d="M12 8v4"/>
                              <path d="M12 16h.01"/>
                            </svg>
                            <span>
                              <strong>Clarification thread</strong> · {threadCount} message{threadCount === 1 ? '' : 's'}
                              <small>{latestThreadMessage?.message || rx.clarificationMessage}</small>
                            </span>
                          </div>
                        )}

                        {rejectedReason && (
                          <div className="ac-card__followup rup-rejection-note">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                              <circle cx="12" cy="12" r="10"/>
                              <path d="M15 9l-6 6"/>
                              <path d="M9 9l6 6"/>
                            </svg>
                            <span>
                              <strong>Reason for rejection</strong>
                              <small>{rejectedReason}</small>
                            </span>
                          </div>
                        )}

                        <div className="ac-card__actions">
                          <button
                            type="button"
                            className={rx.status === 'Clarification' ? 'btn btn--outline btn--sm' : 'btn btn--primary btn--sm'}
                            onClick={() => setActiveRx(rx)}
                          >
                            {rx.status === 'Clarification' ? 'View thread' : 'View details'}
                          </button>
                          {hasUnpaidApprovedItems(rx) && (
                            <Link to={`/cart?prescription=${encodeURIComponent(rx.id)}`} className="btn btn--outline btn--sm">
                              Open cart
                            </Link>
                          )}
                        </div>
                      </div>
                    )}
                  </li>
                )
              })}
            </ul>
          )}

          <div className="ac-cta-row">
            <div className="ac-cta-card ac-cta-card--labs">
              <div className="ac-cta-card__icon">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
                  <path d="M10 2v6.5L4.4 18.4A2.4 2.4 0 0 0 6.5 22h11a2.4 2.4 0 0 0 2.1-3.6L14 8.5V2"/>
                  <path d="M8 2h8"/>
                  <path d="M7.5 15h9"/>
                </svg>
              </div>
              <div>
                <h3>Lab requests & results</h3>
                <p>Your doctor or paediatrician orders tests during your consultation. Track requests and results in your account.</p>
              </div>
              <Link to="/account/lab-tests" className="btn btn--primary btn--sm ac-cta-card__btn">
                View requests
              </Link>
            </div>

            <div className="ac-cta-card ac-cta-card--rx">
              <div className="ac-cta-card__icon">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
                  <path d="M8 7h8"/>
                  <path d="M8 11h8"/>
                  <path d="M8 15h5"/>
                  <path d="M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z"/>
                </svg>
              </div>
              <div>
                <h3>Need a doctor?</h3>
                <p>Start a consultation when you need a clinician to assess symptoms or issue a digital prescription.</p>
              </div>
              <Link to="/doctor-consultation" className="btn btn--primary btn--sm ac-cta-card__btn">
                Start consultation
              </Link>
            </div>
          </div>

          {activeRx && (
            <div className="modal-overlay" onClick={closePrescription}>
              <Dialog busy={isSavingEdit || sendingReplyId === activeRx.backendId} onClose={closePrescription} className="modal rx-modal" onClick={(event) => event.stopPropagation()}>
                <div className="modal__header rx-modal__header">
                  <div className="rx-modal__header-main">
                    <p className="rx-modal__eyebrow">Prescription</p>
                    <h2>{activeRx.id}</h2>
                    <p className="rx-modal__sub">Review files, pharmacist notes, clarification messages, and fulfilment items.</p>
                  </div>
                  <div className="rx-modal__header-side">
                    <span className="ac-card__status" style={{ color: displayStatusForPrescription(activeRx).color, background: displayStatusForPrescription(activeRx).bg }}>
                      {displayStatusForPrescription(activeRx).icon} {displayStatusForPrescription(activeRx).label}
                    </span>
                    <span className="ac-card__status rup-dispatch-status" style={{ color: dispatchStatusForPrescription(activeRx).color, background: dispatchStatusForPrescription(activeRx).bg }}>
                      {dispatchStatusForPrescription(activeRx).label}
                    </span>
                    <button aria-label="Close dialog" className="modal__close" type="button" disabled={isSavingEdit} onClick={closePrescription}>×</button>
                  </div>
                </div>

                <div className="modal__content rx-modal__content">
                  {(activeThread.length > 0 || activeRx.status === 'Clarification') && (
                    <PrescriptionClarificationChat currentUser={user} key={activeRx.id} prescription={activeRx} viewer="patient" value={replyDrafts[activeRx.id] || ''} onChange={(value) => setReplyDrafts((current) => ({ ...current, [activeRx.id]: value }))} onSend={(reply, files) => handleClarificationReply(activeRx, reply, files)} />
                  )}
                  {isEditing && activeRx.status === 'Pending' && activeRx.source !== 'e_prescription' && (
                    <form id="pending-prescription-edit" className="rup-meta" onSubmit={savePendingEdit}>
                      <h3>Edit pending prescription</h3>
                      <fieldset disabled={isSavingEdit} style={{ border: 0, padding: 0, margin: 0 }}>
                        <div className="rup-field">
                          <label htmlFor="edit-rx-patient">Patient name *</label>
                          <input id="edit-rx-patient" required maxLength={200} value={editPatient} onChange={(event) => setEditPatient(event.target.value)} />
                        </div>
                        <div className="rup-field">
                          <label htmlFor="edit-rx-doctor">Prescribing doctor *</label>
                          <input id="edit-rx-doctor" required maxLength={200} value={editDoctor} onChange={(event) => setEditDoctor(event.target.value)} />
                        </div>
                        <div className="rup-field">
                          <label htmlFor="edit-rx-notes">Notes for pharmacist</label>
                          <textarea id="edit-rx-notes" rows={3} value={editNotes} onChange={(event) => setEditNotes(event.target.value)} />
                        </div>
                        <div className="rup-field">
                          <label htmlFor="edit-rx-files">Add documents</label>
                          <input id="edit-rx-files" type="file" multiple accept=".pdf,.jpg,.jpeg,.png" disabled={activeRx.files.length + editFiles.length >= 5} onChange={handleEditFileInput} />
                          <small>{activeRx.files.length + editFiles.length}/5 files. Select several files at once or add more in another selection. 5 MB per file.</small>
                          {editFiles.length > 0 && (
                            <ul className="rup-selected-products" aria-label="Documents to add">
                              {editFiles.map((file, index) => (
                                <li key={`${file.name}-${file.size}-${file.lastModified}`}>
                                  <span>{file.name}</span>
                                  <button type="button" aria-label={`Remove document ${file.name}`} onClick={() => setEditFiles((current) => current.filter((_, i) => i !== index))}>×</button>
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      </fieldset>
                    </form>
                  )}
                  {editError && <p className="rup-error" role="alert">{editError}</p>}
                  <ul className="rup-modal-facts" aria-label="Prescription details">
                    <li><span>Patient</span><strong>{activeRx.patient}</strong></li>
                    <li><span>Doctor</span><strong>{activeRx.doctor || 'Not provided'}</strong></li>
                    <li><span>Submitted</span><strong>{formatDate(activeRx.submitted)}</strong></li>
                    <li><span>Dispatch</span><strong>{activeRx.dispatchStatus}</strong></li>
                  </ul>

                  <section className="rx-modal__section">
                    <div className="rx-modal__section-head">
                      <h3>Uploaded files</h3>
                      <span>{activeRx.files.length} file{activeRx.files.length === 1 ? '' : 's'}</span>
                    </div>
                    {activeRx.files.length > 0 ? (
                      <div className="rx-modal__file-list">
                        {activeRx.files.map((file, index) => {
                          const href = resolveMediaUrl(file) || file
                          return (
                            <a key={`${file}-${index}`} className="rx-modal__file-pill" href={href} download rel="noreferrer">
                              <span>{formatFileLabel(file, index)}</span>
                              <small>Download</small>
                            </a>
                          )
                        })}
                      </div>
                    ) : (
                      <p className="rx-modal__empty">No files uploaded for this prescription.</p>
                    )}
                  </section>

                  <section className="rx-modal__section">
                    <div className="rx-modal__section-head">
                      <h3>Notes</h3>
                    </div>
                    <div className="rx-modal__note-box">
                      {activeRx.notes || 'No notes added.'}
                    </div>
                  </section>

                  {rejectionReason(activeRx) && (
                    <section className="rx-modal__section rup-rejection-section">
                      <div className="rx-modal__section-head">
                        <h3>Reason for rejection</h3>
                      </div>
                      <p className="rup-rejection-section__text">{rejectionReason(activeRx)}</p>
                    </section>
                  )}



                  <section className="rx-modal__section">
                    <div className="rx-modal__section-head">
                      <h3>Approved items</h3>
                      <span>{activeRx.items.length}</span>
                    </div>
                    {activeRx.items.length === 0 ? (
                      <p className="rx-modal__empty">No fulfilment items have been set yet.</p>
                    ) : (
                      <ul className="rx-approved-items rx-approved-items--modal rup-approved-list">
                        {activeRx.items.map((item) => (
                          <li key={`${item.backendId || item.name}-${item.name}`} className="rx-approved-items__row">
                            <div>
                              <p className="rx-approved-items__name">{item.productName || item.name}</p>
                              <p className="rx-approved-items__meta">{item.variantName || item.variantSku} · {item.dose} · {item.frequency}{item.duration ? ` · ${item.duration}` : ''} · Qty {item.qty} {item.quantityMeasurement || ''}</p>{item.administrationRoute && <p>Route: {item.administrationRoute}</p>}{item.instructions && <p><strong>Instructions:</strong> {item.instructions}</p>}{item.isRefill && <p>Refill reminder every {item.refillInterval} {item.refillUnit}{item.nextRefillAt ? ` · Next: ${item.nextRefillAt}` : ''}</p>}
                            </div>
                            {item.isPaidFor && <span className="status-pill status-pill--success">Paid</span>}
                          </li>
                        ))}
                      </ul>
                    )}
                  </section>
                </div>

                <div className="modal__footer rx-modal__footer">
                  {activeRx.status === 'Pending' && activeRx.source !== 'e_prescription' && activeRx.backendId && (
                    isEditing ? <>
                      <button className="btn btn--primary btn--sm" type="submit" form="pending-prescription-edit" disabled={isSavingEdit}>{isSavingEdit ? 'Saving...' : 'Save changes'}</button>
                      <button className="btn btn--outline btn--sm" type="button" disabled={isSavingEdit} onClick={() => { setIsEditing(false); setEditError('') }}>Cancel edit</button>
                    </> : <button className="btn btn--primary btn--sm" type="button" onClick={startEditing}>Edit prescription</button>
                  )}
                  {hasUnpaidApprovedItems(activeRx) && (
                    <Link to={`/cart?prescription=${encodeURIComponent(activeRx.id)}`} className="btn btn--outline btn--sm">Open cart</Link>
                  )}
                  <button className="btn btn--outline btn--sm" type="button" onClick={closePrescription}>Close</button>
                </div>
              </Dialog>
            </div>
          )}
        </div>
      </div>
    )
  }

  return (
    <div className="dc-page ac-page dc-hub-page rup-hub-page rup-upload-screen">
      <div className="container">
        <div className="ac-header">
          <div>
            <p className="ac-header__eyebrow">Prescriptions</p>
            <h1 className="ac-header__title">Upload Prescription</h1>
            <p className="ac-header__sub">Submit a prescription for pharmacist review, then track updates from this same page.</p>
          </div>
          <div className="dc-header-actions">
            <Link to="/health-services" className="dc-back-btn">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M19 12H5"/><path d="M12 19l-7-7 7-7"/></svg>
              Back to health services
            </Link>
            <button type="button" className="ac-header__action dc-link-button" onClick={closeUploadForm}>
              Back to prescriptions
            </button>
            {!isLoggedIn && (
              <Link to="/login?redirect=/prescriptions" className="btn btn--primary btn--sm">Sign in</Link>
            )}
          </div>
        </div>

        <div className="ac-overview">
          <div className="ac-overview__item">
            <span>Pending review</span>
            <strong>{counts.pending}</strong>
          </div>
          <div className="ac-overview__item">
            <span>Needs clarification</span>
            <strong>{counts.clarification}</strong>
          </div>
          <div className="ac-overview__item">
            <span>Approved</span>
            <strong>{counts.approved}</strong>
          </div>
        </div>

        <div className="rup-layout">
            <div className="rup-form-card">
              {submitted ? (
                <div className="rup-success">
                  <div className="rup-success__icon">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                      <polyline points="20 6 9 17 4 12" />
                    </svg>
                  </div>
                  <h2>Prescription submitted!</h2>
                  <p>Reference: <strong>{submittedId}</strong></p>
                  <p className="rup-success__note">
                    Our pharmacists will review your prescription and notify you once it's approved. Typical review time is under 24 hours.
                  </p>
                  {requestedProductName && (
                    <p className="rup-success__context">
                      We attached <strong>{requestedProductName}</strong> to this prescription request for pharmacist review.
                    </p>
                  )}
                  <div className="rup-success__steps">
                    <div className="rup-success__step rup-success__step--done">
                      <span className="rup-success__step-dot">✓</span>
                      <span>Prescription uploaded</span>
                    </div>
                    <div className="rup-success__step">
                      <span className="rup-success__step-dot rup-success__step-dot--pending">2</span>
                      <span>Pharmacist review</span>
                    </div>
                    <div className="rup-success__step">
                      <span className="rup-success__step-dot rup-success__step-dot--pending">3</span>
                      <span>Approval &amp; dispatch</span>
                    </div>
                    <div className="rup-success__step">
                      <span className="rup-success__step-dot rup-success__step-dot--pending">4</span>
                      <span>Delivery</span>
                    </div>
                  </div>
                  <div className="rup-success__actions">
                    <button className="btn btn--outline btn--sm" type="button" onClick={resetForm}>Upload another prescription</button>
                    <button className="btn btn--primary btn--sm" type="button" onClick={closeUploadForm}>View prescriptions</button>
                  </div>
                </div>
              ) : (
                <>
                  <div className="rup-form-card__header">
                    <div>
                      <p className="rup-form-card__eyebrow">Prescription upload</p>
                      <h2 className="rup-form-title">Upload Prescription</h2>
                    </div>
                    <span className="rup-form-card__pill">PDF, JPG, PNG</span>
                  </div>
                  <div className="form-group rup-product-picker" onBlur={(event) => {
                    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setRxOptionsOpen(false)
                  }}>
                    <label htmlFor="rx-product-search">1. Select prescription medicines *</label>
                    <input
                      id="rx-product-search"
                      className="form-input"
                      role="combobox"
                      aria-autocomplete="list"
                      aria-expanded={rxOptionsOpen && Boolean(rxSearch.trim())}
                      aria-controls="rx-product-options"
                      aria-activedescendant={rxActiveOption >= 0 ? `rx-product-option-${rxActiveOption}` : undefined}
                      aria-describedby="rx-product-help"
                      autoComplete="off"
                      disabled={isSubmitting}
                      placeholder={selectedRxProducts.length ? "Search to add another medicine…" : "Start typing a medicine name…"}
                      value={rxSearch}
                      onFocus={() => setRxOptionsOpen(true)}
                      onChange={(event) => {
                        setRxSearch(event.target.value)
                        setRxProducts([])
                        setRxSearchLoading(Boolean(event.target.value.trim()))
                        setRxSearchError('')
                        setRxActiveOption(-1)
                        setRxOptionsOpen(true)
                      }}
                      onKeyDown={(event) => {
                        if (event.key === 'Escape') { setRxOptionsOpen(false); setRxActiveOption(-1) }
                        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                          event.preventDefault()
                          setRxOptionsOpen(true)
                          setRxActiveOption((current) => rxProducts.length ? (event.key === 'ArrowDown' ? (current + 1) % rxProducts.length : (current <= 0 ? rxProducts.length - 1 : current - 1)) : -1)
                        }
                        if (event.key === 'Enter' && rxOptionsOpen) {
                          event.preventDefault()
                          if (rxActiveOption >= 0 && rxProducts[rxActiveOption]) selectRxProduct(rxProducts[rxActiveOption])
                        }
                      }}
                    />
                    {rxOptionsOpen && rxSearch.trim() && (
                      <div className="rup-product-results">
                        <ul id="rx-product-options" role="listbox" aria-label="Matching prescription medicines" aria-multiselectable="true" aria-busy={rxSearchLoading}>
                          {rxProducts.map((product, index) => (
                            <li key={product.id} id={`rx-product-option-${index}`} role="option" aria-selected={selectedRxProducts.some((item) => item.variantId === (product.variant_id || product.id))} data-active={rxActiveOption === index}
                              onMouseDown={(event) => event.preventDefault()}
                              onClick={() => selectRxProduct(product)}>
                              {product.name}
                            </li>
                          ))}
                        </ul>
                        <p className="rup-product-feedback" role="status">
                          {rxSearchLoading ? 'Searching medicines…' : rxSearchError || (rxProducts.length ? `${rxProducts.length} matching medicines. Select one below the search field.` : 'No matching prescription medicines. Try another name.')}
                        </p>
                      </div>
                    )}
                    <small id="rx-product-help" role="status">{selectedRxProducts.length ? `${selectedRxProducts.length} medicine${selectedRxProducts.length === 1 ? '' : 's'} selected. Search to add more, or attach your prescription below.` : 'Search and select all medicines on your prescription.'}</small>
                    {selectedRxProducts.length > 0 && (
                      <ul className="rup-selected-products" aria-label="Selected prescription medicines">
                        {selectedRxProducts.map((item) => (
                          <li key={item.variantId}>
                            <span>{item.name}</span>
                            <button type="button" disabled={isSubmitting} aria-label={`Remove medicine ${item.name}`} onClick={() => setSelectedRxProducts((current) => current.filter((selected) => selected.variantId !== item.variantId))}>×</button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                  {requestedProductName && (
                    <div className="rup-request-context">
                      <p>
                        Upload this prescription to request <strong>{requestedProductName}</strong>. Our pharmacists will verify the document before dispensing.
                      </p>
                    </div>
                  )}

                  <div
                    className={`rup-dropzone ${isDragging ? 'rup-dropzone--active' : ''} ${uploadedFiles.length > 0 ? 'rup-dropzone--has-files' : ''}`}
                    onDragOver={(event) => {
                      event.preventDefault()
                      setIsDragging(true)
                    }}
                    onDragLeave={() => setIsDragging(false)}
                    onDrop={handleDrop}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); fileInputRef.current?.click() } }}
                  >
                    <input
                      ref={fileInputRef}
                      aria-label="Prescription files"
                      disabled={!selectedRxProducts.length || uploadedFiles.length >= 5 || isSubmitting}
                      type="file"
                      accept=".pdf,.jpg,.jpeg,.png"
                      multiple
                      onChange={handleFileInput}
                      className="rup-file-input"
                    />
                    <div className="rup-dropzone__icon">
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
                        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                        <polyline points="14 2 14 8 20 8" />
                        <line x1="12" y1="18" x2="12" y2="12" />
                        <line x1="9" y1="15" x2="15" y2="15" />
                      </svg>
                    </div>
                    <p className="rup-dropzone__label">Prescription Upload</p>
                    <p className="rup-dropzone__title">{isDragging ? 'Drop files here' : uploadedFiles.length >= 5 ? '5 files selected' : uploadedFiles.length ? 'Add more files or drag & drop here' : 'Select files or drag & drop here'}</p>
                    <p className="rup-dropzone__hint">Select up to 5 files · PDF, JPG, PNG · 5 MB per file</p>
                    {isSubmitting && (
                      <div className="rup-upload-progress" aria-label="Uploading prescription">
                        <span />
                      </div>
                    )}
                  </div>

                  {uploadedFiles.length > 0 && (
                    <div className="rup-files">
                      <p className="rup-product-feedback" role="status">{uploadedFiles.length}/5 files selected. You can add files in separate selections.</p>
                      {uploadedFiles.map((file, index) => (
                        <div key={`${file.name}-${file.size}-${index}`} className="rup-file-item">
                          <svg className="rup-file-item__icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                            <polyline points="14 2 14 8 20 8" />
                          </svg>
                          <span className="rup-file-item__name">{file.name}</span>
                          <span className="rup-file-item__size">{(file.size / 1024).toFixed(0)} KB</span>
                          <button
                            className="rup-file-item__remove"
                            type="button"
                            onClick={(event) => {
                              event.stopPropagation()
                              removeFile(index)
                            }}
                            disabled={isSubmitting}
                            aria-label={`Remove document ${file.name}`}
                          >
                            ×
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  {uploadError && (
                    <p className="rup-error" role="alert">
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" width="14" height="14">
                        <circle cx="12" cy="12" r="10" />
                        <line x1="12" y1="8" x2="12" y2="12" />
                        <line x1="12" y1="16" x2="12.01" y2="16" />
                      </svg>
                      {uploadError}
                    </p>
                  )}

                  <div className="rup-meta">
                    <div className="rup-field">
                      <label htmlFor="rx-doctor">Prescribing doctor <span aria-hidden="true">*</span></label>
                      <input id="rx-doctor" type="text" required maxLength={200} placeholder="Dr. Jane Doe" value={doctorName} onChange={(event) => setDoctorName(event.target.value)} />
                    </div>
                    <div className="rup-field">
                      <label htmlFor="rx-notes">Notes for pharmacist <span className="rup-field__optional">optional</span></label>
                      <textarea
                        id="rx-notes"
                        rows={3}
                        placeholder="E.g. delivery after 6 PM, allergies, substitution preferences…"
                        value={uploadNotes}
                        onChange={(event) => setUploadNotes(event.target.value)}
                      />
                    </div>
                  </div>



                  <TurnstileChallenge action="prescription_upload" onToken={setChallengeToken} resetKey={challengeResetKey} />

                  <button className="btn btn--primary rup-submit-btn" type="button" onClick={handleSubmit} disabled={!selectedRxProducts.length || uploadedFiles.length === 0 || isSubmitting || (challengeRequired && !challengeToken)}>
                    {isSubmitting ? 'Submitting...' : 'Submit Prescription for Review'}
                  </button>

                  <details className="rup-tips">
                    <summary>Tips for Faster Approval</summary>
                    <ul>
                      <li>Ensure the prescription is clear and fully visible</li>
                      <li>Include doctor&apos;s name, signature, and date</li>
                      <li>Upload all prescription pages</li>
                    </ul>
                  </details>

                  <div className="rup-trust-strip" aria-label="Prescription upload assurances">
                    <div className="rup-trust-strip__item">
                      <span>🛡</span>
                      <strong>Secure Upload</strong>
                    </div>
                    <div className="rup-trust-strip__item">
                      <span>⚕</span>
                      <strong>Reviewed by Licensed Pharmacists</strong>
                    </div>
                    <div className="rup-trust-strip__item">
                      <span>⏱</span>
                      <strong>Response Within 24 Hours</strong>
                    </div>
                  </div>
                </>
              )}
            </div>
        </div>
      </div>
    </div>
  )
}

export default PrescriptionUploadPage
