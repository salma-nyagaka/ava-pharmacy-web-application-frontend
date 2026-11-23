import { useAdminRecordStats } from '../../hooks/useAdminRecordStats'
import { useSearchParams } from 'react-router-dom'
import { useCallback, useEffect, useMemo, useState } from 'react'
import PageHeader from '../../components/PageHeader/PageHeader'
import { useAuth } from '../../context/AuthContext'
import {
  type LabRequest,
  type LabRequestStatus,
  downloadLabResultFile,
  fetchStaffLabRequests,
  updateLabRequest,
  recordLabSamplesSent,
  recordLabRiderDispatched,
  verifyLabCollectionCode,
} from '../../services/labService'
import {
  adminLabPartnerService,
  type AdminLaboratoryFacilityApi,
} from '../../services/adminLabPartnerService'
import '../../styles/admin/AdminShared.css'
import '../../styles/admin/shared/AdminEntityManagement.css'
import '../../styles/admin/LabPartnerManagement.css'
import '../../styles/admin/LabRequestManagement.css'

const PAGE_SIZE = 10

const NEXT_STATUS: Partial<Record<LabRequestStatus, LabRequestStatus>> = {
  awaiting_sample: 'sample_collected',
  result_ready: 'completed',
}

const STATUS_LABELS: Record<LabRequestStatus, string> = {
  awaiting_sample: 'Awaiting sample',
  sample_collected: 'Sample collected',
  samples_sent: 'Samples sent to lab',
  sample_received: 'Received at laboratory',
  processing: 'Processing',
  result_ready: 'Result ready',
  completed: 'Completed',
  cancelled: 'Cancelled',
}

type QueueFilter = 'all' | 'needs_assignment' | 'home_collection' | 'results_ready'

function statusTone(status: LabRequestStatus) {
  if (status === 'completed') return 'lrm-status-pill lrm-status-pill--complete'
  if (status === 'result_ready') return 'lrm-status-pill lrm-status-pill--ready'
  if (status === 'cancelled') return 'lrm-status-pill lrm-status-pill--cancelled'
  return 'lrm-status-pill lrm-status-pill--active'
}

function formatDateTime(value?: string | null) {
  if (!value) return 'Not scheduled'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleString('en-KE', {
    day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
  })
}

function LabRequestManagement({ embedded = false }: { embedded?: boolean }) {
  const [params] = useSearchParams()
  const { user } = useAuth()
  const [requests, setRequests] = useState<LabRequest[]>([])
  const [facilities, setFacilities] = useState<AdminLaboratoryFacilityApi[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [feedback, setFeedback] = useState('')
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<'all' | LabRequestStatus>('all')
  const [queueFilter, setQueueFilter] = useState<QueueFilter>('all')
  const [page, setPage] = useState(1)
  const [assignmentDraft, setAssignmentDraft] = useState<{requestId:number; partner:string; laboratory:string; technician:string} | null>(null)
  const [collectionCode, setCollectionCode] = useState('')
  const [selectedId, setSelectedId] = useState<number | null>(null)

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true)
    setError('')
    try {
      const [requestData, facilityData] = await Promise.all([
        fetchStaffLabRequests(),
        adminLabPartnerService.listFacilities(),
      ])
      setRequests(requestData)
      setFacilities(facilityData)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load lab requests.')
    } finally {
      if (!silent) setLoading(false)
    }
  }, [])

  useEffect(() => { void load() }, [load])
  useEffect(() => { const timer = window.setInterval(() => { if (!saving && document.visibilityState === 'visible') void load(true) }, 15000); return () => window.clearInterval(timer) }, [load, saving])
  useEffect(() => { const id = Number(params.get('request')); if (id > 0) { setSelectedId(id); setSearch(''); setQueueFilter('all'); setStatusFilter('all') } }, [params])
  useEffect(() => { setPage(1) }, [search, statusFilter, queueFilter])

  useEffect(() => { setCollectionCode('') }, [selectedId])
  const selected = useMemo(
    () => requests.find((request) => request.id === selectedId) ?? null,
    [requests, selectedId],
  )

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase()
    return requests.filter((request) => {
      if (statusFilter !== 'all' && request.status !== statusFilter) return false
      if (queueFilter === 'needs_assignment' && request.laboratory && request.assignedTechnician) return false
      if (queueFilter === 'home_collection' && request.channel !== 'collection') return false
      if (queueFilter === 'results_ready' && request.status !== 'result_ready') return false
      if (!query) return true
      return [request.reference, request.patientName, request.patientPhone, request.testName, request.partnerName, request.laboratoryName]
        .some((value) => value.toLowerCase().includes(query))
    })
  }, [requests, search, statusFilter, queueFilter])

  const { count: databaseCount } = useAdminRecordStats('lab_requests', 'all', requests)


  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const paged = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)

  const replaceRequest = (updated: LabRequest) => {
    setRequests((current) => current.map((request) => request.id === updated.id ? updated : request))
  }

  const patchRequest = async (request: LabRequest, payload: Parameters<typeof updateLabRequest>[1], message: string) => {
    setSaving(true)
    setError('')
    setFeedback('')
    try {
      const updated = await updateLabRequest(request.id, payload)
      replaceRequest(updated)
      setFeedback(message)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update the request.')
    } finally {
      setSaving(false)
    }
  }

  const assignPartner = async (request: LabRequest, partnerId: number | null) => {
    await patchRequest(
      request,
      { assigned_partner: partnerId, assigned_technician: partnerId && assignment.technician ? Number(assignment.technician) : null },
      partnerId ? 'Lab partner and technician assigned. The partner will select a compatible laboratory.' : 'Laboratory assignment removed.',
    )
  }

  const takeCoordination = async (request: LabRequest) => {
    if (!user?.id) return
    await patchRequest(request, { assigned_pharmacist: user.id }, 'Request assigned to your coordination queue.')
  }

  const progress = async (request: LabRequest) => {
    const status = NEXT_STATUS[request.status]
    if (!status) return
    await patchRequest(request, { status }, `Request moved to ${STATUS_LABELS[status]}.`)
  }

  const cancel = async (request: LabRequest) => {
    if (!window.confirm(`Cancel ${request.reference}?`)) return
    await patchRequest(request, { status: 'cancelled' }, 'Request cancelled.')
  }

  const eligibleFacilities = selected ? facilities.filter((facility) => {
    if (facility.status !== 'verified' || facility.is_active === false) return false
    if (selected.channel === 'collection' && !facility.home_collection_enabled) return false
    if (selected.resultDeliveryMethod === 'physical_pickup' && !facility.physical_result_pickup_enabled) return false
    return (facility.offerings ?? []).some((offering) => offering.test === selected.test && offering.is_active !== false && (selected.channel !== 'collection' || offering.home_collection_available !== false))
  }) : []
  const partnerOptions = [...new Map(eligibleFacilities.filter(facility => facility.partner).map(facility => [Number(facility.partner), {id: Number(facility.partner), name: facility.partner_name || 'Lab partner'}])).values()]
  const assignment = assignmentDraft && assignmentDraft.requestId === selected?.id ? assignmentDraft : {requestId:selected?.id ?? 0, partner:String(selected?.assignedPartner ?? ''), laboratory:String(selected?.laboratory ?? ''), technician:String(selected?.assignedTechnician ?? '')}
  const technicianOptions = [...new Map(facilities.filter(facility => String(facility.partner) === assignment.partner).flatMap(facility => facility.technicians ?? []).filter(tech => tech.status === 'active' && tech.user).map(tech => [tech.user, tech])).values()]
  return (
    <div className={`${embedded ? '' : 'category-management '}lrm-root ${embedded ? 'lrm-root--embedded' : ''} ${selected ? 'lrm-root--panel-open' : ''}`}>
      {!embedded && <PageHeader
        title="Lab requests"
        subtitle="Coordinate home sample collections, laboratory assignments, and secure result delivery."
        badge="Live API"
      />}

      <section className={embedded ? 'lrm-embedded-page' : 'page'}>
        <div className={embedded ? 'lrm-embedded-page__content' : 'container'}>
          {error && <div className="cm-error-banner">{error}</div>}
          {feedback && <div className="cm-success-banner">{feedback}</div>}

          <section className="lp-explorer lrm-queue-intro">
            <div className="lp-explorer__heading"><h2>Lab requests workspace</h2><p>Review incoming patient requests, then assign a verified laboratory and active technician for home sample collection.</p></div>
            <div className="lp-registry-tabs lrm-queue-tabs" role="tablist" aria-label="Lab request queues">
              {[
                ['all', 'All requests', databaseCount('total')],
                ['needs_assignment', 'Needs assignment', databaseCount('unassigned')],
                ['home_collection', 'Home collection', databaseCount('home')],
                ['results_ready', 'Results ready', databaseCount('ready')],
              ].map(([value, label, count]) => <button key={value} type="button" role="tab" aria-selected={queueFilter === value} className={queueFilter === value ? 'lp-registry-tabs__tab lp-registry-tabs__tab--active' : 'lp-registry-tabs__tab'} onClick={() => setQueueFilter(value as QueueFilter)}>{label} <span>{count}</span></button>)}
            </div>
          </section>

          <section className="lp-workspace lrm-request-list">
          <div className="lp-workspace__header"><div><h2>Requests</h2><p>{filtered.length} request{filtered.length === 1 ? '' : 's'} in the current queue.</p></div></div>
          <div className="lp-workspace__body">
          <div className="lrm-toolbar">
            <div className="lrm-search">
              <input aria-label="Search reference, patient, test or laboratory" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search reference, patient, test or laboratory…" />
            </div>
            <div className="lrm-filters">
              <select aria-label="Filter by status" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value as 'all' | LabRequestStatus)}>
                <option value="all">All statuses</option>
                {Object.entries(STATUS_LABELS).map(([value, label]) => <option value={value} key={value}>{label}</option>)}
              </select>
            </div>
            <button className="btn btn--outline btn--sm" type="button" onClick={() => { void load() }}>Refresh</button>
          </div>

            <div className="cm-table-wrap">
              <table className="cm-table">
                <thead><tr><th>Request</th><th>Patient</th><th>Test</th><th>Pickup / delivery</th><th>Assignment</th><th>Status</th><th>Actions</th></tr></thead>
                <tbody>
                  {loading ? (
                    <tr><td colSpan={7} className="lrm-empty">Loading lab requests…</td></tr>
                  ) : paged.length === 0 ? (
                    <tr><td colSpan={7} className="lrm-empty">No lab requests match the current filters.</td></tr>
                  ) : paged.map((request) => (
                    <tr key={request.id} className={selectedId === request.id ? 'lrm-row--active' : ''} onClick={() => setSelectedId(request.id)}>
                      <td><strong>{request.reference}</strong><br /><small>{formatDateTime(request.requestedAt)}</small></td>
                      <td><strong>{request.patientName}</strong><br /><small>{request.patientPhone}</small></td>
                      <td>{request.testName}<br /><small>{request.priorityLabel}</small></td>
                      <td><strong>{request.channelLabel}</strong><br /><small>{request.scheduledAt ? formatDateTime(request.scheduledAt) : request.resultDeliveryLabel}</small></td>
                      <td>{request.laboratoryName ? <><strong>{request.laboratoryName}</strong><br /><small>{request.technicianName || 'Technician pending'}</small></> : <span className="lrm-unassigned">Lab and technician needed</span>}</td>
                      <td><span className={statusTone(request.status)}>{request.statusLabel}</span></td>
                      <td onClick={(event) => event.stopPropagation()}>
                        <button className="btn btn--outline btn--sm" type="button" onClick={() => setSelectedId(request.id)}>Manage</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

          {totalPages > 1 && (
            <div className="lrm-pagination">
              <button className="lrm-page-btn" type="button" disabled={page === 1} onClick={() => setPage((current) => current - 1)}>Previous</button>
              <span>Page {page} of {totalPages}</span>
              <button className="lrm-page-btn" type="button" disabled={page === totalPages} onClick={() => setPage((current) => current + 1)}>Next</button>
            </div>
          )}
          </div>
          </section>
        </div>
      </section>

      {selected && (
        <>
          <div className="lrm-overlay" onClick={() => setSelectedId(null)} />
          <aside className="lrm-panel">
            <div className="lrm-panel__header">
              <div><h2>{selected.reference}</h2><p>{selected.testName} · {selected.statusLabel}</p></div>
              <button aria-label="Close request details" className="lrm-panel__close" type="button" onClick={() => setSelectedId(null)}>×</button>
            </div>
            <div className="lrm-panel__body">
              {error && <div className="cm-error-banner" role="alert">{error}</div>}
              <div className="lrm-section">
                <p className="lrm-section__title">Patient and collection</p>
                <div className="lrm-info-grid">
                  <div><p className="lrm-info-label">Patient</p><p className="lrm-info-value">{selected.patientName}</p></div>
                  <div><p className="lrm-info-label">Phone</p><p className="lrm-info-value">{selected.patientPhone}</p></div>
                  <div><p className="lrm-info-label">Method</p><p className="lrm-info-value">{selected.channelLabel}</p></div>
                  <div><p className="lrm-info-label">Scheduled</p><p className="lrm-info-value">{formatDateTime(selected.scheduledAt)}</p></div>
                </div>
                {selected.collectionAddress && <p className="lrm-info-value"><strong>Address:</strong> {selected.collectionAddress}</p>}
                {selected.collectionInstructions && <p className="lrm-info-value"><strong>Instructions:</strong> {selected.collectionInstructions}</p>}
              </div>

              <div className="lrm-section">
                <p className="lrm-section__title">Result delivery</p>
                <p className="lrm-info-value">{selected.resultDeliveryLabel}</p>
                {selected.resultPickupLocation && <p className="lrm-info-value">Pickup: {selected.resultPickupLocation}</p>}
                {selected.result?.file && (
                  <button className="btn btn--outline btn--sm" type="button" onClick={() => { void downloadLabResultFile(selected.result!) }}>Download secured result</button>
                )}
              </div>

              <div className="lrm-section lrm-coordination">
                <p className="lrm-section__title">Coordination</p>
                <div className="lrm-form-group"><label htmlFor="request-lab-partner">Lab partner</label><select id="request-lab-partner" disabled={saving || user?.role !== 'admin'} value={assignment.partner} onChange={event => setAssignmentDraft({requestId:selected.id, partner:event.target.value, laboratory:'', technician:''})}><option value="">Choose lab partner</option>{partnerOptions.map(partner => <option key={partner.id} value={partner.id}>{partner.name}</option>)}</select></div>
                <div className="lrm-form-group"><label htmlFor="request-partner-technician">Laboratory technician</label><select id="request-partner-technician" disabled={saving || user?.role !== 'admin' || !assignment.partner || selected.status !== 'awaiting_sample'} value={assignment.technician} onChange={event => setAssignmentDraft({ ...assignment, technician: event.target.value })}><option value="">Choose technician</option>{technicianOptions.map(tech => <option key={tech.id} value={tech.user!}>{tech.name || tech.user_name}</option>)}</select><small>Assigned together with the lab partner. Only active technicians from that partner are listed.</small></div>
                <div className="lrm-form-group"><label>Laboratory selected by partner</label><p>{selected.laboratoryName || 'The partner has not selected a laboratory yet.'}</p><small>{selected.samplesSentAt ? `Samples sent: ${formatDateTime(selected.samplesSentAt)}` : 'Confirm the partner’s laboratory selection before sending samples.'}</small></div>
                {user?.role === 'admin' && (assignment.partner !== String(selected.assignedPartner ?? '') || assignment.technician !== String(selected.assignedTechnician ?? '')) && <button type="button" className="btn btn--primary btn--sm" disabled={saving || !!selected.samplesSentAt || selected.status !== 'awaiting_sample' || (!!assignment.partner && !assignment.technician)} onClick={() => void assignPartner(selected, assignment.partner ? Number(assignment.partner) : null)}>{saving ? 'Assigning…' : assignment.partner ? 'Assign partner & technician' : 'Remove assignment'}</button>}
                {user?.role === 'admin' && selected.laboratory && !selected.samplesSentAt && <button type="button" className="btn btn--outline btn--sm" disabled={saving || selected.status !== 'sample_collected'} onClick={async () => { setSaving(true); setError(''); try { replaceRequest(await recordLabSamplesSent(selected.id)); setFeedback('Samples recorded as sent to the laboratory selected by the partner.') } catch (failure) { setError(failure instanceof Error ? failure.message : 'Could not record sample dispatch.') } finally { setSaving(false) } }}>Mark samples sent to {selected.laboratoryName}</button>}

                {user?.role === 'admin' && selected.channel === 'collection' && selected.status === 'awaiting_sample' && <div className="lrm-collection-workflow">
                  {!selected.riderDispatchedAt ? <><p>Once the rider is on the way, record dispatch to enable the patient’s collection code.</p><button className="btn btn--primary btn--sm" type="button" disabled={saving || !selected.laboratory} onClick={async () => { setSaving(true); setError(''); try { replaceRequest(await recordLabRiderDispatched(selected.id)); setFeedback('Rider dispatch recorded. The patient can generate a code when the rider arrives.') } catch (failure) { setError(failure instanceof Error ? failure.message : 'Could not record rider dispatch.') } finally { setSaving(false) } }}>Mark rider dispatched</button></> : <><p>Rider dispatched · {formatDateTime(selected.riderDispatchedAt)}</p><label htmlFor="admin-collection-code">Patient collection code</label><input id="admin-collection-code" inputMode="numeric" autoComplete="off" maxLength={6} placeholder="Six-digit code" value={collectionCode} onChange={event => setCollectionCode(event.target.value.replace(/\D/g, '').slice(0, 6))} /><small>When the rider arrives, ask the patient to generate a code. Verify it here to confirm sample collection.</small><button className="btn btn--primary btn--sm" type="button" disabled={saving || collectionCode.length !== 6} onClick={async () => { setSaving(true); setError(''); try { replaceRequest(await verifyLabCollectionCode(selected.id, collectionCode)); setCollectionCode(''); setFeedback('Patient code verified. Samples marked as collected.') } catch (failure) { setError(failure instanceof Error ? failure.message : 'Could not verify collection code.') } finally { setSaving(false) } }}>{saving ? 'Verifying…' : 'Verify code & confirm collection'}</button></>}
                </div>}
                <p className="lrm-info-value">Coordinator: {selected.pharmacistName || 'Unassigned'}</p>
                {!selected.assignedPharmacist && user?.id && (
                  <button className="btn btn--outline btn--sm" disabled={saving} type="button" onClick={() => { void takeCoordination(selected) }}>Coordinate this request</button>
                )}
              </div>

              {selected.notes && <div className="lrm-section"><p className="lrm-section__title">Notes</p><p className="lrm-info-value">{selected.notes}</p></div>}
              <div className="lrm-section">
                <p className="lrm-section__title">Audit trail</p>
                {selected.auditLogs.length === 0 ? <p className="lrm-info-label">No events recorded.</p> : selected.auditLogs.map((log) => (
                  <p className="lrm-info-value" key={log.id}>{log.action}<br /><small>{log.performedByName || 'System'} · {formatDateTime(log.timestamp)}</small></p>
                ))}
              </div>
            </div>
            <div className="lrm-panel__footer">
              {NEXT_STATUS[selected.status] && !(selected.channel === 'collection' && selected.status === 'awaiting_sample') && <button className="btn btn--primary btn--sm" disabled={saving} type="button" onClick={() => { void progress(selected) }}>Mark as {STATUS_LABELS[NEXT_STATUS[selected.status]!]}</button>}
              {['awaiting_sample', 'sample_collected', 'samples_sent', 'sample_received', 'processing'].includes(selected.status) && <button className="btn btn--secondary btn--sm" disabled={saving} type="button" onClick={() => { void cancel(selected) }}>Cancel request</button>}
              <button className="btn btn--outline btn--sm" type="button" onClick={() => setSelectedId(null)}>Close</button>
            </div>
          </aside>
        </>
      )}
    </div>
  )
}

export default LabRequestManagement
