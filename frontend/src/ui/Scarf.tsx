type Point = [x: number, y: number]
/** A knitted tube: start, bend and end of its middle line, and how wide it is. */
type Tube = [from: Point, bend: Point, to: Point, width: number]

const STITCH = 6.6
const ROWS_PER_STRIPE = 3
const RED = { wool: '#8f111b', stitch: '#d12a37' }
const CREAM = { wool: '#cfb488', stitch: '#fbeed3' }

const at = ([a, b, c]: Tube, t: number): Point => [
  (1 - t) ** 2 * a[0] + 2 * (1 - t) * t * b[0] + t * t * c[0],
  (1 - t) ** 2 * a[1] + 2 * (1 - t) * t * b[1] + t * t * c[1],
]
const n = (v: number) => v.toFixed(1)

/** Works out one tube: the wool of each stripe, and the rows of V-shaped stitches on top. */
function knit(tube: Tube, startsCream: boolean) {
  const width = tube[3]
  const dense = Array.from({ length: 61 }, (_, i) => at(tube, i / 60))
  const length = dense.slice(1).reduce((sum, p, i) => sum + Math.hypot(p[0] - dense[i]![0], p[1] - dense[i]![1]), 0)
  const rows = Math.round(length / STITCH)
  const columns = Math.round(width / 8.5)
  const out = { redWool: '', creamWool: '', redStitch: '', creamStitch: '' }
  for (let row = 0; row < rows; row++) {
    const [x, y] = at(tube, (row + 0.5) / rows)
    const [x0, y0] = at(tube, row / rows)
    const [x1, y1] = at(tube, (row + 1) / rows)
    const long = Math.hypot(x1 - x0, y1 - y0) || 1
    /** Along the tube, and across it. */
    const [ax, ay] = [(x1 - x0) / long, (y1 - y0) / long]
    const p = (along: number, across: number) => `${n(x + ax * along - ay * across)} ${n(y + ay * along + ax * across)}`
    const cream = (Math.floor(row / ROWS_PER_STRIPE) % 2 === 0) === startsCream
    const half = long / 2 + 0.4
    const wool = `M${p(-half, -width / 2)}L${p(half, -width / 2)}L${p(half, width / 2)}L${p(-half, width / 2)}Z`
    let stitches = ''
    const wide = width / columns
    for (let c = 0; c < columns; c++) {
      const mid = -width / 2 + (c + 0.5) * wide
      for (const side of [-1, 1]) {
        const outer = mid + side * wide * 0.36
        stitches += `M${p(-long * 0.62, outer)}L${p(long * 0.34, mid + side * wide * 0.14)}`
      }
    }
    out[cream ? 'creamWool' : 'redWool'] += wool
    out[cream ? 'creamStitch' : 'redStitch'] += stitches
  }
  const [a, b, c] = tube
  return { ...out, line: `M${a.join(' ')}Q${b.join(' ')} ${c.join(' ')}`, width, lastCream: (Math.floor((rows - 1) / ROWS_PER_STRIPE) % 2 === 0) === startsCream }
}

/** Short loose threads at the end of a tail. */
function fringe(tube: Tube) {
  const [, b, c, width] = tube
  const long = Math.hypot(c[0] - b[0], c[1] - b[1])
  const [ax, ay] = [(c[0] - b[0]) / long, (c[1] - b[1]) / long]
  return Array.from({ length: 6 }, (_, i) => {
    const across = (i / 5 - 0.5) * (width - 4)
    const spread = across * 1.22
    const reach = 13 + (i % 2) * 2.5
    return `M${n(c[0] - ay * across - ax * 2)} ${n(c[1] + ax * across - ay * 2)}L${n(c[0] + ax * reach - ay * spread)} ${n(c[1] + ay * reach + ax * spread)}`
  })
}

// Drawn on the same 256 grid as the Phosphor microphone, whose body is 96 wide and ends at 176.
const UNDER_TAIL: Tube = [[160, 124], [154, 168], [158, 214], 30]
const LOWER: Tube = [[70, 121], [128, 153], [186, 121], 25]
const UPPER: Tube = [[69, 102], [128, 133], [187, 102], 25]
const OVER_TAIL: Tube = [[155, 101], [186, 138], [203, 190], 31]
const PARTS = [
  { ...knit(UNDER_TAIL, false), fringe: fringe(UNDER_TAIL) },
  { ...knit(LOWER, true), fringe: [] },
  { ...knit(UPPER, false), fringe: [] },
  { ...knit(OVER_TAIL, false), fringe: fringe(OVER_TAIL) },
]

/** A red and cream knitted scarf. It lies exactly over a Microphone icon of the same size. */
export function Scarf({ size }: { size: number }) {
  return (
    <svg className="scarf" width={size} height={size} viewBox="0 0 256 256" fill="none" strokeLinecap="round" aria-hidden="true">
      {PARTS.map((part) => (
        <g key={part.line}>
          {part.fringe.map((d, i) => (
            <path key={d} d={d} stroke={i % 2 ? CREAM.stitch : RED.stitch} strokeWidth="4" />
          ))}
          <path d={part.line} stroke="#5e0810" strokeOpacity="0.55" strokeWidth={part.width + 4} strokeLinecap="butt" />
          <path d={part.redWool} fill={RED.wool} />
          <path d={part.creamWool} fill={CREAM.wool} />
          <path d={part.redStitch} stroke={RED.stitch} strokeWidth="3.3" />
          <path d={part.creamStitch} stroke={CREAM.stitch} strokeWidth="3.3" />
        </g>
      ))}
    </svg>
  )
}
