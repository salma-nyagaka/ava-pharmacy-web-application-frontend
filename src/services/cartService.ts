import { isAxiosError } from 'axios'
import { apiClient } from '../lib/apiClient'
import {
  CartItem,
  addItemToCart,
  clearCartItems,
  getCartItemCount,
  loadCartItems,
  removeCartItem,
  subscribeCartUpdates,
  updateCartItemQuantity,
} from '../data/cart'
import { addFavourite } from '../data/favourites'

type CartAddPayload = Omit<CartItem, 'quantity'>

function isAuthenticated() {
  return !!localStorage.getItem('ava_access_token')
}

function mapApiItem(item: Record<string, unknown>): CartItem {
  const product = (item.product ?? {}) as Record<string, unknown>
  const variant = (item.variant ?? item.product_variant ?? {}) as Record<string, unknown>
  return {
    id: (variant.id ?? product.id ?? item.product_id ?? item.id) as number,
    productId: (product.id ?? item.product_id) as number | undefined,
    variantId: variant.id as number | undefined,
    serverItemId: item.id as number,
    name: (variant.name ?? product.name ?? '') as string,
    brand: (product.brand_name ?? (product.brand as Record<string, unknown> | undefined)?.name ?? '') as string,
    price: parseFloat((item.unit_price ?? item.price ?? variant.effective_price ?? variant.price ?? '0') as string),
    quantity: (item.quantity ?? 1) as number,
    image: (product.image ?? '') as string,
    stockSource: ((product.inventory_status ?? '') === 'out_of_stock' ? undefined : ((product.stock_source ?? 'branch') as 'branch' | 'warehouse')),
    prescriptionId: item.prescription_id as string | undefined,
    prescriptionItemId: item.prescription_item as number | undefined,
    otcScreening: item.otc_screening as Record<string, unknown> | undefined,
  }
}

export const CART_ITEM_ADDED_EVENT = 'ava-cart-item-added'
function confirmCartAddition(item: CartAddPayload, quantity: number) {
  window.dispatchEvent(new CustomEvent(CART_ITEM_ADDED_EVENT, { detail: { ...item, quantity } }))
}

function dispatchCartEvent() {
  window.dispatchEvent(new Event('ava-cart-updated'))
}

function dispatchFavouritesEvent() {
  window.dispatchEvent(new Event('ava-favourites-service-updated'))
}

export const cartService = {
  mergeLocalCart: async () => {
    if (!isAuthenticated()) return { data: loadCartItems() }
    const localItems = loadCartItems()
    if (!localItems.length) {
      const cart = await cartService.list()
      dispatchCartEvent()
      return cart
    }
    try {
      await apiClient.post('/cart/merge/', {
      items: localItems.map((item) => ({
        product_id: item.productId ?? item.id,
        variant_id: item.variantId,
        quantity: item.quantity,
        prescription_id: item.prescriptionId,
        otc_screening: item.otcScreening,
      })),
    })
      clearCartItems()
      sessionStorage.removeItem('ava_cart_merge_warning')
    } catch (error) {
      const data = isAxiosError(error) ? error.response?.data : undefined
      const detail = data?.error?.message ?? data?.detail ?? 'Please try again.'
      sessionStorage.setItem('ava_cart_merge_warning', `Your guest cart was kept on this device because it could not be merged: ${detail}`)
    }
    dispatchCartEvent()
    return cartService.list()
  },

  list: async () => {
    if (!isAuthenticated()) {
      return { data: loadCartItems() }
    }
    try {
      const res = await apiClient.get('/cart/')
      const items: CartItem[] = ((res.data?.data?.items ?? res.data?.items ?? []) as Record<string, unknown>[]).map(mapApiItem)
      return { data: items }
    } catch {
      return { data: loadCartItems() }
    }
  },

  add: async (item: CartAddPayload, quantity = 1, otcScreening?: Record<string, unknown>) => {
    const nextItem = otcScreening ? { ...item, otcScreening } : item
    if (!isAuthenticated()) {
      const updated = addItemToCart(nextItem, quantity)
      dispatchCartEvent()
      confirmCartAddition(nextItem, quantity)
      return { data: updated }
    }
    try {
      const payload: Record<string, unknown> = {
        product_id: item.productId ?? item.id,
        quantity,
        prescription_id: item.prescriptionId,
        otc_screening: otcScreening ?? item.otcScreening,
      }
      if (item.variantId) {
        payload.variant_id = item.variantId
      }
      await apiClient.post('/cart/items/', payload)
      const res = await apiClient.get('/cart/')
      const items: CartItem[] = ((res.data?.data?.items ?? res.data?.items ?? []) as Record<string, unknown>[]).map(mapApiItem)
      dispatchCartEvent()
      const added = items.find(row => item.variantId ? row.variantId === item.variantId : row.productId === (item.productId ?? item.id))
      confirmCartAddition({ ...nextItem, ...(added ? { name: added.name, image: added.image || item.image, price: added.price } : {}) }, quantity)
      return { data: items }
    } catch (error) {
      const data = isAxiosError(error) ? error.response?.data : undefined
      const message = data?.error?.message ?? data?.detail
      throw new Error(typeof message === 'string' ? message : 'Unable to update cart. Please try again.')
    }
  },

  updateQuantity: async (itemId: number, quantity: number, prescriptionId?: string) => {
    if (!isAuthenticated()) {
      const updated = updateCartItemQuantity(itemId, quantity, prescriptionId)
      dispatchCartEvent()
      return { data: updated }
    }
    try {
      await apiClient.patch(`/cart/items/${itemId}/`, { quantity })
      const res = await apiClient.get('/cart/')
      const items: CartItem[] = ((res.data?.data?.items ?? res.data?.items ?? []) as Record<string, unknown>[]).map(mapApiItem)
      dispatchCartEvent()
      return { data: items }
    } catch (error) {
      const data = isAxiosError(error) ? error.response?.data : undefined
      const message = data?.error?.message ?? data?.detail
      throw new Error(typeof message === 'string' ? message : 'Unable to update cart. Please try again.')
    }
  },

  remove: async (itemId: number, prescriptionId?: string) => {
    if (!isAuthenticated()) {
      const updated = removeCartItem(itemId, prescriptionId)
      dispatchCartEvent()
      return { data: updated }
    }
    try {
      await apiClient.delete(`/cart/items/${itemId}/delete/`)
      const res = await apiClient.get('/cart/')
      const items: CartItem[] = ((res.data?.data?.items ?? res.data?.items ?? []) as Record<string, unknown>[]).map(mapApiItem)
      dispatchCartEvent()
      return { data: items }
    } catch (error) {
      const data = isAxiosError(error) ? error.response?.data : undefined
      const message = data?.error?.message ?? data?.detail
      throw new Error(typeof message === 'string' ? message : 'Unable to update cart. Please try again.')
    }
  },

  moveToWishlist: async (item: CartItem) => {
    if (!isAuthenticated()) {
      addFavourite({
        id: item.id,
        productId: item.productId,
        variantId: item.variantId,
        name: item.name,
        brand: item.brand,
        price: item.price,
        image: item.image,
        stockSource: item.stockSource ?? 'out',
      })
      const updated = removeCartItem(item.id, item.prescriptionId)
      dispatchCartEvent()
      return { data: updated }
    }
    try {
      await apiClient.post(`/cart/items/${item.serverItemId ?? item.id}/move-to-wishlist/`, {})
      const res = await apiClient.get('/cart/')
      const items: CartItem[] = ((res.data?.data?.items ?? res.data?.items ?? []) as Record<string, unknown>[]).map(mapApiItem)
      dispatchCartEvent()
      dispatchFavouritesEvent()
      return { data: items }
    } catch (error) {
      const data = isAxiosError(error) ? error.response?.data : undefined
      const message = data?.error?.message ?? data?.detail
      throw new Error(typeof message === 'string' ? message : 'Unable to update cart. Please try again.')
    }
  },

  clear: async () => {
    if (!isAuthenticated()) {
      clearCartItems()
      dispatchCartEvent()
      return { data: [] }
    }
    try {
      await apiClient.delete('/cart/clear/')
      dispatchCartEvent()
      return { data: [] }
    } catch (error) {
      const data = isAxiosError(error) ? error.response?.data : undefined
      const message = data?.error?.message ?? data?.detail
      throw new Error(typeof message === 'string' ? message : 'Unable to update cart. Please try again.')
    }
  },

  count: async () => {
    if (!isAuthenticated()) {
      return { data: getCartItemCount() }
    }
    try {
      const res = await apiClient.get('/cart/')
      const items = (res.data?.data?.items ?? res.data?.items ?? []) as unknown[]
      const count = items.reduce((acc: number, i: unknown) => acc + (((i as Record<string, unknown>).quantity as number) ?? 1), 0)
      return { data: count }
    } catch {
      return { data: getCartItemCount() }
    }
  },

  subscribe: (listener: () => void) => subscribeCartUpdates(listener),
}
