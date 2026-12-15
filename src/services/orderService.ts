import { apiClient } from '../lib/apiClient'
import { buildBotPayload } from './botProtectionService'

export interface OrderItem {
  variant?: { id: number; name: string; image?: string | null }
  variant_name?: string
  id: number
  product_id?: number | null
  product_slug?: string | null
  product_name: string
  product_sku: string
  quantity: number
  unit_price: string
  discount_total: string
  prescription_id?: string | null
  prescription?: number | null
  prescription_item?: number | null
  subtotal: string
}

export interface ShippingMethod {
  id: number
  code: string
  name: string
  description: string
  fee: string
  free_shipping_threshold: string | null
  estimated_delivery_window: string
}

export interface PaymentIntent {
  id: number
  provider: 'mpesa' | 'paybill' | 'card' | 'manual'
  status: 'pending' | 'requires_action' | 'succeeded' | 'failed' | 'cancelled'
  reference: string
  provider_reference: string
  external_reference?: string
  checkout_request_id: string
  amount: string
  currency: string
  client_secret?: string
  next_action_url: string
  payload: Record<string, unknown>
  callback_payload?: Record<string, unknown>
  last_error: string
  error_logs?: Array<Record<string, unknown>>
  paybill_number?: string
  paybill_account_reference?: string
  paybill_account_label?: string
  paybill_instructions?: string
  submitted_reference?: string
  phone_number?: string
  processed_at?: string | null
  created_at?: string
  updated_at?: string
}

export interface Order {
  placed_at?: string | null
  events?: Array<{ id: number; event_type: string; created_at: string; message: string }>
  inventory_committed?: boolean
  id: number
  order_number: string
  status: string
  payment_method: string
  payment_status: string
  payment_reference: string
  flutterwave_tx_ref?: string
  flutterwave_tx_id?: string
  delivery_method?: string
  shipping_first_name?: string
  shipping_last_name?: string
  shipping_email?: string
  shipping_phone?: string
  shipping_street?: string
  shipping_city?: string
  shipping_county?: string
  subtotal: string
  discount_total: string
  shipping_fee: string
  total: string
  shipping_address: string | null
  paybill_number?: string
  paybill_account_reference?: string
  paybill_account_label?: string
  paybill_instructions?: string
  shipping_method: ShippingMethod | null
  items: OrderItem[]
  payment_intents: PaymentIntent[]
  created_at: string
  updated_at: string
}

export interface TrackingStep {
  status: string
  label: string
  completed_at: string | null
  is_done: boolean
  is_current: boolean
}

export interface TrackingEvent {
  id: number
  event_type: string
  message: string
  metadata: Record<string, unknown>
  created_at: string
}

export interface PublicTrackingOrderItem {
  id: number
  product_name: string
  variant_name: string
  quantity: number
  subtotal: string
}

export interface PublicTrackingOrder {
  id: number
  order_number: string
  status: string
  status_label: string
  payment_method: string
  payment_method_label: string
  payment_status: string
  payment_status_label: string
  delivery_method: string
  delivery_notes: string
  subtotal: string
  shipping_fee: string
  total: string
  placed_at: string
  updated_at: string
  shipping_first_name: string
  shipping_last_name: string
  shipping_email: string
  shipping_phone: string
  shipping_address: string
  items: PublicTrackingOrderItem[]
}

export interface OrderTrackingResult {
  can_view_details?: boolean
  order_id: string
  order_number: string
  current_status: string
  current_status_label: string
  estimated_delivery: string | null
  tracking_steps: TrackingStep[]
  events: TrackingEvent[]
  order: PublicTrackingOrder
}

export interface CheckoutDraftPayload {
  first_name: string
  last_name: string
  email: string
  phone: string
  street: string
  city: string
  county: string
  address_id?: number | null
  save_address?: boolean
  address_label?: string
  set_default_address?: boolean
  payment_method: 'mpesa_stk' | 'mpesa_paybill' | 'card'
  delivery_method?: string
  shipping_method_id?: number | null
  delivery_notes?: string
  prescription_reference?: string
}

export async function fetchOrders(params: Record<string, unknown> = {}): Promise<{ data: Order[]; meta: Record<string, unknown> }> {
  const res = await apiClient.get('/orders/', { params })
  return { data: res.data?.data ?? [], meta: res.data?.meta ?? {} }
}

export async function fetchOrder(id: number): Promise<Order> {
  const res = await apiClient.get(`/orders/${id}/`)
  return res.data?.data ?? res.data
}

export async function cancelOrder(id: number): Promise<Order> {
  const res = await apiClient.post(`/orders/${id}/cancel/`)
  return res.data?.data ?? res.data
}

export async function fetchOrderTracking(id: number): Promise<OrderTrackingResult> {
  const res = await apiClient.get(`/orders/${id}/tracking/`)
  return res.data?.data ?? res.data
}

export async function lookupOrderTracking(payload: { order_number: string; contact: string }): Promise<OrderTrackingResult> {
  const res = await apiClient.post('/orders/tracking/lookup/', payload)
  return res.data?.data ?? res.data
}

export async function fetchShippingMethods(): Promise<ShippingMethod[]> {
  const res = await apiClient.get('/shipping-methods/')
  return res.data?.data ?? res.data ?? []
}

export async function createCheckoutDraft(payload: CheckoutDraftPayload, challengeToken = ''): Promise<Order> {
  const res = await apiClient.post('/checkout/draft/', { ...payload, ...buildBotPayload('', challengeToken) })
  return res.data?.data ?? res.data
}

export async function createPaymentIntent(payload: {
  order_id: number
  provider: 'mpesa' | 'paybill' | 'card' | 'manual'
  phone?: string
  return_url?: string
  reference_code?: string
  metadata?: Record<string, unknown>
}): Promise<PaymentIntent> {
  const res = await apiClient.post('/payments/intents/', payload)
  return res.data?.data ?? res.data
}

export async function syncPaymentIntent(id: number, payload: { transaction_id?: string } = {}): Promise<PaymentIntent> {
  const res = await apiClient.post(`/payments/intents/${id}/sync/`, payload)
  return res.data?.data ?? res.data
}

export async function cancelPaymentIntent(id: number): Promise<PaymentIntent> {
  const res = await apiClient.post(`/payments/intents/${id}/cancel/`)
  return res.data?.data ?? res.data
}

export async function initiateFlutterwavePayment(payload: {
  order_id: number
  return_url?: string
}): Promise<PaymentIntent> {
  const res = await apiClient.post('/orders/payments/flutterwave/initiate/', payload)
  return res.data?.data ?? res.data
}

export async function fetchFlutterwaveStatus(txRef: string, transactionId?: string): Promise<PaymentIntent> {
  const res = await apiClient.get(`/orders/payments/flutterwave/status/${encodeURIComponent(txRef)}/`, {
    params: transactionId ? { transaction_id: transactionId } : undefined,
  })
  return res.data?.data ?? res.data
}

export async function finalizeCheckout(orderId: number): Promise<Order> {
  const res = await apiClient.post(`/checkout/${orderId}/finalize/`)
  return res.data?.data ?? res.data
}

export async function createReturnRequest(orderId: number, payload: { reason: string; product_photo: File; receipt: File; request_type?: string }): Promise<unknown> {
  const data = new FormData()
  Object.entries(payload).forEach(([key, value]) => data.append(key, value))
  const res = await apiClient.post(`/orders/${orderId}/return/`, data)
  return res.data?.data ?? res.data
}
