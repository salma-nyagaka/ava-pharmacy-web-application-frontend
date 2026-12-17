import NavbarNotifications from './NavbarNotifications'
import { useHeaderPopover, HEADER_POPOVER_OPEN } from '../../hooks/useHeaderPopover'
import BrandDirectory from '../BrandDirectory'
import { STAFF_DASHBOARDS } from '../../utils/roleNavigation'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useLocation } from 'react-router-dom'
import '../../styles/components/Header.css'
import logo from '../../assets/images/logos/avalogo.jpg'
import { sortCategoriesByPreferredOrder } from '../../constants/catalog'
import { useCatalog } from '../../context/CatalogContext'
import { loadBanners } from '../../data/banners'
import { cartService } from '../../services/cartService'
import { favouritesService } from '../../services/favouritesService'
import { useSiteSettings } from '../../context/SiteSettingsContext'
import { useAuth } from '../../context/AuthContext'
import { faqService } from '../../services/faqService'

function Header() {
  const { settings } = useSiteSettings()
  const deliveryMessage = settings.freeDeliveryThreshold > 0
    ? `Free delivery on orders from KSh ${settings.freeDeliveryThreshold.toLocaleString('en-KE')}`
    : 'Free delivery on all orders'
  const ALL_CATEGORIES_KEY = 'all'
  const navigate = useNavigate()
  const location = useLocation()
  const { user, isLoggedIn, isLoading, logout } = useAuth()

  const isActive = (path: string) =>
    location.pathname === path || location.pathname.startsWith(path + '/')
  const accountsMenu = useHeaderPopover()
  const accountsRef = accountsMenu.ref
  const isAccountsOpen = accountsMenu.open
  const setIsAccountsOpen = accountsMenu.setOpen
  const [pinnedMenu, setPinnedMenu] = useState<string | null>(null)
  const headerRef = useRef<HTMLElement>(null)
  const [isMenuOpen, setIsMenuOpen] = useState(false)
  const [isSearchOpen, setIsSearchOpen] = useState(false)
  const [activeMenu, setActiveMenu] = useState<string | null>(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [cartCount, setCartCount] = useState(0)
  const [favCount, setFavCount] = useState(0)
  const [hasPublishedFAQs, setHasPublishedFAQs] = useState(false)

  const toggleMenu = () => {
    setIsMenuOpen((prev) => !prev)
    if (isMenuOpen) {
      setPinnedMenu(null)
      setActiveMenu(null)
    }
  }
  const toggleSearch = () => setIsSearchOpen(!isSearchOpen)

  useEffect(() => {
    const closePrimary = () => { setActiveMenu(null); setPinnedMenu(null) }
    const outside = (event: PointerEvent) => { if (!headerRef.current?.contains(event.target as Node)) closePrimary() }
    window.addEventListener(HEADER_POPOVER_OPEN, closePrimary)
    document.addEventListener('pointerdown', outside)
    return () => { window.removeEventListener(HEADER_POPOVER_OPEN, closePrimary); document.removeEventListener('pointerdown', outside) }
  }, [])

  useEffect(() => {
    faqService.listPublished()
      .then((items) => setHasPublishedFAQs(items.length > 0))
      .catch(() => setHasPublishedFAQs(false))
  }, [])

  useEffect(() => {
    setIsAccountsOpen(false)
    setPinnedMenu(null)
    setIsMenuOpen(false)
    setIsSearchOpen(false)
    setActiveMenu(null)
  }, [location.pathname, location.search])

  useEffect(() => {
    let active = true
    let requestId = 0
    const refresh = () => {
      const currentRequest = ++requestId
      void cartService.count().then((response) => {
        if (active && currentRequest === requestId) setCartCount(response.data)
      })
    }
    setCartCount(0)
    refresh()
    const unsubscribe = cartService.subscribe(() => { refresh() })
    return () => {
      active = false
      unsubscribe()
    }
  }, [user?.id])

  useEffect(() => {
    const refresh = () => {
      void favouritesService.count().then((response) => setFavCount(response.data))
    }
    refresh()
    return favouritesService.subscribe(refresh)
  }, [])

  const { categories, brands, healthConcerns, loading: catalogLoading, error: catalogError, refreshCatalog } = useCatalog()
  const orderedCategories = useMemo(
    () => sortCategoriesByPreferredOrder(categories),
    [categories]
  )
  const defaultCategorySlug = orderedCategories[0]?.slug ?? ALL_CATEGORIES_KEY

  const [activeCategory, setActiveCategory] = useState(defaultCategorySlug)
  const banners = loadBanners()
  const storedBanner = banners.find((banner) => banner.status === 'active')
  const activeBanner = storedBanner?.id === 'banner-001' ? { ...storedBanner, message: deliveryMessage } : storedBanner




  const handleToggleMenu = (menuKey: string) => {
    window.dispatchEvent(new CustomEvent(HEADER_POPOVER_OPEN, { detail: 'primary' }))
    if (pinnedMenu === menuKey) { setPinnedMenu(null); setActiveMenu(null) }
    else { setPinnedMenu(menuKey); setActiveMenu(menuKey) }
  }

  const openCategoryMenu = () => {
    window.dispatchEvent(new CustomEvent(HEADER_POPOVER_OPEN, { detail: 'primary' }))
    setActiveCategory(defaultCategorySlug)
    setActiveMenu('category')
  }

  const toggleCategoryMenu = () => {
    setActiveCategory(defaultCategorySlug)
    handleToggleMenu('category')
  }

  const buildSubcategoryPath = (categorySlug: string, subSlug: string) =>
    `/products?category=${encodeURIComponent(categorySlug)}&subcategory=${encodeURIComponent(subSlug)}`

  const activeCategoryData =
    activeCategory === ALL_CATEGORIES_KEY
      ? orderedCategories[0]
      : orderedCategories.find((category) => category.slug === activeCategory) || orderedCategories[0]
  const activeCategoryLabel = activeCategory === ALL_CATEGORIES_KEY ? 'All Products' : activeCategoryData?.name ?? 'Shop by Category'
  const activeSubcategories = activeCategoryData?.subcategories ?? []
  const megaPanelItems =
    activeCategory === ALL_CATEGORIES_KEY
      ? []
      : activeSubcategories.length > 0
        ? activeSubcategories.map((item) => ({
            id: `subcategory-${item.slug}`,
            name: item.name,
            path: buildSubcategoryPath(activeCategoryData!.slug, item.slug),
          }))
        : (activeCategoryData?.products ?? []).map((product) => ({
            id: `product-${product.id}`,
            name: product.name,
            path: `/product/${product.id}`,
          }))
  const itemsSplitIndex = Math.ceil(megaPanelItems.length / 2)
  const itemsColumnOne = megaPanelItems.slice(0, itemsSplitIndex)
  const itemsColumnTwo = megaPanelItems.slice(itemsSplitIndex)

  const closeActiveMenu = () => { if (!pinnedMenu) setActiveMenu(null) }
  const hoverPrimaryMenu = (key: string) => {
    window.dispatchEvent(new CustomEvent(HEADER_POPOVER_OPEN, { detail: 'primary' }))
    setActiveMenu(key)
  }

  const dashboardPath = STAFF_DASHBOARDS[user?.role || '']
  const staffDashboard = dashboardPath ? { label: 'Dashboard', path: dashboardPath } : null

  const closeMenus = () => {
    setPinnedMenu(null)
    setActiveMenu(null)
    setIsMenuOpen(false)
    setActiveCategory(defaultCategorySlug)
  }

  useEffect(() => {
    if (!orderedCategories.length) return
    setActiveCategory((current) =>
      current === ALL_CATEGORIES_KEY || orderedCategories.some((category) => category.slug === current)
        ? current
        : orderedCategories[0].slug
    )
  }, [orderedCategories])

  const submitSearch = () => {
    const query = searchQuery.trim()
    navigate(query ? `/products?query=${encodeURIComponent(query)}` : '/products')
    setIsSearchOpen(false)
    setPinnedMenu(null)
    setActiveMenu(null)
    setIsMenuOpen(false)
  }

  return (
    <header ref={headerRef} onKeyDown={(event) => {
      if (event.key === 'Escape') {
        if ((event.target as HTMLElement).closest('.navbar-notifications')) return
        const selector = isAccountsOpen ? '.header__accounts > button' : activeMenu ? '.header__nav-item--open > button' : isSearchOpen ? '.header__action-btn--search-mobile' : '.header__menu-toggle'
        event.currentTarget.querySelector<HTMLButtonElement>(selector)?.focus()
        setIsAccountsOpen(false)
        setPinnedMenu(null)
        setIsMenuOpen(false)
        setIsSearchOpen(false)
        setActiveMenu(null)
      }
    }} onBlur={(event) => {
      if (!event.currentTarget.contains(event.relatedTarget as Node)) {
        setActiveMenu(null); setPinnedMenu(null)
      }
    }} className="header">
      {/* Top Bar */}
      <div className="header__topbar">
        <div className="container">
          <div className="header__topbar-content">
            <div className="header__topbar-left">
              {activeBanner?.link ? (
                <Link to={activeBanner.link} className="header__topbar-item">
                  <svg className="header__icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <rect x="1" y="3" width="15" height="13" rx="1"/>
                    <path d="M16 8h4l3 5v3h-7V8z"/>
                    <circle cx="5.5" cy="18.5" r="1.5"/>
                    <circle cx="18.5" cy="18.5" r="1.5"/>
                  </svg>
                  {activeBanner.message}
                </Link>
              ) : (
                <span className="header__topbar-item">
                  <svg className="header__icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <rect x="1" y="3" width="15" height="13" rx="1"/>
                    <path d="M16 8h4l3 5v3h-7V8z"/>
                    <circle cx="5.5" cy="18.5" r="1.5"/>
                    <circle cx="18.5" cy="18.5" r="1.5"/>
                  </svg>
                  {activeBanner?.message ?? deliveryMessage}
                </span>
              )}
            </div>
            <div className="header__topbar-right">
              <Link to="/about" className="header__topbar-link">About Us</Link>
              {hasPublishedFAQs && <Link to="/faqs" className="header__topbar-link">FAQ</Link>}
              <Link to="/track-order" className="header__topbar-link">Track Order</Link>
              <Link to="/contact" className="header__topbar-link">Contact Us</Link>
              <Link to="/professional/register" className="header__topbar-link header__topbar-link--pro">Professional Registration</Link>
            </div>
          </div>
        </div>
      </div>

      {/* Main Header */}
      <div className="header__main">
        <div className="container">
          <div className="header__main-content">
            {/* Logo */}
            <Link to="/" className="header__logo" aria-label="Ava Pharmacy home">
              <img src={logo} alt="" className="header__logo-img" />
            </Link>

            {/* Search Bar */}
            <div id="header-search" className={`header__search ${isSearchOpen ? 'header__search--active' : ''}`}>
              <svg className="header__search-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <circle cx="11" cy="11" r="8"/>
                <path d="m21 21-4.35-4.35"/>
              </svg>
              <input
                type="text"
                placeholder="Search medicines, brands, and services"
                aria-label="Search medicines, brands, and services"
                className="header__search-input"
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault()
                    submitSearch()
                  }
                }}
              />
              <button className="header__search-btn" type="button" onClick={submitSearch}>Search</button>
            </div>

            {/* Actions */}
            <div className="header__actions">
              <button type="button" aria-label={isSearchOpen ? 'Close search' : 'Open search'} aria-expanded={isSearchOpen} aria-controls="header-search" className="header__action-btn header__action-btn--search-mobile" onClick={toggleSearch}>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <circle cx="11" cy="11" r="8"/>
                  <path d="m21 21-4.35-4.35"/>
                </svg>
              </button>

              {isLoggedIn ? (
                <div
                  ref={accountsRef}
                  onPointerEnter={accountsMenu.onPointerEnter}
                  onPointerLeave={accountsMenu.onPointerLeave}
                  onBlur={accountsMenu.onBlur}
                  className={`header__accounts ${isAccountsOpen ? 'header__accounts--open' : ''}`}
                >
                  <button ref={accountsMenu.triggerRef} aria-controls="header-account-panel" aria-label="Account options" aria-expanded={isAccountsOpen} className="header__action-btn" type="button" onClick={accountsMenu.toggle}>
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/>
                      <circle cx="12" cy="7" r="4"/>
                    </svg>
                    <span className="header__action-text">
                      {user?.name?.split(' ')[0] || 'Account'}
                    </span>
                  </button>
                  {staffDashboard && (
                    <Link aria-label={staffDashboard.label} to={staffDashboard.path} className="header__action-btn header__action-btn--dashboard">
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                        <rect x="3" y="3" width="7" height="7" rx="1"/>
                        <rect x="14" y="3" width="7" height="7" rx="1"/>
                        <rect x="3" y="14" width="7" height="7" rx="1"/>
                        <rect x="14" y="14" width="7" height="7" rx="1"/>
                      </svg>
                      <span className="header__action-text">{staffDashboard.label}</span>
                    </Link>
                  )}
                  <div id="header-account-panel" className="header__accounts-dropdown">
                    <nav className="had-links">
                      <Link to="/account" className="had-link">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                          <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/>
                          <circle cx="12" cy="7" r="4"/>
                        </svg>
                        Account
                      </Link>
                      <Link to="/account/support" className="had-link">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d="M21 11.5a8.5 8.5 0 0 1-8.5 8.5H4l-3 3V11.5a8.5 8.5 0 0 1 8.5-8.5h3a8.5 8.5 0 0 1 8.5 8.5Z"/>
                          <path d="M7 9h8M7 13h5"/>
                        </svg>
                        Support requests
                      </Link>
                      <Link to="/account/orders" className="had-link">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                          <path d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2"/>
                          <rect x="9" y="3" width="6" height="4" rx="1"/>
                          <path d="M9 12h6M9 16h4"/>
                        </svg>
                        Orders
                      </Link>
                      <Link to="/account/favourites" className="had-link">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                          <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/>
                        </svg>
                        Favourites
                      </Link>
                    </nav>
                    <div className="had-divider" />
                    <button className="had-signout" onClick={logout} type="button">
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                        <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/>
                        <polyline points="16 17 21 12 16 7"/>
                        <line x1="21" y1="12" x2="9" y2="12"/>
                      </svg>
                      Sign Out
                    </button>
                  </div>
                </div>
              ) : (
                <Link
                  to="/login"
                  aria-label="Log in"
                  className="header__action-btn"
                  aria-disabled={isLoading ? 'true' : undefined}
                >
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/>
                    <circle cx="12" cy="7" r="4"/>
                  </svg>
                  <span className="header__action-text">Login</span>
                </Link>
              )}

{isLoggedIn && <NavbarNotifications/>}

<Link aria-label="Favourites" to="/account/favourites" className="header__action-btn header__action-btn--fav">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/>
                </svg>
                {favCount > 0 && <span className="header__cart-badge">{favCount}</span>}
                <span className="header__action-text">Favourites</span>
              </Link>

<Link aria-label={`Cart, ${cartCount} items`} to="/cart" className="header__action-btn header__action-btn--cart">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <circle cx="9" cy="21" r="1"/>
                  <circle cx="20" cy="21" r="1"/>
                  <path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6"/>
                </svg>
                <span className="header__cart-badge">{cartCount}</span>
                <span className="header__action-text">Cart</span>
              </Link>

              <button type="button" aria-label={isMenuOpen ? 'Close navigation' : 'Open navigation'} aria-expanded={isMenuOpen} aria-controls="primary-navigation" className="header__menu-toggle" onClick={toggleMenu}>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  {isMenuOpen ? (
                    <path d="M18 6L6 18M6 6l12 12"/>
                  ) : (
                    <>
                      <line x1="3" y1="6" x2="21" y2="6"/>
                      <line x1="3" y1="12" x2="21" y2="12"/>
                      <line x1="3" y1="18" x2="21" y2="18"/>
                    </>
                  )}
                </svg>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Navigation */}
      <nav id="primary-navigation" className={`header__nav ${isMenuOpen ? 'header__nav--open' : ''}`} aria-label="Primary">
        <div className="container">
          <ul className="header__nav-list">
            <li
              className={`header__nav-item header__nav-item--mega ${activeMenu === 'category' ? 'header__nav-item--open' : ''}`}
              onPointerEnter={event => { if (event.pointerType === 'mouse' && window.matchMedia('(hover: hover)').matches) openCategoryMenu() }}
              onPointerLeave={closeActiveMenu}
            >
              <button
                className="header__nav-button"
                onClick={toggleCategoryMenu}
                aria-expanded={activeMenu === 'category'}
                type="button"
              >
                Shop Categories
                <span className="header__nav-caret">▾</span>
              </button>
              <div className="mega-panel">
                <div className="mega-panel__grid">
                  <div className="mega-panel__col mega-panel__menu">
                    <h4>Shop by Category</h4>
                    <ul className="mega-panel__menu-list">
                      <li>
                        <Link
                          to="/products"
                          onMouseEnter={() => setActiveCategory(ALL_CATEGORIES_KEY)}
                          onFocus={() => setActiveCategory(ALL_CATEGORIES_KEY)}
                          onClick={closeMenus}
                          className={`mega-panel__menu-link mega-panel__menu-link--all ${
                            activeCategory === ALL_CATEGORIES_KEY ? 'mega-panel__menu-link--active' : ''
                          }`}
                        >
                          <span className="mega-panel__menu-text">All Products</span>
                          <span className="mega-panel__menu-arrow" aria-hidden="true">›</span>
                        </Link>
                      </li>
                      {categories.map((category) => (
                        <li key={category.slug}>
                          <Link
                            to={`/products?category=${encodeURIComponent(category.slug)}`}
                            onMouseEnter={() => setActiveCategory(category.slug)}
                            onFocus={() => setActiveCategory(category.slug)}
                            onClick={closeMenus}
                            className={`mega-panel__menu-link ${category.slug === activeCategory ? 'mega-panel__menu-link--active' : ''}`}
                          >
                            <span className="mega-panel__menu-text">{category.name}</span>
                            <span className="mega-panel__menu-arrow" aria-hidden="true">›</span>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </div>
                  <div className="mega-panel__col mega-panel__values">
                    <h4>{activeCategoryLabel}</h4>
                    {catalogError && categories.length === 0 && (
                      <div className="catalog-load-state" role="alert">
                        <p>{catalogError}</p>
                        <button type="button" onClick={() => { void refreshCatalog(true) }}>Try again</button>
                      </div>
                    )}
                    {catalogLoading && categories.length === 0 && <p className="catalog-load-state">Loading catalogue…</p>}
                    {activeCategory === ALL_CATEGORIES_KEY ? (
                      <div className="mega-panel__all-grid">
                        {categories.map((cat) => {
                          const entries = cat.subcategories.length > 0
                            ? cat.subcategories.map((sub) => ({
                                id: `subcategory-${sub.slug}`,
                                name: sub.name,
                                path: buildSubcategoryPath(cat.slug, sub.slug),
                              }))
                            : cat.products.slice(0, 4).map((product) => ({
                                id: `product-${product.id}`,
                                name: product.name,
                                path: `/product/${product.id}`,
                              }))
                          return (
                          <div key={cat.slug} className="mega-panel__cat-group">
                            <Link
                              to={`/products?category=${encodeURIComponent(cat.slug)}`}
                              onClick={closeMenus}
                              className="mega-panel__cat-group-title"
                            >
                              {cat.name}
                            </Link>
                            <ul className="mega-panel__cat-group-list">
                              {entries.map((entry) => (
                                <li key={entry.id}>
                                  <Link
                                    to={entry.path}
                                    onClick={closeMenus}
                                  >
                                    {entry.name}
                                  </Link>
                                </li>
                              ))}
                            </ul>
                          </div>
                          )
                        })}
                      </div>
                    ) : (
                      <div className="mega-panel__values-grid">
                        <ul className="mega-panel__values-list">
                          {itemsColumnOne.map((item) => (
                            <li key={item.id}>
                              <Link to={item.path} onClick={closeMenus}>{item.name}</Link>
                            </li>
                          ))}
                        </ul>
                        <ul className="mega-panel__values-list">
                          {itemsColumnTwo.map((item) => (
                            <li key={item.id}>
                              <Link to={item.path} onClick={closeMenus}>{item.name}</Link>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                  <div className="mega-panel__col mega-panel__cta">
                    <div className="advisor-card">
                      <p className="advisor-card__title">Speak to an Advisor</p>
                      <p className="advisor-card__text">Book a free, one-to-one consultation with our qualified advisors.</p>
                      <Link to="/health-services" className="btn btn--primary btn--sm">Find out more</Link>
                    </div>
                  </div>
                </div>
              </div>
            </li>

            <li
              className={`header__nav-item header__nav-item--conditions ${activeMenu === 'condition' ? 'header__nav-item--open' : ''}`}
              onPointerEnter={event => { if (event.pointerType === 'mouse' && window.matchMedia('(hover: hover)').matches) hoverPrimaryMenu('condition') }}
              onPointerLeave={closeActiveMenu}
            >
              <button
                className="header__nav-button"
                onClick={() => handleToggleMenu('condition')}
                aria-expanded={activeMenu === 'condition'}
                type="button"
              >
                Shop by Health Concern
                <span className="header__nav-caret">▾</span>
              </button>
              <div className="conditions-panel">
                {catalogError && healthConcerns.length === 0 && <p className="catalog-load-state" role="alert">{catalogError}</p>}
                <div className="conditions-panel__grid">
                  {healthConcerns.map((condition) => (
                    <Link
                      key={condition.slug}
                      to={`/products?health_concern=${encodeURIComponent(condition.slug)}`}
                      onClick={closeMenus}
                      className="conditions-panel__card"
                    >
                      {condition.name}
                    </Link>
                  ))}
                </div>
              </div>
            </li>

            <li
              className={`header__nav-item header__nav-item--brands ${activeMenu === 'brands' ? 'header__nav-item--open' : ''}`}
              onPointerEnter={event => { if (event.pointerType === 'mouse' && window.matchMedia('(hover: hover)').matches) hoverPrimaryMenu('brands') }}
              onPointerLeave={closeActiveMenu}
            >
              <button
                className="header__nav-button"
                onClick={() => handleToggleMenu('brands')}
                aria-expanded={activeMenu === 'brands'}
                type="button"
              >
                Top Brands
                <span className="header__nav-caret">▾</span>
              </button>
              <div className="brands-panel">
                <div className="brands-panel__header">
                  <div>
                    <h4>Brands</h4>
                    <p>Explore our trusted pharmacy and beauty partners.</p>
                  </div>
                  <Link to="/brands" onClick={closeMenus} className="brands-panel__view-all">View all</Link>
                </div>
                {catalogError && brands.length === 0 && <p className="catalog-load-state" role="alert">{catalogError}</p>}
                <BrandDirectory brands={brands} pageSize={24} onSelect={closeMenus} />
              </div>
            </li>
            <li className="header__nav-item" onMouseEnter={closeActiveMenu}>
              <Link to="/offers" className={`header__nav-link${isActive('/offers') ? ' header__nav-link--active' : ''}`} onClick={closeMenus}>Deals</Link>
            </li>
            <li className="header__nav-item" onMouseEnter={closeActiveMenu}>
              <Link to="/prescriptions" className="header__nav-link header__nav-link--cta" onClick={closeMenus}>
                Upload Prescription
              </Link>
            </li>
            <li className="header__nav-item" onMouseEnter={closeActiveMenu}>
              <Link to="/health-services" className={`header__nav-link${isActive('/health-services') ? ' header__nav-link--active' : ''}`} onClick={closeMenus}>Health Services</Link>
            </li>
            {hasPublishedFAQs && (
              <li className="header__nav-item" onMouseEnter={closeActiveMenu}>
                <Link to="/faqs" className={`header__nav-link${isActive('/faqs') ? ' header__nav-link--active' : ''}`} onClick={closeMenus}>FAQs</Link>
              </li>
            )}
          </ul>
        </div>
      </nav>

    </header>
  )
}

export default Header
