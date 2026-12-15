import React, { useState } from 'react'
import { createRoot } from 'react-dom/client'
import PrescriptionClarificationChat from '../src/components/PrescriptionClarificationChat'
import type { PrescriptionRecord } from '../src/data/prescriptions'
import '../src/styles/index.css'
import '../src/styles/components/ChatMessageAlignment.css'
import '../src/styles/admin/PrescriptionManagement.css'
import '../src/styles/portals/PharmacistDashboardPage.css'
import '../src/styles/pages/PrescriptionHistoryPage.css'

const initial: PrescriptionRecord = {
  id: 'RX-PREVIEW', patient: 'Example customer', pharmacist: 'Pharmacy team', doctor: 'Example doctor',
  submitted: '2026-11-30', status: 'Clarification', dispatchStatus: 'Not started', files: [], items: [],
  notes: '', clarificationMessage: '', audit: [],
  clarificationMessages: [
    { id: 1, senderId: 1, senderRole: 'pharmacist', senderDisplay: 'Pharmacy team', senderName: 'Pharmacy team', message: 'Could you please upload the second page of your prescription?', createdAt: '2026-11-30T07:40:00Z' },
    { id: 2, senderId: 2, senderRole: 'patient', senderDisplay: 'Example customer', senderName: 'Example customer', message: 'Yes, I have the second page. I will attach it here.', createdAt: '2026-11-30T07:41:00Z' },
    { id: 4, senderId: 3, senderRole: 'admin', senderDisplay: 'Another team member', senderName: 'Another team member', message: 'I can help review the updated document too.', createdAt: '2026-11-30T07:43:00Z' },
    { id: 3, senderId: 1, senderRole: 'pharmacist', senderDisplay: 'Pharmacy team', senderName: 'Pharmacy team', message: 'Thank you. Please make sure the date and signature are visible.', createdAt: '2026-11-30T07:42:00Z' },
  ],
}
function Preview() {
  const [rx, setRx] = useState(initial)
  const [staff, setStaff] = useState('')
  const [patient, setPatient] = useState('')
  const [open, setOpen] = useState(false)
  const send = async (viewer: 'patient' | 'staff', text: string, files: File[] = []) => {
    setRx(current => ({ ...current, status: viewer === 'patient' ? 'Pending' : 'Clarification', clarificationMessages: [...current.clarificationMessages, { id: current.clarificationMessages.length + 1, senderId: viewer === 'patient' ? 2 : 1, senderRole: viewer === 'patient' ? 'patient' : 'pharmacist', senderDisplay: viewer === 'patient' ? 'Example customer' : 'Pharmacy team', senderName: '', message: text || 'Shared a file.', createdAt: new Date().toISOString(), attachments: files.map((file, index) => ({ id: index + 1, url: URL.createObjectURL(file), name: file.name })) }] }))
  }
  return <main style={{ maxWidth: 1050, margin: '0 auto', padding: '28px 20px', fontFamily: 'Inter, sans-serif' }}>
    <p style={{ fontSize: 12, color: '#64748b', marginBottom: 18 }}>Local preview · Synthetic conversation · No API calls or business records</p>
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 300px), 1fr))', alignItems: 'start', gap: 28 }}>
      <section className="rx-page"><h2 style={{ fontSize: 16, marginBottom: 12 }}>Customer view</h2><PrescriptionClarificationChat prescription={rx} viewer="patient" currentUser={{id: 2, name: 'Example customer'}} value={patient} onChange={setPatient} onSend={(text, files) => send('patient', text, files)} /></section>
      <section style={{ maxWidth: 340 }}><h2 style={{ fontSize: 16, marginBottom: 12 }}>Pharmacist / admin view</h2><button onClick={() => setOpen(true)} className="px-decision-btn px-decision-btn--clarify" type="button" style={{ marginBottom: 12 }}>Clarify</button>{open && <PrescriptionClarificationChat prescription={rx} viewer="staff" currentUser={{id: 1, name: 'Pharmacy team'}} value={staff} onChange={setStaff} onSend={text => send('staff', text)} focusComposer />}</section>
    </div>
  </main>
}
createRoot(document.getElementById('root')!).render(<React.StrictMode><Preview /></React.StrictMode>)
