import { useCallback, useEffect, useState } from 'react'
import { apiClient } from '../lib/apiClient'
import { fetchLabTests, mapLabRequest, downloadLabResultFile, type LabTest, type LabRequest } from '../services/labService'
import '../styles/components/ConsultationLabOrders.css'

export default function ConsultationLabOrders({ consultationId, readOnly = false }: { consultationId: number; readOnly?: boolean }) {
  const [tests, setTests] = useState<LabTest[]>([])
  const [orders, setOrders] = useState<LabRequest[]>([])
  const [testId, setTestId] = useState('')
  const [partnerId, setPartnerId] = useState('')
  const [channel, setChannel] = useState('walk_in')
  const [address, setAddress] = useState('')
  const [notes, setNotes] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const test = tests.find(item => item.id === Number(testId))
  const labs = (test?.laboratories || []).filter(lab => channel !== 'collection' || lab.homeCollectionAvailable)
  const partners = [...new Map(labs.map(lab => [lab.partnerId, lab.partnerName])).entries()]
  const load = useCallback(async () => {
    const response = await apiClient.get('/lab/requests/', { params: { consultation: consultationId } })
    const body = response.data?.data ?? response.data
    const rows = Array.isArray(body) ? body : body?.results || []
    setOrders(rows.map(mapLabRequest))
  }, [consultationId])
  useEffect(() => {
    let active = true
    void fetchLabTests().then(data => { if (active) setTests(data) }).catch(() => { if (active) setError('Unable to load available tests.') })
    void load().catch(() => { if (active) setError('Unable to load lab orders.') })
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') void load().catch(() => {}) }, 15000)
    return () => { active = false; window.clearInterval(timer) }
  }, [load])
  return <section className="consult-labs"><h3>Consultation lab tests</h3><p>Order a test for this patient. The selected partner assigns its laboratory and technician.</p>
    {!readOnly && <form onSubmit={async event => {
      event.preventDefault(); if (busy) return
      setBusy(true); setError(''); setNotice('')
      try {
        await apiClient.post('/lab/requests/', { consultation: consultationId, test: Number(testId), assigned_partner: Number(partnerId), channel, collection_address: address, notes, result_delivery_method: 'digital' })
        setNotice('Lab order sent to the partner. The patient can track payments and results in their account.'); setTestId(''); setPartnerId(''); setNotes(''); await load()
      } catch (err) {
        const response = (err as { response?: { data?: { data?: unknown; error?: { message?: string }; detail?: string } } }).response?.data
        setError(response?.error?.message || response?.detail || 'Unable to place this order. Confirm the consultation is in progress or completed and the partner offers this test.')
      } finally { setBusy(false) }
    }}><div className="consult-labs__fields"><label>Test<select required value={testId} onChange={event => { setTestId(event.target.value); setPartnerId('') }}><option value="">Choose a test</option>{tests.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
      <label>Sample collection<select value={channel} onChange={event => { setChannel(event.target.value); setPartnerId('') }}><option value="walk_in">Patient visits laboratory</option><option value="collection">Home sample collection</option></select></label>
      <label>Lab partner<select required value={partnerId} onChange={event => setPartnerId(event.target.value)}><option value="">Choose a partner</option>{partners.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label></div>
      {test && <div className="consult-labs__availability"><strong>Laboratories conducting {test.name}</strong>{labs.length ? <ul>{labs.filter(lab => !partnerId || lab.partnerId === Number(partnerId)).map(lab => <li key={lab.id}>{lab.name} · {lab.partnerName} · {lab.county} · KSh {lab.price.toLocaleString()}</li>)}</ul> : <p>No laboratory offers this collection method.</p>}</div>}
      {channel === 'collection' && <label>Collection address<input required value={address} onChange={event => setAddress(event.target.value)} /></label>}
      <label>Clinical request notes<textarea value={notes} onChange={event => setNotes(event.target.value)} placeholder="Clinical indication and sample instructions" /></label>
      <button className="btn btn--primary" disabled={busy || !testId || !partnerId} type="submit">{busy ? 'Sending…' : 'Order lab test'}</button>
    </form>}
    {notice && <p role="status">{notice}</p>}{error && <p className="consult-labs__error" role="alert">{error}</p>}
    <div className="consult-labs__orders">{orders.length === 0 && <p>No lab tests ordered for this consultation.</p>}{orders.map(order => <article key={order.id}><strong>{order.testName} · {order.reference}</strong><p>{order.statusLabel} · {order.laboratoryName || 'Partner selecting laboratory'}</p>{order.result && <details><summary>View results</summary><p>{order.result.summary}</p>{order.result.recommendation && <p>{order.result.recommendation}</p>}{order.result.file && <button className="btn btn--outline" type="button" onClick={() => void downloadLabResultFile(order.result!).catch(() => setError('Unable to download the report.'))}>Download report</button>}</details>}</article>)}</div>
  </section>
}
