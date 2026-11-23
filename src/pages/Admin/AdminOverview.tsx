import { Link } from 'react-router-dom'
import '../../styles/admin/AdminComingSoon.css'

export default function AdminOverview() {
  return (
    <div className="admin-coming-soon">
      <header className="admin-coming-soon__header">
        <p>ADMIN WORKSPACE</p>
        <h1>Dashboard & reports</h1>
      </header>
      <section className="admin-coming-soon__panel" aria-labelledby="dashboard-coming-soon-title">
        <div className="admin-coming-soon__hero">
        <div className="admin-coming-soon__illustration" aria-hidden="true">
          <svg viewBox="0 0 120 100" fill="none">
            <rect x="10" y="10" width="100" height="80" rx="12" stroke="currentColor" strokeWidth="2" />
            <path d="M10 32h100M30 22h1m7 0h1m7 0h1" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
            <rect x="27" y="59" width="12" height="17" rx="3" fill="currentColor" opacity=".25" />
            <rect x="54" y="48" width="12" height="28" rx="3" fill="currentColor" opacity=".5" />
            <rect x="81" y="40" width="12" height="36" rx="3" fill="currentColor" />
          </svg>
        </div>
        <div className="admin-coming-soon__copy">
        <span className="admin-coming-soon__badge">Coming soon</span>
        <h2 id="dashboard-coming-soon-title">A clearer view of your business.</h2>
        <p className="admin-coming-soon__description">Your dashboard and reports are being prepared. In the meantime, use the tools below to manage your store.</p>
        </div>
        </div>
        <div className="admin-coming-soon__tools">
        <h3>Keep your store moving</h3>
        <nav className="admin-coming-soon__links" aria-label="Store management shortcuts">
          <Link to="/admin/orders"><div><strong>Manage orders</strong><small>Review and fulfil customer orders</small></div><span aria-hidden="true">→</span></Link>
          <Link to="/admin/products-stock"><div><strong>Products & stock</strong><small>Update your catalog and inventory</small></div><span aria-hidden="true">→</span></Link>
          <Link to="/admin/settings"><div><strong>Store settings</strong><small>Manage store details and preferences</small></div><span aria-hidden="true">→</span></Link>
        </nav>
        <p className="admin-coming-soon__note">All other admin tools are available from the sidebar.</p>
        </div>
      </section>
    </div>
  )
}
