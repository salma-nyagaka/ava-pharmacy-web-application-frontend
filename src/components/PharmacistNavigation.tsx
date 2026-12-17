import type { ProfessionalPortalNavItem } from './ProfessionalPortalShell/ProfessionalPortalShell'

export function pharmacistNavigation({ blocked = false, prescriptionCount, orderCount }: { blocked?: boolean; prescriptionCount?: number; orderCount?: number } = {}): ProfessionalPortalNavItem[] {
  const icon = (kind: string) => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">{kind === 'orders' ? <><path d="m3 7 9-4 9 4v10l-9 4-9-4zM3 7l9 4 9-4M12 11v10"/></> : kind === 'licences' ? <><rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 7h8M8 11h8m-8 5 2 2 5-5"/></> : <><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M8 13h8M8 17h6"/></>}</svg>
  return [
    { id: 'orders', label: 'Order Follow-up', icon: icon('orders'), disabled: blocked, badge: orderCount },
    { id: 'prescriptions', label: 'All Prescriptions', icon: icon('prescriptions'), disabled: blocked, badge: prescriptionCount },
    { id: 'licences', label: 'My licences & renewal', icon: icon('licences') },
  ]
}
