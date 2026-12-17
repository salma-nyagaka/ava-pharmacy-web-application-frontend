import { useNavigate } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext'
import ProfessionalPortalShell from '../../components/ProfessionalPortalShell/ProfessionalPortalShell'
import { pharmacistNavigation } from '../../components/PharmacistNavigation'
import OrderDetailsPage from '../Admin/OrderDetailsLivePage'

export default function PharmacistOrderPage() {
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  return <ProfessionalPortalShell roleLabel="Pharmacist" userName={user?.name || 'Pharmacist'} userMeta="Order Follow-up" activeItemId="orders" navItems={pharmacistNavigation()}
    onNavChange={id => navigate(id === 'licences' ? '/pharmacist/credentials' : `/pharmacist/dashboard?view=${id}`)}
    onLogout={async () => { await logout(); navigate('/login', { replace: true }) }}>
    <main className="pharmacist-order-page"><OrderDetailsPage backTo="/pharmacist/dashboard?view=orders" /></main>
  </ProfessionalPortalShell>
}
