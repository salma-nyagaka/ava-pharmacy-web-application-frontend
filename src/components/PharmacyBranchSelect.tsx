import { useEffect, useState, type SelectHTMLAttributes } from 'react'
import { adminProductService } from '../services/adminProductService'

export default function PharmacyBranchSelect(props: SelectHTMLAttributes<HTMLSelectElement>) {
  const [branches, setBranches] = useState<Array<{ id: number; name: string; is_active: boolean }>>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let active = true; setLoading(true); setError(false)
    void adminProductService.listStores().then(rows => { if (active) setBranches(rows.filter(row => row.is_active)) })
      .catch(() => { if (active) setError(true) }).finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [attempt])
  return <><select {...props} disabled={props.disabled || loading || error}>
    <option value="">{loading ? 'Loading branches…' : error ? 'Unable to load branches' : 'Select a pharmacy branch'}</option>
    {branches.map(branch => <option key={branch.id} value={branch.name}>{branch.name}</option>)}
  </select>{error && <span role="alert">Unable to load branches. <button type="button" onClick={() => setAttempt(value => value + 1)}>Retry</button></span>}
  {!loading && !error && branches.length === 0 && <small>No active branches available. Add an active store in store management first.</small>}</>
}
