import { apiFetch } from '../lib/apiFetch'
import { apiClient } from '../lib/apiClient'

const API_BASE_URL = String(apiClient.defaults.baseURL).replace(/\/$/, '')

export interface AdminLabDocumentApi {
  id?: number
  name?: string
  download_url?: string
  status?: string
  uploaded_at?: string
}

export interface AdminLabTechnicianApi {
  activation_status?: string
  account_active?: boolean
  id?: number
  user?: number | null
  user_name?: string
  user_email?: string
  user_phone?: string
  name?: string
  email?: string
  phone?: string
  partner?: number | null
  specialty?: string
  license_number?: string
  license_board?: string
  license_country?: string
  license_expiry?: string | null
  id_number?: string
  availability?: string
  years_experience?: number | null
  county?: string
  address?: string
  bio?: string
  references?: Array<Record<string, unknown>>
  document_checklist?: string[]
  payout_method?: string
  payout_account?: string
  background_consent?: boolean
  compliance_declaration?: boolean
  agreed_to_terms?: boolean
  status?: string
  status_note?: string
  rejection_note?: string
  submitted_at?: string | null
  created_at?: string
  updated_at?: string
  documents?: AdminLabDocumentApi[]
}

export interface AdminLabPartnerApi {
  id?: number
  reference?: string
  user?: number | null
  user_email?: string
  name?: string
  email?: string
  phone?: string
  location?: string
  contact_name?: string
  accreditation?: string
  license_number?: string
  license_expiry?: string | null
  id_number?: string
  county?: string
  address?: string
  years_in_operation?: number | null
  references?: Array<Record<string, unknown>>
  document_checklist?: string[]
  payout_method?: string
  payout_account?: string
  background_consent?: boolean
  compliance_declaration?: boolean
  agreed_to_terms?: boolean
  status?: string
  status_note?: string
  rejection_note?: string
  notes?: string
  submitted_at?: string
  created_at?: string
  updated_at?: string
  verified_at?: string | null
  documents?: AdminLabDocumentApi[]
  technicians?: AdminLabTechnicianApi[]
}

export interface AdminLaboratoryFacilityApi {
  id?: number
  reference?: string
  partner?: number
  partner_name?: string
  name?: string
  email?: string
  phone?: string
  county?: string
  address?: string
  accreditation?: string
  license_number?: string
  license_expiry?: string | null
  supported_counties?: string[]
  home_collection_enabled?: boolean
  physical_result_pickup_enabled?: boolean
  pickup_instructions?: string
  status?: 'pending' | 'verified' | 'suspended'
  status_note?: string
  is_active?: boolean
  submitted_at?: string | null
  updated_at?: string
  technicians?: AdminLabTechnicianApi[]
  offerings?: Array<{
    id?: number
    test?: number
    test_name?: string
    price?: string | number
    turnaround?: string
    home_collection_available?: boolean
    is_active?: boolean
  }>
  documents?: Array<{ id?: number; name?: string; file?: string; status?: string; download_url?: string; uploaded_at?: string }>
}

export interface AdminLaboratoryFacilityUpdatePayload {
  test_ids?: number[]
  test_offerings?: Array<{
    test: number
    price: string | number
    turnaround: string
    home_collection_available: boolean
  }>
}

export interface AdminLabApprovalQueueApi {
  partner_applications: AdminLabPartnerApi[]
  laboratory_applications: AdminLaboratoryFacilityApi[]
  counts: { partners: number; laboratories: number }
}

export type LabPartnerAction = 'verify' | 'request_docs' | 'reject' | 'suspend'
export type LabTechnicianAction = 'approve' | 'request_docs' | 'reject'

export interface AdminLabPartnerCreatePayload {
  name: string
  email: string
  phone: string
  location?: string
  contact_name?: string
  accreditation?: string
  license_number?: string
  payout_method?: 'mpesa' | 'bank_transfer'
  payout_account?: string
  notes?: string
  documents: File[]
}

export interface AdminLabPartnerUpdatePayload {
  payout_method?: 'mpesa' | 'bank_transfer'
  payout_account?: string
  notes?: string
}

export interface AdminLabTechnicianCreatePayload {
  name: string
  email: string
  phone?: string
  specialty?: string
  payout_method?: 'mpesa' | 'bank_transfer'
  payout_account?: string
}

export class AdminLabPartnerError extends Error {
  fieldErrors: Record<string, string>

  constructor(message: string, fieldErrors: Record<string, string> = {}) {
    super(message)
    this.name = 'AdminLabPartnerError'
    this.fieldErrors = fieldErrors
  }
}

const getAuthHeaders = (): Record<string, string> => {
  if (typeof window === 'undefined') return {}
  const token =
    window.localStorage.getItem('ava_access_token') ||
    window.localStorage.getItem('access_token') ||
    window.localStorage.getItem('token')
  return token ? { Authorization: `Bearer ${token}` } : {}
}

const extractFieldErrors = (payload: unknown) => {
  if (!payload || typeof payload !== 'object') return {}

  const asRecord = payload as Record<string, unknown>
  return Object.entries(asRecord).reduce<Record<string, string>>((acc, [key, value]) => {
    if (key === 'detail' || key === 'error' || key === 'message') return acc
    if (Array.isArray(value) && value.length > 0) {
      acc[key] = String(value[0])
    } else if (typeof value === 'string') {
      acc[key] = value
    }
    return acc
  }, {})
}

const extractMessage = (payload: unknown, fallback: string) => {
  if (!payload || typeof payload !== 'object') return fallback
  const asRecord = payload as Record<string, unknown>
  if (typeof asRecord.detail === 'string') return asRecord.detail
  if (typeof asRecord.message === 'string') return asRecord.message
  return fallback
}

const handleResponse = async <T,>(response: Response): Promise<T> => {
  const payload = await response.json().catch(() => null)
  if (response.ok) {
    if (payload && typeof payload === 'object' && 'success' in payload && 'data' in payload) {
      return (payload as { data: T }).data
    }
    return payload as T
  }
  throw new AdminLabPartnerError(
    extractMessage(payload, 'Request failed.'),
    extractFieldErrors(payload),
  )
}

const jsonHeaders = () => ({
  'Content-Type': 'application/json',
  ...getAuthHeaders(),
})

export const adminLabPartnerService = {
  async getApprovalQueue() {
    const response = await apiFetch(`${API_BASE_URL}/admin/lab/approval-queue/`, {
      headers: { ...getAuthHeaders() },
      cache: 'no-store',
    })
    return handleResponse<AdminLabApprovalQueueApi>(response)
  },

  async downloadDocument(url: string, filename: string) {
    const apiOrigin = new URL(API_BASE_URL, window.location.origin).origin
    const target = new URL(url, apiOrigin)
    if (target.origin !== apiOrigin) {
      throw new AdminLabPartnerError('The document URL is outside the trusted Ava API.')
    }
    // Keep bytes intact and use the shared client's authenticated token refresh.
    const response = await apiClient.get<Blob>(target.toString(), { responseType: 'blob' })
    const disposition = String(response.headers['content-disposition'] ?? '')
    const encoded = disposition.match(/filename\*=UTF-8''([^;]+)/i)?.[1]
    const supplied = disposition.match(/filename="([^"]+)"|filename=([^;]+)/i)
    let downloadName = supplied?.[1] || supplied?.[2]?.trim() || filename
    if (encoded) {
      try { downloadName = decodeURIComponent(encoded) } catch { /* Use the plain filename. */ }
    }
    if (!/\.[a-z0-9]{2,8}$/i.test(downloadName)) {
      const extensions: Record<string, string> = { 'application/pdf': '.pdf', 'image/png': '.png', 'image/jpeg': '.jpg' }
      downloadName += extensions[response.data.type] ?? ''
    }
    const objectUrl = URL.createObjectURL(response.data)
    const anchor = document.createElement('a')
    anchor.href = objectUrl
    anchor.download = downloadName.replace(/[\\/]/g, '_')
    document.body.appendChild(anchor)
    anchor.click()
    anchor.remove()
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000)
  },

  async downloadFacilityDocument(url: string, filename: string) {
    return adminLabPartnerService.downloadDocument(url, filename)
  },

  async createFacilityTest(id: number, payload: { name: string; category: string; price: number; turnaround: string; sample_type: string; description: string }) {
    const response = await apiFetch(`${API_BASE_URL}/admin/lab/facilities/${id}/tests/`, {
      method: 'POST', headers: jsonHeaders(), body: JSON.stringify(payload),
    })
    return handleResponse<AdminLaboratoryFacilityApi>(response)
  },

  async listFacilities() {
    const response = await apiFetch(`${API_BASE_URL}/admin/lab/facilities/`, {
      headers: { ...getAuthHeaders() },
      cache: 'no-store',
    })
    const payload = await handleResponse<AdminLaboratoryFacilityApi[] | { results?: AdminLaboratoryFacilityApi[] }>(response)
    if (Array.isArray(payload)) return payload
    if (payload && typeof payload === 'object' && Array.isArray(payload.results)) return payload.results
    return []
  },

  async actionFacility(id: number | string, payload: { action: 'verify' | 'request_changes' | 'suspend'; note?: string }) {
    const response = await apiFetch(`${API_BASE_URL}/admin/lab/facilities/${id}/action/`, {
      method: 'POST',
      headers: jsonHeaders(),
      body: JSON.stringify(payload),
    })
    return handleResponse<AdminLaboratoryFacilityApi>(response)
  },

  async updateFacility(id: number | string, payload: AdminLaboratoryFacilityUpdatePayload) {
    const response = await apiFetch(`${API_BASE_URL}/admin/lab/facilities/${id}/`, {
      method: 'PATCH',
      headers: jsonHeaders(),
      body: JSON.stringify(payload),
    })
    return handleResponse<AdminLaboratoryFacilityApi>(response)
  },

  async listPartners() {
    const response = await apiFetch(`${API_BASE_URL}/admin/lab/partners/`, {
      headers: { ...getAuthHeaders() },
      cache: 'no-store',
    })
    const payload = await handleResponse<AdminLabPartnerApi[] | { results?: AdminLabPartnerApi[] }>(response)
    if (Array.isArray(payload)) return payload
    if (payload && typeof payload === 'object' && Array.isArray(payload.results)) return payload.results
    return []
  },

  async createPartner(payload: AdminLabPartnerCreatePayload) {
    const formData = new FormData()
    formData.append('name', payload.name)
    formData.append('email', payload.email)
    formData.append('phone', payload.phone)
    if (payload.location) formData.append('location', payload.location)
    if (payload.contact_name) formData.append('contact_name', payload.contact_name)
    if (payload.accreditation) formData.append('accreditation', payload.accreditation)
    if (payload.license_number) formData.append('license_number', payload.license_number)
    if (payload.notes) formData.append('notes', payload.notes)
    payload.documents.forEach((document) => formData.append('documents', document))
    const response = await apiFetch(`${API_BASE_URL}/admin/lab/partners/`, {
      method: 'POST',
      headers: { ...getAuthHeaders() },
      body: formData,
    })
    return handleResponse<AdminLabPartnerApi>(response)
  },

  async updatePartner(id: number | string, payload: AdminLabPartnerUpdatePayload) {
    const response = await apiFetch(`${API_BASE_URL}/admin/lab/partners/${id}/`, {
      method: 'PATCH',
      headers: jsonHeaders(),
      body: JSON.stringify(payload),
    })
    return handleResponse<AdminLabPartnerApi>(response)
  },

  async actionPartner(id: number | string, payload: { action: LabPartnerAction; note?: string }) {
    const response = await apiFetch(`${API_BASE_URL}/admin/lab/partners/${id}/action/`, {
      method: 'POST',
      headers: jsonHeaders(),
      body: JSON.stringify({ ...payload, provision_account: payload.action === 'verify' }),
    })
    return handleResponse<AdminLabPartnerApi>(response)
  },

  async provisionPartnerAccount(id: number | string) {
    const response = await apiFetch(`${API_BASE_URL}/admin/lab/partners/${id}/provision-account/`, {
      method: 'POST',
      headers: { ...getAuthHeaders() },
    })
    return handleResponse<{
      detail: string
      application: AdminLabPartnerApi
      user?: { id?: number; email?: string }
      activation_email?: { sent_to?: string; expires_at?: string }
    }>(response)
  },

  async createTechnician(partnerId: number | string, payload: AdminLabTechnicianCreatePayload) {
    const response = await apiFetch(`${API_BASE_URL}/admin/lab/partners/${partnerId}/technicians/`, {
      method: 'POST',
      headers: jsonHeaders(),
      body: JSON.stringify(payload),
    })
    return handleResponse<AdminLabTechnicianApi>(response)
  },

  async actionTechnician(id: number | string, payload: { action: LabTechnicianAction; note?: string }) {
    const response = await apiFetch(`${API_BASE_URL}/admin/lab/technicians/${id}/action/`, {
      method: 'POST',
      headers: jsonHeaders(),
      body: JSON.stringify(payload),
    })
    return handleResponse<AdminLabTechnicianApi>(response)
  },

  async provisionTechnicianAccount(id: number | string) {
    const response = await apiFetch(`${API_BASE_URL}/admin/lab/technicians/${id}/provision-account/`, {
      method: 'POST',
      headers: { ...getAuthHeaders() },
    })
    return handleResponse<{
      detail: string
      application: AdminLabTechnicianApi
      user?: { id?: number; email?: string }
      activation_email?: { sent_to?: string; expires_at?: string }
    }>(response)
  },
}
