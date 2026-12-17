/** The map preview: tabs (map, attributes, elevation profile, information), a canvas map with pan (drag,
 *  arrows), zoom (wheel, pinch, buttons, keys) around the pointer, a layer list with visibility toggles,
 *  colours and legends, hover and click on features (attribute popup), graticule, scale bar, coordinate
 *  readout and notes. There is no basemap: the frame has no network. */
import type { PreviewContext, ZoomController } from '../../core/types.ts'
import { createZoom, h } from '../../core/ui.ts'
import { inverseMercator } from './crs.ts'
import { boxIsEmpty, type Feature, type GisDoc, type Layer } from './model.ts'
import { hitTest, paintLayers, type PaintTheme, type View } from './paint.ts'
import { niceStep, profileView, type ProfileHandle } from './profile.ts'
import { attributeTable, cellText, type TableHandle } from './table.ts'
import type { Projection } from './crs.ts'

const CSS = `
.gis-root { position: absolute; inset: 0; display: flex; flex-direction: column; overflow: hidden; }
.gis-tabs { flex: none; display: flex; gap: 2px; padding: 4px 8px 0; border-bottom: 1px solid var(--orca-border, #ddd); background: var(--orca-background, #fff); overflow-x: auto; }
.gis-tabs button { font: inherit; font-size: 12.5px; padding: 4px 12px; border: 1px solid transparent; border-bottom: none; border-radius: 6px 6px 0 0;
  background: transparent; color: var(--orca-muted-foreground, #666); cursor: pointer; white-space: nowrap; min-height: 28px; }
.gis-tabs button[aria-selected="true"] { background: var(--orca-card, #fafafa); color: var(--orca-foreground, #111); border-color: var(--orca-border, #ddd); margin-bottom: -1px; }
.gis-tabs button:focus-visible { outline: 2px solid var(--orca-ring, #48f); outline-offset: -2px; }
.gis-body { position: relative; flex: 1 1 auto; min-height: 0; display: flex; }
.gis-pane { position: relative; flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; }
.gis-pane[hidden] { display: none; }
.gis-mapwrap { position: relative; flex: 1 1 auto; min-height: 0; display: flex; }
.gis-stage { position: relative; flex: 1 1 auto; min-width: 0; overflow: hidden; touch-action: none; cursor: grab; outline: none; }
.gis-stage.gis-drag { cursor: grabbing; }
.gis-stage.gis-hit { cursor: pointer; }
.gis-stage canvas { position: absolute; left: 0; top: 0; width: 100%; height: 100%; display: block; }
.gis-notice { position: absolute; left: 8px; top: 8px; right: 52px; z-index: 3; display: flex; gap: 8px; align-items: flex-start; padding: 6px 10px; border-radius: 6px;
  background: color-mix(in srgb, var(--orca-popover, #fff) 92%, transparent); color: var(--orca-popover-foreground, #222); border: 1px solid var(--orca-border, #ddd);
  font-size: 12px; box-shadow: 0 1px 4px rgba(0,0,0,.18); max-height: 30%; overflow: auto; }
.gis-notice div { flex: 1 1 auto; white-space: pre-line; }
.gis-notice button, .gis-pop .gis-x { font: inherit; border: none; background: transparent; color: inherit; cursor: pointer; padding: 0 4px; font-size: 15px; line-height: 1; }
.gis-scale { position: absolute; left: 10px; bottom: 10px; z-index: 2; font-size: 11px; color: var(--orca-foreground, #222); pointer-events: none;
  text-shadow: 0 0 3px var(--orca-background, #fff), 0 0 3px var(--orca-background, #fff); }
.gis-scale i { display: block; height: 6px; border: 2px solid currentColor; border-top: none; margin-top: 2px; box-shadow: 0 1px 0 var(--orca-background, #fff); }
.gis-attrib { position: absolute; right: 8px; bottom: 6px; z-index: 2; font-size: 10.5px; color: var(--orca-muted-foreground, #777); pointer-events: none;
  text-shadow: 0 0 3px var(--orca-background, #fff); }
.gis-tip { position: absolute; z-index: 4; pointer-events: none; padding: 2px 7px; border-radius: 4px; font-size: 12px; white-space: nowrap; max-width: 280px; overflow: hidden; text-overflow: ellipsis;
  background: var(--orca-popover, #fff); color: var(--orca-popover-foreground, #222); border: 1px solid var(--orca-border, #ccc); box-shadow: 0 1px 4px rgba(0,0,0,.2); }
.gis-pop { position: absolute; z-index: 5; width: 300px; max-width: calc(100% - 16px); max-height: calc(100% - 16px); display: flex; flex-direction: column;
  background: var(--orca-popover, #fff); color: var(--orca-popover-foreground, #222); border: 1px solid var(--orca-border, #ccc); border-radius: 8px; box-shadow: 0 4px 16px rgba(0,0,0,.25); font-size: 12.5px; }
.gis-pop header { display: flex; align-items: flex-start; gap: 6px; padding: 8px 8px 6px 10px; border-bottom: 1px solid var(--orca-border, #ddd); }
.gis-pop header div { flex: 1 1 auto; min-width: 0; }
.gis-pop header strong { display: block; overflow-wrap: anywhere; }
.gis-pop header small { color: var(--orca-muted-foreground, #777); }
.gis-pop .gis-sw { display: inline-block; width: 9px; height: 9px; border-radius: 2px; margin-right: 5px; vertical-align: 0; }
.gis-pop .gis-pbody { overflow: auto; padding: 4px 10px 8px; }
.gis-pop table { border-collapse: collapse; width: 100%; }
.gis-pop th, .gis-pop td { text-align: left; vertical-align: top; padding: 2px 4px; border-bottom: 1px solid color-mix(in srgb, var(--orca-border, #ddd) 70%, transparent); overflow-wrap: anywhere; }
.gis-pop th { color: var(--orca-muted-foreground, #666); font-weight: 500; width: 38%; }
.gis-pop .gis-desc { white-space: pre-wrap; margin: 6px 0; overflow-wrap: anywhere; }
.gis-side { flex: none; width: 260px; max-width: 75vw; display: flex; flex-direction: column; border-left: 1px solid var(--orca-border, #ccc);
  background: var(--orca-card, #fafafa); color: var(--orca-card-foreground, inherit); font-size: 12px; }
.gis-side[hidden] { display: none; }
.gis-side header { display: flex; gap: 4px; align-items: center; padding: 6px 8px; border-bottom: 1px solid var(--orca-border, #ddd); }
.gis-side header strong { flex: 1 1 auto; }
.gis-side header button { font: inherit; padding: 1px 6px; border-radius: 4px; border: 1px solid var(--orca-border, #ccc); background: var(--orca-secondary, #eee);
  color: var(--orca-secondary-foreground, inherit); cursor: pointer; min-height: 24px; }
.gis-side ul { list-style: none; margin: 0; padding: 4px 0; overflow: auto; flex: 1 1 auto; }
.gis-side li.gis-grp { padding: 6px 8px 2px; font-weight: 600; color: var(--orca-muted-foreground, #666); font-size: 11.5px; }
.gis-side li label { display: flex; align-items: center; gap: 6px; padding: 3px 8px; cursor: pointer; }
.gis-side li label:hover { background: var(--orca-accent, rgba(0,0,0,.06)); }
.gis-side .gis-sw { width: 12px; height: 12px; border-radius: 3px; flex: none; border: 1px solid rgba(128,128,128,.5); }
.gis-side .gis-name { flex: 1 1 auto; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.gis-side .gis-n { color: var(--orca-muted-foreground, #777); font-variant-numeric: tabular-nums; font-size: 11px; }
.gis-side .gis-zoomto { font: inherit; border: none; background: none; color: var(--orca-muted-foreground, #777); cursor: pointer; padding: 0 2px; }
.gis-side .gis-missing label { opacity: .6; cursor: default; }
.gis-side .gis-why { padding: 0 8px 4px 30px; color: var(--orca-muted-foreground, #777); font-size: 11px; overflow-wrap: anywhere; }
.gis-side .gis-legend { padding: 0 8px 4px 30px; display: flex; flex-direction: column; gap: 1px; font-size: 11px; }
.gis-side .gis-legend span { display: flex; gap: 5px; align-items: center; }
.gis-side .gis-legend i { width: 10px; height: 10px; border-radius: 2px; flex: none; }
.gis-status { flex: none; display: flex; gap: 12px; align-items: center; min-height: 22px; padding: 2px 8px; box-sizing: border-box;
  border-top: 1px solid var(--orca-border, #ddd); background: var(--orca-card, #fafafa); color: var(--orca-muted-foreground, #555);
  font-size: 11.5px; white-space: nowrap; overflow: hidden; }
.gis-status .gis-facts { flex: 1 1 auto; overflow: hidden; text-overflow: ellipsis; }
.gis-status .gis-xy { flex: none; font-variant-numeric: tabular-nums; }
.gis-table, .gis-profile, .gis-info { position: absolute; inset: 0; display: flex; flex-direction: column; }
.gis-tbar { flex: none; display: flex; gap: 8px; align-items: center; padding: 6px 8px; border-bottom: 1px solid var(--orca-border, #ddd); flex-wrap: wrap; }
.gis-tbar select, .gis-tbar input { font: inherit; height: 28px; box-sizing: border-box; padding: 0 8px; color: var(--orca-foreground, inherit);
  background: var(--orca-background, #fff); border: 1px solid var(--orca-input, #ccc); border-radius: var(--orca-radius, 6px); max-width: 100%; }
.gis-tbar input { flex: 1 1 160px; max-width: 320px; min-width: 0; }
.gis-tcount { color: var(--orca-muted-foreground, #666); font-size: 12px; font-variant-numeric: tabular-nums; }
.gis-tscroll { flex: 1 1 auto; overflow: auto; outline: none; font-size: 12.5px; }
.gis-tinner { min-width: 100%; }
.gis-thead { position: sticky; top: 0; z-index: 2; display: flex; background: var(--orca-card, #f6f6f6); border-bottom: 1px solid var(--orca-border, #ddd); font-weight: 600; }
.gis-tspace { position: relative; }
.gis-trows { position: absolute; left: 0; right: 0; top: 0; will-change: transform; }
.gis-tr { display: flex; height: 26px; border-bottom: 1px solid color-mix(in srgb, var(--orca-border, #e5e5e5) 70%, transparent); cursor: pointer; }
.gis-tr:hover { background: color-mix(in srgb, var(--orca-accent, #eee) 70%, transparent); }
.gis-tc { flex: none; box-sizing: border-box; padding: 4px 8px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; border-right: 1px solid color-mix(in srgb, var(--orca-border, #e5e5e5) 60%, transparent); }
.gis-th { cursor: pointer; user-select: none; }
.gis-th:hover { background: var(--orca-accent, #eee); }
.gis-tarrow { margin-left: 4px; font-size: 9px; opacity: .7; }
.gis-tn { color: var(--orca-muted-foreground, #888); text-align: right; font-size: 11px; }
.gis-num { text-align: right; font-variant-numeric: tabular-nums; }
.gis-tempty { padding: 24px; color: var(--orca-muted-foreground, #888); }
.gis-pbox { position: relative; flex: 1 1 auto; min-height: 160px; }
.gis-pbox canvas { position: absolute; inset: 0; width: 100%; height: 100%; }
.gis-ptip { position: absolute; padding: 2px 7px; border-radius: 4px; font-size: 12px; background: var(--orca-popover, #fff); color: var(--orca-popover-foreground, #222);
  border: 1px solid var(--orca-border, #ccc); pointer-events: none; white-space: nowrap; }
.gis-info { overflow: auto; padding: 12px 16px; box-sizing: border-box; display: block; font-size: 12.5px; }
.gis-info h3 { font-size: 13px; margin: 14px 0 6px; }
.gis-info h3:first-child { margin-top: 0; }
.gis-info table { border-collapse: collapse; max-width: 900px; width: 100%; }
.gis-info th, .gis-info td { text-align: left; vertical-align: top; padding: 3px 8px; border-bottom: 1px solid var(--orca-border, #e5e5e5); overflow-wrap: break-word; word-break: break-word; }
.gis-info td:last-child { min-width: 160px; }
.gis-info .gis-layers td:nth-child(2), .gis-info .gis-layers td:nth-child(3) { white-space: nowrap; }
.gis-info .gis-layers td:nth-child(4) { min-width: 140px; }
.gis-info .gis-layers td:first-child { min-width: 140px; }
.gis-info .gis-hscroll { overflow-x: auto; max-width: 100%; }
.gis-info th { color: var(--orca-muted-foreground, #666); font-weight: 500; width: 30%; }
.gis-info ul { margin: 0; padding-left: 18px; }
.gis-info .gis-tree div { padding: 1px 0; }
.gis-info .gis-off { opacity: .55; }
@media (max-width: 600px) {
  .gis-side { position: absolute; right: 0; top: 0; bottom: 0; z-index: 6; width: 80vw; box-shadow: -2px 0 8px rgba(0,0,0,.3); }
  .gis-pop { left: 8px !important; right: 8px; top: auto !important; bottom: 8px; width: auto; max-height: 55%; }
  .gis-status .gis-xy { display: none; }
  .gis-notice { right: 8px; }
}
`

const THEMES: Record<'dark' | 'light', PaintTheme> = {
  dark: { bg: '#1b1e24', fg: '#e8e8e8', muted: '#8a9099', grid: 'rgba(255,255,255,.10)', halo: '#1b1e24', select: '#ffd400' },
  light: { bg: '#f7f8fa', fg: '#1d2127', muted: '#6b7280', grid: 'rgba(0,0,0,.09)', halo: '#ffffff', select: '#ff8a00' }
}

export interface MapOptions {
  summary: string
  /** Draw layers in reverse list order (QGIS lists the top layer first). */
  topFirst?: boolean
  /** Which tab opens first. */
  initialTab?: 'map' | 'table' | 'profile' | 'info'
}

export function showMap(ctx: PreviewContext, doc: GisDoc, proj: Projection, opts: MapOptions): () => void {
  const { root, toolbar, tr, signal } = ctx
  const style = h('style', undefined, CSS)
  root.style.overflow = 'hidden'
  const wrap = h('div', 'gis-root')
  const tabs = h('div', 'gis-tabs')
  tabs.setAttribute('role', 'tablist')
  const body = h('div', 'gis-body')
  const status = h('div', 'gis-status')
  const facts = h('span', 'gis-facts')
  const xy = h('span', 'gis-xy')
  status.append(facts, xy)
  wrap.append(tabs, body, status)
  root.replaceChildren(style, wrap)

  const drawable = doc.layers.filter((l) => l.kind === 'vector' && !l.unplaced)
  const hasMap = drawable.some((l) => l.features.some((f) => f.bbox) || (l.overlays?.length ?? 0) > 0) && !boxIsEmpty(proj.box)
  const tableLayers = doc.layers
  const hasTable = tableLayers.some((l) => l.features.length > 0 && (l.fields.length > 0 || l.features.some((f) => Object.keys(f.props).length)))

  // ---- panes ---------------------------------------------------------------------------------
  const mapPane = h('div', 'gis-pane')
  const mapWrap = h('div', 'gis-mapwrap')
  const stage = h('div', 'gis-stage')
  stage.tabIndex = 0
  stage.setAttribute('role', 'application')
  stage.setAttribute('aria-label', tr('지도', 'Map'))
  const canvas = h('canvas')
  stage.append(canvas)
  const side = h('div', 'gis-side')
  mapWrap.append(stage, side)
  mapPane.append(mapWrap)
  const scale = h('div', 'gis-scale')
  const attrib = h('div', 'gis-attrib', proj.mode === 'lonlat' ? tr('배경지도 없음 (오프라인) · Web 메르카토르', 'No basemap (offline) · Web Mercator') : tr('배경지도 없음 · 파일 좌표', 'No basemap · file units'))
  const tip = h('div', 'gis-tip')
  tip.hidden = true
  stage.append(scale, attrib, tip)

  const notes = [...doc.notes, ...proj.notes]
  if (notes.length) {
    const n = h('div', 'gis-notice')
    n.setAttribute('role', 'note')
    const t = h('div', undefined, notes.join('\n'))
    const x = h('button', undefined, '×')
    x.type = 'button'
    x.title = tr('닫기', 'Close')
    x.setAttribute('aria-label', x.title)
    x.onclick = () => n.remove()
    n.append(t, x)
    stage.append(n)
  }

  let table: TableHandle | null = null
  let profile: ProfileHandle | null = null
  const panes: Record<string, HTMLElement> = {}
  const tabButtons: Record<string, HTMLButtonElement> = {}
  const addTab = (id: string, label: string, pane: HTMLElement) => {
    const b = h('button', undefined, label)
    b.type = 'button'
    b.setAttribute('role', 'tab')
    b.dataset.tab = id
    b.onclick = () => select(id)
    tabs.append(b)
    tabButtons[id] = b
    pane.hidden = true
    panes[id] = pane
    body.append(pane)
  }
  if (hasMap) addTab('map', tr('지도', 'Map'), mapPane)
  if (hasTable) {
    const p = h('div', 'gis-pane')
    addTab('table', tr('속성 표', 'Attributes'), p)
  }
  if (doc.profiles?.length) addTab('profile', tr('고도 프로파일', 'Elevation profile'), h('div', 'gis-pane'))
  const infoPane = h('div', 'gis-pane')
  addTab('info', tr('정보', 'Info'), infoPane)

  let currentTab = ''
  function select(id: string): void {
    if (!panes[id]) return
    currentTab = id
    for (const [k, p] of Object.entries(panes)) {
      p.hidden = k !== id
      tabButtons[k].setAttribute('aria-selected', String(k === id))
    }
    if (id === 'table') {
      if (!table) {
        table = attributeTable(tableLayers, tr, (li, fi) => pickFeature(li, fi), signal)
        panes.table.append(table.el)
      }
      table.show(table.current() >= 0 ? table.current() : -1)
    }
    if (id === 'profile') {
      if (!profile) {
        profile = profileView(doc.profiles!, tr, () => ctx.theme() === 'dark', signal)
        panes.profile.append(profile.el)
      }
      requestAnimationFrame(() => profile!.draw())
    }
    if (id === 'map') requestAnimationFrame(() => resize())
  }

  // ---- map state --------------------------------------------------------------------------------
  const g = canvas.getContext('2d', { alpha: false })!
  let theme = THEMES[ctx.theme()]
  const v: View = { s: 1, tx: 0, ty: 0, W: 0, H: 0, dpr: 1 }
  let fitScale = 1
  let graticule = true
  let labels = drawable.reduce((a, l) => a + l.features.length, 0) <= 2000
  let selected: { layer: Layer; feature: Feature } | null = null
  let hover: Feature | null = null
  const drawOrder = () => (opts.topFirst ? [...drawable].reverse() : drawable)

  // pictures: icons and overlays decode asynchronously, then redraw
  const icons: (ImageBitmap | null)[] = (doc.icons ?? []).map(() => null)
  const overlayImages = new Map<object, ImageBitmap>()
  const decode = async (bytes: Uint8Array, mime: string) => {
    try {
      return await createImageBitmap(new Blob([bytes as BlobPart], { type: mime }))
    } catch {
      return null
    }
  }
  ;(doc.icons ?? []).forEach((ic, i) =>
    void decode(ic.bytes, ic.mime).then((b) => {
      if (signal.aborted) return
      icons[i] = b
      draw()
    })
  )
  for (const l of drawable)
    for (const ov of l.overlays ?? [])
      void decode(ov.bytes, ov.mime).then((b) => {
        if (!b || signal.aborted) return
        overlayImages.set(ov, b)
        draw()
      })

  // ---- drawing -----------------------------------------------------------------------------------
  let snap: HTMLCanvasElement | null = null
  let snapV: View | null = null
  let lastMs = 0
  let raf = 0
  let idle: ReturnType<typeof setTimeout> | undefined
  let interacting = false

  const full = () => {
    if (!v.W || !v.H || currentTab !== 'map') return
    const t0 = performance.now()
    g.setTransform(1, 0, 0, 1, 0, 0)
    g.fillStyle = theme.bg
    g.fillRect(0, 0, v.W, v.H)
    if (graticule) drawGrid()
    try {
      paintLayers(g, v, { theme, icons, labels, selected: selected?.feature, hover, layers: drawOrder(), overlayImages })
    } catch (err) {
      console.warn('gis paint', err)
    }
    lastMs = performance.now() - t0
    if (lastMs > 30) {
      snap ??= document.createElement('canvas')
      if (snap.width !== v.W || snap.height !== v.H) {
        snap.width = v.W
        snap.height = v.H
      }
      snap.getContext('2d')!.drawImage(canvas, 0, 0)
      snapV = { ...v }
    } else snapV = null
    document.body.dataset.gisPaintMs = String(Math.round(lastMs))
    updateScale()
  }
  const fast = () => {
    if (!snap || !snapV) return full()
    const k = v.s / snapV.s
    g.setTransform(1, 0, 0, 1, 0, 0)
    g.fillStyle = theme.bg
    g.fillRect(0, 0, v.W, v.H)
    g.setTransform(k, 0, 0, k, v.tx - snapV.tx * k, v.ty - snapV.ty * k)
    g.drawImage(snap, 0, 0)
    g.setTransform(1, 0, 0, 1, 0, 0)
    updateScale()
  }
  function draw(quick = false): void {
    cancelAnimationFrame(raf)
    raf = requestAnimationFrame(() => {
      if (quick && snapV && lastMs > 30) {
        fast()
        clearTimeout(idle)
        idle = setTimeout(() => (interacting ? draw(true) : full()), 160)
      } else full()
    })
  }

  const world = (px: number, py: number): [number, number] => [(px - v.tx) / v.s, (v.ty - py) / v.s]
  const screen = (x: number, y: number): [number, number] => [v.s * x + v.tx, -v.s * y + v.ty]

  function drawGrid(): void {
    const [x0, y1] = world(0, 0)
    const [x1, y0] = world(v.W, v.H)
    g.save()
    g.strokeStyle = theme.grid
    g.lineWidth = v.dpr
    g.fillStyle = theme.muted
    g.font = `${10 * v.dpr}px system-ui, sans-serif`
    if (proj.mode === 'lonlat') {
      const [lo0, la0] = inverseMercator(x0, y0)
      const [lo1, la1] = inverseMercator(x1, y1)
      const step = gridStep(Math.max(lo1 - lo0, la1 - la0) / 5)
      const fmt = (d: number, pos: string, neg: string) => `${+Math.abs(d).toFixed(step < 0.01 ? 4 : step < 1 ? 2 : 0)}°${d >= 0 ? pos : neg}`
      g.beginPath()
      for (let lo = Math.ceil(lo0 / step) * step; lo <= lo1 && lo >= -180 - step; lo += step) {
        const [sx] = screen(...merc(lo, 0))
        g.moveTo(sx, 0)
        g.lineTo(sx, v.H)
      }
      for (let la = Math.ceil(Math.max(-85, la0) / step) * step; la <= Math.min(85, la1); la += step) {
        const [, sy] = screen(...merc(0, la))
        g.moveTo(0, sy)
        g.lineTo(v.W, sy)
      }
      g.stroke()
      g.textBaseline = 'top'
      for (let lo = Math.ceil(lo0 / step) * step; lo <= lo1; lo += step) {
        const [sx] = screen(...merc(lo, 0))
        g.fillText(fmt(normLon(lo), 'E', 'W'), sx + 3 * v.dpr, 3 * v.dpr)
      }
      g.textBaseline = 'bottom'
      for (let la = Math.ceil(Math.max(-85, la0) / step) * step; la <= Math.min(85, la1); la += step) {
        const [, sy] = screen(...merc(0, la))
        if (sy > v.H - 48 * v.dpr || sy < 18 * v.dpr) continue
        g.fillText(fmt(la, 'N', 'S'), 3 * v.dpr, sy - 2 * v.dpr)
      }
    } else {
      const step = niceStep((x1 - x0) / 6)
      g.beginPath()
      for (let x = Math.ceil(x0 / step) * step; x <= x1; x += step) {
        const [sx] = screen(x, 0)
        g.moveTo(sx, 0)
        g.lineTo(sx, v.H)
      }
      for (let y = Math.ceil(y0 / step) * step; y <= y1; y += step) {
        const [, sy] = screen(0, y)
        g.moveTo(0, sy)
        g.lineTo(v.W, sy)
      }
      g.stroke()
    }
    g.restore()
  }

  function updateScale(): void {
    const cssPerUnit = v.s / v.dpr
    if (!(cssPerUnit > 0)) return
    let unitsPerCss = 1 / cssPerUnit
    let unit = 'm'
    if (proj.mode === 'lonlat') {
      const lat = inverseMercator(...world(v.W / 2, v.H / 2))[1]
      unitsPerCss *= Math.cos((lat * Math.PI) / 180)
    } else unit = ''
    const len = niceStep(unitsPerCss * 100)
    const px = len / unitsPerCss
    const label = unit === 'm' ? (len >= 1000 ? `${+(len / 1000).toPrecision(6)} km` : `${+len.toPrecision(6)} m`) : `${+len.toPrecision(6)} ${tr('단위', 'units')}`
    scale.replaceChildren(h('span', undefined, label), h('i'))
    ;(scale.lastChild as HTMLElement).style.width = `${Math.round(px)}px`
  }

  // ---- view geometry -----------------------------------------------------------------------------
  const fitTo = (b: [number, number, number, number], pad = 24) => {
    if (!v.W || !v.H) return
    let bw = b[2] - b[0]
    let bh = b[3] - b[1]
    // a single point or a tiny feature: show ~1 km (or 100 units) around it
    const minSpan = proj.mode === 'lonlat' ? 600 : 50
    if (bw < minSpan && bh < minSpan) {
      const cx = (b[0] + b[2]) / 2
      const cy = (b[1] + b[3]) / 2
      b = [cx - minSpan, cy - minSpan, cx + minSpan, cy + minSpan]
      bw = bh = minSpan * 2
    }
    const p = pad * v.dpr
    v.s = Math.min((v.W - 2 * p) / Math.max(bw, 1e-9), (v.H - 2 * p) / Math.max(bh, 1e-9))
    if (!(v.s > 0) || !Number.isFinite(v.s)) v.s = 1
    v.tx = v.W / 2 - v.s * (b[0] + bw / 2)
    v.ty = v.H / 2 + v.s * (b[1] + bh / 2)
  }
  const fit = () => {
    fitTo(proj.box)
    fitScale = v.s
  }
  const zoomListeners: ((s: number) => void)[] = []
  const zoomAt = (k: number, px: number, py: number) => {
    const next = Math.min(Math.max(v.s * k, fitScale / 200), fitScale * 1e6)
    k = next / v.s
    v.tx = px - (px - v.tx) * k
    v.ty = py - (py - v.ty) * k
    v.s = next
    zoomListeners.forEach((l) => l(v.s / fitScale))
  }
  const zoom: ZoomController = createZoom(1, () => {}, undefined, { min: 0.005, max: 1e6 })
  zoom.get = () => v.s / fitScale
  zoom.set = (z: number) => {
    zoomAt((z * fitScale) / v.s, v.W / 2, v.H / 2)
    draw()
  }
  zoom.onChange = (l) => void zoomListeners.push(l)
  zoom.fit = () => {
    fit()
    zoomListeners.forEach((l) => l(1))
    draw()
  }

  const resize = () => {
    const r = stage.getBoundingClientRect()
    if (r.width < 2 || r.height < 2) return
    const nd = window.devicePixelRatio || 1
    const nw = Math.round(r.width * nd)
    const nh = Math.round(r.height * nd)
    if (nw === v.W && nh === v.H && nd === v.dpr) return
    const first = !v.W
    const [cx, cy] = first ? [0, 0] : world(v.W / 2, v.H / 2)
    const rel = v.s / fitScale
    v.W = canvas.width = nw
    v.H = canvas.height = nh
    v.dpr = nd
    fit()
    if (!first) {
      v.s = fitScale * rel
      v.tx = v.W / 2 - v.s * cx
      v.ty = v.H / 2 + v.s * cy
    }
    snapV = null
    full()
  }
  const ro = new ResizeObserver(() => {
    if (currentTab === 'map') resize()
    else if (currentTab === 'profile') profile?.draw()
  })
  ro.observe(stage)
  ro.observe(body)

  // ---- interaction --------------------------------------------------------------------------------
  const local = (e: { clientX: number; clientY: number }) => {
    const r = stage.getBoundingClientRect()
    return { x: (e.clientX - r.left) * v.dpr, y: (e.clientY - r.top) * v.dpr, cx: e.clientX - r.left, cy: e.clientY - r.top }
  }
  const showXY = (px: number, py: number) => {
    const [x, y] = world(px, py)
    if (proj.mode === 'lonlat') {
      const [lo, la] = inverseMercator(x, y)
      xy.textContent = `${Math.abs(la).toFixed(5)}°${la >= 0 ? 'N' : 'S'}, ${Math.abs(normLon(lo)).toFixed(5)}°${normLon(lo) >= 0 ? 'E' : 'W'}`
    } else xy.textContent = `${fmtNum(x)}, ${fmtNum(y)}`
  }
  const totalFeatures = drawable.reduce((a, l) => a + l.features.length, 0)
  const pick = (px: number, py: number) => {
    const [x, y] = world(px, py)
    return hitTest(drawOrder(), x, y, (6 * v.dpr) / v.s)
  }
  const pts = new Map<number, { x: number; y: number }>()
  let pinch: { d: number; mx: number; my: number } | null = null
  let downAt: { x: number; y: number; t: number } | null = null
  let moved = false
  stage.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault()
      const p = local(e)
      const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaMode === 2 ? e.deltaY * 400 : e.deltaY
      interacting = true
      zoomAt(Math.exp(-dy * (e.ctrlKey ? 0.01 : 0.0018)), p.x, p.y)
      draw(true)
      interacting = false
    },
    { passive: false, signal }
  )
  stage.addEventListener(
    'pointerdown',
    (e) => {
      if (e.button !== 0 && e.button !== 1) return
      if ((e.target as HTMLElement).closest('.gis-pop, .gis-notice')) return
      stage.setPointerCapture(e.pointerId)
      const p = local(e)
      pts.set(e.pointerId, p)
      downAt = { x: p.x, y: p.y, t: performance.now() }
      moved = false
      interacting = true
      if (pts.size === 2) {
        const [a, b] = [...pts.values()]
        pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 }
      }
    },
    { signal }
  )
  let hoverRaf = 0
  stage.addEventListener(
    'pointermove',
    (e) => {
      const p = local(e)
      showXY(p.x, p.y)
      const prev = pts.get(e.pointerId)
      if (!prev) {
        if (e.pointerType === 'mouse' && totalFeatures <= 150_000) {
          cancelAnimationFrame(hoverRaf)
          hoverRaf = requestAnimationFrame(() => {
            const hit = pick(p.x, p.y)
            const f = hit?.feature ?? null
            stage.classList.toggle('gis-hit', !!hit)
            if (hit && !(popup && selected?.feature === hit.feature)) {
              tip.hidden = false
              tip.textContent = hit.feature.name ? `${hit.feature.name} · ${hit.layer.name}` : `${hit.layer.name} #${hit.index + 1}`
              tip.style.left = `${Math.min(p.cx + 14, stage.clientWidth - 200)}px`
              tip.style.top = `${p.cy + 16}px`
            } else tip.hidden = true
            stage.classList.toggle('gis-hit', !!hit)
            if (f !== hover) {
              hover = f
              snapV = null
              draw()
            }
          })
        }
        return
      }
      pts.set(e.pointerId, p)
      if (downAt && Math.hypot(p.x - downAt.x, p.y - downAt.y) > 4 * v.dpr) {
        if (!moved) stage.classList.add('gis-drag')
        moved = true
      }
      if (!moved) return
      tip.hidden = true
      if (pts.size === 1) {
        v.tx += p.x - prev.x
        v.ty += p.y - prev.y
        draw(true)
      } else if (pts.size === 2 && pinch) {
        const [a, b] = [...pts.values()]
        const d = Math.hypot(a.x - b.x, a.y - b.y)
        const mx = (a.x + b.x) / 2
        const my = (a.y + b.y) / 2
        v.tx += mx - pinch.mx
        v.ty += my - pinch.my
        if (pinch.d > 0 && d > 0) zoomAt(d / pinch.d, mx, my)
        pinch = { d, mx, my }
        draw(true)
      }
    },
    { signal }
  )
  const up = (e: PointerEvent) => {
    const had = pts.delete(e.pointerId)
    if (pts.size < 2) pinch = null
    if (pts.size === 0) {
      interacting = false
      stage.classList.remove('gis-drag')
      if (had && !moved && downAt && e.type === 'pointerup') {
        const p = local(e)
        const hit = pick(p.x, p.y)
        if (hit) openPopup(hit.layer, hit.feature, hit.index, p.cx, p.cy)
        else closePopup()
      }
      downAt = null
      draw()
    }
  }
  stage.addEventListener('pointerup', up, { signal })
  stage.addEventListener('pointercancel', up, { signal })
  stage.addEventListener('pointerleave', () => {
    xy.textContent = ''
    tip.hidden = true
    if (hover) {
      hover = null
      snapV = null
      draw()
    }
  }, { signal })
  stage.addEventListener('dblclick', (e) => {
    if ((e.target as HTMLElement).closest('.gis-pop, .gis-notice')) return
    const p = local(e)
    zoomAt(2, p.x, p.y)
    draw()
  }, { signal })
  stage.addEventListener(
    'keydown',
    (e) => {
      const step = 60 * v.dpr
      if (e.key === '+' || e.key === '=') zoomAt(1.25, v.W / 2, v.H / 2)
      else if (e.key === '-' || e.key === '_') zoomAt(0.8, v.W / 2, v.H / 2)
      else if (e.key === '0' || e.key === 'f' || e.key === 'Home') return zoom.fit!()
      else if (e.key === 'ArrowLeft') v.tx += step
      else if (e.key === 'ArrowRight') v.tx -= step
      else if (e.key === 'ArrowUp') v.ty += step
      else if (e.key === 'ArrowDown') v.ty -= step
      else if (e.key === 'Escape') return closePopup()
      else return
      e.preventDefault()
      draw()
    },
    { signal }
  )

  // ---- popup ---------------------------------------------------------------------------------------
  let popup: HTMLElement | null = null
  function closePopup(): void {
    popup?.remove()
    popup = null
    if (selected) {
      selected = null
      snapV = null
      draw()
    }
  }
  function openPopup(layer: Layer, f: Feature, index: number, cx: number, cy: number): void {
    popup?.remove()
    selected = { layer, feature: f }
    snapV = null
    draw()
    const pop = h('div', 'gis-pop')
    pop.setAttribute('role', 'dialog')
    const head = h('header')
    const t = h('div')
    const title = h('strong', undefined, f.name ?? `${layer.name} #${index + 1}`)
    const sw = h('span', 'gis-sw')
    sw.style.background = f.style?.fill ?? f.style?.stroke ?? layer.color
    const sub = h('small')
    sub.append(sw, document.createTextNode(`${layer.name}${f.geom ? ' · ' + geomLabel(f) : ''}`))
    t.append(title, sub)
    const x = h('button', 'gis-x', '×')
    x.type = 'button'
    x.title = tr('닫기', 'Close')
    x.setAttribute('aria-label', x.title)
    x.onclick = closePopup
    head.append(t, x)
    const bodyEl = h('div', 'gis-pbody')
    if (f.description) bodyEl.append(h('div', 'gis-desc', f.description))
    const entries = Object.entries(f.props)
    if (entries.length) {
      const tb = h('table')
      for (const [k, val] of entries.slice(0, 400)) {
        const tr_ = h('tr')
        tr_.append(h('th', undefined, k), h('td', undefined, cellText(val)))
        tb.append(tr_)
      }
      bodyEl.append(tb)
    } else if (!f.description) bodyEl.append(h('div', 'gis-desc', tr('속성 없음', 'No attributes')))
    pop.append(head, bodyEl)
    stage.append(pop)
    const W = stage.clientWidth
    const H = stage.clientHeight
    const pw = Math.min(300, W - 16)
    let left = cx + 12
    if (left + pw > W - 8) left = Math.max(8, cx - pw - 12)
    pop.style.left = `${left}px`
    pop.style.top = `${Math.max(8, Math.min(cy - 20, H - Math.min(pop.offsetHeight, H - 16) - 8))}px`
    popup = pop
    tip.hidden = true
  }
  function geomLabel(f: Feature): string {
    const g = f.geom!
    const parts: string[] = []
    if (g.pts.length) parts.push(g.pts.length > 2 ? tr(`점 ${g.pts.length / 2}개`, `${g.pts.length / 2} points`) : tr('점', 'point'))
    if (g.lines.length) parts.push(g.lines.length > 1 ? tr(`선 ${g.lines.length}개`, `${g.lines.length} lines`) : tr('선', 'line'))
    if (g.polys.length) parts.push(g.polys.length > 1 ? tr(`면 ${g.polys.length}개`, `${g.polys.length} polygons`) : tr('면', 'polygon'))
    return parts.join(', ')
  }

  /** From the attribute table: show the feature on the map. */
  function pickFeature(li: number, fi: number): void {
    const layer = tableLayers[li]
    const f = layer?.features[fi]
    if (!f) return
    if (!f.bbox || !panes.map || !drawable.includes(layer)) {
      // no geometry: show its attributes in the info of the table only
      return
    }
    if (!layer.visible) setLayer(layer, true)
    select('map')
    requestAnimationFrame(() => {
      resize()
      const b = f.bbox!
      const cur = v.s
      fitTo(b, 80)
      if (v.s > cur * 1 && f.geom && !f.geom.polys.length && !f.geom.lines.length) v.s = Math.max(cur, Math.min(v.s, fitScale * 8))
      // re-centre after limiting the scale
      v.tx = v.W / 2 - v.s * ((b[0] + b[2]) / 2)
      v.ty = v.H / 2 + v.s * ((b[1] + b[3]) / 2)
      zoomListeners.forEach((l) => l(v.s / fitScale))
      const [sx, sy] = screen((b[0] + b[2]) / 2, (b[1] + b[3]) / 2)
      openPopup(layer, f, fi, sx / v.dpr, sy / v.dpr)
    })
  }

  // ---- layer list ------------------------------------------------------------------------------------
  const boxes = new Map<Layer, HTMLInputElement>()
  function setLayer(l: Layer, on: boolean): void {
    l.visible = on
    const b = boxes.get(l)
    if (b) b.checked = on
    if (!on && selected?.layer === l) closePopup()
    snapV = null
    draw()
  }
  function buildSide(): void {
    const head = h('header')
    head.append(h('strong', undefined, tr('레이어', 'Layers')))
    const allOn = h('button', undefined, tr('모두', 'All'))
    const allOff = h('button', undefined, tr('없음', 'None'))
    allOn.type = allOff.type = 'button'
    allOn.onclick = () => drawable.forEach((l) => setLayer(l, true))
    allOff.onclick = () => drawable.forEach((l) => setLayer(l, false))
    if (drawable.length > 1) head.append(allOn, allOff)
    const ul = h('ul')
    // Groups shared by every layer (a KML Document) are not repeated; rows are indented by depth, and a
    // folder gets a heading only when it is not itself a row (a folder without placemarks of its own).
    const groups = doc.layers.map((l) => l.group ?? [])
    let common = 0
    while (groups.length && groups.every((g) => g.length > common && g[common] === groups[0][common])) common++
    const rowsShown = new Set<string>()
    let lastHeading = ''
    for (const l of doc.layers) {
      const grp = (l.group ?? []).slice(common)
      const key = grp.join('\u0000')
      if (grp.length && !rowsShown.has(key) && key !== lastHeading) {
        const hd = h('li', 'gis-grp', grp[grp.length - 1])
        hd.style.paddingLeft = `${8 + (grp.length - 1) * 14}px`
        ul.append(hd)
        lastHeading = key
      }
      rowsShown.add([...grp, l.name].join('\u0000'))
      const li = h('li')
      li.style.paddingLeft = `${grp.length * 14}px`
      const lab = h('label')
      const cb = h('input')
      cb.type = 'checkbox'
      const can = l.kind === 'vector' && !l.unplaced
      cb.checked = can && l.visible
      cb.disabled = !can
      if (can) {
        boxes.set(l, cb)
        cb.addEventListener('change', () => setLayer(l, cb.checked))
      } else li.classList.add('gis-missing')
      const sw = h('span', 'gis-sw')
      sw.style.background = can ? l.color : 'transparent'
      if (l.geomType && /line/i.test(l.geomType)) sw.style.borderRadius = '0'
      const nm = h('span', 'gis-name', l.name)
      lab.title = [l.name, l.geomType, l.source, l.crs?.label, ...l.notes].filter(Boolean).join('\n')
      const count =
        l.kind === 'missing'
          ? tr('없음', 'missing')
          : l.kind === 'table'
            ? tr(`표 ${l.features.length}`, `table ${l.features.length}`)
            : !l.features.length && l.overlays?.length
              ? tr(`그림 ${l.overlays.length}`, `${l.overlays.length} image${l.overlays.length === 1 ? '' : 's'}`)
              : (l.total ?? l.features.length).toLocaleString()
      lab.append(cb, sw, nm, h('span', 'gis-n', count))
      li.append(lab)
      if (can && l.features.some((f) => f.bbox)) {
        const zb = h('button', 'gis-zoomto', '⌖')
        zb.type = 'button'
        zb.title = tr('이 레이어로 확대', 'Zoom to layer')
        zb.setAttribute('aria-label', zb.title)
        zb.onclick = (e) => {
          e.preventDefault()
          let b: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity]
          for (const f of l.features) if (f.bbox) b = [Math.min(b[0], f.bbox[0]), Math.min(b[1], f.bbox[1]), Math.max(b[2], f.bbox[2]), Math.max(b[3], f.bbox[3])]
          if (!l.visible) setLayer(l, true)
          fitTo(b, 40)
          zoomListeners.forEach((x) => x(v.s / fitScale))
          draw()
        }
        lab.append(zb)
      }
      if (l.reason) li.append(h('div', 'gis-why', l.reason))
      if (l.renderer || l.legend?.length) {
        const lg = h('div', 'gis-legend')
        if (l.renderer) lg.append(h('span', undefined, l.renderer))
        for (const e of (l.legend ?? []).slice(0, 30)) {
          const s = h('span')
          const i = h('i')
          i.style.background = e.color
          s.append(i, document.createTextNode(e.label))
          lg.append(s)
        }
        li.append(lg)
      }
      ul.append(li)
    }
    side.append(head, ul)
  }
  buildSide()
  const sideOpen = !ctx.compact && doc.layers.length > 1 && window.innerWidth > 700
  side.hidden = !sideOpen
  const layersBtn = toolbar.button({
    label: tr('레이어', 'Layers'),
    title: tr(`레이어 목록 (${doc.layers.length})`, `Layer list (${doc.layers.length})`),
    onClick: () => {
      side.hidden = !side.hidden
      layersBtn.setAttribute('aria-pressed', String(!side.hidden))
      if (currentTab !== 'map') select('map')
      resize()
    }
  })
  layersBtn.setAttribute('aria-pressed', String(sideOpen))
  const gridBtn = toolbar.button({
    label: '#',
    title: proj.mode === 'lonlat' ? tr('경위선 표시', 'Graticule') : tr('격자 표시', 'Grid'),
    onClick: () => {
      graticule = !graticule
      gridBtn.setAttribute('aria-pressed', String(graticule))
      snapV = null
      draw()
    }
  })
  gridBtn.setAttribute('aria-pressed', 'true')
  const labelBtn = toolbar.button({
    label: 'Aa',
    title: tr('이름 표시', 'Labels'),
    onClick: () => {
      labels = !labels
      labelBtn.setAttribute('aria-pressed', String(labels))
      snapV = null
      draw()
    }
  })
  labelBtn.setAttribute('aria-pressed', String(labels))
  if (!hasMap) {
    layersBtn.hidden = gridBtn.hidden = labelBtn.hidden = true
  }
  toolbar.info(opts.summary)
  if (hasMap) toolbar.zoom(zoom)

  // ---- status and info ---------------------------------------------------------------------------------
  const shown = drawable.filter((l) => l.features.length || l.overlays?.length)
  const fparts = [doc.format]
  if (doc.title) fparts.push(doc.title)
  fparts.push(tr(`레이어 ${doc.layers.length}`, `${doc.layers.length} layer${doc.layers.length === 1 ? '' : 's'}`))
  const rowsOnly = doc.layers.reduce((a, l) => a + (l.kind === 'table' ? l.features.length : 0), 0)
  if (totalFeatures || !rowsOnly) fparts.push(tr(`지형지물 ${totalFeatures.toLocaleString()}`, `${totalFeatures.toLocaleString()} features`))
  if (rowsOnly) fparts.push(tr(`표 행 ${rowsOnly.toLocaleString()}`, `${rowsOnly.toLocaleString()} table rows`))
  // distinct CRSs (by EPSG code when known: "WGS 84 (GPX)" and "EPSG:4326" are one)
  const crsMap = new Map<string, string>()
  for (const l of shown) if (l.crs) crsMap.set(l.crs.epsg ? `EPSG:${l.crs.epsg}` : l.crs.label, l.crs.label)
  const crsSet = [...crsMap.values()]
  if (crsSet.length) fparts.push(crsSet.length === 1 ? crsSet[0] : tr(`좌표계 ${crsSet.length}개 (${[...crsMap.keys()].join(', ')})`, `${crsSet.length} CRSs (${[...crsMap.keys()].join(', ')})`))
  facts.textContent = fparts.join(' · ')
  facts.title = fparts.join('\n')
  buildInfo(infoPane, doc, proj, tr)

  const onTheme = () => {
    theme = THEMES[ctx.theme()]
    snapV = null
    draw()
    profile?.draw()
  }
  ctx.onTheme(onTheme)

  const first = opts.initialTab && panes[opts.initialTab] ? opts.initialTab : hasMap ? 'map' : hasTable ? 'table' : 'info'
  select(first)
  requestAnimationFrame(() => resize())

  // test hooks for the harness
  ;(window as unknown as { __gis?: unknown }).__gis = {
    doc,
    mode: proj.mode,
    select,
    tab: () => currentTab,
    setLayer: (i: number, on: boolean) => setLayer(doc.layers[i], on),
    pickFeature,
    zoom,
    /** CSS pixel position (relative to the stage) of a WGS 84 point, or of display units in native mode. */
    toScreen: (x: number, y: number) => {
      const [mx, my] = proj.mode === 'lonlat' ? merc(x, y) : [x, y]
      const [sx, sy] = screen(mx, my)
      return [sx / v.dpr, sy / v.dpr]
    },
    layerBox: (i: number) => {
      let b: number[] = [Infinity, Infinity, -Infinity, -Infinity]
      for (const f of doc.layers[i].features) if (f.bbox) b = [Math.min(b[0], f.bbox[0]), Math.min(b[1], f.bbox[1]), Math.max(b[2], f.bbox[2]), Math.max(b[3], f.bbox[3])]
      if (proj.mode !== 'lonlat') return b
      const a = inverseMercator(b[0], b[1])
      const c = inverseMercator(b[2], b[3])
      return [a[0], a[1], c[0], c[1]]
    }
  }
  return () => {
    ro.disconnect()
    cancelAnimationFrame(raf)
    cancelAnimationFrame(hoverRaf)
    clearTimeout(idle)
    for (const b of overlayImages.values()) b.close()
    for (const b of icons) b?.close()
    delete (window as unknown as { __gis?: unknown }).__gis
  }
}

function buildInfo(el: HTMLElement, doc: GisDoc, proj: Projection, tr: (ko: string, en: string) => string): void {
  const box = h('div', 'gis-info')
  const kv = (rows: [string, string][]) => {
    const t = h('table')
    for (const [k, val] of rows) {
      const r = h('tr')
      r.append(h('th', undefined, k), h('td', undefined, val))
      t.append(r)
    }
    return t
  }
  box.append(h('h3', undefined, doc.title ? `${doc.format} · ${doc.title}` : doc.format))
  const rows: [string, string][] = [...doc.info]
  if (doc.layers.some((l) => l.kind === 'vector' && !l.unplaced))
    rows.push([tr('지도 투영', 'Map projection'), proj.mode === 'lonlat' ? tr('Web 메르카토르 (경위도로 변환)', 'Web Mercator (via longitude/latitude)') : tr('파일 좌표 그대로 (좌표계 모름)', 'File units (CRS unknown)')])
  box.append(kv(rows))
  if (doc.notes.length || proj.notes.length) {
    box.append(h('h3', undefined, tr('알림', 'Notes')))
    const ul = h('ul')
    for (const n of [...doc.notes, ...proj.notes]) ul.append(h('li', undefined, n))
    box.append(ul)
  }
  if (doc.tree?.length) {
    box.append(h('h3', undefined, tr('레이어 트리', 'Layer tree')))
    const tree = h('div', 'gis-tree')
    for (const n of doc.tree) {
      const d = h('div', n.checked ? undefined : 'gis-off', `${n.group ? '▸ ' : ''}${n.name}${n.checked ? '' : tr(' (꺼짐)', ' (hidden)')}`)
      d.style.paddingLeft = `${n.depth * 16}px`
      if (n.group) d.style.fontWeight = '600'
      tree.append(d)
    }
    box.append(tree)
  }
  box.append(h('h3', undefined, tr('레이어', 'Layers')))
  const t = h('table', 'gis-layers')
  const hr = h('tr')
  for (const c of [tr('이름', 'Name'), tr('유형', 'Type'), tr('개수', 'Count'), tr('좌표계', 'CRS'), tr('출처', 'Source')]) hr.append(h('th', undefined, c))
  t.append(hr)
  for (const l of doc.layers) {
    const r = h('tr')
    const status = l.kind === 'missing' ? tr('없음', 'missing') : (l.total ?? l.features.length).toLocaleString()
    r.append(
      h('td', undefined, [...(l.group ?? []), l.name].join(' / ')),
      h('td', undefined, l.geomType ?? (l.kind === 'table' ? tr('속성 표', 'attribute table') : '')),
      h('td', undefined, status),
      h('td', undefined, l.crs?.label ?? tr('모름', 'unknown')),
      h('td', undefined, [l.reason, l.source, ...l.notes].filter(Boolean).join(' · '))
    )
    t.append(r)
  }
  const scroller = h('div', 'gis-hscroll')
  scroller.append(t)
  box.append(scroller)
  el.append(box)
}

const R = 6378137
function merc(lon: number, lat: number): [number, number] {
  const la = Math.max(-85.0511, Math.min(85.0511, lat))
  return [(R * lon * Math.PI) / 180, R * Math.log(Math.tan(Math.PI / 4 + (la * Math.PI) / 360))]
}
const normLon = (lo: number) => ((((lo + 180) % 360) + 360) % 360) - 180
function gridStep(raw: number): number {
  const steps = [0.0001, 0.0002, 0.0005, 0.001, 0.002, 0.005, 0.01, 0.02, 0.05, 0.1, 0.2, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 45, 90]
  return steps.find((s) => s >= raw) ?? 90
}
function fmtNum(v: number): string {
  const a = Math.abs(v)
  if (!Number.isFinite(v)) return '—'
  if (a >= 1e7 || (a > 0 && a < 1e-3)) return v.toExponential(3)
  return v.toFixed(a >= 1000 ? 1 : a >= 1 ? 3 : 5)
}
