import { useState } from 'react'
import { apiClient, getApiOrigin } from '../lib/apiClient'

export default function ReturnEvidence({ productPhoto, receipt }: { productPhoto?: string | null; receipt?: string | null }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function download(path: string, name: string) {
    setBusy(true); setError('')
    try {
      const response = await apiClient.get<Blob>(`${getApiOrigin()}${path}`, { responseType: 'blob' })
      const mime = response.data.type
      const extension = mime.includes('pdf') ? 'pdf' : mime.includes('png') ? 'png' : 'jpg'
      const url = URL.createObjectURL(response.data)
      const link = document.createElement('a'); link.href = url; link.download = `${name}.${extension}`; link.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch { setError('Unable to download the attachment. Please try again.') }
    finally { setBusy(false) }
  }
  return <div className="return-evidence">
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
      {productPhoto && <button type="button" className="btn btn--outline btn--sm" disabled={busy} onClick={() => void download(productPhoto, 'product-photo')}>Download product photo</button>}
      {receipt && <button type="button" className="btn btn--outline btn--sm" disabled={busy} onClick={() => void download(receipt, 'receipt')}>Download receipt</button>}
    </div>
    {error && <p role="alert">{error}</p>}
  </div>
}
