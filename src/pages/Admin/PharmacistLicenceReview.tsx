import { useEffect, useState, type FormEvent } from 'react'
import { apiClient } from '../../lib/apiClient'
import { credentialService, unwrap, type PharmacistCredential } from '../../services/credentialService'

type Document = { id:number; title:string; file:string|null; issued_at:string|null; expires_at:string|null }
export default function PharmacistLicenceReview({ userId, onApproved }: { userId:number; onApproved:()=>Promise<void> }) {
  const [profile,setProfile] = useState<PharmacistCredential|null>(null)
  const [document,setDocument] = useState<Document|null>(null)
  const [loading,setLoading] = useState(true)
  const [busy,setBusy] = useState(false)
  const [message,setMessage] = useState('')
  async function load() {
    const [profiles,response] = await Promise.all([credentialService.list(),apiClient.get(`/admin/users/${userId}/documents/`)])
    const current = profiles.find(item=>item.user===userId) ?? null
    setProfile(current)
    setDocument(unwrap<Document[]>(response).find(item=>item.id===current?.credential_evidence) ?? null)
  }
  useEffect(()=>{void load().catch(()=>setMessage('Unable to load licence review. Reopen this pharmacist to try again.')).finally(()=>setLoading(false))},[userId])
  async function download() {
    if(!document?.file)return
    setBusy(true)
    try { const response=await apiClient.get(document.file,{responseType:'blob'}); const url=URL.createObjectURL(response.data); const a=window.document.createElement('a');a.href=url;a.download=document.title;a.click();URL.revokeObjectURL(url) }
    catch {setMessage('Unable to download the licence. Please try again.')}
    finally {setBusy(false)}
  }
  async function approve(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();if(!profile||!document)return
    const data=new FormData(event.currentTarget);setBusy(true);setMessage('')
    try {
      await apiClient.post(`/compliance/pharmacist-credentials/${profile.id}/approve-licence/`,{evidence_id:document.id,verification_reference:String(data.get('reference'))})
      await load();setMessage('Licence approved. Work access is restored and the pharmacist dashboard will update automatically.');await onApproved()
    } catch(error:any) {const detail=error.response?.data;setMessage(detail?.error?.message||detail?.detail||'Approval failed. Check the licence details and try again.')}
    finally {setBusy(false)}
  }
  return <section className="pm-licence-review" aria-label="Licence review">
    <div className="pm-licence-review__header"><div><h3>Licence review</h3><p>{profile?.credential_is_current?'This pharmacist has current, verified credentials.':'Review the uploaded licence here to restore pharmacist access.'}</p></div><span>{profile?.credential_is_current?'Verified':'Needs review'}</span></div>
    {loading?<p>Loading licence…</p>:<>
      <dl><div><dt>Licence number</dt><dd>{profile?.license_number||'Not provided'}</dd></div><div><dt>Expiry</dt><dd>{profile?.license_expiry||'Not provided'}</dd></div><div><dt>Primary document</dt><dd>{document?.title||'No licence uploaded'}</dd></div></dl>
      {document?.file&&<button type="button" className="btn btn--outline btn--sm" disabled={busy} onClick={()=>void download()}>Download licence for review</button>}
      {!profile?.credential_is_current&&document&&<form onSubmit={approve}>
        <label>Verification reference<input name="reference" placeholder="Board register reference or verification record" required maxLength={2000}/></label>
        <label className="pm-licence-review__check"><input type="checkbox" required/>I have reviewed this document and confirmed the registration and expiry.</label>
        <p>Administrators can approve licences they uploaded or updated.</p>
        <button className="btn btn--primary" disabled={busy}>{busy?'Approving…':'Approve licence & restore access'}</button>
      </form>}
      {!document&&<p>Upload a renewed licence in Documents below, then reopen this pharmacist to review it.</p>}
    </>}
    {message&&<p role="status" className="pm-details__message">{message}</p>}
  </section>
}
