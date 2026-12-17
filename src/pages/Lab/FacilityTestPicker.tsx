import { useState } from 'react'
import type { LabTest } from '../../services/labService'

type Props = { tests: LabTest[]; selected: number[]; onChange: (ids: number[]) => void }
const PAGE_SIZE = 10
export default function FacilityTestPicker({ tests, selected, onChange }: Props) {
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(1)
  const matches = tests.filter(test => `${test.name} ${test.reference} ${test.categoryLabel}`.toLowerCase().includes(query.trim().toLowerCase()))
  const pages = Math.max(1, Math.ceil(matches.length / PAGE_SIZE))
  const current = Math.min(page, pages)
  return <details className="lpd-test-picker">
    <summary>Choose laboratory tests <span>{selected.length} selected</span></summary>
    <div className="lpd-test-picker__body">
      <input aria-label="Search available tests" type="search" placeholder="Search test name, reference or category…" value={query} onChange={event => { setQuery(event.target.value); setPage(1) }} />
      <div className="lpd-test-picker__list">
        {matches.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE).map(test => <label key={test.id} className="lpd-test-picker__option">
          <input type="checkbox" checked={selected.includes(test.id)} onChange={event => onChange(event.target.checked ? [...selected, test.id] : selected.filter(id => id !== test.id))} />
          <span><strong>{test.name}</strong><small>{test.reference} · {test.categoryLabel}</small></span>
        </label>)}
        {!matches.length && <p>No matching tests.</p>}
      </div>
      <div className="lpd-picker-pagination"><span>{matches.length} results · Page {current} of {pages}</span><button type="button" disabled={current === 1} onClick={() => setPage(current - 1)}>Previous</button><button type="button" disabled={current === pages} onClick={() => setPage(current + 1)}>Next</button></div>
    </div>
  </details>
}
