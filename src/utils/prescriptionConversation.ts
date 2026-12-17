import type { PrescriptionClarificationMessage, PrescriptionRecord } from '../data/prescriptions'

export function buildClarificationThread(rx: PrescriptionRecord): PrescriptionClarificationMessage[] {
  const messages = [...rx.clarificationMessages]
  if (!messages.some((entry) => entry.senderRole !== 'patient')) {
    const audit = rx.audit.find((entry) => entry.action.toLowerCase().includes('clarification requested'))
    const [, sender = '', message = ''] = audit?.action.match(/^Clarification requested by ([^:]+):?\s*(.*)$/i) || []
    const text = message || rx.clarificationMessage || audit?.action
    if (text) messages.unshift({
      id: -1,
      senderRole: 'pharmacist',
      senderName: sender || rx.pharmacist,
      senderDisplay: sender || rx.pharmacist || 'Pharmacy team',
      message: text,
      createdAt: audit?.time || rx.submittedAt || rx.submitted,
    })
  }
  return messages.sort((left, right) => {
    const a = Date.parse(left.createdAt), b = Date.parse(right.createdAt)
    return Number.isFinite(a) && Number.isFinite(b) ? a - b : 0
  })
}
