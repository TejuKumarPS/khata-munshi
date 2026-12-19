import { useReducedMotion } from 'motion/react'
import { useEffect, useRef } from 'react'
import { micLevel } from '../audio'

/** live: follows the microphone. busy: a pulse runs along the line. speaking: the app is talking. */
export type WaveMode = 'calm' | 'live' | 'busy' | 'speaking'

const W = 600
const MID = 40
const POINTS = 110

function line(time: number, level: number, mode: WaveMode, strand: number): string {
  let d = ''
  const lag = strand * 0.5
  for (let i = 0; i <= POINTS; i++) {
    const u = i / POINTS
    const pinned = Math.sin(Math.PI * u)
    let y: number
    if (mode === 'busy') {
      const head = (time * 0.55) % 1.3
      y = Math.exp(-(((u - head + 0.15) / 0.1) ** 2)) * 13 * Math.sin(u * 70 - time * 12)
    } else {
      y = level * 34 * pinned * (0.65 * Math.sin(u * 34 - time * 15 - lag) + 0.35 * Math.sin(u * 61 + time * 23 + lag))
    }
    d += `${i ? 'L' : 'M'}${(u * W).toFixed(1)} ${(MID + y * (1 - strand * 0.3)).toFixed(2)}`
  }
  return d
}

const STRANDS = [0, 1, 2]

/** The voice line. Draws straight to the SVG, so nothing re-renders while it moves. */
export function Wave({ mode, className = '' }: { mode: WaveMode; className?: string }) {
  const paths = useRef<(SVGPathElement | null)[]>([])
  const svg = useRef<SVGSVGElement>(null)
  const still = useReducedMotion()

  useEffect(() => {
    const el = svg.current
    if (!el) return
    const draw = (t: number, level: number) =>
      paths.current.forEach((p, i) => p?.setAttribute('d', line(t, level, mode, i)))
    if (still) {
      draw(1, mode === 'calm' ? 0.08 : 0.3)
      return
    }
    let frame = 0
    let level = 0
    const loop = (ms: number) => {
      const t = ms / 1000
      const target =
        mode === 'live' ? Math.max(0.06, micLevel())
        : mode === 'calm' ? 0.1
        : 0.28 + 0.22 * Math.sin(t * 5.1) * Math.sin(t * 2.3)
      level += (target - level) * 0.22
      draw(mode === 'calm' ? t * 0.25 : t, level)
      frame = requestAnimationFrame(loop)
    }
    // Only draws while it is on screen.
    const watcher = new IntersectionObserver(([entry]) => {
      cancelAnimationFrame(frame)
      if (entry?.isIntersecting) frame = requestAnimationFrame(loop)
    })
    watcher.observe(el)
    return () => {
      cancelAnimationFrame(frame)
      watcher.disconnect()
    }
  }, [mode, still])

  return (
    <svg ref={svg} className={`wave ${className}`} viewBox={`0 0 ${W} 80`} preserveAspectRatio="none" aria-hidden="true">
      {STRANDS.map((i) => (
        <path
          key={i}
          ref={(node) => {
            paths.current[i] = node
          }}
          d={`M0 ${MID} H${W}`}
          fill="none"
          stroke="currentColor"
          strokeWidth={2.5 - i * 0.6}
          strokeLinecap="round"
          opacity={1 - i * 0.36}
          vectorEffect="non-scaling-stroke"
        />
      ))}
    </svg>
  )
}
