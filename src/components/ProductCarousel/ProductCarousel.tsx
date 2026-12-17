import { Children, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { preferredScrollBehavior } from '../../utils/motion'
import './ProductCarousel.css'

interface ProductCarouselProps {
  id: string
  label: string
  children: ReactNode
}

export default function ProductCarousel({ id, label, children }: ProductCarouselProps) {
  const trackRef = useRef<HTMLDivElement>(null)
  const [canScroll, setCanScroll] = useState({ left: false, right: false })
  const itemCount = Children.count(children)

  useEffect(() => {
    const track = trackRef.current
    if (!track) return
    const update = () => {
      const left = track.scrollLeft > 1
      const right = track.scrollWidth - track.clientWidth - track.scrollLeft > 1
      setCanScroll((previous) => previous.left === left && previous.right === right ? previous : { left, right })
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(track)
    track.addEventListener('scroll', update, { passive: true })
    return () => {
      observer.disconnect()
      track.removeEventListener('scroll', update)
    }
  }, [itemCount])

  const scroll = (direction: -1 | 1) => {
    const track = trackRef.current
    if (!track) return
    const card = track.firstElementChild as HTMLElement | null
    const gap = Number.parseFloat(window.getComputedStyle(track).columnGap) || 0
    const step = (card?.getBoundingClientRect().width ?? track.clientWidth) + gap
    const visibleCards = Math.max(1, Math.floor((track.clientWidth + gap) / step))
    track.scrollBy({ left: direction * step * visibleCards, behavior: preferredScrollBehavior() })
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget) return
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault()
      scroll(event.key === 'ArrowLeft' ? -1 : 1)
    }
  }

  return (
    <div className="product-carousel">
      <div className="product-carousel__controls">
        <span className="product-carousel__hint">Scroll to explore</span>
        <button className="carousel__btn product-carousel__button" type="button"
          aria-label={`Scroll ${label} left`} aria-controls={id}
          disabled={!canScroll.left} onClick={() => scroll(-1)}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true">
            <path d="m15 18-6-6 6-6" />
          </svg>
        </button>
        <button className="carousel__btn product-carousel__button" type="button"
          aria-label={`Scroll ${label} right`} aria-controls={id}
          disabled={!canScroll.right} onClick={() => scroll(1)}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true">
            <path d="m9 18 6-6-6-6" />
          </svg>
        </button>
      </div>
      <div id={id} ref={trackRef} className="product-carousel__track" role="region"
        aria-label={label} tabIndex={0} onKeyDown={handleKeyDown}>
        {children}
      </div>
    </div>
  )
}
