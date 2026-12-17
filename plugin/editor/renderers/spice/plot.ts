/** Waveform plot on a canvas: one y-axis per plot (several units become stacked plots sharing the x-axis),
 *  linear or logarithmic x, engineering-notation ticks, a crosshair with a value tooltip, drag to zoom into
 *  an x-range, double-click (or the reset button) to zoom out. Many points are reduced to a min/max pair per
 *  pixel column, so long transients stay quick. */
import { formatEng } from './netlist.ts'

/** Categorical slots in fixed order, stepped separately for the light and dark surfaces (colour-vision
 *  separation checked between neighbours); a ninth series is never given a generated colour. */
export const SERIES_LIGHT = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647']
export const SERIES_DARK = ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263']
export const MAX_SERIES = SERIES_LIGHT.length

export interface Trace {
  name: string
  x: Float64Array
  y: Float64Array
  /** Categorical slot (0-7): the colour follows the entity, not its position in the list. */
  slot: number
  dashed?: boolean
}

export interface Panel {
  /** Axis title, e.g. `V`, `A`, `dB`, `Phase (°)`. */
  unit: string
  /** Unit after a value in the tooltip, when it differs from the axis title (`°`). */
  valueUnit?: string
  traces: Trace[]
}

export interface PlotSpec {
  xLabel: string
  xUnit: string
  xLog: boolean
  panels: Panel[]
}

export interface PlotHandle {
  set(spec: PlotSpec): void
  resetZoom(): void
  destroy(): void
}

interface Colors {
  surface: string
  text: string
  muted: string
  grid: string
  axis: string
  series: string[]
}

function colors(dark: boolean): Colors {
  return dark
    ? { surface: '#191919', text: '#efefef', muted: '#9c9c9c', grid: 'rgba(255,255,255,0.08)', axis: 'rgba(255,255,255,0.28)', series: SERIES_DARK }
    : { surface: '#ffffff', text: '#191919', muted: '#666666', grid: 'rgba(0,0,0,0.07)', axis: 'rgba(0,0,0,0.3)', series: SERIES_LIGHT }
}

const PAD_L = 64
const PAD_R = 16
const PAD_T = 10
const GAP = 22
const PAD_B = 34

export function createPlot(host: HTMLElement, isDark: () => boolean): PlotHandle {
  const wrap = document.createElement('div')
  wrap.className = 'sp-plot'
  wrap.style.cssText = 'position:relative;width:100%;user-select:none;touch-action:none'
  const canvas = document.createElement('canvas')
  canvas.style.cssText = 'display:block;width:100%;border-radius:6px'
  const tip = document.createElement('div')
  tip.className = 'sp-tip'
  tip.style.cssText =
    'position:absolute;pointer-events:none;display:none;padding:6px 8px;border-radius:6px;font:12px/1.45 system-ui,sans-serif;white-space:nowrap;box-shadow:0 2px 8px rgba(0,0,0,.25);z-index:2'
  wrap.append(canvas, tip)
  host.append(wrap)

  let spec: PlotSpec | null = null
  let full: [number, number] = [0, 1]
  let view: [number, number] = [0, 1]
  let hoverX: number | null = null
  let drag: { x0: number; x1: number } | null = null
  let cssW = 0
  let cssH = 0

  const panelH = (): number => {
    const n = spec?.panels.length || 1
    return Math.max(120, Math.min(300, Math.round((cssW * 0.5) / n)))
  }
  const toPx = (x: number): number => {
    const [a, b] = spec?.xLog ? [Math.log10(view[0]), Math.log10(view[1])] : view
    const v = spec?.xLog ? Math.log10(Math.max(x, 1e-300)) : x
    return PAD_L + ((v - a) / (b - a || 1)) * (cssW - PAD_L - PAD_R)
  }
  const fromPx = (px: number): number => {
    const [a, b] = spec?.xLog ? [Math.log10(view[0]), Math.log10(view[1])] : view
    const v = a + ((px - PAD_L) / (cssW - PAD_L - PAD_R)) * (b - a)
    return spec?.xLog ? Math.pow(10, v) : v
  }

  function layout(): void {
    cssW = Math.max(240, wrap.clientWidth || host.clientWidth || 600)
    const n = spec?.panels.length || 1
    cssH = PAD_T + n * panelH() + (n - 1) * GAP + PAD_B
    const dpr = Math.min(window.devicePixelRatio || 1, 3)
    canvas.width = Math.round(cssW * dpr)
    canvas.height = Math.round(cssH * dpr)
    canvas.style.height = `${cssH}px`
    draw()
  }

  function draw(): void {
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const c = colors(isDark())
    const dpr = canvas.width / cssW
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.fillStyle = c.surface
    ctx.fillRect(0, 0, cssW, cssH)
    if (!spec || !spec.panels.length) return
    ctx.font = '11px system-ui, sans-serif'
    const xTicks = spec.xLog ? logTicks(view[0], view[1]) : niceTicks(view[0], view[1], Math.max(3, Math.floor((cssW - PAD_L) / 90)))
    const ph = panelH()
    spec.panels.forEach((panel, pi) => {
      const top = PAD_T + pi * (ph + GAP)
      const bottom = top + ph
      // y range over the visible x-range
      let lo = Infinity
      let hi = -Infinity
      for (const t of panel.traces) {
        for (let i = 0; i < t.x.length; i++) {
          const x = t.x[i]
          if (x < view[0] || x > view[1]) continue
          const y = t.y[i]
          if (!Number.isFinite(y)) continue
          if (y < lo) lo = y
          if (y > hi) hi = y
        }
      }
      if (!Number.isFinite(lo)) {
        lo = 0
        hi = 1
      }
      if (hi - lo < Math.max(Math.abs(hi), Math.abs(lo)) * 1e-9 || hi === lo) {
        const d = Math.abs(hi) * 0.1 || 1
        lo -= d
        hi += d
      }
      const yt = niceTicks(lo, hi, Math.max(3, Math.floor(ph / 40)))
      lo = Math.min(lo, yt[0])
      hi = Math.max(hi, yt[yt.length - 1])
      const toY = (y: number): number => bottom - ((y - lo) / (hi - lo)) * ph
      // grid
      ctx.strokeStyle = c.grid
      ctx.lineWidth = 1
      ctx.beginPath()
      for (const y of yt) {
        const py = Math.round(toY(y)) + 0.5
        ctx.moveTo(PAD_L, py)
        ctx.lineTo(cssW - PAD_R, py)
      }
      for (const x of xTicks) {
        const px = Math.round(toPx(x)) + 0.5
        ctx.moveTo(px, top)
        ctx.lineTo(px, bottom)
      }
      ctx.stroke()
      ctx.strokeStyle = c.axis
      ctx.beginPath()
      ctx.moveTo(PAD_L + 0.5, top)
      ctx.lineTo(PAD_L + 0.5, bottom + 0.5)
      ctx.lineTo(cssW - PAD_R, bottom + 0.5)
      ctx.stroke()
      // y labels
      ctx.fillStyle = c.muted
      ctx.textAlign = 'right'
      ctx.textBaseline = 'middle'
      for (const y of yt) ctx.fillText(fmt(y, 3), PAD_L - 6, toY(y))
      ctx.save()
      ctx.translate(12, top + ph / 2)
      ctx.rotate(-Math.PI / 2)
      ctx.textAlign = 'center'
      ctx.fillText(panel.unit, 0, 0)
      ctx.restore()
      // traces
      ctx.save()
      ctx.beginPath()
      ctx.rect(PAD_L, top - 1, cssW - PAD_L - PAD_R, ph + 2)
      ctx.clip()
      ctx.lineWidth = 2
      ctx.lineJoin = 'round'
      for (const t of panel.traces) {
        ctx.strokeStyle = c.series[t.slot % c.series.length]
        ctx.setLineDash(t.dashed ? [6, 4] : [])
        drawTrace(ctx, t, toPx, toY, cssW, view)
      }
      ctx.setLineDash([])
      ctx.restore()
      // crosshair dots
      if (hoverX !== null) {
        for (const t of panel.traces) {
          const i = nearest(t.x, hoverX)
          if (i < 0) continue
          ctx.fillStyle = c.series[t.slot % c.series.length]
          ctx.strokeStyle = c.surface
          ctx.lineWidth = 2
          ctx.beginPath()
          ctx.arc(toPx(t.x[i]), toY(t.y[i]), 4, 0, Math.PI * 2)
          ctx.fill()
          ctx.stroke()
        }
      }
    })
    // x labels (under the last panel)
    const lastBottom = PAD_T + spec.panels.length * ph + (spec.panels.length - 1) * GAP
    ctx.fillStyle = c.muted
    ctx.textAlign = 'center'
    ctx.textBaseline = 'top'
    for (const x of xTicks) {
      const px = toPx(x)
      if (px < PAD_L - 1 || px > cssW - PAD_R + 1) continue
      ctx.fillText(fmt(x, 3) + spec.xUnit, px, lastBottom + 6)
    }
    ctx.textAlign = 'right'
    ctx.fillText(spec.xLabel, cssW - PAD_R, lastBottom + 20)
    if (hoverX !== null) {
      ctx.strokeStyle = c.axis
      ctx.lineWidth = 1
      ctx.beginPath()
      const px = Math.round(toPx(hoverX)) + 0.5
      ctx.moveTo(px, PAD_T)
      ctx.lineTo(px, lastBottom)
      ctx.stroke()
    }
    if (drag) {
      ctx.fillStyle = isDark() ? 'rgba(255,255,255,0.10)' : 'rgba(0,0,0,0.08)'
      const a = Math.min(drag.x0, drag.x1)
      ctx.fillRect(a, PAD_T, Math.abs(drag.x1 - drag.x0), lastBottom - PAD_T)
    }
  }

  function showTip(px: number, py: number): void {
    if (!spec || hoverX === null) {
      tip.style.display = 'none'
      return
    }
    const c = colors(isDark())
    tip.style.background = c.surface
    tip.style.color = c.text
    tip.style.border = `1px solid ${c.axis}`
    tip.replaceChildren()
    const head = document.createElement('div')
    head.style.color = c.muted
    head.textContent = `${spec.xLabel} = ${fmt(hoverX, 5)} ${spec.xUnit}`
    tip.append(head)
    for (const panel of spec.panels) {
      for (const t of panel.traces) {
        const i = nearest(t.x, hoverX)
        if (i < 0) continue
        const row = document.createElement('div')
        const sw = document.createElement('span')
        sw.style.cssText = `display:inline-block;width:10px;height:3px;margin-right:6px;vertical-align:middle;border-radius:2px;background:${c.series[t.slot % c.series.length]}`
        row.append(sw, `${t.name}: ${fmt(t.y[i], 5)} ${panel.valueUnit ?? panel.unit}`)
        tip.append(row)
      }
    }
    tip.style.display = 'block'
    const w = tip.offsetWidth
    tip.style.left = `${px + 14 + w > cssW ? Math.max(0, px - 14 - w) : px + 14}px`
    tip.style.top = `${Math.max(0, py - 10)}px`
  }

  const local = (e: PointerEvent): [number, number] => {
    const r = canvas.getBoundingClientRect()
    return [e.clientX - r.left, e.clientY - r.top]
  }
  canvas.addEventListener('pointermove', (e) => {
    if (!spec) return
    const [px, py] = local(e)
    if (drag) drag.x1 = Math.max(PAD_L, Math.min(cssW - PAD_R, px))
    hoverX = px >= PAD_L && px <= cssW - PAD_R ? fromPx(px) : null
    draw()
    showTip(px, py)
  })
  canvas.addEventListener('pointerleave', () => {
    hoverX = null
    tip.style.display = 'none'
    draw()
  })
  canvas.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || e.pointerType === 'touch') return
    const [px] = local(e)
    if (px < PAD_L) return
    drag = { x0: px, x1: px }
    canvas.setPointerCapture(e.pointerId)
  })
  canvas.addEventListener('pointerup', () => {
    if (!drag) return
    const a = Math.min(drag.x0, drag.x1)
    const b = Math.max(drag.x0, drag.x1)
    drag = null
    if (b - a > 6) view = [fromPx(a), fromPx(b)]
    draw()
  })
  canvas.addEventListener('dblclick', () => {
    view = [...full]
    draw()
  })
  // Re-layout outside the observer callback: resizing the canvas can change the wrapper's size,
  // which inside the callback logs "ResizeObserver loop completed with undelivered notifications"
  // as a frame error (seen on macOS Orca).
  let roTimer = 0
  const ro = new ResizeObserver(() => {
    if (roTimer) return
    roTimer = window.setTimeout(() => {
      roTimer = 0
      if (wrap.isConnected && Math.abs((wrap.clientWidth || 0) - cssW) > 1) layout()
    }, 0)
  })
  ro.observe(wrap)

  return {
    set(s) {
      spec = s
      let lo = Infinity
      let hi = -Infinity
      for (const p of s.panels)
        for (const t of p.traces)
          if (t.x.length) {
            lo = Math.min(lo, s.xLog ? positiveMin(t.x) : t.x[0], s.xLog ? positiveMin(t.x) : t.x[t.x.length - 1])
            hi = Math.max(hi, t.x[0], t.x[t.x.length - 1])
          }
      if (!Number.isFinite(lo) || !Number.isFinite(hi) || lo === hi) {
        lo = Number.isFinite(lo) ? lo - 0.5 : 0
        hi = Number.isFinite(hi) ? hi + 0.5 : 1
      }
      full = [lo, hi]
      view = [lo, hi]
      layout()
    },
    resetZoom() {
      view = [...full]
      draw()
    },
    destroy() {
      ro.disconnect()
      wrap.remove()
    }
  }
}

/** Engineering notation for people (M and µ instead of SPICE's MEG and u). */
export function fmt(v: number, digits: number): string {
  return formatEng(v, digits).replace(/MEG$/, 'M').replace(/u$/, 'µ')
}

function positiveMin(a: Float64Array): number {
  let m = Infinity
  for (const v of a) if (v > 0 && v < m) m = v
  return m
}

/** Draws a trace; with more than ~2 points per pixel, each pixel column draws its min/max. */
function drawTrace(ctx: CanvasRenderingContext2D, t: Trace, toPx: (x: number) => number, toY: (y: number) => number, width: number, view: [number, number]): void {
  const n = t.x.length
  if (!n) return
  let i0 = 0
  let i1 = n - 1
  // x is sorted for time/frequency/sweeps: find the visible slice (with one point of margin)
  if (t.x[n - 1] >= t.x[0]) {
    i0 = Math.max(0, lowerBound(t.x, view[0]) - 1)
    i1 = Math.min(n - 1, lowerBound(t.x, view[1]) + 1)
  }
  ctx.beginPath()
  if (n === 1) {
    const px = toPx(t.x[0])
    const py = toY(t.y[0])
    ctx.moveTo(px - 4, py)
    ctx.lineTo(px + 4, py)
    ctx.stroke()
    return
  }
  const dense = i1 - i0 > width * 2
  if (!dense) {
    let started = false
    for (let i = i0; i <= i1; i++) {
      const y = t.y[i]
      if (!Number.isFinite(y)) {
        started = false
        continue
      }
      const px = toPx(t.x[i])
      const py = toY(y)
      if (started) ctx.lineTo(px, py)
      else ctx.moveTo(px, py)
      started = true
    }
  } else {
    let col = -1
    let mn = 0
    let mx = 0
    let first = true
    const flush = (): void => {
      if (col < 0) return
      if (first) {
        ctx.moveTo(col, toY(mn))
        first = false
      } else ctx.lineTo(col, toY(mn))
      ctx.lineTo(col, toY(mx))
    }
    for (let i = i0; i <= i1; i++) {
      const y = t.y[i]
      if (!Number.isFinite(y)) continue
      const px = Math.round(toPx(t.x[i]))
      if (px !== col) {
        flush()
        col = px
        mn = mx = y
      } else {
        if (y < mn) mn = y
        if (y > mx) mx = y
      }
    }
    flush()
  }
  ctx.stroke()
}

function lowerBound(a: Float64Array, v: number): number {
  let lo = 0
  let hi = a.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (a[mid] < v) lo = mid + 1
    else hi = mid
  }
  return lo
}

/** Index of the sample nearest to x (sorted x), or -1. */
export function nearest(xs: Float64Array, x: number): number {
  const n = xs.length
  if (!n) return -1
  if (n === 1) return 0
  if (xs[n - 1] < xs[0]) {
    let best = 0
    for (let i = 1; i < n; i++) if (Math.abs(xs[i] - x) < Math.abs(xs[best] - x)) best = i
    return best
  }
  const i = lowerBound(xs, x)
  if (i <= 0) return 0
  if (i >= n) return n - 1
  return x - xs[i - 1] <= xs[i] - x ? i - 1 : i
}

/** Round tick values (1, 2, 5 × 10^k steps) covering [lo, hi]. */
export function niceTicks(lo: number, hi: number, count: number): number[] {
  if (!(hi > lo)) return [lo]
  const raw = (hi - lo) / Math.max(1, count)
  const mag = Math.pow(10, Math.floor(Math.log10(raw)))
  const f = raw / mag
  const step = (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * mag
  const out: number[] = []
  const start = Math.floor(lo / step + 1e-9) * step
  for (let v = start; v <= hi + step * 1e-9 && out.length < 50; v += step) out.push(Math.abs(v) < step * 1e-9 ? 0 : +v.toPrecision(12))
  if (out[0] > lo) out.unshift(+(out[0] - step).toPrecision(12))
  if (out[out.length - 1] < hi) out.push(+(out[out.length - 1] + step).toPrecision(12))
  return out
}

/** Decade ticks for a logarithmic axis (with 2 and 5 when there are few decades). */
export function logTicks(lo: number, hi: number): number[] {
  if (!(lo > 0) || !(hi > lo)) return [lo]
  const a = Math.floor(Math.log10(lo))
  const b = Math.ceil(Math.log10(hi))
  const out: number[] = []
  const fine = b - a <= 3
  for (let e = a; e <= b && out.length < 60; e++) {
    for (const m of fine ? [1, 2, 5] : [1]) {
      const v = m * Math.pow(10, e)
      if (v >= lo * 0.999 && v <= hi * 1.001) out.push(+v.toPrecision(12))
    }
  }
  return out
}
