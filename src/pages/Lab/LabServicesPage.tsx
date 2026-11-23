import Dialog from '../../components/Dialog/Dialog'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import '../../styles/pages/LabServicesPage.css'
import {
  LabRequest,
  LabTest,
  fetchLabTests,
  fetchMyLabRequests,
} from '../../services/labService'

const CATEGORY_COLORS: Record<string, string> = {
  blood: '#ef4444',
  cardiac: '#ec4899',
  infectious: '#f59e0b',
  wellness: '#10b981',
  metabolic: '#8b5cf6',
}

function getCategoryColor(category: string): string {
  return CATEGORY_COLORS[category] ?? '#6366f1'
}

function formatDateTime(value?: string | null) {
  if (!value) return '-'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '-'
  return date.toLocaleString('en-KE', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

const FLOW_STEPS = [
  {
    icon: (
      <svg viewBox="0 0 20 20" fill="currentColor" width="18" height="18">
        <path fillRule="evenodd" d="M6 2a1 1 0 00-1 1v1H4a2 2 0 00-2 2v10a2 2 0 002 2h12a2 2 0 002-2V6a2 2 0 00-2-2h-1V3a1 1 0 10-2 0v1H7V3a1 1 0 00-1-1zm0 5a1 1 0 000 2h8a1 1 0 100-2H6z" clipRule="evenodd" />
      </svg>
    ),
    title: 'Consult your clinician',
    desc: 'Your doctor or paediatrician orders the test and selects a lab partner.',
  },
  {
    icon: (
      <svg viewBox="0 0 20 20" fill="currentColor" width="18" height="18">
        <path fillRule="evenodd" d="M4 5a2 2 0 012-2h8a2 2 0 012 2v11a2 2 0 01-2 2H6a2 2 0 01-2-2V5zm3 3a1 1 0 100 2h6a1 1 0 100-2H7zm0 4a1 1 0 100 2h4a1 1 0 100-2H7z" clipRule="evenodd" />
      </svg>
    ),
    title: 'Sample collection',
    desc: 'The partner assigns a laboratory and technician for your sample.',
  },
  {
    icon: (
      <svg viewBox="0 0 20 20" fill="currentColor" width="18" height="18">
        <path fillRule="evenodd" d="M11.49 3.17c-.38-1.56-2.6-1.56-2.98 0a1.532 1.532 0 01-2.286.948c-1.372-.836-2.942.734-2.106 2.106.54.886.061 2.042-.947 2.287-1.561.379-1.561 2.6 0 2.978a1.532 1.532 0 01.947 2.287c-.836 1.372.734 2.942 2.106 2.106a1.532 1.532 0 012.287.947c.379 1.561 2.6 1.561 2.978 0a1.533 1.533 0 012.287-.947c1.372.836 2.942-.734 2.106-2.106a1.533 1.533 0 01.947-2.287c1.561-.379 1.561-2.6 0-2.978a1.532 1.532 0 01-.947-2.287c.836-1.372-.734-2.942-2.106-2.106a1.532 1.532 0 01-2.287-.947z" clipRule="evenodd" />
      </svg>
    ),
    title: 'Processing',
    desc: 'Samples are processed and verified by licensed technicians.',
  },
  {
    icon: (
      <svg viewBox="0 0 20 20" fill="currentColor" width="18" height="18">
        <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clipRule="evenodd" />
      </svg>
    ),
    title: 'Results ready',
    desc: 'Access digital results and review them from your account.',
  },
]

function LabServicesPage() {
  const testsRef = useRef<HTMLDivElement | null>(null)

  const [tests, setTests] = useState<LabTest[]>([])
  const [requests, setRequests] = useState<LabRequest[]>([])
  const [searchTerm, setSearchTerm] = useState('')
  const [category, setCategory] = useState('all')
  const [testPage, setTestPage] = useState(1)
  const [selectedTest, setSelectedTest] = useState<LabTest | null>(null)
  const [pageError, setPageError] = useState('')
  const [isLoading, setIsLoading] = useState(true)

  useEffect(() => {
    let isMounted = true

    const loadData = async () => {
      setIsLoading(true)
      setPageError('')
      try {
        const [labTests, labRequests] = await Promise.all([fetchLabTests(), fetchMyLabRequests()])
        if (!isMounted) return
        setTests(labTests)
        setRequests(labRequests)
      } catch {
        if (!isMounted) return
        setPageError('Unable to load lab services right now.')
      } finally {
        if (isMounted) setIsLoading(false)
      }
    }

    void loadData()
    return () => {
      isMounted = false
    }
  }, [])

  const categories = useMemo(() => Array.from(new Set(tests.map((test) => test.category))), [tests])
  const testFiltersActive = searchTerm.trim().length > 0 || category !== 'all'

  const clearTestFilters = () => {
    setSearchTerm('')
    setCategory('all')
  }

  const filteredTests = useMemo(() => {
    const query = searchTerm.trim().toLowerCase()
    return tests.filter((test) => {
      const matchesCategory = category === 'all' || test.category === category
      if (!query) return matchesCategory
      const queryMatch = [test.name, test.description, test.sampleType, test.categoryLabel].some((value) =>
        value.toLowerCase().includes(query),
      )
      return matchesCategory && queryMatch
    })
  }, [tests, searchTerm, category])
  useEffect(() => { setTestPage(1) }, [searchTerm, category])
  const testPageCount = Math.max(1, Math.ceil(filteredTests.length / 12))
  const currentTestPage = Math.min(testPage, testPageCount)
  const pagedTests = filteredTests.slice((currentTestPage - 1) * 12, currentTestPage * 12)


  const stats = useMemo(() => ({
    total: requests.length,
    active: requests.filter((item) => ['awaiting_sample', 'sample_collected', 'samples_sent', 'sample_received', 'processing'].includes(item.status)).length,
    ready: requests.filter((item) => item.status === 'result_ready').length,
    completed: requests.filter((item) => item.status === 'completed').length,
  }), [requests])

  const closeModal = () => setSelectedTest(null)

  const recentRequests = useMemo(() => requests.slice(0, 3), [requests])

  return (
    <div className="lab-services">
      <section className="page-hero page-hero--lab">
        <div className="container">
          <nav className="svc-hero__breadcrumbs">
            <Link to="/">Home</Link>
            <span>/</span>
            <Link to="/health-services">Health Services</Link>
            <span>/</span>
            <span>Lab tests</span>
          </nav>
          <h1 className="svc-hero__title">Professional Lab Diagnostics</h1>
          <p className="svc-hero__sub">Explore tests available through your doctor or paediatrician, track samples, and view your results.</p>
          <div className="page-hero__pills">
            <span className="page-hero__pill">{tests.length} tests available</span>
            <span className="page-hero__pill">{categories.length} categories</span>
            {stats.active > 0 && <span className="page-hero__pill">{stats.active} active requests</span>}
            {stats.ready > 0 && <span className="page-hero__pill">{stats.ready} results ready</span>}
          </div>
        </div>
      </section>

      <section className="page">
        <div className="container">
          {pageError && <div className="lab-form-error" style={{ marginBottom: '1rem' }}>{pageError}</div>}

          {recentRequests.length > 0 && (
            <section className="lab-recent" aria-label="Recent laboratory requests">
              <div className="lab-recent__header"><h2>Your recent requests</h2><Link to="/account/lab-tests">View all requests →</Link></div>
              <ul className="lab-recent__list">
                {recentRequests.map(request => <li key={request.id}>
                  <div className="lab-recent__identity"><strong>{request.testName}</strong><span>{request.reference}</span></div>
                  <time className="lab-recent__date" dateTime={request.scheduledAt || request.requestedAt}>{formatDateTime(request.scheduledAt || request.requestedAt)}</time>
                  <span className={`lab-recent__status lab-recent__status--${request.status}`}>{request.statusLabel}</span>
                  <Link className="lab-recent__link" aria-label={`View request ${request.reference}`} to="/account/lab-tests">View request →</Link>
                </li>)}
              </ul>
            </section>
          )}

          <div className="lab-tests" ref={testsRef}>
            <div className="lab-tests__header">
              <div>
                <h2>Lab tests</h2>
                <p className="lab-tests__count">
                  {testFiltersActive
                    ? `${filteredTests.length} of ${tests.length} tests`
                    : `${tests.length} test${tests.length === 1 ? '' : 's'} available`}
                </p>
              </div>
              {testFiltersActive && (
                <button className="lab-clear" type="button" onClick={clearTestFilters}>
                  Clear filters
                </button>
              )}
            </div>

            <div className="lab-filters">
              <div className="lab-search-wrap">
                <svg className="lab-search-icon" viewBox="0 0 20 20" fill="currentColor" width="16" height="16">
                  <path fillRule="evenodd" d="M8 4a4 4 0 100 8 4 4 0 000-8zM2 8a6 6 0 1110.89 3.476l4.817 4.817a1 1 0 01-1.414 1.414l-4.816-4.816A6 6 0 012 8z" clipRule="evenodd" />
                </svg>
                <input aria-label="Search by name, type, or sample" type="text" placeholder="Search by name, type, or sample..." value={searchTerm} onChange={(event) => setSearchTerm(event.target.value)} />
              </div>
              <select className="lab-category-select" aria-label="Filter tests by category" value={category} onChange={event => setCategory(event.target.value)}>
                <option value="all">All categories</option>
                {categories.map(cat => <option key={cat} value={cat}>{tests.find(test => test.category === cat)?.categoryLabel ?? cat}</option>)}
              </select>
            </div>

            <div className="page-grid lab-catalogue-grid">
              {isLoading && <p className="lab-empty" role="status">Loading available tests…</p>}
              {!isLoading && pagedTests.map((test) => (
                <div key={test.id} className="lab-card">
                  <div className="lab-card__top">
                    <span className="lab-card__category">{test.categoryLabel}</span>
                    <span className="lab-card__price">KSh {test.price.toLocaleString()}</span>
                  </div>
                  <h3 className="lab-card__name">{test.name}</h3>
                  <div className="lab-card__badges">
                    <span className="lab-card__badge">{test.turnaround}</span>
                    <span className="lab-card__badge">{test.sampleType}</span>
                  </div>
                  <div className="lab-card__actions">
                    <button className="btn btn--outline btn--sm" onClick={() => setSelectedTest(test)}>Details</button>
                    <Link className="btn btn--primary btn--sm" to="/consultation">Consult a doctor</Link>
                  </div>
                </div>
              ))}
              {!isLoading && filteredTests.length === 0 && (
                <div className="lab-empty">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" width="36" height="36"><path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-5.197-5.197m0 0A7.5 7.5 0 105.196 15.803 7.5 7.5 0 0015.803 15.803z" /></svg>
                  <p>No tests match your filters.</p>
                  <button className="btn btn--outline btn--sm" onClick={clearTestFilters}>Clear filters</button>
                </div>
              )}
            </div>
            {!isLoading && filteredTests.length > 0 && <nav className="lab-catalogue-pagination" aria-label="Test catalogue pages">
              <span role="status">{(currentTestPage - 1) * 12 + 1}–{Math.min(currentTestPage * 12, filteredTests.length)} of {filteredTests.length} tests</span>
              {testPageCount > 1 && <div><button type="button" disabled={currentTestPage === 1} onClick={() => setTestPage(currentTestPage - 1)}>Previous</button><span>Page {currentTestPage} of {testPageCount}</span><button type="button" disabled={currentTestPage === testPageCount} onClick={() => setTestPage(currentTestPage + 1)}>Next</button></div>}
            </nav>}
          </div>

          <div className="lab-flow">
            <div className="lab-flow__header">
              <h2>How it works</h2>
              <p>From clinician order to laboratory results.</p>
            </div>
            <ol className="lab-flow__grid">
              {FLOW_STEPS.map((step, index) => (
                <li key={step.title} className="lab-flow__step">
                  <div className="lab-flow__step-head">
                    <span className="lab-flow__step-num">{index + 1}</span>
                  </div>
                  <h4>{step.title}</h4>
                  <p>{step.desc}</p>
                </li>
              ))}
            </ol>
          </div>
        </div>
      </section>


      {selectedTest && (
        <div className="modal-overlay" onClick={closeModal}>
          <Dialog onClose={closeModal} className="modal" onClick={(event) => event.stopPropagation()}>
                <div className="modal__header">
                  <div>
                    <span className="lab-category-badge" style={{ color: getCategoryColor(selectedTest.category), background: `${getCategoryColor(selectedTest.category)}12`, borderColor: `${getCategoryColor(selectedTest.category)}30` }}>
                      {selectedTest.categoryLabel}
                    </span>
                    <h2>{selectedTest.name}</h2>
                  </div>
                  <button aria-label="Close dialog" type="button" className="modal__close" onClick={closeModal}>×</button>
                </div>
                <div className="modal__content">
                  <div className="lab-test-summary">
                    <div><span>Price</span><strong>KSh {selectedTest.price.toLocaleString()}</strong></div>
                    <div><span>Turnaround</span><strong>{selectedTest.turnaround}</strong></div>
                    <div><span>Sample type</span><strong>{selectedTest.sampleType}</strong></div>
                  </div>
                  <p className="lab-test-description">{selectedTest.description}</p>
                  <div className="lab-test-checklist">
                    <h4>What to expect</h4>
                    <ul>
                      <li>Bring a valid ID and insurance card if applicable</li>
                      <li>Sample required: {selectedTest.sampleType}</li>
                      <li>Results ready in: {selectedTest.turnaround}</li>
                    </ul>
                  </div>
                </div>
                <div className="modal__footer">
                  <button className="btn btn--outline btn--sm" onClick={closeModal}>Close</button>
                  <p>Your doctor or paediatrician can order this test during your consultation.</p>
                </div>
          </Dialog>
        </div>
      )}
    </div>
  )
}

export default LabServicesPage
