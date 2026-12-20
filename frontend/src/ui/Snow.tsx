import { useReducedMotion } from 'motion/react'
import { useEffect, useRef } from 'react'
import { useSnow } from '../lib/snow'

interface Flake {
  x: number
  y: number
  /** Size in pixels. Bigger flakes are nearer, so they also fall faster. */
  size: number
  fall: number
  sway: number
  phase: number
  alpha: number
}

const AREA_PER_FLAKE = 7_500
const MOST = 170
const between = (low: number, high: number) => low + Math.random() * (high - low)

const flake = (w: number, h: number): Flake => {
  const near = Math.random()
  return {
    x: Math.random() * w, y: Math.random() * h, size: 3 + near * 9, fall: 14 + near * 30,
    sway: between(6, 18), phase: between(0, 6.28), alpha: 0.45 + near * 0.5,
  }
}

/** One soft white dot, drawn once and stamped for every flake. */
function dot() {
  const c = document.createElement('canvas')
  c.width = c.height = 32
  const g = c.getContext('2d')
  if (g) {
    const soft = g.createRadialGradient(16, 16, 0, 16, 16, 16)
    soft.addColorStop(0, 'rgba(255,255,255,1)')
    soft.addColorStop(0.45, 'rgba(255,255,255,0.85)')
    soft.addColorStop(1, 'rgba(255,255,255,0)')
    g.fillStyle = soft
    g.fillRect(0, 0, 32, 32)
  }
  return c
}

function Falling({ className }: { className: string }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current
    const g = canvas?.getContext('2d')
    if (!canvas || !g) return
    const stamp = dot()
    let flakes: Flake[] = []
    let w = 0
    let h = 0
    let frame = 0
    let last = 0
    let seen = false

    const draw = (ms: number) => {
      frame = requestAnimationFrame(draw)
      // Slow snow looks the same at 30 pictures a second, and leaves the phone free for the page.
      if (ms - last < 30) return
      // A long gap means the page was away. The snow carries on instead of jumping.
      const step = Math.min(0.05, (ms - last) / 1000)
      last = ms
      g.clearRect(0, 0, w, h)
      for (const f of flakes) {
        f.y += f.fall * step
        if (f.y > h + f.size) Object.assign(f, { y: -f.size, x: Math.random() * w })
        g.globalAlpha = f.alpha
        g.drawImage(stamp, f.x + Math.sin(ms / 2400 + f.phase) * f.sway, f.y, f.size, f.size)
      }
    }
    const run = () => {
      cancelAnimationFrame(frame)
      if (!seen || document.hidden) return
      last = performance.now()
      frame = requestAnimationFrame(draw)
    }
    const size = new ResizeObserver(() => {
      const before = { w, h }
      w = canvas.clientWidth
      h = canvas.clientHeight
      // The flakes are soft dots, so they do not need the sharper pixels of a phone.
      canvas.width = w
      canvas.height = h
      const many = Math.min(MOST, Math.ceil((w * h) / AREA_PER_FLAKE))
      for (const f of flakes) {
        f.x *= w / (before.w || w)
        f.y *= h / (before.h || h)
      }
      flakes = flakes.slice(0, many)
      while (flakes.length < many) flakes.push(flake(w, h))
    })
    const view = new IntersectionObserver(([e]) => {
      seen = e?.isIntersecting ?? false
      run()
    })
    size.observe(canvas)
    view.observe(canvas)
    document.addEventListener('visibilitychange', run)
    return () => {
      cancelAnimationFrame(frame)
      size.disconnect()
      view.disconnect()
      document.removeEventListener('visibilitychange', run)
    }
  }, [])
  return <canvas ref={ref} className={className} aria-hidden="true" />
}

/**
 * Slow, light snow that fills its parent, behind everything written on it. The parent needs its own
 * layer (isolation: isolate). It stops when it is off screen or the tab is hidden, and it is not
 * drawn at all when the phone asks for less motion or the switch in Settings is off.
 */
export function Snow({ faint = false }: { faint?: boolean }) {
  const on = useSnow()
  const still = useReducedMotion()
  return on && !still ? <Falling className={`snow${faint ? ' faint' : ''}`} /> : null
}
