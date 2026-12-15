import PharmacistOrderPage from './pages/Pharmacist/PharmacistOrderPage'
import PharmacistCredentialPanel from './pages/Admin/PharmacistCredentialPanel'
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom'
import { AuthProvider } from './context/AuthContext'
import { CatalogProvider } from './context/CatalogContext'
import { SiteSettingsProvider } from './context/SiteSettingsContext'
import ProtectedRoute from './components/ProtectedRoute/ProtectedRoute'
import AdminRoute from './components/ProtectedRoute/AdminRoute'
import RoleRoute from './components/ProtectedRoute/RoleRoute'
import AdminLayout from './components/AdminLayout/AdminLayout'
import Layout from './components/Layout/Layout'
import HomePage from './pages/HomePage/HomePage'
import ProductListingPage from './pages/ProductListing/ProductListingPage'
import ProductDetailPage from './pages/ProductDetail/ProductDetailPage'
import CartPage from './pages/Cart/CartPage'
import CheckoutPage from './pages/Checkout/CheckoutPage'
import AccountLayout from './pages/Account/AccountLayout'
import AccountPage from './pages/Account/AccountPage'
import AccountAddressesPage from './pages/Account/AccountAddressesPage'
import AccountSettingsPage from './pages/Account/AccountSettingsPage'
import AccountEditPage from './pages/Account/AccountEditPage'
import OrderDetailPage from './pages/Account/OrderDetailPage'
import OrderHistoryPage from './pages/OrderHistory/OrderHistoryPage'
import PrescriptionUploadPage from './pages/PrescriptionUpload/PrescriptionUploadPage'
import DoctorConsultation from './pages/Consultation/DoctorConsultation'
import PediatricianConsultation from './pages/Consultation/PediatricianConsultation'
import InventoryManagement from './pages/Admin/InventoryManagement'
import ProductsStockWorkspace, { LegacyProductsStockRedirect } from './pages/Admin/ProductsStockWorkspace'
import CategoryManagement from './pages/Admin/CategoryManagement'
import HealthConcernManagement from './pages/Admin/HealthConcernManagement'
import BrandManagement from './pages/Admin/BrandManagement'
import BannerManagement from './pages/Admin/BannerManagement'
import UserManagement from './pages/Admin/UserManagement'
import UserDetailsPage from './pages/Admin/UserDetailsPage'
import OrderManagement from './pages/Admin/OrderManagementLive'
import OrderDetailsPage from './pages/Admin/OrderDetailsLivePage'
import AdminOverview from './pages/Admin/AdminOverview'
import Invoices from './pages/Admin/Invoices'
import DealsManagement from './pages/Admin/DealsManagement'
import LabRequestManagement from './pages/Admin/LabRequestManagement'
import LabPartnerManagement from './pages/Admin/LabPartnerManagement'
import LabTechPortal from './pages/LabTech/LabTechPortal'
import SupportManagement from './pages/Admin/SupportManagement'
import LoginPage from './pages/Auth/LoginPage'
import RegisterPage from './pages/Auth/RegisterPage'
import ForgotPasswordPage from './pages/Auth/ForgotPasswordPage'
import ResetPasswordPage from './pages/Auth/ResetPasswordPage'
import VerifyEmailPage from './pages/Auth/VerifyEmailPage'
import ConfirmEmailChangePage from './pages/Auth/ConfirmEmailChangePage'
import StaffActivatePage from './pages/Auth/StaffActivatePage'
import OrderTrackingPage from './pages/OrderTracking/OrderTrackingPage'
import OrderConfirmationPage from './pages/OrderConfirmation/OrderConfirmationPage'
import WishlistPage from './pages/Wishlist/WishlistPage'
import ReturnsPage from './pages/Returns/ReturnsPage'
import HelpPage from './pages/Help/HelpPage'
import FAQPage from './pages/FAQ/FAQPage'
import OffersPage from './pages/Offers/OffersPage'
import StoreLocatorPage from './pages/StoreLocator/StoreLocatorPage'
import AboutPage from './pages/About/AboutPage'
import ContactPage from './pages/Contact/ContactPage'
import CareersPage from './pages/Careers/CareersPage'
import BlogPage from './pages/Blog/BlogPage'
import PrivacyPage from './pages/Legal/PrivacyPage'
import TermsPage from './pages/Legal/TermsPage'
import CookiesPage from './pages/Legal/CookiesPage'
import PrescriptionHistoryPage from './pages/PrescriptionHistory/PrescriptionHistoryPage'
import AccountConsultationsPage from './pages/Account/AccountConsultationsPage'
import AccountNotificationsPage from './pages/Account/AccountNotificationsPage'
import AccountSupportPage from './pages/Account/AccountSupportPage'
import AccountLabTestsPage from './pages/Account/AccountLabTestsPage'
import AccountFavouritesPage from './pages/Account/AccountFavouritesPage'
import DoctorDashboardPage from './pages/Doctor/DoctorDashboardPage'
import DoctorOnboardingPage from './pages/Doctor/DoctorOnboardingPage'
import PediatricianDashboardPage from './pages/Pediatrician/PediatricianDashboardPage'
import PharmacistDashboardPage from './pages/Pharmacist/PharmacistDashboardPage'
import LabServicesPage from './pages/Lab/LabServicesPage'
import LabDashboardPage from './pages/Lab/LabDashboardPage'
import InventoryWorkspace from './pages/Inventory/InventoryWorkspace'
import InventoryOverviewPage from './pages/Inventory/InventoryOverviewPage'
import PrescriptionManagement from './pages/Admin/PrescriptionManagement'
import DoctorManagement from './pages/Admin/DoctorManagement'
import Settings from './pages/Admin/Settings'
import ProfessionalRegisterPage from './pages/Professional/ProfessionalRegisterPage'
import ProfessionalResubmissionPage from './pages/Professional/ProfessionalResubmissionPage'
import BrandsPage from './pages/Brands/BrandsPage'
import ConditionsPage from './pages/Conditions/ConditionsPage'
import HealthServicesPage from './pages/HealthServices/HealthServicesPage'
import FAQManagement from './pages/Admin/FAQManagement'
import './styles/components/ChatMessageAlignment.css'


function LegacyLabDashboardRedirect() {
  const location = useLocation()
  const target = location.pathname.includes('labtech') ? '/labtech/dashboard' : '/lab/dashboard'
  return <Navigate to={target} replace />
}

function DoctorConsultationEntry() {
  const location = useLocation()
  const tab = new URLSearchParams(location.search).get('tab')?.toLowerCase()
  if (tab === 'paediatric' || tab === 'pediatric') {
    return <Navigate to="/pediatric-consultation" replace />
  }
  return <ProtectedRoute><DoctorConsultation /></ProtectedRoute>
}

function App() {
  return (
    <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      {import.meta.env.VITE_QA_ENVIRONMENT_LABEL && <div role="status" style={{background:'#7c2d12',color:'white',padding:12,fontWeight:700,textAlign:'center'}}>SYNTHETIC QA, {import.meta.env.VITE_QA_ENVIRONMENT_LABEL}. No real patients, licences or payments.</div>}
      <AuthProvider>
        <SiteSettingsProvider>
          <CatalogProvider>
            <Routes>
            <Route path="/" element={<Layout />}>
              <Route index element={<HomePage />} />
              <Route path="products" element={<ProductListingPage />} />
              <Route path="category/:category" element={<ProductListingPage />} />
              <Route path="product/:id" element={<ProductDetailPage />} />
              <Route path="cart" element={<CartPage />} />
              <Route path="checkout" element={<ProtectedRoute><CheckoutPage /></ProtectedRoute>} />
              <Route path="account" element={<ProtectedRoute><AccountLayout /></ProtectedRoute>}>
                <Route index element={<AccountPage />} />
                <Route path="orders" element={<OrderHistoryPage />} />
                <Route path="orders/:id" element={<OrderDetailPage />} />
                <Route path="addresses" element={<AccountAddressesPage />} />
                <Route path="payment" element={<Navigate to="/account/settings" replace />} />
              <Route path="settings" element={<AccountSettingsPage />} />
                <Route path="edit" element={<AccountEditPage />} />
                <Route path="prescriptions" element={<PrescriptionHistoryPage />} />
                <Route path="consultations" element={<AccountConsultationsPage />} />
                <Route path="lab-tests" element={<AccountLabTestsPage />} />
                <Route path="notifications" element={<AccountNotificationsPage />} />
            <Route path="compliance" element={<Navigate to="/account" replace />} />
                <Route path="support" element={<AccountSupportPage />} />
                <Route path="favourites" element={<AccountFavouritesPage />} />
              </Route>
              <Route path="orders" element={<OrderHistoryPage />} />
              <Route path="prescriptions" element={<ProtectedRoute><PrescriptionUploadPage /></ProtectedRoute>} />
              <Route path="prescriptions/history" element={<PrescriptionHistoryPage />} />
              <Route path="consultation" element={<Navigate to="/doctor-consultation" replace />} />
              <Route path="doctor" element={<Navigate to="/doctor-consultation" replace />} />
              <Route path="doctor-consultation" element={<DoctorConsultationEntry />} />
              <Route path="pediatrician" element={<Navigate to="/pediatric-consultation" replace />} />
              <Route path="paedetrician" element={<Navigate to="/pediatric-consultation" replace />} />
              <Route path="pediatric-consultation" element={<ProtectedRoute><PediatricianConsultation /></ProtectedRoute>} />
              <Route path="login" element={<LoginPage />} />
              <Route path="register" element={<RegisterPage />} />
              <Route path="auth/forgot-password" element={<ForgotPasswordPage />} />
              <Route path="verify-email" element={<VerifyEmailPage />} />
              <Route path="confirm-email-change" element={<ConfirmEmailChangePage />} />
              <Route path="reset-password" element={<ResetPasswordPage />} />
              <Route path="auth/professional/activate" element={<StaffActivatePage />} />
              <Route path="order-confirmation" element={<OrderConfirmationPage />} />
              <Route path="track-order" element={<OrderTrackingPage />} />
              <Route path="wishlist" element={<WishlistPage />} />
              <Route path="returns" element={<ReturnsPage />} />
              <Route path="help" element={<HelpPage />} />
              <Route path="faqs" element={<FAQPage />} />
              <Route path="offers" element={<OffersPage />} />
              <Route path="store-locator" element={<StoreLocatorPage />} />
              <Route path="brands" element={<BrandsPage />} />
              <Route path="conditions" element={<ConditionsPage />} />
              <Route path="health-services" element={<HealthServicesPage />} />
              <Route path="brands/:brand" element={<BrandsPage />} />
              <Route path="conditions/:condition" element={<ConditionsPage />} />
              <Route path="about" element={<AboutPage />} />
              <Route path="contact" element={<ContactPage />} />
              <Route path="careers" element={<CareersPage />} />
              <Route path="blog" element={<BlogPage />} />
              <Route path="privacy" element={<PrivacyPage />} />
              <Route path="terms" element={<TermsPage />} />
              <Route path="cookies" element={<CookiesPage />} />
              <Route path="professional/register" element={<ProfessionalRegisterPage />} />
              <Route path="professional/resubmit" element={<ProfessionalResubmissionPage />} />
              <Route path="doctor/register" element={<ProfessionalRegisterPage />} />
              <Route path="pediatrician/register" element={<ProfessionalRegisterPage />} />
              <Route path="lab-tests" element={<ProtectedRoute><LabServicesPage /></ProtectedRoute>} />
              <Route path="laboratory" element={<ProtectedRoute><LabServicesPage /></ProtectedRoute>} />
              <Route path="labaratory" element={<ProtectedRoute><LabServicesPage /></ProtectedRoute>} />
              <Route path="*" element={<div style={{ padding: '4rem 0', textAlign: 'center' }}>
                <h1>Page Coming Soon</h1>
                <p>This page is under construction</p>
              </div>} />
            </Route>

            <Route path="inventory" element={<RoleRoute allowedRoles={['inventory_staff', 'admin']}><InventoryWorkspace /></RoleRoute>}>
              <Route index element={<InventoryOverviewPage />} />
              <Route path="manage" element={<InventoryManagement />} />
            </Route>

            <Route path="doctor/dashboard" element={<RoleRoute allowedRoles={['doctor', 'admin']}><DoctorDashboardPage /></RoleRoute>} />
            <Route path="doctor/onboarding" element={<RoleRoute allowedRoles={['doctor', 'admin']}><DoctorOnboardingPage /></RoleRoute>} />
            <Route path="pediatrician/dashboard" element={<RoleRoute allowedRoles={['pediatrician', 'admin']}><PediatricianDashboardPage /></RoleRoute>} />
            <Route path="paedetrician/dashboard" element={<Navigate to="/pediatrician/dashboard" replace />} />
            <Route path="compliance" element={<Navigate to="/" replace />} />
            <Route path="product-recalls" element={<Navigate to="/account" replace />} />
            <Route path="pharmacist/credentials" element={<RoleRoute allowedRoles={['pharmacist']}><main className="category-management review-forms"><PharmacistCredentialPanel /></main></RoleRoute>} />
            <Route path="pharmacist/orders/:id" element={<RoleRoute allowedRoles={['pharmacist', 'admin']}><PharmacistOrderPage /></RoleRoute>} />
            <Route path="pharmacist/dashboard" element={<RoleRoute allowedRoles={['pharmacist', 'admin']}><PharmacistDashboardPage /></RoleRoute>} />
            <Route path="lab/dashboard" element={<RoleRoute allowedRoles={['lab_partner', 'admin']}><LabDashboardPage /></RoleRoute>} />
            <Route path="ab/dashboard" element={<RoleRoute allowedRoles={['lab_partner', 'lab_technician', 'admin']}><LegacyLabDashboardRedirect /></RoleRoute>} />
            <Route path="laboratory/dashboard" element={<RoleRoute allowedRoles={['lab_partner', 'admin']}><LabDashboardPage /></RoleRoute>} />
            <Route path="labaratory/dashboard" element={<RoleRoute allowedRoles={['lab_partner', 'admin']}><LabDashboardPage /></RoleRoute>} />
            <Route path="//ab/dashboard" element={<RoleRoute allowedRoles={['lab_partner', 'lab_technician', 'admin']}><LegacyLabDashboardRedirect /></RoleRoute>} />
            <Route path="labtech/dashboard" element={<RoleRoute allowedRoles={['lab_technician', 'admin']}><LabTechPortal /></RoleRoute>} />

            <Route path="admin" element={<AdminRoute><AdminLayout /></AdminRoute>}>
              <Route index element={<Navigate to="/admin/dashboard" replace />} />
              <Route path="dashboard" element={<AdminOverview />} />
              <Route path="products-stock" element={<ProductsStockWorkspace />} />
              <Route path="products" element={<LegacyProductsStockRedirect />} />
              <Route path="categories" element={<CategoryManagement />} />
              <Route path="health-concerns" element={<HealthConcernManagement />} />
              <Route path="brands" element={<BrandManagement />} />
              <Route path="banners" element={<BannerManagement />} />
              <Route path="faqs" element={<FAQManagement />} />
              <Route path="users" element={<UserManagement />} />
              <Route path="users/:id" element={<UserDetailsPage />} />
              <Route path="orders" element={<OrderManagement />} />
              <Route path="orders/:id" element={<OrderDetailsPage />} />
              <Route path="inventory" element={<LegacyProductsStockRedirect stock />} />
              <Route path="prescriptions" element={<PrescriptionManagement />} />
              <Route path="doctors" element={<DoctorManagement />} />
              <Route path="reports" element={<Navigate to="/admin/dashboard?view=reports" replace />} />
              <Route path="invoices" element={<Invoices />} />
              <Route path="deals" element={<DealsManagement />} />
              <Route path="payouts" element={<Navigate to="/admin/invoices?view=payouts" replace />} />
              <Route path="lab-tests" element={<Navigate to="/admin/lab-partners?view=network" replace />} />
              <Route path="lab-requests" element={<LabRequestManagement />} />
              <Route path="lab-partners" element={<LabPartnerManagement />} />
              <Route path="support" element={<SupportManagement />} />
              <Route path="settings" element={<Settings />} />
              <Route path="*" element={<Navigate to="/admin/dashboard" replace />} />
            </Route>
            </Routes>
          </CatalogProvider>
        </SiteSettingsProvider>
      </AuthProvider>
    </BrowserRouter>
  )
}

export default App
