/** A SolidCraft sketch (a `sketch` feature's `sketch`: solved point positions, curves that name
 *  them by index) as an SVG drawing in the sketch's own plane. Pure string output: no DOM. */

interface Pt {
  id?: string
  pos?: [number, number]
}

interface Cv {
  id?: string
  type?: string
  construction?: boolean
  a?: number
  b?: number
  c?: number
  r?: number
  apex?: number
  rho?: number
  pts?: number[]
  degree?: number
}

export interface SketchSvg {
  svg: string
  curves: number
  /** Curves of kinds this drawing does not know (counted, not drawn). */
  unknown: number
  width: number
  height: number
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)

export function sketchSvg(sketch: unknown, opts: { stroke: string; construction: string; point: string }): SketchSvg | null {
  const s = sketch as { points?: Pt[]; curves?: Cv[] } | null
  if (!s || !Array.isArray(s.points) || !Array.isArray(s.curves)) return null
  const P = s.points.map((p) => (Array.isArray(p?.pos) && p.pos.length >= 2 && p.pos.every((x) => typeof x === 'number' && Number.isFinite(x)) ? p.pos : null))
  const at = (i: number | undefined) => (typeof i === 'number' ? (P[i] ?? null) : null)
  const parts: string[] = []
  const lo = [Infinity, Infinity]
  const hi = [-Infinity, -Infinity]
  const grow = (x: number, y: number) => {
    lo[0] = Math.min(lo[0], x)
    lo[1] = Math.min(lo[1], y)
    hi[0] = Math.max(hi[0], x)
    hi[1] = Math.max(hi[1], y)
  }
  let unknown = 0
  // y is flipped once at the end (SVG y grows downwards), so paths are written in sketch units
  for (const c of s.curves) {
    const dash = c.construction ? ' stroke-dasharray="4 3" class="cons"' : ''
    const col = c.construction ? opts.construction : opts.stroke
    switch (c.type) {
      case 'line': {
        const a = at(c.a)
        const b = at(c.b)
        if (!a || !b) {
          unknown++
          break
        }
        grow(a[0], a[1])
        grow(b[0], b[1])
        parts.push(`<path d="M${a[0]} ${a[1]}L${b[0]} ${b[1]}" stroke="${col}"${dash}/>`)
        break
      }
      case 'circle': {
        const o = at(c.c)
        if (!o || !(typeof c.r === 'number' && c.r > 0)) {
          unknown++
          break
        }
        grow(o[0] - c.r, o[1] - c.r)
        grow(o[0] + c.r, o[1] + c.r)
        parts.push(`<circle cx="${o[0]}" cy="${o[1]}" r="${c.r}" stroke="${col}"${dash}/>`)
        break
      }
      case 'arc': {
        // counter-clockwise from a to b about c
        const o = at(c.c)
        const a = at(c.a)
        const b = at(c.b)
        if (!o || !a || !b) {
          unknown++
          break
        }
        const r = Math.hypot(a[0] - o[0], a[1] - o[1])
        const t0 = Math.atan2(a[1] - o[1], a[0] - o[0])
        let t1 = Math.atan2(b[1] - o[1], b[0] - o[0])
        while (t1 <= t0) t1 += 2 * Math.PI
        const n = Math.max(4, Math.ceil(((t1 - t0) / (2 * Math.PI)) * 64))
        let d = ''
        for (let i = 0; i <= n; i++) {
          const t = t0 + ((t1 - t0) * i) / n
          const x = o[0] + r * Math.cos(t)
          const y = o[1] + r * Math.sin(t)
          grow(x, y)
          d += `${i ? 'L' : 'M'}${x} ${y}`
        }
        parts.push(`<path d="${d}" stroke="${col}"${dash}/>`)
        break
      }
      case 'spline': {
        // control polygon through a B-spline of its degree, uniform clamped knots
        const ctrl = (c.pts ?? []).map(at).filter((p): p is [number, number] => !!p)
        const deg = Math.max(1, Math.min(c.degree ?? 3, ctrl.length - 1))
        if (ctrl.length < 2) {
          unknown++
          break
        }
        const n = ctrl.length
        const knots: number[] = []
        for (let i = 0; i <= deg; i++) knots.push(0)
        for (let i = 1; i < n - deg; i++) knots.push(i / (n - deg))
        for (let i = 0; i <= deg; i++) knots.push(1)
        let d = ''
        const steps = Math.max(16, n * 12)
        for (let i = 0; i <= steps; i++) {
          const q = deBoor2(knots, ctrl, deg, i / steps)
          grow(q[0], q[1])
          d += `${i ? 'L' : 'M'}${q[0]} ${q[1]}`
        }
        parts.push(`<path d="${d}" stroke="${col}"${dash}/>`)
        break
      }
      case 'conic': {
        // a rational quadratic from a to b with apex as its middle control point, weight rho / (1 - rho)
        const a = at(c.a)
        const b = at(c.b)
        const m = at(c.apex)
        const rho = typeof c.rho === 'number' ? c.rho : 0.5
        if (!a || !b || !m || !(rho > 0 && rho < 1)) {
          unknown++
          break
        }
        const w = rho / (1 - rho)
        let d = ''
        for (let i = 0; i <= 32; i++) {
          const t = i / 32
          const b0 = (1 - t) * (1 - t)
          const b1 = 2 * t * (1 - t) * w
          const b2 = t * t
          const den = b0 + b1 + b2
          const x = (a[0] * b0 + m[0] * b1 + b[0] * b2) / den
          const y = (a[1] * b0 + m[1] * b1 + b[1] * b2) / den
          grow(x, y)
          d += `${i ? 'L' : 'M'}${x} ${y}`
        }
        parts.push(`<path d="${d}" stroke="${col}"${dash}/>`)
        break
      }
      default:
        unknown++
    }
  }
  // the origin and free points
  const origin = P[0]
  if (origin) grow(origin[0], origin[1])
  if (!Number.isFinite(lo[0])) return { svg: '', curves: s.curves.length, unknown, width: 0, height: 0 }
  const w = Math.max(hi[0] - lo[0], 1e-6)
  const h = Math.max(hi[1] - lo[1], 1e-6)
  const pad = Math.max(w, h) * 0.06
  const vb = [lo[0] - pad, -(hi[1] + pad), w + 2 * pad, h + 2 * pad]
  const marks = origin ? `<path d="M${origin[0] - pad / 2} ${origin[1]}H${origin[0] + pad / 2}M${origin[0]} ${origin[1] - pad / 2}V${origin[1] + pad / 2}" stroke="${opts.point}"/>` : ''
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb.join(' ')}" fill="none" stroke-width="1.4" vector-effect="non-scaling-stroke" stroke-linecap="round">` +
    `<g transform="scale(1,-1)" style="vector-effect:non-scaling-stroke">${marks}${parts.join('')}</g></svg>`
  return { svg: svg.replace(/<(path|circle)/g, '<$1 vector-effect="non-scaling-stroke"'), curves: s.curves.length, unknown, width: w, height: h }
}

function deBoor2(knots: number[], ctrl: [number, number][], p: number, t: number): [number, number] {
  const n = ctrl.length
  let k = p
  while (k < n - 1 && t >= knots[k + 1]) k++
  const d = ctrl.slice(k - p, k + 1).map((q) => [q[0], q[1]])
  for (let r = 1; r <= p; r++) {
    for (let j = p; j >= r; j--) {
      const i = k - p + j
      const den = knots[i + p - r + 1] - knots[i]
      const a = den === 0 ? 0 : (t - knots[i]) / den
      d[j] = [(1 - a) * d[j - 1][0] + a * d[j][0], (1 - a) * d[j - 1][1] + a * d[j][1]]
    }
  }
  return [d[p][0], d[p][1]]
}

export { esc as escapeXml }
