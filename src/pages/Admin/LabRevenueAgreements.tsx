import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { apiClient } from '../../lib/apiClient'

type Agreement = { id: number; partner: number; partner_name: string; partner_percent: string; technician_percent: string; ava_percent: string; is_active: boolean }
type Partner = { id: number; name: string }
const empty = { partner: '', partner_percent: '', technician_percent: '', ava_percent: '', is_active: true }
function records<T>(data: unknown): T[] {
  const value = data as { data?: unknown; results?: T[] }
  if (value?.data) return records<T>(value.data)
  return Array.isArray(data) ? data : value?.results ?? []
}

export default function LabRevenueAgreements() {
  const [agreements, setAgreements] = useState<Agreement[]>([])
  const [partners, setPartners] = useState<Partner[]>([])
  const [form, setForm] = useState(empty)
  const [editing, setEditing] = useState<number | null>(null)
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const load = async () => {
    const [a, p] = await Promise.all([apiClient.get('/admin/lab-revenue-agreements/', { params: { page_size: 500 } }), apiClient.get('/admin/lab/partners/', { params: { page_size: 500 } })])
    setAgreements(records<Agreement>(a.data)); setPartners(records<Partner>(p.data))
  }
  useEffect(() => { load().catch(() => setError('Could not load lab agreements. Refresh to try again.')).finally(() => setBusy(false)) }, [])
  const save = async (event: FormEvent) => {
    event.preventDefault()
    const shares = [form.partner_percent, form.technician_percent, form.ava_percent].map(Number)
    if (!form.partner || shares.some(value => !Number.isFinite(value) || value < 0 || value > 100) || Math.abs(shares.reduce((a, b) => a + b, 0) - 100) > .00001) {
      setError('Choose a laboratory and enter percentages totalling 100%.'); return
    }
    setBusy(true); setError(''); setNotice('')
    try {
      const payload = { ...form, partner: Number(form.partner) }
      if (editing) await apiClient.patch(`/admin/lab-revenue-agreements/${editing}/`, payload)
      else await apiClient.post('/admin/lab-revenue-agreements/', payload)
      setNotice('Agreement saved. Existing allocated payouts keep their recorded shares. Release held payouts after customer payment is confirmed.')
      setEditing(null); setForm(empty); await load()
    } catch { setError('Could not save the agreement. Check the percentages and try again.') }
    finally { setBusy(false) }
  }
  return <div className="payout-panel" aria-busy={busy}>
    <div className="payout-panel__heading"><div><h3>Lab revenue-sharing agreements</h3><p>Allocate each booked test fee between the laboratory, technician and AVA. Percentages must total 100%.</p><p>Completion creates payout records automatically. Requests without an agreement are held for review.</p></div></div>
    {error && <p className="payout-field-error" role="alert">{error}</p>}{notice && <p role="status">{notice}</p>}
    <form onSubmit={save} className="payout-dialog__body"><div className="payout-form-grid">
      <label className="payout-field">Laboratory<select required disabled={busy || editing !== null} value={form.partner} onChange={e => setForm({ ...form, partner: e.target.value })}><option value="">Choose laboratory</option>{partners.filter(p => editing !== null || !agreements.some(a => a.partner === p.id)).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
      {(['partner_percent', 'technician_percent', 'ava_percent'] as const).map((field, index) => <label className="payout-field" key={field}>{['Lab partner (%)', 'Lab technician (%)', 'AVA (%)'][index]}<input required type="number" min="0" max="100" step="0.01" disabled={busy} value={form[field]} onChange={e => setForm({ ...form, [field]: e.target.value })} /></label>)}
      <label><input type="checkbox" checked={form.is_active} disabled={busy} onChange={e => setForm({ ...form, is_active: e.target.checked })} /> Active agreement</label>
    </div><button className="payout-button payout-button--primary" disabled={busy} type="submit">{busy ? 'Please wait…' : editing ? 'Update agreement' : 'Save agreement'}</button>{editing && <button className="payout-button payout-button--secondary" type="button" disabled={busy} onClick={() => { setEditing(null); setForm(empty) }}>Cancel edit</button>}</form>
    <div className="payout-table-scroll"><table className="payout-table"><thead><tr><th>Laboratory</th><th>Lab share</th><th>Technician share</th><th>AVA share</th><th>Status</th><th>Action</th></tr></thead><tbody>{agreements.map(a => <tr key={a.id}><td>{a.partner_name}</td><td>{a.partner_percent}%</td><td>{a.technician_percent}%</td><td>{a.ava_percent}%</td><td>{a.is_active ? 'Active' : 'Inactive'}</td><td><button type="button" className="payout-text-button" disabled={busy} onClick={() => { setEditing(a.id); setForm({ partner: String(a.partner), partner_percent: a.partner_percent, technician_percent: a.technician_percent, ava_percent: a.ava_percent, is_active: a.is_active }); setError(''); setNotice('') }}>Edit</button></td></tr>)}{!busy && !agreements.length && <tr><td colSpan={6}>No agreements configured. Add one to calculate lab payouts.</td></tr>}</tbody></table></div>
  </div>
}
