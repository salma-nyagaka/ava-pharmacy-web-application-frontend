import { useCallback, useEffect, useId, useRef, useState } from 'react'

export const HEADER_POPOVER_OPEN = 'ava:header-popover-open'
export function useHeaderPopover() {
  const id = useId()
  const ref = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const [open, updateOpen] = useState(false)
  const pinned = useRef(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const clear = useCallback(() => { if (timer.current) clearTimeout(timer.current); timer.current = null }, [])
  const setOpen = useCallback((value: boolean) => {
    clear()
    if (!value) pinned.current = false
    updateOpen(value)
    if (value) window.dispatchEvent(new CustomEvent(HEADER_POPOVER_OPEN, { detail: id }))
  }, [clear, id])
  useEffect(() => {
    const outside = (event: PointerEvent) => { if (!ref.current?.contains(event.target as Node)) setOpen(false) }
    const other = (event: Event) => { if ((event as CustomEvent).detail !== id) setOpen(false) }
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      if (ref.current?.contains(document.activeElement)) triggerRef.current?.focus()
      setOpen(false)
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', escape)
    window.addEventListener(HEADER_POPOVER_OPEN, other)
    return () => { clear(); document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', escape); window.removeEventListener(HEADER_POPOVER_OPEN, other) }
  }, [clear, id, setOpen])
  return {
    ref, triggerRef, open, setOpen,
    toggle: () => { const next = !pinned.current; setOpen(next); pinned.current = next },
    onPointerEnter: (event: React.PointerEvent) => {
      if (event.pointerType !== 'mouse' || !window.matchMedia('(hover: hover)').matches) return
      clear()
      if (!open) timer.current = setTimeout(() => setOpen(true), 150)
    },
    onPointerLeave: () => {
      clear()
      if (!pinned.current && !ref.current?.contains(document.activeElement)) timer.current = setTimeout(() => setOpen(false), 220)
    },
    onBlur: (event: React.FocusEvent) => { if (!event.currentTarget.contains(event.relatedTarget as Node)) setOpen(false) },
  }
}
