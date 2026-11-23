import { useState } from 'react'
import '../../styles/admin/CreateLaboratoryTest.css'
import type { FormEvent } from 'react'
import Dialog from '../../components/Dialog/Dialog'
import { adminLabPartnerService, type AdminLaboratoryFacilityApi } from '../../services/adminLabPartnerService'

type Props = { createTest?: typeof adminLabPartnerService.createFacilityTest; immediateBooking?: boolean; facility: AdminLaboratoryFacilityApi; onClose: () => void; onSaved: (facility: AdminLaboratoryFacilityApi) => void }
export default function CreateLaboratoryTest({ facility, onClose, onSaved, createTest = adminLabPartnerService.createFacilityTest, immediateBooking = false }: Props) {
  const [draft, setDraft] = useState({ name: '', category: 'blood', price: '', turnaround: '', sample_type: '', description: '' })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const save = async (event: FormEvent) => {
    event.preventDefault()
    if (saving || !facility.id) return
    const price = Number(draft.price)
    if (!Number.isFinite(price) || price <= 0) { setError('Enter a price greater than zero.'); return }
    setSaving(true); setError('')
    try {
      const updated = await createTest(facility.id, { ...draft, name: draft.name.trim(), turnaround: draft.turnaround.trim(), sample_type: draft.sample_type.trim(), price })
      onSaved(updated)
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Could not create the laboratory test. Please try again.') }
    finally { setSaving(false) }
  }
  return <div className="modal-overlay" onClick={() => { if (!saving) onClose() }}><Dialog className="modal create-lab-test-dialog" busy={saving} onClose={onClose} onClick={event => event.stopPropagation()}>
    <div className="modal__header"><h2>Create laboratory test</h2><button className="modal__close" type="button" disabled={saving} aria-label="Close create test" onClick={onClose}>×</button></div>
    <form className="modal__content" onSubmit={save}><p className="lp-subtitle">This test will be added to <strong>{facility.name}</strong>. Its price and turnaround apply to this laboratory.{immediateBooking && ' Customers can book it immediately after creation.'}</p>
      <fieldset disabled={saving} className="lp-test-form"><div className="form-group"><label htmlFor="lab-test-name">Test name</label><input id="lab-test-name" required maxLength={200} value={draft.name} onChange={e => setDraft({ ...draft, name: e.target.value })} /></div>
      <div className="form-group"><label htmlFor="lab-test-category">Category</label><select id="lab-test-category" value={draft.category} onChange={e => setDraft({ ...draft, category: e.target.value })}>{['blood', 'cardiac', 'infectious', 'wellness', 'metabolic'].map(category => <option key={category} value={category}>{category[0].toUpperCase() + category.slice(1)}</option>)}</select></div>
      <div className="form-group"><label htmlFor="lab-test-price">Price at this laboratory (KSh)</label><input id="lab-test-price" required type="number" min="0.01" step="0.01" value={draft.price} onChange={e => setDraft({ ...draft, price: e.target.value })} /></div>
      <div className="form-group"><label htmlFor="lab-test-turnaround">Turnaround time</label><input id="lab-test-turnaround" required maxLength={100} placeholder="e.g. 24 hours" value={draft.turnaround} onChange={e => setDraft({ ...draft, turnaround: e.target.value })} /></div>
      <div className="form-group"><label htmlFor="lab-test-sample">Sample type</label><input id="lab-test-sample" required maxLength={100} placeholder="e.g. Blood" value={draft.sample_type} onChange={e => setDraft({ ...draft, sample_type: e.target.value })} /></div>
      <div className="form-group"><label htmlFor="lab-test-description">Description (optional)</label><textarea id="lab-test-description" value={draft.description} onChange={e => setDraft({ ...draft, description: e.target.value })} /></div></fieldset>
      {error && <p className="cm-inline-error" role="alert">{error}</p>}
      <div className="modal__actions"><button className="btn btn--ghost" type="button" disabled={saving} onClick={onClose}>Cancel</button><button className="btn btn--primary" disabled={saving || !draft.name.trim() || !draft.turnaround.trim() || !draft.sample_type.trim()} type="submit">{saving ? 'Creating…' : 'Create test for this lab'}</button></div>
    </form>
  </Dialog></div>
}
