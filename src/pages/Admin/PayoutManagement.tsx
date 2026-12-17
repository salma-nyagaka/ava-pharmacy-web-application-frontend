import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import LabRevenueAgreements from './LabRevenueAgreements'
import Dialog from '../../components/Dialog/Dialog'
import { useAuth } from '../../context/AuthContext'
import { useAdminRecordStats } from '../../hooks/useAdminRecordStats'
import { logAdminAction } from '../../data/adminAudit'
import type { AdminPayout, PayoutMethod, PayoutRole, PayoutStatus } from '../../data/payouts'
import type { PayoutRule } from '../../data/payoutRules'
import { payoutService } from '../../services/payoutService'
import '../../styles/admin/PayoutManagement.css'

const roles: PayoutRole[] = ['Doctor', 'Pediatrician', 'Lab Partner', 'Lab Technician', 'Pharmacist']
const methods: PayoutMethod[] = ['Bank Transfer', 'M-Pesa', 'Cheque', 'Cash']
const statuses: PayoutStatus[] = ['Draft', 'Pending', 'Approved', 'Processing', 'On hold', 'Paid', 'Failed', 'Reversed', 'Cancelled']
const money = (value: number) => `KSh ${value.toLocaleString('en-KE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const date = (value?: string) => value && !Number.isNaN(Date.parse(value)) ? new Date(value).toLocaleDateString('en-KE', { day: 'numeric', month: 'short', year: 'numeric' }) : '—'
const localDateTime = () => {
  const now = new Date()
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 19)
}
const currentPeriod = () => new Date().toLocaleDateString('en-KE', { month: 'long', year: 'numeric' })
const message = (error: unknown) => {
  const response = (error as { response?: { data?: { error?: { message?: string }; detail?: string } } })?.response?.data
  return response?.error?.message || response?.detail || 'We couldn’t save your changes. Please try again.'
}
const initialForm = () => ({ role: 'Doctor' as PayoutRole, recipient: '', period: currentPeriod(), gross: '', method: 'Bank Transfer' as PayoutMethod, source: 'manual_adjustment', reference: '', commission: '0', withholding: '0', deduction: '0', notes: '' })
type Queue = 'all' | 'open' | 'review' | 'ready' | 'paid' | 'attention'
const queues: Array<{ id: Queue; label: string; statuses?: PayoutStatus[] }> = [
  { id: 'all', label: 'All payouts' }, { id: 'review', label: 'To review', statuses: ['Draft', 'Pending'] },
  { id: 'ready', label: 'Ready to pay', statuses: ['Approved', 'Processing'] },
  { id: 'paid', label: 'Paid', statuses: ['Paid'] }, { id: 'attention', label: 'Needs attention', statuses: ['Failed', 'On hold', 'Reversed'] },
]
const statusClass = (status: PayoutStatus) => status.toLowerCase().replace(/\s+/g, '-')
const actionLabel: Record<string, string> = { submit: 'Submit for approval', approve: 'Approve payout', process: 'Mark as processing', mark_paid: 'Record payment', retry: 'Retry review', release: 'Release hold', reconcile: 'Reconcile payment', unmatch: 'Mark unmatched', flag_exception: 'Flag exception', hold: 'Put on hold', cancel: 'Cancel payout', reverse: 'Record reversal', mark_failed: 'Record failed payment' }
const nextAction = (status: PayoutStatus) => ({ Draft: 'submit', Pending: 'approve', Approved: 'mark_paid', Processing: 'mark_paid', Failed: 'retry', 'On hold': 'release' } as Partial<Record<PayoutStatus, string>>)[status]

export default function PayoutManagement({ embedded = false }: { embedded?: boolean }) {
  const { user } = useAuth()
  const [payouts, setPayouts] = useState<AdminPayout[]>([])
  const [rules, setRules] = useState<PayoutRule[]>([])
  const [professionals, setProfessionals] = useState<Array<{ id: string; name: string; role: PayoutRole }>>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [lastRefresh, setLastRefresh] = useState<Date | null>(null)
  const [tab, setTab] = useState<'payouts' | 'rules' | 'agreements'>('payouts')
  const [queue, setQueue] = useState<Queue>('all')
  const [search, setSearch] = useState('')
  const [role, setRole] = useState('all')
  const [status, setStatus] = useState('all')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(10)
  const [notice, setNotice] = useState('')
  const [actionError, setActionError] = useState('')
  const [busy, setBusy] = useState(false)
  const busyRef = useRef(false)
  const [detailId, setDetailId] = useState<number | null>(null)
  const detail = payouts.find(payout => payout.backendId === detailId)
  const [createOpen, setCreateOpen] = useState(false)
  const [step, setStep] = useState(0)
  const [form, setForm] = useState(initialForm)
  const [formError, setFormError] = useState('')
  const formHeading = useRef<HTMLHeadingElement>(null)
  const [paymentTarget, setPaymentTarget] = useState<AdminPayout | null>(null)
  const [payment, setPayment] = useState({ method: 'M-Pesa' as PayoutMethod, reference: '', time: '' })
  const [paymentError, setPaymentError] = useState('')
  const [reasonTarget, setReasonTarget] = useState<{ payout: AdminPayout; action: string } | null>(null)
  const [reason, setReason] = useState('')
  const [reasonError, setReasonError] = useState('')
  const [ruleRole, setRuleRole] = useState<PayoutRole>('Doctor')
  const [ruleAmount, setRuleAmount] = useState('')
  const [ruleActive, setRuleActive] = useState(true)
  const [ruleError, setRuleError] = useState('')
  const { count, ready: statsReady } = useAdminRecordStats('payouts', 'all', payouts)
  const statAmount = (key: string) => { const value = count(key); return typeof value === 'number' ? money(value) : value }

  const refresh = useCallback(async () => {
    setLoading(true)
    try {
      const [records, rates, recipients] = await Promise.all([payoutService.list(), payoutService.listRules(), payoutService.recipients()])
      setPayouts(records); setRules(rates); setProfessionals(recipients)
      setLoadError(''); setLastRefresh(new Date())
    } catch (error) { setLoadError(message(error)) }
    finally { setLoading(false) }
  }, [])
  useEffect(() => {
    void refresh()
    const interval = window.setInterval(() => { if (!busyRef.current) void refresh() }, 5 * 60 * 1000)
    return () => window.clearInterval(interval)
  }, [refresh])
  useEffect(() => { setPage(1) }, [search, role, status, queue, pageSize])
  useEffect(() => { if (createOpen) formHeading.current?.focus() }, [step, createOpen])

  const filtered = useMemo(() => payouts.filter(payout => {
    const group = queues.find(item => item.id === queue)
    if (queue === 'open' && !['Draft', 'Pending', 'Approved', 'Processing', 'On hold'].includes(payout.status)) return false
    if (group?.statuses && !group.statuses.includes(payout.status)) return false
    return (role === 'all' || payout.role === role) && (status === 'all' || payout.status === status) &&
      [payout.id, payout.recipientName, payout.role, payout.reference, payout.taskId, payout.period].some(value => value?.toLowerCase().includes(search.trim().toLowerCase()))
  }), [payouts, queue, role, status, search])
  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize))
  const currentPage = Math.min(page, totalPages)
  const rows = filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize)
  const hasFilters = search || role !== 'all' || status !== 'all' || queue !== 'all'
  const clearFilters = () => { setSearch(''); setRole('all'); setStatus('all'); setQueue('all'); setPage(1) }
  const changeQueue = (value: Queue) => { setQueue(value); setStatus('all'); setPage(1) }
  const recipient = professionals.find(person => person.id === form.recipient)
  const gross = Number(form.gross)
  const deductions = Number(form.commission) + Number(form.withholding) + Number(form.deduction)
  const net = gross - deductions
  const setField = <K extends keyof ReturnType<typeof initialForm>>(field: K, value: ReturnType<typeof initialForm>[K]) => { setForm(previous => ({ ...previous, [field]: value })); setFormError('') }

  const runAction = async (payout: AdminPayout, action: string, extras: Record<string, unknown> = {}) => {
    if (!payout.backendId || busyRef.current) return false
    busyRef.current = true; setBusy(true); setActionError(''); setNotice('')
    try {
      const updated = await payoutService.action(payout.backendId, action, extras)
      setPayouts(previous => previous.map(item => item.backendId === updated.backendId ? updated : item))
      logAdminAction({ action: actionLabel[action] || action, entity: 'Payout', entityId: payout.id, detail: `${payout.recipientName} · ${updated.status}` })
      setNotice(`${payout.id}: ${actionLabel[action] || 'Payout updated'} completed.`)
      return true
    } catch (error) { setActionError(message(error)); return false }
    finally { busyRef.current = false; setBusy(false) }
  }
  const openPayment = (payout: AdminPayout) => {
    setPaymentTarget(payout); setPayment({ method: methods.includes(payout.method) ? payout.method : 'M-Pesa', reference: '', time: localDateTime() }); setPaymentError(''); setActionError('')
  }
  const primary = (payout: AdminPayout) => {
    const action = nextAction(payout.status)
    if (action === 'mark_paid') openPayment(payout)
    else if (action) void runAction(payout, action)
  }
  const approvalBlocked = (payout: AdminPayout) => payout.status === 'Pending' && payout.createdById === user?.id
  const openReason = (payout: AdminPayout, action: string) => { setReasonTarget({ payout, action }); setReason(''); setReasonError(''); setActionError('') }
  const openCreate = () => { setForm(initialForm()); setStep(0); setFormError(''); setActionError(''); setCreateOpen(true) }

  const validateStep = () => {
    if (step === 0 && !recipient) { setFormError('Choose the professional who will receive this payout.'); return false }
    if (step === 1) {
      if (!form.period.trim() || !form.reference.trim()) { setFormError('Enter a payment period and a unique source reference.'); return false }
      if (!form.gross.trim() || !Number.isFinite(gross) || gross <= 0 || [form.commission, form.withholding, form.deduction].some(value => !Number.isFinite(Number(value)) || Number(value) < 0) || deductions > gross) {
        setFormError('Enter a positive gross amount. Deductions must be zero or more and cannot exceed the gross amount.'); return false
      }
      if (form.source === 'consultation' && !['Doctor', 'Pediatrician'].includes(form.role)) { setFormError('Consultation payouts are available for doctors and pediatricians.'); return false }
    }
    return true
  }
  const submitCreate = async (event: FormEvent) => {
    event.preventDefault()
    if (busyRef.current || !validateStep()) return
    if (step < 2) { setStep(step + 1); return }
    if (!recipient) return
    busyRef.current = true; setBusy(true); setFormError('')
    try {
      const created = await payoutService.create({ recipient: Number(form.recipient), recipientName: recipient.name, role: form.role, period: form.period.trim(), amount: gross, method: form.method, sourceType: form.source, sourceReference: form.reference.trim(), commission: Number(form.commission), withholding: Number(form.withholding), deduction: Number(form.deduction), notes: form.notes.trim() || undefined })
      setPayouts(previous => [created, ...previous.filter(item => item.backendId !== created.backendId)])
      logAdminAction({ action: 'Create payout draft', entity: 'Payout', entityId: created.id, detail: `${recipient.name} · ${money(created.amount)}` })
      setCreateOpen(false); setTab('payouts'); clearFilters(); setDetailId(created.backendId ?? null)
      setNotice(`${created.id} saved as a draft. Submit it when you’re ready for another admin to approve.`)
    } catch (error) { setFormError(message(error)) }
    finally { busyRef.current = false; setBusy(false) }
  }
  const saveRule = async (event: FormEvent) => {
    event.preventDefault()
    if (!ruleAmount.trim() || !Number.isFinite(Number(ruleAmount)) || Number(ruleAmount) < 0) { setRuleError('Enter a rate of zero or more.'); return }
    if (busyRef.current) return
    busyRef.current = true; setBusy(true); setRuleError('')
    try {
      const existing = rules.find(rule => rule.role === ruleRole)
      const saved = await payoutService.saveRule({ ...existing, role: ruleRole, amount: Number(ruleAmount), active: ruleActive, currency: 'KSh' })
      setRules(previous => [...previous.filter(rule => rule.role !== saved.role), saved])
      setNotice(`${ruleRole} reference rate saved.`)
    } catch (error) { setRuleError(message(error)) }
    finally { busyRef.current = false; setBusy(false) }
  }
  const editRule = (rule: PayoutRule) => { setRuleRole(rule.role); setRuleAmount(String(rule.amount)); setRuleActive(rule.active); setRuleError('') }
  const exportCsv = () => {
    const escape = (value: string | number) => `"${String(value).replace(/^[=+@\-\t\r]/, "'$&").replace(/"/g, '""')}"`
    const content = [['Payout', 'Recipient', 'Role', 'Period', 'Net amount (KES)', 'Method', 'Payment reference', 'Source reference', 'Status'], ...filtered.map(payout => [payout.id, payout.recipientName, payout.role, payout.period, payout.amount, payout.method, payout.reference, payout.taskId || '', payout.status])].map(row => row.map(escape).join(',')).join('\r\n')
    const url = URL.createObjectURL(new Blob(['\uFEFF' + content], { type: 'text/csv;charset=utf-8;' }))
    const link = document.createElement('a'); link.href = url; link.download = `payouts-${new Date().toISOString().slice(0, 10)}.csv`; link.click(); URL.revokeObjectURL(url)
  }

  return <section className={`payout-page ${embedded ? 'payout-page--embedded' : 'admin-page'}`} aria-label="Provider payouts">
    <header className="payout-header">
      <div><p className="payout-eyebrow">PROVIDER PAYMENTS</p>{embedded ? <h2>Payouts</h2> : <h1>Payouts</h1>}<p>Completed doctor and pediatrician consultations are listed automatically when this page loads. Review, approve, then record payment.</p></div>
      <div className="payout-header__actions"><button className="payout-button payout-button--quiet" type="button" disabled={loading} onClick={() => void refresh()}>{loading ? 'Refreshing…' : '↻ Refresh'}</button><button className="payout-button payout-button--primary" type="button" disabled={loading || !!loadError} onClick={openCreate}>＋ Manual adjustment</button></div>
    </header>
    <div className="payout-notice"><span className="payout-notice__icon" aria-hidden="true">i</span><p><strong>Payments are made outside this platform.</strong> Use this page to approve and track them, then add the bank or M-Pesa reference after payment.</p></div>
    <div className="payout-summary" aria-label="Payout overview">
      <button className="payout-kpi" type="button" onClick={() => changeQueue('open')} aria-pressed={queue === 'open'}>
        <span className="payout-kpi__body"><span className="payout-kpi__label">Open payouts</span><strong className="payout-kpi__value">{statAmount('pendingAmount')}</strong><span className="payout-sr-only">{count('pending')} awaiting completion</span></span>
        <span className="payout-kpi__icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 13h8M8 17h6"/></svg></span>
      </button>
      <button className="payout-kpi" type="button" onClick={() => changeQueue('paid')} aria-pressed={queue === 'paid'}>
        <span className="payout-kpi__body"><span className="payout-kpi__label">Payments recorded</span><strong className="payout-kpi__value">{count('paid')}</strong><span className="payout-sr-only">Completed payout records</span></span>
        <span className="payout-kpi__icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><path d="m22 4-10 10-3-3"/></svg></span>
      </button>
      <button className="payout-kpi payout-kpi--attention" type="button" onClick={() => changeQueue('attention')} aria-pressed={queue === 'attention'}>
        <span className="payout-kpi__body"><span className="payout-kpi__label">Failed payouts</span><strong className="payout-kpi__value">{count('failed')}</strong><span className="payout-sr-only">{statAmount('failedAmount')} to follow up</span></span>
        <span className="payout-kpi__icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75"><circle cx="12" cy="12" r="10"/><path d="M12 7v6m0 4h.01"/></svg></span>
      </button>
      <div className="payout-kpi payout-kpi--total">
        <span className="payout-kpi__body"><span className="payout-kpi__label">Total paid</span><strong className="payout-kpi__value">{statAmount('totalAmount')}</strong><span className="payout-sr-only">Across all recorded payments</span></span>
        <span className="payout-kpi__icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18M7 15h3"/></svg></span>
      </div>
    </div>
    {!statsReady && lastRefresh && <p className="payout-muted" role="status">Overview totals are loading or unavailable. The payout list is shown below.</p>}
    <div className="payout-view-tabs" aria-label="Payout sections"><button type="button" aria-pressed={tab === 'payouts'} onClick={() => setTab('payouts')}>Payout records</button><button type="button" aria-pressed={tab === 'rules'} onClick={() => setTab('rules')}>Reference rates</button><button type="button" aria-pressed={tab === 'agreements'} onClick={() => setTab('agreements')}>Lab agreements</button></div>
    {notice && <div className="payout-feedback payout-feedback--success" role="status"><span>{notice}</span><button type="button" aria-label="Dismiss update" onClick={() => setNotice('')}>×</button></div>}
    {loadError && <div className="payout-feedback payout-feedback--error" role="alert"><span>Couldn’t refresh payouts. {loadError}</span><button type="button" disabled={loading} onClick={() => void refresh()}>Try again</button></div>}
    {actionError && !paymentTarget && !reasonTarget && <div className="payout-feedback payout-feedback--error" role="alert"><span>{actionError}</span><button type="button" aria-label="Dismiss error" onClick={() => setActionError('')}>×</button></div>}
    {tab === 'agreements' ? <LabRevenueAgreements /> : tab === 'payouts' ? <div className="payout-panel" aria-busy={loading}>
      <div className="payout-panel__heading"><div><h3>Manage payouts</h3><p>Choose a queue to find the next task.</p></div><button className="payout-button payout-button--secondary" type="button" onClick={exportCsv} disabled={!filtered.length}>Export CSV</button></div>
      <div className="payout-queues" aria-label="Payout queues">{queues.map(item => <button type="button" key={item.id} aria-pressed={queue === item.id} onClick={() => changeQueue(item.id)}>{item.label}</button>)}</div>
      <div className="payout-filters"><label className="payout-search"><span className="payout-sr-only">Search payouts</span><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/></svg><input type="search" placeholder="Search recipient or reference…" value={search} onChange={event => setSearch(event.target.value)} /></label><label><span className="payout-sr-only">Filter by role</span><select value={role} onChange={event => setRole(event.target.value)}><option value="all">All professionals</option>{roles.map(item => <option key={item}>{item}</option>)}</select></label><label><span className="payout-sr-only">Filter by status</span><select value={status} onChange={event => { setStatus(event.target.value); setQueue('all') }}><option value="all">All statuses</option>{statuses.map(item => <option key={item}>{item}</option>)}</select></label>{hasFilters && <button className="payout-text-button" type="button" onClick={clearFilters}>Clear filters</button>}</div>
      <div className="payout-table-scroll" tabIndex={0} role="region" aria-label="Payout records table"><table className="payout-table"><thead><tr><th>Professional</th><th>Payout / period</th><th className="payout-number">Net amount</th><th>Status</th><th>Next step</th><th><span className="payout-sr-only">Details</span></th></tr></thead><tbody>
        {rows.map(payout => <tr key={payout.id}><td><div className="payout-professional"><span className="payout-avatar" aria-hidden="true">{payout.recipientName.split(/\s+/).filter(Boolean).map(part => part[0]).slice(0, 2).join('').toUpperCase() || '?'}</span><div><strong>{payout.recipientName}</strong><span>{payout.role}</span></div></div></td><td><button className="payout-reference" type="button" onClick={() => { setDetailId(payout.backendId ?? null); setActionError('') }}>{payout.id}</button><span className="payout-cell-note">{payout.period || date(payout.requestedAt)}</span><span className="payout-cell-note">{payout.source} · {payout.taskId}</span></td><td className="payout-number"><strong>{money(payout.amount)}</strong><span className="payout-cell-note">{payout.method}</span></td><td><span className={`payout-badge payout-badge--${statusClass(payout.status)}`}>{payout.status === 'Pending' ? 'Awaiting approval' : payout.status}</span>{payout.paidAt && <span className="payout-cell-note">{date(payout.paidAt)}</span>}</td><td>{nextAction(payout.status) ? <><button className="payout-button payout-button--next" type="button" disabled={busy || approvalBlocked(payout)} title={approvalBlocked(payout) ? 'Another admin must approve a payout you created.' : undefined} onClick={() => primary(payout)}>{actionLabel[nextAction(payout.status)!]}</button>{approvalBlocked(payout) && <span className="payout-cell-note">Another admin must approve</span>}</> : <span className="payout-cell-note">{payout.status === 'Paid' ? (payout.reconciliationStatus === 'Matched' ? 'Reconciled' : 'Review reconciliation') : 'No action needed'}</span>}</td><td><button className="payout-more" type="button" aria-label={`View ${payout.id} details and actions`} onClick={() => { setDetailId(payout.backendId ?? null); setActionError('') }}>View <span aria-hidden="true">↗</span></button></td></tr>)}
        {!rows.length && <tr><td colSpan={6}><div className="payout-empty"><span className="payout-empty__icon" aria-hidden="true">≡</span><h3>{loading ? 'Loading payouts…' : loadError && !lastRefresh ? 'Payouts couldn’t be loaded' : hasFilters ? 'No payouts match these filters' : 'Your payout list starts here'}</h3><p>{loading ? 'Getting the latest records.' : loadError && !lastRefresh ? 'Try refreshing to reconnect to your payout records.' : hasFilters ? 'Try another queue, recipient name, or reference.' : 'Create a draft for a doctor, pediatrician, lab partner, or other professional.'}</p>{!loading && !loadError && <button className="payout-button payout-button--secondary" type="button" onClick={hasFilters ? clearFilters : openCreate}>{hasFilters ? 'Clear filters' : 'Create your first payout'}</button>}</div></td></tr>}
      </tbody></table></div>
      <footer className="payout-pagination"><span>{filtered.length ? `${(currentPage - 1) * pageSize + 1}–${Math.min(currentPage * pageSize, filtered.length)} of ${filtered.length} payouts` : '0 payouts'}{lastRefresh && <small>Updated {lastRefresh.toLocaleTimeString('en-KE', { hour: '2-digit', minute: '2-digit' })}</small>}</span><div><label>Rows <select aria-label="Rows per page" value={pageSize} onChange={event => setPageSize(Number(event.target.value))}>{[10, 20, 50].map(size => <option key={size}>{size}</option>)}</select></label><button className="payout-button payout-button--secondary" type="button" disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)}>Previous</button><span>{currentPage} / {totalPages}</span><button className="payout-button payout-button--secondary" type="button" disabled={currentPage === totalPages} onClick={() => setPage(currentPage + 1)}>Next</button></div></footer>
    </div> : <div className="payout-rates-layout"><section className="payout-panel"><div className="payout-panel__heading"><div><h3>Reference rates</h3><p>Suggested rates for manual payouts. Consultation payouts use recorded earnings.</p></div></div><div className="payout-rate-list">{rules.length ? rules.map(rule => <div className="payout-rate" key={rule.role}><div><strong>{rule.role}</strong><span>{money(rule.amount)} per task</span></div><span className={`payout-badge ${rule.active ? 'payout-badge--paid' : 'payout-badge--cancelled'}`}>{rule.active ? 'Active' : 'Paused'}</span><button className="payout-button payout-button--secondary" type="button" disabled={busy} onClick={() => editRule(rule)}>Edit rate</button></div>) : <p className="payout-muted">{loading ? 'Loading reference rates…' : 'No reference rates yet. Add one using the form.'}</p>}</div></section><form className="payout-panel payout-rate-form" onSubmit={saveRule}><h3>{rules.some(rule => rule.role === ruleRole) ? 'Update reference rate' : 'Add reference rate'}</h3><p className="payout-muted">Changes apply when you select this rate for a new manual payout.</p><label className="payout-field">Professional role<select value={ruleRole} disabled={busy} onChange={event => { const role = event.target.value as PayoutRole; const existing = rules.find(rule => rule.role === role); setRuleRole(role); setRuleAmount(existing ? String(existing.amount) : ''); setRuleActive(existing?.active ?? true); setRuleError('') }}>{roles.map(item => <option key={item}>{item}</option>)}</select></label><label className="payout-field">Rate per task (KSh)<input type="number" min="0" step="0.01" required value={ruleAmount} disabled={busy} onChange={event => setRuleAmount(event.target.value)} /></label><label className="payout-checkbox"><input type="checkbox" checked={ruleActive} disabled={busy} onChange={event => setRuleActive(event.target.checked)} />Rate is active</label>{ruleError && <p className="payout-field-error" role="alert">{ruleError}</p>}<button className="payout-button payout-button--primary" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save reference rate'}</button></form></div>}

    {detail && <div className="payout-overlay" onClick={() => { if (!busy) setDetailId(null) }}><Dialog className="payout-dialog payout-dialog--detail" busy={busy} onClose={() => setDetailId(null)} onClick={event => event.stopPropagation()}><header className="payout-dialog__header"><div><p className="payout-eyebrow">PAYOUT DETAILS</p><h2>{detail.id}</h2></div><button className="payout-close" type="button" disabled={busy} aria-label="Close payout details" onClick={() => setDetailId(null)}>×</button></header><div className="payout-dialog__body"><div className="payout-detail-hero"><div><h3>{detail.recipientName}</h3><p>{detail.role} · {detail.period}</p></div><strong>{money(detail.amount)}</strong><span className={`payout-badge payout-badge--${statusClass(detail.status)}`}>{detail.status === 'Pending' ? 'Awaiting approval' : detail.status}</span></div><ol className="payout-progress" aria-label="Payout progress">{['Draft', 'Approval', 'Payment', 'Complete'].map((label, index) => <li key={label} className={index <= (detail.status === 'Draft' ? 0 : ['Pending', 'On hold'].includes(detail.status) ? 1 : ['Approved', 'Processing', 'Failed'].includes(detail.status) ? 2 : detail.status === 'Paid' ? 3 : -1) ? 'is-reached' : ''}><span>{index + 1}</span>{label}</li>)}</ol><dl className="payout-breakdown"><div><dt>Gross amount</dt><dd>{money(detail.grossAmount ?? detail.amount)}</dd></div><div><dt>Commission</dt><dd>− {money(detail.commissionAmount ?? 0)}</dd></div><div><dt>Withholding</dt><dd>− {money(detail.withholdingAmount ?? 0)}</dd></div><div><dt>Other deductions</dt><dd>− {money(detail.deductionAmount ?? 0)}</dd></div><div className="payout-breakdown__total"><dt>Net payout</dt><dd>{money(detail.amount)}</dd></div></dl><dl className="payout-detail-fields"><div><dt>Source reference</dt><dd>{detail.taskId || '—'}</dd></div><div><dt>Payment method</dt><dd>{detail.method}</dd></div><div><dt>Payment reference</dt><dd>{detail.reference || 'Not recorded yet'}</dd></div><div><dt>Reconciliation</dt><dd>{detail.reconciliationStatus || 'Unmatched'}</dd></div><div><dt>Created</dt><dd>{date(detail.requestedAt)}</dd></div><div><dt>Paid</dt><dd>{date(detail.paidAt)}</dd></div></dl>{detail.holdReason && <p className="payout-field-error">{detail.holdReason}</p>}{detail.notes && <div className="payout-detail-note"><h3>Notes</h3><p>{detail.notes}</p></div>}{approvalBlocked(detail) && <p className="payout-inline-info">You created this payout. Another admin needs to approve it.</p>}{actionError && <p className="payout-field-error" role="alert">{actionError}</p>}<details className="payout-disclosure"><summary>More actions</summary><div className="payout-secondary-actions">{detail.status === 'Approved' && <button className="payout-button payout-button--secondary" type="button" disabled={busy} onClick={() => void runAction(detail, 'process')}>Mark as processing</button>}{['Pending', 'Approved', 'Processing'].includes(detail.status) && <button className="payout-button payout-button--secondary" type="button" disabled={busy} onClick={() => openReason(detail, 'hold')}>Put on hold</button>}{['Approved', 'Processing'].includes(detail.status) && <button className="payout-button payout-button--danger" type="button" disabled={busy} onClick={() => openReason(detail, 'mark_failed')}>Record failed payment</button>}{['Draft', 'Pending', 'Approved', 'Failed', 'On hold'].includes(detail.status) && <button className="payout-button payout-button--danger" type="button" disabled={busy} onClick={() => openReason(detail, 'cancel')}>Cancel payout</button>}{detail.status === 'Paid' && <button className="payout-button payout-button--danger" type="button" disabled={busy} onClick={() => openReason(detail, 'reverse')}>Record reversal</button>}{['Paid', 'Reversed'].includes(detail.status) && <>{detail.reconciliationStatus !== 'Matched' && <button className="payout-button payout-button--secondary" type="button" disabled={busy} onClick={() => void runAction(detail, 'reconcile')}>Reconcile payment</button>}{detail.reconciliationStatus !== 'Unmatched' && <button className="payout-button payout-button--secondary" type="button" disabled={busy} onClick={() => void runAction(detail, 'unmatch')}>Mark unmatched</button>}{detail.reconciliationStatus !== 'Exception' && <button className="payout-button payout-button--secondary" type="button" disabled={busy} onClick={() => openReason(detail, 'flag_exception')}>Flag exception</button>}</>}{detail.status === 'Cancelled' && <p className="payout-muted">This payout is closed.</p>}</div></details><details className="payout-disclosure"><summary>Activity history <span>{detail.auditLogs?.length || 0}</span></summary><ol className="payout-history">{detail.auditLogs?.length ? detail.auditLogs.map(log => <li key={log.id}><strong>{actionLabel[log.action] || log.action.replace(/_/g, ' ')}</strong><span>{log.actor_name || 'System'} · {new Date(log.created_at).toLocaleString('en-KE')}</span>{log.reason && <p>{log.reason}</p>}</li>) : <li>No activity recorded yet.</li>}</ol></details></div><footer className="payout-dialog__footer"><button className="payout-button payout-button--secondary" type="button" disabled={busy} onClick={() => setDetailId(null)}>Close</button>{nextAction(detail.status) && <button className="payout-button payout-button--primary" type="button" disabled={busy || approvalBlocked(detail)} onClick={() => primary(detail)}>{busy ? 'Updating…' : actionLabel[nextAction(detail.status)!]}</button>}</footer></Dialog></div>}

    {createOpen && <div className="payout-overlay"><Dialog className="payout-dialog payout-dialog--create" busy={busy} onClose={() => setCreateOpen(false)}><header className="payout-dialog__header"><div><p className="payout-eyebrow">NEW PAYOUT</p><h2>Create a payout</h2></div><button type="button" className="payout-close" disabled={busy} aria-label="Close new payout" onClick={() => setCreateOpen(false)}>×</button></header><ol className="payout-progress payout-progress--form" aria-label="Create payout steps">{['Choose recipient', 'Payment details', 'Review & save'].map((label, index) => <li key={label} className={index <= step ? 'is-reached' : ''} aria-current={index === step ? 'step' : undefined}><span>{index + 1}</span>{label}</li>)}</ol><form onSubmit={submitCreate}><div className="payout-dialog__body"><h3 tabIndex={-1} ref={formHeading}>{['Who is this payout for?', 'Add the payout details', 'Review your payout'][step]}</h3><p className="payout-muted">{['Select an active professional account.', 'Enter the amount and the record this payout relates to.', 'Save as a draft, then submit for approval. No money is sent.'][step]}</p>{step === 0 && <div className="payout-form-grid"><label className="payout-field">Professional role<select value={form.role} disabled={busy} onChange={event => setForm(previous => ({ ...previous, role: event.target.value as PayoutRole, recipient: '', source: 'manual_adjustment' }))}>{roles.map(item => <option key={item}>{item}</option>)}</select></label><label className="payout-field">Recipient<select value={form.recipient} required disabled={busy} onChange={event => setField('recipient', event.target.value)}><option value="">Choose a {form.role.toLowerCase()}</option>{professionals.filter(person => person.role === form.role).map(person => <option key={person.id} value={person.id}>{person.name}</option>)}</select></label>{!professionals.some(person => person.role === form.role) && <p className="payout-inline-info payout-form-wide">No active {form.role.toLowerCase()} accounts are available. Activate a professional account before creating a payout.</p>}</div>}{step === 1 && <><div className="payout-form-grid"><label className="payout-field">Gross amount (KSh)<input type="number" min="0.01" step="0.01" required inputMode="decimal" value={form.gross} onChange={event => setField('gross', event.target.value)} placeholder="0.00" /></label><label className="payout-field">Payment method<select value={form.method} onChange={event => setField('method', event.target.value as PayoutMethod)}>{methods.map(item => <option key={item}>{item}</option>)}</select></label><label className="payout-field">Payment period<input required maxLength={80} value={form.period} onChange={event => setField('period', event.target.value)} placeholder="e.g. November 2026" /></label><label className="payout-field">Payout source<select value={form.source} onChange={event => setField('source', event.target.value)}><option value="manual_adjustment">Manual payout / adjustment</option>{['Doctor', 'Pediatrician'].includes(form.role) && <option value="consultation">Completed paid consultation</option>}</select></label><label className="payout-field payout-form-wide">Source reference<input required maxLength={120} value={form.reference} onChange={event => setField('reference', event.target.value)} placeholder={form.source === 'consultation' ? 'CONS-…' : 'Unique service or adjustment reference'} /><small>{form.source === 'consultation' ? 'Use the CONS reference and its recorded gross fee and commission.' : 'A unique reference prevents recording the same payout twice. This is not the bank or M-Pesa payment reference.'}</small></label></div><details className="payout-disclosure" open={form.source === 'consultation' || undefined}><summary>Deductions <span>{deductions > 0 ? money(deductions) : 'Optional'}</span></summary><div className="payout-form-grid payout-form-grid--three">{(['commission', 'withholding', 'deduction'] as const).map((field, index) => <label className="payout-field" key={field}>{['Commission (KSh)', 'Withholding (KSh)', 'Other deductions (KSh)'][index]}<input type="number" min="0" step="0.01" value={form[field]} onChange={event => setField(field, event.target.value)} /></label>)}</div></details><label className="payout-field">Notes <span className="payout-muted">(optional)</span><textarea rows={2} maxLength={2000} value={form.notes} onChange={event => setField('notes', event.target.value)} placeholder="Add context for the approving admin" /></label>{form.source === 'manual_adjustment' && rules.some(rule => rule.role === form.role && rule.active) && <button className="payout-text-button" type="button" onClick={() => setField('gross', String(rules.find(rule => rule.role === form.role && rule.active)!.amount))}>Use {form.role.toLowerCase()} reference rate ({money(rules.find(rule => rule.role === form.role && rule.active)!.amount)})</button>}<div className="payout-net-preview"><span>Net amount to pay</span><strong>{Number.isFinite(net) && net >= 0 ? money(net) : 'Check amounts'}</strong></div></>}{step === 2 && <><div className="payout-review-recipient"><span className="payout-avatar" aria-hidden="true">✓</span><div><strong>{recipient?.name}</strong><span>{form.role}</span></div><span className="payout-badge payout-badge--draft">Draft</span></div><dl className="payout-breakdown"><div><dt>Gross amount</dt><dd>{money(gross)}</dd></div><div><dt>Total deductions</dt><dd>− {money(deductions)}</dd></div><div className="payout-breakdown__total"><dt>Net payout</dt><dd>{money(net)}</dd></div></dl><dl className="payout-detail-fields"><div><dt>Payment period</dt><dd>{form.period}</dd></div><div><dt>Payment method</dt><dd>{form.method}</dd></div><div><dt>Source</dt><dd>{form.source === 'consultation' ? 'Consultation earning' : 'Manual payout / adjustment'}</dd></div><div><dt>Source reference</dt><dd>{form.reference}</dd></div></dl>{form.notes && <p className="payout-detail-note">{form.notes}</p>}<p className="payout-inline-info">After saving, submit the draft. A different admin must approve it before payment can be recorded.</p></>}{formError && <p className="payout-field-error" role="alert">{formError}</p>}</div><footer className="payout-dialog__footer"><button className="payout-button payout-button--secondary" type="button" disabled={busy} onClick={() => { if (step > 0) { setStep(step - 1); setFormError('') } else setCreateOpen(false) }}>{step > 0 ? 'Back' : 'Cancel'}</button><button className="payout-button payout-button--primary" type="submit" disabled={busy}>{busy ? 'Saving…' : step === 2 ? 'Save draft' : 'Continue'}</button></footer></form></Dialog></div>}

    {paymentTarget && <div className="payout-overlay"><Dialog className="payout-dialog payout-dialog--small" busy={busy} onClose={() => setPaymentTarget(null)}><header className="payout-dialog__header"><div><p className="payout-eyebrow">PAYMENT RECORD</p><h2>Record a payment</h2></div><button className="payout-close" type="button" disabled={busy} aria-label="Close payment form" onClick={() => setPaymentTarget(null)}>×</button></header><form onSubmit={async event => { event.preventDefault(); if (busyRef.current) return; const paidAt = new Date(payment.time); if (!payment.reference.trim() || Number.isNaN(paidAt.getTime()) || paidAt > new Date() || paidAt < new Date(paymentTarget.requestedAt)) { setPaymentError('Enter a payment reference and a valid time between the payout request and now.'); return } const success = await runAction(paymentTarget, 'mark_paid', { payment_reference: payment.reference.trim(), provider_transaction_id: payment.reference.trim(), method: ({ 'Bank Transfer': 'bank_transfer', 'M-Pesa': 'mpesa', Cheque: 'cheque', Cash: 'cash', Card: 'bank_transfer' })[payment.method], paid_at: paidAt.toISOString() }); if (success) setPaymentTarget(null) }}><div className="payout-dialog__body"><div className="payout-net-preview"><span>{paymentTarget.recipientName}</span><strong>{money(paymentTarget.amount)}</strong></div><p className="payout-muted">Confirm that payment has already been made outside this platform.</p><label className="payout-field">Payment method<select value={payment.method} disabled={busy} onChange={event => setPayment(previous => ({ ...previous, method: event.target.value as PayoutMethod }))}>{methods.map(item => <option key={item}>{item}</option>)}</select></label><label className="payout-field">Bank / M-Pesa reference<input required maxLength={120} disabled={busy} value={payment.reference} onChange={event => { setPayment(previous => ({ ...previous, reference: event.target.value })); setPaymentError(''); setActionError('') }} placeholder="Enter the confirmed transaction reference" /></label><label className="payout-field">Payment date and time<input required type="datetime-local" step="1" disabled={busy} value={payment.time} onChange={event => { setPayment(previous => ({ ...previous, time: event.target.value })); setPaymentError('') }} /><small>Times use your device’s local time zone.</small></label>{(paymentError || actionError) && <p className="payout-field-error" role="alert">{paymentError || actionError}</p>}</div><footer className="payout-dialog__footer"><button className="payout-button payout-button--secondary" type="button" disabled={busy} onClick={() => setPaymentTarget(null)}>Cancel</button><button className="payout-button payout-button--primary" type="submit" disabled={busy}>{busy ? 'Recording…' : 'Save payment record'}</button></footer></form></Dialog></div>}
    {reasonTarget && <div className="payout-overlay"><Dialog className="payout-dialog payout-dialog--small" busy={busy} onClose={() => setReasonTarget(null)}><header className="payout-dialog__header"><h2>{actionLabel[reasonTarget.action]}</h2><button className="payout-close" type="button" disabled={busy} aria-label="Close action dialog" onClick={() => setReasonTarget(null)}>×</button></header><form onSubmit={async event => { event.preventDefault(); if (!reason.trim()) { setReasonError('Add a reason so the finance team can follow up.'); return } const success = await runAction(reasonTarget.payout, reasonTarget.action, { reason: reason.trim(), ...(reasonTarget.action === 'mark_failed' ? { failure_message: reason.trim() } : {}) }); if (success) setReasonTarget(null) }}><div className="payout-dialog__body"><p><strong>{reasonTarget.payout.recipientName}</strong> · {money(reasonTarget.payout.amount)}</p>{reasonTarget.action === 'reverse' && <p className="payout-inline-info">This records a reversal in the ledger. Arrange any return of funds externally.</p>}<label className="payout-field">Reason<textarea required rows={3} maxLength={1000} value={reason} disabled={busy} onChange={event => { setReason(event.target.value); setReasonError('') }} placeholder="Explain this change" /></label>{(reasonError || actionError) && <p className="payout-field-error" role="alert">{reasonError || actionError}</p>}</div><footer className="payout-dialog__footer"><button className="payout-button payout-button--secondary" type="button" disabled={busy} onClick={() => setReasonTarget(null)}>Go back</button><button className={`payout-button ${['cancel', 'reverse', 'mark_failed'].includes(reasonTarget.action) ? 'payout-button--danger' : 'payout-button--primary'}`} type="submit" disabled={busy}>{busy ? 'Saving…' : actionLabel[reasonTarget.action]}</button></footer></form></Dialog></div>}
  </section>
}
