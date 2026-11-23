import { pharmacistNavigation } from './PharmacistNavigation'
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { apiClient } from '../lib/apiClient'
import { credentialService, unwrap, type PharmacistCredential } from '../services/credentialService'
import '../styles/components/PharmacistLicenceGate.css'
import ProfessionalPortalShell from './ProfessionalPortalShell/ProfessionalPortalShell'

type Licence = { id: number; title: string; expires_at: string | null }
export default function PharmacistLicenceGate({ children }: { children: ReactNode }) {
  const { user, logout } = useAuth()
  const location = useLocation(); const navigate = useNavigate()
  const [profile, setProfile] = useState<PharmacistCredential | null>(null)
  const [loading, setLoading] = useState(true); const [error, setError] = useState('')
  const [message, setMessage] = useState(''); const [busy, setBusy] = useState(false)
  const [renewalOpen, setRenewalOpen] = useState(false)
  const [submittedCount, setSubmittedCount] = useState(0)
  const confirmationRef = useRef<HTMLDivElement>(null)
  useEffect(() => { if (submittedCount > 0) confirmationRef.current?.focus() }, [submittedCount])
  const [selectedFiles, setSelectedFiles] = useState<File[]>([])
  const [documentsError, setDocumentsError] = useState('')
  const [documents, setDocuments] = useState<Licence[]>([])
  const base = '/compliance/pharmacist-credentials/me/documents/'
  const refreshInProgress = useRef(false)
  const uploadInProgress = useRef(false)
  const refresh = useCallback(async () => {
    if (refreshInProgress.current || uploadInProgress.current) return
    refreshInProgress.current = true
    try {
      const rows = await credentialService.list(true)
      const latest = rows[0] ?? null
      setProfile(latest); setError('')
      if (!latest?.credential_is_current || location.pathname === '/pharmacist/credentials') {
        try {
          setDocuments(unwrap<Licence[]>(await apiClient.get(base)))
          setDocumentsError('')
        } catch { setDocumentsError('Unable to refresh your documents. We’ll try again automatically.') }
      }
    } catch { setError('Unable to refresh your licence status. We’ll try again automatically.') }
    finally { refreshInProgress.current = false; setLoading(false) }
  }, [location.pathname])
  useEffect(() => {
    void refresh()
    const updateWhenVisible = () => { if (document.visibilityState === 'visible') void refresh() }
    const timer = window.setInterval(updateWhenVisible, 15000)
    window.addEventListener('focus', updateWhenVisible)
    window.addEventListener('online', updateWhenVisible)
    document.addEventListener('visibilitychange', updateWhenVisible)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', updateWhenVisible)
      window.removeEventListener('online', updateWhenVisible)
      document.removeEventListener('visibilitychange', updateWhenVisible)
    }
  }, [user?.id, refresh])
  const showRenewal = !profile?.credential_is_current || location.pathname === '/pharmacist/credentials'
  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const form = event.currentTarget; const fields = new FormData(form)
    const files = fields.getAll('upload').filter((file): file is File => file instanceof File && file.size > 0)
    if (files.length === 0) { setMessage('Choose a licence file before submitting.'); return }
    if (files.some(file => file.size > 10 * 1024 * 1024)) { setMessage('Each file must be 10 MB or smaller.'); return }
    uploadInProgress.current = true
    setBusy(true); setMessage('')
    try {
      for (const [index, file] of files.entries()) {
        const data = new FormData(); data.set('upload', file); data.set('title', file.name)
        data.set('issued_at', String(fields.get('issued_at'))); data.set('expires_at', String(fields.get('expires_at')))
        // The first licence is the credential under review; remaining files support it.
        data.set('renewal', index === 0 ? 'true' : 'false')
        await apiClient.post(base, data)
      }
      form.reset(); setSelectedFiles([]); setSubmittedCount(files.length)
      uploadInProgress.current = false
      await refresh()
    } catch { setMessage('Upload could not be completed. Check the dates and files, then refresh the list before retrying.') }
    finally { uploadInProgress.current = false; setBusy(false) }
  }
  async function download(document: Licence) {
    try { const response = await apiClient.get(`${base}${document.id}/download/`, { responseType: 'blob' })
      const url = URL.createObjectURL(response.data); const link = window.document.createElement('a'); link.href = url; link.download = document.title; link.click(); URL.revokeObjectURL(url)
    } catch { setMessage('Unable to download this licence.') }
  }
  if (loading) return <p role="status">Checking pharmacist licence…</p>
  if (!showRenewal) return <>{children}</>
  const blocked = !profile?.credential_is_current
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Nairobi', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
  const expired = Boolean(profile?.license_expiry && profile.license_expiry < today)
  const status = expired ? 'Expired' : profile?.credential_status === 'suspended' ? 'Suspended' : blocked ? 'Awaiting verification' : 'Verified'
  const formatDate = (value: string | null | undefined) => value ? new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(`${value}T12:00:00`)) : 'Not provided'
  const documentIcon = <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6M8 13h8M8 17h5"/></svg>
  return <ProfessionalPortalShell roleLabel="Pharmacist" userName={user?.name || 'Pharmacist'} activeItemId="licences"
    navItems={pharmacistNavigation({ blocked })}
    onNavChange={id => { if (id !== 'licences' && !blocked) navigate(`/pharmacist/dashboard?view=${id}`) }}
    onLogout={async () => { await logout(); navigate('/login') }}>
    <div className="licence-page">
      <header className="licence-page__heading">
        <div><p className="licence-page__eyebrow">PROFESSIONAL CREDENTIALS</p><h1>My licences &amp; renewal</h1><p>Keep your registration current to access your pharmacy workspace.</p></div>
        <span className={`licence-status ${blocked ? 'licence-status--pending' : 'licence-status--verified'}`}>{status}</span>
      </header>
      {blocked && <div className="licence-notice" role="alert">
        <span className="licence-notice__icon" aria-hidden="true">!</span>
        <div><strong>{expired ? 'Your licence has expired' : profile?.credential_status === 'suspended' ? 'Your credentials are suspended' : 'Your credentials need verification'}</strong>
        <p>Work menus are paused. {expired ? 'Upload your renewed licence below.' : 'Upload a current licence if you have not already done so.'} An administrator must independently verify your credentials before access is restored.</p></div>
      </div>}
      {error && <p className="licence-message" role="alert">{error}</p>}
      <div className="licence-page__columns">
        <section className="licence-card">
          <div className="licence-card__heading"><span className="licence-card__icon">{documentIcon}</span><div><h2>{blocked || renewalOpen ? 'Upload renewed licence' : 'Your licence is verified'}</h2><p>{blocked || renewalOpen ? 'Add your current licence and any supporting documents.' : 'Your pharmacy workspace is available. No further action is needed.'}</p></div></div>
          {!blocked && !renewalOpen ? <div className="licence-verified-actions"><button type="button" className="licence-button licence-button--primary" onClick={() => navigate('/pharmacist/dashboard')}>Go to workspace</button><button type="button" className="licence-button licence-button--secondary" onClick={() => { setRenewalOpen(true); setSubmittedCount(0) }}>Upload a new renewal</button></div> : submittedCount > 0 ? <div className="licence-confirmation" role="status" aria-live="polite" tabIndex={-1} ref={confirmationRef}>
            <span className="licence-confirmation__icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true"><path d="m5 12 4 4L19 6" /></svg></span>
            <h3>Thank you! Your licence has been submitted.</h3>
            <p>We’ve received {submittedCount === 1 ? 'your licence file' : `all ${submittedCount} files`}. An administrator will review your documents and verify your credentials.</p>
            <span className="licence-confirmation__status">Awaiting verification</span>
            <p className="licence-confirmation__note">Your work menus will become available once verification is complete. You can check your status in the credential overview.</p>
            <button className="licence-button licence-button--secondary" type="button" onClick={() => { setSubmittedCount(0); setMessage('') }}>Upload more documents</button>
          </div> : <form onSubmit={upload} className="licence-form">
            <fieldset disabled={busy || !profile}>
              <div className="licence-form__dates">
                <label htmlFor="licence-issued">Issue date<input id="licence-issued" type="date" name="issued_at" max={today} required /></label>
                <label htmlFor="licence-expires">Expiry date<input id="licence-expires" type="date" name="expires_at" min={today} required /></label>
              </div>
              <label className="licence-upload" htmlFor="licence-files">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><path d="M12 16V4m-4 4 4-4 4 4M4 16v4h16v-4"/></svg>
                <strong>Choose licence files</strong><span>PDF, PNG or JPEG · Maximum 10 MB per file</span>
                <input id="licence-files" type="file" name="upload" multiple accept="application/pdf,image/png,image/jpeg" required aria-describedby="licence-file-help" onChange={event => setSelectedFiles(Array.from(event.target.files || []))} />
              </label>
              {selectedFiles.length > 0 && <ul className="licence-selected">{selectedFiles.map((file, index) => <li key={`${file.name}-${index}`}><span>{file.name}</span><small>{index === 0 ? 'Primary licence' : 'Supporting file'}</small></li>)}</ul>}
              <p id="licence-file-help" className="licence-help">Select your primary licence first. Additional files will be saved as supporting documents.</p>
              <button className="licence-button licence-button--primary" type="submit" disabled={busy || !profile}>{busy ? 'Uploading files…' : 'Submit for verification'}</button>
            </fieldset>
          </form>}
          {message && <p className="licence-message" role="status">{message}</p>}
        </section>
        <aside className="licence-card licence-summary">
          <h2>Credential overview</h2>
          <p className="licence-help">Updates automatically every 15 seconds.</p>
          <dl><div><dt>Licence number</dt><dd>{profile?.license_number || 'Not provided'}</dd></div><div><dt>Registration board</dt><dd>{profile?.license_board || 'Not provided'}</dd></div><div><dt>Expiry date</dt><dd>{formatDate(profile?.license_expiry)}</dd></div><div><dt>Verification status</dt><dd>{status}</dd></div></dl>
          <div className="licence-summary__next"><h3>{blocked ? 'What happens next?' : 'Access restored'}</h3><p>{blocked ? 'Your files are saved for administrator review. Your work menus become available once your licence is verified.' : 'Your licence is current and verified. Use the sidebar to review prescriptions or follow up on orders.'}</p></div>
          <button className="licence-button licence-button--secondary" type="button" onClick={() => void refresh()} disabled={busy}>Check verification status</button>
        </aside>
      </div>
      <section className="licence-card licence-documents">
        <div className="licence-documents__heading"><div><h2>Uploaded licences <span>{documents.length}</span></h2><p>Your licence documents and supporting files.</p></div></div>
        {documentsError ? <p role="alert" className="licence-message">{documentsError}</p> : documents.length === 0 ? <div className="licence-documents__empty">{documentIcon}<strong>No documents yet</strong><p>Upload your licence above to start the verification process.</p></div> :
        <ul>{documents.map(document => <li key={document.id}><span className="licence-document__icon">{documentIcon}</span><div className="licence-document__details"><strong>{document.title}</strong><span>Expires {formatDate(document.expires_at)}</span></div><button className="licence-button licence-button--secondary" type="button" onClick={() => void download(document)}>Download</button></li>)}</ul>}
      </section>
    </div>
  </ProfessionalPortalShell>
}
