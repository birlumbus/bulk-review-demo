import { useEffect, useRef } from 'react'

interface Box {
  x: number
  y: number
  w: number
  h: number
}

const boxOf = (element: Element): Box => {
  const rect = element.getBoundingClientRect()
  return { x: rect.left, y: rect.top, w: rect.width, h: rect.height }
}
const onScreen = (box: Box) => box.w > 0 && box.h > 0 && box.y < window.innerHeight && box.y + box.h > 0
const mix = (from: number, to: number, t: number) => from + (to - from) * t
const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2)

/**
 * Leads the eye from one glowing outline to the next. The screens only mark
 * the next thing to do with `data-cue` and the name of its step. When the step
 * changes, this draws one outline that glides from where the glow was to where
 * it is now, changing size on the way, and lands with a ripple. A small button
 * across the page is then found by following the movement, not by its size.
 *
 * It watches the page for the mark, so no screen has to know about it. People
 * who ask for less motion get the outline in its new place with no glide.
 */
export function CueLayer() {
  const layer = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const host = layer.current
    if (!host || typeof window.matchMedia !== 'function' || typeof MutationObserver === 'undefined') return
    const still = window.matchMedia('(prefers-reduced-motion: reduce)')
    const page = document.documentElement
    const ring = document.createElement('div')
    ring.className = 'cue-flight'
    ring.hidden = true
    host.append(ring)

    let step: string | null = null
    // Where the glow last was on screen, and for which step.
    let last: { box: Box; step: string } | null = null
    let flying: Box | null = null
    let frame = 0
    let arrival = 0

    const target = () => document.querySelector<HTMLElement>('[data-cue]')
    const place = (element: HTMLElement, box: Box) => {
      element.style.transform = `translate(${box.x}px, ${box.y}px)`
      element.style.width = `${box.w}px`
      element.style.height = `${box.h}px`
    }
    const remember = () => {
      const element = target()
      if (!element || flying) return
      const box = boxOf(element)
      if (onScreen(box)) last = { box, step: element.dataset.cue ?? '' }
    }
    const ripple = (box: Box) => {
      const wave = document.createElement('div')
      wave.className = 'cue-ripple'
      place(wave, box)
      wave.addEventListener('animationend', () => wave.remove())
      host.append(wave)
    }
    const land = () => {
      cancelAnimationFrame(frame)
      flying = null
      ring.hidden = true
      page.classList.remove('cue-flying')
    }
    const fly = (from: Box) => {
      cancelAnimationFrame(frame)
      const first = target()
      let to = first ? boxOf(first) : from
      const distance = Math.hypot(to.x + to.w / 2 - from.x - from.w / 2, to.y + to.h / 2 - from.y - from.h / 2)
      const duration = Math.min(720, 380 + distance * 0.4)
      const started = performance.now()
      page.classList.add('cue-flying')
      flying = from
      place(ring, from)
      ring.hidden = false
      const tick = (now: number) => {
        // The place it is going to is measured on every frame, so it still lands right if the page scrolls.
        const element = target()
        if (element) to = boxOf(element)
        const t = Math.min(1, Math.max(0, (now - started) / duration))
        const e = ease(t)
        flying = { x: mix(from.x, to.x, e), y: mix(from.y, to.y, e), w: mix(from.w, to.w, e), h: mix(from.h, to.h, e) }
        place(ring, flying)
        if (t < 1) {
          frame = requestAnimationFrame(tick)
          return
        }
        land()
        if (element) ripple(to)
        remember()
      }
      frame = requestAnimationFrame(tick)
    }
    const sync = () => {
      const element = target()
      const next = element?.dataset.cue ?? null
      if (next === step) {
        remember()
        return
      }
      const was = step
      step = next
      window.clearTimeout(arrival)
      if (!element || !next) {
        // Cut short, by the pointer getting to a row before the outline does: where it got to is where it was.
        if (flying && was) last = { box: flying, step: was }
        land()
        return
      }
      const from = flying ?? (last && last.step !== next ? last.box : null)
      if (still.matches || (last?.step === next && !flying)) {
        // The same step showing again, after the pointer left its row for instance: no glide.
        land()
        remember()
      } else if (from) {
        fly(from)
      } else {
        // The first outline of a visit: one ripple once the page has settled.
        arrival = window.setTimeout(() => {
          const now = target()
          if (now) ripple(boxOf(now))
          remember()
        }, 600)
        remember()
      }
    }

    const watcher = new MutationObserver(sync)
    watcher.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-cue'] })
    window.addEventListener('scroll', remember, { passive: true })
    window.addEventListener('resize', remember)
    sync()
    return () => {
      watcher.disconnect()
      window.removeEventListener('scroll', remember)
      window.removeEventListener('resize', remember)
      window.clearTimeout(arrival)
      land()
      host.replaceChildren()
    }
  }, [])

  return <div ref={layer} aria-hidden="true" />
}
