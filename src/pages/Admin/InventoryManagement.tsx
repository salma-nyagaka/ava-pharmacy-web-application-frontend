import LowStockThresholdInput from '../../components/LowStockThresholdInput'
import AdminKpiStats from '../../components/AdminKpiStats'
import Dialog from '../../components/Dialog/Dialog'
import { useEffect, useState, useRef } from 'react'
import { useSearchParams } from 'react-router-dom'
import { adminProductService, ApiInventoryProduct, ApiPosProductOption, ApiProduct, ApiProductVariant } from '../../services/adminProductService'
import '../../styles/admin/AdminShared.css'
import '../../styles/admin/InventoryManagement.css'
import '../../styles/admin/shared/AdminEntityManagement.css'

const PAGE_SIZE = 10

type InventoryStatusFilter = 'all' | 'in_stock' | 'low_stock' | 'backorder' | 'out_of_stock' | 'inactive'
type SortField = 'created_at' | 'managed_stock' | 'pos_stock' | 'sellable_quantity'
type SortDirection = 'asc' | 'desc'

type VariantDraft = {
  inventory_id?: number
  id: number
  name: string
  sku: string
  barcode: string
  pos_product_id: string
  strength: string
  dosage_instructions: string
  directions: string
  warnings: string
  price: string
  attributes: Record<string, unknown>
  stock_source: ApiProductVariant['stock_source']
  is_active: boolean
  stock_quantity: string
  low_stock_threshold: string
  allow_backorder: boolean
  max_backorder_quantity: string
  has_stock_information: boolean
  batch_summary: string
}

type NewStockFieldErrorKey =
  | 'product'
  | 'store_id'
  | 'name'
  | 'sku'
  | 'barcode'
  | 'strength'
  | 'pos_product_id'
  | 'image'
  | 'dose'
  | 'frequency'
  | 'directions'
  | 'warnings'
  | 'price'
  | 'stock_quantity'
  | 'low_stock_threshold'

type AdjustFieldErrorKey = 'branchStock' | 'branchThreshold' | 'branchMaxBackorder' | string

function getInventoryItem(product: ApiInventoryProduct, location: 'branch' | 'warehouse') {
  return product.inventories?.find((inventory) => inventory.location === location)
}

function getInventoryQuantity(product: ApiInventoryProduct, location: 'branch' | 'warehouse') {
  return getInventoryItem(product, location)?.stock_quantity ?? 0
}

function getInventoryThreshold(product: ApiInventoryProduct, location: 'branch' | 'warehouse') {
  return getInventoryItem(product, location)?.low_stock_threshold ?? 0
}

function getInventoryAllowBackorder(product: ApiInventoryProduct, location: 'branch' | 'warehouse') {
  return getInventoryItem(product, location)?.allow_backorder ?? false
}

function getInventoryMaxBackorder(product: ApiInventoryProduct, location: 'branch' | 'warehouse') {
  return getInventoryItem(product, location)?.max_backorder_quantity ?? 0
}

function isVariantManaged(product: ApiInventoryProduct) {
  void product
  return true
}

function getInventoryStatus(product: ApiInventoryProduct) {
  return product.inventory_status ?? 'no_stock_info'
}

function formatStatusLabel(status: string): string {
  if (status === 'in_stock') return 'In Stock'
  if (status === 'low_stock') return 'Low Stock'
  if (status === 'backorder') return 'Backorder'
  if (status === 'inactive') return 'Inactive'
  if (status === 'no_stock_info') return 'No Stock Info'
  return 'Out of Stock'
}

function getStatusClass(status: string): string {
  if (status === 'in_stock') return 'admin-status admin-status--success'
  if (status === 'low_stock' || status === 'backorder') return 'admin-status admin-status--warning'
  if (status === 'no_stock_info') return 'admin-status'
  return 'admin-status admin-status--danger'
}

function formatStockSource(value: ApiInventoryProduct['stock_source']): string {
  if (!value) return 'No stock info'
  if (value === 'branch') return 'Main Shop'
  if (value === 'warehouse') return 'POS Store'
  return 'Out of Stock'
}

function formatVariantStockSource(value: ApiProductVariant['stock_source']): string {
  if (!value) return 'No stock info'
  if (value === 'branch') return 'Main Shop'
  if (value === 'warehouse') return 'POS-backed'
  return 'Out of Stock'
}

function formatDateTime(value?: string | null): string {
  if (!value) return '-'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '-' : date.toLocaleString()
}

function formatDate(value?: string | null): string {
  if (!value) return 'No expiry'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? 'No expiry' : date.toLocaleDateString('en-KE')
}

function formatVariantBatchSummary(variant: ApiProductVariant): string {
  const batches = variant.inventories ?? []
  if (batches.length === 0) return 'No stock information saved'
  return batches
    .filter((inventory) => inventory.stock_quantity > 0 || inventory.batch_number || inventory.expiry_date)
    .slice(0, 3)
    .map((inventory) => {
      const label = inventory.batch_number || 'Default batch'
      const location = inventory.store?.name || (inventory.location === 'branch' ? 'Main Shop' : 'POS Store')
      return `${label} · ${inventory.stock_quantity} at ${location} · exp ${formatDate(inventory.expiry_date)}`
    })
    .join(' | ') || 'No stock in batches'
}

function formatPosSync(product: ApiInventoryProduct): string {
  if (product.stock_source !== 'warehouse') return 'Not POS-backed'
  const lastSync = product.inventories?.find((inventory) => inventory.location === 'warehouse')?.last_synced_at
  return lastSync ? `Synced · ${formatDateTime(lastSync)}` : 'POS-backed variant'
}

function getManagedStock(product: ApiInventoryProduct): number {
  return product.stock_quantity ?? 0
}

function getPosManagedQuantity(product: ApiInventoryProduct): number {
  return product.stock_source === 'warehouse' ? product.stock_quantity ?? 0 : 0
}

function getSellableQuantity(product: ApiInventoryProduct): number {
  return product.available_quantity ?? product.stock_quantity ?? 0
}

function formatBackorderSummary(product: ApiInventoryProduct): string {
  if (product.allow_backorder === null) return 'No stock info'
  if (!product.allow_backorder) return 'No'
  return `Yes · Max ${product.max_backorder_quantity ?? 0}`
}

function createVariantDraft(variant: ApiProductVariant): VariantDraft {
  const hasStockInformation = Boolean((variant.inventories ?? []).length)
  return {
    inventory_id: variant.inventories?.length === 1 ? variant.inventories[0].id : undefined,
    id: variant.id,
    name: variant.name,
    sku: variant.sku ?? '',
    barcode: variant.barcode ?? '',
    pos_product_id: variant.pos_product_id ?? '',
    strength: variant.strength ?? '',
    dosage_instructions: variant.dosage_instructions ?? '',
    directions: variant.directions ?? '',
    warnings: variant.warnings ?? '',
    price: variant.price ?? variant.effective_price ?? '',
    attributes: variant.attributes ?? {},
    stock_source: variant.stock_source,
    is_active: Boolean(variant.is_active),
    stock_quantity: variant.stock_quantity === null ? '' : String(variant.stock_quantity ?? 0),
    low_stock_threshold: variant.low_stock_threshold === null ? '' : String(variant.low_stock_threshold ?? 0),
    allow_backorder: Boolean(variant.allow_backorder),
    max_backorder_quantity: String(variant.max_backorder_quantity ?? 0),
    has_stock_information: hasStockInformation,
    batch_summary: formatVariantBatchSummary(variant),
  }
}

function parseNonNegativeInteger(value: string): number {
  return Math.max(0, Number.parseInt(value, 10) || 0)
}

function isNonNegativeIntegerInput(value: string): boolean {
  const trimmed = value.trim()
  if (!trimmed) return false
  const numberValue = Number(trimmed)
  return Number.isInteger(numberValue) && numberValue >= 0
}

function isPositiveIntegerInput(value: string): boolean {
  const trimmed = value.trim()
  if (!trimmed) return false
  const numberValue = Number(trimmed)
  return Number.isInteger(numberValue) && numberValue > 0
}

function isPositiveNumberInput(value: string): boolean {
  const trimmed = value.trim()
  if (!trimmed) return false
  const numberValue = Number(trimmed)
  return Number.isFinite(numberValue) && numberValue > 0
}

function isNonNegativeNumberInput(value: string): boolean {
  const trimmed = value.trim()
  if (!trimmed) return false
  const numberValue = Number(trimmed)
  return Number.isFinite(numberValue) && numberValue >= 0
}

function getApiFieldDetails(error: unknown): Record<string, string[] | string> | null {
  type ApiErr = {
    response?: {
      data?: {
        error?: {
          message?: string
          details?: unknown
        }
        errors?: {
          details?: unknown
        }
      }
    }
  }

  const responseData = (error as ApiErr)?.response?.data
  const candidates = [
    responseData?.error?.details,
    responseData?.errors?.details,
    responseData?.error?.details &&
      typeof responseData.error.details === 'object' &&
      !Array.isArray(responseData.error.details) &&
      'errors' in responseData.error.details
      ? (responseData.error.details as { errors?: { details?: unknown } }).errors?.details
      : null,
  ]

  for (const candidate of candidates) {
    if (candidate && typeof candidate === 'object' && !Array.isArray(candidate)) {
      return candidate as Record<string, string[] | string>
    }
  }

  return null
}

function getApiErrorMessage(error: unknown, fallback: string): string {
  type ApiErr = { response?: { data?: { error?: { message?: string }; message?: string } } }
  return (error as ApiErr)?.response?.data?.error?.message ?? (error as ApiErr)?.response?.data?.message ?? fallback
}

function getVariantDraftQuantity(draft: VariantDraft): number {
  return parseNonNegativeInteger(draft.stock_quantity)
}

function getVariantDraftThreshold(draft: VariantDraft): number {
  return parseNonNegativeInteger(draft.low_stock_threshold)
}

function getVariantDraftMaxBackorder(draft: VariantDraft): number {
  return parseNonNegativeInteger(draft.max_backorder_quantity)
}

function getVariantDraftAvailableQuantity(draft: VariantDraft): number {
  const stockQuantity = getVariantDraftQuantity(draft)
  if (!draft.allow_backorder) return stockQuantity
  return stockQuantity + getVariantDraftMaxBackorder(draft)
}

function getVariantDraftStatus(draft: VariantDraft): string {
  if (!draft.has_stock_information) return 'no_stock_info'
  if (!draft.is_active) return 'inactive'
  const stockQuantity = getVariantDraftQuantity(draft)
  if (stockQuantity === 0) return draft.allow_backorder ? 'backorder' : 'out_of_stock'
  if (stockQuantity <= getVariantDraftThreshold(draft)) return 'low_stock'
  return 'in_stock'
}

function formatVariantAttributes(attributes: Record<string, unknown>): string {
  const entries = Object.entries(attributes ?? {}).filter(([, value]) => value !== null && value !== '')
  if (entries.length === 0) return 'No attributes'
  return entries.map(([key, value]) => `${key}: ${String(value)}`).join(' · ')
}

function InventoryManagement({ embedded = false }: { embedded?: boolean }) {
  const [searchParams, setSearchParams] = useSearchParams()

  const inventoryRequest = useRef(0)
  const [inventoryStats, setInventoryStats] = useState({ total: 0, in_stock: 0, low_stock: 0, backorder: 0, out_of_stock: 0, inactive: 0 })
  const [inventoryTotal, setInventoryTotal] = useState(0)
  const [inventory, setInventory] = useState<ApiInventoryProduct[]>([])
  const [parentProductSearch, setParentProductSearch] = useState('')
  const [parentProducts, setParentProducts] = useState<ApiProduct[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [searchTerm, setSearchTerm] = useState('')
  const [prescriptionFilter, setPrescriptionFilter] = useState('all')
  const [selectedStatus, setSelectedStatus] = useState<InventoryStatusFilter>('all')
  const [sortField, setSortField] = useState<SortField>('created_at')
  const [sortDirection, setSortDirection] = useState<SortDirection>('desc')
  const [currentPage, setCurrentPage] = useState(1)
  const [adjustItem, setAdjustItem] = useState<ApiInventoryProduct | null>(null)
  const [branchStock, setBranchStock] = useState('0')
  const [branchThreshold, setBranchThreshold] = useState('5')
  const [branchAllowBackorder, setBranchAllowBackorder] = useState(false)
  const [branchMaxBackorder, setBranchMaxBackorder] = useState('0')
  const [variantDrafts, setVariantDrafts] = useState<VariantDraft[]>([])
  const [adjustError, setAdjustError] = useState('')
  const [adjustFieldErrors, setAdjustFieldErrors] = useState<Partial<Record<AdjustFieldErrorKey, string>>>({})
  const [adjustSaving, setAdjustSaving] = useState(false)
  const [showNewStockModal, setShowNewStockModal] = useState(false)
  const [newItemStore, setNewItemStore] = useState('')
  const [itemStores, setItemStores] = useState<{ id: number; name: string }[]>([])
  const [newStockProductId, setNewStockProductId] = useState<number | ''>('')
  const [newVariantName, setNewVariantName] = useState('')
  const [newVariantSku, setNewVariantSku] = useState('')
  const [newVariantBarcode, setNewVariantBarcode] = useState('')
  const [newVariantStrength, setNewVariantStrength] = useState('')
  const [newVariantDosageAmount, setNewVariantDosageAmount] = useState('')
  const [newVariantDosageQuantity, setNewVariantDosageQuantity] = useState('')
  const [newVariantDirections, setNewVariantDirections] = useState('')
  const [newVariantWarnings, setNewVariantWarnings] = useState('')
  const [newVariantPosProductId, setNewVariantPosProductId] = useState('')
  const [newVariantImageFile, setNewVariantImageFile] = useState<File | null>(null)
  const [newVariantPrice, setNewVariantPrice] = useState('')
  const [newVariantStockQuantity, setNewVariantStockQuantity] = useState('0')
  const [newVariantLowStockThreshold, setNewVariantLowStockThreshold] = useState('5')
  const [newStockError, setNewStockError] = useState('')
  const [newStockFieldErrors, setNewStockFieldErrors] = useState<Partial<Record<NewStockFieldErrorKey, string>>>({})
  const [newStockSaving, setNewStockSaving] = useState(false)
  const [posOptions, setPosOptions] = useState<ApiPosProductOption[]>([])
  const [posSyncingIds, setPosSyncingIds] = useState<Record<number, boolean>>({})
  const [posSyncError, setPosSyncError] = useState('')
  const [autoOpenedProductId, setAutoOpenedProductId] = useState<number | null>(null)

  const filterProductId = searchParams.get('product')

  useEffect(() => { void adminProductService.listStores().then(setItemStores).catch(() => {}) }, [])

  const closeAdjustModal = () => {
    if (adjustSaving) return
    setAdjustItem(null)
    setVariantDrafts([])
    setAdjustError('')
    setAdjustFieldErrors({})
    setPosSyncError('')
  }

  const populateAdjustForm = (item: ApiInventoryProduct) => {
    setAdjustItem(item)
    setBranchStock(String(getInventoryQuantity(item, 'branch')))
    setBranchThreshold(String(getInventoryThreshold(item, 'branch')))
    setBranchAllowBackorder(getInventoryAllowBackorder(item, 'branch'))
    setBranchMaxBackorder(String(getInventoryMaxBackorder(item, 'branch')))
    setVariantDrafts([createVariantDraft(item)])
    setAdjustError('')
    setAdjustFieldErrors({})
    setPosSyncError('')
  }

  useEffect(() => {
    setAutoOpenedProductId(null)
    if (filterProductId) {
      setSearchTerm('')
      setSelectedStatus('all')
    }
  }, [filterProductId])

  useEffect(() => {
    const timer = window.setTimeout(() => { void loadInventory() }, 250)
    return () => { window.clearTimeout(timer); inventoryRequest.current += 1 }
  }, [filterProductId, searchTerm, selectedStatus, prescriptionFilter, currentPage, sortField, sortDirection])

  useEffect(() => {
    let cancelled = false
    const timer = window.setTimeout(() => {
      void Promise.all([adminProductService.listProductOptions(parentProductSearch), filterProductId ? adminProductService.getProduct(Number(filterProductId)) : Promise.resolve(null)]).then(([products, focused]) => {
        if (cancelled) return
        const options = focused ? [focused, ...products.filter(product => product.id !== focused.id)] : products
        setParentProducts(options.filter(product => product.is_active))
      }).catch(() => { if (!cancelled) setParentProducts([]) })
    }, 250)
    return () => { cancelled = true; window.clearTimeout(timer) }
  }, [parentProductSearch, filterProductId])

  useEffect(() => {
    if (!showNewStockModal || !newStockProductId) { setPosOptions([]); return }
    let cancelled = false
    void adminProductService.listPosProductOptions(Number(newStockProductId)).then(options => {
      if (!cancelled) setPosOptions(options)
    }).catch(() => { if (!cancelled) setPosOptions([]) })
    return () => { cancelled = true }
  }, [showNewStockModal, newStockProductId])

  useEffect(() => {
    if (searchParams.get('new_stock') !== '1' || !filterProductId) return
    const target = parentProducts.find(product => product.id === Number(filterProductId))
    if (!target) return
    setNewStockProductId(target.id)
    setShowNewStockModal(true)
    const next = new URLSearchParams(searchParams); next.delete('new_stock'); setSearchParams(next, { replace: true })
  }, [parentProducts, filterProductId, searchParams, setSearchParams])

  async function loadInventory() {
    const request = ++inventoryRequest.current
    setLoading(true)
    setError('')
    try {
      const orderField = { created_at: 'created_at', managed_stock: 'branch_stock_quantity', pos_stock: 'warehouse_stock_quantity', sellable_quantity: 'stock_quantity' }[sortField]
      const params: Record<string, string> = {
        page: String(currentPage), page_size: String(PAGE_SIZE), search: searchTerm,
        ordering: `${sortDirection === 'desc' ? '-' : ''}${orderField}`,
      }
      if (filterProductId) params.product_id = filterProductId
      if (selectedStatus !== 'all') params.inventory_status = selectedStatus
      if (prescriptionFilter !== 'all') params.requires_prescription = prescriptionFilter
      const [{ items, total }, stats] = await Promise.all([adminProductService.listInventoryPage(params), adminProductService.getCatalogStats()])
      if (request !== inventoryRequest.current) return
      setInventory(items)
      setInventoryTotal(total)
      setInventoryStats(stats.inventory)

      if (filterProductId && searchParams.get('edit_stock') === '1') {
        const targetId = Number(filterProductId)
        const match = items.find((product) => product.product_id === targetId || product.id === targetId)
        if (match && autoOpenedProductId !== targetId) {
          populateAdjustForm(match)
          setAutoOpenedProductId(targetId)
        }
      }
    } catch {
      if (request !== inventoryRequest.current) return
      setError(filterProductId ? 'Failed to load stock for the selected product.' : 'Failed to load inventory.')
    } finally {
      if (request === inventoryRequest.current) setLoading(false)
    }
  }

  async function refreshInventoryItem(productId: number) {
    const items = await adminProductService.listInventory({ product_id: String(productId) })
    if (items.length === 0) return []

    await loadInventory()

    return items
  }

  const resetNewStockForm = () => {
    setNewVariantName('')
    setNewVariantSku('')
    setNewVariantBarcode('')
    setNewVariantStrength('')
    setNewVariantDosageAmount('')
    setNewVariantDosageQuantity('')
    setNewVariantDirections('')
    setNewVariantWarnings('')
    setNewVariantPosProductId('')
    setNewVariantImageFile(null)
    setNewVariantPrice('')
    setNewVariantStockQuantity('0')
    setNewVariantLowStockThreshold('5')
    setNewStockError('')
    setNewStockFieldErrors({})
  }

  const sortedInventory = inventory

  useEffect(() => {
    setCurrentPage(1)
  }, [searchTerm, selectedStatus, prescriptionFilter, sortField, sortDirection, filterProductId])

  const totalPages = Math.max(1, Math.ceil(inventoryTotal / PAGE_SIZE))
  const startIndex = (currentPage - 1) * PAGE_SIZE
  const pagedInventory = sortedInventory

  const handleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDirection((current) => (current === 'asc' ? 'desc' : 'asc'))
      return
    }
    setSortField(field)
    setSortDirection(field === 'sellable_quantity' ? 'desc' : 'asc')
  }

  const getSortIndicator = (field: SortField) => {
    if (sortField !== field) return '↕'
    return sortDirection === 'asc' ? '↑' : '↓'
  }

  const handleVariantDraftChange = (variantId: number, patch: Partial<VariantDraft>) => {
    const stockFields: Array<keyof VariantDraft> = ['stock_quantity', 'low_stock_threshold', 'allow_backorder', 'max_backorder_quantity']
    const touchesStock = stockFields.some((field) => Object.prototype.hasOwnProperty.call(patch, field))
    setVariantDrafts((prev) => prev.map((draft) => (draft.id === variantId ? { ...draft, ...patch, has_stock_information: touchesStock ? true : draft.has_stock_information } : draft)))
    setAdjustFieldErrors((prev) => {
      const next = { ...prev }
      if ('stock_quantity' in patch) delete next[`variant-${variantId}-stock_quantity`]
      if ('low_stock_threshold' in patch) delete next[`variant-${variantId}-low_stock_threshold`]
      if ('max_backorder_quantity' in patch) delete next[`variant-${variantId}-max_backorder_quantity`]
      if ('allow_backorder' in patch) delete next[`variant-${variantId}-max_backorder_quantity`]
      return next
    })
  }

  const clearNewStockFieldError = (field: NewStockFieldErrorKey) => {
    setNewStockFieldErrors((prev) => {
      if (!prev[field]) return prev
      const next = { ...prev }
      delete next[field]
      return next
    })
  }

  const clearAdjustFieldError = (field: AdjustFieldErrorKey) => {
    setAdjustFieldErrors((prev) => {
      if (!prev[field]) return prev
      const next = { ...prev }
      delete next[field]
      return next
    })
  }

  const handleAdjustOpen = (item: ApiInventoryProduct) => {
    if (embedded) { setSearchParams({ view: 'stock', product: String(item.product_id) }); return }
    populateAdjustForm(item)
  }

  const closeNewStockModal = () => {
    if (newStockSaving) return
    setShowNewStockModal(false)
    setNewStockProductId('')
    resetNewStockForm()
  }

  const handleNewStockOpen = (item?: ApiInventoryProduct | null) => {
    const initialItem = item ?? focusedProduct ?? sortedInventory[0] ?? inventory[0] ?? null
    setNewStockProductId(initialItem?.product_id ?? parentProducts[0]?.id ?? '')
    resetNewStockForm()
    setShowNewStockModal(true)
  }

  const handleNewStockSave = async () => {
    const selectedProduct = parentProducts.find((item) => item.id === Number(newStockProductId))
    const fieldErrors: Partial<Record<NewStockFieldErrorKey, string>> = {}

    if (!selectedProduct) {
      fieldErrors.product = 'Select an item to copy its catalog details.'
    }
    if (!newVariantName.trim()) {
      fieldErrors.name = 'Variant name is required.'
    }
    if (!newVariantBarcode.trim()) {
      fieldErrors.barcode = 'Barcode is required.'
    }
    if (!newVariantStrength.trim()) {
      fieldErrors.strength = 'Strength is required.'
    }
    if (!newVariantImageFile) {
      fieldErrors.image = 'Variant image is required.'
    }
    if (!isPositiveNumberInput(newVariantDosageAmount)) {
      fieldErrors.dose = 'Enter a dose greater than 0.'
    }
    if (!isPositiveNumberInput(newVariantDosageQuantity)) {
      fieldErrors.frequency = 'Enter a frequency greater than 0.'
    }
    if (!newVariantDirections.trim()) {
      fieldErrors.directions = 'Directions are required.'
    }
    if (!newVariantWarnings.trim()) {
      fieldErrors.warnings = 'Warnings are required.'
    }

    const priceValue = Number(newVariantPrice)
    if (!isNonNegativeNumberInput(newVariantPrice)) {
      fieldErrors.price = 'Enter a valid selling price.'
    }
    if (!isNonNegativeIntegerInput(newVariantStockQuantity)) {
      fieldErrors.stock_quantity = 'Enter a valid opening stock quantity.'
    }
    if (!isNonNegativeIntegerInput(newVariantLowStockThreshold)) {
      fieldErrors.low_stock_threshold = 'Enter a whole number of 0 or more for the low-stock threshold.'
    }

    if (Object.keys(fieldErrors).length > 0 || !selectedProduct) {
      setNewStockFieldErrors(fieldErrors)
      setNewStockError('')
      return
    }

    setNewStockSaving(true)
    setNewStockError('')
    setNewStockFieldErrors({})
    try {
      const dosageInstructionValue = (() => {
        const amount = newVariantDosageAmount.trim()
        const quantity = newVariantDosageQuantity.trim()
        if (amount && quantity) return `${amount} x ${quantity}`
        if (amount) return amount
        if (quantity) return quantity
        return ''
      })()

      const payload = new FormData()
      payload.append('name', newVariantName.trim())
      if (newVariantSku.trim()) {
        payload.append('sku', newVariantSku.trim())
      }
      payload.append('barcode', newVariantBarcode.trim())
      payload.append('pos_product_id', newVariantPosProductId)
      payload.append('strength', newVariantStrength.trim())
      payload.append('dosage_instructions', dosageInstructionValue)
      payload.append('directions', newVariantDirections.trim())
      payload.append('warnings', newVariantWarnings.trim())
      payload.append('price', String(priceValue))
      payload.append('stock_quantity', String(parseNonNegativeInteger(newVariantStockQuantity)))
      payload.append('low_stock_threshold', String(parseNonNegativeInteger(newVariantLowStockThreshold)))
      payload.append('is_active', 'true')
      if (newVariantImageFile) {
        payload.append('image', newVariantImageFile)
      }

      if (Number(newVariantStockQuantity) > 0 && !newItemStore) { setNewStockError('Select the store that owns the opening stock.'); return }
      const exactItem = { name: newVariantName.trim(), sku: newVariantSku.trim(), barcode: newVariantBarcode.trim(), strength: newVariantStrength.trim(), pos_product_id: newVariantPosProductId.trim(), dosage_instructions: dosageInstructionValue, directions: newVariantDirections.trim(), warnings: newVariantWarnings.trim(), price: priceValue, stock_quantity: parseNonNegativeInteger(newVariantStockQuantity), low_stock_threshold: parseNonNegativeInteger(newVariantLowStockThreshold), store_id: newItemStore ? Number(newItemStore) : undefined }
      for (const field of ['sku','barcode','strength','pos_product_id','dosage_instructions','directions','warnings','price','stock_quantity','low_stock_threshold']) payload.delete(field)
      payload.append('item', JSON.stringify(exactItem))
      if (selectedProduct.brand?.id) payload.append('brand_id', String(selectedProduct.brand.id))
      if (typeof selectedProduct.category === 'number') payload.append('category_id', String(selectedProduct.category))
      const createdItem = await adminProductService.createProduct(payload)
      const refreshed = await refreshInventoryItem(createdItem.id)
      const refreshedVariant = refreshed.find((item) => item.product_id === selectedProduct.id)
      if (refreshedVariant && adjustItem?.product_id === selectedProduct.id) {
        populateAdjustForm(refreshedVariant)
      }
      setSearchTerm('')
      setSelectedStatus('all')
      setSortField('sellable_quantity')
      setSortDirection('desc')
      setCurrentPage(1)
      closeNewStockModal()
    } catch (err: unknown) {
      const apiDetails = getApiFieldDetails(err)
      if (apiDetails) {
        const aliases: Record<string, NewStockFieldErrorKey> = {
          product: 'product',
          product_id: 'product',
          name: 'name',
          barcode: 'barcode',
          strength: 'strength',
          pos_product_id: 'pos_product_id',
          image: 'image',
          dosage_instructions: 'dose',
          dosage_amount: 'dose',
          dose: 'dose',
          dosage_quantity: 'frequency',
          frequency: 'frequency',
          directions: 'directions',
          warnings: 'warnings',
          price: 'price',
          stock_quantity: 'stock_quantity',
          low_stock_threshold: 'low_stock_threshold',
        }
        const apiFieldErrors: Partial<Record<NewStockFieldErrorKey, string>> = {}
        const genericMessages: string[] = []
        Object.entries(apiDetails).forEach(([field, value]) => {
          const message = Array.isArray(value) ? value.join(', ') : String(value)
          const fieldKey = aliases[field]
          if (fieldKey) apiFieldErrors[fieldKey] = message
          else genericMessages.push(`${field}: ${message}`)
        })
        setNewStockFieldErrors(apiFieldErrors)
        setNewStockError(genericMessages.join(' · '))
      } else {
        setNewStockError(getApiErrorMessage(err, 'Failed to create stock for this variant.'))
      }
    } finally {
      setNewStockSaving(false)
    }
  }

  const handleAdjustSave = async () => {
    if (!adjustItem) return

    if (isVariantManaged(adjustItem)) {
      if (variantDrafts.length === 0) {
        setAdjustError('Use New Stock to create a variant before managing stock here.')
        setAdjustFieldErrors({})
        return
      }

      const nextFieldErrors: Partial<Record<AdjustFieldErrorKey, string>> = {}
      const variantUpdates = []
      for (const draft of variantDrafts) {
        if ((adjustItem.inventories?.length ?? 0) > 1 && !draft.inventory_id) {
          setAdjustError('Select the store and batch to adjust.')
          return
        }
        const stockKey = `variant-${draft.id}-stock_quantity`
        const thresholdKey = `variant-${draft.id}-low_stock_threshold`
        const backorderKey = `variant-${draft.id}-max_backorder_quantity`

        if (!isNonNegativeIntegerInput(draft.stock_quantity)) {
          nextFieldErrors[stockKey] = 'Enter a valid available stock quantity.'
        }
        if (!isNonNegativeIntegerInput(draft.low_stock_threshold)) {
          nextFieldErrors[thresholdKey] = 'Enter a whole number of 0 or more for the low-stock threshold.'
        }
        if (draft.allow_backorder && !isPositiveIntegerInput(draft.max_backorder_quantity)) {
          nextFieldErrors[backorderKey] = 'Enter a max backorder quantity greater than 0.'
        }

        const stockQuantity = getVariantDraftQuantity(draft)
        const lowStockThreshold = getVariantDraftThreshold(draft)
        const maxBackorderQuantity = draft.allow_backorder ? getVariantDraftMaxBackorder(draft) : 0

        const row = adjustItem.inventories?.find((entry) => entry.id === draft.inventory_id)
        const values = { stock_quantity: stockQuantity, low_stock_threshold: lowStockThreshold,
          allow_backorder: draft.allow_backorder, max_backorder_quantity: maxBackorderQuantity }
        const payload = row ? {
          [row.location === 'warehouse' ? 'warehouse_inventory' : 'branch_inventory']: {
            ...values, store_listing_id: row.store_listing_id, batch_number: row.batch_number,
          },
        } : values
        variantUpdates.push({ variantId: draft.id, payload })
      }

      if (Object.keys(nextFieldErrors).length > 0) {
        setAdjustFieldErrors(nextFieldErrors)
        setAdjustError('')
        return
      }

      setAdjustSaving(true)
      setAdjustError('')
      setAdjustFieldErrors({})
      try {
        await Promise.all(
          variantUpdates.map((update) =>
            adminProductService.updateProductVariant(adjustItem.product_id, update.variantId, update.payload),
          ),
        )
        await refreshInventoryItem(adjustItem.product_id)
        closeAdjustModal()
      } catch (err: unknown) {
        setAdjustError(getApiErrorMessage(err, 'Failed to save variant stock changes.'))
      } finally {
        setAdjustSaving(false)
      }
      return
    }

    const branchFieldErrors: Partial<Record<AdjustFieldErrorKey, string>> = {}
    if (!isNonNegativeIntegerInput(branchStock)) {
      branchFieldErrors.branchStock = 'Enter a valid available stock quantity.'
    }
    if (!isNonNegativeIntegerInput(branchThreshold)) {
      branchFieldErrors.branchThreshold = 'Enter a whole number of 0 or more for the low-stock threshold.'
    }
    if (branchAllowBackorder && !isPositiveIntegerInput(branchMaxBackorder)) {
      branchFieldErrors.branchMaxBackorder = 'Enter a max backorder quantity greater than 0.'
    }

    if (Object.keys(branchFieldErrors).length > 0) {
      setAdjustFieldErrors(branchFieldErrors)
      setAdjustError('')
      return
    }

    const branchPayload = {
      stock_quantity: parseNonNegativeInteger(branchStock),
      low_stock_threshold: parseNonNegativeInteger(branchThreshold),
      allow_backorder: branchAllowBackorder,
      max_backorder_quantity: branchAllowBackorder ? parseNonNegativeInteger(branchMaxBackorder) : 0,
    }

    setAdjustSaving(true)
    setAdjustError('')
    setAdjustFieldErrors({})
    try {
      const updated = await adminProductService.adjustInventory(adjustItem.id, {
        branch_inventory: branchPayload,
      })
      setInventory((prev) => {
        if (filterProductId) return [updated]
        return prev.map((product) => (product.id === adjustItem.id ? updated : product))
      })
      closeAdjustModal()
    } catch (err: unknown) {
      setAdjustError(getApiErrorMessage(err, 'Failed to save inventory changes.'))
    } finally {
      setAdjustSaving(false)
    }
  }

  const handlePosSync = async (item: ApiInventoryProduct) => {
    setPosSyncingIds((prev) => ({ ...prev, [item.id]: true }))
    setPosSyncError('')
    try {
      await adminProductService.refreshVariantPosInventory([item.id], true)
      const refreshed = await refreshInventoryItem(item.product_id)
      if (adjustItem?.id === item.id) {
        const refreshedVariant = refreshed.find((row) => row.id === item.id)
        if (refreshedVariant) {
          populateAdjustForm(refreshedVariant)
        }
      }
    } catch {
      setPosSyncError('Failed to sync POS stock. Make sure the POS lookup endpoint is configured.')
    } finally {
      setPosSyncingIds((prev) => ({ ...prev, [item.id]: false }))
    }
  }

  const clearFocusedProduct = () => {
    const next = new URLSearchParams(searchParams)
    next.delete('product')
    setSearchParams(next)
    closeAdjustModal()
  }

  const focusedProduct = filterProductId ? inventory[0] ?? null : null
  const posInventory = adjustItem && !isVariantManaged(adjustItem) ? getInventoryItem(adjustItem, 'warehouse') : null

  return (
    <div className="category-management admin-page inventory-management">
      <div className="category-management__header">
        <div className="cm-title-group">
          <h1>{embedded ? 'Stock by store' : 'Inventory Management'}</h1>
          <p className="cm-title-sub">Manage sellable items, store and batch stock, thresholds, backorders and POS sync.</p>
        </div>
        <div className="category-management__actions">
          {!embedded && <button
            className="btn btn--primary btn--sm"
            type="button"
            onClick={() => handleNewStockOpen()}
            disabled={loading || parentProducts.length === 0}
          >
            New item
          </button>}
          {filterProductId && (
            <button className="btn btn--ghost btn--sm" type="button" onClick={clearFocusedProduct}>Show All Stock</button>
          )}
        </div>
      </div>

      {focusedProduct && (
        <div className="inventory-focus-banner">
          <div className="inventory-focus-banner__copy">
            <span className="inventory-focus-banner__label">Focused product</span>
            <strong>{focusedProduct.product_name}</strong>
            <span className="inventory-focus-banner__meta">Showing variants for this product</span>
          </div>
          <span className={`inventory-model-chip${isVariantManaged(focusedProduct) ? ' inventory-model-chip--variant' : ''}`}>
            Variant row
          </span>
        </div>
      )}

      {error && (
        <div className="cm-error-banner">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" width="16" height="16">
            <circle cx="12" cy="12" r="10" /><line x1="12" y1="8" x2="12" y2="12" /><line x1="12" y1="16" x2="12.01" y2="16" />
          </svg>
          <span>{error}</span>
        </div>
      )}

      <AdminKpiStats items={[
        { label: 'Stock items', value: loading ? '—' : inventoryStats.total },
        { label: 'In stock', value: loading ? '—' : inventoryStats.in_stock },
        { label: 'Low stock / backorder', value: loading ? '—' : inventoryStats.low_stock + inventoryStats.backorder },
        { label: 'Out of stock / inactive', value: loading ? '—' : inventoryStats.out_of_stock + inventoryStats.inactive },
      ]} />

      <div className="cm-toolbar">
        <div className="cm-search-box inventory-search-box">
          <svg className="cm-search-box__icon" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden>
            <circle cx="9" cy="9" r="5.75" /><path d="M13.5 13.5L17 17" strokeLinecap="round" />
          </svg>
          <input aria-label="Search products, SKU, or variants"
            type="search"
            placeholder="Search products, SKU, or variants…"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            disabled={Boolean(filterProductId)}
          />
          {searchTerm && !filterProductId && (
            <button className="cm-search-box__clear" type="button" onClick={() => setSearchTerm('')} aria-label="Clear search">
              <svg viewBox="0 0 20 20" fill="currentColor" width="13" height="13">
                <path d="M6.28 5.22a.75.75 0 00-1.06 1.06L8.94 10l-3.72 3.72a.75.75 0 101.06 1.06L10 11.06l3.72 3.72a.75.75 0 101.06-1.06L11.06 10l3.72-3.72a.75.75 0 00-1.06-1.06L10 8.94 6.28 5.22z" />
              </svg>
            </button>
          )}
        </div>
        <div className="cm-toolbar__right">
          <select className="cm-filter-select" aria-label="Filter by prescription requirement" value={prescriptionFilter} onChange={event => setPrescriptionFilter(event.target.value)}>
            <option value="all">All prescription types</option>
            <option value="true">Prescription required</option>
            <option value="false">No prescription required</option>
          </select>
          <select aria-label="Filter by status" className="cm-filter-select" value={selectedStatus} onChange={(e) => setSelectedStatus(e.target.value as InventoryStatusFilter)}>
            <option value="all">All statuses</option>
            <option value="in_stock">In Stock</option>
            <option value="low_stock">Low Stock</option>
            <option value="backorder">Backorder</option>
            <option value="out_of_stock">Out of Stock</option>
            <option value="inactive">Inactive</option>
          </select>
        </div>
      </div>

      <div className="cm-panel">
        {posSyncError && (
          <div className="cm-error-banner">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" width="16" height="16">
              <circle cx="12" cy="12" r="10" /><line x1="12" y1="8" x2="12" y2="12" /><line x1="12" y1="16" x2="12.01" y2="16" />
            </svg>
            <span>{posSyncError}</span>
          </div>
        )}
        {loading && (
          <div className="cm-skeletons">
            {[...Array(6)].map((_, i) => (
              <div key={i} className="cm-skeleton-row">
                <div className="cm-skeleton" style={{ width: '26%' }} />
                <div className="cm-skeleton" style={{ width: '14%' }} />
                <div className="cm-skeleton" style={{ width: '18%' }} />
                <div className="cm-skeleton" style={{ width: '12%', borderRadius: '999px' }} />
              </div>
            ))}
          </div>
        )}
        {!loading && sortedInventory.length === 0 && (
          <div className="cm-empty-state">
            <div className="cm-empty-state__icon">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" width="36" height="36">
                <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" />
              </svg>
            </div>
            <p className="cm-empty-state__title">{filterProductId ? 'This product could not be loaded.' : 'No items match your filters.'}</p>
          </div>
        )}
        {!loading && sortedInventory.length > 0 && (
          <div className="cm-table-wrap">
            <table className="cm-table inventory-products-table">
              <thead>
                <tr>
                  <th>Product</th>
                  <th>Variant</th>
                  <th>
                    <button type="button" className="btn btn--ghost btn--sm" onClick={() => handleSort('managed_stock')}>
                      Managed Stock {getSortIndicator('managed_stock')}
                    </button>
                  </th>
                  <th>
                    <button type="button" className="btn btn--ghost btn--sm" onClick={() => handleSort('pos_stock')}>
                      POS-backed {getSortIndicator('pos_stock')}
                    </button>
                  </th>
                  <th>
                    <button type="button" className="btn btn--ghost btn--sm" onClick={() => handleSort('sellable_quantity')}>
                      Sellable Qty {getSortIndicator('sellable_quantity')}
                    </button>
                  </th>
                  <th>Backorder</th>
                  <th>POS Sync</th>
                  <th>Status</th>
                  <th className="cm-th-actions">Action</th>
                </tr>
              </thead>
              <tbody>
                {pagedInventory.map((item) => {
                  const status = getInventoryStatus(item)
                  const variantPosQuantity = getPosManagedQuantity(item)
                  const hasStockInformation = Boolean((item.inventories ?? []).length)

                  return (
                    <tr key={item.id}>
                      <td>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.15rem' }}>
                          <span>{item.product_name}</span>
                        </div>
                      </td>
                      <td>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.15rem' }}>
                          <span>{item.name}</span>
                          <span className="cm-name-cell__id">Branch: {[...new Set((item.inventories || []).filter((row) => row.stock_quantity > 0).map((row) => row.store?.name || row.source_name || (row.location === 'warehouse' ? 'Warehouse' : 'Branch')))].join(', ') || 'No branch stock'}</span>
                          <span className="cm-name-cell__id">SKU {item.sku || '-'}</span>
                          <span className="cm-name-cell__id">Barcode {item.barcode || '-'}</span>
                        </div>
                      </td>
                      <td>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.15rem' }}>
                          <span>{hasStockInformation ? getManagedStock(item) : 'No stock info'}</span>
                          <span className="cm-name-cell__id">
                            {hasStockInformation ? `${(item.inventories ?? []).length} batch rows · Threshold ${item.low_stock_threshold ?? 0}` : 'No inventory rows saved'}
                          </span>
                        </div>
                      </td>
                      <td>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.15rem' }}>
                          <span>{hasStockInformation ? variantPosQuantity : 'No stock info'}</span>
                          <span className="cm-name-cell__id">
                            {hasStockInformation ? (item.stock_source === 'warehouse' ? 'This variant is POS-backed' : 'Not POS-backed') : 'No POS stock row saved'}
                          </span>
                        </div>
                      </td>
                      <td>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.15rem' }}>
                          <span>{hasStockInformation ? getSellableQuantity(item) : 'No stock info'}</span>
                          <span className="cm-name-cell__id">{formatStockSource(item.stock_source)}</span>
                        </div>
                      </td>
                      <td>{formatBackorderSummary(item)}</td>
                      <td style={{ color: '#6b7280' }}>{formatPosSync(item)}</td>
                      <td>
                        <span className={getStatusClass(status)}>
                          {formatStatusLabel(status)}
                        </span>
                      </td>
                      <td>
                        <div className="cm-row-actions">
                          <button className="cm-row-btn cm-row-btn--edit" type="button" onClick={() => handleAdjustOpen(item)}>
                            Adjust Stock
                          </button>
                          <button
                            className="cm-row-btn cm-row-btn--warn"
                            type="button"
                            onClick={() => handlePosSync(item)}
                            disabled={Boolean(posSyncingIds[item.id])}
                          >
                            {posSyncingIds[item.id] ? 'Syncing…' : 'POS Sync'}
                          </button>
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}

        {inventoryTotal > PAGE_SIZE && (
          <div className="cm-pagination">
            <span className="cm-pagination__info">
              Showing {startIndex + 1}–{Math.min(startIndex + PAGE_SIZE, inventoryTotal)} of {inventoryTotal}
            </span>
            <div className="cm-pagination__controls">
              <button className="pagination__button" type="button" onClick={() => setCurrentPage((page) => Math.max(1, page - 1))} disabled={currentPage === 1}>Prev</button>
              <div className="pagination__pages">
                <span>Page {currentPage} of {totalPages}</span>
              </div>
              <button className="pagination__button" type="button" onClick={() => setCurrentPage((page) => Math.min(totalPages, page + 1))} disabled={currentPage === totalPages}>Next</button>
            </div>
          </div>
        )}
      </div>

      {showNewStockModal && (
        <div className="modal-overlay" onClick={closeNewStockModal}>
          <Dialog busy={newStockSaving} onClose={closeNewStockModal} className="modal modal--stock" onClick={(e) => e.stopPropagation()}>
            <div className="modal__header">
              <h2>New Stock</h2>
              <button aria-label="Close dialog" type="button" className="modal__close" onClick={closeNewStockModal}>×</button>
            </div>
            <div className="modal__content">
              {newStockError && <p className="adjust-error adjust-error--top">{newStockError}</p>}
              <div className="adjust-section stock-form__section">
                <div className="adjust-section__title">Variant Details</div>
                <div className="stock-form__section-copy">
                  Start with the parent product, customer-facing name, strength, and POS mapping.
                </div>
                <div className="adjust-grid stock-form__core-grid">
                  <div className="adjust-field">
                    <label htmlFor="stock-parent-search">Find parent product</label>
                    <input id="stock-parent-search" type="search" placeholder="Search active parent products"
                      value={parentProductSearch} onChange={(event) => setParentProductSearch(event.target.value)} />
                    <label htmlFor="field-inventorymanagement-1085-46259">Parent product <span className="adjust-required">*</span></label>
                    <select id="field-inventorymanagement-1085-46259" value={newStockProductId} onChange={(e) => {
                      setNewStockProductId(Number(e.target.value) || '')
                      clearNewStockFieldError('product')
                    }}>
                      <option value="">Select active parent product</option>
                      {parentProducts.map((product) => (
                        <option key={product.id} value={product.id}>
                          {product.name}
                        </option>
                      ))}
                    </select>
                    {newStockFieldErrors.product && <span className="adjust-field__error">{newStockFieldErrors.product}</span>}
                  </div>
                  <div className="adjust-field">
                    <label htmlFor="field-inventorymanagement-1100-47192">Variant name <span className="adjust-required">*</span></label>
                    <input id="field-inventorymanagement-1100-47192"
                      type="text"
                      value={newVariantName}
                      onChange={(e) => {
                        setNewVariantName(e.target.value)
                        clearNewStockFieldError('name')
                      }}
                      placeholder="e.g. Tablets, Cough Syrup, Capsules"
                    />
                    {newStockFieldErrors.name && <span className="adjust-field__error">{newStockFieldErrors.name}</span>}
                  </div>
                  <div className="adjust-field">
                    <label htmlFor="field-inventorymanagement-1113-47937">SKU <span className="adjust-optional">optional</span></label>
                    <input id="field-inventorymanagement-1113-47937"
                      type="text"
                      value={newVariantSku}
                      onChange={(e) => {
                        setNewVariantSku(e.target.value)
                        clearNewStockFieldError('sku')
                      }}
                      placeholder="Leave blank to auto-generate"
                    />
                    {newStockFieldErrors.sku && <span className="adjust-field__error">{newStockFieldErrors.sku}</span>}
                  </div>
                  <div className="adjust-field">
                    <label htmlFor="field-inventorymanagement-1126-48668">Barcode <span className="adjust-required">*</span></label>
                    <input id="field-inventorymanagement-1126-48668"
                      type="text"
                      value={newVariantBarcode}
                      onChange={(e) => {
                        setNewVariantBarcode(e.target.value)
                        clearNewStockFieldError('barcode')
                      }}
                      placeholder="Scan or enter variant barcode"
                    />
                    {newStockFieldErrors.barcode && <span className="adjust-field__error">{newStockFieldErrors.barcode}</span>}
                  </div>
                  <div className="adjust-field">
                    <label htmlFor="field-inventorymanagement-1139-49417">Strength <span className="adjust-required">*</span></label>
                    <input id="field-inventorymanagement-1139-49417"
                      type="text"
                      value={newVariantStrength}
                      onChange={(e) => {
                        setNewVariantStrength(e.target.value)
                        clearNewStockFieldError('strength')
                      }}
                      placeholder="e.g. 500mg"
                    />
                    {newStockFieldErrors.strength && <span className="adjust-field__error">{newStockFieldErrors.strength}</span>}
                  </div>
                  <div className="adjust-field">
                    <label htmlFor="field-inventorymanagement-1152-50153">POS item <span className="adjust-optional">optional</span></label>
                    <select id="field-inventorymanagement-1152-50153" value={newVariantPosProductId} onChange={(e) => {
                      setNewVariantPosProductId(e.target.value)
                      clearNewStockFieldError('pos_product_id')
                    }}>
                      <option value="">No POS ID selected</option>
                      {posOptions.map((option) => (
                        <option key={option.pos_product_id} value={option.pos_product_id}>
                          {option.label} · {option.pos_product_id}
                        </option>
                      ))}
                    </select>
                    {newStockFieldErrors.pos_product_id && <span className="adjust-field__error">{newStockFieldErrors.pos_product_id}</span>}
                    <span className="adjust-hint">Shows POS IDs already linked inside the system.</span>
                  </div>
                  <div className="adjust-field">
                    <label htmlFor="field-inventorymanagement-1168-51242">Variant image <span className="adjust-required">*</span></label>
                    <input id="field-inventorymanagement-1168-51242"
                      type="file"
                      accept="image/*"
                      onChange={(e) => {
                        setNewVariantImageFile(e.target.files?.[0] ?? null)
                        clearNewStockFieldError('image')
                      }}
                    />
                    {newStockFieldErrors.image && <span className="adjust-field__error">{newStockFieldErrors.image}</span>}
                    <span className="adjust-hint">This is the customer-facing product image on the ecommerce side.</span>
                  </div>
                </div>
              </div>

              <div className="adjust-section stock-form__section">
                <div className="adjust-section__title">Medication Guidance</div>
                <div className="stock-form__section-copy">
                  Keep the guidance fields structured and readable for both staff and customers.
                </div>
                <div className="stock-form__editor-block">
                  <div className="adjust-grid stock-form__dosage-grid">
                    <div className="adjust-field">
                      <label htmlFor="field-inventorymanagement-1191-52560">Dose <span className="adjust-required">*</span></label>
                      <input id="field-inventorymanagement-1191-52560"
                        type="number"
                        min={0}
                        step="0.01"
                        value={newVariantDosageAmount}
                        onChange={(e) => {
                          setNewVariantDosageAmount(e.target.value)
                          clearNewStockFieldError('dose')
                        }}
                        placeholder="e.g. 1"
                      />
                      {newStockFieldErrors.dose && <span className="adjust-field__error">{newStockFieldErrors.dose}</span>}
                    </div>
                    <div className="adjust-field">
                      <label htmlFor="field-inventorymanagement-1206-53380">Frequency per day <span className="adjust-required">*</span></label>
                      <input id="field-inventorymanagement-1206-53380"
                        type="number"
                        min={0}
                        step="0.01"
                        value={newVariantDosageQuantity}
                        onChange={(e) => {
                          setNewVariantDosageQuantity(e.target.value)
                          clearNewStockFieldError('frequency')
                        }}
                        placeholder="e.g. 2"
                      />
                      {newStockFieldErrors.frequency && <span className="adjust-field__error">{newStockFieldErrors.frequency}</span>}
                    </div>
                  </div>
                  <div className="adjust-field">
                    <label htmlFor="field-inventorymanagement-1222-54253">Directions <span className="adjust-required">*</span></label>
                    <textarea id="field-inventorymanagement-1222-54253"
                      rows={3}
                      value={newVariantDirections}
                      onChange={(e) => {
                        setNewVariantDirections(e.target.value)
                        clearNewStockFieldError('directions')
                      }}
                      placeholder="How the customer should use this medication"
                    />
                    {newStockFieldErrors.directions && <span className="adjust-field__error">{newStockFieldErrors.directions}</span>}
                  </div>
                  <div className="adjust-field">
                    <label htmlFor="field-inventorymanagement-1235-55034">Warnings <span className="adjust-required">*</span></label>
                    <textarea id="field-inventorymanagement-1235-55034"
                      rows={3}
                      value={newVariantWarnings}
                      onChange={(e) => {
                        setNewVariantWarnings(e.target.value)
                        clearNewStockFieldError('warnings')
                      }}
                      placeholder="Safety warnings, contraindications, or cautions"
                    />
                    {newStockFieldErrors.warnings && <span className="adjust-field__error">{newStockFieldErrors.warnings}</span>}
                  </div>
                </div>
              </div>

              <div className="adjust-section stock-form__section">
                <div className="adjust-section__title">Pricing And Stock</div>
                <div className="stock-form__section-copy">
                  Finish with the price, opening quantity, and low-stock alert level.
                </div>
                <div className="adjust-grid stock-form__pricing-grid">
                  <div className="adjust-field">
                    <label htmlFor="field-inventorymanagement-1257-56237">Selling price <span className="adjust-required">*</span></label>
                    <input id="field-inventorymanagement-1257-56237"
                      type="number"
                      min={0}
                      step="0.01"
                      value={newVariantPrice}
                      onChange={(e) => {
                        setNewVariantPrice(e.target.value)
                        clearNewStockFieldError('price')
                      }}
                      placeholder="0.00"
                    />
                    {newStockFieldErrors.price && <span className="adjust-field__error">{newStockFieldErrors.price}</span>}
                  </div>
                  <div className="adjust-field">
                    <label htmlFor="new-flat-item-store">Opening stock store</label><select id="new-flat-item-store" value={newItemStore} onChange={e => setNewItemStore(e.target.value)}><option value="">Select store…</option>{itemStores.map(store => <option key={store.id} value={store.id}>{store.name}</option>)}</select>
                    <label htmlFor="field-inventorymanagement-1272-57023">Opening stock quantity <span className="adjust-required">*</span></label>
                    <input id="field-inventorymanagement-1272-57023"
                      type="number"
                      min={0}
                      value={newVariantStockQuantity}
                      onChange={(e) => {
                        setNewVariantStockQuantity(e.target.value)
                        clearNewStockFieldError('stock_quantity')
                      }}
                    />
                    {newStockFieldErrors.stock_quantity && <span className="adjust-field__error">{newStockFieldErrors.stock_quantity}</span>}
                  </div>
                  <div className="adjust-field">
                    <label htmlFor="field-inventorymanagement-1285-57786">Low stock threshold <span className="adjust-required">*</span></label>
                    <LowStockThresholdInput id="field-inventorymanagement-1285-57786"
                      type="number"
                      min={0}
                      value={newVariantLowStockThreshold}
                      onChange={(e) => {
                        setNewVariantLowStockThreshold(e.target.value)
                        clearNewStockFieldError('low_stock_threshold')
                      }}
                    />
                    {newStockFieldErrors.low_stock_threshold && <span className="adjust-field__error">{newStockFieldErrors.low_stock_threshold}</span>}
                  </div>
                </div>
              </div>
            </div>
            <div className="modal__footer modal__footer--stock">
              <button className="btn btn--outline btn--sm" onClick={closeNewStockModal}>Cancel</button>
              <button className="btn btn--primary btn--sm" onClick={handleNewStockSave} disabled={newStockSaving}>
                {newStockSaving ? 'Saving…' : 'Create Stock'}
              </button>
            </div>
          </Dialog>
        </div>
      )}

      {adjustItem && (
        <div className="modal-overlay" onClick={closeAdjustModal}>
          <Dialog busy={adjustSaving} onClose={closeAdjustModal} className="modal inventory-stock-modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal__header">
              <h2>Manage stock</h2>
              <button aria-label="Close dialog" type="button" className="modal__close" onClick={closeAdjustModal}>×</button>
            </div>
            <div className="modal__content">
              <div className="adjust-info">
                <p className="adjust-title">{adjustItem.name}</p>
                <p className="adjust-subtitle">{adjustItem.sku} · Store and batch quantities</p>
              </div>
              {adjustError && <p className="adjust-error adjust-error--top">{adjustError}</p>}

              {isVariantManaged(adjustItem) ? (
                <>
                  <p className="stock-modal-help">Select the store and batch, then enter the total stock currently on hand. Saving updates that batch and records the change in stock history.</p>

                  <div className="adjust-section">
                    <div className="adjust-section__title">Store &amp; batch stock</div>
                    {variantDrafts.length === 0 ? (
                      <div className="inventory-empty">No stock has been added for this item yet.</div>
                    ) : (
                      <div className="adjust-variant-list">
                        {variantDrafts.map((draft) => {
                          const status = getVariantDraftStatus(draft)
                          return (
                            <div key={draft.id} className="adjust-variant-card">
                              <div className="adjust-variant-card__header">
                                <div className="adjust-variant-card__copy">
                                  <div className="adjust-variant-card__title">{draft.name}</div>
                                  <div className="adjust-variant-card__meta">
                                    {draft.sku || 'No SKU'}
                                    {draft.pos_product_id ? ` · POS ${draft.pos_product_id}` : ''}
                                    {draft.barcode ? ` · Barcode ${draft.barcode}` : ''}
                                  </div>
                                  <div className="adjust-variant-card__meta">
                                    {draft.strength ? `${draft.strength} · ` : ''}Selling price {draft.price ? `KSh ${Number(draft.price).toLocaleString()}` : '-'}
                                  </div>
                                  {draft.dosage_instructions && (
                                    <div className="adjust-variant-card__meta">Dosage: {draft.dosage_instructions}</div>
                                  )}
                                  {draft.directions && (
                                    <div className="adjust-variant-card__meta">Directions: {draft.directions}</div>
                                  )}
                                  {draft.warnings && (
                                    <div className="adjust-variant-card__meta">Warnings: {draft.warnings}</div>
                                  )}
                                  {Object.keys(draft.attributes ?? {}).length > 0 && <div className="adjust-variant-card__meta">{formatVariantAttributes(draft.attributes)}</div>}
                                  
                                </div>
                                <span className={getStatusClass(status)}>{formatStatusLabel(status)}</span>
                              </div>

                              {!!adjustItem.inventories?.length && (
                                <div className="adjust-field">
                                  <label htmlFor={`stock-row-${draft.id}`}>Store / batch</label>
                                  <select id={`stock-row-${draft.id}`} value={draft.inventory_id ?? ''} onChange={(event) => {
                                    const row = adjustItem.inventories?.find((entry) => entry.id === Number(event.target.value))
                                    if (!row) return
                                    handleVariantDraftChange(draft.id, { inventory_id: row.id,
                                      stock_quantity: String(row.stock_quantity), low_stock_threshold: String(row.low_stock_threshold),
                                      allow_backorder: row.allow_backorder, max_backorder_quantity: String(row.max_backorder_quantity) })
                                  }}>
                                    <option value="">Select store and batch</option>
                                    {adjustItem.inventories.map((row) => <option key={row.id} value={row.id}>
                                      {row.store?.name ?? row.source_name ?? row.location} · {row.batch_number || 'Default batch'} · {row.stock_quantity} packs
                                    </option>)}
                                  </select>
                                </div>
                              )}
                              <div className="adjust-grid">
                                <div className="adjust-field">
                                  <label>Available stock <span className="adjust-required">*</span></label>
                                  <input aria-label="Stock quantity"
                                    type="number"
                                    min={0}
                                    value={draft.stock_quantity}
                                    onChange={(e) => handleVariantDraftChange(draft.id, { stock_quantity: e.target.value })}
                                  />
                                  {adjustFieldErrors[`variant-${draft.id}-stock_quantity`] && (
                                    <span className="adjust-field__error">{adjustFieldErrors[`variant-${draft.id}-stock_quantity`]}</span>
                                  )}
                                </div>
                                <div className="adjust-field">
                                  <label>Low stock threshold <span className="adjust-required">*</span></label>
                                  <LowStockThresholdInput aria-label="Low stock threshold"
                                    type="number"
                                    min={0}
                                    value={draft.low_stock_threshold}
                                    onChange={(e) => handleVariantDraftChange(draft.id, { low_stock_threshold: e.target.value })}
                                  />
                                  {adjustFieldErrors[`variant-${draft.id}-low_stock_threshold`] && (
                                    <span className="adjust-field__error">{adjustFieldErrors[`variant-${draft.id}-low_stock_threshold`]}</span>
                                  )}
                                </div>
                              </div>

                              <div className="adjust-grid adjust-grid--single">
                                <div className="adjust-field">
                                  <label className="adjust-checkbox">
                                    <input
                                      type="checkbox"
                                      checked={draft.allow_backorder}
                                      onChange={(e) => handleVariantDraftChange(draft.id, { allow_backorder: e.target.checked })}
                                    />
                                    Allow backorders
                                  </label>
                                </div>
                                {draft.allow_backorder && (
                                  <div className="adjust-field">
                                    <label>Max backorder quantity <span className="adjust-required">*</span></label>
                                    <input aria-label="Maximum backorder quantity"
                                      type="number"
                                      min={0}
                                      value={draft.max_backorder_quantity}
                                      onChange={(e) => handleVariantDraftChange(draft.id, { max_backorder_quantity: e.target.value })}
                                    />
                                    {adjustFieldErrors[`variant-${draft.id}-max_backorder_quantity`] && (
                                      <span className="adjust-field__error">{adjustFieldErrors[`variant-${draft.id}-max_backorder_quantity`]}</span>
                                    )}
                                  </div>
                                )}
                              </div>

                              <div className="adjust-variant-card__footer">
                                <span className="adjust-hint">
                                  {draft.has_stock_information
                                    ? `Source: ${formatVariantStockSource(draft.stock_source)} · Sellable quantity: ${getVariantDraftAvailableQuantity(draft)}`
                                    : 'No stock information has been saved for this variant yet.'}
                                </span>
                              </div>
                            </div>
                          )
                        })}
                      </div>
                    )}
                  </div>

                  {variantDrafts.some(draft => draft.pos_product_id) && <div className="adjust-section">
                    <div className="adjust-section__title">POS stock</div>
                    <div className="adjust-pos-card">
                      <div>
                        <div className="adjust-pos-row">
                          <span>POS-backed quantity</span>
                          <strong>{(adjustItem.inventories ?? []).length ? getPosManagedQuantity(adjustItem) : 'No stock info'}</strong>
                        </div>
                        <div className="adjust-pos-row">
                          <span>Items linked to POS</span>
                        <span>{(adjustItem.inventories ?? []).length ? (adjustItem.stock_source === 'warehouse' ? 1 : 0) : 'No stock info'}</span>
                      </div>
                        <p className="adjust-hint">Syncing refreshes this item from the POS and replaces the current values shown above.</p>
                      </div>
                      <button
                        className="cm-row-btn cm-row-btn--warn"
                        type="button"
                        onClick={() => handlePosSync(adjustItem)}
                        disabled={Boolean(posSyncingIds[adjustItem.id])}
                      >
                        {posSyncingIds[adjustItem.id] ? 'Syncing…' : 'Sync item'}
                      </button>
                    </div>
                  </div>}
                </>
              ) : (
                <>
                  <div className="adjust-section">
                    <div className="adjust-section__title">Main Shop Stock</div>
                    <div className="adjust-grid adjust-grid--single">
                      <div className="adjust-field">
                        <span className="adjust-hint">
                          Need a sellable variant with its own strength, dosage instructions, directions, POS link, and price? Use the `New Stock` action first.
                        </span>
                      </div>
                    </div>
                    <div className="adjust-grid">
                      <div className="adjust-field">
                        <label htmlFor="field-inventorymanagement-1492-70872">Available stock <span className="adjust-required">*</span></label>
                        <input id="field-inventorymanagement-1492-70872" type="number" min={0} value={branchStock} onChange={(e) => {
                          setBranchStock(e.target.value)
                          clearAdjustFieldError('branchStock')
                        }} />
                        {adjustFieldErrors.branchStock && <span className="adjust-field__error">{adjustFieldErrors.branchStock}</span>}
                      </div>
                      <div className="adjust-field">
                        <label htmlFor="field-inventorymanagement-1500-71507">Low stock threshold <span className="adjust-required">*</span></label>
                        <LowStockThresholdInput id="field-inventorymanagement-1500-71507" type="number" min={0} value={branchThreshold} onChange={(e) => {
                          setBranchThreshold(e.target.value)
                          clearAdjustFieldError('branchThreshold')
                        }} />
                        {adjustFieldErrors.branchThreshold && <span className="adjust-field__error">{adjustFieldErrors.branchThreshold}</span>}
                      </div>
                    </div>
                    <div className="adjust-grid adjust-grid--single">
                      <div className="adjust-field">
                        <label className="adjust-checkbox">
                          <input type="checkbox" checked={branchAllowBackorder} onChange={(e) => {
                            setBranchAllowBackorder(e.target.checked)
                            clearAdjustFieldError('branchMaxBackorder')
                          }} />
                          Allow backorders
                        </label>
                      </div>
                      {branchAllowBackorder && (
                        <div className="adjust-field">
                          <label htmlFor="field-inventorymanagement-1520-72807">Max backorder quantity <span className="adjust-required">*</span></label>
                          <input id="field-inventorymanagement-1520-72807" type="number" min={0} value={branchMaxBackorder} onChange={(e) => {
                            setBranchMaxBackorder(e.target.value)
                            clearAdjustFieldError('branchMaxBackorder')
                          }} />
                          {adjustFieldErrors.branchMaxBackorder && <span className="adjust-field__error">{adjustFieldErrors.branchMaxBackorder}</span>}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="adjust-section">
                    <div className="adjust-section__title">POS Store (Synced, Read-only)</div>
                    <div className="adjust-pos-card">
                      <div>
                        <div className="adjust-pos-row">
                          <span>POS stock</span>
                          <strong>{getInventoryQuantity(adjustItem, 'warehouse')}</strong>
                        </div>
                        <div className="adjust-pos-row">
                          <span>Source</span>
                          <span>{posInventory?.source_name || 'POS Store'}</span>
                        </div>
                        <div className="adjust-pos-row">
                          <span>Last sync</span>
                          <span>{formatDateTime(posInventory?.last_synced_at)}</span>
                        </div>
                        <p className="adjust-hint">POS stock is refreshed from the external POS system. Edit only Main Shop stock here.</p>
                      </div>
                      <button
                        className="cm-row-btn cm-row-btn--warn"
                        type="button"
                        onClick={() => handlePosSync(adjustItem)}
                        disabled={Boolean(posSyncingIds[adjustItem.id])}
                      >
                        {posSyncingIds[adjustItem.id] ? 'Syncing…' : 'Sync POS Now'}
                      </button>
                    </div>
                  </div>
                </>
              )}

            </div>
            <div className="modal__footer">
              <button className="btn btn--outline btn--sm" onClick={closeAdjustModal}>Cancel</button>
              <button className="btn btn--primary btn--sm" onClick={handleAdjustSave} disabled={adjustSaving}>
                {adjustSaving ? 'Saving…' : 'Save stock'}
              </button>
            </div>
          </Dialog>
        </div>
      )}
    </div>
  )
}

export default InventoryManagement
