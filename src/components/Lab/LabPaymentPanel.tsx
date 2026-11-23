import '../../styles/components/LabPaymentPanel.css'
import { useEffect, useId, useState } from 'react'
import { apiClient } from '../../lib/apiClient'
import { fetchMyLabRequests, type LabRequest } from '../../services/labService'
type Payment = {id:number; status:string; amount:string; message:string}
function unwrap<T>(value: unknown): T { return ((value as {data?:T})?.data ?? value) as T }
export default function LabPaymentPanel({ request, onUpdated, onConfirmed }: {request:LabRequest; onUpdated?:()=>void; onConfirmed?:()=>void}) {
  const phoneId = useId()
  const [phone, setPhone] = useState(request.patientPhone)
  const [busy, setBusy] = useState(false)
  const [payment, setPayment] = useState<Payment | null>(null)
  const [error, setError] = useState('')
  const [current, setCurrent] = useState(request)
  useEffect(() => {setCurrent(request)}, [request])
  const stage = current.channel === 'collection' && (current.collectionFee ?? 0) > 0 && !current.collectionPaid ? 'collection' : 'test'
  const available = stage === 'collection' || !!current.laboratory
  const amount = stage === 'collection' ? current.collectionFee : current.testPrice
  const start = async () => {
    setBusy(true); setError('')
    try { const response = await apiClient.post(`/lab/requests/${current.id}/payments/`, {stage, phone}); const confirmed = unwrap<Payment>(response.data); setPayment(confirmed); if (confirmed.status === 'succeeded') onConfirmed?.() }
    catch (failure) { setError((failure as {response?:{data?:{error?:{message?:string}}}}).response?.data?.error?.message || 'Could not start payment. Please try again.') }
    finally {setBusy(false)}
  }
  useEffect(() => {
    if (!payment || payment.status !== 'pending') return
    let stopped = false
    const timer = window.setInterval(async () => {
      try {
        const response = await apiClient.post(`/lab/payments/${payment.id}/sync/`, {})
        const updated = unwrap<Payment>(response.data)
        if (stopped) return
        setPayment(updated)
        if (updated.status === 'succeeded') {
          if (!stopped) onConfirmed?.()
          const rows = await fetchMyLabRequests()
          if (!stopped) {setCurrent(rows.find(row => row.id === request.id) ?? request); onUpdated?.()}
        }
      } catch { /* Keep waiting for the verified provider callback. */ }
    }, 5000)
    return () => {stopped = true; window.clearInterval(timer)}
  }, [payment, request, onUpdated, onConfirmed])
  if (current.status === 'cancelled' || current.paymentStatus === 'paid') return null
  return <section className="lab-payment" aria-label="Lab payment">
    <div className="lab-payment__heading"><div><span className="lab-payment__eyebrow">{stage === 'collection' ? 'Step 1 · Sample collection' : 'Step 2 · Laboratory test'}</span><h3>{stage === 'collection' ? 'Collection fee' : 'Test payment'}</h3></div>{available && <strong className="lab-payment__amount"><span>KSh</span> {Number(amount ?? 0).toLocaleString('en-KE', {minimumFractionDigits:2})}</strong>}</div>
    <p className="lab-payment__description">{stage === 'collection' ? 'Pay for sample collection now. Your test fee will be charged separately after the laboratory is selected.' : available ? 'Your laboratory is selected. Pay the test fee to continue.' : 'Your collection payment is complete. AVA will confirm your laboratory before test payment.'}</p>
    {available && <div className="lab-payment__form"><label htmlFor={phoneId}>M-Pesa phone number</label><input id={phoneId} type="tel" autoComplete="tel" placeholder="07XX XXX XXX" value={phone} disabled={busy || payment?.status === 'pending'} onChange={event=>setPhone(event.target.value)} /><small>We’ll send a payment prompt to this number. Enter your PIN on your phone.</small><button type="button" className="btn btn--primary lab-payment__submit" disabled={busy || !phone.trim() || payment?.status === 'pending'} onClick={()=>void start()}>{busy ? 'Sending payment prompt…' : payment?.status === 'pending' ? 'Waiting for M-Pesa confirmation…' : `Pay KSh ${Number(amount ?? 0).toLocaleString('en-KE')}`}</button></div>}
    {payment?.status === 'pending' && <p className="lab-payment__notice" role="status">Check your phone for the M-Pesa prompt. This page will update after payment confirmation.</p>}
    {payment?.status === 'failed' && <p className="lab-payment__error" role="alert">{payment.message || 'Payment failed. You can retry.'}</p>}
    {payment?.status === 'succeeded' && <p className="lab-payment__success" role="status">Payment confirmed.</p>}
    {error && <p className="lab-payment__error" role="alert">{error}</p>}
  </section>
}
