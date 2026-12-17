/** Canvas drawing and hit testing for map layers in display units. Paths are decimated to device
 *  pixels (vertices closer than ~0.7 px to the last kept one are skipped) and features outside the
 *  view are culled by their boxes, so large layers stay interactive. */
import type { Feature, Geom, Layer } from './model.ts'

/** device = [s·x + tx, −s·y + ty] */
export interface View {
  s: number
  tx: number
  ty: number
  W: number
  H: number
  dpr: number
}

export interface PaintTheme {
  bg: string
  fg: string
  muted: string
  grid: string
  halo: string
  select: string
}

const visibleBox = (v: View, b: [number, number, number, number] | undefined, pad = 0): boolean => {
  if (!b) return false
  const x0 = v.s * b[0] + v.tx
  const x1 = v.s * b[2] + v.tx
  const y0 = -v.s * b[3] + v.ty
  const y1 = -v.s * b[1] + v.ty
  return x1 >= -pad && x0 <= v.W + pad && y1 >= -pad && y0 <= v.H + pad
}

function tracePath(g: CanvasRenderingContext2D, v: View, a: number[], close: boolean): void {
  const n = a.length
  if (n < 4) return
  let lx = v.s * a[0] + v.tx
  let ly = -v.s * a[1] + v.ty
  g.moveTo(lx, ly)
  const tol = 0.7 * v.dpr
  for (let i = 2; i < n; i += 2) {
    const x = v.s * a[i] + v.tx
    const y = -v.s * a[i + 1] + v.ty
    if (i < n - 2 && Math.abs(x - lx) < tol && Math.abs(y - ly) < tol) continue
    g.lineTo(x, y)
    lx = x
    ly = y
  }
  if (close) g.closePath()
}

export interface PaintOptions {
  theme: PaintTheme
  icons: (ImageBitmap | null)[]
  labels: boolean
  /** Feature to outline as selected. */
  selected?: Feature | null
  hover?: Feature | null
  /** Layers in drawing order (bottom first). */
  layers: Layer[]
  overlayImages: Map<object, ImageBitmap>
}

/** Fill alpha for polygons: layer colours are translucent, explicit styles a little stronger. */
const FILL_ALPHA = 0.32
const STYLE_FILL_ALPHA = 0.55

export function paintLayers(g: CanvasRenderingContext2D, v: View, o: PaintOptions): { drawn: number } {
  let drawn = 0
  const d = v.dpr
  // Pictures first (ground overlays, tiles), then polygons, lines and points across layers.
  for (const l of o.layers) {
    if (!l.visible || !l.overlays) continue
    for (const ov of l.overlays) {
      const img = o.overlayImages.get(ov)
      if (!img) continue
      const x0 = v.s * Math.min(ov.x0, ov.x1) + v.tx
      const x1 = v.s * Math.max(ov.x0, ov.x1) + v.tx
      const y0 = -v.s * Math.max(ov.y0, ov.y1) + v.ty
      const y1 = -v.s * Math.min(ov.y0, ov.y1) + v.ty
      if (x1 < 0 || x0 > v.W || y1 < 0 || y0 > v.H) continue
      g.globalAlpha = 0.9
      g.imageSmoothingEnabled = true
      g.drawImage(img, x0, y0, x1 - x0 + 0.5, y1 - y0 + 0.5)
      g.globalAlpha = 1
    }
  }
  g.lineJoin = 'round'
  g.lineCap = 'round'
  for (const l of o.layers) {
    if (!l.visible) continue
    for (const f of l.features) {
      const geom = f.geom
      if (!geom || !geom.polys.length || f.style?.hidden || !visibleBox(v, f.bbox)) continue
      // sub-pixel polygons: a dot
      g.beginPath()
      for (const p of geom.polys) for (const r of p) tracePath(g, v, r, true)
      const fill = f.style?.fill ?? l.color
      g.globalAlpha = f.style?.fill ? STYLE_FILL_ALPHA : FILL_ALPHA
      g.fillStyle = fill
      g.fill('evenodd')
      g.globalAlpha = 1
      g.strokeStyle = f.style?.stroke ?? l.color
      g.lineWidth = (f.style?.width ?? 1.2) * d
      g.stroke()
      drawn++
    }
  }
  for (const l of o.layers) {
    if (!l.visible) continue
    for (const f of l.features) {
      const geom = f.geom
      if (!geom || !geom.lines.length || f.style?.hidden || !visibleBox(v, f.bbox, 4)) continue
      g.beginPath()
      for (const a of geom.lines) tracePath(g, v, a, false)
      g.strokeStyle = o.theme.halo
      g.lineWidth = ((f.style?.width ?? 2) + 2) * d
      g.globalAlpha = 0.5
      g.stroke()
      g.globalAlpha = 1
      g.strokeStyle = f.style?.stroke ?? l.color
      g.lineWidth = (f.style?.width ?? 2) * d
      g.stroke()
      drawn++
    }
  }
  const labels: { x: number; y: number; text: string; center?: boolean }[] = []
  // point markers on screen: polygon labels keep clear of them
  const markers: [number, number, number, number][] = []
  for (const l of o.layers) {
    if (!l.visible) continue
    for (const f of l.features) {
      const geom = f.geom
      if (!geom || f.style?.hidden) continue
      if (geom.pts.length && visibleBox(v, f.bbox, 12)) {
        const icon = f.style?.icon != null ? o.icons[f.style.icon] : null
        const r = (f.style?.radius ?? 4.5) * d
        for (let i = 0; i + 1 < geom.pts.length; i += 2) {
          const x = v.s * geom.pts[i] + v.tx
          const y = -v.s * geom.pts[i + 1] + v.ty
          if (x < -20 || x > v.W + 20 || y < -20 || y > v.H + 20) continue
          if (icon) {
            const sz = 22 * d
            g.drawImage(icon, x - sz / 2, y - sz / 2, sz, sz)
          } else {
            g.beginPath()
            g.arc(x, y, r, 0, Math.PI * 2)
            g.fillStyle = f.style?.fill ?? l.color
            g.fill()
            g.lineWidth = 1.5 * d
            g.strokeStyle = o.theme.halo
            g.stroke()
          }
          if (o.labels && markers.length < 5000) markers.push([x - r, y - r, x + r, y + r])
          if (o.labels && f.name && i === 0) labels.push({ x: x + r + 3 * d, y, text: f.name })
        }
        drawn++
      }
      if (o.labels && f.name && !geom.pts.length && geom.polys.length && f.bbox && visibleBox(v, f.bbox)) {
        const w = (f.bbox[2] - f.bbox[0]) * v.s
        if (w > 40 * d) labels.push({ x: v.s * ((f.bbox[0] + f.bbox[2]) / 2) + v.tx, y: -v.s * ((f.bbox[1] + f.bbox[3]) / 2) + v.ty, text: f.name, center: true })
      }
    }
  }
  // highlight
  for (const [f, color, w] of [
    [o.hover, o.theme.select, 2],
    [o.selected, o.theme.select, 3.5]
  ] as [Feature | null | undefined, string, number][]) {
    if (!f?.geom) continue
    g.save()
    g.strokeStyle = color
    g.lineWidth = w * d
    g.beginPath()
    outline(g, v, f.geom, 7 * d)
    g.stroke()
    g.restore()
  }
  if (labels.length && labels.length <= 600) {
    g.font = `${11.5 * d}px system-ui, "Segoe UI", "Malgun Gothic", "Apple SD Gothic Neo", sans-serif`
    g.textBaseline = 'middle'
    g.lineJoin = 'round'
    const taken: [number, number, number, number][] = [...markers]
    // point labels first, then polygon labels where there is room
    labels.sort((a, b) => Number(!!a.center) - Number(!!b.center))
    for (const lb of labels) {
      const t = lb.text.length > 32 ? lb.text.slice(0, 31) + '…' : lb.text
      const w = g.measureText(t).width
      const x = lb.center ? lb.x - w / 2 : lb.x
      const box: [number, number, number, number] = [x, lb.y - 8 * d, x + w, lb.y + 8 * d]
      if (taken.some((b) => b[0] < box[2] && box[0] < b[2] && b[1] < box[3] && box[1] < b[3])) continue
      taken.push(box)
      g.lineWidth = 3 * d
      g.strokeStyle = o.theme.halo
      g.strokeText(t, x, lb.y)
      g.fillStyle = o.theme.fg
      g.fillText(t, x, lb.y)
    }
  }
  return { drawn }
}

function outline(g: CanvasRenderingContext2D, v: View, geom: Geom, r: number): void {
  for (const p of geom.polys) for (const ring of p) tracePath(g, v, ring, true)
  for (const a of geom.lines) tracePath(g, v, a, false)
  for (let i = 0; i + 1 < geom.pts.length; i += 2) {
    const x = v.s * geom.pts[i] + v.tx
    const y = -v.s * geom.pts[i + 1] + v.ty
    g.moveTo(x + r, y)
    g.arc(x, y, r, 0, Math.PI * 2)
  }
}

// ---------------------------------------------------------------------------------------------
// Hit testing (display units)

function segDist2(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax
  const dy = by - ay
  const l = dx * dx + dy * dy
  let t = l > 0 ? ((px - ax) * dx + (py - ay) * dy) / l : 0
  t = t < 0 ? 0 : t > 1 ? 1 : t
  const x = ax + t * dx - px
  const y = ay + t * dy - py
  return x * x + y * y
}

function inRing(x: number, y: number, r: number[]): boolean {
  let inside = false
  const n = r.length
  for (let i = 0, j = n - 2; i < n; j = i, i += 2) {
    const yi = r[i + 1]
    const yj = r[j + 1]
    if (yi > y !== yj > y && x < ((r[j] - r[i]) * (y - yi)) / (yj - yi) + r[i]) inside = !inside
  }
  return inside
}

/** The topmost feature at world point (x, y); `tol` is the pick radius in world units. Points beat lines beat polygons. */
export function hitTest(layers: Layer[], x: number, y: number, tol: number): { layer: Layer; feature: Feature; index: number } | null {
  const t2 = tol * tol
  const near = (b: [number, number, number, number] | undefined, pad: number) => !!b && x >= b[0] - pad && x <= b[2] + pad && y >= b[1] - pad && y <= b[3] + pad
  for (let pass = 0; pass < 3; pass++) {
    for (let li = layers.length - 1; li >= 0; li--) {
      const l = layers[li]
      if (!l.visible) continue
      for (let fi = l.features.length - 1; fi >= 0; fi--) {
        const f = l.features[fi]
        const g = f.geom
        if (!g || f.style?.hidden) continue
        if (pass === 0) {
          if (!g.pts.length || !near(f.bbox, tol * 1.6)) continue
          for (let i = 0; i + 1 < g.pts.length; i += 2) {
            const dx = g.pts[i] - x
            const dy = g.pts[i + 1] - y
            if (dx * dx + dy * dy <= t2 * 2.5) return { layer: l, feature: f, index: fi }
          }
        } else if (pass === 1) {
          if (!g.lines.length || !near(f.bbox, tol)) continue
          for (const a of g.lines) for (let i = 2; i < a.length; i += 2) if (segDist2(x, y, a[i - 2], a[i - 1], a[i], a[i + 1]) <= t2) return { layer: l, feature: f, index: fi }
        } else {
          if (!g.polys.length || !near(f.bbox, 0)) continue
          for (const p of g.polys) {
            let inside = false
            for (const r of p) if (inRing(x, y, r)) inside = !inside
            if (inside) return { layer: l, feature: f, index: fi }
          }
        }
      }
    }
  }
  return null
}
