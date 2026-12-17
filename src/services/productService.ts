import { apiClient, resolveMediaUrl } from '../lib/apiClient'

export interface Product {
  id: number
  product_id?: number
  variant_id?: number
  sku: string
  slug: string
  name: string
  brand_name: string
  brand_slug: string
  category_name: string
  category_slug: string
  price: string
  original_price: string | null
  final_price: string
  discount_total: string
  active_promotions: unknown[]
  image: string | null
  brand_image?: string | null
  badge: string | null
  short_description: string
  average_rating: number
  review_count: number
  requires_prescription: boolean
  inventory_status: string
  available_quantity: number
  can_purchase: boolean
  has_variants: boolean
  is_active: boolean
}

export interface ProductDetail extends Product {
  brand: { id: number; name: string; slug: string; logo: string | null; image?: string | null }
  category: { id: number; name: string; slug: string }
  gallery: { id: number; image: string; alt_text: string; order: number }[]
  variants: ProductVariant[]
  description: string
  features: string[] | string
  directions: string
  warnings: string
  created_at: string
  updated_at: string
}

export interface ProductVariant {
  regulatory_scope?: string
  prescription_classification?: string
  contraindications?: string
  side_effects?: string
  directions?: string
  warnings?: string
  pil_source_url?: string
  pil_version?: string
  pil_reviewed_at?: string
  storage_instructions?: string
  supply_hold_reason?: string

  average_rating?: number
  review_count?: number
  id: number
  sku: string
  name: string
  price: string
  original_price: string | null
  effective_price?: string
  final_price?: string
  image: string | null
  requires_prescription: boolean
  inventory_status: string | null
  available_quantity: number | null
  can_purchase?: boolean
  stock_source: string | null
  stock_quantity: number | null
  is_active: boolean
}

export interface ProductReview {
  id: number
  user: number
  user_name: string
  rating: number
  comment: string
  is_approved: boolean
  is_verified_purchase: boolean
  created_at: string
}

export interface ProductListResponse {
  results: Product[]
  count: number
  next: string | null
  previous: string | null
}

export interface FetchProductsOptions {
  loadAllPages?: boolean
}

export interface ProductFilters {
  on_offer?: boolean
  category?: string
  subcategory?: string
  brand?: string
  health_concern?: string
  search?: string
  ordering?: string
  page?: number
  page_size?: number
  brands?: string
  min_rating?: number
  min_price?: number
  max_price?: number
  requires_prescription?: boolean
  inventory_status?: string
  stock_source?: string
}

export interface SearchSuggestion {
  text: string
  type: 'product' | 'category'
  id?: number
  slug: string
}

export interface ProductAvailability {
  variant_id?: number
  available_quantity?: number
  product_id: number
  is_available: boolean
  stock_source: string
  quantity: number
  is_low_stock: boolean
  pos_checked?: boolean
  pos_quantity?: number | null
  pos_store_count?: number
}

export interface NavBrand {
  id: number
  name: string
  slug: string
  logo: string | null
}

export interface NavHealthConcern {
  id: number
  name: string
  slug: string
  icon: string
}


function normalizeProduct(product: Product): Product {
  const image = resolveMediaUrl(product.image)
  const brandImage = resolveMediaUrl(product.brand_image)
  return {
    ...product,
    image: image && brandImage && image === brandImage ? null : image,
    brand_image: brandImage,
  }
}

function normalizeProductDetail(product: ProductDetail): ProductDetail {
  const image = resolveMediaUrl(product.image)
  const brandImage = resolveMediaUrl(product.brand_image ?? product.brand?.logo)
  return {
    ...product,
    image: image && brandImage && image === brandImage ? null : image,
    brand_image: brandImage,
    brand: {
      ...product.brand,
      logo: resolveMediaUrl(product.brand?.logo),
      image: resolveMediaUrl(product.brand?.image ?? product.brand?.logo),
    },
    variants: product.variants?.map(variant => ({ ...variant, image: resolveMediaUrl(variant.image) })),
    gallery: Array.isArray(product.gallery)
      ? product.gallery.map((item) => ({ ...item, image: resolveMediaUrl(item.image) || item.image }))
      : [],
  }
}

function extractProductCollection(raw: unknown): { items: Product[]; meta: Record<string, unknown> } {
  const response = raw as { data?: unknown; meta?: Record<string, unknown> }
  const payload = response?.data ?? raw
  const meta = response?.meta ?? {}

  if (Array.isArray(payload)) {
    return { items: payload as Product[], meta }
  }

  if (payload && typeof payload === 'object') {
    const typedPayload = payload as { products?: Product[]; results?: Product[] }
    if (Array.isArray(typedPayload.products)) {
      return { items: typedPayload.products, meta }
    }
    if (Array.isArray(typedPayload.results)) {
      return { items: typedPayload.results, meta }
    }
  }

  return { items: [], meta }
}

export async function fetchProducts(
  filters: ProductFilters = {},
  options: FetchProductsOptions = {},
): Promise<{ data: Product[]; meta: Record<string, unknown> }> {
  const params = Object.fromEntries(
    Object.entries(filters).filter(([, v]) => v !== undefined && v !== '' && v !== null)
  )
  const endpoint = '/products/'

  const res = await apiClient.get(endpoint, { params })
  const firstPage = extractProductCollection(res.data)
  const items = [...firstPage.items]
  let meta = firstPage.meta

  if (options.loadAllPages) {
    let next = typeof meta.next === 'string' ? meta.next : null
    let remainingPages = 99

    while (next && remainingPages > 0) {
      const nextRes = await apiClient.get(next)
      const nextPage = extractProductCollection(nextRes.data)
      items.push(...nextPage.items)
      meta = { ...meta, ...nextPage.meta }
      next = typeof nextPage.meta.next === 'string' ? nextPage.meta.next : null
      remainingPages -= 1
    }

    meta = {
      ...meta,
      total: typeof firstPage.meta.total === 'number' ? firstPage.meta.total : items.length,
      total_pages:
        typeof firstPage.meta.total_pages === 'number'
          ? firstPage.meta.total_pages
          : Math.max(1, Math.ceil(items.length / Math.max(items.length, 1))),
      next: null,
    }
  }

  return { data: items.map(normalizeProduct), meta }
}

export async function fetchProductBySlug(slug: string): Promise<ProductDetail> {
  const res = await apiClient.get(`/products/slug/${slug}/`)
  return normalizeProductDetail(res.data?.data ?? res.data)
}

export async function fetchProductById(id: number): Promise<ProductDetail> {
  const res = await apiClient.get(`/products/${id}/`)
  return normalizeProductDetail(res.data?.data ?? res.data)
}

export async function searchProducts(query: string, filters: ProductFilters = {}): Promise<{ data: Product[]; meta: Record<string, unknown>; facets: unknown }> {
  const params = { q: query, ...filters }
  const res = await apiClient.get('/products/search/', { params })
  return { data: res.data?.data ?? [], meta: res.data?.meta ?? {}, facets: res.data?.facets ?? {} }
}

export async function fetchSuggestions(query: string): Promise<SearchSuggestion[]> {
  if (query.length < 2) return []
  const res = await apiClient.get('/products/search/suggestions/', { params: { q: query } })
  const payload = res.data?.data ?? res.data
  return payload?.suggestions ?? payload ?? []
}

export async function fetchAvailability(productIds: number[], variantIds: number[] = []): Promise<ProductAvailability[]> {
  if (!productIds.length && !variantIds.length) return []
  const res = await apiClient.get('/products/availability/', {
    params: { product_ids: productIds.join(','), ...(variantIds.length ? { variant_ids: variantIds.join(',') } : {}) },
  })
  const payload = res.data?.data ?? res.data
  return payload?.availability ?? payload ?? []
}

export async function fetchCategories(): Promise<unknown[]> {
  const res = await apiClient.get('/products/categories/')
  return res.data?.data ?? []
}

export interface NavSubcategory {
  name: string
  slug: string
}

export interface NavCategoryProduct {
  id: number
  name: string
  slug: string
  requiresPrescription: boolean
}

export interface NavCategory {
  id: number
  name: string
  slug: string
  image: string | null
  description: string
  path: string
  subcategories: NavSubcategory[]
  products: NavCategoryProduct[]
}

export async function fetchNavCategories(): Promise<NavCategory[]> {
  const res = await apiClient.get('/product-categories/')
    const raw: Array<{
      id: number
      name: string
      slug: string
      image: string | null
      description: string
      is_active: boolean
      subcategories?: Array<{ id: number; name: string; slug: string; is_active: boolean }>
      products?: Array<{ id: number; name: string; slug: string; requires_prescription: boolean }>
    }> = Array.isArray(res.data?.data)
      ? res.data.data
      : Array.isArray(res.data?.results)
        ? res.data.results
        : Array.isArray(res.data)
          ? res.data
          : []

  return raw
      .filter((c) => c.is_active)
      .map((c) => ({
        id: c.id,
        name: c.name,
        slug: c.slug,
        image: resolveMediaUrl(c.image),
        description: c.description ?? '',
        path: `/products?category=${c.slug}`,
        subcategories: (c.subcategories ?? [])
          .filter((s) => s.is_active)
          .map((s) => ({ name: s.name, slug: s.slug })),
        products: (c.products ?? []).map((product) => ({
          id: product.id,
          name: product.name,
          slug: product.slug,
          requiresPrescription: product.requires_prescription,
        })),
      }))
}

export async function fetchNavBrands(): Promise<NavBrand[]> {
  const brands: NavBrand[] = []
  let next: string | null = '/brands/'
  const visited = new Set<string>()
  while (next && !visited.has(next)) {
    visited.add(next)
    const res: { data: unknown } = await apiClient.get(next)
    const payload = res.data as { data?: Array<NavBrand & { is_active: boolean }>; results?: Array<NavBrand & { is_active: boolean }>; meta?: { next?: unknown }; next?: unknown }
    const raw: Array<NavBrand & { is_active: boolean }> =
      Array.isArray(payload?.data) ? payload.data
      : Array.isArray(payload?.results) ? payload.results
      : Array.isArray(payload) ? payload : []
    brands.push(...raw.filter((brand) => brand.is_active).map((brand) => ({
      id: brand.id, name: brand.name, slug: brand.slug, logo: resolveMediaUrl(brand.logo),
    })))
    const following: unknown = payload?.meta?.next ?? payload?.next
    next = typeof following === 'string' ? following : null
  }
  return brands
}

export async function fetchNavHealthConcerns(): Promise<NavHealthConcern[]> {
  const concerns: NavHealthConcern[] = []
  let next: string | null = '/health-concerns/'
  const visited = new Set<string>()
  while (next && !visited.has(next)) {
    visited.add(next)
    const res: { data: unknown } = await apiClient.get(next)
    const payload = res.data as { data?: Array<NavHealthConcern & { is_active: boolean }>; results?: Array<NavHealthConcern & { is_active: boolean }>; meta?: { next?: unknown }; next?: unknown }
    const raw: Array<NavHealthConcern & { is_active: boolean }> =
      Array.isArray(payload?.data) ? payload.data
      : Array.isArray(payload?.results) ? payload.results
      : Array.isArray(payload) ? payload : []
    concerns.push(...raw.filter((c) => c.is_active).map((c) => ({ id: c.id, name: c.name, slug: c.slug, icon: c.icon ?? '' })))
    const following: unknown = payload?.meta?.next ?? payload?.next
    next = typeof following === 'string' ? following : null
  }
  return concerns
}

export interface PublicBrand {
  id: number
  name: string
  slug: string
  logo: string | null
  description: string | null
}

export interface PublicBanner {
  id: number
  title: string
  message: string
  link: string | null
  image: string | null
  category: number | null
  category_slug: string | null
  category_name: string | null
  target_url: string
  placement: string
  sort_order: number
  status: 'active' | 'inactive'
}

type RawBanner = Partial<PublicBanner> & {
  image_url?: string | null
  banner_image?: string | null
  redirect_url?: string | null
  url?: string | null
  is_active?: boolean
}

function getBannerTargetUrl(banner: Partial<PublicBanner> & RawBanner): string {
  if (banner.category_slug) return `/products?category=${encodeURIComponent(banner.category_slug)}`
  return banner.target_url || banner.link || banner.redirect_url || banner.url || ''
}

function extractBannerCollection(raw: unknown): PublicBanner[] {
  if (Array.isArray(raw)) return raw as PublicBanner[]
  if (!raw || typeof raw !== 'object') return []

  const payload = raw as {
    data?: unknown
    results?: PublicBanner[]
    banners?: PublicBanner[]
  }

  if (Array.isArray(payload.results)) return payload.results
  if (Array.isArray(payload.banners)) return payload.banners
  if (Array.isArray(payload.data)) return payload.data as PublicBanner[]

  if (payload.data && typeof payload.data === 'object') {
    const nested = payload.data as { results?: PublicBanner[]; banners?: PublicBanner[] }
    if (Array.isArray(nested.results)) return nested.results
    if (Array.isArray(nested.banners)) return nested.banners
  }

  return []
}

export async function fetchBrands(): Promise<unknown[]> {
  const res = await apiClient.get('/products/brands/')
  return res.data?.data ?? []
}

export async function fetchBrandBySlug(slug: string): Promise<PublicBrand | null> {
  try {
    const res = await apiClient.get('/products/brands/', { params: { slug } })
    const list: PublicBrand[] = res.data?.results ?? res.data?.data ?? res.data ?? []
    const found = list.find((b) => b.slug === slug) ?? null
    return found ? { ...found, logo: resolveMediaUrl(found.logo) } : null
  } catch {
    return null
  }
}

export async function fetchFeaturedProducts(collection?: 'home_top_rated'): Promise<Product[]> {
  const res = await apiClient.get('/products/featured/', {
    params: { page_size: collection ? 8 : 12, ...(collection ? { collection } : {}) },
  })
  const payload = res.data?.data ?? res.data
  if (Array.isArray(payload)) return payload.map(normalizeProduct)
  if (Array.isArray(payload?.results)) return payload.results.map(normalizeProduct)
  return []
}

export async function fetchBanners(): Promise<PublicBanner[]> {
  const res = await apiClient.get('/banners/')
  const items = extractBannerCollection(res.data)
  return items.map((banner) => ({
    ...banner,
    title: banner.title || '',
    message: banner.message || '',
    link: banner.link || (banner as RawBanner).redirect_url || (banner as RawBanner).url || null,
    target_url: getBannerTargetUrl(banner as RawBanner),
    image: resolveMediaUrl(banner.image || (banner as RawBanner).image_url || (banner as RawBanner).banner_image),
    placement: banner.placement || 'home_hero',
    sort_order: Number.isFinite(Number(banner.sort_order)) ? Number(banner.sort_order) : 0,
    status: String(banner.status || ((banner as RawBanner).is_active === false ? 'inactive' : 'active')).toLowerCase() === 'inactive'
      ? 'inactive'
      : 'active',
  }))
}

export async function fetchProductReviews(productId: number): Promise<ProductReview[]> {
  const res = await apiClient.get(`/variants/${productId}/reviews/`)
  return res.data?.data ?? []
}

export async function submitProductReview(productId: number, payload: { rating: number; comment: string }): Promise<ProductReview> {
  const res = await apiClient.post(`/variants/${productId}/reviews/`, payload)
  return res.data?.data ?? res.data
}

export async function toggleWishlist(productId: number): Promise<unknown> {
  const res = await apiClient.post('/wishlist/', { product_id: productId })
  return res.data?.data ?? res.data
}

export async function fetchWishlist(): Promise<unknown[]> {
  const res = await apiClient.get('/wishlist/')
  return res.data?.data ?? []
}

export async function removeFromWishlist(id: number): Promise<void> {
  await apiClient.delete(`/wishlist/${id}/`)
}
