import { Fragment, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import AdminKpiStats from '../../components/AdminKpiStats'
import { apiClient } from '../../lib/apiClient'
import { unwrap } from '../../services/credentialService'
import '../../styles/admin/MedicationMissingInformation.css'

type Batch = { id: number; store: string; quantity: number; batch_number: string; supplier: string; expiry_date: string | null; missing_fields: string[]; pos_synced: boolean }
type Medication = { id: number; product_id: number; name: string; sku: string; strength: string; pack_size: string; stock_quantity: number; missing_fields: string[]; batches: Batch[] }
type Worklist = { records: Medication[]; total: number; page: number; pages: number; summary: { medications: number; with_stock: number; medicine_details: number; batches: number }; filters: { value: string; label: string }[] }

export default function MedicationMissingInformation() {
  const [data, setData] = useState<Worklist | null>(null)
  const [search, setSearch] = useState('')
  const [missing, setMissing] = useState('')
  const [stock, setStock] = useState('')
  const [page, setPage] = useState(1)
  const [expanded, setExpanded] = useState<number | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [refresh, setRefresh] = useState(0)
  useEffect(() => {
    let cancelled = false
    setLoading(true); setError('')
    const timer = window.setTimeout(() => {
      void apiClient.get('/admin/medication-gaps/', { params: { search, missing, stock, page } })
        .then(response => { if (!cancelled) setData(unwrap<Worklist>(response)) })
        .catch(() => { if (!cancelled) setError('Unable to load medication records. Please try again.') })
        .finally(() => { if (!cancelled) setLoading(false) })
    }, 200)
    return () => { cancelled = true; window.clearTimeout(timer) }
  }, [search, missing, stock, page, refresh])
  useEffect(() => {
    const update = () => setRefresh(value => value + 1)
    window.addEventListener('ava:catalog-updated', update)
    return () => window.removeEventListener('ava:catalog-updated', update)
  }, [])
  const filter = (setter: (value: string) => void, value: string) => { setter(value); setPage(1); setExpanded(null) }
  return <section className="medication-gaps" aria-label="Missing medication information">
    <div className="sr-heading"><div><h2>Missing medication information</h2><p>Find incomplete medicine details and batch records before prescription approval.</p></div><button className="btn btn--outline btn--sm" disabled={loading} onClick={() => setRefresh(value => value + 1)}>Refresh</button></div>
    <AdminKpiStats items={[{ label: 'Medications with gaps', value: data?.summary.medications ?? '—' }, { label: 'With stock on hand', value: data?.summary.with_stock ?? '—' }, { label: 'Medicine details incomplete', value: data?.summary.medicine_details ?? '—' }, { label: 'Batch records to review', value: data?.summary.batches ?? '—' }]} />
    <p className="mg-scope">Active items marked as medicines or requiring a prescription are included. Batch checks cover stock on hand. Medicine information must be verified by an authorised professional.</p>
    <div className="cm-toolbar mg-filters">
      <input className="ps-search" type="search" aria-label="Search medications" placeholder="Search medication or SKU…" value={search} onChange={event => filter(setSearch, event.target.value)} />
      <select className="cm-filter-select" aria-label="Filter missing information" value={missing} onChange={event => filter(setMissing, event.target.value)}><option value="">All missing information</option><option value="medicine">Medicine details</option><option value="batch">Batch records</option>{data?.filters.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}</select>
      <select className="cm-filter-select" aria-label="Filter medication stock" value={stock} onChange={event => filter(setStock, event.target.value)}><option value="">All stock levels</option><option value="in_stock">Stock on hand</option><option value="no_stock">No stock on hand</option></select>
    </div>
    {error && <p role="alert" className="sr-error">{error} <button onClick={() => setRefresh(value => value + 1)}>Retry</button></p>}
    <div className="cm-panel"><div className="cm-table-wrap" tabIndex={0} role="region" aria-label="Medication information gaps"><table className="cm-table mg-table"><thead><tr><th>Medication / SKU</th><th>Stock on hand</th><th>Medicine details</th><th>Batch records</th><th>Review</th></tr></thead><tbody>
      {loading ? <tr><td colSpan={5}>Loading medication records…</td></tr> : error ? <tr><td colSpan={5}>Records could not be loaded.</td></tr> : data?.records.length ? data.records.map(row => <Fragment key={row.id}>
        <tr><td><strong>{row.name}</strong><small className="sr-sku">{row.sku}{[row.strength, row.pack_size].filter(Boolean).length ? ` · ${[row.strength, row.pack_size].filter(Boolean).join(' · ')}` : ''}</small></td><td>{row.stock_quantity.toLocaleString()}</td><td><span className={row.missing_fields.length ? 'mg-count' : 'mg-complete'}>{row.missing_fields.length ? `${row.missing_fields.length} missing` : 'Complete'}</span></td><td>{row.batches.length ? <span className="mg-count">{row.batches.length} to review</span> : 'No gaps in stock on hand'}</td><td><button className="cm-row-btn" aria-expanded={expanded === row.id} aria-controls={`medication-gaps-${row.id}`} onClick={() => setExpanded(expanded === row.id ? null : row.id)}>{expanded === row.id ? 'Hide details' : 'View missing details'}</button></td></tr>
        {expanded === row.id && <tr><td colSpan={5}><div className="mg-details" id={`medication-gaps-${row.id}`}>
          <div className="mg-details-heading"><h3>{row.name}</h3><div className="sr-actions"><Link className="btn btn--outline btn--sm" to={`/admin/products-stock?product=${row.product_id}`}>View item</Link><Link className="btn btn--outline btn--sm" to={`/admin/products-stock?view=stock&product=${row.product_id}`}>View stock records</Link></div></div>
          <h4>Missing medicine details</h4>{row.missing_fields.length ? <ul className="mg-fields">{row.missing_fields.map(field => <li key={field}>{field}</li>)}</ul> : <p>All required medicine details have been recorded.</p>}
          <h4>Batch records to review</h4>{row.batches.length ? <div className="cm-table-wrap"><table className="cm-table"><thead><tr><th>Store</th><th>Quantity</th><th>Batch</th><th>Supplier</th><th>Expiry</th><th>Needs attention</th></tr></thead><tbody>{row.batches.map(batch => <tr key={batch.id}><td>{batch.store}{batch.pos_synced && <small className="sr-sku">POS-synced · update the source record</small>}</td><td>{batch.quantity.toLocaleString()}</td><td>{batch.batch_number || 'Missing'}</td><td>{batch.supplier || 'Missing'}</td><td>{batch.expiry_date || 'Missing'}</td><td>{batch.missing_fields.join(', ')}</td></tr>)}</tbody></table></div> : <p>No batch gaps in stock on hand.</p>}
        </div></td></tr>}
      </Fragment>) : <tr><td colSpan={5}>No incomplete medication records match these filters.</td></tr>}
    </tbody></table></div></div>
    {data && <div className="cm-pagination"><span>{data.total.toLocaleString()} matching medications · Page {data.page} of {data.pages}</span><div className="sr-actions"><button className="btn btn--outline btn--sm" disabled={loading || page <= 1} onClick={() => setPage(value => value - 1)}>Previous</button><button className="btn btn--outline btn--sm" disabled={loading || page >= data.pages} onClick={() => setPage(value => value + 1)}>Next</button></div></div>}
  </section>
}
