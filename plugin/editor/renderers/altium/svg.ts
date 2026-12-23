/** SVG output for the Altium views: world units with y down (schematics: 10 mil; boards: mil), colours
 *  passed through the theme's paint function, bounds kept as items are added. */
import { Box, esc, fmt } from '../kicad/scene.ts'

export { Box, esc, fmt }

export type Pt = [number, number]

export class Svg {
  readonly parts: string[] = []
  readonly box = new Box()
  constructor(readonly paint: (c: string) => string) {}
  push(s: string): void {
    this.parts.push(s)
  }
  grow(x: number, y: number, pad = 0): void {
    this.box.add(x, y, pad)
  }
  toString(): string {
    return this.parts.join('')
  }
}

export function pathD(pts: Pt[], closed = false): string {
  if (!pts.length) return ''
  let d = `M${fmt(pts[0][0])} ${fmt(pts[0][1])}`
  for (let i = 1; i < pts.length; i++) d += `L${fmt(pts[i][0])} ${fmt(pts[i][1])}`
  return closed ? d + 'Z' : d
}

/** Points along an ellipse arc from `a0` to `a1` degrees (counter-clockwise, y up), in y-up coordinates. */
export function arcPoints(cx: number, cy: number, rx: number, ry: number, a0: number, a1: number): Pt[] {
  let span = a1 - a0
  while (span <= 0) span += 360
  if (span > 360) span = 360
  const n = Math.max(6, Math.min(180, Math.ceil(span / 4)))
  const out: Pt[] = []
  for (let i = 0; i <= n; i++) {
    const a = ((a0 + (span * i) / n) * Math.PI) / 180
    out.push([cx + rx * Math.cos(a), cy + ry * Math.sin(a)])
  }
  return out
}

/** Hex colour → HSL lightness-inverted for a dark canvas, keeping the hue (Altium's colours are picked for a
 *  light sheet). */
export function darken(hex: string): string {
  const m = /^#([0-9a-f]{6})$/i.exec(hex)
  if (!m) return hex
  const n = Number.parseInt(m[1], 16)
  const r = ((n >> 16) & 255) / 255
  const g = ((n >> 8) & 255) / 255
  const b = (n & 255) / 255
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const l = (max + min) / 2
  let hh = 0
  let s = 0
  if (max !== min) {
    const d = max - min
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
    hh = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4
    hh /= 6
  }
  const l2 = 0.1 + 0.8 * (1 - l)
  // pale tints (sheet paper, note fills) become near-neutral darks instead of saturated browns
  const s2 = s * (l > 0.85 ? 0.85 * Math.max(0.15, (1 - l) / 0.15) : 0.85)
  const q = l2 < 0.5 ? l2 * (1 + s2) : l2 + s2 - l2 * s2
  const p = 2 * l2 - q
  const ch = (t: number) => {
    if (t < 0) t += 1
    if (t > 1) t -= 1
    if (t < 1 / 6) return p + (q - p) * 6 * t
    if (t < 1 / 2) return q
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6
    return p
  }
  const to = (v: number) =>
    Math.round(Math.max(0, Math.min(1, v)) * 255)
      .toString(16)
      .padStart(2, '0')
  return s2 === 0 ? `#${to(l2)}${to(l2)}${to(l2)}` : `#${to(ch(hh + 1 / 3))}${to(ch(hh))}${to(ch(hh - 1 / 3))}`
}

export const identity = (c: string): string => c
