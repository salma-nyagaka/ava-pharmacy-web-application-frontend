import { downloadLabResultFile } from '../../services/labService'
import FacilityTestPicker from './FacilityTestPicker'
import PartnerRequestLaboratory from './PartnerRequestLaboratory'
import LaboratoryWorkspace from './LaboratoryWorkspace'
import { useWorkspaceView } from '../../hooks/useWorkspaceView'
import { formatStatus } from '../../utils/formatStatus'
import Dialog from '../../components/Dialog/Dialog'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Navigate } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext'
import ProfessionalPortalShell from '../../components/ProfessionalPortalShell/ProfessionalPortalShell'
import { labPartnerDashboardService, LabPartnerDashboardData, LabPartnerDashboardError, mapPartnerFacility } from '../../services/labPartnerDashboardService'
import { adminLabPartnerService, AdminLabPartnerApi, type AdminLaboratoryFacilityApi } from '../../services/adminLabPartnerService'
import { fetchPartnerLabTests, type LabTest } from '../../services/labService'
import '../../styles/admin/shared/AdminEntityManagement.css'
import '../../styles/portals/DoctorDashboardPage.css'
import '../../styles/pages/LabDashboardPage.css'

const blankTech = { name: '', email: '', phone: '', specialty: '' }
const blankFacility = {
  name: '', email: '', phone: '', county: '', address: '', accreditation: '',
  licenseNumber: '', licenseExpiry: '', supportedCounties: '', pickupInstructions: '',
  weekdayHours: '08:00-17:00', saturdayHours: '08:00-13:00',
  homeCollection: true, physicalPickup: false, testIds: [] as number[], technicianIds: [] as number[],
  offeringOverrides: {} as Record<number, { price: string; turnaround: string }>,
}
type LabDashboardTab = 'overview' | 'facilities' | 'team' | 'tests' | 'requests'

const statusToneClass = (status: string) => {
  const normalized = status.toLowerCase()
  if (normalized === 'active' || normalized === 'completed' || normalized === 'sample_received' || normalized === 'verified') return 'status-pill status-pill--success'
  if (normalized === 'suspended' || normalized === 'cancelled') return 'status-pill status-pill--danger'
  return 'status-pill status-pill--warning'
}

const mapAdminPartnerPreview = (partner?: AdminLabPartnerApi, laboratories: AdminLaboratoryFacilityApi[] = []): LabPartnerDashboardData => {
  const facilities = laboratories.filter(facility => Number(facility.partner) === Number(partner?.id)).map(mapPartnerFacility)
  const techs = Array.isArray(partner?.technicians) ? partner.technicians : []
  return {
    partner: {
      id: Number(partner?.id ?? 0),
      name: partner?.name || 'Lab Partner Preview',
      reference: partner?.reference || 'PREVIEW',
      contactName: partner?.contact_name || '',
      email: partner?.email || partner?.user_email || '',
      phone: partner?.phone || '',
      location: partner?.location || '',
      accreditation: partner?.accreditation || '',
      licenseNumber: partner?.license_number || '',
      payoutMethod: partner?.payout_method === 'bank_transfer' ? 'Bank Transfer' : 'M-Pesa',
      payoutAccount: partner?.payout_account || '',
      status: partner?.status || 'pending',
      statusNote: partner?.status_note || '',
      rejectionNote: partner?.rejection_note || '',
      documents: Array.isArray(partner?.documents) ? partner.documents.map((doc) => doc.name || 'Document') : [],
    },
    stats: {
      facilitiesTotal: facilities.length,
      facilitiesVerified: facilities.filter(facility => facility.status === 'verified' && facility.isActive).length,
      techniciansTotal: techs.length,
      techniciansActive: techs.filter((tech) => (tech.status || '').toLowerCase() === 'active').length,
      techniciansPending: techs.filter((tech) => !tech.status || (tech.status || '').toLowerCase() === 'pending').length,
      requestsTotal: 0,
      requestsPending: 0,
      requestsCompleted: 0,
    },
    technicians: techs.map((tech) => ({
      id: Number(tech.id ?? 0),
      name: tech.name || tech.user_name || 'Unnamed technician',
      email: tech.email || tech.user_email || '',
      phone: tech.phone || tech.user_phone || '',
      specialty: tech.specialty || '',
      status: tech.activation_status === 'pending_activation' ? 'Pending activation' : tech.activation_status === 'pending_setup' ? 'Pending setup' : tech.account_active && (tech.status || '').toLowerCase() === 'active' ? 'Active' : (tech.status || '').toLowerCase() === 'suspended' ? 'Suspended' : 'Pending',
      accountProvisioned: Boolean(tech.user || tech.user_email),
      note: tech.status_note || tech.rejection_note || '',
    })),
    facilities,
    recentRequests: [],
  }
}

function LabDashboardPage() {
  const { user, logout } = useAuth()
  const [previewPartners, setPreviewPartners] = useState<AdminLabPartnerApi[]>([])
  const [previewPartnerId, setPreviewPartnerId] = useState('')
  const [selectedLabId, setSelectedLabId] = useState<number | null>(null)
  const [search, setSearch] = useState('')
  const [labScope, setLabScope] = useState('all')
  const [facilityFilter, setFacilityFilter] = useState('all')
  const [requestFilter, setRequestFilter] = useState('all')
  const [dashboard, setDashboard] = useState<LabPartnerDashboardData | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [feedback, setFeedback] = useState('')
  const [technicianLabId, setTechnicianLabId] = useState<number | null>(null)
  const [showAddTech, setShowAddTech] = useState(false)
  const [showAddFacility, setShowAddFacility] = useState(false)
  const [editingFacilityId, setEditingFacilityId] = useState<number | null>(null)
  const [facilityDraft, setFacilityDraft] = useState(blankFacility)
  const [facilityDocument, setFacilityDocument] = useState<File | null>(null)
  const [selectedTestPage, setSelectedTestPage] = useState(1)
  const [selectedTestSearch, setSelectedTestSearch] = useState('')
  const [labTests, setLabTests] = useState<LabTest[]>([])
  const [techDraft, setTechDraft] = useState(blankTech)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [submitting, setSubmitting] = useState(false)
  const [rowLoadingId, setRowLoadingId] = useState<number | null>(null)
  const [activeTab, setActiveTab] = useWorkspaceView<LabDashboardTab>(['overview', 'facilities', 'team', 'tests', 'requests'], 'overview')

  const isAdminPreview = user?.role === 'admin'
  const isPartner = user?.role === 'lab_partner'
  const hasVerifiedLaboratory = Boolean(dashboard?.facilities.some(
    (facility) => facility.status.toLowerCase() === 'verified' && facility.isActive,
  ))
  const editingFacility = dashboard?.facilities.find((facility) => facility.id === editingFacilityId)
  const canEditFacilityTests = Boolean(editingFacility && (
    editingFacility.status.toLowerCase() === 'verified' && editingFacility.isActive
  ))

  const refreshInFlight = useRef(false)
  const loadDashboard = useCallback(async (silent = false) => {
    if (refreshInFlight.current) return
    refreshInFlight.current = true
    if (!silent) { setLoading(true); setError('') }
    try {
      if (isAdminPreview) {
        const [partners, facilities] = await Promise.all([adminLabPartnerService.listPartners(), adminLabPartnerService.listFacilities()])
        setPreviewPartners(partners)
        const selected = partners.find(partner => String(partner.id) === previewPartnerId) ?? partners[0]
        setDashboard(mapAdminPartnerPreview(selected, facilities))
      } else {
        const payload = await labPartnerDashboardService.getDashboard()
        setDashboard(payload)
      }
    } catch (err) {
      if (!silent) setError(err instanceof Error ? err.message : 'Unable to load lab partner dashboard.')
    } finally {
      refreshInFlight.current = false
      if (!silent) setLoading(false)
    }
  }, [isAdminPreview, previewPartnerId])

  useEffect(() => {
    if (isPartner || isAdminPreview) {
      void loadDashboard()
    } else {
      setLoading(false)
    }
  }, [isPartner, isAdminPreview, loadDashboard])

  useEffect(() => {
    if (!isPartner) return
    fetchPartnerLabTests().then(setLabTests).catch(() => { setLabTests([]); setError('Unable to load available tests. Refresh the dashboard before changing the test catalogue.') })
  }, [isPartner])

  useEffect(() => {
    const refreshOnReturn = () => {
      if (document.visibilityState === 'visible' && !submitting && !showAddFacility && !showAddTech) void loadDashboard()
    }
    window.addEventListener('focus', refreshOnReturn)
    document.addEventListener('visibilitychange', refreshOnReturn)
    return () => {
      window.removeEventListener('focus', refreshOnReturn)
      document.removeEventListener('visibilitychange', refreshOnReturn)
    }
  }, [loadDashboard, submitting, showAddFacility, showAddTech])

  useEffect(() => {
    if (!isPartner || activeTab !== 'requests') return
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible' && !submitting) void loadDashboard(true) }, 15000)
    return () => window.clearInterval(timer)
  }, [isPartner, activeTab, submitting, loadDashboard])

  const handleApiError = (err: unknown, fallback: string) => {
    if (err instanceof LabPartnerDashboardError) {
      setFieldErrors(err.fieldErrors)
      setError(err.message || fallback)
      return
    }
    setError(err instanceof Error ? err.message : fallback)
  }

  const handleAddTechnician = async () => {
    if (!hasVerifiedLaboratory) {
      setError('A laboratory must be verified by Ava before technicians can be added.')
      return
    }
    if (!technicianLabId || !dashboard?.facilities.some(lab => lab.id === technicianLabId && lab.status === 'verified' && lab.isActive)) {
      setFieldErrors({laboratory: 'Select an approved laboratory for this technician.'})
      return
    }
    setSubmitting(true)
    setFieldErrors({})
    setError('')
    try {
      await labPartnerDashboardService.addTechnician({
        name: techDraft.name.trim(),
        email: techDraft.email.trim(),
        phone: techDraft.phone.trim(),
        specialty: techDraft.specialty.trim(),
        ...(technicianLabId ? {laboratory:technicianLabId} : {}),
      })
      setShowAddTech(false)
      setTechDraft(blankTech)
      setFeedback(`Technician added${technicianLabId ? ' and assigned to this laboratory' : ''}. An activation email was sent to ${techDraft.email.trim()} to set their password and access the technician dashboard.`)
      await loadDashboard()
    } catch (err) {
      handleApiError(err, 'Unable to add lab technician.')
    } finally {
      setSubmitting(false)
    }
  }

  const handleAddFacility = async () => {
    const validationErrors: Record<string, string> = {}
    if (!facilityDraft.name.trim()) validationErrors.name = 'Laboratory name is required.'
    if (!facilityDraft.licenseNumber.trim()) validationErrors.license_number = 'Facility licence number is required.'
    if (!facilityDraft.licenseExpiry) validationErrors.license_expiry = 'Licence expiry date is required.'
    if (!facilityDraft.phone.trim()) validationErrors.phone = 'A facility contact phone is required.'
    if (!facilityDraft.county.trim()) validationErrors.county = 'County is required.'
    if (!facilityDraft.address.trim()) validationErrors.address = 'Physical address is required.'
    if (!editingFacilityId) {
      if (!facilityDocument) validationErrors.registration_document = 'Upload the laboratory licence or accreditation document.'
      if (!facilityDraft.email.trim()) validationErrors.email = 'Email is required.'
      if (!facilityDraft.accreditation.trim()) validationErrors.accreditation = 'Accreditation is required.'
      if (!facilityDraft.supportedCounties.trim()) validationErrors.supported_counties = 'Enter at least one service county.'
      if (!facilityDraft.weekdayHours.trim() || !facilityDraft.saturdayHours.trim()) validationErrors.operating_hours = 'Enter weekday and Saturday hours; use Closed for non-operating days.'
      if (facilityDraft.physicalPickup && !facilityDraft.pickupInstructions.trim()) validationErrors.pickup_instructions = 'Pickup instructions are required.'
    }
    if (Object.keys(validationErrors).length > 0) {
      setFieldErrors(validationErrors)
      return
    }
    setSubmitting(true)
    setFieldErrors({})
    setError('')
    try {
      const registrationCataloguePayload = {
        test_ids: facilityDraft.testIds,
        test_offerings: facilityDraft.testIds.map((testId) => {
          const test = labTests.find((item) => item.id === testId)
          const override = facilityDraft.offeringOverrides[testId]
          return {
            test: testId,
            price: Number(override?.price ?? test?.price ?? 0),
            turnaround: override?.turnaround ?? test?.turnaround ?? '',
            home_collection_available: facilityDraft.homeCollection,
          }
        }),
      }
      const cataloguePayload = canEditFacilityTests ? registrationCataloguePayload : {}
      const payload = {
        name: facilityDraft.name.trim(),
        email: facilityDraft.email.trim(),
        phone: facilityDraft.phone.trim(),
        county: facilityDraft.county.trim(),
        address: facilityDraft.address.trim(),
        accreditation: facilityDraft.accreditation.trim(),
        license_number: facilityDraft.licenseNumber.trim(),
        license_expiry: facilityDraft.licenseExpiry || null,
        supported_counties: facilityDraft.supportedCounties.split(',').map((item) => item.trim()).filter(Boolean),
        operating_hours: {
          monday_friday: facilityDraft.weekdayHours.trim(),
          saturday: facilityDraft.saturdayHours.trim(),
        },
        home_collection_enabled: facilityDraft.homeCollection,
        physical_result_pickup_enabled: facilityDraft.physicalPickup,
        pickup_instructions: facilityDraft.pickupInstructions.trim(),
        ...cataloguePayload,
        ...(editingFacilityId && canEditFacilityTests ? { technician_ids: facilityDraft.technicianIds } : {}),
      }
      const saved = editingFacilityId
        ? await labPartnerDashboardService.updateFacility(editingFacilityId, payload)
        : await labPartnerDashboardService.addFacility(payload, facilityDocument ?? undefined)
      if (!editingFacilityId && saved.id) setEditingFacilityId(saved.id)
      if (editingFacilityId && facilityDocument && saved.id) {
        await labPartnerDashboardService.uploadFacilityDocument(saved.id, facilityDocument)
      }
      setShowAddFacility(false)
      setEditingFacilityId(null)
      setFacilityDraft(blankFacility)
      setFacilityDocument(null)
      setSearch('')
      setFacilityFilter('all')
      setSelectedLabId(saved.id ?? null)
      setActiveTab('facilities')
      setFeedback(`${facilityDraft.name.trim()} saved. ${editingFacilityId && canEditFacilityTests ? 'Test and team changes are live; identity changes may require AVA re-verification.' : 'It is visible below while awaiting AVA verification.'}`)
      await loadDashboard()
    } catch (err) {
      handleApiError(err, 'Unable to register the laboratory.')
    } finally {
      setSubmitting(false)
    }
  }

  const openFacility = (facilityId?: number) => {
    const facility = dashboard?.facilities.find((item) => item.id === facilityId)
    setEditingFacilityId(facility?.id ?? null)
    setFacilityDraft(facility ? {
      name: facility.name,
      email: facility.email,
      phone: facility.phone,
      county: facility.county,
      address: facility.address,
      accreditation: facility.accreditation,
      licenseNumber: facility.licenseNumber,
      licenseExpiry: facility.licenseExpiry ?? '',
      supportedCounties: facility.supportedCounties.join(', '),
      pickupInstructions: facility.pickupInstructions,
      weekdayHours: facility.operatingHours.monday_friday ?? '08:00-17:00',
      saturdayHours: facility.operatingHours.saturday ?? '08:00-13:00',
      homeCollection: facility.homeCollectionEnabled,
      physicalPickup: facility.physicalResultPickupEnabled,
      testIds: facility.offerings.map((offering) => offering.testId),
      technicianIds: facility.technicianIds,
      offeringOverrides: Object.fromEntries(facility.offerings.map((offering) => [offering.testId, {
        price: String(offering.price), turnaround: offering.turnaround,
      }])),
    } : blankFacility)
    setFieldErrors({})
    setFacilityDocument(null)
    setFeedback('')
    setShowAddFacility(true)
  }

  const handleProvision = async (id: number) => {
    setRowLoadingId(id)
    setError('')
    try {
      const response = await labPartnerDashboardService.provisionTechnician(id)
      setFeedback(response.activation_email?.sent_to ? `Activation email sent to ${response.activation_email.sent_to}.` : response.detail)
      await loadDashboard()
    } catch (err) {
      handleApiError(err, 'Unable to provision technician account.')
    } finally {
      setRowLoadingId(null)
    }
  }

  const handleStatus = async (id: number, action: 'activate' | 'suspend') => {
    setRowLoadingId(id)
    setError('')
    try {
      await labPartnerDashboardService.setTechnicianStatus(id, action)
      setFeedback(action === 'activate' ? 'Technician activated.' : 'Technician suspended.')
      await loadDashboard()
    } catch (err) {
      handleApiError(err, 'Unable to update technician status.')
    } finally {
      setRowLoadingId(null)
    }
  }

  const stats = useMemo(() => dashboard?.stats ?? {
    facilitiesTotal: 0,
    facilitiesVerified: 0,
    techniciansTotal: 0,
    techniciansActive: 0,
    techniciansPending: 0,
    requestsTotal: 0,
    requestsPending: 0,
    requestsCompleted: 0,
  }, [dashboard])

  const selectedLab = dashboard?.facilities.find(facility => facility.id === selectedLabId)
  const matching = (values: string[]) => values.some(value => value.toLowerCase().includes(search.toLowerCase().trim()))
  const facilities = dashboard?.facilities.filter(facility => matching([facility.name, facility.reference, facility.county]) && (facilityFilter === 'all' || facility.status === facilityFilter)) ?? []
  const technicians = dashboard?.technicians.filter(tech => matching([tech.name, tech.email, tech.specialty]) && (labScope === 'all' || (labScope === 'unassigned' ? !dashboard.facilities.some(lab => lab.technicianIds.includes(tech.id)) : dashboard.facilities.some(lab => String(lab.id) === labScope && lab.technicianIds.includes(tech.id))))) ?? []
  const testRows = dashboard?.facilities.filter(lab => labScope === 'all' || String(lab.id) === labScope).flatMap(lab => lab.offerings.filter(test => matching([test.testName, lab.name, lab.county])).map(test => ({lab, test}))) ?? []
  const requests = dashboard?.recentRequests.filter(request => matching([request.reference, request.testName, request.patientName, request.technicianName]) && (requestFilter === 'all' || (requestFilter === 'open' ? !['completed', 'cancelled'].includes(request.status) : request.status === requestFilter))) ?? []
  const setupSteps = [
    { label: 'Register a laboratory', detail: 'Submit the branch details and licence.', done: stats.facilitiesTotal > 0, tab: 'facilities' as LabDashboardTab },
    { label: 'Receive AVA approval', detail: 'Track the review of each physical laboratory.', done: hasVerifiedLaboratory, tab: 'facilities' as LabDashboardTab },
    { label: 'Configure tests & team', detail: 'Set each laboratory’s tests, prices and technicians.', done: Boolean(dashboard?.facilities.some(facility => facility.status === 'verified' && facility.offerings.length > 0 && facility.technicianIds.length > 0)), tab: 'facilities' as LabDashboardTab },
    { label: 'Coordinate requests', detail: 'Review requests assigned to your laboratories.', done: stats.requestsTotal > 0, tab: 'requests' as LabDashboardTab },
  ]

  const actorName = dashboard?.partner.contactName || dashboard?.partner.name || user?.name || 'Lab Partner'
  const actorMeta = dashboard?.partner.location || dashboard?.partner.reference || 'Laboratory Operations'

  const navigationItems = [
    {
      id: 'overview',
      label: 'Overview',
      icon: (
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <rect x="3" y="3" width="7" height="7" rx="1.5" />
          <rect x="14" y="3" width="7" height="7" rx="1.5" />
          <rect x="14" y="14" width="7" height="7" rx="1.5" />
          <rect x="3" y="14" width="7" height="7" rx="1.5" />
        </svg>
      ),
    },
    {
      id: 'facilities',
      label: 'Laboratories',
      badge: Math.max(0, stats.facilitiesTotal - stats.facilitiesVerified),
      icon: (
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M3 21h18M5 21V7l7-4 7 4v14M9 10h2m2 0h2M9 14h2m2 0h2" />
        </svg>
      ),
    },
    { id: 'tests', label: 'Tests', icon: <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M9 3v6l-4 7a4 4 0 0 0 3 5h8a4 4 0 0 0 3-5l-4-7V3M8 3h8M8 15h8" /></svg> },
    {
      id: 'team',
      label: 'Team',
      badge: stats.techniciansPending,
      icon: (
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
          <circle cx="9" cy="7" r="4" />
          <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
          <path d="M16 3.13a4 4 0 0 1 0 7.75" />
        </svg>
      ),
    },
    {
      id: 'requests',
      label: 'Requests',
      badge: stats.requestsPending,
      icon: (
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
          <polyline points="14 2 14 8 20 8" />
          <line x1="16" y1="13" x2="8" y2="13" />
          <line x1="16" y1="17" x2="8" y2="17" />
        </svg>
      ),
    },
  ] as const

  if (!loading && !isPartner && !isAdminPreview) {
    return <Navigate to="/" replace />
  }

  const selectedTestIds = facilityDraft.testIds.filter(id => {
    const test = labTests.find(item => item.id === id)
    return test?.name.toLowerCase().includes(selectedTestSearch.trim().toLowerCase())
  })
  const selectedPages = Math.max(1, Math.ceil(selectedTestIds.length / 5))
  const selectedPage = Math.min(selectedTestPage, selectedPages)
  const visibleSelectedTests = selectedTestIds.slice((selectedPage - 1) * 5, selectedPage * 5)

  return (
    <ProfessionalPortalShell
      accentColor="#4f46e5"
      activeItemId={activeTab}
      navItems={navigationItems}
      onNavChange={(itemId) => { setActiveTab(itemId as LabDashboardTab); setSearch(''); setLabScope('all') }}
      onLogout={() => { void logout() }}
      roleLabel={isAdminPreview ? 'Admin Preview' : 'Lab Partner'}
      sidebarHeaderContent={(
        <div className="portal-shell__meta-card">
          <span className="portal-shell__meta-label">Lab partner</span>
          <p className="portal-shell__meta-value">{dashboard?.partner.name || 'Loading...'}</p>
          <p className="portal-shell__meta-value">{dashboard?.partner.reference || '-'}</p>
        </div>
      )}
      userInitials={actorName.split(' ').filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase() || 'LP'}
      userMeta={actorMeta}
      userName={actorName}
    >
      <div className="dd-content lpd-content">
        <div className="dd-welcome lpd-welcome">
          <div>
            <h1 className="dd-welcome__title lpd-welcome__title">{isAdminPreview ? 'Lab partner dashboard preview' : `Good ${new Date().getHours() < 12 ? 'morning' : new Date().getHours() < 17 ? 'afternoon' : 'evening'}, ${actorName.split(' ')[0]}.`}</h1>
            <p className="dd-welcome__sub lpd-welcome__sub">{isAdminPreview ? 'This is the same lab partner workspace, shown in read-only mode for admin review.' : 'Register your laboratories, configure their tests and team, and coordinate assigned patient requests.'}</p>
          </div>
          <div className="lpd-header-actions"><button type="button" className="btn btn--outline btn--sm" disabled={loading || submitting} onClick={() => void loadDashboard()}>{loading ? 'Refreshing…' : 'Refresh dashboard'}</button><p className="dd-welcome__sub lpd-welcome__date">{new Date().toLocaleDateString('en-KE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</p></div>
        </div>

        {isAdminPreview && <div className="lpd-preview-bar"><div><strong>Read-only partner preview</strong><p>Laboratories and team reflect the selected partner. Review patient request activity in <a href="/admin/lab-partners">Laboratory Operations</a>.</p></div><label>Lab partner<select disabled={loading} value={previewPartnerId || String(dashboard?.partner.id || '')} onChange={event => { setPreviewPartnerId(event.target.value); setSelectedLabId(null) }}>{previewPartners.map(partner => <option key={partner.id} value={partner.id}>{partner.name}</option>)}</select></label></div>}
        {error && <div className="cm-inline-error" role="alert">{error}</div>}
        {feedback && <div className="cm-inline-success" role="status">{feedback}</div>}

        {!loading && dashboard && activeTab === 'overview' && <section className="lpd-start-card"><div className="lpd-start-header"><div><span className="lpd-eyebrow">Your laboratory network</span><h2>{hasVerifiedLaboratory ? 'Keep your laboratories ready for patients' : 'Get your first laboratory ready'}</h2><p>{hasVerifiedLaboratory ? 'Manage each branch’s catalogue and team, then follow incoming requests.' : dashboard.partner.status === 'verified' ? 'Partner approval is complete. Register a physical laboratory so AVA can review its licence.' : 'Registration is locked until AVA approves your partner application. Current status: ' + formatStatus(dashboard.partner.status) + '.'}</p></div>{!isAdminPreview && <button className="btn btn--primary btn--sm" type="button" disabled={dashboard.partner.status !== 'verified'} title={dashboard.partner.status !== 'verified' ? 'AVA must approve your partner application before you can register a laboratory.' : undefined} onClick={() => { setActiveTab('facilities'); openFacility() }}>{dashboard.partner.status !== 'verified' ? 'Awaiting partner approval' : stats.facilitiesTotal ? 'Register another laboratory' : 'Register your first laboratory'}</button>}</div><ol className="lpd-setup-steps">{setupSteps.map((step, index) => <li key={step.label} className={step.done ? 'is-complete' : ''}><button type="button" onClick={() => { setSearch(''); setActiveTab(step.tab) }}><span className="lpd-step-number">{step.done ? '✓' : index + 1}</span><strong>{step.label}</strong><small>{step.detail}</small><span className="lpd-step-state">{step.done ? 'Complete' : 'View next steps →'}</span></button></li>)}</ol></section>}

        <div className="cm-kpi-grid">
          <div className="cm-kpi-card">
            <div className="cm-kpi-card__icon cm-kpi-card__icon--teal">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" width="18" height="18"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M23 21v-2a4 4 0 0 0-3-3.87" /><path d="M16 3.13a4 4 0 0 1 0 7.75" /></svg>
            </div>
            <div className="cm-kpi-card__body">
              <span className="cm-kpi-card__label">Laboratories</span>
              <strong className="cm-kpi-card__value">{loading ? '—' : stats.facilitiesTotal}</strong>
            </div>
          </div>
          <div className="cm-kpi-card">
            <div className="cm-kpi-card__icon cm-kpi-card__icon--green">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" width="18" height="18"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22,4 12,14.01 9,11.01"/></svg>
            </div>
            <div className="cm-kpi-card__body">
              <span className="cm-kpi-card__label">Approved laboratories</span>
              <strong className="cm-kpi-card__value cm-kpi-card__value--green">{loading ? '—' : stats.facilitiesVerified}</strong>
            </div>
          </div>
          <div className="cm-kpi-card">
            <div className="cm-kpi-card__icon cm-kpi-card__icon--amber">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" width="18" height="18"><circle cx="12" cy="12" r="10"/><polyline points="12,6 12,12 16,14"/></svg>
            </div>
            <div className="cm-kpi-card__body">
              <span className="cm-kpi-card__label">Pending requests</span>
              <strong className="cm-kpi-card__value cm-kpi-card__value--amber">{loading || isAdminPreview ? '—' : stats.requestsPending}</strong>
            </div>
          </div>
          <div className="cm-kpi-card">
            <div className="cm-kpi-card__icon cm-kpi-card__icon--blue">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" width="18" height="18"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14,2 14,8 20,8"/></svg>
            </div>
            <div className="cm-kpi-card__body">
              <span className="cm-kpi-card__label">Completed requests</span>
              <strong className="cm-kpi-card__value">{loading || isAdminPreview ? '—' : stats.requestsCompleted}</strong>
            </div>
          </div>
        </div>

        {!loading && dashboard && activeTab !== 'overview' && <div className="lpd-filter-bar"><label className="lpd-search"><span className="sr-only">Search {activeTab}</span><input type="search" aria-label={`Search ${activeTab}`} placeholder={activeTab === 'facilities' ? 'Search laboratories, reference or county…' : activeTab === 'team' ? 'Search technicians or email…' : activeTab === 'tests' ? 'Search tests, laboratory or county…' : 'Search request, patient or test…'} value={search} onChange={event => setSearch(event.target.value)} /></label>{(activeTab === 'team' || activeTab === 'tests') && <select aria-label="Filter by laboratory" value={labScope} onChange={event => setLabScope(event.target.value)}><option value="all">All laboratories</option>{activeTab === 'team' && <option value="unassigned">Unassigned technicians</option>}{dashboard.facilities.map(lab => <option key={lab.id} value={lab.id}>{lab.name}</option>)}</select>}{activeTab === 'facilities' && <select aria-label="Laboratory status" value={facilityFilter} onChange={event => setFacilityFilter(event.target.value)}><option value="all">All laboratories</option><option value="verified">Approved</option><option value="pending">Awaiting review</option><option value="suspended">Suspended</option></select>}{activeTab === 'requests' && <select aria-label="Request status" value={requestFilter} onChange={event => setRequestFilter(event.target.value)}><option value="all">All recent requests</option><option value="open">Open requests</option><option value="result_ready">Results ready</option><option value="completed">Completed</option><option value="cancelled">Cancelled</option></select>}</div>}

        {loading && <div className="cm-empty-state">Loading dashboard…</div>}

        {!loading && dashboard && activeTab === 'overview' && (
          <div className="doc-split-layout lpd-grid">
            <section className="dd-table-card lpd-panel">
              <div className="dd-toolbar lpd-toolbar">
                <div>
                  <h2 className="dd-toolbar__title">Partner profile</h2>
                  <p className="dd-count">Registration, accreditation, and payout configuration.</p>
                </div>
                <button className="btn btn--outline btn--sm" type="button" onClick={() => { setSearch(''); setFacilityFilter('all'); setActiveTab('facilities') }}>View laboratories ({stats.facilitiesTotal})</button>
              </div>
              <div className="lpd-profile">
                <div className="lpd-profile__meta">
                  <span className={statusToneClass(dashboard.partner.status)}>{dashboard.partner.status || 'Pending'}</span>
                  {dashboard.partner.reference && <span className="lpd-profile__reference">{dashboard.partner.reference}</span>}
                </div>
                <div className="lpd-detail-grid">
                  <div><span className="lpd-detail-grid__label">Contact</span><strong>{dashboard.partner.contactName || '-'}</strong><span>{dashboard.partner.email || '-'}</span></div>
                  <div><span className="lpd-detail-grid__label">Phone</span><strong>{dashboard.partner.phone || '-'}</strong><span>{dashboard.partner.location || '-'}</span></div>
                  <div><span className="lpd-detail-grid__label">Accreditation</span><strong>{dashboard.partner.accreditation || '-'}</strong><span>{dashboard.partner.licenseNumber || '-'}</span></div>
                  <div><span className="lpd-detail-grid__label">Payout</span><strong>{dashboard.partner.payoutMethod}</strong><span>{dashboard.partner.payoutAccount || '-'}</span></div>
                </div>
                {dashboard.partner.documents.length > 0 && (
                  <div className="lpd-chip-row">
                    {dashboard.partner.documents.map((doc) => <span key={doc} className="status-pill status-pill--info">{doc}</span>)}
                  </div>
                )}
              </div>
            </section>

            <section className="dd-workspace-card lpd-panel">
              <div className="dd-toolbar lpd-toolbar">
                <div>
                  <h2 className="dd-toolbar__title">Operations summary</h2>
                  <p className="dd-count">Team readiness and request pipeline at a glance.</p>
                </div>
              </div>
              <div className="lpd-summary-list">
                <div className="lpd-summary-list__item"><span>Technicians awaiting setup</span><strong>{stats.techniciansPending}</strong></div>
                <div className="lpd-summary-list__item"><span>Total requests</span><strong>{loading || isAdminPreview ? '—' : stats.requestsTotal}</strong></div>
                <div className="lpd-summary-list__item"><span>Requests awaiting action</span><strong>{loading || isAdminPreview ? '—' : stats.requestsPending}</strong></div>
                <div className="lpd-summary-list__item"><span>Completed requests</span><strong>{loading || isAdminPreview ? '—' : stats.requestsCompleted}</strong></div>
              </div>
            </section>
          </div>
        )}

        {!loading && dashboard && activeTab === 'tests' && <section className="dd-table-card lpd-panel"><div className="dd-toolbar lpd-toolbar"><div><h2 className="dd-toolbar__title">Tests across your laboratories</h2><p className="dd-count">{testRows.length} laboratory test listing{testRows.length === 1 ? '' : 's'}. Filter by laboratory to compare its catalogue, prices and turnaround times.</p></div></div><div className="cm-table-wrap"><table className="cm-table dd-table"><thead><tr><th>Test</th><th>Laboratory</th><th>Location</th><th>Price</th><th>Turnaround</th><th>Laboratory status</th><th>Action</th></tr></thead><tbody>{testRows.map(({lab, test}) => <tr key={`${lab.id}-${test.testId}`}><td><strong>{test.testName}</strong></td><td>{lab.name}<br /><small>{lab.reference}</small></td><td>{lab.county}</td><td>KSh {test.price.toLocaleString('en-KE', {minimumFractionDigits:2})}</td><td>{test.turnaround}</td><td><span className={statusToneClass(lab.status)}>{formatStatus(lab.status)}</span></td><td><button className="btn btn--outline btn--sm" type="button" onClick={() => { setSelectedLabId(lab.id); setSearch(''); setFacilityFilter('all'); setActiveTab('facilities') }}>Open laboratory</button></td></tr>)}{!testRows.length && <tr><td colSpan={7} className="cm-empty-state">{search || labScope !== 'all' ? 'No test listings match your filters.' : 'No tests added yet. Open an approved laboratory workspace to create tests.'}</td></tr>}</tbody></table></div></section>}

        {!loading && dashboard && activeTab === 'team' && (
          <section className="dd-table-card lpd-panel">
            <div className="dd-toolbar lpd-toolbar">
              <div>
                <h2 className="dd-toolbar__title">Lab technicians</h2>
                <p className="dd-count">Manage your team and account activation state.</p>
              </div>
              {!isAdminPreview && <button className="btn btn--primary btn--sm" type="button" disabled={!hasVerifiedLaboratory} title={!hasVerifiedLaboratory ? 'Verify a laboratory before adding technicians.' : undefined} onClick={() => { setTechnicianLabId(labScope !== 'all' && labScope !== 'unassigned' ? Number(labScope) : null); setFieldErrors({}); setError(''); setTechDraft(blankTech); setShowAddTech(true) }}>Add technician</button>}
            </div>
            {!hasVerifiedLaboratory && !isAdminPreview && <p className="lpd-team-gate">Technician registration opens after Ava verifies at least one laboratory.</p>}
            <div className="cm-panel cm-table-wrap dd-table-wrap">
              <table className="cm-table dd-table">
                <thead>
                  <tr><th>Technician</th><th>Contact</th><th>Specialty</th><th>Laboratories</th><th>Status</th><th>Account</th><th>Action</th></tr>
                </thead>
                <tbody>
                  {technicians.map((tech) => (
                    <tr key={tech.id}>
                      <td>
                        <div className="lpd-person-cell">
                          <div className="lpd-person-cell__avatar">{tech.name.split(' ').filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase()}</div>
                          <div><strong>{tech.name}</strong>{tech.note && <p>{tech.note}</p>}</div>
                        </div>
                      </td>
                      <td>{tech.email}<br />{tech.phone || '-'}</td>
                      <td>{tech.specialty || '-'}</td><td>{dashboard.facilities.filter(lab => lab.technicianIds.includes(tech.id)).map(lab => lab.name).join(', ') || 'Unassigned'}</td>
                      <td><span className={statusToneClass(tech.status)}>{formatStatus(tech.status)}</span></td>
                      <td>{tech.status === 'Active' ? 'Activated' : tech.accountProvisioned ? 'Awaiting activation' : 'Pending setup'}</td>
                      <td className="portal-table__actions">
                        {!isAdminPreview && !tech.accountProvisioned && tech.status !== 'Suspended' && (
                          <button className="btn btn--outline btn--sm" type="button" onClick={() => handleProvision(tech.id)} disabled={rowLoadingId === tech.id}>
                            {rowLoadingId === tech.id ? 'Provisioning…' : 'Send activation'}
                          </button>
                        )}
                        {!isAdminPreview && (tech.status !== 'Suspended' ? (
                          <button className="btn btn--outline btn--sm" type="button" onClick={() => handleStatus(tech.id, 'suspend')} disabled={rowLoadingId === tech.id}>Suspend</button>
                        ) : (
                          <button className="btn btn--outline btn--sm" type="button" onClick={() => handleStatus(tech.id, 'activate')} disabled={rowLoadingId === tech.id}>Activate</button>
                        ))}
                      </td>
                    </tr>
                  ))}
                  {technicians.length === 0 && <tr><td colSpan={8} className="lpd-empty-cell"><div className="lpd-empty"><span className="lpd-empty__symbol" aria-hidden="true">＋</span><strong>{search || labScope !== 'all' ? 'No matching technicians' : 'No technicians yet'}</strong><p>{hasVerifiedLaboratory ? 'Add your first technician to start building your team.' : 'Once a laboratory is verified, you can add technicians and send account invitations.'}</p></div></td></tr>}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {!loading && dashboard && activeTab === 'facilities' && (
          <section className="dd-table-card lpd-panel">
            <div className="dd-toolbar lpd-toolbar">
              <div>
                <h2 className="dd-toolbar__title">Laboratory facilities</h2>
                <p className="dd-count">Register each physical branch, its collection capabilities, technicians, and test catalogue.</p>
              </div>
              {!isAdminPreview && <button className="btn btn--primary btn--sm" type="button" onClick={() => openFacility()}>Add laboratory</button>}
            </div>
            <ol className="lpd-onboarding-note" aria-label="Laboratory setup steps">
              <li><span className="lpd-onboarding-note__number" aria-hidden="true">1</span><span><strong>Register your laboratory</strong>Add the physical branch and its licence.</span></li>
              <li><span className="lpd-onboarding-note__number" aria-hidden="true">2</span><span><strong>Receive AVA approval</strong>AVA reviews the branch licence and compliance documents.</span></li>
              <li><span className="lpd-onboarding-note__number" aria-hidden="true">3</span><span><strong>Configure tests & team</strong>After approval, set laboratory prices and assign technicians.</span></li>
            </ol>
            <div className="cm-panel cm-table-wrap dd-table-wrap">
              <table className="cm-table dd-table">
                <thead><tr><th>Laboratory</th><th>Location</th><th>Capabilities</th><th>Tests</th><th>Technicians</th><th>Status</th><th>Action</th></tr></thead>
                <tbody>
                  {facilities.map((facility) => (
                    <tr key={facility.id}>
                      <td><strong>{facility.name}</strong><br /><small>{facility.reference}</small><br /><small>Licence: {facility.licenseNumber}</small></td>
                      <td>{facility.county}<br /><small>{facility.address}</small></td>
                      <td>
                        {facility.homeCollectionEnabled ? 'Home collection' : 'Lab visits only'}
                        <br /><small>{facility.physicalResultPickupEnabled ? 'Physical result pickup available' : 'Digital results only'}</small>
                      </td>
                      <td>{facility.offerings.length}<br /><small>{facility.offerings.slice(0, 2).map((item) => item.testName).join(', ')}</small></td>
                      <td>{facility.technicianIds.length}</td>
                      <td><span className={statusToneClass(facility.status)}>{formatStatus(facility.status)}</span>{facility.statusNote && <><br /><small>{facility.statusNote}</small></>}</td>
                      <td><button className="btn btn--outline btn--sm" type="button" onClick={() => setSelectedLabId(facility.id)}>Open workspace</button></td>
                    </tr>
                  ))}
                  {facilities.length === 0 && <tr><td colSpan={8} className="lpd-empty-cell"><div className="lpd-empty"><span className="lpd-empty__symbol" aria-hidden="true">＋</span><strong>{dashboard.facilities.length ? 'No matching laboratories' : 'Register your first laboratory'}</strong><p>{dashboard.facilities.length ? 'Your filters are hiding laboratories. Clear them to see every saved application.' : 'Add a physical branch and its licence to submit it for verification.'}</p>{dashboard.facilities.length > 0 && <button className="btn btn--outline btn--sm" type="button" onClick={() => { setSearch(''); setFacilityFilter('all') }}>Show all laboratories</button>}</div></td></tr>}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {!loading && dashboard && activeTab === 'facilities' && selectedLab && <LaboratoryWorkspace key={selectedLab.id} facility={selectedLab} technicians={dashboard.technicians} readOnly={isAdminPreview} onEdit={() => openFacility(selectedLab.id)} onAddTechnician={() => { setTechnicianLabId(selectedLab.id); setTechDraft(blankTech); setFieldErrors({}); setError(''); setShowAddTech(true) }} initialTab={technicianLabId === selectedLab.id ? 'team' : 'tests'} onFacilitySaved={updated => { setDashboard(current => current ? { ...current, facilities: current.facilities.map(facility => facility.id === updated.id ? updated : facility) } : current); setFeedback('Laboratory workspace updated successfully.'); void fetchPartnerLabTests().then(setLabTests).catch(() => setError('Test saved, but the test list could not refresh.')) }} onClose={() => setSelectedLabId(null)} />}

        {!loading && dashboard && activeTab === 'requests' && (
          <section className="dd-table-card lpd-panel">
            <div className="dd-toolbar lpd-toolbar">
              <div>
                <h2 className="dd-toolbar__title">Assigned lab requests</h2>
                <p className="dd-count">Choose a laboratory for each request to arrange sample dispatch.</p>
              </div>
              <p className="lpd-live-note"><span aria-hidden="true" />Auto-updates every 15s</p>
            </div>
            <div className="cm-panel cm-table-wrap dd-table-wrap">
              <table className="cm-table dd-table lpd-request-table">
                <thead>
                  <tr><th>Request</th><th>Patient</th><th>Test / laboratory</th><th>Technician</th><th>Status</th><th>Requested</th><th>Results</th><th className="lpd-request-action-column">Laboratory & samples</th></tr>
                </thead>
                <tbody>
                  {requests.map((request) => (
                    <tr key={request.id}>
                      <td>{request.reference}</td>
                      <td>{request.patientName}</td>
                      <td>{request.testName}<br /><small>{request.laboratoryName || 'Laboratory pending'}</small></td>
                      <td>{request.technicianName}</td>
                      <td><span className={statusToneClass(request.status)}>{formatStatus(request.status)}</span></td>
                      <td>{request.requestedAt}</td><td>{request.result ? <details><summary>View results</summary><p>{request.result.summary}</p>{request.result.isAbnormal && <strong>Abnormal result</strong>}{request.result.flags.length > 0 && <p>{request.result.flags.join(', ')}</p>}{request.result.recommendation && <p>{request.result.recommendation}</p>}{request.result.file && <button className="btn btn--outline" type="button" onClick={() => void downloadLabResultFile(request.result!).catch(() => setError('Unable to download the result. Please try again.'))}>Download report</button>}</details> : <small>Not uploaded yet</small>}</td><td><PartnerRequestLaboratory key={`${request.id}-${request.laboratoryId}`} request={request} facilities={dashboard.facilities} technicians={dashboard.technicians} onSaved={() => loadDashboard(true)} readOnly={isAdminPreview} /></td>
                    </tr>
                  ))}
                  {requests.length === 0 && <tr><td colSpan={8} className="lpd-empty-cell"><div className="lpd-empty"><span className="lpd-empty__symbol" aria-hidden="true">≡</span><strong>{search || requestFilter !== 'all' ? 'No matching requests' : 'No requests yet'}</strong><p>{isAdminPreview ? 'View patient request activity in the admin Laboratory Operations workspace.' : 'Patient requests assigned to your laboratory will appear here.'}</p></div></td></tr>}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </div>

      {!isAdminPreview && showAddTech && (
        <div className="modal-overlay" onClick={() => { if (!submitting) setShowAddTech(false) }}>
          <Dialog busy={submitting} onClose={() => setShowAddTech(false)} className="modal lpd-dialog lpd-tech-dialog" onClick={(event) => event.stopPropagation()}>
            <div className="modal__header">
              <h2>{technicianLabId ? `Add technician to ${dashboard?.facilities.find(facility => facility.id === technicianLabId)?.name || 'laboratory'}` : 'Add lab technician'}</h2>
              <button aria-label="Close dialog" type="button" className="modal__close" onClick={() => { if (!submitting) setShowAddTech(false) }}>×</button>
            </div>
            <div className="modal__content">{error && <p role="alert" className="cm-inline-error">{error}</p>}
              <div className="lpd-tech-fields">
              <div className="form-group lpd-tech-field--wide"><label htmlFor="technician-laboratory">Laboratory <span aria-hidden="true">*</span></label><select id="technician-laboratory" required disabled={submitting} value={technicianLabId ?? ''} onChange={event => { setTechnicianLabId(event.target.value ? Number(event.target.value) : null); setFieldErrors(current => ({...current, laboratory:''})) }} aria-invalid={!!fieldErrors.laboratory} aria-describedby={fieldErrors.laboratory ? 'technician-laboratory-error' : undefined}><option value="">Select laboratory</option>{dashboard?.facilities.filter(lab => lab.status === 'verified' && lab.isActive).map(lab => <option key={lab.id} value={lab.id}>{lab.name} · {lab.county}</option>)}</select>{fieldErrors.laboratory && <p id="technician-laboratory-error" className="pr-field__err">{fieldErrors.laboratory}</p>}<small className="lpd-field-help">Choose an approved laboratory for this technician.</small></div>
              <div className="form-group lpd-tech-field--wide">
                <label htmlFor="field-labdashboardpage-621-31628">Name</label>
                <input id="field-labdashboardpage-621-31628" autoComplete="name" placeholder="Full name" value={techDraft.name} onChange={(event) => setTechDraft((prev) => ({ ...prev, name: event.target.value }))} />
                {fieldErrors.name && <p className="pr-field__err">{fieldErrors.name}</p>}
              </div>
              <div className="form-group lpd-tech-field--wide">
                <label htmlFor="field-labdashboardpage-626-32022">Email</label>
                <input id="field-labdashboardpage-626-32022" type="email" placeholder="name@example.com" autoComplete="email" aria-describedby="technician-email-help" value={techDraft.email} onChange={(event) => setTechDraft((prev) => ({ ...prev, email: event.target.value }))} />
                <small id="technician-email-help" className="lpd-field-help">We’ll email an activation link to set up their account.</small>
                {fieldErrors.email && <p className="pr-field__err">{fieldErrors.email}</p>}
              </div>
              <div className="form-group">
                <label htmlFor="field-labdashboardpage-631-32434">Phone</label>
                <input id="field-labdashboardpage-631-32434" type="tel" placeholder="e.g. 0712 345 678" autoComplete="tel" value={techDraft.phone} onChange={(event) => setTechDraft((prev) => ({ ...prev, phone: event.target.value }))} />
                {fieldErrors.phone && <p className="pr-field__err">{fieldErrors.phone}</p>}
              </div>
              <div className="form-group">
                <label htmlFor="field-labdashboardpage-636-32833">Specialty</label>
                <input id="field-labdashboardpage-636-32833" placeholder="e.g. Haematology" value={techDraft.specialty} onChange={(event) => setTechDraft((prev) => ({ ...prev, specialty: event.target.value }))} />
                {fieldErrors.specialty && <p className="pr-field__err">{fieldErrors.specialty}</p>}
              </div>
              </div>
              <div className="modal__actions">
                <button className="btn btn--ghost" type="button" onClick={() => { if (!submitting) setShowAddTech(false) }}>Cancel</button>
                <button className="btn btn--primary" type="button" onClick={() => { void handleAddTechnician() }} disabled={submitting}>
                  {submitting ? 'Adding…' : 'Add technician'}
                </button>
              </div>
            </div>
          </Dialog>
        </div>
      )}

      {!isAdminPreview && showAddFacility && (
        <div className="modal-overlay" onClick={() => { if (!submitting) { setShowAddFacility(false); setEditingFacilityId(null) } }}>
          <Dialog busy={submitting} onClose={() => { setShowAddFacility(false); setEditingFacilityId(null) }} className="modal lpd-dialog" onClick={(event) => event.stopPropagation()}>
            <div className="modal__header">
              <h2>{editingFacilityId ? 'Edit laboratory facility' : 'Register laboratory facility'}</h2>
              <button aria-label="Close dialog" type="button" className="modal__close" onClick={() => { if (!submitting) { setShowAddFacility(false); setEditingFacilityId(null) } }}>×</button>
            </div>
            <form className="modal__content" onSubmit={event => { event.preventDefault(); void handleAddFacility() }}>{error && <p role="alert" className="cm-inline-error">{error}</p>}
              <div className="lpd-facility-form-intro">
                <strong>{editingFacilityId ? 'Update this laboratory and its operational setup' : 'Register a physical laboratory branch'}</strong>
                <span>Legal partner approval does not automatically approve a laboratory. Submit branch identity, licence and collection coverage first. Tests and team become available after AVA approval.</span>
              </div>
              <p className="lpd-form-section-title">1. Identity and compliance</p>
              <div className="form-grid form-grid--2">
                <div className="form-group"><label htmlFor="field-labdashboardpage-665-34936">Laboratory name <span aria-hidden="true">*</span></label><input required={!editingFacilityId} id="field-labdashboardpage-665-34936" value={facilityDraft.name} onChange={(event) => setFacilityDraft((prev) => ({ ...prev, name: event.target.value }))} />{fieldErrors.name && <p className="pr-field__err">{fieldErrors.name}</p>}</div>
                <div className="form-group"><label htmlFor="field-labdashboardpage-666-35319">Facility licence number <span aria-hidden="true">*</span></label><input required={!editingFacilityId} id="field-labdashboardpage-666-35319" value={facilityDraft.licenseNumber} onChange={(event) => setFacilityDraft((prev) => ({ ...prev, licenseNumber: event.target.value }))} />{fieldErrors.license_number && <p className="pr-field__err">{fieldErrors.license_number}</p>}</div>
                <div className="form-group"><label htmlFor="field-labdashboardpage-667-35748">Licence expiry <span aria-hidden="true">*</span></label><input required={!editingFacilityId} id="field-labdashboardpage-667-35748" type="date" value={facilityDraft.licenseExpiry} onChange={(event) => setFacilityDraft((prev) => ({ ...prev, licenseExpiry: event.target.value }))} />{fieldErrors.license_expiry && <p className="pr-field__err">{fieldErrors.license_expiry}</p>}</div>
                <div className="form-group"><label htmlFor="field-labdashboardpage-668-36180">Accreditation <span aria-hidden="true">*</span></label><input required={!editingFacilityId} id="field-labdashboardpage-668-36180" value={facilityDraft.accreditation} onChange={(event) => setFacilityDraft((prev) => ({ ...prev, accreditation: event.target.value }))} />{fieldErrors.accreditation && <p className="pr-field__err">{fieldErrors.accreditation}</p>}</div>
                <div className="form-group"><label htmlFor="field-labdashboardpage-669-36472">Phone <span aria-hidden="true">*</span></label><input required={!editingFacilityId} id="field-labdashboardpage-669-36472" value={facilityDraft.phone} onChange={(event) => setFacilityDraft((prev) => ({ ...prev, phone: event.target.value }))} />{fieldErrors.phone && <p className="pr-field__err">{fieldErrors.phone}</p>}</div>
                <div className="form-group"><label htmlFor="field-labdashboardpage-670-36815">Email <span aria-hidden="true">*</span></label><input required={!editingFacilityId} id="field-labdashboardpage-670-36815" type="email" value={facilityDraft.email} onChange={(event) => setFacilityDraft((prev) => ({ ...prev, email: event.target.value }))} />{fieldErrors.email && <p className="pr-field__err">{fieldErrors.email}</p>}</div>
                <div className="form-group"><label htmlFor="field-labdashboardpage-671-37096">County <span aria-hidden="true">*</span></label><input required={!editingFacilityId} id="field-labdashboardpage-671-37096" value={facilityDraft.county} onChange={(event) => setFacilityDraft((prev) => ({ ...prev, county: event.target.value }))} />{fieldErrors.county && <p className="pr-field__err">{fieldErrors.county}</p>}</div>
                <div className="form-group"><label htmlFor="field-labdashboardpage-672-37444">Service counties (comma-separated) <span aria-hidden="true">*</span></label><input required={!editingFacilityId} id="field-labdashboardpage-672-37444" value={facilityDraft.supportedCounties} onChange={(event) => setFacilityDraft((prev) => ({ ...prev, supportedCounties: event.target.value }))} placeholder="Kajiado, Kiambu" />{fieldErrors.supported_counties && <p className="pr-field__err">{fieldErrors.supported_counties}</p>}</div>
                <div className="form-group"><label htmlFor="field-labdashboardpage-673-37785">Monday–Friday hours <span aria-hidden="true">*</span></label><input required={!editingFacilityId} id="field-labdashboardpage-673-37785" value={facilityDraft.weekdayHours} onChange={(event) => setFacilityDraft((prev) => ({ ...prev, weekdayHours: event.target.value }))} placeholder="08:00-17:00" /></div>
                <div className="form-group"><label htmlFor="field-labdashboardpage-674-38107">Saturday hours <span aria-hidden="true">*</span></label><input required={!editingFacilityId} id="field-labdashboardpage-674-38107" value={facilityDraft.saturdayHours} onChange={(event) => setFacilityDraft((prev) => ({ ...prev, saturdayHours: event.target.value }))} placeholder="08:00-13:00" />{fieldErrors.operating_hours && <p className="pr-field__err">{fieldErrors.operating_hours}</p>}</div>
              </div>
              <div className="form-group"><label htmlFor="field-labdashboardpage-676-38445">Physical address <span aria-hidden="true">*</span></label><textarea id="field-labdashboardpage-676-38445" required={!editingFacilityId} rows={2} value={facilityDraft.address} onChange={(event) => setFacilityDraft((prev) => ({ ...prev, address: event.target.value }))} />{fieldErrors.address && <p className="pr-field__err">{fieldErrors.address}</p>}</div>
              <div className="form-group"><label htmlFor="field-labdashboardpage-677-38851">Facility licence/accreditation document (PDF, JPG or PNG){!editingFacilityId && <span aria-hidden="true"> *</span>}</label><input required={!editingFacilityId} id="field-labdashboardpage-677-38851" type="file" accept="application/pdf,image/jpeg,image/png" onChange={(event) => setFacilityDocument(event.target.files?.[0] ?? null)} />{(fieldErrors.registration_document || fieldErrors.documents) && <p className="pr-field__err">{fieldErrors.registration_document || fieldErrors.documents}</p>}</div>
              <p className="lpd-form-section-title">2. Laboratory test catalogue</p>
              <div className="form-group">
                <p className="lpd-choice-heading">Tests offered by this laboratory <span>{facilityDraft.testIds.length} selected</span></p>
                {!canEditFacilityTests && <p className="lpd-team-gate">Tests are operational data. Ava will review this laboratory using its licence and compliance documents first; add tests after approval.</p>}
                {canEditFacilityTests && <FacilityTestPicker tests={labTests} selected={facilityDraft.testIds} onChange={testIds => { setFacilityDraft(prev => ({ ...prev, testIds })); setSelectedTestPage(1) }} />}
                {fieldErrors.test_ids && <p className="pr-field__err">{fieldErrors.test_ids}</p>}
                {fieldErrors.test_offerings && <p className="pr-field__err">{fieldErrors.test_offerings}</p>}
              </div>
              {canEditFacilityTests && facilityDraft.testIds.length > 0 && <div className="lpd-selected-tests">
                <input type="search" aria-label="Search selected tests" placeholder="Filter selected tests…" value={selectedTestSearch} onChange={event => { setSelectedTestSearch(event.target.value); setSelectedTestPage(1) }} />
              {canEditFacilityTests && visibleSelectedTests.map((testId) => {
                const test = labTests.find((item) => item.id === testId)
                if (!test) return null
                const override = facilityDraft.offeringOverrides[testId]
                return (
                  <div className="lpd-selected-test" key={testId}>
                    <strong className="lpd-selected-test__name">{test.name}</strong><div className="form-group"><label>Price (KSh)</label><input aria-label={`${test.name} price in KSh`} disabled={!canEditFacilityTests} type="number" min="1" value={override?.price ?? String(test.price)} onChange={(event) => setFacilityDraft((prev) => ({ ...prev, offeringOverrides: { ...prev.offeringOverrides, [testId]: { price: event.target.value, turnaround: prev.offeringOverrides[testId]?.turnaround ?? test.turnaround } } }))} /></div>
                    <div className="form-group"><label>Turnaround</label><input aria-label={`${test.name} turnaround`} disabled={!canEditFacilityTests} value={override?.turnaround ?? test.turnaround} onChange={(event) => setFacilityDraft((prev) => ({ ...prev, offeringOverrides: { ...prev.offeringOverrides, [testId]: { price: prev.offeringOverrides[testId]?.price ?? String(test.price), turnaround: event.target.value } } }))} /></div>
                  </div>
                )
              })}
                <div className="lpd-picker-pagination"><span>{selectedTestIds.length} selected tests · Page {selectedPage} of {selectedPages}</span><button type="button" disabled={selectedPage === 1} onClick={() => setSelectedTestPage(selectedPage - 1)}>Previous</button><button type="button" disabled={selectedPage === selectedPages} onClick={() => setSelectedTestPage(selectedPage + 1)}>Next</button></div>
              </div>}
              <p className="lpd-form-section-title">3. Team and result fulfilment</p>
              {canEditFacilityTests ? <div className="form-group">
                <p className="lpd-choice-heading">Technicians assigned to this facility <span>{facilityDraft.technicianIds.length} selected</span></p>
                <div className="lpd-choice-grid">
                  {!dashboard?.technicians.some(tech => tech.status === 'Active') && <p className="lpd-choice-empty">No active technicians available. Add or activate a technician in Team to assign them here.</p>}
                  {dashboard?.technicians.filter((tech) => tech.status === 'Active').map((tech) => (
                    <label key={tech.id} className="lpd-choice">
                      <input type="checkbox" checked={facilityDraft.technicianIds.includes(tech.id)} onChange={(event) => setFacilityDraft((prev) => ({ ...prev, technicianIds: event.target.checked ? [...prev.technicianIds, tech.id] : prev.technicianIds.filter((id) => id !== tech.id) }))} /><span>{tech.name}</span>
                    </label>
                  ))}
                </div>
              </div> : <p className="lpd-team-gate">Technicians can be assigned after Ava approves this laboratory.</p>}
              <div className="lpd-capability-options">
              <label className="lpd-capability-option"><input type="checkbox" checked={facilityDraft.homeCollection} onChange={(event) => setFacilityDraft((prev) => ({ ...prev, homeCollection: event.target.checked }))} /> Supports home sample collection</label>
              <label className="lpd-capability-option"><input type="checkbox" checked={facilityDraft.physicalPickup} onChange={(event) => setFacilityDraft((prev) => ({ ...prev, physicalPickup: event.target.checked }))} /> Supports physical result pickup</label>
              </div>
              {facilityDraft.physicalPickup && <div className="form-group"><label htmlFor="field-labdashboardpage-716-43228">Pickup instructions <span aria-hidden="true">*</span></label><textarea id="field-labdashboardpage-716-43228" required rows={2} value={facilityDraft.pickupInstructions} onChange={(event) => setFacilityDraft((prev) => ({ ...prev, pickupInstructions: event.target.value }))} />{fieldErrors.pickup_instructions && <p className="pr-field__err">{fieldErrors.pickup_instructions}</p>}</div>}
              <div className="modal__actions">
                <button className="btn btn--ghost" type="button" onClick={() => { if (!submitting) { setShowAddFacility(false); setEditingFacilityId(null) } }}>Cancel</button>
                <button className="btn btn--primary" type="submit" disabled={submitting}>{submitting ? 'Submitting…' : editingFacilityId ? 'Save laboratory changes' : 'Submit for verification'}</button>
              </div>
            </form>
          </Dialog>
        </div>
      )}
    </ProfessionalPortalShell>
  )
}

export default LabDashboardPage
