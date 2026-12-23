/** The toolpath viewer: three.js lines (one merged geometry for extrusion/cutting, one for travels/rapids),
 *  colour modes, layer range, a simulation scrubber with play, a linked code listing (click a segment →
 *  its line, click a line → its segment), and side tabs (info, tools/legend, settings, thumbnails,
 *  warnings). Draws only when something changes. */
import * as THREE from '../../../vendor/three.js'
import type { PreviewContext } from '../../core/types.ts'
import { h } from '../../core/ui.ts'
import { formatBytes } from '../../core/i18n.ts'
import { createRenderer, frameCamera, isDark, niceStep } from '../model3d.ts'
import { CNC_COLORS, CNC_FEATURES, CNC_FEATURES_KO, FEATURE_COLORS, formatDuration, K_WORK, PRINT_FEATURES, PRINT_FEATURES_KO, TOOL_COLORS, type Toolpath } from './model.ts'
import { summarize, type GcodeMeta, type Thumb } from './meta.ts'

export interface Listing {
  readonly count: number
  /** The text of a line, or null when it was not kept (large files). */
  line(i: number): string | null
  readonly full: boolean
}

export interface ViewData {
  path: Toolpath
  meta: GcodeMeta
  listing: Listing
  /** Format label (G-code · PrusaSlicer-style …). */
  label: string
  bytes: number
  /** Extra facts for the info tab (plate data of a .gcode.3mf). */
  extra?: [string, string][]
  /** Extra pictures (plate thumbnails). */
  pictures?: { title: string; url: string }[]
  programName?: string
  messages?: { line: number; text: string }[]
  /** Notes shown over the 3D view. */
  notes?: string[]
  parseMs?: number
}

const STYLE = `
.gc-wrap { position: absolute; inset: 0; display: grid; grid-template-columns: minmax(0, 1fr) var(--gc-side, 360px); grid-template-rows: minmax(0, 1fr) auto; }
.gc-wrap.gc-noside { grid-template-columns: minmax(0, 1fr) 0; }
.gc-wrap.gc-noside .gc-side { display: none; }
.gc-stage { position: relative; overflow: hidden; min-height: 0; }
.gc-stage > canvas { position: absolute; left: 0; top: 0; width: 100%; height: 100%; display: block; touch-action: none; outline: none; }
.gc-side { grid-row: 1 / span 2; grid-column: 2; display: flex; flex-direction: column; min-height: 0; border-left: 1px solid var(--orca-border, #ddd); background: var(--orca-card, #fafafa); color: var(--orca-card-foreground, inherit); }
.gc-tabs { display: flex; flex-wrap: wrap; gap: 2px; padding: 4px; border-bottom: 1px solid var(--orca-border, #ddd); }
.gc-tabs button { font: inherit; font-size: 12px; padding: 2px 8px; border: 1px solid transparent; border-radius: var(--orca-radius, 6px); background: transparent; color: inherit; cursor: pointer; }
.gc-tabs button[aria-selected="true"] { background: var(--orca-secondary, #eee); border-color: var(--orca-border, #ddd); font-weight: 600; }
.gc-pane { flex: 1 1 auto; overflow: auto; min-height: 0; font-size: 12px; }
.gc-pane[hidden] { display: none; }
.gc-pane table { border-collapse: collapse; width: 100%; }
.gc-pane td, .gc-pane th { padding: 2px 6px; border-bottom: 1px solid color-mix(in srgb, var(--orca-border, #ddd) 60%, transparent); text-align: left; vertical-align: top; }
.gc-pane th { font-weight: 600; white-space: nowrap; color: var(--orca-muted-foreground, #666); }
.gc-pane h3 { margin: 8px 6px 4px; font-size: 12px; }
.gc-pane .gc-pad { padding: 6px; }
.gc-sw { display: inline-block; width: 10px; height: 10px; border-radius: 2px; margin-right: 6px; vertical-align: -1px; border: 1px solid rgba(127,127,127,.5); }
.gc-row-click { cursor: pointer; }
.gc-row-click:hover { background: var(--orca-accent, #e4e4e4); }
.gc-dim { opacity: .4; }
.gc-code { position: relative; font: 12px/18px ui-monospace, SFMono-Regular, Consolas, "D2Coding", monospace; outline: none; }
.gc-code-rows { position: absolute; left: 0; right: 0; top: 0; }
.gc-code-row { height: 18px; white-space: pre; overflow: hidden; text-overflow: ellipsis; padding-right: 6px; cursor: pointer; }
.gc-code-row:hover { background: color-mix(in srgb, var(--orca-accent, #e4e4e4) 60%, transparent); }
.gc-code-row.gc-cur { background: color-mix(in srgb, #f5c542 35%, transparent); }
.gc-ln { display: inline-block; min-width: 6ch; padding: 0 8px 0 4px; text-align: right; color: var(--orca-muted-foreground, #888); user-select: none; }
.gc-t-c { color: #6a9955; } .gc-t-g { color: #3d8fd6; font-weight: 600; } .gc-t-m { color: #b05fc4; font-weight: 600; }
.gc-t-a { color: #2e9e6b; } .gc-t-i { color: #1aa3a3; } .gc-t-f { color: #d0832c; } .gc-t-t { color: #c9a400; font-weight: 600; }
.gc-t-n { color: #8a8a8a; } .gc-t-p { color: #d6497f; } .gc-t-k { color: #c0392b; font-weight: 600; } .gc-t-s { color: #a0522d; }
.gc-bottom { grid-column: 1; display: flex; flex-wrap: wrap; align-items: center; gap: 4px 10px; padding: 4px 8px; border-top: 1px solid var(--orca-border, #ddd); background: var(--orca-card, #fafafa); font-size: 12px; }
.gc-bottom label { display: flex; align-items: center; gap: 6px; flex: 1 1 260px; min-width: 0; }
.gc-bottom input[type=range] { flex: 1 1 auto; min-width: 80px; }
.gc-bottom button, .gc-bottom select, .gc-side select, .gc-side input { font: inherit; font-size: 12px; min-height: 24px; border-radius: var(--orca-radius, 6px); border: 1px solid var(--orca-input, var(--orca-border, #ccc)); background: var(--orca-secondary, #eee); color: var(--orca-secondary-foreground, inherit); }
.gc-num { font-variant-numeric: tabular-nums; white-space: nowrap; color: var(--orca-muted-foreground, #666); }
.gc-legend { position: absolute; left: 8px; bottom: 8px; max-width: min(320px, calc(100% - 16px)); max-height: calc(100% - 60px); overflow: auto; padding: 6px 8px; font-size: 12px; border-radius: var(--orca-radius, 6px);
  background: color-mix(in srgb, var(--orca-card, #fafafa) 88%, transparent); border: 1px solid var(--orca-border, #ddd); }
.gc-legend div { white-space: nowrap; }
.gc-legend .gc-leg-item { cursor: pointer; }
.gc-legend .gc-bar { height: 10px; width: 180px; border-radius: 3px; margin: 3px 0; }
.gc-hud { position: absolute; left: 8px; top: 8px; max-width: calc(100% - 16px); padding: 3px 8px; font: 12px/1.5 ui-monospace, Consolas, monospace; border-radius: var(--orca-radius, 6px); pointer-events: none;
  background: color-mix(in srgb, var(--orca-card, #fafafa) 85%, transparent); border: 1px solid var(--orca-border, #ddd); white-space: pre-wrap; }
.gc-hud:empty { display: none; }
.gc-note { position: absolute; right: 8px; top: 8px; max-width: min(420px, calc(100% - 16px)); padding: 4px 8px; font-size: 12px; border-radius: var(--orca-radius, 6px); pointer-events: none;
  background: color-mix(in srgb, var(--orca-card, #fafafa) 85%, transparent); border: 1px solid var(--orca-border, #ddd); color: var(--orca-muted-foreground, #666); }
.gc-thumbs { display: flex; flex-wrap: wrap; gap: 8px; padding: 8px; }
.gc-thumbs figure { margin: 0; text-align: center; font-size: 11px; color: var(--orca-muted-foreground, #666); }
.gc-thumbs img, .gc-thumbs canvas { max-width: 300px; max-height: 300px; display: block; background: repeating-conic-gradient(#8883 0% 25%, transparent 0% 50%) 50% / 12px 12px; border: 1px solid var(--orca-border, #ddd); image-rendering: auto; }
.gc-filter { width: calc(100% - 12px); margin: 6px; box-sizing: border-box; }
@media (max-width: 600px) {
  .gc-wrap { grid-template-columns: minmax(0, 1fr); grid-template-rows: minmax(240px, 55vh) auto minmax(200px, 1fr); position: absolute; overflow: auto; }
  .gc-wrap.gc-noside { grid-template-rows: minmax(0, 1fr) auto; }
  .gc-side { grid-row: 3; grid-column: 1; border-left: none; border-top: 1px solid var(--orca-border, #ddd); }
  .gc-bottom { grid-row: 2; }
  .gc-legend { max-height: 40%; }
}
`

type Mode = 'feature' | 'speed' | 'height' | 'width' | 'tool' | 'fan' | 'temp' | 'layer' | 'motion' | 'z' | 'spindle' | 'order'

const MODE_LABEL: Record<Mode, [string, string]> = {
  feature: ['기능 (벽·채움·서포트…)', 'Feature (walls, infill, support…)'],
  speed: ['속도', 'Speed'],
  height: ['레이어 높이', 'Layer height'],
  width: ['선폭 (압출량)', 'Width (flow)'],
  tool: ['익스트루더 / 필라멘트', 'Extruder / filament'],
  fan: ['팬 속도', 'Fan speed'],
  temp: ['노즐 온도', 'Nozzle temperature'],
  layer: ['레이어 순서', 'Layer order'],
  motion: ['동작 (급속·직선·원호·사이클)', 'Motion (rapid, linear, arc, cycle)'],
  z: ['Z 깊이', 'Z depth'],
  spindle: ['주축 회전수', 'Spindle speed'],
  order: ['프로그램 순서', 'Program order']
}

const STOPS = [
  [0.19, 0.07, 0.23],
  [0.27, 0.33, 0.83],
  [0.16, 0.66, 0.87],
  [0.25, 0.85, 0.42],
  [0.84, 0.86, 0.2],
  [0.98, 0.53, 0.13],
  [0.8, 0.15, 0.1]
]
function ramp(t: number, out: number[]): void {
  if (!(t >= 0)) t = 0
  if (t > 1) t = 1
  const x = t * (STOPS.length - 1)
  const i = Math.min(STOPS.length - 2, Math.floor(x))
  const f = x - i
  const a = STOPS[i]
  const b = STOPS[i + 1]
  out[0] = a[0] + (b[0] - a[0]) * f
  out[1] = a[1] + (b[1] - a[1]) * f
  out[2] = a[2] + (b[2] - a[2]) * f
}
function hexRgb(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})/i.exec(hex)
  if (!m) return [0.6, 0.6, 0.6]
  const v = parseInt(m[1], 16)
  return [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255]
}
const fmt = (n: number, d = 2) => (Number.isFinite(n) ? n.toLocaleString(undefined, { maximumFractionDigits: d }) : '—')

export function mountView(ctx: PreviewContext, data: ViewData): () => void {
  const { tr, toolbar, signal } = ctx
  const p = data.path
  const printer = p.dialect === 'printer'
  const disposers: (() => void)[] = []
  const root = ctx.root
  root.replaceChildren()
  root.style.overflow = 'hidden'

  // ---------------------------------------------------------------------------------------- layout
  const wrap = h('div', 'gc-wrap')
  const stage = h('div', 'gc-stage')
  const side = h('div', 'gc-side')
  const bottom = h('div', 'gc-bottom')
  wrap.append(h('style', undefined, STYLE), stage, side, bottom)
  root.append(wrap)
  if (ctx.compact) wrap.classList.add('gc-noside')

  const renderer = createRenderer(tr)
  disposers.push(() => {
    renderer.dispose()
    renderer.forceContextLoss()
  })
  const canvas = renderer.domElement
  canvas.tabIndex = 0
  canvas.setAttribute('role', 'img')
  canvas.setAttribute('aria-label', tr('G 코드 공구 경로 미리보기', 'G-code toolpath preview'))
  canvas.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:100%;display:block;touch-action:none'
  stage.append(canvas)
  const hud = h('div', 'gc-hud')
  const legend = h('div', 'gc-legend')
  stage.append(hud, legend)
  if (data.notes?.length) stage.append(h('div', 'gc-note', data.notes.join(' ')))

  // ---------------------------------------------------------------------------------------- geometry
  const n = p.count
  const workPrefix = new Uint32Array(n + 1)
  let nw = 0
  for (let i = 0; i < n; i++) {
    workPrefix[i] = nw
    if (p.kind[i] === K_WORK) nw++
  }
  workPrefix[n] = nw
  const nm = n - nw
  const wPos = new Float32Array(nw * 6)
  const mPos = new Float32Array(nm * 6)
  for (let i = 0, wi = 0, mi = 0; i < n; i++) {
    const src = p.pos.subarray(i * 6, i * 6 + 6)
    if (p.kind[i] === K_WORK) wPos.set(src, 6 * wi++)
    else mPos.set(src, 6 * mi++)
  }
  const wCol = new Uint8Array(nw * 6)
  const mCol = new Uint8Array(nm * 6)
  const mkLines = (pos: Float32Array, col: Uint8Array, opacity: number) => {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    g.setAttribute('color', new THREE.BufferAttribute(col, 3, true))
    const mat = new THREE.LineBasicMaterial({ vertexColors: true, transparent: opacity < 1, opacity })
    const l = new THREE.LineSegments(g, mat)
    l.frustumCulled = false
    return l
  }
  const work = mkLines(wPos, wCol, 1)
  const moves = mkLines(mPos, mCol, printer ? 0.55 : 0.8)
  const scene = new THREE.Scene()
  scene.add(work, moves)
  disposers.push(() => {
    for (const o of [work, moves]) {
      o.geometry.dispose()
      ;(o.material as THREE.Material).dispose()
    }
  })

  // markers (cycles, colour changes, unexpanded calls)
  let markerObj: THREE.Points | null = null
  if (p.markers.length) {
    const mp = new Float32Array(p.markers.length * 3)
    p.markers.forEach((m, i) => mp.set([m.x, m.y, m.z], i * 3))
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(mp, 3))
    markerObj = new THREE.Points(g, new THREE.PointsMaterial({ color: 0xff3df5, size: 9, sizeAttenuation: false }))
    markerObj.frustumCulled = false
    scene.add(markerObj)
    disposers.push(() => {
      markerObj!.geometry.dispose()
      ;(markerObj!.material as THREE.Material).dispose()
    })
  }
  // tool head and current segment
  const headGeo = new THREE.BufferGeometry()
  headGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(3), 3))
  const head = new THREE.Points(headGeo, new THREE.PointsMaterial({ color: 0xffffff, size: 11, sizeAttenuation: false, depthTest: false }))
  head.renderOrder = 10
  head.visible = false
  head.frustumCulled = false
  const curGeo = new THREE.BufferGeometry()
  curGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3))
  const cur = new THREE.LineSegments(curGeo, new THREE.LineBasicMaterial({ color: 0xff00ff, depthTest: false }))
  cur.renderOrder = 11
  cur.visible = false
  cur.frustumCulled = false
  scene.add(head, cur)
  disposers.push(() => {
    headGeo.dispose()
    curGeo.dispose()
    ;(head.material as THREE.Material).dispose()
    ;(cur.material as THREE.Material).dispose()
  })

  // extents
  const box = p.stats.workBox ?? p.stats.allBox ?? [0, 0, 0, 1, 1, 1]
  const size = [box[3] - box[0], box[4] - box[1], box[5] - box[2]]
  const radius = Math.max(1e-3, Math.hypot(size[0], size[1], size[2]) / 2)
  const centre = new THREE.Vector3((box[0] + box[3]) / 2, (box[1] + box[4]) / 2, (box[2] + box[5]) / 2)

  // helpers: grid (printers, on z = 0 under the part), stock box and axes (CNC)
  const helpers = new THREE.Group()
  scene.add(helpers)
  const buildHelpers = () => {
    for (const c of [...helpers.children]) {
      helpers.remove(c)
      ;(c as THREE.LineSegments).geometry?.dispose()
      const mat = (c as THREE.LineSegments).material as THREE.Material | THREE.Material[] | undefined
      for (const m of Array.isArray(mat) ? mat : mat ? [mat] : []) m.dispose()
    }
    const dark = isDark(bgColor())
    if (printer || !p.lathe) {
      const extent = Math.max(size[0], size[1], 10) * 1.6
      const step = niceStep(extent / 10)
      const div = Math.max(2, Math.min(200, Math.ceil(extent / step)))
      const grid = new THREE.GridHelper(div * step, div, dark ? 0x5b6270 : 0x9ca3af, dark ? 0x30343b : 0xd8dbe0)
      grid.rotation.x = Math.PI / 2
      grid.position.set(Math.round(centre.x / step) * step, Math.round(centre.y / step) * step, printer ? Math.min(0, box[2]) : box[2] - Math.max(0.5, size[2] * 0.05))
      helpers.add(grid)
    }
    if (!printer) {
      // machining extents (cutting moves): the box a stock must cover
      const b = p.stats.workBox ?? p.stats.allBox
      if (b) {
        const [x0, y0, z0, x1, y1, z1] = b
        const v = [x0, y0, z0, x1, y0, z0, x1, y0, z0, x1, y1, z0, x1, y1, z0, x0, y1, z0, x0, y1, z0, x0, y0, z0, x0, y0, z1, x1, y0, z1, x1, y0, z1, x1, y1, z1, x1, y1, z1, x0, y1, z1, x0, y1, z1, x0, y0, z1, x0, y0, z0, x0, y0, z1, x1, y0, z0, x1, y0, z1, x1, y1, z0, x1, y1, z1, x0, y1, z0, x0, y1, z1]
        const g = new THREE.BufferGeometry()
        g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(v), 3))
        const bx = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: dark ? 0x7f8a99 : 0x8893a3, transparent: true, opacity: 0.6 }))
        helpers.add(bx)
      }
      const axes = new THREE.AxesHelper(Math.max(size[0], size[1], size[2], 1) * 0.25)
      helpers.add(axes)
    }
  }
  disposers.push(() => helpers.traverse((o) => (o as THREE.LineSegments).geometry?.dispose()))

  // ---------------------------------------------------------------------------------------- camera, controls, drawing
  const camera = new THREE.PerspectiveCamera(40, 1, 0.01, 1e6)
  camera.up.set(0, 0, 1)
  const controls = new THREE.OrbitControls(camera, canvas)
  controls.enableDamping = false
  controls.screenSpacePanning = true
  controls.zoomToCursor = true
  disposers.push(() => controls.dispose())
  let frame = 0
  let fallback = 0
  let drawing = false
  const draw = () => {
    if (signal.aborted) return
    cancelAnimationFrame(frame)
    clearTimeout(fallback)
    frame = 0
    fallback = 0
    drawing = true
    controls.update()
    drawing = false
    renderer.render(scene, camera)
  }
  const requestDraw = () => {
    if (drawing || frame || fallback) return
    frame = requestAnimationFrame(draw)
    fallback = window.setTimeout(draw, 120)
  }
  controls.addEventListener('change', requestDraw)
  disposers.push(() => {
    cancelAnimationFrame(frame)
    clearTimeout(fallback)
  })
  let userMoved = false
  controls.addEventListener('start', () => (userMoved = true))

  const samples = (() => {
    const out: number[] = []
    const src = nw ? wPos : mPos
    const segs = src.length / 6
    const stride = Math.max(1, Math.ceil(segs / 8000))
    for (let i = 0; i < segs; i += stride) out.push(src[i * 6], src[i * 6 + 1], src[i * 6 + 2], src[i * 6 + 3], src[i * 6 + 4], src[i * 6 + 5])
    if (!out.length) out.push(centre.x, centre.y, centre.z)
    return Float32Array.from(out)
  })()
  let view: 'iso' | 'top' | 'front' = p.lathe ? 'front' : 'iso'
  const fit = () => {
    const dir = view === 'top' ? new THREE.Vector3(0, -0.001, 1) : view === 'front' ? new THREE.Vector3(0, -1, 0.001) : new THREE.Vector3(0.8, -1.25, 0.95)
    frameCamera(camera, controls, samples, radius, dir)
  }
  let width = 0
  let height = 0
  const resize = () => {
    const r = canvas.getBoundingClientRect()
    const w = Math.max(1, Math.round(r.width) || stage.clientWidth || 300)
    const hh = Math.max(1, Math.round(r.height) || stage.clientHeight || 300)
    const pr = Math.min(window.devicePixelRatio || 1, n > 2_000_000 ? 1.5 : 2)
    if (w === width && hh === height && pr === renderer.getPixelRatio()) return false
    width = w
    height = hh
    renderer.setPixelRatio(pr)
    renderer.setSize(w, hh, false)
    camera.aspect = w / hh
    camera.updateProjectionMatrix()
    return true
  }
  const ro = new ResizeObserver(() => {
    if (!resize()) return
    if (!userMoved) fit()
    draw()
  })
  ro.observe(stage)
  disposers.push(() => ro.disconnect())

  function bgColor(): THREE.Color {
    const css = getComputedStyle(document.body).backgroundColor
    const c = new THREE.Color()
    const m = /rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/.exec(css)
    if (m) c.setRGB(+m[1] / 255, +m[2] / 255, +m[3] / 255, THREE.SRGBColorSpace)
    else c.set(ctx.theme() === 'light' ? '#ffffff' : '#0a0a0a')
    return c
  }

  // ---------------------------------------------------------------------------------------- state
  const modes: Mode[] = printer ? ['feature', 'speed', 'height', 'width', 'tool', 'fan', 'temp', 'layer'] : ['motion', 'tool', 'speed', 'z', 'spindle', 'order']
  let mode: Mode = printer ? (p.featureLabels.some((l, i) => i > 0 && i < 16 && l.length) ? 'feature' : p.tools.length > 1 ? 'tool' : 'speed') : 'motion'
  const hiddenCats = new Set<number>()
  const modeLabel = (m: Mode) => (m === 'tool' && !printer ? tr('공구', 'Tool') : tr(MODE_LABEL[m][0], MODE_LABEL[m][1]))
  let showMoves = !printer || n < 400_000
  let layerLo = 0
  let layerHi = Math.max(0, p.layers.length - 1)
  let upto = n // segments shown: [.., upto)
  let curSeg = -1

  const layerStart = (l: number) => (l <= 0 ? 0 : l >= p.layers.length ? n : p.layers[l].start)
  const layerEnd = (l: number) => (l + 1 >= p.layers.length ? n : p.layers[l + 1].start)

  const applyRange = () => {
    const lo = layerStart(layerLo)
    const hi = Math.min(layerEnd(layerHi), upto)
    const a = Math.min(lo, hi)
    const wl = workPrefix[a]
    const wh = workPrefix[Math.max(a, hi)]
    work.geometry.setDrawRange(wl * 2, (wh - wl) * 2)
    const ml = a - workPrefix[a]
    const mh = Math.max(a, hi) - workPrefix[Math.max(a, hi)]
    moves.geometry.setDrawRange(ml * 2, (mh - ml) * 2)
    moves.visible = showMoves
    document.body.dataset.gcShown = `${(wh - wl) + (showMoves ? mh - ml : 0)}`
    document.body.dataset.gcMoves = String(showMoves)
    requestDraw()
  }

  // ---------------------------------------------------------------------------------------- colours
  let gradient: { min: number; max: number; unit: string } | null = null
  const categories: { label: string; color: string; count: number; id: number }[] = []
  const recolor = () => {
    const bg = bgColor()
    const tmp = [0, 0, 0]
    gradient = null
    categories.length = 0
    let valueOf: ((i: number) => number) | null = null
    let unit = ''
    switch (mode) {
      case 'speed':
        valueOf = (i) => p.feed[i] / 60
        unit = 'mm/s'
        break
      case 'height':
        valueOf = (i) => p.layers[p.layer[i]]?.height ?? 0
        unit = 'mm'
        break
      case 'width':
        valueOf = (i) => p.width[i]
        unit = 'mm'
        break
      case 'fan':
        valueOf = (i) => (p.fan[i] / 255) * 100
        unit = '%'
        break
      case 'temp':
        valueOf = (i) => p.temp[i]
        unit = '°C'
        break
      case 'layer':
        valueOf = (i) => p.layer[i]
        unit = tr('레이어', 'layer')
        break
      case 'z':
        valueOf = (i) => Math.min(p.pos[i * 6 + 2], p.pos[i * 6 + 5])
        unit = 'mm'
        break
      case 'spindle':
        valueOf = (i) => p.temp[i]
        unit = 'rpm'
        break
      case 'order':
        valueOf = (i) => i
        unit = ''
        break
    }
    let catColor: ((i: number) => number) | null = null
    const catRgb: [number, number, number][] = []
    if (mode === 'feature') {
      FEATURE_COLORS.forEach((c) => catRgb.push(hexRgb(c)))
      catColor = (i) => p.feature[i]
    } else if (mode === 'motion') {
      CNC_COLORS.forEach((c) => catRgb.push(hexRgb(c)))
      catColor = (i) => p.feature[i]
    } else if (mode === 'tool') {
      p.tools.forEach((t, i) => catRgb.push(hexRgb(t.color || TOOL_COLORS[i % TOOL_COLORS.length])))
      catColor = (i) => p.tool[i]
    }
    let min = Infinity
    let max = -Infinity
    if (valueOf) {
      // range over the work segments (sampled for large files), robust to outliers
      const vals: number[] = []
      const stride = Math.max(1, Math.floor(n / 50000))
      for (let i = 0; i < n; i += stride) if (p.kind[i] === K_WORK || mode === 'order') vals.push(valueOf(i))
      vals.sort((a, b) => a - b)
      if (vals.length) {
        const q = (f: number) => vals[Math.min(vals.length - 1, Math.max(0, Math.round(f * (vals.length - 1))))]
        const robust = mode === 'width' || mode === 'speed'
        min = robust ? q(0.01) : vals[0]
        max = robust ? q(0.99) : vals[vals.length - 1]
      }
      if (!(max > min)) max = min + 1
      gradient = { min, max, unit }
    }
    const counts = new Map<number, number>()
    const travel = hexRgb(printer ? FEATURE_COLORS[0] : CNC_COLORS[0])
    for (let i = 0; i < n; i++) {
      const isWork = p.kind[i] === K_WORK
      let r: number
      let g: number
      let b: number
      let cat = -1
      if (!isWork && (mode !== 'motion' && mode !== 'order' && mode !== 'tool' || printer)) {
        ;[r, g, b] = travel
        if (mode === 'tool' && !printer) {
          const c = catRgb[p.tool[i]] ?? travel
          ;[r, g, b] = c
          cat = p.tool[i]
        }
      } else if (catColor) {
        cat = catColor(i)
        ;[r, g, b] = catRgb[cat] ?? [0.6, 0.6, 0.6]
      } else {
        ramp((valueOf!(i) - min) / (max - min), tmp)
        ;[r, g, b] = tmp
      }
      if (cat >= 0) counts.set(cat, (counts.get(cat) ?? 0) + 1)
      if (cat >= 0 && hiddenCats.has(cat)) {
        r = r * 0.12 + bg.r * 0.88
        g = g * 0.12 + bg.g * 0.88
        b = b * 0.12 + bg.b * 0.88
      }
      const arr = isWork ? wCol : mCol
      const o = (isWork ? workPrefix[i] : i - workPrefix[i]) * 6
      // vertex colours are linear (three converts to sRGB on output): store the palette's linear values
      arr[o] = arr[o + 3] = Math.round(srgbToLinearByte(r))
      arr[o + 1] = arr[o + 4] = Math.round(srgbToLinearByte(g))
      arr[o + 2] = arr[o + 5] = Math.round(srgbToLinearByte(b))
    }
    ;(work.geometry.getAttribute('color') as THREE.BufferAttribute).needsUpdate = true
    ;(moves.geometry.getAttribute('color') as THREE.BufferAttribute).needsUpdate = true
    document.body.dataset.gcMode = mode
    document.body.dataset.gcHidden = String(hiddenCats.size)
    // legend categories
    if (mode === 'feature') {
      for (let k = 1; k < PRINT_FEATURES.length; k++) {
        const c = counts.get(k)
        if (!c) continue
        const en = PRINT_FEATURES[k]
        const raw = p.featureLabels[k].filter((x) => x.toLowerCase() !== en.toLowerCase())
        categories.push({ id: k, label: tr(PRINT_FEATURES_KO[en] ?? en, en) + (raw.length ? ` (${raw.slice(0, 2).join(', ')})` : ''), color: FEATURE_COLORS[k], count: c })
      }
      if (showMoves && counts.get(0)) categories.push({ id: 0, label: tr('이동', 'Travel'), color: FEATURE_COLORS[0], count: counts.get(0) ?? 0 })
    } else if (mode === 'motion') {
      CNC_FEATURES.forEach((en, k) => {
        const c = counts.get(k)
        if (c) categories.push({ id: k, label: tr(CNC_FEATURES_KO[en], en), color: CNC_COLORS[k], count: c })
      })
    } else if (mode === 'tool') {
      p.tools.forEach((t, k) => {
        const c = counts.get(k)
        if (c) categories.push({ id: k, label: toolLabel(t, k), color: t.color || TOOL_COLORS[k % TOOL_COLORS.length], count: c })
      })
    }
    renderLegend()
    requestDraw()
  }
  const toolLabel = (t: Toolpath['tools'][number], _k: number) => {
    if (printer) return `${tr('익스트루더', 'Extruder')} ${t.id + 1}${t.color ? ` ${t.color}` : ''}${data.meta.filamentTypes[t.id] ? ` · ${data.meta.filamentTypes[t.id]}` : ''}`
    return `T${t.id}${t.name ? ` ${t.name}` : ''}`
  }

  function renderLegend(): void {
    legend.replaceChildren()
    if (gradient) {
      const bar = h('div', 'gc-bar')
      const c = [0, 0, 0]
      const stops: string[] = []
      for (let k = 0; k <= 8; k++) {
        ramp(k / 8, c)
        stops.push(`rgb(${Math.round(c[0] * 255)},${Math.round(c[1] * 255)},${Math.round(c[2] * 255)})`)
      }
      bar.style.background = `linear-gradient(90deg, ${stops.join(',')})`
      const label = modeLabel(mode)
      const range = h('div', 'gc-num', `${fmt(gradient.min)} – ${fmt(gradient.max)} ${gradient.unit}`)
      legend.append(h('div', undefined, label), bar, range)
      if (printer) {
        const t = h('div')
        t.append(sw(FEATURE_COLORS[0]), document.createTextNode(tr('이동', 'Travel')))
        if (showMoves) legend.append(t)
      }
      return
    }
    for (const cat of categories) {
      const row = h('div', 'gc-leg-item' + (hiddenCats.has(cat.id) ? ' gc-dim' : ''))
      row.title = tr('눌러서 흐리게 / 다시 보이기', 'Click to dim / show again')
      row.append(sw(cat.color), document.createTextNode(cat.label))
      row.addEventListener('click', () => {
        if (hiddenCats.has(cat.id)) hiddenCats.delete(cat.id)
        else hiddenCats.add(cat.id)
        recolor()
      })
      legend.append(row)
    }
  }
  const sw = (c: string) => {
    const s = h('span', 'gc-sw')
    s.style.background = c
    return s
  }

  // ---------------------------------------------------------------------------------------- toolbar
  toolbar.button({ label: '⤢', title: tr('화면에 맞추기 (F)', 'Fit to view (F)'), onClick: () => (fit(), draw()) })
  const viewSel = toolbar.select(
    tr('시점', 'View'),
    [
      { value: 'iso', label: tr('◩ 등각', '◩ Iso') },
      { value: 'top', label: tr('▣ 위', '▣ Top') },
      { value: 'front', label: tr('▭ 앞', '▭ Front') }
    ],
    (v) => {
      view = v as typeof view
      fit()
      draw()
    }
  )
  viewSel.value = view
  const modeSel = toolbar.select(
    tr('색 기준', 'Colour by'),
    modes.map((m) => ({ value: m, label: modeLabel(m) })),
    (v) => {
      mode = v as Mode
      hiddenCats.clear()
      recolor()
    }
  )
  modeSel.value = mode
  modeSel.classList.add('gc-mode')
  const travelBtn = toolbar.button({
    label: printer ? '⇢' : '⇢',
    title: printer ? tr('이동 경로 보이기', 'Show travel moves') : tr('급속 이송 보이기', 'Show rapid moves'),
    onClick: () => {
      showMoves = !showMoves
      travelBtn.setAttribute('aria-pressed', String(showMoves))
      applyRange()
      renderLegend()
    }
  })
  travelBtn.classList.add('gc-travel')
  travelBtn.setAttribute('aria-pressed', String(showMoves))
  if (markerObj) {
    const mb = toolbar.button({
      label: '◆',
      title: tr('사이클·호출 표시점', 'Cycle and call markers'),
      onClick: () => {
        markerObj!.visible = !markerObj!.visible
        mb.setAttribute('aria-pressed', String(markerObj!.visible))
        draw()
      }
    })
    mb.setAttribute('aria-pressed', 'true')
  }
  const sideBtn = toolbar.button({
    label: '☰',
    title: tr('코드·정보 패널', 'Code and info panel'),
    onClick: () => {
      wrap.classList.toggle('gc-noside')
      sideBtn.setAttribute('aria-pressed', String(!wrap.classList.contains('gc-noside')))
      if (!wrap.classList.contains('gc-noside')) renderCode()
    }
  })
  sideBtn.setAttribute('aria-pressed', String(!wrap.classList.contains('gc-noside')))
  sideBtn.classList.add('gc-side-btn')

  // toolbar info
  {
    const parts = [data.label]
    if (printer) parts.push(tr(`레이어 ${p.layers.length.toLocaleString()}`, `${p.layers.length.toLocaleString()} layers`))
    else if (p.tools.length) parts.push(tr(`공구 ${p.tools.length}`, `${p.tools.length} tools`))
    const est = data.meta.estimatedTime
    parts.push(`⏱ ${formatDuration(est ?? p.stats.time)}`)
    parts.push(tr(`선분 ${n.toLocaleString()}`, `${n.toLocaleString()} segments`))
    if (p.warnings.length) parts.push(`⚠ ${p.warnings.length}`)
    parts.push(formatBytes(data.bytes))
    toolbar.info(parts.join(' · '))
  }

  // ---------------------------------------------------------------------------------------- bottom: layers, scrubber
  const mkRange = (min: number, max: number, value: number, title: string) => {
    const r = h('input')
    r.type = 'range'
    r.min = String(min)
    r.max = String(max)
    r.step = '1'
    r.value = String(value)
    r.title = title
    r.setAttribute('aria-label', title)
    return r
  }
  const layerLabel = h('span', 'gc-num')
  const loR = mkRange(0, Math.max(0, p.layers.length - 1), 0, tr('아래 레이어', 'Bottom layer'))
  const hiR = mkRange(0, Math.max(0, p.layers.length - 1), layerHi, tr('위 레이어', 'Top layer'))
  loR.classList.add('gc-layer-lo')
  hiR.classList.add('gc-layer-hi')
  const showLayer = () => {
    const a = p.layers[layerLo]
    const b = p.layers[layerHi]
    layerLabel.textContent = layerLo === layerHi ? tr(`레이어 ${layerHi + 1} / ${p.layers.length} · Z ${fmt(b?.z ?? 0, 3)}`, `Layer ${layerHi + 1} / ${p.layers.length} · Z ${fmt(b?.z ?? 0, 3)}`) : tr(`레이어 ${layerLo + 1}–${layerHi + 1} / ${p.layers.length} · Z ${fmt(a?.z ?? 0, 3)}–${fmt(b?.z ?? 0, 3)}`, `Layers ${layerLo + 1}–${layerHi + 1} / ${p.layers.length} · Z ${fmt(a?.z ?? 0, 3)}–${fmt(b?.z ?? 0, 3)}`)
  }
  loR.addEventListener('input', () => {
    layerLo = Math.min(+loR.value, layerHi)
    loR.value = String(layerLo)
    showLayer()
    resetUpto()
  })
  hiR.addEventListener('input', () => {
    layerHi = Math.max(+hiR.value, layerLo)
    hiR.value = String(layerHi)
    showLayer()
    resetUpto()
  })
  if (p.layers.length > 1) {
    const l1 = h('label')
    l1.append(h('span', undefined, '⬓'), loR, hiR, layerLabel)
    bottom.append(l1)
    showLayer()
  }
  const play = h('button', 'gc-play', '▶')
  play.type = 'button'
  play.title = tr('시뮬레이션 재생 / 멈춤 (Space)', 'Play / pause the simulation (Space)')
  const scrub = mkRange(0, n, n, tr('진행 (공구 경로 시뮬레이션)', 'Progress (toolpath simulation)'))
  scrub.classList.add('gc-scrub')
  const scrubLabel = h('span', 'gc-num')
  const total = p.count ? p.time[p.count - 1] : 0
  const speeds = [1, 10, 60, 300, 1000, 5000]
  const speedSel = h('select')
  speedSel.title = tr('재생 속도', 'Playback speed')
  for (const s of speeds) {
    const o = h('option', undefined, `${s}×`)
    o.value = String(s)
    speedSel.append(o)
  }
  speedSel.value = String(speeds.reduce((best, s) => (Math.abs(Math.log(total / 60 / s)) < Math.abs(Math.log(total / 60 / best)) ? s : best), 60))
  const l2 = h('label')
  l2.append(play, speedSel, scrub, scrubLabel)
  bottom.append(l2)

  const segAtTime = (t: number) => {
    let lo = 0
    let hi = n - 1
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (p.time[mid] < t) lo = mid + 1
      else hi = mid
    }
    return lo
  }
  const setUpto = (k: number, follow = true) => {
    upto = Math.max(0, Math.min(n, k))
    scrub.value = String(upto)
    const lastSeg = upto - 1
    if (upto < n && lastSeg >= 0) {
      curSeg = lastSeg
      setCurrent(lastSeg, follow)
    } else {
      head.visible = false
      cur.visible = false
      if (upto >= n) setHud(-1)
    }
    const t = lastSeg >= 0 ? p.time[lastSeg] : 0
    scrubLabel.textContent = `${formatDuration(t)} / ${formatDuration(total)}`
    applyRange()
  }
  const resetUpto = () => {
    stopPlay()
    setUpto(n, false)
  }
  scrub.addEventListener('input', () => {
    stopPlay()
    setUpto(+scrub.value)
  })
  let playing = 0
  let simT = 0
  let lastTs = 0
  const stopPlay = () => {
    if (playing) cancelAnimationFrame(playing)
    clearTimeout(playTimer)
    playing = 0
    play.textContent = '▶'
    play.setAttribute('aria-pressed', 'false')
  }
  let playTimer = 0
  const tick = (ts: number) => {
    const dt = lastTs ? Math.min(0.2, (ts - lastTs) / 1000) : 0
    lastTs = ts
    simT += dt * +speedSel.value
    const endSeg = Math.min(n, layerEnd(layerHi))
    const k = segAtTime(simT) + 1
    if (k >= endSeg || simT >= total) {
      setUpto(endSeg)
      stopPlay()
      return
    }
    setUpto(k)
    playing = requestAnimationFrame(tick)
    // hidden windows get no animation frames
    clearTimeout(playTimer)
    playTimer = window.setTimeout(() => {
      if (playing) tick(performance.now())
    }, 250)
  }
  play.addEventListener('click', () => {
    if (playing) {
      stopPlay()
      return
    }
    const startSeg = layerStart(layerLo)
    if (upto >= Math.min(n, layerEnd(layerHi)) || upto < startSeg) setUpto(startSeg)
    simT = upto > 0 ? p.time[upto - 1] : 0
    lastTs = 0
    play.textContent = '⏸'
    play.setAttribute('aria-pressed', 'true')
    playing = requestAnimationFrame(tick)
  })
  disposers.push(stopPlay)
  scrubLabel.textContent = `${formatDuration(total)} / ${formatDuration(total)}`

  // ---------------------------------------------------------------------------------------- current segment, HUD
  function setCurrent(i: number, follow: boolean): void {
    if (i < 0 || i >= n) return
    const o = i * 6
    const hp = headGeo.getAttribute('position') as THREE.BufferAttribute
    hp.setXYZ(0, p.pos[o + 3], p.pos[o + 4], p.pos[o + 5])
    hp.needsUpdate = true
    const cp = curGeo.getAttribute('position') as THREE.BufferAttribute
    cp.setXYZ(0, p.pos[o], p.pos[o + 1], p.pos[o + 2])
    cp.setXYZ(1, p.pos[o + 3], p.pos[o + 4], p.pos[o + 5])
    cp.needsUpdate = true
    headGeo.computeBoundingSphere()
    curGeo.computeBoundingSphere()
    head.visible = true
    cur.visible = true
    ;(head.material as THREE.PointsMaterial).color.set(isDark(bgColor()) ? 0xffffff : 0x111111)
    setHud(i)
    highlightLine(p.line[i], follow)
    document.body.dataset.gcCurrent = String(i)
    document.body.dataset.gcLine = String(p.line[i] + 1)
    requestDraw()
  }
  function setHud(i: number): void {
    if (i < 0) {
      hud.textContent = ''
      return
    }
    const o = i * 6
    const feat = printer ? PRINT_FEATURES[p.feature[i]] : CNC_FEATURES[p.feature[i]]
    const featKo = printer ? PRINT_FEATURES_KO[feat] : CNC_FEATURES_KO[feat]
    const lines = [
      `${tr('줄', 'Line')} ${(p.line[i] + 1).toLocaleString()} · ${p.kind[i] === K_WORK ? tr(featKo ?? feat, feat) : printer ? tr('이동', 'Travel') : tr('급속', 'Rapid')}`,
      `X ${fmt(p.pos[o + 3], 3)}  Y ${fmt(p.pos[o + 4], 3)}  Z ${fmt(p.pos[o + 5], 3)}`,
      `F ${fmt(p.feed[i], 0)} mm/min${printer ? ` · ${tr('레이어', 'layer')} ${p.layer[i] + 1}` : ''}${p.tools[p.tool[i]] ? ` · ${printer ? 'T' + p.tools[p.tool[i]].id : 'T' + p.tools[p.tool[i]].id}` : ''}`,
      `⏱ ${formatDuration(p.time[i])}`
    ]
    hud.textContent = lines.join('\n')
  }

  // code listing (virtual)
  const ROW = 18
  const MAXH = 8_000_000
  let codeBox: HTMLElement | null = null
  let codeRows: HTMLElement | null = null
  let codeSpacer: HTMLElement | null = null
  let curLine = -1

  // ---------------------------------------------------------------------------------------- side panel
  const tabs = h('div', 'gc-tabs')
  tabs.setAttribute('role', 'tablist')
  side.append(tabs)
  const panes = new Map<string, HTMLElement>()
  let activeTab = ''
  const addTab = (id: string, label: string, build: (pane: HTMLElement) => void) => {
    const b = h('button', undefined, label)
    b.type = 'button'
    b.setAttribute('role', 'tab')
    b.dataset.tab = id
    const pane = h('div', `gc-pane gc-pane-${id}`)
    pane.hidden = true
    let built = false
    panes.set(id, pane)
    side.append(pane)
    tabs.append(b)
    b.addEventListener('click', () => select())
    const select = () => {
      activeTab = id
      for (const [k, el] of panes) el.hidden = k !== id
      for (const x of tabs.querySelectorAll('button')) x.setAttribute('aria-selected', String((x as HTMLElement).dataset.tab === id))
      if (!built) {
        built = true
        build(pane)
      }
      if (id === 'code') renderCode()
    }
    return select
  }
  const codeTab = addTab('code', tr('코드', 'Code'), (pane) => buildCode(pane))
  addTab('info', tr('정보', 'Info'), (pane) => buildInfo(pane))
  addTab('tools', printer ? tr('익스트루더', 'Extruders') : tr('공구', 'Tools'), (pane) => buildTools(pane))
  if (data.meta.settings.length || data.meta.header.length) addTab('settings', tr('설정', 'Settings'), (pane) => buildSettings(pane))
  if (data.meta.thumbnails.length || data.pictures?.length) addTab('thumbs', tr('미리보기 그림', 'Thumbnails'), (pane) => buildThumbs(pane))
  if (p.warnings.length || p.markers.length || data.messages?.length) addTab('warn', `⚠ ${tr('경고', 'Warnings')} ${p.warnings.length}`, (pane) => buildWarnings(pane))

  // code listing (virtual): state declared above
  function buildCode(pane: HTMLElement): void {
    const box = h('div', 'gc-code')
    box.tabIndex = 0
    const spacer = h('div')
    const rows = h('div', 'gc-code-rows')
    box.append(spacer, rows)
    pane.append(box)
    codeBox = pane
    codeRows = rows
    codeSpacer = spacer
    spacer.style.height = `${Math.min(MAXH, data.listing.count * ROW)}px`
    pane.addEventListener('scroll', () => renderCode(), { passive: true })
    rows.addEventListener('click', (e) => {
      const row = (e.target as HTMLElement).closest('.gc-code-row') as HTMLElement | null
      if (!row) return
      const ln = Number(row.dataset.line)
      const seg = segOfLine(ln)
      curLine = ln
      if (seg >= 0) {
        stopPlay()
        setUpto(seg + 1, false)
        // show the layer that holds it
        const ly = p.layer[seg]
        if (printer && (ly < layerLo || ly > layerHi)) {
          layerLo = 0
          layerHi = Math.max(ly, layerHi)
          loR.value = String(layerLo)
          hiR.value = String(layerHi)
          showLayer()
          applyRange()
        }
      } else renderCode()
    })
  }
  const firstRow = () => {
    if (!codeBox) return 0
    const total = data.listing.count
    const visible = Math.ceil(codeBox.clientHeight / ROW) + 1
    const maxScroll = Math.max(1, (codeSpacer?.offsetHeight ?? 0) - codeBox.clientHeight)
    if (total * ROW <= MAXH) return Math.floor(codeBox.scrollTop / ROW)
    return Math.round((codeBox.scrollTop / maxScroll) * Math.max(0, total - visible))
  }
  function renderCode(): void {
    if (!codeBox || !codeRows || codeBox.hidden || activeTab !== 'code') return
    const total = data.listing.count
    const first = firstRow()
    const visible = Math.ceil((codeBox.clientHeight || 400) / ROW) + 2
    codeRows.style.top = total * ROW <= MAXH ? `${first * ROW}px` : `${codeBox.scrollTop}px`
    const frag = document.createDocumentFragment()
    const digits = String(total).length
    for (let i = first; i < Math.min(total, first + visible); i++) {
      const row = h('div', 'gc-code-row' + (i === curLine ? ' gc-cur' : ''))
      row.dataset.line = String(i)
      const ln = h('span', 'gc-ln', String(i + 1).padStart(digits, ' '))
      row.append(ln)
      const text = data.listing.line(i)
      if (text === null) row.append(h('span', 'gc-t-n', tr('… (큰 파일: 이 줄은 메모리에 두지 않았습니다)', '… (large file: this line was not kept in memory)')))
      else row.append(highlight(text.length > 400 ? text.slice(0, 400) + '…' : text, p.dialect))
      frag.append(row)
    }
    codeRows.replaceChildren(frag)
  }
  function highlightLine(line: number, follow: boolean): void {
    curLine = line
    if (!codeBox || activeTab !== 'code') return
    if (!follow) {
      renderCode()
      return
    }
    {
      const total = data.listing.count
      const visible = Math.floor(codeBox.clientHeight / ROW)
      const first = firstRow()
      if (line < first || line >= first + visible - 1) {
        const target = Math.max(0, line - Math.floor(visible / 3))
        if (total * ROW <= MAXH) codeBox.scrollTop = target * ROW
        else codeBox.scrollTop = (target / Math.max(1, total - visible)) * Math.max(1, (codeSpacer?.offsetHeight ?? 0) - codeBox.clientHeight)
      }
    }
    renderCode()
  }
  let lineIndex: Int32Array | null = null
  function segOfLine(line: number): number {
    if (!lineIndex) {
      lineIndex = new Int32Array(Math.max(1, data.listing.count)).fill(-1)
      for (let i = n - 1; i >= 0; i--) {
        const l = p.line[i]
        if (l < lineIndex.length) lineIndex[l] = i
      }
    }
    if (line < 0 || line >= lineIndex.length) return -1
    if (lineIndex[line] >= 0) return lineIndex[line]
    // a line without motion: the next segment after it
    for (let l = line + 1; l < Math.min(lineIndex.length, line + 2000); l++) if (lineIndex[l] >= 0) return lineIndex[l]
    return -1
  }

  function table(rows: [string, string][], cls = ''): HTMLTableElement {
    const t = h('table', cls)
    for (const [k, v] of rows) {
      const tr_ = h('tr')
      tr_.append(h('th', undefined, k), h('td', undefined, v))
      t.append(tr_)
    }
    return t
  }

  function buildInfo(pane: HTMLElement): void {
    const s = p.stats
    const dims = (b: typeof s.workBox) => (b ? `${fmt(b[3] - b[0])} × ${fmt(b[4] - b[1])} × ${fmt(b[5] - b[2])} mm` : '—')
    const range = (b: typeof s.workBox) => (b ? `X ${fmt(b[0])}…${fmt(b[3])} · Y ${fmt(b[1])}…${fmt(b[4])} · Z ${fmt(b[2])}…${fmt(b[5])}` : '—')
    const rows: [string, string][] = [[tr('형식', 'Format'), data.label]]
    if (data.meta.generator) rows.push([tr('만든 프로그램', 'Generated by'), data.meta.generator])
    if (data.programName) rows.push([tr('프로그램', 'Program'), data.programName])
    if (data.meta.flavor) rows.push([tr('펌웨어 형식', 'Flavor'), data.meta.flavor])
    rows.push([tr('줄', 'Lines'), `${data.listing.count.toLocaleString()}${p.linesRun > data.listing.count ? tr(` (실행한 블록 ${p.linesRun.toLocaleString()})`, ` (${p.linesRun.toLocaleString()} blocks executed)`) : ''}`])
    rows.push([tr('선분', 'Segments'), `${n.toLocaleString()}${p.decimated ? tr(' (큰 파일: 이어지는 짧은 선분을 합침)', ' (large file: short continuing segments merged)') : ''}`])
    if (data.parseMs !== undefined) rows.push([tr('읽은 시간', 'Parse time'), `${fmt(data.parseMs / 1000, 2)} s`])
    if (printer) {
      rows.push([tr('레이어', 'Layers'), `${p.layers.length.toLocaleString()}${data.meta.layerCount ? tr(` (파일: ${data.meta.layerCount})`, ` (file: ${data.meta.layerCount})`) : ''}`])
      const hs = p.layers.slice(1, 50).map((l) => l.height).filter((x) => x > 0)
      if (p.layers.length) rows.push([tr('레이어 높이', 'Layer height'), `${fmt(p.layers[0].height, 3)} ${tr('(첫 레이어)', '(first)')}${hs.length ? ` · ${fmt(median(hs), 3)}` : ''} mm`])
      rows.push([tr('출력 크기', 'Print size'), dims(s.workBox)])
      rows.push([tr('출력 범위', 'Print extents'), range(s.workBox)])
      if (data.meta.estimatedTime !== null) rows.push([tr('예상 시간 (슬라이서)', 'Estimated time (slicer)'), formatDuration(data.meta.estimatedTime)])
      rows.push([tr('계산한 시간 (이송 속도, 가속 무시)', 'Computed time (feed rates, no acceleration)'), formatDuration(s.time)])
      const fil = data.meta.filamentMm?.reduce((a, b) => a + b, 0)
      rows.push([tr('필라멘트 길이', 'Filament length'), `${fmt(s.filament / 1000, 2)} m${fil ? tr(` (파일: ${fmt(fil / 1000, 2)} m)`, ` (file: ${fmt(fil / 1000, 2)} m)`) : ''}`])
      const dens = Number(new Map(data.meta.settings).get('filament_density')?.split(/[;,]/)[0]) || 1.24
      const grams = (s.filament * Math.PI * (data.meta.filamentDiameter / 2) ** 2 * dens) / 1000
      const fg = data.meta.filamentG?.reduce((a, b) => a + b, 0)
      rows.push([tr('필라멘트 무게', 'Filament weight'), `${fmt(grams, 1)} g ${tr(`(밀도 ${dens} g/cm³ 가정)`, `(density ${dens} g/cm³)`)}${fg ? tr(` · 파일: ${fmt(fg, 1)} g`, ` · file: ${fmt(fg, 1)} g`) : ''}`])
      rows.push([tr('압출 경로', 'Extrusion path'), `${fmt(s.workLength / 1000, 2)} m`])
      rows.push([tr('이동 거리', 'Travel distance'), `${fmt(s.moveLength / 1000, 2)} m`])
      rows.push([tr('리트랙션', 'Retractions'), s.retractions.toLocaleString()])
      if (p.tools.length > 1 || s.toolChanges) rows.push([tr('툴 교체', 'Tool changes'), s.toolChanges.toLocaleString()])
    } else {
      rows.push([tr('방언', 'Dialect'), dialectName(p.dialect, tr) + (p.lathe ? tr(' · 선반 (X = 지름, XZ 평면)', ' · lathe (X = diameter, XZ plane)') : '')])
      rows.push([tr('단위', 'Units'), s.units === 'inch' ? tr('인치 (mm로 바꿔 표시)', 'inch (shown in mm)') : s.units === 'mixed' ? tr('인치와 mm 혼합', 'inch and mm mixed') : 'mm'])
      rows.push([tr('가공 범위 (절삭 이동)', 'Machining extents (cutting)'), range(s.workBox)])
      rows.push([tr('가공 크기', 'Machining size'), dims(s.workBox)])
      rows.push([tr('전체 범위 (급속 포함)', 'All moves extents'), range(s.allBox)])
      if (s.workOffsets.length) rows.push([tr('공작물 좌표계', 'Work offsets'), s.workOffsets.join(' ')])
      if (s.planes.length) rows.push([tr('평면', 'Planes'), s.planes.join(' ')])
      rows.push([tr('절삭 거리', 'Cutting distance'), `${fmt(s.workLength, 1)} mm`])
      rows.push([tr('급속 이송 거리', 'Rapid distance'), `${fmt(s.moveLength, 1)} mm`])
      rows.push([tr('예상 사이클 시간', 'Estimated cycle time'), `${formatDuration(s.time)} ${tr(`(급속 ${s.rapidRate.toLocaleString()} mm/min 가정, 가감속·공구 교환 시간 제외)`, `(rapid rate assumed ${s.rapidRate.toLocaleString()} mm/min; no acceleration or tool-change time)`)}`])
      if (s.feedRange[1]) rows.push([tr('이송 속도', 'Feed rates'), `${fmt(s.feedRange[0], 0)} – ${fmt(s.feedRange[1], 0)} mm/min`])
      if (s.spindleRange[1]) rows.push([tr('주축 회전수', 'Spindle speeds'), `${fmt(s.spindleRange[0], 0)} – ${fmt(s.spindleRange[1], 0)}`])
      if (s.arcs) rows.push([tr('원호', 'Arcs'), s.arcs.toLocaleString()])
      if (s.cycles) rows.push([tr('고정 사이클', 'Canned cycles'), s.cycles.toLocaleString()])
      if (s.dwell) rows.push([tr('드웰', 'Dwell'), `${fmt(s.dwell, 1)} s`])
      if (s.toolChanges) rows.push([tr('공구 교환', 'Tool changes'), s.toolChanges.toLocaleString()])
    }
    for (const r of data.extra ?? []) rows.push(r)
    pane.append(table(rows))
    if (data.meta.header.length) {
      pane.append(h('h3', undefined, tr('파일 머리말', 'File header')))
      pane.append(table(data.meta.header.slice(0, 80)))
    }
  }

  function buildTools(pane: HTMLElement): void {
    const t = h('table')
    const head_ = h('tr')
    const cols = printer ? [tr('익스트루더', 'Extruder'), tr('필라멘트', 'Filament'), tr('압출 경로', 'Path'), tr('필라멘트', 'Filament used')] : [tr('공구', 'Tool'), tr('이름', 'Name'), tr('절삭 거리', 'Cut length'), tr('이송 / 회전', 'Feed / speed')]
    for (const c of cols) head_.append(h('th', undefined, c))
    t.append(head_)
    p.tools.forEach((tool, k) => {
      const row = h('tr', 'gc-row-click')
      const c0 = h('td')
      c0.append(sw(tool.color || TOOL_COLORS[k % TOOL_COLORS.length]), document.createTextNode(printer ? `T${tool.id}` : tool.id < 0 ? tr('(공구 없음)', '(no tool)') : `T${tool.id}`))
      const name = printer ? [data.meta.filamentTypes[tool.id], tool.color].filter(Boolean).join(' · ') : tool.name
      const c3 = printer ? `${fmt(tool.filament / 1000, 2)} m` : `${tool.feed[1] ? `F ${fmt(tool.feed[0], 0)}–${fmt(tool.feed[1], 0)}` : ''}${tool.spindle[1] ? ` · S ${fmt(tool.spindle[0], 0)}–${fmt(tool.spindle[1], 0)}` : ''}`
      row.append(c0, h('td', undefined, name || '—'), h('td', undefined, `${fmt(tool.workLength / (printer ? 1000 : 1), printer ? 2 : 1)} ${printer ? 'm' : 'mm'}`), h('td', undefined, c3))
      row.title = tr(`줄 ${tool.line + 1}에서 처음 선택 · 눌러서 이 공구만 보기`, `First selected on line ${tool.line + 1} · click to show only this tool`)
      row.addEventListener('click', () => {
        // show only this tool: colour by tool, dim the others
        mode = 'tool'
        modeSel.value = 'tool'
        hiddenCats.clear()
        p.tools.forEach((_, j) => j !== k && hiddenCats.add(j))
        recolor()
        const seg = segOfLine(tool.line)
        if (seg >= 0) highlightLine(p.line[seg], true)
      })
      t.append(row)
    })
    pane.append(t)
    if (!p.tools.length) pane.append(h('div', 'gc-pad', tr('공구 정보가 없습니다.', 'No tools in this program.')))
    pane.append(h('div', 'gc-pad gc-num', tr('행을 누르면 그 공구의 경로만 강조합니다. 범례 항목을 눌러도 흐리게 할 수 있습니다.', 'Click a row to highlight that tool\'s path; legend items dim or show categories too.')))
  }

  function buildSettings(pane: HTMLElement): void {
    const sum = summarize(data.meta.settings, tr)
    if (sum.length) {
      pane.append(h('h3', undefined, tr('출력 설정 요약', 'Print settings summary')))
      pane.append(table(sum))
    }
    if (data.meta.settings.length) {
      pane.append(h('h3', undefined, tr(`모든 설정 (${data.meta.settings.length})`, `All settings (${data.meta.settings.length})`)))
      const filter = h('input', 'gc-filter')
      filter.type = 'search'
      filter.placeholder = tr('설정 찾기…', 'Filter settings…')
      const holder = h('div')
      const fill = () => {
        const q = filter.value.trim().toLowerCase()
        const rows = data.meta.settings.filter(([k, v]) => !q || k.toLowerCase().includes(q) || v.toLowerCase().includes(q)).slice(0, 1500)
        holder.replaceChildren(table(rows.map(([k, v]) => [k, v.length > 300 ? v.slice(0, 297) + '…' : v])))
      }
      filter.addEventListener('input', fill)
      fill()
      pane.append(filter, holder)
    }
  }

  function buildThumbs(pane: HTMLElement): void {
    const box = h('div', 'gc-thumbs')
    for (const pic of data.pictures ?? []) {
      const fig = h('figure')
      const img = h('img')
      img.src = pic.url
      img.alt = pic.title
      fig.append(img, h('figcaption', undefined, pic.title))
      box.append(fig)
    }
    for (const t of data.meta.thumbnails) box.append(thumbFigure(t, signal))
    pane.append(box)
  }

  function buildWarnings(pane: HTMLElement): void {
    if (p.warnings.length) {
      pane.append(h('h3', undefined, tr('그리지 못했거나 근사한 것', 'Not drawn or approximated')))
      const t = h('table')
      for (const w of p.warnings) {
        const row = h('tr', 'gc-row-click')
        row.append(h('th', undefined, `${tr('줄', 'Line')} ${w.line + 1}`), h('td', undefined, `${tr(w.ko, w.text)}${w.count > 1 ? ` (×${w.count})` : ''}`))
        row.addEventListener('click', () => {
          codeTab()
          highlightLine(w.line, true)
        })
        t.append(row)
      }
      pane.append(t)
    }
    if (p.markers.length) {
      pane.append(h('h3', undefined, tr(`표시점 ${p.markers.length}`, `${p.markers.length} markers`)))
      const t = h('table')
      for (const m of p.markers.slice(0, 500)) {
        const row = h('tr', 'gc-row-click')
        row.append(h('th', undefined, `${tr('줄', 'Line')} ${m.line + 1}`), h('td', undefined, `${m.label} @ ${fmt(m.x)}, ${fmt(m.y)}, ${fmt(m.z)}`))
        row.addEventListener('click', () => {
          codeTab()
          highlightLine(m.line, true)
        })
        t.append(row)
      }
      pane.append(t)
    }
    if (data.messages?.length) {
      pane.append(h('h3', undefined, tr('프로그램 메시지', 'Program messages')))
      pane.append(table(data.messages.slice(0, 300).map((m) => [`${tr('줄', 'Line')} ${m.line + 1}`, m.text])))
    }
  }

  // ---------------------------------------------------------------------------------------- picking
  const pick = (clientX: number, clientY: number): number => {
    const r = canvas.getBoundingClientRect()
    const mx = clientX - r.left
    const my = clientY - r.top
    camera.updateMatrixWorld()
    const m = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).elements
    const W = r.width / 2
    const H = r.height / 2
    const lo = layerStart(layerLo)
    const hi = Math.min(layerEnd(layerHi), upto)
    let best = -1
    let bestD = 64 // 8 px squared
    const stride = hi - lo > 3_000_000 ? 2 : 1
    for (let i = lo; i < hi; i += stride) {
      if (!showMoves && p.kind[i] !== K_WORK) continue
      const o = i * 6
      const x0 = p.pos[o], y0 = p.pos[o + 1], z0 = p.pos[o + 2], x1 = p.pos[o + 3], y1 = p.pos[o + 4], z1 = p.pos[o + 5]
      const w0 = m[3] * x0 + m[7] * y0 + m[11] * z0 + m[15]
      const w1 = m[3] * x1 + m[7] * y1 + m[11] * z1 + m[15]
      if (w0 <= 0 || w1 <= 0) continue
      const sx0 = ((m[0] * x0 + m[4] * y0 + m[8] * z0 + m[12]) / w0 + 1) * W
      const sy0 = (1 - (m[1] * x0 + m[5] * y0 + m[9] * z0 + m[13]) / w0) * H
      const sx1 = ((m[0] * x1 + m[4] * y1 + m[8] * z1 + m[12]) / w1 + 1) * W
      const sy1 = (1 - (m[1] * x1 + m[5] * y1 + m[9] * z1 + m[13]) / w1) * H
      const dx = sx1 - sx0
      const dy = sy1 - sy0
      const l2 = dx * dx + dy * dy
      let t = l2 > 0 ? ((mx - sx0) * dx + (my - sy0) * dy) / l2 : 0
      t = t < 0 ? 0 : t > 1 ? 1 : t
      const ex = sx0 + dx * t - mx
      const ey = sy0 + dy * t - my
      const d = ex * ex + ey * ey
      // later segments (drawn on top, higher layers) win ties
      if (d <= bestD) {
        bestD = d
        best = i
      }
    }
    return best
  }
  let downAt: { x: number; y: number } | null = null
  canvas.addEventListener('pointerdown', (e) => (downAt = { x: e.clientX, y: e.clientY }), { signal })
  canvas.addEventListener(
    'pointerup',
    (e) => {
      if (!downAt || Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) > 4) return
      downAt = null
      const i = pick(e.clientX, e.clientY)
      if (i < 0) return
      stopPlay()
      if (wrap.classList.contains('gc-noside') && !ctx.compact) {
        wrap.classList.remove('gc-noside')
        sideBtn.setAttribute('aria-pressed', 'true')
      }
      codeTab()
      curSeg = i
      setCurrent(i, true)
    },
    { signal }
  )
  canvas.addEventListener(
    'keydown',
    (e) => {
      if (e.key === 'f' || e.key === 'F') {
        fit()
        draw()
      } else if (e.key === ' ') {
        e.preventDefault()
        play.click()
      } else if ((e.key === 'PageUp' || e.key === 'PageDown') && p.layers.length > 1) {
        e.preventDefault()
        layerHi = Math.max(layerLo, Math.min(p.layers.length - 1, layerHi + (e.key === 'PageUp' ? 1 : -1)))
        hiR.value = String(layerHi)
        showLayer()
        resetUpto()
      } else return
    },
    { signal }
  )
  canvas.addEventListener('webglcontextlost', (e) => e.preventDefault(), { signal })

  ctx.onTheme(() => {
    scene.background = bgColor()
    buildHelpers()
    recolor()
    draw()
  })

  // first frame (the code tab opens once everything it uses is initialised)
  codeTab()
  scene.background = bgColor()
  buildHelpers()
  recolor()
  applyRange()
  resize()
  fit()
  draw()
  ;(wrap as HTMLElement & { __gc?: unknown }).dataset.segments = String(n)
  document.body.dataset.gcSegments = String(n)
  document.body.dataset.gcDialect = p.dialect
  document.body.dataset.gcLayers = String(p.layers.length)
  document.body.dataset.gcTools = String(p.tools.length)

  let disposed = false
  return () => {
    if (disposed) return
    disposed = true
    for (const k of Object.keys(document.body.dataset)) if (k.startsWith('gc')) delete document.body.dataset[k]
    for (const d of disposers.reverse()) {
      try {
        d()
      } catch {
        // keep releasing
      }
    }
  }
}

function srgbToLinearByte(c: number): number {
  // palette values are sRGB; three renders vertex colours as linear and converts to sRGB on output
  const lin = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)
  return Math.max(0, Math.min(255, lin * 255))
}

function median(a: number[]): number {
  const s = [...a].sort((x, y) => x - y)
  return s[Math.floor(s.length / 2)]
}

export function dialectName(d: Toolpath['dialect'], tr: (ko: string, en: string) => string): string {
  switch (d) {
    case 'printer':
      return tr('3D 프린터 G 코드', '3D-printer G-code')
    case 'fanuc':
      return tr('ISO / Fanuc 방식', 'ISO / Fanuc-style')
    case 'linuxcnc':
      return 'LinuxCNC RS274NGC'
    case 'sinumerik':
      return 'Siemens Sinumerik'
    case 'heidenhain':
      return tr('Heidenhain 대화형', 'Heidenhain conversational')
    default:
      return tr('일반 G 코드', 'Generic G-code')
  }
}

/** A thumbnail as an image (PNG/JPG) or a canvas (QOI, decoded here). */
function thumbFigure(t: Thumb, signal: AbortSignal): HTMLElement {
  const fig = h('figure')
  const cap = `${t.width}×${t.height} ${t.format.toUpperCase()}`
  if (t.format === 'qoi') {
    const c = h('canvas')
    void import('./qoi.ts')
      .then(({ decodeQoi }) => {
        const img = decodeQoi(t.data)
        c.width = img.width
        c.height = img.height
        const g = c.getContext('2d')
        g?.putImageData(new ImageData(new Uint8ClampedArray(img.rgba), img.width, img.height), 0, 0)
      })
      .catch(() => fig.append(h('div', undefined, '(QOI ✗)')))
    fig.append(c)
  } else {
    const img = h('img')
    const url = URL.createObjectURL(new Blob([t.data as BlobPart], { type: t.format === 'jpg' ? 'image/jpeg' : 'image/png' }))
    signal.addEventListener('abort', () => URL.revokeObjectURL(url), { once: true })
    img.src = url
    img.alt = cap
    fig.append(img)
  }
  fig.append(h('figcaption', undefined, cap))
  return fig
}

/** Syntax colours for one line of G-code. */
export function highlight(text: string, dialect: Toolpath['dialect']): DocumentFragment {
  const frag = document.createDocumentFragment()
  const re =
    dialect === 'sinumerik'
      ? /(;.*$)|("[^"]*"?)|\b(IF|ELSE|ENDIF|WHILE|ENDWHILE|FOR|TO|ENDFOR|LOOP|ENDLOOP|REPEAT|UNTIL|GOTOF|GOTOB|GOTO|DEF|PROC|MSG|MCALL|TRANS|ATRANS|ROT|AROT|CYCLE\d+|POCKET\d|SLOT\d|HOLES\d|REAL|INT|BOOL|STRING|RET)\b|\b(R\d+)\b|\b(N\d+)\b|\b(G\d+)\b|\b(M\d+)\b|\b(T\d*|D\d+)\b|\b([XYZUVWABC])(?==|[-+.\d])|\b(CR|AR|I1|J1|K1|[IJK])(?==|[-+.\d])|\b([FS])(?==|[-+.\d])/gi
      : /(;.*$|\([^)]*\)?)|(#<[^>]*>|#\d+|#\[)|\b(o<[^>]*>|O\d+|o\d+|IF|GOTO|WHILE|DO\d|END\d|THEN|sub|endsub|call|while|endwhile|if|else|elseif|endif|repeat|endrepeat|return|do|break|continue)\b|()|\b(N\d+)\b|\b(G\d+(?:\.\d)?)|\b(M\d+)|\b(T\d+)|([XYZUVWABC])(?=[-+.\d#\[])|([IJKRPQ])(?=[-+.\d#\[])|([FSE])(?=[-+.\d#\[])/gi
  let last = 0
  for (const m of text.matchAll(re)) {
    const i = m.index ?? 0
    if (i > last) frag.append(document.createTextNode(text.slice(last, i)))
    const cls = m[1] ? 'c' : m[2] ? (dialect === 'sinumerik' ? 's' : 'p') : m[3] ? 'k' : m[4] ? 'p' : m[5] ? 'n' : m[6] ? 'g' : m[7] ? 'm' : m[8] ? 't' : m[9] ? 'a' : m[10] ? 'i' : 'f'
    const span = document.createElement('span')
    span.className = `gc-t-${cls}`
    span.textContent = m[0]
    frag.append(span)
    last = i + m[0].length
    if (m[0].length === 0) break
  }
  if (last < text.length) frag.append(document.createTextNode(text.slice(last)))
  return frag
}
