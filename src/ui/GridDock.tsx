import { useEffect, useRef, type ReactNode } from 'react'

/**
 * Keeps the agent grid on screen while the rows under it scroll. The sticking
 * itself is in the stylesheet: the whole panel on a wide screen, only its
 * squares on a phone. This component tells the page how much of the top is
 * covered, so that a heading scrolled to, or a control reached with the Tab
 * key, stops below the grid and not behind it.
 */
export function GridDock({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const dock = ref.current
    if (!dock || typeof ResizeObserver === 'undefined') return
    const page = document.documentElement
    const parts = [dock, ...dock.querySelectorAll<HTMLElement>('.grid-body')]
    const measure = () => {
      const stuck = parts.find((part) => getComputedStyle(part).position === 'sticky')
      page.style.scrollPaddingTop = stuck ? `${Math.ceil(stuck.getBoundingClientRect().height) + 12}px` : ''
    }
    const observer = new ResizeObserver(measure)
    for (const part of parts) observer.observe(part)
    window.addEventListener('resize', measure)
    measure()
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', measure)
      page.style.scrollPaddingTop = ''
    }
  }, [])

  return (
    <div ref={ref} className="grid-dock">
      {children}
    </div>
  )
}
