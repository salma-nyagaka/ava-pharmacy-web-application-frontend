import type { AxiosResponse } from 'axios'
import { apiClient } from '../lib/apiClient'
import {
  PrescriptionAuditEntry,
  PrescriptionRecord,
  createUploadedPrescription,
  loadPrescriptionRecords,
  savePrescriptionRecords,
} from '../data/prescriptions'
import { appendBotPayload } from './botProtectionService'
import { cartService } from './cartService'

type UploadPayload = {
  patient: string
  doctor: string
  notes?: string
  files: File[]
  botChallengeToken?: string
  requestedItems?: PrescriptionUploadItem[]
}

export type PrescriptionUploadItem = {
  name: string
  productId: number
  variantId: number
  selectedInventoryId?: number | null
  quantity?: number
}

type ApiPrescriptionFile = {
  id?: number
  file: string
  filename: string
}

type ApiPrescriptionItem = {
  id: number
  name: string
  product_id?: number | null
  product_name?: string
  product_slug?: string
  product_image?: string | null
  selected_branch?: string
  selected_inventory_id?: number | null
  variant_id?: number | null
  variant_name?: string
  variant_sku?: string
  dose: string
  frequency: string
  administration_route?: string
  instructions?: string
  is_refill?: boolean
  refill_interval?: number | null
  refill_unit?: 'days' | 'months'
  next_refill_at?: string | null
  duration?: string
  quantity: number
  quantity_measurement?: string
  is_paid_for?: boolean
}

type ApiPrescriptionAudit = {
  action: string
  timestamp: string
}

type ApiClarificationMessage = {
  id: number
  sender?: number | null
  sender_role: 'patient' | 'pharmacist' | 'admin' | 'system'
  sender_name?: string
  sender_display?: string
  message: string
  created_at: string
  attachments?: ApiPrescriptionFile[]
}

type ApiPrescription = {
  id: number
  reference: string
  patient_name: string
  patient_name_display?: string
  pharmacist_name?: string
  source?: 'upload' | 'e_prescription'
  clinician_type?: 'doctor' | 'pediatrician' | ''
  clinician_prescription?: number | null
  status: string
  dispatch_status: string
  submitted_at: string
  doctor_name: string
  files: ApiPrescriptionFile[]
  items: ApiPrescriptionItem[]
  notes: string
  pharmacist_notes?: string
  clarification_message?: string
  clarification_messages?: ApiClarificationMessage[]
  audit_logs: ApiPrescriptionAudit[]
}


function expandMedicationLocations(variants: PharmacistCatalogVariant[]): PharmacistCatalogVariant[] {
  return variants.flatMap<PharmacistCatalogVariant>((variant) => variant.locations?.length
    ? variant.locations.map((location) => ({
        ...variant,
        selected_inventory_id: location.inventory_id,
        branch_names: [location.branch_name],
        available_quantity: location.available_quantity,
      }))
    : [{ ...variant, can_prescribe: false, can_select: false }])
}

export interface PharmacistCatalogVariant {
  id: number
  product_id: number
  product_name: string
  variant_name: string
  display_name: string
  selected_branch?: string
  selected_inventory_id?: number | null
  locations?: Array<{ inventory_id: number; branch_name: string; available_quantity: number; batch_number: string }>
  branch_names?: string[]
  brand_name: string
  sku: string
  price: string
  requires_prescription: boolean
  inventory_status: string
  available_quantity: number
  can_select: boolean
  unavailable_reason?: string
}

const STATUS_FROM_API: Record<string, PrescriptionRecord['status']> = {
  pending: 'Pending',
  approved: 'Approved',
  clarification: 'Clarification',
  rejected: 'Rejected',
}

const STATUS_TO_API: Record<PrescriptionRecord['status'], string> = {
  Pending: 'pending',
  Approved: 'approved',
  Clarification: 'clarification',
  Rejected: 'rejected',
}

const DISPATCH_FROM_API: Record<string, PrescriptionRecord['dispatchStatus']> = {
  not_started: 'Not started',
  queued: 'Queued',
  packed: 'Packed',
  dispatched: 'Dispatched',
  delivered: 'Delivered',
}

const DISPATCH_TO_API: Record<PrescriptionRecord['dispatchStatus'], string> = {
  'Not started': 'not_started',
  Queued: 'queued',
  Packed: 'packed',
  Dispatched: 'dispatched',
  Delivered: 'delivered',
}

function shouldUseLocalFallback(error: unknown): boolean {
  const status = (error as { response?: { status?: number } })?.response?.status
  return status == null || status === 404 || status === 405 || status >= 500
}

function isAuthenticated() {
  return !!localStorage.getItem('ava_access_token')
}

function currentUserRole() {
  try {
    const raw = localStorage.getItem('ava_user')
    if (!raw) return ''
    const parsed = JSON.parse(raw) as { role?: string }
    return parsed.role ?? ''
  } catch {
    return ''
  }
}

function currentUserName() {
  try {
    const raw = localStorage.getItem('ava_user')
    if (!raw) return ''
    const parsed = JSON.parse(raw) as { name?: string }
    return (parsed.name ?? '').trim().toLowerCase()
  } catch {
    return ''
  }
}

type PrescriptionListScope = 'role' | 'patient'

function listEndpoint(scope: PrescriptionListScope = 'role') {
  if (scope === 'patient') return '/prescriptions/'
  const role = currentUserRole()
  if (role === 'pharmacist') return '/pharmacist/prescriptions/'
  return role === 'admin'
    ? '/admin/prescriptions/'
    : '/prescriptions/'
}

function formatSubmittedDate(value?: string | null): string {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleDateString('en-CA', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })
}

function mapPrescription(record: ApiPrescription): PrescriptionRecord {
  return {
    backendId: record.id,
    id: record.reference,
    patient: record.patient_name_display || record.patient_name,
    pharmacist: record.pharmacist_name || 'Unassigned',
    source: record.source || 'upload',
    clinicianType: record.clinician_type || '',
    clinicianPrescriptionId: record.clinician_prescription ?? null,
    status: STATUS_FROM_API[record.status] ?? 'Pending',
    dispatchStatus: DISPATCH_FROM_API[record.dispatch_status] ?? 'Not started',
    submitted: formatSubmittedDate(record.submitted_at),
    submittedAt: record.submitted_at || '',
    doctor: record.doctor_name || 'Doctor not specified',
    files: (record.files || []).map((file) => file.file || file.filename).filter(Boolean),
    items: (record.items || []).map((item) => ({
      backendId: item.id,
      name: item.name,
      productId: item.product_id ?? null,
      productName: item.product_name || '',
      productSlug: item.product_slug || '',
      productImage: item.product_image || null,
      variantId: item.variant_id ?? null,
      selectedInventoryId: item.selected_inventory_id ?? null,
      selectedBranch: item.selected_branch,
      variantName: item.variant_name || '',
      variantSku: item.variant_sku || '',
      dose: item.dose || '-',
      frequency: item.frequency || '-',
      administrationRoute: item.administration_route || '', instructions: item.instructions || '', isRefill: item.is_refill, refillInterval: item.refill_interval, refillUnit: item.refill_unit, nextRefillAt: item.next_refill_at,
      duration: item.duration || '',
      qty: item.quantity ?? 0,
      quantityMeasurement: item.quantity_measurement || 'unit(s)',
      isPaidFor: item.is_paid_for ?? false,
    })),
    notes: record.notes || '',
    pharmacistNotes: record.pharmacist_notes || '',
    clarificationMessage: record.clarification_message || '',
    clarificationMessages: (record.clarification_messages || []).map((entry) => ({
      id: entry.id,
      senderId: entry.sender,
      senderRole: entry.sender_role,
      senderName: entry.sender_name || '',
      senderDisplay: entry.sender_display || entry.sender_name || 'Care team',
      message: entry.message,
      createdAt: entry.created_at,
      attachments: (entry.attachments || []).filter((file) => file.file).map((file) => ({ id: file.id, url: file.file, name: file.filename })),
    })),
    audit: (record.audit_logs || []).map((entry) => ({
      time: entry.timestamp,
      action: entry.action,
    })),
  }
}

async function listPrescriptions(scope: PrescriptionListScope = 'role'): Promise<PrescriptionRecord[]> {
  if (!isAuthenticated()) return []
  try {
    const records: PrescriptionRecord[] = []
    let next: string | null = listEndpoint(scope)
    while (next) {
      const res: AxiosResponse = await apiClient.get(next)
      const payload = res.data?.data ?? res.data ?? []
      const items = Array.isArray(payload) ? payload : Array.isArray(payload?.results) ? payload.results : []
      records.push(...items.map(mapPrescription))
      next = res.data?.meta?.next ?? res.data?.next ?? null
    }
    return records
  } catch (error) {
    if (!shouldUseLocalFallback(error)) throw error
    const fallbackRecords = loadPrescriptionRecords()
    if (scope !== 'patient') return fallbackRecords
    const accountName = currentUserName()
    if (!accountName) return []
    return fallbackRecords.filter((record) => record.patient.trim().toLowerCase() === accountName)
  }
}

async function resolvePrescription(reference: string): Promise<PrescriptionRecord> {
  const records = await listPrescriptions()
  const match = records.find((item) => item.id === reference)
  if (!match) {
    throw new Error('Prescription not found.')
  }
  return match
}

export const prescriptionService = {
  list: async (options: { scope?: PrescriptionListScope } = {}) => {
    const data = await listPrescriptions(options.scope ?? 'role')
    return { data }
  },
  saveAll: async (records: PrescriptionRecord[]) => {
    savePrescriptionRecords(records)
    return { data: records }
  },
  upload: async (payload: UploadPayload) => {
    const formData = new FormData()
    formData.append('patient_name', payload.patient)
    formData.append('doctor_name', payload.doctor || '')
    formData.append('notes', payload.notes || '')
    if (payload.requestedItems?.length) {
      formData.append('items_json', JSON.stringify(payload.requestedItems.map((item) => ({
        name: item.name,
        product_id: item.productId,
        variant_id: item.variantId,
        selected_inventory_id: item.selectedInventoryId ?? null,
        dose: '',
        frequency: '',
        quantity: item.quantity ?? 1,
      }))))
    }
    payload.files.forEach((file) => formData.append('files', file))
    appendBotPayload(formData, '', payload.botChallengeToken ?? '')
    try {
      const response = await apiClient.post('/prescriptions/upload/', formData)
      const created = mapPrescription(response.data?.data ?? response.data)
      return { data: [created] }
    } catch (error) {
      if (!shouldUseLocalFallback(error)) throw error
      const records = loadPrescriptionRecords()
      const nextRecords = createUploadedPrescription(records, {
        patient: payload.patient,
        doctor: payload.doctor,
        notes: payload.notes,
        files: payload.files.map((file) => file.name),
      })
      if (payload.requestedItems?.length) {
        nextRecords[0].items = payload.requestedItems.map((item) => ({
          name: item.name,
          productId: item.productId,
          variantId: item.variantId,
          selectedInventoryId: item.selectedInventoryId,
          dose: '',
          frequency: '',
          qty: item.quantity ?? 1,
        }))
      }
      savePrescriptionRecords(nextRecords)
      return { data: nextRecords }
    }
  },
  update: async (prescriptionId: string, updates: Partial<PrescriptionRecord>, auditAction?: string) => {
    const prescription = await resolvePrescription(prescriptionId)
    const body: Record<string, unknown> = {}
    if (updates.status) body.status = STATUS_TO_API[updates.status]
    if (updates.dispatchStatus) body.dispatch_status = DISPATCH_TO_API[updates.dispatchStatus]
    if (typeof updates.notes === 'string') body.pharmacist_notes = updates.notes
    if (updates.items) {
      body.items = updates.items.map((item) => ({
        name: item.name,
        product_id: item.productId ?? null,
        variant_id: item.variantId ?? null,
        dose: item.dose,
        frequency: item.frequency,
        administration_route: item.administrationRoute || '', instructions: item.instructions || '', is_refill: !!item.isRefill, refill_interval: item.refillInterval, refill_unit: item.refillUnit || 'days',
        duration: item.duration || '',
        quantity: item.qty,
        quantity_measurement: item.quantityMeasurement || 'unit(s)',
      }))
    }

    try {
      if (!prescription.backendId) {
        throw new Error('LOCAL_FALLBACK')
      }
      if (Object.keys(body).length) {
        await apiClient.patch(`/prescriptions/${prescription.backendId}/update/`, body)
      }
      if (auditAction) {
        await apiClient.post(`/prescriptions/${prescription.backendId}/audit/`, { action: auditAction })
      }
    } catch (error) {
      if (!shouldUseLocalFallback(error)) throw error

      const now = new Date().toLocaleString()
      const nextRecords = loadPrescriptionRecords().map((item) =>
        item.id === prescriptionId
          ? {
            ...item,
            ...updates,
            audit: auditAction
              ? [{ time: now, action: auditAction }, ...(item.audit ?? [])]
              : item.audit,
          }
          : item
      )
      savePrescriptionRecords(nextRecords)
    }

    return prescriptionService.list()
  },
  appendAudit: async (prescriptionId: string, entry: PrescriptionAuditEntry | string) => {
    const action = typeof entry === 'string' ? entry : entry.action
    const prescription = await resolvePrescription(prescriptionId)
    try {
      if (!prescription.backendId) {
        throw new Error('LOCAL_FALLBACK')
      }
      await apiClient.post(`/prescriptions/${prescription.backendId}/audit/`, { action })
    } catch (error) {
      if (!shouldUseLocalFallback(error)) throw error

      const now = new Date().toLocaleString()
      const nextRecords = loadPrescriptionRecords().map((item) =>
        item.id === prescriptionId
          ? {
            ...item,
            audit: [{ time: now, action }, ...(item.audit ?? [])],
          }
          : item
      )
      savePrescriptionRecords(nextRecords)
    }
    return prescriptionService.list()
  },
  editPending: async (backendId: number, payload: { patient: string; doctor: string; notes: string; files: File[] }) => {
    const formData = new FormData()
    formData.append('patient_name', payload.patient.trim())
    formData.append('doctor_name', payload.doctor.trim())
    formData.append('notes', payload.notes.trim())
    payload.files.forEach((file) => formData.append('files', file))
    const response = await apiClient.patch(`/prescriptions/${backendId}/edit/`, formData)
    return { data: mapPrescription(response.data?.data ?? response.data) }
  },
  resubmit: async (backendId: number, files: File[], message = '') => {
    const formData = new FormData()
    files.forEach((file) => formData.append('files', file))
    if (message.trim()) formData.append('notes', message.trim())
    await apiClient.patch(`/prescriptions/${backendId}/resubmit/`, formData)
    return prescriptionService.list()
  },
  replyToClarification: async (backendId: number, message: string) => {
    await apiClient.post(`/prescriptions/${backendId}/clarification-replies/`, { message })
    return prescriptionService.list()
  },
  adminClarification: async (backendId: number, message: string) => {
    const response = await apiClient.patch(`/prescriptions/${backendId}/update/`, {
      status: 'clarification', dispatch_status: 'not_started', pharmacist_notes: message.trim(),
    })
    return { data: mapPrescription(response.data?.data ?? response.data) }
  },
  pharmacistAssign: async (backendId: number) => {
    await apiClient.post(`/pharmacist/prescriptions/${backendId}/assign/`)
    return prescriptionService.list()
  },
  pharmacistReview: async (backendId: number, payload: {
    action: 'approve' | 'reject' | 'request_clarification'
    doctor_name?: string; prescriber_registration?: string; prescriber_verification_reference?: string; prescribed_on?: string; valid_until?: string; authenticity_method?: string; authenticity_evidence?: string
    notes?: string
    items?: Array<{
      name: string
      product_id?: number | null
      selected_branch?: string
  selected_inventory_id?: number | null
  variant_id?: number | null
      dose?: string
      frequency?: string
      administration_route?: string
      instructions?: string
      is_refill?: boolean
      refill_interval?: number | null
      refill_unit?: 'days' | 'months'
      duration?: string
      quantity: number
      quantity_measurement?: string
    }>
  }) => {
    await apiClient.post(`/pharmacist/prescriptions/${backendId}/review/`, payload)
    return prescriptionService.list()
  },
  searchCatalogVariants: async (query: string, limit = 500): Promise<PharmacistCatalogVariant[]> => {
    const res = await apiClient.get('/pharmacist/catalog/variants/', { params: { q: query, limit } })
    const payload = res.data?.data ?? res.data ?? {}
    return expandMedicationLocations(Array.isArray(payload?.results) ? payload.results : [])
  },
  addApprovedItemToCart: async (prescriptionId: string, itemId: number, quantity?: number) => {
    const prescription = await resolvePrescription(prescriptionId)
    const payload = quantity ? { quantity } : {}
    try {
      if (!prescription.backendId) {
        throw new Error('LOCAL_FALLBACK')
      }
      const res = await apiClient.post(`/prescriptions/${prescription.backendId}/items/${itemId}/add-to-cart/`, payload)
      window.dispatchEvent(new Event('ava-cart-updated'))
      return res.data?.data ?? res.data
    } catch (error) {
      if (!shouldUseLocalFallback(error)) throw error

      const item = prescription.items.find((entry) => entry.backendId === itemId || entry.productId === itemId)
      if (!item?.productId) {
        throw new Error('This approved item is not mapped to a product yet.')
      }

      return cartService.add({
        id: item.productId,
        name: item.productName || item.name,
        brand: 'Prescription',
        price: 0,
        image: item.productImage || '',
        stockSource: 'branch',
        prescriptionId,
      }, quantity ?? Math.max(item.qty, 1))
    }
  },
}
