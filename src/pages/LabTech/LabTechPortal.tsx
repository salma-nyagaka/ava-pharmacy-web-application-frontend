import { useWorkspaceView } from '../../hooks/useWorkspaceView'
import Dialog from '../../components/Dialog/Dialog'
import { useCallback, useEffect, useMemo, useState } from 'react'
import ProfessionalPortalShell from '../../components/ProfessionalPortalShell/ProfessionalPortalShell'
import { useAuth } from '../../context/AuthContext'
import {
  downloadLabResultFile,
  fetchStaffLabRequests,
  LabRequest,
  LabRequestStatus,
  updateLabRequest,
  uploadLabResult,
} from '../../services/labService'
import '../../styles/admin/shared/AdminEntityManagement.css'
import '../../styles/portals/LabTechPortal.css'
import '../../styles/portals/LabTechWorkspace.css'

type Tab = 'overview' | 'queue' | 'mine'

const STATUS_OPTIONS: Array<{ value: LabRequestStatus; label: string }> = [
  { value: 'awaiting_sample', label: 'Awaiting sample' },
  { value: 'sample_collected', label: 'Sample collected' },
  { value: 'samples_sent', label: 'Samples sent to lab' },
  { value: 'sample_received', label: 'Received at laboratory' },
  { value: 'processing', label: 'Processing' },
  { value: 'result_ready', label: 'Result ready' },
  { value: 'completed', label: 'Completed' },
  { value: 'cancelled', label: 'Cancelled' },
]

function errorMessage(error: unknown) {
  const detail = (error as { response?: { data?: { detail?: string; message?: string; code?: string | string[]; error?: { details?: { detail?: string; code?: string | string[] } } } } })?.response?.data
  const nested = detail?.error?.details
  const codeValue = detail?.code ?? nested?.code
  const codeError = Array.isArray(codeValue) ? codeValue[0] : codeValue
  return detail?.detail ?? detail?.message ?? nested?.detail ?? codeError ?? 'The request could not be completed. Please try again.'
}

function formatDate(value: string | null) {
  if (!value) return 'Not scheduled'
  return new Intl.DateTimeFormat('en-KE', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value))
}

export default function LabTechPortal() {
  const { user, logout } = useAuth()
  const [tab, setTab] = useWorkspaceView<Tab>(['overview', 'queue', 'mine'], 'overview')
  const [requests, setRequests] = useState<LabRequest[]>([])
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [status, setStatus] = useState<'all' | LabRequestStatus>('all')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [summary, setSummary] = useState('')
  const [flags, setFlags] = useState('')
  const [recommendation, setRecommendation] = useState('')
  const [abnormal, setAbnormal] = useState(false)
  const [resultFile, setResultFile] = useState<File | null>(null)

  const loadRequests = useCallback(async (silent = false) => {
    if (!silent) { setLoading(true); setError('') }
    try {
      setRequests(await fetchStaffLabRequests())
    } catch (requestError) {
      if (!silent) setError(errorMessage(requestError))
    } finally {
      if (!silent) setLoading(false)
    }
  }, [])

  useEffect(() => { void loadRequests() }, [loadRequests])
  useEffect(() => { const timer = window.setInterval(() => { if (!saving && document.visibilityState === 'visible') void loadRequests(true) }, 15000); return () => window.clearInterval(timer) }, [loadRequests, saving])

  const selected = useMemo(
    () => requests.find((request) => request.id === selectedId) ?? null,
    [requests, selectedId],
  )

  useEffect(() => {
    setSummary('')
    setFlags('')
    setRecommendation('')
    setAbnormal(false)
    setResultFile(null)
  }, [selectedId])

  const visibleRequests = useMemo(() => {
    const query = search.trim().toLowerCase()
    return requests
      .filter((request) => tab !== 'mine' || request.assignedTechnician === user?.id)
      .filter((request) => status === 'all' || request.status === status)
      .filter((request) => !query || [request.reference, request.patientName, request.patientPhone, request.testName]
        .some((value) => value.toLowerCase().includes(query)))
      .sort((a, b) => {
        if (a.priority !== b.priority) return a.priority === 'priority' ? -1 : 1
        return new Date(a.scheduledAt ?? a.requestedAt).getTime() - new Date(b.scheduledAt ?? b.requestedAt).getTime()
      })
  }, [requests, search, status, tab, user?.id])

  useEffect(() => { setPage(1) }, [search, status, tab])
  const totalPages = Math.max(1, Math.ceil(visibleRequests.length / 15))
  const currentPage = Math.min(page, totalPages)
  const pageRequests = visibleRequests.slice((currentPage - 1) * 15, currentPage * 15)
  const clearFilters = () => { setSearch(''); setStatus('all') }
  const advanceLabel = (request: LabRequest) => request.status === 'awaiting_sample' ? 'Confirm sample' : request.status === 'sample_received' ? 'Start processing' : 'Complete request'

  const stats = useMemo(() => ({
    queue: requests.filter((item) => !['completed', 'cancelled'].includes(item.status)).length,
    mine: requests.filter((item) => item.assignedTechnician === user?.id && !['completed', 'cancelled'].includes(item.status)).length,
    processing: requests.filter((item) => item.status === 'processing').length,
    ready: requests.filter((item) => item.status === 'result_ready').length,
  }), [requests, user?.id])

  const saveUpdate = async (request: LabRequest, payload: Parameters<typeof updateLabRequest>[1]) => {
    setSaving(true)
    setError('')
    try {
      const updated = await updateLabRequest(request.id, payload)
      setRequests((current) => current.map((item) => item.id === updated.id ? updated : item))
    } catch (requestError) {
      setError(errorMessage(requestError))
    } finally {
      setSaving(false)
    }
  }

  const advanceRequest = async (request: LabRequest) => {
    const nextStatus: Partial<Record<LabRequestStatus, LabRequestStatus>> = {
      awaiting_sample: 'sample_collected',
      sample_received: 'processing',
      result_ready: 'completed',
    }
    const next = nextStatus[request.status]
    if (next) await saveUpdate(request, { status: next })
  }

  const publishResult = async () => {
    if (!selected || !summary.trim()) {
      setError('Enter a result summary before publishing.')
      return
    }
    if (selected.assignedTechnician !== user?.id || selected.status !== 'processing') {
      setError('Your lab partner administrator must assign this processing request to you before you can publish its result.')
      return
    }
    setSaving(true)
    setError('')
    try {
      await uploadLabResult(selected.id, {
        summary: summary.trim(),
        file: resultFile,
        flags: flags.split(',').map((item) => item.trim()).filter(Boolean),
        is_abnormal: abnormal,
        recommendation: recommendation.trim(),
      })
      await loadRequests()
    } catch (requestError) {
      setError(errorMessage(requestError))
    } finally {
      setSaving(false)
    }
  }

  const navItems = [
    { id: 'overview', label: 'Overview', badge: stats.queue, icon: <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></svg> },
    { id: 'queue', label: 'Partner queue', badge: stats.processing, icon: <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"><rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/></svg> },
    { id: 'mine', label: 'My work', badge: stats.mine, icon: <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="7" width="18" height="14" rx="2"/><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2m-7 7 2 2 4-4"/></svg> },
  ]

  return (
    <ProfessionalPortalShell
      activeItemId={tab}
      navItems={navItems}
      onNavChange={(id) => setTab(id as Tab)}
      onLogout={() => { void logout() }}
      roleLabel="Lab Technician Portal"
      userName={user?.name ?? 'Lab Technician'}
      userMeta="Laboratory operations"
      accentColor="#0f766e"
    >
      <div className="admin-entity-page ltw-page">
        <header className="admin-entity-header">
          <div>
            <p className="admin-entity-eyebrow">Laboratory operations</p>
            <h1>{tab === 'mine' ? 'My assigned work' : tab === 'queue' ? 'Partner request queue' : 'Lab workflow'}</h1>
            <p>Receive home-collection samples, process assigned tests, and release results securely.</p>
          </div>
          <button className="btn btn--outline" type="button" onClick={() => void loadRequests()} disabled={loading}>{loading ? 'Refreshing…' : 'Refresh requests'}</button>
        </header>

        {error && <div className="admin-entity-alert admin-entity-alert--error" role="alert">{error}</div>}

        <section className="admin-entity-stats" aria-label="Lab request summary">
          {[
            { label: 'Open queue', value: stats.queue, icon: 'M4 4h16v16H4z M8 9h8M8 13h8M8 17h4' },
            { label: 'Assigned to me', value: stats.mine, icon: 'M20 21v-2a7 7 0 0 0-14 0v2 M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0' },
            { label: 'Processing', value: stats.processing, icon: 'M9 3h6M10 3v7l-6 9h16l-6-9V3M8 15h8' },
            { label: 'Results ready', value: stats.ready, icon: 'M9 12l2 2 4-4 M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0' },
          ].map(item => <article key={item.label}><div><span>{item.label}</span><strong>{loading ? '—' : item.value}</strong></div><span className="ltw-kpi-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75"><path d={item.icon}/></svg></span></article>)}
        </section>

        <section className="admin-entity-card">
          <div className="ltw-list-heading"><div><h2>{tab === 'mine' ? 'My requests' : 'Laboratory requests'}</h2><p>Priority requests appear first. Open a request to review its details.</p></div><span role="status">{loading ? 'Loading…' : `${visibleRequests.length} requests`}</span></div>
          <div className="admin-entity-toolbar">
            <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search patient, test or reference" aria-label="Search lab requests" />
            <select value={status} onChange={(event) => setStatus(event.target.value as typeof status)} aria-label="Filter by status">
              <option value="all">All statuses</option>
              {STATUS_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
            {(search || status !== 'all') && <button type="button" className="ltw-clear" onClick={clearFilters}>Clear filters</button>}
          </div>
          {loading ? <p className="admin-entity-empty">Loading live laboratory requests…</p> : (
            <div className="admin-entity-table-wrap">
              <table className="admin-entity-table">
                <thead><tr><th>Request</th><th>Patient</th><th>Fulfilment</th><th>Status</th><th>Technician</th><th>Actions</th></tr></thead>
                <tbody>
                  {pageRequests.map((request) => (
                    <tr key={request.id}>
                      <td><strong>{request.reference}</strong>{request.priority === 'priority' && <span className="ltw-priority">Priority</span>}<small>{request.testName}</small></td>
                      <td><strong>{request.patientName}</strong><small>{request.patientPhone}</small></td>
                      <td><strong>{request.channelLabel}</strong><small>{formatDate(request.scheduledAt)}</small></td>
                      <td><span className={`status-pill status-pill--${request.status}`}>{request.statusLabel}</span></td>
                      <td>{request.technicianName || 'Unassigned'}</td>
                      <td>
                        <div className="admin-entity-actions">
                          <button type="button" onClick={() => setSelectedId(request.id)}>View request →</button>
                          {request.assignedTechnician === user?.id && ['sample_received', 'result_ready'].includes(request.status) && !(request.channel === 'collection' && request.status === 'awaiting_sample') && (
                            <button type="button" disabled={saving} onClick={() => void advanceRequest(request)}>{advanceLabel(request)}</button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                  {!visibleRequests.length && <tr><td colSpan={6} className="admin-entity-empty"><div className="ltw-empty"><span aria-hidden="true">◎</span><strong>{search || status !== 'all' ? 'No matching requests' : tab === 'mine' ? 'No requests assigned to you' : 'Your queue is clear'}</strong><p>{search || status !== 'all' ? 'Try a different search or clear your filters.' : tab === 'mine' ? 'Your lab partner administrator will assign requests to you.' : 'New laboratory requests will appear here when they are available.'}</p>{tab === 'mine' && !search && status === 'all' && <button type="button" onClick={() => setTab('queue')}>View partner queue</button>}</div></td></tr>}
                </tbody>
              </table>
            </div>
          )}
          {!loading && visibleRequests.length > 0 && <div className="ltw-pagination"><span>{(currentPage - 1) * 15 + 1}–{Math.min(currentPage * 15, visibleRequests.length)} of {visibleRequests.length} requests</span><div><button type="button" disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)}>Previous</button><span>Page {currentPage} of {totalPages}</span><button type="button" disabled={currentPage === totalPages} onClick={() => setPage(currentPage + 1)}>Next</button></div></div>}
        </section>
      </div>

      {selected && (
        <div className="admin-entity-drawer-backdrop ltw-backdrop" role="presentation" onMouseDown={() => setSelectedId(null)}>
          <Dialog busy={saving} onClose={() => setSelectedId(null)} className="admin-entity-drawer ltw-drawer" role="dialog" aria-modal="true" aria-label={`Lab request ${selected.reference}`} onMouseDown={(event) => event.stopPropagation()}>
            <div className="admin-entity-drawer__header">
              <div><p>{selected.reference}</p><h2>{selected.testName}</h2></div>
              <button type="button" aria-label="Close" onClick={() => setSelectedId(null)}>×</button>
            </div>
            <div className="admin-entity-drawer__body">
              {error && <div className="admin-entity-alert" role="alert">{error}</div>}
              <div className="ltw-request-state"><span className={`status-pill status-pill--${selected.status}`}>{selected.statusLabel}</span><span>{selected.technicianName || 'Unassigned'}</span></div>
              {selected.assignedTechnician === user?.id && ['sample_received', 'result_ready'].includes(selected.status) && !(selected.channel === 'collection' && selected.status === 'awaiting_sample') && <button className="btn btn--outline" type="button" disabled={saving} onClick={() => void advanceRequest(selected)}>{advanceLabel(selected)}</button>}
              <div className="ltw-transfer-status"><strong>Sample delivery</strong><p>{selected.samplesReceivedAt ? `Received at laboratory · ${formatDate(selected.samplesReceivedAt)}` : selected.samplesSentAt ? `Sent to laboratory · ${formatDate(selected.samplesSentAt)}` : 'Awaiting sample dispatch by AVA'}</p></div>
              <h3>Patient and collection</h3>
              <dl className="admin-entity-details">
                <div><dt>Patient</dt><dd>{selected.patientName} · {selected.patientPhone}</dd></div>
                <div><dt>Service</dt><dd>{selected.channelLabel}</dd></div>
                {selected.channel === 'collection' && <div><dt>Collection address</dt><dd>{selected.collectionAddress}</dd></div>}
                {selected.collectionInstructions && <div><dt>Instructions</dt><dd>{selected.collectionInstructions}</dd></div>}
                <div><dt>Scheduled</dt><dd>{formatDate(selected.scheduledAt)}</dd></div>
                <div><dt>Results</dt><dd>{selected.resultDeliveryLabel}{selected.resultPickupLocation ? ` · ${selected.resultPickupLocation}` : ''}</dd></div>
              </dl>

              {selected.channel === 'collection' && selected.status === 'awaiting_sample' && <p>AVA admin coordinates rider dispatch and verifies the patient’s collection code. Your lab partner administrator assigns the laboratory technician.</p>}

              {selected.collectionVerifiedAt && <p><strong>Collection verified:</strong> {formatDate(selected.collectionVerifiedAt)} by {selected.collectionVerifiedByName}</p>}

              {selected.result ? (
                <section>
                  <h3>Released result</h3>
                  <p>{selected.result.summary}</p>
                  {selected.result.flags.length > 0 && <p><strong>Flags:</strong> {selected.result.flags.join(', ')}</p>}
                  {selected.result.file && <button className="btn btn--outline" type="button" onClick={() => void downloadLabResultFile(selected.result!)}>Download secure file</button>}
                </section>
              ) : selected.status === 'processing' && selected.assignedTechnician === user?.id ? (
                <section>
                  <h3>Publish result</h3>
                  <label className="admin-entity-field">Summary<textarea value={summary} onChange={(event) => setSummary(event.target.value)} rows={4} required /></label>
                  <label className="admin-entity-field">Flags (comma separated)<input value={flags} onChange={(event) => setFlags(event.target.value)} /></label>
                  <label className="admin-entity-field">Recommendation<textarea value={recommendation} onChange={(event) => setRecommendation(event.target.value)} rows={3} /></label>
                  <label className="admin-entity-field">Result file (PDF, JPG or PNG)<input type="file" accept="application/pdf,image/jpeg,image/png" onChange={(event) => setResultFile(event.target.files?.[0] ?? null)} /></label>
                  <label><input type="checkbox" checked={abnormal} onChange={(event) => setAbnormal(event.target.checked)} /> Contains abnormal findings</label>
                  <button className="btn btn--primary" type="button" disabled={saving} onClick={() => void publishResult()}>{saving ? 'Publishing…' : 'Publish secure result'}</button>
                </section>
              ) : (
                <p>Move the assigned request through sample collection and processing before publishing a result.</p>
              )}

              <h3>Audit trail</h3>
              {selected.auditLogs.length === 0 && <p>No activity recorded yet.</p>}
              <ol className="admin-entity-timeline">
                {selected.auditLogs.map((log) => <li key={log.id}><strong>{log.action}</strong><small>{log.performedByName || 'System'} · {formatDate(log.timestamp)}</small></li>)}
              </ol>
            </div>
          </Dialog>
        </div>
      )}
    </ProfessionalPortalShell>
  )
}
