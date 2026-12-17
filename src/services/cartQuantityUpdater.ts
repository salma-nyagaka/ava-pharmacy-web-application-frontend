import type { CartItem } from '../data/cart'

export const cartItemKey = (item: CartItem) => `${item.serverItemId ?? item.id}-${item.prescriptionId ?? 'direct'}`

interface QuantityUpdate {
  item: CartItem
  quantity: number
}

interface QuantityUpdaterOptions {
  update: (item: CartItem, quantity: number) => Promise<{ data: CartItem[] }>
  onChange: (items: CartItem[], pending: boolean) => void
  onError: (item: CartItem, error: unknown) => void
}

/** Keep quantities responsive while serializing and coalescing saves for each line. */
export function createCartQuantityUpdater({ update, onChange, onError }: QuantityUpdaterOptions) {
  let confirmedItems: CartItem[] = []
  let revision = 0
  const pending = new Map<string, QuantityUpdate>()

  function publish() {
    const items = new Map(confirmedItems.map(item => [cartItemKey(item), item]))
    pending.forEach((entry, key) => {
      items.set(key, { ...(items.get(key) ?? entry.item), quantity: entry.quantity })
    })
    onChange(Array.from(items.values()), pending.size > 0)
  }

  async function save(key: string, entry: QuantityUpdate) {
    while (pending.get(key) === entry) {
      const quantity = entry.quantity
      try {
        const response = await update(entry.item, quantity)
        const saved = response.data.find(item => cartItemKey(item) === key)
        if (!saved) throw new Error('This item could not be updated. Please refresh your cart and try again.')
        // Other lines may have newer changes than this response's cart snapshot.
        const exists = confirmedItems.some(item => cartItemKey(item) === key)
        confirmedItems = exists
          ? confirmedItems.map(item => cartItemKey(item) === key ? saved : item)
          : [...confirmedItems, saved]
        entry.item = saved
        if (entry.quantity === quantity) pending.delete(key)
      } catch (error) {
        // A newer click still needs saving, even if the previous request failed.
        if (entry.quantity !== quantity) continue
        pending.delete(key)
        onError(entry.item, error)
      }
      revision += 1
      publish()
    }
  }

  return {
    get revision() { return revision },
    get isPending() { return pending.size > 0 },
    isUpdating: (item: CartItem) => pending.has(cartItemKey(item)),
    replaceItems(items: CartItem[], expectedRevision?: number) {
      if (expectedRevision !== undefined && (expectedRevision !== revision || pending.size > 0)) return
      confirmedItems = items
      revision += 1
      publish()
    },
    change(item: CartItem, delta: number) {
      const key = cartItemKey(item)
      const existing = pending.get(key)
      const current = existing?.quantity ?? confirmedItems.find(row => cartItemKey(row) === key)?.quantity ?? item.quantity
      const quantity = Math.max(1, current + delta)
      if (quantity === current) return
      const entry = existing ?? { item, quantity }
      entry.quantity = quantity
      pending.set(key, entry)
      revision += 1
      publish()
      if (!existing) void save(key, entry)
    },
  }
}
