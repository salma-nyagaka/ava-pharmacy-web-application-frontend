import Dialog from '../../components/Dialog/Dialog'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  adminLabPartnerService,
  type AdminLabApprovalQueueApi,
  type AdminLabPartnerApi,
  type AdminLaboratoryFacilityApi,
} from '../../services/adminLabPartnerService'

type ApprovalTab = 'partners' | 'laboratories'
type ReviewAction = 'verify' | 'request_docs' | 'reject' | 'request_changes' | 'suspend'

const formatDate = (value?: string | null) => {
  if (!value) return 'Not supplied'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString('en-KE', { dateStyle: 'medium' })
}

const getErrorMessage = (error: unknown) => error instanceof Error ? error.message : 'The review action could not be completed.'

export default function LabApprovalQueue({ onReviewed }: { onReviewed?: () => Promise<void> }) {
  const [queue, setQueue] = useState<AdminLabApprovalQueueApi>({ partner_applications: [], laboratory_applications: [], counts: { partners: 0, laboratories: 0 } })
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [tab, setTab] = useState<ApprovalTab>('partners')
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [noteAction, setNoteAction] = useState<ReviewAction | null>(null)
  const [note, setNote] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [feedback, setFeedback] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      setQueue(await adminLabPartnerService.getApprovalQueue())
    } catch (requestError) {
      setError(getErrorMessage(requestError))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { void load() }, [load])

  const records = tab === 'partners' ? queue.partner_applications : queue.laboratory_applications
  const selected = useMemo(() => records.find((item) => Number(item.id) === selectedId) ?? null, [records, selectedId])
  const filtered = records.filter(item => [item.name, item.reference, 'partner_name' in item ? item.partner_name : '', item.email, 'county' in item ? item.county : ''].some(value => value?.toLowerCase().includes(search.trim().toLowerCase())))
  const pages = Math.max(1, Math.ceil(filtered.length / 10))
  const currentPage = Math.min(page, pages)
  const rows = filtered.slice((currentPage - 1) * 10, currentPage * 10)
  const isPartner = tab === 'partners'
  const selectedPartner = isPartner ? selected as AdminLabPartnerApi | null : null
  const selectedLaboratory = !isPartner ? selected as AdminLaboratoryFacilityApi | null : null

  const changeTab = (nextTab: ApprovalTab) => {
    if (saving) return
    setSearch(''); setPage(1)
    setTab(nextTab)
    setSelectedId(null)
    setNoteAction(null)
    setNote('')
    setFeedback('')
  }

  const review = async (action: ReviewAction, reason?: string) => {
    if (!selected?.id) return
    setSaving(true)
    setError('')
    setFeedback('')
    try {
      if (isPartner) {
        await adminLabPartnerService.actionPartner(selected.id, { action: action as 'verify' | 'request_docs' | 'reject', note: reason })
      } else {
        await adminLabPartnerService.actionFacility(selected.id, { action: action as 'verify' | 'request_changes' | 'suspend', note: reason })
      }
      setSelectedId(null)
      setNoteAction(null)
      setNote('')
      setFeedback(action === 'verify' ? `${isPartner ? 'Partner' : 'Laboratory'} approved. ${isPartner ? 'New partners receive an email to activate their login and register laboratories.' : 'The partner can now configure its tests and technicians.'}` : 'Review outcome saved.')
      await load()
      await onReviewed?.()
    } catch (requestError) {
      setError(getErrorMessage(requestError))
    } finally {
      setSaving(false)
    }
  }

  const startNote = (action: ReviewAction) => {
    setNoteAction(action)
    setNote('')
  }

  return <section className="lap-page" aria-label="Laboratory approval applications">
    <div className="cm-kpi-grid lap-summary">
      {[
        { label: 'Partner applications', count: queue.counts.partners, icon: <><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/></> },
        { label: 'Laboratory applications', count: queue.counts.laboratories, icon: <><path d="M9 3h6M10 3v7l-6 9a1.5 1.5 0 0 0 1.3 2h13.4a1.5 1.5 0 0 0 1.3-2l-6-9V3M8 15h8"/></> },
        { label: 'Awaiting review', count: queue.counts.partners + queue.counts.laboratories, icon: <><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></> },
      ].map(({ label, count, icon }) => <div className="cm-kpi-card" key={label}>
        <div className="cm-kpi-card__body"><span className="cm-kpi-card__label">{label}</span><strong className="cm-kpi-card__value">{loading ? '—' : count}</strong></div>
        <div className="cm-kpi-card__icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75">{icon}</svg></div>
      </div>)}
    </div>
    <div className="lap-list-heading"><div><h2>Application review</h2><p>Approve the partner first, then review each laboratory they register.</p></div><button className="btn btn--outline btn--sm" type="button" onClick={() => void load()} disabled={loading || saving}>{loading ? 'Refreshing…' : 'Refresh'}</button></div>

    <div className="lap-tabs" role="tablist" aria-label="Application type">
      <button type="button" role="tab" aria-selected={tab === 'partners'} className={tab === 'partners' ? 'lap-tabs__tab lap-tabs__tab--active' : 'lap-tabs__tab'} onClick={() => changeTab('partners')}>Partner applications <span>{queue.counts.partners}</span></button>
      <button type="button" role="tab" aria-selected={tab === 'laboratories'} className={tab === 'laboratories' ? 'lap-tabs__tab lap-tabs__tab--active' : 'lap-tabs__tab'} onClick={() => changeTab('laboratories')}>Laboratory applications <span>{queue.counts.laboratories}</span></button>
    </div>

    {error && <div className="cm-inline-error" role="alert">{error}</div>}
    {feedback && <div className="cm-inline-success" role="status">{feedback}</div>}

    <div className="cm-toolbar"><div className="cm-toolbar__right"><div className="cm-search-box"><svg className="cm-search-box__icon" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><circle cx="9" cy="9" r="5.75"/><path d="m13.5 13.5 4 4"/></svg><input aria-label="Search applications" placeholder="Search name, reference or email…" type="search" value={search} onChange={event => { setSearch(event.target.value); setPage(1) }} /></div></div></div>
    <div className="cm-panel"><div className="cm-table-wrap"><table className="cm-table"><thead><tr><th>{isPartner ? 'Lab partner' : 'Laboratory'}</th><th>{isPartner ? 'Contact' : 'Partner / location'}</th><th>Documents</th><th>Submitted</th><th>Status</th><th>Actions</th></tr></thead><tbody>
      {loading ? <tr><td colSpan={6} className="lap-empty">Loading applications…</td></tr> : rows.map(record => <tr key={record.id}><td><div className="lap-record"><span className="lap-avatar" aria-hidden="true">{(record.name || 'Lab').split(/\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase()}</span><div><strong>{record.name || 'Unnamed application'}</strong><small>{record.reference}</small></div></div></td><td><div className="lap-record-contact">{isPartner ? <><span>{record.email || 'No email'}</span><small>{record.phone || 'No phone'}</small></> : <><span>{(record as AdminLaboratoryFacilityApi).partner_name}</span><small>{(record as AdminLaboratoryFacilityApi).county || 'Location not supplied'}</small></>}</div></td><td>{record.documents?.length ?? 0} submitted</td><td>{formatDate(record.submitted_at)}</td><td><span className="status-pill status-pill--warning">Awaiting review</span></td><td><button type="button" className="cm-row-btn cm-row-btn--edit" disabled={saving} onClick={() => { setSelectedId(Number(record.id)); setNoteAction(null); setNote(''); setError('') }}>Review</button></td></tr>)}
      {!loading && !rows.length && <tr><td colSpan={6} className="lap-empty">{search ? 'No applications match your search.' : `No ${isPartner ? 'partner' : 'laboratory'} applications awaiting review.`}</td></tr>}
    </tbody></table></div></div>
    {!loading && filtered.length > 0 && <div className="lap-pagination"><span>Showing {(currentPage - 1) * 10 + 1}–{Math.min(currentPage * 10, filtered.length)} of {filtered.length} applications</span><div><button className="btn btn--outline btn--sm" type="button" disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)}>Previous</button><span>Page {currentPage} of {pages}</span><button className="btn btn--outline btn--sm" type="button" disabled={currentPage === pages} onClick={() => setPage(currentPage + 1)}>Next</button></div></div>}
    {selected && <div className="modal-overlay" onClick={() => { if (!saving) setSelectedId(null) }}><Dialog className="lap-review-modal" busy={saving} onClose={() => setSelectedId(null)} onClick={event => event.stopPropagation()}><div className="modal__header"><h2>Review {isPartner ? 'partner' : 'laboratory'} application</h2><button className="modal__close" aria-label="Close review" disabled={saving} type="button" onClick={() => setSelectedId(null)}>×</button></div>
      {error && <p className="cm-inline-error" role="alert">{error}</p>}
      <article className="lap-review">
        {!selected ? <div className="lap-empty lap-empty--large">Choose an application to begin review.</div> : isPartner && selectedPartner ? <>
          <header className="lap-review__header"><div><p className="lap-eyebrow">Step 1 of 2 - legal partner</p><h2>{selectedPartner.name}</h2><p>{selectedPartner.reference} · Submitted {formatDate(selectedPartner.submitted_at)}</p></div><span className="status-pill status-pill--warning">Awaiting review</span></header>
          <div className="lap-review__grid"><section><h3>Organisation details</h3><dl className="lap-details"><div><dt>Primary contact</dt><dd>{selectedPartner.contact_name || 'Not supplied'}</dd></div><div><dt>Licence</dt><dd>{selectedPartner.license_number || 'Not supplied'}</dd></div><div><dt>Accreditation</dt><dd>{selectedPartner.accreditation || 'Not supplied'}</dd></div><div><dt>Contact</dt><dd>{selectedPartner.email || 'No email'}<br />{selectedPartner.phone || 'No phone'}</dd></div></dl></section><section><h3>Submitted documents</h3><DocumentList documents={selectedPartner.documents} /></section></div>
          <ReviewActions saving={saving} noteAction={noteAction} note={note} onNoteChange={setNote} onApprove={() => void review('verify')} onRequest={() => startNote('request_docs')} onReject={() => startNote('reject')} onCancel={() => setNoteAction(null)} onSubmitNote={() => void review(noteAction!, note.trim())} />
        </> : selectedLaboratory && <>
          <header className="lap-review__header"><div><p className="lap-eyebrow">Step 2 of 2 - laboratory</p><h2>{selectedLaboratory.name}</h2><p>{selectedLaboratory.reference} · {selectedLaboratory.partner_name} · Submitted {formatDate(selectedLaboratory.submitted_at)}</p></div><span className="status-pill status-pill--warning">Awaiting review</span></header>
          <div className="lap-review__grid"><section><h3>Facility readiness</h3><dl className="lap-details"><div><dt>Licence</dt><dd>{selectedLaboratory.license_number || 'Not supplied'}<br />Expires {formatDate(selectedLaboratory.license_expiry)}</dd></div><div><dt>Accreditation</dt><dd>{selectedLaboratory.accreditation || 'Not supplied'}</dd></div><div><dt>Collection</dt><dd>{selectedLaboratory.home_collection_enabled ? 'Home sample collection' : 'Facility visits only'}<br />{selectedLaboratory.physical_result_pickup_enabled ? 'Physical result pickup available' : 'Digital result delivery'}</dd></div><div><dt>Location</dt><dd>{selectedLaboratory.address || 'Not supplied'}<br />{selectedLaboratory.county || ''}</dd></div></dl></section><section><h3>Facility documents</h3><DocumentList documents={selectedLaboratory.documents} /></section></div>
          <p className="lap-gate">Approving this laboratory activates its operational workspace. The partner can then configure the test catalogue and assign technicians.</p>
          <ReviewActions saving={saving} noteAction={noteAction} note={note} onNoteChange={setNote} onApprove={() => void review('verify')} onRequest={() => startNote('request_changes')} onReject={() => startNote('suspend')} onCancel={() => setNoteAction(null)} onSubmitNote={() => void review(noteAction!, note.trim())} requestLabel="Request changes" rejectLabel="Suspend application" />
        </>}
      </article>
    </Dialog></div>}
  </section>
}

function DocumentList({ documents }: { documents?: Array<{ id?: number; name?: string; download_url?: string }> }) {
  return documents?.length ? <div className="lap-documents">{documents.map((document, index) => <DownloadDocument key={document.id ?? index} document={document} />)}</div> : <p className="lap-empty">No documents submitted.</p>
}

function DownloadDocument({ document }: { document: { name?: string; download_url?: string } }) {
  const [downloading, setDownloading] = useState(false)
  const [error, setError] = useState('')
  const download = async () => {
    if (!document.download_url || downloading) return
    setDownloading(true); setError('')
    try { await adminLabPartnerService.downloadDocument(document.download_url, document.name || 'Document') }
    catch { setError('Download failed. Please try again.') }
    finally { setDownloading(false) }
  }
  return <div className="lap-document-row"><div className="lap-document-row__info"><span className="lap-document-type" aria-hidden="true">FILE</span><strong>{document.name || 'Submitted document'}</strong></div><button className="btn btn--outline btn--sm" type="button" disabled={downloading || !document.download_url} onClick={() => void download()} aria-label={`Download ${document.name || 'document'}`}>{downloading ? 'Downloading…' : document.download_url ? 'Download' : 'Unavailable'}</button>{error && <p className="lap-document-error" role="alert">{error}</p>}</div>
}

function ReviewActions({ saving, noteAction, note, onNoteChange, onApprove, onRequest, onReject, onCancel, onSubmitNote, requestLabel = 'Request documents', rejectLabel = 'Reject application' }: { saving: boolean; noteAction: ReviewAction | null; note: string; onNoteChange: (value: string) => void; onApprove: () => void; onRequest: () => void; onReject: () => void; onCancel: () => void; onSubmitNote: () => void; requestLabel?: string; rejectLabel?: string }) {
  if (noteAction) return <div className="lap-note"><label>{noteAction === 'request_docs' || noteAction === 'request_changes' ? 'Required changes' : 'Reason'}<textarea autoFocus value={note} onChange={(event) => onNoteChange(event.target.value)} placeholder="Give the applicant clear next steps…" /></label><div className="cm-row-actions"><button className="btn btn--ghost btn--sm" type="button" disabled={saving} onClick={onCancel}>Cancel</button><button className="btn btn--primary btn--sm" type="button" disabled={saving || !note.trim()} onClick={onSubmitNote}>{saving ? 'Saving…' : 'Send outcome'}</button></div></div>
  return <div className="lap-actions"><button className="btn btn--primary btn--sm" disabled={saving} type="button" onClick={onApprove}>{saving ? 'Saving…' : 'Approve'}</button><button className="btn btn--outline btn--sm" disabled={saving} type="button" onClick={onRequest}>{requestLabel}</button><button className="btn btn--ghost btn--sm" disabled={saving} type="button" onClick={onReject}>{rejectLabel}</button></div>
}
