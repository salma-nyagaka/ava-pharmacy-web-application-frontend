import CreateLaboratoryTest from '../Admin/CreateLaboratoryTest'
import { labPartnerDashboardService, mapPartnerFacility } from '../../services/labPartnerDashboardService'
import { useState } from 'react'
import type { LabPartnerFacility, LabPartnerTechnician } from '../../services/labPartnerDashboardService'
import { adminLabPartnerService } from '../../services/adminLabPartnerService'
import { formatStatus } from '../../utils/formatStatus'

type Props = { onAddTechnician: () => void; initialTab?: 'tests' | 'team' | 'documents'; onFacilitySaved: (facility: LabPartnerFacility) => void; facility: LabPartnerFacility; technicians: LabPartnerTechnician[]; readOnly: boolean; onEdit: () => void; onClose: () => void }
export default function LaboratoryWorkspace({ facility, technicians, readOnly, onEdit, onClose, onFacilitySaved, onAddTechnician, initialTab = 'tests' }: Props) {
  const [teamMemberId, setTeamMemberId] = useState('')
  const [savingTeam, setSavingTeam] = useState(false)
  const [creatingTest, setCreatingTest] = useState(false)
  const [tab, setTab] = useState<'tests' | 'team' | 'documents'>(initialTab)
  const [downloading, setDownloading] = useState<number | null>(null)
  const [error, setError] = useState('')
  const approved = facility.status === 'verified' && facility.isActive
  const assigned = technicians.filter(tech => facility.technicianIds.includes(tech.id))
  const availableTeam = technicians.filter(tech => tech.status === 'Active' && !facility.technicianIds.includes(tech.id))
  const assignTeamMember = async () => {
    if (!teamMemberId || savingTeam) return
    setSavingTeam(true); setError('')
    try {
      const updated = await labPartnerDashboardService.updateFacility(facility.id, {technician_ids:[...facility.technicianIds, Number(teamMemberId)]})
      onFacilitySaved(mapPartnerFacility(updated)); setTeamMemberId('')
    } catch { setError('Could not assign the technician to this laboratory. Please try again.') }
    finally { setSavingTeam(false) }
  }
  const download = async (document: LabPartnerFacility['documents'][number]) => {
    if (!document.downloadUrl || downloading !== null) return
    setDownloading(document.id); setError('')
    try { await adminLabPartnerService.downloadDocument(document.downloadUrl, document.name) }
    catch { setError('Could not download this document. Please try again.') }
    finally { setDownloading(null) }
  }
  return <section className="lpd-lab-workspace" aria-label={`${facility.name} workspace`}>
    <header className="lpd-workspace-header"><div><span className="lpd-eyebrow">Laboratory workspace · {facility.reference}</span><h2>{facility.name}</h2><p>{facility.county} · {facility.address}</p></div><div className="lpd-header-actions">{!readOnly && <button type="button" className="btn btn--primary btn--sm" onClick={onEdit}>{approved ? 'Manage tests & team' : 'Update application'}</button>}<button type="button" className="btn btn--outline btn--sm" onClick={onClose}>Close workspace</button></div></header>
    {!approved && <p className="lpd-team-gate">{facility.statusNote || 'AVA must verify this laboratory before tests and technicians can be configured.'}</p>}
    <div className="lpd-workspace-tabs" aria-label="Laboratory workspace sections">{(['tests', 'team', 'documents'] as const).map(item => <button type="button" key={item} aria-pressed={tab === item} onClick={() => setTab(item)}>{item === 'tests' ? `Lab tests (${facility.offerings.length})` : item === 'team' ? `Assigned team (${assigned.length})` : `Documents (${facility.documents.length})`}</button>)}</div>
    {error && <p role="alert" className="cm-inline-error">{error}</p>}
    {tab === 'tests' && approved && !readOnly && <div className="lpd-header-actions" style={{padding:'1rem 1.25rem'}}><p>Tests you create here are immediately available for customers to book.</p><button type="button" className="btn btn--primary btn--sm" onClick={() => setCreatingTest(true)}>Create test</button></div>}
    {creatingTest && <CreateLaboratoryTest immediateBooking facility={{id:facility.id, name:facility.name}} createTest={labPartnerDashboardService.createFacilityTest} onClose={() => setCreatingTest(false)} onSaved={updated => { onFacilitySaved(mapPartnerFacility(updated)); setCreatingTest(false) }} />}
    {tab === 'tests' && <div className="cm-table-wrap"><table className="cm-table"><thead><tr><th>Test</th><th>Price at this lab</th><th>Turnaround</th></tr></thead><tbody>{facility.offerings.map(test => <tr key={test.testId}><td><strong>{test.testName}</strong></td><td>KSh {test.price.toLocaleString('en-KE', {minimumFractionDigits:2})}</td><td>{test.turnaround}</td></tr>)}{!facility.offerings.length && <tr><td colSpan={3} className="cm-empty-state">{approved ? 'No tests added. Choose Create test to publish your first bookable test.' : 'The test catalogue opens after approval.'}</td></tr>}</tbody></table></div>}
    {tab === 'team' && approved && !readOnly && <div className="lpd-team-controls"><div><strong>Build this laboratory’s team</strong><p>Create a technician for this laboratory, or assign someone already in your partner team.</p></div><button type="button" className="btn btn--primary btn--sm" onClick={onAddTechnician} disabled={savingTeam}>Add technician</button>{availableTeam.length > 0 && <div className="lpd-header-actions"><select aria-label="Existing technician to assign" value={teamMemberId} disabled={savingTeam} onChange={event => setTeamMemberId(event.target.value)}><option value="">Choose an existing technician</option>{availableTeam.map(tech => <option key={tech.id} value={tech.id}>{tech.name} · {tech.specialty || tech.email}</option>)}</select><button type="button" className="btn btn--outline btn--sm" disabled={savingTeam || !teamMemberId} onClick={() => void assignTeamMember()}>{savingTeam ? 'Assigning…' : 'Assign to this laboratory'}</button></div>}</div>}
    {tab === 'team' && <div className="cm-table-wrap"><table className="cm-table"><thead><tr><th>Technician</th><th>Contact</th><th>Status</th><th>Login setup</th></tr></thead><tbody>{assigned.map(tech => <tr key={tech.id}><td>{tech.name}</td><td>{tech.email}</td><td>{formatStatus(tech.status)}</td><td>{tech.status === 'Active' ? 'Activated' : tech.accountProvisioned ? 'Awaiting activation' : 'Not set up'}</td></tr>)}{!assigned.length && <tr><td colSpan={4} className="cm-empty-state">No technicians assigned yet. Use Add technician above or choose an existing team member.</td></tr>}</tbody></table></div>}
    {tab === 'documents' && <div className="lpd-document-list">{facility.documents.map(document => <div key={document.id}><span><strong>{document.name}</strong><small>{formatStatus(document.status)}</small></span><button type="button" className="btn btn--outline btn--sm" disabled={!document.downloadUrl || downloading !== null} onClick={() => void download(document)}>{downloading === document.id ? 'Downloading…' : 'Download'}</button></div>)}{!facility.documents.length && <p>No facility documents uploaded. Update the application to attach its licence.</p>}</div>}
  </section>
}
