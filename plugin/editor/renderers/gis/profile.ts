/** Elevation profile of a GPX track: elevation over distance, with min/max/ascent figures and a
 *  hover readout (distance, elevation, time). Canvas, redrawn on resize and theme changes. */
import { h } from '../../core/ui.ts'
import type { Profile } from './model.ts'

export interface ProfileHandle {
  el: HTMLElement
  draw(): void
}

export function profileView(profiles: Profile[], tr: (ko: string, en: string) => string, dark: () => boolean, signal: AbortSignal): ProfileHandle {
  const el = h('div', 'gis-profile')
  const bar = h('div', 'gis-tbar')
  let idx = 0
  if (profiles.length > 1) {
    const sel = h('select')
    sel.setAttribute('aria-label', tr('트랙', 'Track'))
    profiles.forEach((p, i) => {
      const o = h('option', undefined, p.name)
      o.value = String(i)
      sel.append(o)
    })
    sel.addEventListener('change', () => {
      idx = Number(sel.value)
      stats()
      draw()
    }, { signal })
    bar.append(sel)
  }
  const facts = h('span', 'gis-tcount')
  bar.append(facts)
  const box = h('div', 'gis-pbox')
  const canvas = h('canvas')
  const tip = h('div', 'gis-ptip')
  tip.hidden = true
  box.append(canvas, tip)
  el.append(bar, box)
  canvas.setAttribute('role', 'img')

  const fmtD = (m: number) => (m >= 1000 ? `${(m / 1000).toFixed(2)} km` : `${Math.round(m)} m`)
  const stats = () => {
    const p = profiles[idx]
    let lo = Infinity
    let hi = -Infinity
    let up = 0
    let down = 0
    p.points.forEach((q, i) => {
      lo = Math.min(lo, q.ele)
      hi = Math.max(hi, q.ele)
      if (i) {
        const d = q.ele - p.points[i - 1].ele
        if (d > 0) up += d
        else down -= d
      }
    })
    const len = p.points[p.points.length - 1]?.d ?? 0
    const s = tr(
      `${p.name} · 거리 ${fmtD(len)} · 고도 ${Math.round(lo)}–${Math.round(hi)} m · 오르막 ${Math.round(up)} m · 내리막 ${Math.round(down)} m`,
      `${p.name} · ${fmtD(len)} · elevation ${Math.round(lo)}–${Math.round(hi)} m · ascent ${Math.round(up)} m · descent ${Math.round(down)} m`
    )
    facts.textContent = s
    canvas.setAttribute('aria-label', s)
  }

  // plot geometry, kept for the hover readout
  let plot = { x0: 0, x1: 1, y0: 0, y1: 1, dMax: 1, eLo: 0, eHi: 1 }
  let hoverI = -1
  const draw = () => {
    const p = profiles[idx]
    const r = box.getBoundingClientRect()
    const dpr = window.devicePixelRatio || 1
    const W = Math.max(1, Math.round(r.width * dpr))
    const H = Math.max(1, Math.round(r.height * dpr))
    if (canvas.width !== W || canvas.height !== H) {
      canvas.width = W
      canvas.height = H
    }
    const g = canvas.getContext('2d')!
    const dk = dark()
    const fg = dk ? '#e6e6e6' : '#1f2328'
    const muted = dk ? '#9aa0a6' : '#6b7280'
    const grid = dk ? 'rgba(255,255,255,.09)' : 'rgba(0,0,0,.08)'
    const line = '#2f7ed8'
    g.setTransform(1, 0, 0, 1, 0, 0)
    g.clearRect(0, 0, W, H)
    if (p.points.length < 2) return
    let lo = Infinity
    let hi = -Infinity
    for (const q of p.points) {
      lo = Math.min(lo, q.ele)
      hi = Math.max(hi, q.ele)
    }
    const step = niceStep((hi - lo || 10) / 4)
    const eLo = Math.floor(lo / step) * step
    const eHi = Math.max(eLo + step, Math.ceil(hi / step) * step)
    const dMax = p.points[p.points.length - 1].d || 1
    const font = 11 * dpr
    g.font = `${font}px system-ui, "Segoe UI", "Malgun Gothic", sans-serif`
    const left = g.measureText(`${eHi} m`).width + 14 * dpr
    const x0 = left
    const x1 = W - 14 * dpr
    const y0 = 12 * dpr
    const y1 = H - 28 * dpr
    plot = { x0, x1, y0, y1, dMax, eLo, eHi }
    const X = (d: number) => x0 + ((x1 - x0) * d) / dMax
    const Y = (e: number) => y1 - ((y1 - y0) * (e - eLo)) / (eHi - eLo)
    g.lineWidth = 1
    g.textBaseline = 'middle'
    g.textAlign = 'right'
    for (let e = eLo; e <= eHi + 1e-9; e += step) {
      g.strokeStyle = grid
      g.beginPath()
      g.moveTo(x0, Y(e))
      g.lineTo(x1, Y(e))
      g.stroke()
      g.fillStyle = muted
      g.fillText(`${+e.toFixed(1)} m`, x0 - 6 * dpr, Y(e))
    }
    const dStep = niceStep(dMax / 6)
    g.textAlign = 'center'
    g.textBaseline = 'top'
    for (let d = 0; d <= dMax + 1e-9; d += dStep) {
      g.strokeStyle = grid
      g.beginPath()
      g.moveTo(X(d), y0)
      g.lineTo(X(d), y1)
      g.stroke()
      g.fillStyle = muted
      g.fillText(dStep >= 1000 ? `${+(d / 1000).toFixed(2)} km` : `${Math.round(d)} m`, X(d), y1 + 6 * dpr)
    }
    // area + line
    g.beginPath()
    g.moveTo(X(0), y1)
    for (const q of p.points) g.lineTo(X(q.d), Y(q.ele))
    g.lineTo(X(dMax), y1)
    g.closePath()
    g.fillStyle = 'rgba(47,126,216,.18)'
    g.fill()
    g.beginPath()
    p.points.forEach((q, i) => (i ? g.lineTo(X(q.d), Y(q.ele)) : g.moveTo(X(q.d), Y(q.ele))))
    g.strokeStyle = line
    g.lineWidth = 2 * dpr
    g.lineJoin = 'round'
    g.stroke()
    if (hoverI >= 0 && p.points[hoverI]) {
      const q = p.points[hoverI]
      g.strokeStyle = fg
      g.globalAlpha = 0.5
      g.lineWidth = dpr
      g.beginPath()
      g.moveTo(X(q.d), y0)
      g.lineTo(X(q.d), y1)
      g.stroke()
      g.globalAlpha = 1
      g.beginPath()
      g.arc(X(q.d), Y(q.ele), 4 * dpr, 0, Math.PI * 2)
      g.fillStyle = line
      g.fill()
      g.strokeStyle = dk ? '#000' : '#fff'
      g.stroke()
    }
  }
  canvas.addEventListener('pointermove', (e) => {
    const p = profiles[idx]
    const r = canvas.getBoundingClientRect()
    const dpr = window.devicePixelRatio || 1
    const x = (e.clientX - r.left) * dpr
    if (x < plot.x0 - 4 || x > plot.x1 + 4) return
    const d = ((x - plot.x0) / (plot.x1 - plot.x0)) * plot.dMax
    let lo = 0
    let hi = p.points.length - 1
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1
      if (p.points[m].d < d) lo = m
      else hi = m
    }
    hoverI = Math.abs(p.points[lo].d - d) < Math.abs(p.points[hi].d - d) ? lo : hi
    const q = p.points[hoverI]
    tip.hidden = false
    tip.textContent = `${fmtD(q.d)} · ${q.ele.toFixed(1)} m${q.time ? ` · ${q.time.replace('T', ' ').replace(/(\.\d+)?Z$/, ' UTC')}` : ''}`
    const tx = Math.min(r.width - 220, Math.max(0, e.clientX - r.left + 12))
    tip.style.left = `${tx}px`
    tip.style.top = '8px'
    draw()
  }, { signal })
  canvas.addEventListener('pointerleave', () => {
    hoverI = -1
    tip.hidden = true
    draw()
  }, { signal })
  stats()
  return { el, draw }
}

export function niceStep(raw: number): number {
  if (!(raw > 0) || !Number.isFinite(raw)) return 1
  const p = Math.pow(10, Math.floor(Math.log10(raw)))
  const f = raw / p
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p
}
