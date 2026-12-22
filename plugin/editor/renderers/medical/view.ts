/** The medical volume viewer: three orthogonal planes (axial, coronal, sagittal) with a linked crosshair, one
 *  plane alone, or 2×2 with a 3D view (slice planes in three.js, or a rotating MIP). Slices change with the
 *  wheel, the sliders and the keyboard; window/level by right-drag (or the ◐ tool) and presets; colour maps;
 *  zoom and pan; a hover readout of the voxel value and its patient coordinates; distance measurement; a frame
 *  (time) slider; an info panel with dimensions, spacing, orientation, histogram and the searchable header. */
import { createZoom, h } from '../../core/ui.ts'
import type { PreviewContext } from '../../core/types.ts'
import { LABELS, orientationOf, pixelToVoxel, planeGeometry, PLANES, sliceSteps, voxelToPixel, type Orientation, type PlaneGeometry, type PlaneName } from './geometry.ts'
import { colormapLut, COLORMAPS, histogram, percentile, renderSlice, type ColormapName, type Mapping } from './kernels.ts'
import { applyAffine, fmtNum, minMax, type MetaRow, type Volume, type VoxelArray, type WindowPreset } from './volume.ts'

type Tr = PreviewContext['tr']
export type Layout = 'tri' | 'quad' | PlaneName
type Tool = 'cursor' | 'wl' | 'pan' | 'measure'

const CSS = `
.med-view { position: absolute; inset: 0; display: flex; flex-direction: column; background: #000; color: #ddd; }
.med-main { flex: 1 1 auto; display: flex; min-height: 0; position: relative; }
.med-stage { flex: 1 1 auto; display: grid; gap: 2px; min-width: 0; min-height: 0; background: var(--orca-border, #333); }
.med-stage.tri { grid-template-columns: repeat(3, 1fr); }
.med-stage.quad { grid-template-columns: 1fr 1fr; grid-template-rows: 1fr 1fr; }
.med-stage.one { grid-template-columns: 1fr; }
.med-pane { position: relative; background: #000; min-width: 0; min-height: 0; overflow: hidden; touch-action: none; outline: none; }
.med-pane.active { box-shadow: inset 0 0 0 1px #4a7bd8; }
.med-pane canvas.med-cv { position: absolute; inset: 0; width: 100%; height: 100%; display: block; cursor: crosshair; }
.med-view[data-tool="wl"] canvas.med-cv { cursor: ns-resize; }
.med-view[data-tool="pan"] canvas.med-cv { cursor: grab; }
.med-pane[hidden] { display: none; }
.med-or { position: absolute; font: 600 13px/1 system-ui, sans-serif; color: #f2c94c; text-shadow: 0 0 3px #000, 0 0 2px #000; pointer-events: none; }
.med-or.l { left: 6px; top: 50%; transform: translateY(-50%); }
.med-or.r { right: 6px; top: 50%; transform: translateY(-50%); }
.med-or.t { top: 6px; left: 50%; transform: translateX(-50%); }
.med-or.b { bottom: 30px; left: 50%; transform: translateX(-50%); }
.med-title { position: absolute; left: 6px; top: 4px; font: 12px/1.3 system-ui, sans-serif; color: #eee; text-shadow: 0 0 3px #000; pointer-events: none; }
.med-title b { font-weight: 600; }
.med-corner { position: absolute; right: 6px; top: 4px; font: 11px/1.3 system-ui, sans-serif; color: #bbb; text-shadow: 0 0 3px #000; pointer-events: none; text-align: right; }
.med-slider { position: absolute; left: 8px; right: 8px; bottom: 4px; margin: 0; height: 20px; accent-color: #4a7bd8; }
.med-bar { flex: none; display: flex; flex-wrap: wrap; align-items: center; gap: 4px 12px; padding: 4px 8px; min-height: 28px; box-sizing: border-box;
  background: var(--orca-card, #141414); color: var(--orca-card-foreground, #ddd); border-top: 1px solid var(--orca-border, #333); font: 12px/1.4 system-ui, sans-serif; }
.med-readout { font-variant-numeric: tabular-nums; flex: 1 1 280px; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.med-frames { display: flex; align-items: center; gap: 6px; flex: 1 1 260px; }
.med-frames input { flex: 1 1 auto; accent-color: #4a7bd8; }
.med-frames button { font: inherit; min-width: 28px; min-height: 22px; border-radius: 4px; border: 1px solid var(--orca-input, #444); background: var(--orca-secondary, #262626); color: inherit; cursor: pointer; }
.med-side { flex: none; width: min(440px, 46%); overflow: auto; background: var(--orca-background, #0a0a0a); color: var(--orca-foreground, #eee);
  border-left: 1px solid var(--orca-border, #333); padding: 8px 10px; box-sizing: border-box; font: 12px/1.45 system-ui, sans-serif; }
.med-side[hidden] { display: none; }
.med-side h3 { font-size: 13px; margin: 10px 0 4px; }
.med-side table { border-collapse: collapse; width: 100%; }
.med-side td, .med-side th { border-bottom: 1px solid var(--orca-border, #333); padding: 2px 4px; text-align: left; vertical-align: top; word-break: break-word; }
.med-side th { color: var(--orca-muted-foreground, #999); font-weight: 600; position: sticky; top: 0; background: var(--orca-background, #0a0a0a); }
.med-side .k { color: var(--orca-muted-foreground, #999); white-space: nowrap; }
.med-side .mono, .med-tags td { font-family: ui-monospace, Consolas, monospace; font-size: 11px; }
.med-side input[type=search] { width: 100%; box-sizing: border-box; font: inherit; padding: 4px 6px; border-radius: 4px; border: 1px solid var(--orca-input, #444);
  background: var(--orca-background, #000); color: inherit; margin: 4px 0; }
.med-side .note { color: #f2c94c; margin: 4px 0; }
.med-side .close { float: right; font: inherit; border: 0; background: none; color: inherit; cursor: pointer; font-size: 16px; }
.med-tabs { display: flex; gap: 4px; margin-bottom: 6px; }
.med-tabs button { font: inherit; padding: 2px 10px; border-radius: 4px; border: 1px solid var(--orca-input, #444); background: var(--orca-secondary, #262626); color: inherit; cursor: pointer; }
.med-tabs button[aria-pressed="true"] { background: var(--orca-primary, #eee); color: var(--orca-primary-foreground, #111); }
.med-hist { width: 100%; height: 90px; display: block; background: #111; border-radius: 4px; }
.med-hint { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); color: #aaa; font: 12px system-ui, sans-serif; text-align: center; pointer-events: none; }
.med-3dmode { position: absolute; right: 6px; bottom: 6px; display: flex; gap: 4px; }
.med-3dmode button { font: 11px system-ui, sans-serif; padding: 2px 8px; border-radius: 4px; border: 1px solid #555; background: #222; color: #ddd; cursor: pointer; }
.med-3dmode button[aria-pressed="true"] { background: #4a7bd8; border-color: #4a7bd8; color: #fff; }
@media (max-width: 600px) {
  .med-side { position: absolute; inset: 0; width: auto; z-index: 5; border-left: 0; }
  .med-or { font-size: 12px; }
}
`

/** Standard CT windows (center/width, HU). */
export const CT_PRESETS: { ko: string; en: string; center: number; width: number }[] = [
  { ko: '뇌', en: 'Brain', center: 40, width: 80 },
  { ko: '연부조직(복부)', en: 'Abdomen', center: 40, width: 400 },
  { ko: '폐', en: 'Lung', center: -600, width: 1500 },
  { ko: '뼈', en: 'Bone', center: 400, width: 1800 },
  { ko: '종격동', en: 'Mediastinum', center: 50, width: 350 }
]

const PLANE_COLOR: Record<PlaneName, string> = { axial: '#f2c94c', coronal: '#6fcf97', sagittal: '#56ccf2' }

export interface ViewOptions {
  /** toolbar info text */
  summary: string
  /** extra controls are added by the caller before this (series picker, 📁) */
  initialLayout?: Layout
}

interface Pane {
  plane: PlaneName
  el: HTMLElement
  canvas: HTMLCanvasElement
  src: HTMLCanvasElement
  img: ImageData | null
  title: HTMLElement
  corner: HTMLElement
  slider: HTMLInputElement
  labels: HTMLElement[]
  g: PlaneGeometry
  zoom: number
  pan: [number, number]
  /** measurement in image pixels */
  measure: { a: [number, number]; b: [number, number] } | null
}

export interface MedHook {
  state(): Record<string, unknown>
  setSlice(plane: PlaneName, s: number): void
  setFrame(t: number): Promise<void>
  setWindow(center: number, width: number): void
  setColormap(c: ColormapName): void
  setLayout(l: Layout): void
  /** client coordinates of the centre of image pixel (x, y) in a plane's canvas */
  pixelPoint(plane: PlaneName, x: number, y: number): [number, number] | null
  /** canvas pixel colour at client coordinates */
  canvasHash(plane: PlaneName): number
  readout(): string
}

export async function showVolume(ctx: PreviewContext, vol: Volume, opts: ViewOptions): Promise<() => void> {
  const { tr, signal } = ctx
  const root = ctx.root
  root.style.overflow = 'hidden'
  const o: Orientation = orientationOf(vol.affine)
  const geos = Object.fromEntries(PLANES.map((p) => [p, planeGeometry(vol, o, p)])) as Record<PlaneName, PlaneGeometry>
  const flat = vol.dims[2] === 1 || vol.dims[0] === 1 || vol.dims[1] === 1
  // a single 2-D image: the plane that shows it whole
  const flatPlane: PlaneName = PLANES.find((p) => geos[p].slices === 1) ?? 'axial'
  let layout: Layout = opts.initialLayout ?? (flat ? flatPlane : ctx.compact ? 'axial' : 'tri')
  let tool: Tool = 'cursor'
  let colormap: ColormapName = vol.invert ? 'inverted' : 'grey'
  let smooth = false
  let frameIndex = 0
  let data: VoxelArray = await vol.frame(0)
  const cursor: [number, number, number] = [Math.floor(vol.dims[0] / 2), Math.floor(vol.dims[1] / 2), Math.floor(vol.dims[2] / 2)]
  let active: PlaneName = flat ? flatPlane : 'axial'

  // value range and histogram of the shown frame
  let range: [number, number] = [0, 1]
  let hist: Uint32Array = new Uint32Array(256)
  const computeStats = () => {
    const [a, b] = vol.components === 3 ? [0, 255] : minMax(data)
    const lo = a * vol.slope + vol.intercept
    const hi = b * vol.slope + vol.intercept
    range = lo <= hi ? [lo, hi] : [hi, lo]
    hist = histogram(data, vol.components, vol.slope, vol.intercept, range[0], range[1] > range[0] ? range[1] : range[0] + 1, 256)
  }
  computeStats()

  // window presets
  const presets: (WindowPreset & { id: string })[] = []
  vol.windows.forEach((w, i) => presets.push({ ...w, id: `file${i}` }))
  if (vol.modality === 'CT' || vol.unit === 'HU') CT_PRESETS.forEach((p, i) => presets.push({ name: tr(p.ko, p.en), center: p.center, width: p.width, id: `ct${i}` }))
  const autoWindow = (): WindowPreset => {
    if (vol.components === 3) return { name: '', center: 127.5, width: 255 }
    const lo = percentile(hist, range[0], range[1], 0.01)
    const hi = percentile(hist, range[0], range[1], 0.995)
    return hi > lo ? { name: '', center: (lo + hi) / 2, width: hi - lo } : { name: '', center: (range[0] + range[1]) / 2, width: Math.max(1, range[1] - range[0]) }
  }
  let win: { center: number; width: number } = presets[0] ? { center: presets[0].center, width: presets[0].width } : autoWindow()
  let presetId = presets[0]?.id ?? 'auto'

  // ---- DOM
  const view = h('div', 'med-view')
  view.dataset.tool = tool
  const style = h('style', undefined, CSS)
  const main = h('div', 'med-main')
  const stage = h('div', 'med-stage')
  const side = h('div', 'med-side')
  side.hidden = true
  main.append(stage, side)
  const bar = h('div', 'med-bar')
  const readout = h('div', 'med-readout')
  readout.setAttribute('aria-live', 'off')
  bar.append(readout)
  view.append(style, main, bar)
  root.replaceChildren(view)

  const panes = {} as Record<PlaneName, Pane>
  for (const plane of PLANES) {
    const el = h('div', 'med-pane')
    el.dataset.plane = plane
    el.tabIndex = 0
    const canvas = h('canvas', 'med-cv')
    canvas.setAttribute('aria-label', tr(`${planeKo(plane)} 단면`, `${planeEn(plane)} slice`))
    const title = h('div', 'med-title')
    const corner = h('div', 'med-corner')
    const slider = h('input', 'med-slider')
    slider.type = 'range'
    slider.min = '0'
    slider.max = String(geos[plane].slices - 1)
    slider.step = '1'
    slider.setAttribute('aria-label', tr(`${planeKo(plane)} 슬라이스`, `${planeEn(plane)} slice`))
    const labels = ['l', 'r', 't', 'b'].map((c, i) => {
      const lab = h('div', `med-or ${c}`, vol.oriented ? LABELS[plane][i] : '')
      return lab
    })
    el.append(canvas, title, corner, ...labels, slider)
    stage.append(el)
    const g = geos[plane]
    panes[plane] = { plane, el, canvas, src: document.createElement('canvas'), img: null, title, corner, slider, labels, g, zoom: 1, pan: [0, 0], measure: null }
    slider.addEventListener('input', () => {
      setVoxelAxis(g.as, sliceIndexOf(g, Number(slider.value)))
    })
  }
  const pane3d = h('div', 'med-pane')
  pane3d.dataset.plane = '3d'
  stage.append(pane3d)

  // ---- frame bar
  let frameInput: HTMLInputElement | null = null
  let frameLabel: HTMLElement | null = null
  let playTimer: ReturnType<typeof setInterval> | null = null
  if (vol.frames > 1) {
    const box = h('div', 'med-frames')
    const play = h('button', undefined, '▶')
    play.type = 'button'
    play.title = tr('재생/정지', 'Play/stop')
    frameInput = h('input')
    frameInput.type = 'range'
    frameInput.min = '0'
    frameInput.max = String(vol.frames - 1)
    frameInput.value = '0'
    frameInput.setAttribute('aria-label', vol.frameLabel || tr('프레임', 'Frame'))
    frameLabel = h('span')
    box.append(play, frameInput, frameLabel)
    bar.prepend(box)
    frameInput.addEventListener('input', () => void setFrame(Number(frameInput!.value)))
    play.addEventListener('click', () => {
      if (playTimer) {
        clearInterval(playTimer)
        playTimer = null
        play.textContent = '▶'
        return
      }
      play.textContent = '■'
      const ms = Math.max(40, Math.min(1000, (vol.frameStep ?? 0.2) * 1000))
      playTimer = setInterval(() => void setFrame((frameIndex + 1) % vol.frames), ms)
    })
  }
  const updateFrameLabel = () => {
    if (!frameLabel) return
    const t = vol.frameStep ? ` · ${fmtNum(frameIndex * vol.frameStep, 3)} s` : ''
    frameLabel.textContent = `${vol.frameLabel || tr('프레임', 'Frame')} ${frameIndex + 1}/${vol.frames}${t}`
  }
  updateFrameLabel()

  async function setFrame(t: number): Promise<void> {
    t = Math.max(0, Math.min(vol.frames - 1, t))
    if (t === frameIndex) return
    frameIndex = t
    if (frameInput) frameInput.value = String(t)
    updateFrameLabel()
    const d = await vol.frame(t)
    if (frameIndex !== t || signal.aborted) return
    data = d
    computeStats()
    mipCache = null
    if (presetId === 'auto') win = autoWindow()
    drawAll()
    updateInfo()
  }

  // ---- toolbar
  const tb = ctx.toolbar
  tb.separator()
  const layoutSel = tb.select(
    tr('배치', 'Layout'),
    [
      ...(flat ? [] : [{ value: 'tri', label: tr('세 단면', 'Three planes') }]),
      ...(flat ? [] : [{ value: 'quad', label: tr('2×2 (3D 포함)', '2×2 with 3D') }]),
      ...PLANES.filter((p) => !flat || p === flatPlane).map((p) => ({ value: p, label: tr(planeKo(p), planeEn(p)) }))
    ],
    (v) => setLayout(v as Layout)
  )
  layoutSel.dataset.medLayout = '1'
  const toolButtons: Record<string, HTMLButtonElement> = {}
  const toolSpec: [Tool, string, string, string][] = [
    ['cursor', '✛', '십자선 이동 (클릭·드래그)', 'Move the crosshair (click or drag)'],
    ['wl', '◐', '창 너비/중심 (드래그: 좌우 너비, 상하 중심 · 오른쪽 버튼은 항상)', 'Window/level (drag: left-right width, up-down level · right button always)'],
    ['pan', '✋', '이동 (가운데 버튼은 항상)', 'Pan (middle button always)'],
    ['measure', '📏', '거리 측정', 'Measure a distance']
  ]
  for (const [id, label, ko, en] of toolSpec) {
    const b = tb.button({ label, title: tr(ko, en), onClick: () => setTool(id) })
    b.dataset.medTool = id
    toolButtons[id] = b
  }
  const setTool = (t: Tool) => {
    tool = t
    view.dataset.tool = t
    for (const [id, b] of Object.entries(toolButtons)) b.setAttribute('aria-pressed', String(id === t))
  }
  setTool('cursor')
  let winSel: HTMLSelectElement | null = null
  if (vol.components === 1) {
    winSel = tb.select(tr('창 설정', 'Window preset'), [], (v) => applyPreset(v))
    winSel.dataset.medWindow = '1'
    fillPresets()
  }
  const cmapSel = tb.select(
    tr('색 지도', 'Colour map'),
    COLORMAPS.map((c) => ({ value: c, label: cmapName(c, tr) })),
    (v) => {
      colormap = v as ColormapName
      lut = colormapLut(colormap)
      drawAll()
    }
  )
  cmapSel.value = colormap
  cmapSel.dataset.medCmap = '1'
  // colour images keep their own colours: no colour map
  if (vol.components === 3) cmapSel.hidden = true
  const smoothBtn = tb.button({
    label: tr('보간', 'Smooth'),
    title: tr('선형 보간으로 표시 (끄면 화소 그대로)', 'Linear interpolation (off: nearest pixel)'),
    onClick: () => {
      smooth = !smooth
      smoothBtn.setAttribute('aria-pressed', String(smooth))
      drawAll()
    }
  })
  smoothBtn.setAttribute('aria-pressed', 'false')
  smoothBtn.classList.add('fp-hide-compact')
  tb.button({ label: '⟲', title: tr('보기 초기화 (R)', 'Reset the view (R)'), onClick: () => resetView() })
  const infoBtn = tb.button({
    label: tr('ⓘ 정보', 'ⓘ Info'),
    title: tr('크기, 간격, 방향, 히스토그램, 헤더 태그', 'Dimensions, spacing, orientation, histogram, header tags'),
    onClick: () => toggleInfo()
  })
  infoBtn.setAttribute('aria-pressed', 'false')
  infoBtn.dataset.medInfo = '1'
  // shared zoom of the 2-D panes
  const zoomCtl = createZoom(1, (s) => {
    for (const p of PLANES) panes[p].zoom = s
    drawAll()
  }, () => 1, { min: 0.25, max: 16 })
  tb.zoom(zoomCtl)
  tb.info(opts.summary)

  function fillPresets(): void {
    if (!winSel) return
    const opts2 = [
      ...presets.map((p) => ({ value: p.id, label: `${p.name} (${fmtNum(p.center)} / ${fmtNum(p.width)})` })),
      { value: 'auto', label: tr('자동 (1–99.5 %)', 'Auto (1–99.5 %)') },
      { value: 'full', label: tr('전체 범위', 'Full range') },
      { value: 'custom', label: tr('사용자 지정', 'Custom') }
    ]
    winSel.replaceChildren(
      ...opts2.map((x) => {
        const op = document.createElement('option')
        op.value = x.value
        op.textContent = x.label
        return op
      })
    )
    winSel.value = presetId
  }
  function applyPreset(id: string): void {
    presetId = id
    const p = presets.find((x) => x.id === id)
    if (p) win = { center: p.center, width: p.width }
    else if (id === 'auto') win = autoWindow()
    else if (id === 'full') win = { center: (range[0] + range[1]) / 2, width: Math.max(1e-6, range[1] - range[0]) }
    drawAll()
    updateInfo()
  }
  const setCustom = () => {
    presetId = 'custom'
    if (winSel) winSel.value = 'custom'
  }

  // ---- drawing
  let lut = colormapLut(colormap)
  const mapping = (): Mapping => ({ slope: vol.slope, intercept: vol.intercept, lo: win.center - win.width / 2, hi: win.center + win.width / 2, lut })
  const sliceNumber = (p: PlaneName) => voxelToPixel(geos[p], cursor).s
  const sliceIndexOf = (g: PlaneGeometry, s: number) => (g.ds > 0 ? s : g.slices - 1 - s)

  /** Scale (device px per mm) and the image's top-left in device px. */
  function placement(p: Pane): { s: number; x0: number; y0: number; w: number; h: number } {
    const c = p.canvas
    const wmm = p.g.width * p.g.pxW
    const hmm = p.g.height * p.g.pxH
    const fit = Math.min(c.width / wmm, (c.height - 26 * dpr()) / hmm) * 0.96
    const s = fit * p.zoom
    const w = wmm * s
    const h = hmm * s
    return { s, x0: (c.width - w) / 2 + p.pan[0] * dpr(), y0: (c.height - 26 * dpr() - h) / 2 + p.pan[1] * dpr(), w, h }
  }

  function renderPane(p: Pane): void {
    const g = p.g
    const c = p.canvas
    if (!c.width || !c.height || p.el.hidden) return
    const s = sliceNumber(p.plane)
    const { base, stepU, stepV } = sliceSteps(g, vol.dims, s)
    if (!p.img || p.img.width !== g.width || p.img.height !== g.height) {
      p.img = new ImageData(g.width, g.height)
      p.src.width = g.width
      p.src.height = g.height
    }
    renderSlice(data, vol.components, base, stepU, stepV, g.width, g.height, mapping(), new Uint32Array(p.img.data.buffer))
    p.src.getContext('2d')!.putImageData(p.img, 0, 0)
    const ctx2 = c.getContext('2d')!
    ctx2.setTransform(1, 0, 0, 1, 0, 0)
    ctx2.fillStyle = '#000'
    ctx2.fillRect(0, 0, c.width, c.height)
    const pl = placement(p)
    ctx2.imageSmoothingEnabled = smooth
    ctx2.drawImage(p.src, pl.x0, pl.y0, pl.w, pl.h)
    // crosshair: the other two planes through the cursor
    if (layout === 'tri' || layout === 'quad' || PLANES.includes(layout)) {
      const px = voxelToPixel(g, cursor)
      const sx = pl.x0 + ((px.x + 0.5) / g.width) * pl.w
      const sy = pl.y0 + ((px.y + 0.5) / g.height) * pl.h
      const others = PLANES.filter((q) => q !== p.plane)
      const vertical = others.find((q) => geos[q].as === g.au)
      const horizontal = others.find((q) => geos[q].as === g.av)
      ctx2.lineWidth = Math.max(1, dpr())
      ctx2.globalAlpha = 0.75
      if (vertical && g.width > 1) {
        ctx2.strokeStyle = PLANE_COLOR[vertical]
        ctx2.beginPath()
        ctx2.moveTo(Math.round(sx) + 0.5, pl.y0)
        ctx2.lineTo(Math.round(sx) + 0.5, pl.y0 + pl.h)
        ctx2.stroke()
      }
      if (horizontal && g.height > 1) {
        ctx2.strokeStyle = PLANE_COLOR[horizontal]
        ctx2.beginPath()
        ctx2.moveTo(pl.x0, Math.round(sy) + 0.5)
        ctx2.lineTo(pl.x0 + pl.w, Math.round(sy) + 0.5)
        ctx2.stroke()
      }
      ctx2.globalAlpha = 1
    }
    // measurement
    if (p.measure) {
      const m = p.measure
      const ax = pl.x0 + (m.a[0] / g.width) * pl.w
      const ay = pl.y0 + (m.a[1] / g.height) * pl.h
      const bx = pl.x0 + (m.b[0] / g.width) * pl.w
      const by = pl.y0 + (m.b[1] / g.height) * pl.h
      ctx2.strokeStyle = '#ff6b6b'
      ctx2.fillStyle = '#ff6b6b'
      ctx2.lineWidth = 2 * dpr()
      ctx2.beginPath()
      ctx2.moveTo(ax, ay)
      ctx2.lineTo(bx, by)
      ctx2.stroke()
      for (const [x, y] of [
        [ax, ay],
        [bx, by]
      ]) {
        ctx2.beginPath()
        ctx2.arc(x, y, 3 * dpr(), 0, Math.PI * 2)
        ctx2.fill()
      }
      const mm = Math.hypot((m.b[0] - m.a[0]) * g.pxW, (m.b[1] - m.a[1]) * g.pxH)
      ctx2.font = `${12 * dpr()}px system-ui, sans-serif`
      ctx2.lineWidth = 3 * dpr()
      ctx2.strokeStyle = '#000'
      const label = `${fmtNum(mm, 3)} mm`
      ctx2.strokeText(label, bx + 6 * dpr(), by - 6 * dpr())
      ctx2.fillText(label, bx + 6 * dpr(), by - 6 * dpr())
    }
    // a single unoriented image (ultrasound, X-ray, a photo-like frame) is just "Image", without a slice count
    if (g.slices === 1 && !vol.oriented) p.title.replaceChildren(h('b', undefined, tr('영상', 'Image')))
    else p.title.replaceChildren(h('b', undefined, tr(planeKo(p.plane), planeEn(p.plane))), document.createTextNode(` ${s + 1}/${g.slices}`))
    p.slider.hidden = g.slices <= 1
    p.corner.textContent = `W ${fmtNum(win.width)} L ${fmtNum(win.center)}`
    if (Number(p.slider.value) !== s) p.slider.value = String(s)
    p.el.dataset.slice = String(s)
  }

  let pending = false
  const dirty = new Set<PlaneName | '3d'>()
  function invalidate(...which: (PlaneName | '3d')[]): void {
    for (const w of which.length ? which : [...PLANES, '3d' as const]) dirty.add(w)
    if (pending) return
    pending = true
    queueMicrotask(() => {
      pending = false
      if (signal.aborted) return
      const list = [...dirty]
      dirty.clear()
      for (const w of list) {
        if (w === '3d') three?.update()
        else renderPane(panes[w])
      }
    })
  }
  const drawAll = () => invalidate()

  function setVoxelAxis(axis: number, index: number): void {
    const v = Math.max(0, Math.min(vol.dims[axis] - 1, Math.round(index)))
    if (cursor[axis] === v) return
    cursor[axis] = v
    drawAll()
  }

  function setLayout(l: Layout): void {
    layout = l
    layoutSel.value = l
    stage.className = `med-stage ${l === 'tri' ? 'tri' : l === 'quad' ? 'quad' : 'one'}`
    for (const p of PLANES) panes[p].el.hidden = !(l === 'tri' || l === 'quad' || l === p)
    pane3d.hidden = l !== 'quad'
    if (PLANES.includes(l as PlaneName)) active = l as PlaneName
    markActive()
    resize()
    if (l === 'quad') void ensure3d()
  }
  const markActive = () => {
    for (const p of PLANES) panes[p].el.classList.toggle('active', p === active && layout !== active)
  }

  function resetView(): void {
    for (const p of PLANES) {
      panes[p].pan = [0, 0]
      panes[p].measure = null
    }
    zoomCtl.set(1)
    cursor[0] = Math.floor(vol.dims[0] / 2)
    cursor[1] = Math.floor(vol.dims[1] / 2)
    cursor[2] = Math.floor(vol.dims[2] / 2)
    applyPreset(presets[0]?.id ?? 'auto')
    if (winSel) winSel.value = presetId
    three?.reset()
    drawAll()
  }

  const dpr = () => window.devicePixelRatio || 1
  function resize(): void {
    for (const p of PLANES) {
      const r = panes[p].el.getBoundingClientRect()
      const w = Math.max(1, Math.round(r.width * dpr()))
      const hh = Math.max(1, Math.round(r.height * dpr()))
      if (panes[p].canvas.width !== w || panes[p].canvas.height !== hh) {
        panes[p].canvas.width = w
        panes[p].canvas.height = hh
      }
    }
    three?.resize()
    drawAll()
  }
  const ro = new ResizeObserver(() => resize())
  ro.observe(stage)

  // ---- pointer interaction
  /** Image pixel (fractional) under client coordinates. */
  function imagePoint(p: Pane, cx: number, cy: number): [number, number] {
    const r = p.canvas.getBoundingClientRect()
    const pl = placement(p)
    const x = ((cx - r.left) * dpr() - pl.x0) / pl.w
    const y = ((cy - r.top) * dpr() - pl.y0) / pl.h
    return [x * p.g.width, y * p.g.height]
  }
  function hover(p: Pane, cx: number, cy: number): void {
    const [x, y] = imagePoint(p, cx, cy)
    const xi = Math.floor(x)
    const yi = Math.floor(y)
    if (xi < 0 || yi < 0 || xi >= p.g.width || yi >= p.g.height) {
      readout.textContent = ''
      return
    }
    readout.textContent = describeVoxel(pixelToVoxel(p.g, xi, yi, sliceNumber(p.plane)))
  }
  function describeVoxel(v: [number, number, number]): string {
    const idx = v[0] + vol.dims[0] * (v[1] + vol.dims[1] * v[2])
    let value: string
    if (vol.components === 3) value = `RGB ${data[idx * 3]}, ${data[idx * 3 + 1]}, ${data[idx * 3 + 2]}`
    else {
      const raw = data[idx]
      const d = raw * vol.slope + vol.intercept
      value = `${fmtNum(d, 5)}${vol.unit ? ` ${vol.unit}` : ''}${vol.slope !== 1 || vol.intercept !== 0 ? ` (raw ${fmtNum(raw, 5)})` : ''}`
    }
    let w = applyAffine(vol.affine, v[0], v[1], v[2])
    if (vol.space === 'RAS') w = [-w[0], -w[1], w[2]]
    const coord = vol.oriented ? ` · ${vol.space} ${w.map((x) => fmtNum(x, 4)).join(', ')} mm` : ''
    return `[${v.join(', ')}] = ${value}${coord}`
  }

  for (const plane of PLANES) {
    const p = panes[plane]
    const c = p.canvas
    let drag: { mode: Tool; x: number; y: number; win: { center: number; width: number }; pan: [number, number]; id: number } | null = null
    const touches = new Map<number, { x: number; y: number }>()
    let pinch: { d: number; z: number } | null = null
    c.addEventListener('contextmenu', (e) => e.preventDefault(), { signal })
    c.addEventListener(
      'pointerdown',
      (e) => {
        active = plane
        markActive()
        p.el.focus({ preventScroll: true })
        if (e.pointerType === 'touch') {
          touches.set(e.pointerId, { x: e.clientX, y: e.clientY })
          if (touches.size === 2) {
            const [a, b] = [...touches.values()]
            pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), z: zoomCtl.get() }
            drag = null
            return
          }
        }
        const mode: Tool = e.button === 2 ? 'wl' : e.button === 1 ? 'pan' : tool
        drag = { mode, x: e.clientX, y: e.clientY, win: { ...win }, pan: [...p.pan] as [number, number], id: e.pointerId }
        c.setPointerCapture(e.pointerId)
        if (mode === 'cursor') moveCursor(p, e.clientX, e.clientY)
        if (mode === 'measure') {
          const pt = imagePoint(p, e.clientX, e.clientY)
          p.measure = { a: pt, b: pt }
          invalidate(plane)
        }
        e.preventDefault()
      },
      { signal }
    )
    c.addEventListener(
      'pointermove',
      (e) => {
        if (touches.has(e.pointerId)) touches.set(e.pointerId, { x: e.clientX, y: e.clientY })
        if (pinch && touches.size === 2) {
          const [a, b] = [...touches.values()]
          zoomCtl.set((pinch.z * Math.hypot(a.x - b.x, a.y - b.y)) / pinch.d)
          return
        }
        hover(p, e.clientX, e.clientY)
        if (!drag || drag.id !== e.pointerId) return
        const dx = e.clientX - drag.x
        const dy = e.clientY - drag.y
        if (drag.mode === 'cursor') moveCursor(p, e.clientX, e.clientY)
        else if (drag.mode === 'wl') {
          const span = Math.max(1e-6, range[1] - range[0])
          const k = span / 400
          win = { width: Math.max(span * 1e-4, drag.win.width + dx * k), center: drag.win.center - dy * k }
          setCustom()
          drawAll()
          updateInfo()
        } else if (drag.mode === 'pan') {
          p.pan = [drag.pan[0] + dx, drag.pan[1] + dy]
          invalidate(plane)
        } else if (drag.mode === 'measure' && p.measure) {
          p.measure.b = imagePoint(p, e.clientX, e.clientY)
          invalidate(plane)
        }
      },
      { signal }
    )
    const up = (e: PointerEvent) => {
      touches.delete(e.pointerId)
      if (touches.size < 2) pinch = null
      if (drag?.id === e.pointerId) drag = null
    }
    c.addEventListener('pointerup', up, { signal })
    c.addEventListener('pointercancel', up, { signal })
    c.addEventListener('pointerleave', () => (readout.textContent = ''), { signal })
    c.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault()
        if (e.ctrlKey || e.metaKey) {
          zoomCtl.set(zoomCtl.get() * Math.exp(-e.deltaY * 0.0025))
          return
        }
        const step = e.deltaY > 0 ? -1 : e.deltaY < 0 ? 1 : 0
        if (!step) return
        const g = p.g
        setVoxelAxis(g.as, sliceIndexOf(g, sliceNumber(plane) + step))
        hover(p, e.clientX, e.clientY)
      },
      { passive: false, signal }
    )
    c.addEventListener(
      'dblclick',
      () => {
        if (flat) return
        setLayout(layout === plane ? 'tri' : plane)
      },
      { signal }
    )
  }

  function moveCursor(p: Pane, cx: number, cy: number): void {
    const [x, y] = imagePoint(p, cx, cy)
    const xi = Math.max(0, Math.min(p.g.width - 1, Math.floor(x)))
    const yi = Math.max(0, Math.min(p.g.height - 1, Math.floor(y)))
    const v = pixelToVoxel(p.g, xi, yi, sliceNumber(p.plane))
    if (v[0] === cursor[0] && v[1] === cursor[1] && v[2] === cursor[2]) return
    cursor[0] = v[0]
    cursor[1] = v[1]
    cursor[2] = v[2]
    drawAll()
  }

  // keyboard: arrows/PageUp/PageDown change the active plane's slice, ←/→ the frame
  root.addEventListener(
    'keydown',
    (e) => {
      if ((e.target as HTMLElement)?.closest?.('input, select, textarea')) return
      const g = geos[active]
      const s = sliceNumber(active)
      let handled = true
      switch (e.key) {
        case 'ArrowUp':
        case 'PageUp':
          setVoxelAxis(g.as, sliceIndexOf(g, s + (e.key === 'PageUp' ? 10 : 1)))
          break
        case 'ArrowDown':
        case 'PageDown':
          setVoxelAxis(g.as, sliceIndexOf(g, s - (e.key === 'PageDown' ? 10 : 1)))
          break
        case 'Home':
          setVoxelAxis(g.as, sliceIndexOf(g, 0))
          break
        case 'End':
          setVoxelAxis(g.as, sliceIndexOf(g, g.slices - 1))
          break
        case 'ArrowRight':
          if (vol.frames > 1) void setFrame(frameIndex + 1)
          break
        case 'ArrowLeft':
          if (vol.frames > 1) void setFrame(frameIndex - 1)
          break
        case 'r':
        case 'R':
          if (!e.ctrlKey && !e.metaKey) resetView()
          else handled = false
          break
        case 'Tab':
          handled = false
          break
        default:
          if (/^[1-3]$/.test(e.key) && !flat) {
            active = PLANES[Number(e.key) - 1]
            markActive()
          } else handled = false
      }
      if (handled) e.preventDefault()
    },
    { signal }
  )

  // ---- info panel
  let infoTab: 'info' | 'tags' = 'info'
  let tagFilter = ''
  function toggleInfo(show = side.hidden): void {
    side.hidden = !show
    infoBtn.setAttribute('aria-pressed', String(show))
    if (show) buildInfo()
    resize()
  }
  function buildInfo(): void {
    side.replaceChildren()
    const close = h('button', 'close', '×')
    close.type = 'button'
    close.title = tr('닫기', 'Close')
    close.addEventListener('click', () => toggleInfo(false))
    const tabs = h('div', 'med-tabs')
    const tInfo = h('button', undefined, tr('정보', 'Info'))
    const tTags = h('button', undefined, vol.format.startsWith('DICOM') ? tr('태그', 'Tags') : tr('헤더', 'Header'))
    tInfo.type = tTags.type = 'button'
    tTags.dataset.medTags = '1'
    tInfo.setAttribute('aria-pressed', String(infoTab === 'info'))
    tTags.setAttribute('aria-pressed', String(infoTab === 'tags'))
    tInfo.addEventListener('click', () => {
      infoTab = 'info'
      buildInfo()
    })
    tTags.addEventListener('click', () => {
      infoTab = 'tags'
      buildInfo()
    })
    tabs.append(tInfo, tTags)
    side.append(close, tabs)
    if (infoTab === 'info') side.append(infoBody())
    else side.append(tagTable(vol.meta, tr, tagFilter, (f) => (tagFilter = f)))
  }
  let histCanvas: HTMLCanvasElement | null = null
  let winRow: HTMLElement | null = null
  function infoBody(): HTMLElement {
    const box = h('div')
    for (const n of vol.notes) box.append(h('div', 'note', n))
    const t = h('table')
    const row = (k: string, v: string, mono = false) => {
      const r = h('tr')
      r.append(h('td', 'k', k), h('td', mono ? 'mono' : undefined, v))
      t.append(r)
      return r
    }
    row(tr('형식', 'Format'), vol.format)
    row(tr('크기', 'Dimensions'), `${vol.dims.join(' × ')}${vol.frames > 1 ? ` × ${vol.frames} (${vol.frameLabel || tr('프레임', 'frames')})` : ''}${vol.components === 3 ? ' · RGB' : ''}`)
    row(tr('화소 간격', 'Voxel spacing'), `${vol.spacing.map((x) => fmtNum(x, 4)).join(' × ')} mm`)
    row(tr('자료형', 'Data type'), `${data.constructor.name.replace(/Array$/, '')}${vol.slope !== 1 || vol.intercept !== 0 ? ` · ${tr('변환', 'rescale')} ×${fmtNum(vol.slope)} + ${fmtNum(vol.intercept)}` : ''}`)
    row(tr('값 범위', 'Value range'), `${fmtNum(range[0])} … ${fmtNum(range[1])}${vol.unit ? ` ${vol.unit}` : ''}`)
    winRow = row(tr('창', 'Window'), '')
    updateWinRow()
    const m = vol.affine
    const M = vol.space === 'RAS' ? [-m[0], -m[1], -m[2], -m[3], -m[4], -m[5], -m[6], -m[7], m[8], m[9], m[10], m[11]] : m
    row(
      tr(`방향 행렬 (${vol.space})`, `Orientation (${vol.space})`),
      [0, 1, 2].map((r) => [0, 1, 2, 3].map((c) => fmtNum(M[r * 4 + c], 4).padStart(9)).join(' ')).join('\n'),
      true
    ).lastElementChild!.setAttribute('style', 'white-space: pre')
    row(tr('축 방향', 'Axis directions'), vol.oriented ? axisCodes(o, vol.space) : tr('알 수 없음', 'unknown'))
    if (o.obliqueDeg > 1 && vol.oriented) row(tr('기울기', 'Obliquity'), tr(`${fmtNum(o.obliqueDeg, 3)}° — 가장 가까운 직교 단면으로 표시`, `${fmtNum(o.obliqueDeg, 3)}° — shown in the nearest orthogonal planes`))
    if (vol.modality) row(tr('검사 종류', 'Modality'), vol.modality)
    box.append(t)
    box.append(h('h3', undefined, tr('히스토그램', 'Histogram')))
    histCanvas = h('canvas', 'med-hist')
    histCanvas.width = 400
    histCanvas.height = 90
    box.append(histCanvas)
    drawHist()
    return box
  }
  function updateWinRow(): void {
    if (winRow) winRow.lastElementChild!.textContent = `${tr('중심', 'center')} ${fmtNum(win.center)} · ${tr('너비', 'width')} ${fmtNum(win.width)}`
  }
  function drawHist(): void {
    const c = histCanvas
    if (!c) return
    const g = c.getContext('2d')!
    g.clearRect(0, 0, c.width, c.height)
    let max = 1
    for (const v of hist) max = Math.max(max, Math.log1p(v))
    g.fillStyle = '#7aa2f7'
    const bw = c.width / hist.length
    hist.forEach((v, i) => {
      const hh = (Math.log1p(v) / max) * (c.height - 4)
      g.fillRect(i * bw, c.height - hh, Math.max(1, bw - 0.5), hh)
    })
    // window band
    const span = range[1] - range[0] || 1
    const x0 = ((win.center - win.width / 2 - range[0]) / span) * c.width
    const x1 = ((win.center + win.width / 2 - range[0]) / span) * c.width
    g.fillStyle = 'rgba(242, 201, 76, 0.18)'
    g.fillRect(x0, 0, x1 - x0, c.height)
    g.strokeStyle = '#f2c94c'
    g.strokeRect(x0 + 0.5, 0.5, x1 - x0, c.height - 1)
  }
  function updateInfo(): void {
    if (side.hidden || infoTab !== 'info') return
    updateWinRow()
    drawHist()
  }

  // ---- 3D pane (lazy)
  let three: { update(): void; resize(): void; reset(): void; dispose(): void } | null = null
  let mipCache: { frame: number; data: Float32Array; dims: [number, number, number]; factor: [number, number, number] } | null = null
  async function ensure3d(): Promise<void> {
    if (three || signal.aborted) return
    const { create3d } = await import('./view3d.ts')
    if (signal.aborted || three) return
    three = create3d(pane3d, {
      vol,
      orientation: o,
      geos,
      tr,
      slices: () => PLANES.map((p) => ({ plane: p, canvas: panes[p].src, s: sliceNumber(p) })),
      mipVolume: () => {
        if (mipCache?.frame !== frameIndex) {
          mipCache = null
        }
        return mipCache
      },
      setMipVolume: (v) => (mipCache = { frame: frameIndex, ...v }),
      data: () => data,
      mapping
    })
    three.resize()
    three.update()
  }

  // ---- test hook
  const hook: MedHook = {
    state: () => ({ layout, tool, colormap, frame: frameIndex, frames: vol.frames, cursor: [...cursor], window: { ...win }, preset: presetId, dims: vol.dims, slices: Object.fromEntries(PLANES.map((p) => [p, sliceNumber(p)])), oriented: vol.oriented, labels: Object.fromEntries(PLANES.map((p) => [p, panes[p].labels.map((l) => l.textContent)])), range, three: !!three }),
    setSlice: (plane, s) => setVoxelAxis(geos[plane].as, sliceIndexOf(geos[plane], s)),
    setFrame: (t) => setFrame(t),
    setWindow: (c, w) => {
      win = { center: c, width: w }
      setCustom()
      drawAll()
    },
    setColormap: (c) => {
      cmapSel.value = c
      cmapSel.dispatchEvent(new Event('change'))
    },
    setLayout: (l) => setLayout(l),
    pixelPoint: (plane, x, y) => {
      const p = panes[plane]
      if (p.el.hidden) return null
      const r = p.canvas.getBoundingClientRect()
      const pl = placement(p)
      return [r.left + (pl.x0 + ((x + 0.5) / p.g.width) * pl.w) / dpr(), r.top + (pl.y0 + ((y + 0.5) / p.g.height) * pl.h) / dpr()]
    },
    canvasHash: (plane) => {
      const c = panes[plane].canvas
      const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data
      let hsh = 0
      for (let i = 0; i < d.length; i += 4) hsh = (Math.imul(hsh, 31) + d[i] + d[i + 1] * 3 + d[i + 2] * 7) | 0
      return hsh
    },
    readout: () => readout.textContent ?? ''
  }
  ;(window as unknown as { __med?: MedHook }).__med = hook

  setLayout(layout)
  // the first paint needs the panes' sizes: draw now and again once the layout settled
  resize()
  await new Promise((r) => setTimeout(r, 0))
  resize()

  return () => {
    ro.disconnect()
    if (playTimer) clearInterval(playTimer)
    three?.dispose()
    if ((window as unknown as { __med?: MedHook }).__med === hook) delete (window as unknown as { __med?: MedHook }).__med
  }
}

const planeKo = (p: PlaneName) => ({ axial: '축상면', coronal: '관상면', sagittal: '시상면' })[p]
const planeEn = (p: PlaneName) => ({ axial: 'Axial', coronal: 'Coronal', sagittal: 'Sagittal' })[p]
function cmapName(c: ColormapName, tr: Tr): string {
  return { grey: tr('회색조', 'Grey'), inverted: tr('반전', 'Inverted'), hot: tr('열 (hot)', 'Hot'), viridis: tr('viridis (지각 균일)', 'Viridis (perceptual)'), cool: tr('파랑–빨강', 'Blue–red') }[c]
}

/** "i → L, j → P, k → S"-style codes in the readout space. */
function axisCodes(o: Orientation, space: 'LPS' | 'RAS'): string {
  const pos = space === 'RAS' ? ['R', 'A', 'S'] : ['L', 'P', 'S']
  const neg = space === 'RAS' ? ['L', 'P', 'I'] : ['R', 'A', 'I']
  const names = ['i', 'j', 'k']
  const out: string[] = []
  for (let a = 0; a < 3; a++) {
    const w = o.axisOf.indexOf(a)
    // in RAS the x and y signs flip
    const s = o.sign[w] * (space === 'RAS' && w < 2 ? -1 : 1)
    out.push(`${names[a]} → ${s > 0 ? pos[w] : neg[w]}`)
  }
  return out.join(', ')
}

/** The searchable header table. */
export function tagTable(rows: MetaRow[], tr: Tr, filter: string, onFilter: (f: string) => void): HTMLElement {
  const box = h('div')
  const input = h('input')
  input.type = 'search'
  input.placeholder = tr('태그·키워드·값 검색', 'Search tags, keywords, values')
  input.setAttribute('aria-label', input.placeholder)
  input.value = filter
  input.dataset.medSearch = '1'
  const count = h('div', 'k')
  const table = h('table', 'med-tags')
  box.append(input, count, table)
  const CAP = 3000
  // NRRD / MetaImage headers have no tag numbers or VRs: leave those columns out
  const hasTag = rows.some((r) => r.tag)
  const hasVr = rows.some((r) => r.vr)
  const fill = () => {
    const q = input.value.trim().toLowerCase()
    onFilter(input.value)
    const hits = q ? rows.filter((r) => `${r.tag} ${r.name} ${r.vr} ${r.value}`.toLowerCase().includes(q)) : rows
    const head = h('tr')
    if (hasTag) head.append(h('th', undefined, tr('태그', 'Tag')))
    head.append(h('th', undefined, tr('이름', 'Name')))
    if (hasVr) head.append(h('th', undefined, 'VR'))
    head.append(h('th', undefined, tr('값', 'Value')))
    table.replaceChildren(head)
    for (const r of hits.slice(0, CAP)) {
      const tr2 = h('tr')
      const name = h('td', undefined, r.name)
      if (r.depth) name.style.paddingLeft = `${4 + r.depth * 8}px`
      if (hasTag) tr2.append(h('td', undefined, r.tag))
      tr2.append(name)
      if (hasVr) tr2.append(h('td', undefined, r.vr))
      tr2.append(h('td', undefined, r.value))
      table.append(tr2)
    }
    count.textContent = q ? tr(`${hits.length} / ${rows.length}개 항목`, `${hits.length} of ${rows.length} entries`) : tr(`${rows.length}개 항목`, `${rows.length} entries`) + (hits.length > CAP ? tr(` (처음 ${CAP}개 표시)`, ` (first ${CAP} shown)`) : '')
  }
  input.addEventListener('input', fill)
  fill()
  return box
}
