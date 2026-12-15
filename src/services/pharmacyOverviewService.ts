import { apiClient } from '../lib/apiClient'

export interface OverviewAlert {
  count: number
  title: string
  detail: string
  url: string
  action: string
  tone: 'danger' | 'warning' | 'info'
}
export interface SalesDay { date: string; collected: string; refunded: string; net: string }
export interface PharmacyOverview {
  generated_at: string
  timezone: string
  currency: string
  period: { days: number; start: string; end: string }
  sales: {
    collected: string; refunded: string; net: string; payment_count: number
    unmapped_orders: number; undated_refunds: number; definition: string
  }
  current: { orders_to_process: number; prescriptions_to_review: number; medicines_running_low: number }
  alerts: OverviewAlert[]
  daily_sales: SalesDay[]
}
export interface OverviewOrder {
  id: number; order_number: string; customer_name: string; created_at: string
  status: string; payment_status: string; total: string
  collected_at: string | null; collected_amount: string | null
}
export interface OverviewOrders { results: OverviewOrder[]; count: number; page: number; pages: number }
function unwrap<T>(response: { data: T | { data: T } }): T {
  const data = response.data
  return data && typeof data === 'object' && 'data' in data ? data.data : data as T
}
export const pharmacyOverviewService = {
  async getOverview(range: number, signal: AbortSignal): Promise<PharmacyOverview> {
    return unwrap<PharmacyOverview>(await apiClient.get('/admin/overview/', { params: { range }, signal }))
  },
  async getOrders(params: Record<string, string | number>, signal: AbortSignal): Promise<OverviewOrders> {
    return unwrap<OverviewOrders>(await apiClient.get('/admin/overview/orders/', { params, signal }))
  },
}
