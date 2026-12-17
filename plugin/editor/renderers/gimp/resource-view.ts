/** Views for GIMP resources: brushes (.gbr, .vbr) and image pipes (.gih) on the image stage with an
 *  information tab, patterns (.pat) tiled and as a single tile, gradients (.ggr) as a bar with segment
 *  markers and a segment table, palettes (.gpl) as a swatch grid and a colour table. */
import { formatBytes } from '../../core/i18n.ts'
import type { PreviewContext } from '../../core/types.ts'
import { bindZoomGestures, h } from '../../core/ui.ts'
import { bindZoomKeys } from '../media/keys.ts'
import { createImageView, type Backdrop, type ImageView } from '../media/image-view.ts'
import { CSS as LAYERED_CSS, infoTable } from './layered-view.ts'
import {
  BLEND_NAMES,
  COLORING_NAMES,
  ENDPOINT_NAMES,
  endpointColor,
  gradientAt,
  hex,
  parseGbr,
  parseGgr,
  parseGih,
  parseGpl,
  parsePat,
  parseVbr,
  vbrMask,
  type Brush,
  type Rgba
} from './resources.ts'

type Tr = PreviewContext['tr']

const CSS = `
.gr-page { padding: 16px; box-sizing: border-box; max-width: 1100px; margin: 0 auto; font-size: 12.5px; }
.gr-page h2 { font-size: 15px; margin: 0 0 4px; overflow-wrap: anywhere; }
.gr-page h3 { font-size: 13px; margin: 18px 0 6px; }
.gr-sub { color: var(--orca-muted-foreground, #666); margin: 0 0 12px; overflow-wrap: anywhere; }
.gr-checker { background-color: #fff; background-image: conic-gradient(#d9d9d9 25%, #fff 0 50%, #d9d9d9 0 75%, #fff 0); background-size: 16px 16px; }
.gr-bar { position: relative; height: 72px; margin: 0 8px; border: 1px solid var(--orca-border, #ccc); border-radius: 4px; overflow: hidden; }
.gr-bar canvas, .gr-marks canvas { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }
.gr-marks { position: relative; height: 14px; margin: 2px 0 0; }
.gr-table-wrap { overflow-x: auto; max-width: 100%; }
.gr-table { border-collapse: collapse; width: 100%; }
.gr-table th, .gr-table td { text-align: left; padding: 3px 8px; border-bottom: 1px solid var(--orca-border, #e5e5e5); white-space: nowrap; vertical-align: middle; }
.gr-table th { color: var(--orca-muted-foreground, #666); font-weight: 500; position: sticky; top: 0; background: var(--orca-background, #fff); }
.gr-table td.gr-num { text-align: right; font-variant-numeric: tabular-nums; }
.gr-table td.gr-name { white-space: normal; overflow-wrap: anywhere; min-width: 120px; }
.gr-sw { display: inline-block; width: 22px; height: 14px; border: 1px solid rgba(128,128,128,.6); border-radius: 3px; vertical-align: -3px; margin-right: 6px; position: relative; overflow: hidden; }
.gr-sw i { position: absolute; inset: 0; }
.gr-chips { display: grid; gap: 2px; margin: 0 0 6px; }
.gr-chip { aspect-ratio: 1; min-width: 0; border: 1px solid rgba(128,128,128,.45); border-radius: 3px; box-sizing: border-box; }
.gr-cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(118px, 1fr)); gap: 8px; }
.gr-card { border: 1px solid var(--orca-border, #ddd); border-radius: 6px; overflow: hidden; background: var(--orca-card, #fafafa); }
.gr-card div { height: 48px; }
.gr-card span { display: block; padding: 3px 6px 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.gr-card small { display: block; padding: 0 6px 4px; color: var(--orca-muted-foreground, #777); font-family: ui-monospace, Consolas, monospace; }
.gr-notes { margin: 8px 0 0; padding-left: 18px; color: var(--orca-muted-foreground, #666); }
@media (max-width: 600px) { .gr-page { padding: 10px; } .gr-cards { grid-template-columns: repeat(auto-fill, minmax(96px, 1fr)); } }
`

// ---- shared: image tabs + an information tab -----------------------------------------------------

interface ImageTab {
  id: string
  label: string
  canvas: HTMLCanvasElement
  backdrop?: Backdrop
  /** Fit small pictures up to the window (brushes). */
  upscale?: boolean
}

function canvasOf(rgba: Uint8ClampedArray, w: number, hh: number): HTMLCanvasElement {
  const c = h('canvas')
  c.width = w
  c.height = hh
  c.getContext('2d')!.putImageData(new ImageData(rgba as Uint8ClampedArray<ArrayBuffer>, w, hh), 0, 0)
  return c
}

function showImageTabs(ctx: PreviewContext, images: ImageTab[], info: [string, string][], notes: string[], toolbarInfo: string, backdropKey: string): void {
  const { root, toolbar, tr, signal } = ctx
  root.style.overflow = 'hidden'
  const wrap = h('div', 'gp-root')
  const tabs = h('div', 'gp-tabs')
  tabs.setAttribute('role', 'tablist')
  const body = h('div', 'gp-body')
  wrap.append(tabs, body)
  root.replaceChildren(h('style', undefined, LAYERED_CSS + CSS), wrap)

  const views: (ImageView | null)[] = []
  const panes: HTMLElement[] = []
  const buttons: HTMLButtonElement[] = []
  images.forEach((img, i) => {
    const pane = h('div', 'gp-pane')
    const scroll = h('div', 'gp-scroll')
    scroll.tabIndex = 0
    pane.append(scroll)
    // hidden before the view measures it: a hidden view fits when it is first shown (its resize observer)
    pane.hidden = i !== 0
    body.append(pane)
    panes.push(pane)
    img.canvas.setAttribute('role', 'img')
    img.canvas.setAttribute('aria-label', img.label)
    // one backdrop picker (the first view's) drives every image tab
    const view = createImageView({ ...ctx, root: scroll }, img.canvas, { width: img.canvas.width, height: img.canvas.height }, { pixelate: true, upscale: !!img.upscale, backdropKey, defaultBackdrop: img.backdrop, backdropPicker: i === 0 })
    views.push(view)
    bindZoomGestures(scroll, view.zoom, signal)
    bindZoomKeys(scroll, view.zoom, signal)
  })
  // later views copy the first box's backdrop
  const syncBackdrops = () => {
    const first = views[0]?.box
    if (!first) return
    for (const v of views.slice(1)) if (v) v.box.style.background = first.style.background
  }
  new MutationObserver(syncBackdrops).observe(views[0]!.box, { attributes: true, attributeFilter: ['style', 'class'] })
  syncBackdrops()

  const infoPane = h('div', 'gp-pane')
  const infoEl = h('div', 'gp-info')
  if (notes.length) {
    const ul = h('ul', 'gp-notes')
    for (const n of notes) ul.append(h('li', undefined, n))
    infoEl.append(ul)
  }
  infoEl.append(infoTable(info))
  infoPane.append(infoEl)
  body.append(infoPane)
  panes.push(infoPane)

  const labels = [...images.map((i) => i.label), tr('정보', 'Info')]
  const select = (k: number) => {
    panes.forEach((p, i) => {
      p.hidden = i !== k
      buttons[i].setAttribute('aria-selected', String(i === k))
    })
    const v = views[k]
    if (v) toolbar.zoom(v.zoom)
  }
  labels.forEach((label, i) => {
    const b = h('button', undefined, label)
    b.type = 'button'
    b.setAttribute('role', 'tab')
    b.onclick = () => select(i)
    tabs.append(b)
    buttons.push(b)
  })
  toolbar.info(toolbarInfo)
  if (views[0]) toolbar.zoom(views[0].zoom)
  panes.forEach((p, i) => {
    p.hidden = i !== 0
    buttons[i].setAttribute('aria-selected', String(i === 0))
  })
}

const fmt = (v: number, d = 2) => (Number.isInteger(v) ? String(v) : v.toFixed(d).replace(/0+$/, '').replace(/\.$/, ''))

// ---- GBR -----------------------------------------------------------------------------------------

export function renderGbr(ctx: PreviewContext): void {
  const { tr } = ctx
  const b = parseGbr(ctx.bytes)
  const kind = brushKind(b, tr)
  const info: [string, string][] = [
    [tr('이름', 'Name'), b.name || tr('(이름 없음)', '(unnamed)')],
    [tr('형식', 'Format'), `GIMP brush (GBR) v${b.version}`],
    [tr('크기', 'Size'), `${b.width} × ${b.height} px`],
    [tr('종류', 'Kind'), kind],
    [tr('간격', 'Spacing'), b.spacing == null ? tr('기록 없음 (v1)', 'not stored (v1)') : `${b.spacing}%`],
    [tr('파일 크기', 'File size'), formatBytes(ctx.bytes.byteLength)]
  ]
  const notes = b.bytes === 1 ? [tr('회색조 브러시는 마스크입니다: 검은 잉크로 칠하는 모양으로 표시합니다.', 'A greyscale brush is a mask: it is shown as black ink painting with it.')] : []
  const parts = [b.name, `${b.width} × ${b.height}`, kind]
  if (b.spacing != null) parts.push(tr(`간격 ${b.spacing}%`, `spacing ${b.spacing}%`))
  showImageTabs(ctx, [{ id: 'brush', label: tr('브러시', 'Brush'), canvas: canvasOf(b.rgba, b.width, b.height), backdrop: b.bytes === 1 ? 'white' : undefined, upscale: true }], info, notes, parts.filter(Boolean).join(' · '), 'gimp-brush')
}

function brushKind(b: Brush, tr: Tr): string {
  return b.bytes === 1 ? tr('회색조 (마스크)', 'greyscale (mask)') : b.bytes === 4 ? tr('컬러 (RGBA)', 'colour (RGBA)') : b.bytes === 3 ? 'RGB' : tr('회색조 + 알파', 'greyscale + alpha')
}

// ---- GIH -----------------------------------------------------------------------------------------

const MAX_SHEET_PIXELS = 64e6

export function renderGih(ctx: PreviewContext): void {
  const { tr } = ctx
  const pipe = parseGih(ctx.bytes)
  if (!pipe.cells.length) throw new Error('no cells')
  const cw = Math.max(...pipe.cells.map((c) => c.width))
  const ch = Math.max(...pipe.cells.map((c) => c.height))
  const gap = Math.max(2, Math.round(Math.min(cw, ch) / 16))
  const n = pipe.cells.length
  const wanted = Number(pipe.params.cols) > 0 ? Number(pipe.params.cols) : Math.ceil(Math.sqrt(n))
  const cols = Math.max(1, Math.min(n, wanted))
  let shown = n
  const sheetW = cols * cw + (cols + 1) * gap
  while (shown > 1 && sheetW * (Math.ceil(shown / cols) * (ch + gap) + gap) > MAX_SHEET_PIXELS) shown = Math.max(1, Math.floor(shown / 2))
  const rows = Math.ceil(shown / cols)
  const sheet = h('canvas')
  sheet.width = sheetW
  sheet.height = rows * ch + (rows + 1) * gap
  const g = sheet.getContext('2d')!
  pipe.cells.slice(0, shown).forEach((cell, i) => {
    const x = gap + (i % cols) * (cw + gap)
    const y = gap + Math.floor(i / cols) * (ch + gap)
    g.strokeStyle = 'rgba(128,128,128,.35)'
    g.lineWidth = 1
    g.strokeRect(x - 0.5, y - 0.5, cw + 1, ch + 1)
    g.drawImage(canvasOf(cell.rgba, cell.width, cell.height), x + Math.floor((cw - cell.width) / 2), y + Math.floor((ch - cell.height) / 2))
  })
  const grey = pipe.cells.every((c) => c.bytes === 1)
  const info: [string, string][] = [
    [tr('이름', 'Name'), pipe.name || tr('(이름 없음)', '(unnamed)')],
    [tr('형식', 'Format'), 'GIMP image pipe (GIH)'],
    [tr('셀 수', 'Cells'), String(pipe.ncells)],
    [tr('셀 크기', 'Cell size'), `${cw} × ${ch} px`],
    [tr('종류', 'Kind'), brushKind(pipe.cells[0], tr)],
    [tr('간격', 'Spacing'), pipe.cells[0].spacing != null ? `${pipe.cells[0].spacing}%` : '—'],
    [tr('차원', 'Dimensions'), String(pipe.dims.length)]
  ]
  pipe.dims.forEach((d, i) => info.push([tr(`차원 ${i + 1}`, `Dimension ${i + 1}`), tr(`단계 ${d.rank} · 선택 ${d.selection}`, `rank ${d.rank} · selection ${d.selection}`)]))
  info.push([tr('매개변수', 'Parameters'), ''])
  for (const [k, v] of Object.entries(pipe.params)) info.push([k, v])
  info.push([tr('파일 크기', 'File size'), formatBytes(ctx.bytes.byteLength)])
  const notes: string[] = []
  if (shown < n) notes.push(tr(`셀 ${n}개 중 ${shown}개만 표시합니다.`, `Showing ${shown} of ${n} cells.`))
  if (pipe.ncells > n) notes.push(tr(`헤더의 셀 ${pipe.ncells}개 중 ${n}개만 읽었습니다.`, `Read ${n} of the ${pipe.ncells} cells the header lists.`))
  const ranks = pipe.dims.map((d) => `${d.rank} ${d.selection}`).join(' × ')
  showImageTabs(ctx, [{ id: 'cells', label: tr('셀', 'Cells'), canvas: sheet, backdrop: grey ? 'white' : undefined, upscale: true }], info, notes, [pipe.name, tr(`셀 ${n}개`, `${n} cells`), `${cw} × ${ch}`, ranks].filter(Boolean).join(' · '), 'gimp-brush')
}

// ---- PAT -----------------------------------------------------------------------------------------

export function renderPat(ctx: PreviewContext): void {
  const { tr } = ctx
  const p = parsePat(ctx.bytes)
  const tile = canvasOf(p.rgba, p.width, p.height)
  const nx = Math.max(2, Math.min(8, Math.ceil(1024 / p.width), Math.floor(4096 / p.width)))
  const ny = Math.max(2, Math.min(8, Math.ceil(1024 / p.height), Math.floor(4096 / p.height)))
  const tiled = h('canvas')
  tiled.width = p.width * nx
  tiled.height = p.height * ny
  const g = tiled.getContext('2d')!
  for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) g.drawImage(tile, x * p.width, y * p.height)
  const kinds = ['', tr('회색조', 'greyscale'), tr('회색조 + 알파', 'greyscale + alpha'), 'RGB', 'RGBA']
  const info: [string, string][] = [
    [tr('이름', 'Name'), p.name || tr('(이름 없음)', '(unnamed)')],
    [tr('형식', 'Format'), `GIMP pattern (PAT) v${p.version}`],
    [tr('크기', 'Size'), `${p.width} × ${p.height} px`],
    [tr('종류', 'Kind'), kinds[p.bytes]],
    [tr('바둑판 미리보기', 'Tiled preview'), `${nx} × ${ny}`],
    [tr('파일 크기', 'File size'), formatBytes(ctx.bytes.byteLength)]
  ]
  showImageTabs(
    ctx,
    [
      { id: 'tiled', label: tr('바둑판 배열', 'Tiled'), canvas: tiled },
      { id: 'tile', label: tr('한 장', 'Single tile'), canvas: tile, upscale: true }
    ],
    info,
    [],
    [p.name, `${p.width} × ${p.height}`, kinds[p.bytes]].filter(Boolean).join(' · '),
    'gimp-pattern'
  )
}

// ---- VBR -----------------------------------------------------------------------------------------

export function renderVbr(ctx: PreviewContext): void {
  const { tr } = ctx
  const v = parseVbr(new TextDecoder().decode(ctx.bytes))
  const m = vbrMask(v)
  const rgba = new Uint8ClampedArray(m.width * m.height * 4)
  for (let i = 0; i < m.data.length; i++) rgba[i * 4 + 3] = m.data[i]
  const shapes: Record<string, string> = { circle: tr('원', 'circle'), square: tr('정사각형', 'square'), diamond: tr('마름모', 'diamond') }
  const info: [string, string][] = [
    [tr('이름', 'Name'), v.name || tr('(이름 없음)', '(unnamed)')],
    [tr('형식', 'Format'), `GIMP-VBR ${v.version}`],
    [tr('모양', 'Shape'), shapes[v.shape]],
    [tr('반지름', 'Radius'), `${fmt(v.radius)} px`],
    [tr('가시 수', 'Spikes'), String(v.spikes)],
    [tr('경도', 'Hardness'), fmt(v.hardness)],
    [tr('종횡비', 'Aspect ratio'), fmt(v.aspect)],
    [tr('각도', 'Angle'), `${fmt(v.angle)}°`],
    [tr('간격', 'Spacing'), `${fmt(v.spacing)}%`],
    [tr('생성된 마스크', 'Generated mask'), `${m.width} × ${m.height} px`]
  ]
  const parts = [v.name, shapes[v.shape], tr(`반지름 ${fmt(v.radius)}`, `radius ${fmt(v.radius)}`), tr(`경도 ${fmt(v.hardness)}`, `hardness ${fmt(v.hardness)}`)]
  if (v.spikes > 2) parts.push(tr(`가시 ${v.spikes}`, `${v.spikes} spikes`))
  if (v.aspect !== 1) parts.push(tr(`종횡비 ${fmt(v.aspect)}`, `aspect ${fmt(v.aspect)}`))
  if (v.angle) parts.push(`${fmt(v.angle)}°`)
  showImageTabs(ctx, [{ id: 'brush', label: tr('브러시', 'Brush'), canvas: canvasOf(rgba, m.width, m.height), backdrop: 'white', upscale: true }], info, [], parts.filter(Boolean).join(' · '), 'gimp-brush')
}

// ---- GGR -----------------------------------------------------------------------------------------

const css = (c: Rgba) => `rgba(${Math.round(c[0] * 255)}, ${Math.round(c[1] * 255)}, ${Math.round(c[2] * 255)}, ${+c[3].toFixed(3)})`
const hexOf = (c: Rgba) => hex(c[0] * 255, c[1] * 255, c[2] * 255)

function swatch(color: string): HTMLElement {
  const s = h('span', 'gr-sw gr-checker')
  s.style.backgroundSize = '8px 8px'
  const i = h('i')
  i.style.background = color
  s.append(i)
  return s
}

export function renderGgr(ctx: PreviewContext): void {
  const { tr, root, toolbar, signal } = ctx
  const grad = parseGgr(new TextDecoder().decode(ctx.bytes))
  const page = h('div', 'gr-page')
  root.replaceChildren(h('style', undefined, CSS), page)
  page.append(h('h2', undefined, grad.name || tr('(이름 없음)', '(unnamed)')))
  page.append(h('p', 'gr-sub', tr(`GIMP 그라디언트 · 구간 ${grad.segments.length}개`, `GIMP gradient · ${grad.segments.length} segment${grad.segments.length === 1 ? '' : 's'}`)))
  const bar = h('div', 'gr-bar gr-checker')
  const barCanvas = h('canvas')
  barCanvas.setAttribute('role', 'img')
  barCanvas.setAttribute('aria-label', tr('그라디언트 미리보기', 'Gradient preview'))
  bar.append(barCanvas)
  const marks = h('div', 'gr-marks')
  const markCanvas = h('canvas')
  marks.append(markCanvas)
  page.append(bar, marks)

  const draw = () => {
    const dpr = Math.min(3, window.devicePixelRatio || 1)
    const w = Math.max(1, Math.round(bar.clientWidth * dpr))
    const hh = Math.max(1, Math.round(bar.clientHeight * dpr))
    if (barCanvas.width !== w || barCanvas.height !== hh) {
      barCanvas.width = w
      barCanvas.height = hh
    }
    const g = barCanvas.getContext('2d')!
    const img = g.createImageData(w, 1)
    for (let x = 0; x < w; x++) {
      const c = gradientAt(grad, w === 1 ? 0 : x / (w - 1))
      img.data[x * 4] = Math.round(c[0] * 255)
      img.data[x * 4 + 1] = Math.round(c[1] * 255)
      img.data[x * 4 + 2] = Math.round(c[2] * 255)
      img.data[x * 4 + 3] = Math.round(c[3] * 255)
    }
    g.clearRect(0, 0, w, hh)
    for (let y = 0; y < hh; y++) g.putImageData(img, 0, y)
    // markers: ▲ segment ends (dark), △ midpoints (light), as GIMP's gradient editor
    const mw = Math.max(1, Math.round(marks.clientWidth * dpr))
    const mh = Math.max(1, Math.round(marks.clientHeight * dpr))
    markCanvas.width = mw
    markCanvas.height = mh
    const m = markCanvas.getContext('2d')!
    const dark = ctx.theme() === 'dark'
    // the marker strip is 8 px wider than the bar on each side, so end markers show whole
    const pad = 8 * (mw / Math.max(1, marks.clientWidth))
    const tri = (pos: number, fill: string, stroke: string) => {
      const x = pad + pos * (mw - 2 * pad)
      const s = mh * 0.9
      m.beginPath()
      m.moveTo(x, 0)
      m.lineTo(x + s * 0.6, s)
      m.lineTo(x - s * 0.6, s)
      m.closePath()
      m.fillStyle = fill
      m.fill()
      m.strokeStyle = stroke
      m.lineWidth = dpr
      m.stroke()
    }
    const ends = new Set<number>()
    for (const s of grad.segments) {
      ends.add(s.left)
      ends.add(s.right)
    }
    for (const s of grad.segments) tri(s.middle, dark ? '#2a2a2a' : '#fff', dark ? '#bbb' : '#444')
    for (const e of ends) tri(e, dark ? '#eee' : '#111', dark ? '#eee' : '#111')
  }
  const ro = new ResizeObserver(() => requestAnimationFrame(() => !signal.aborted && draw()))
  ro.observe(bar)
  signal.addEventListener('abort', () => ro.disconnect(), { once: true })
  ctx.onTheme(() => draw())
  draw()

  const table = h('table', 'gr-table')
  const head = h('tr')
  for (const t of ['#', tr('왼쪽', 'Left'), tr('중간', 'Middle'), tr('오른쪽', 'Right'), tr('왼쪽 색', 'Left colour'), tr('오른쪽 색', 'Right colour'), tr('혼합', 'Blending'), tr('색 보간', 'Colouring')]) head.append(h('th', undefined, t))
  table.append(head)
  let usesContext = false
  grad.segments.forEach((s, i) => {
    const row = h('tr')
    const num = (v: number) => {
      const td = h('td', 'gr-num', v.toFixed(3))
      return td
    }
    const colorCell = (c: Rgba, type: number) => {
      const td = h('td')
      const eff = endpointColor(c, type)
      td.append(swatch(css(eff)), document.createTextNode(`${hexOf(eff)}  α ${eff[3].toFixed(2)}`))
      if (type) {
        usesContext = true
        td.append(document.createTextNode(` (${ENDPOINT_NAMES[type] ?? type})`))
      }
      return td
    }
    row.append(h('td', 'gr-num', String(i + 1)), num(s.left), num(s.middle), num(s.right), colorCell(s.leftColor, s.leftType), colorCell(s.rightColor, s.rightType), h('td', undefined, BLEND_NAMES[s.blend] ?? String(s.blend)), h('td', undefined, COLORING_NAMES[s.coloring] ?? String(s.coloring)))
    table.append(row)
  })
  page.append(h('h3', undefined, tr('구간', 'Segments')))
  const tw = h('div', 'gr-table-wrap')
  tw.append(table)
  page.append(tw)
  if (usesContext) {
    const notes = h('ul', 'gr-notes')
    notes.append(h('li', undefined, tr('전경색/배경색 끝점은 GIMP 기본값(전경 검정, 배경 흰색)으로 그렸습니다.', "Foreground/background endpoints are drawn with GIMP's defaults (black foreground, white background).")))
    page.append(notes)
  }
  toolbar.info([grad.name, tr(`구간 ${grad.segments.length}개`, `${grad.segments.length} segments`), formatBytes(ctx.bytes.byteLength)].filter(Boolean).join(' · '))
}

// ---- GPL -----------------------------------------------------------------------------------------

export function renderGpl(ctx: PreviewContext): void {
  const { tr, root, toolbar } = ctx
  const pal = parseGpl(new TextDecoder().decode(ctx.bytes))
  const page = h('div', 'gr-page')
  root.replaceChildren(h('style', undefined, CSS), page)
  page.append(h('h2', undefined, pal.name || tr('(이름 없음)', '(unnamed)')))
  const sub = [tr(`GIMP 팔레트 · 색 ${pal.entries.length}개`, `GIMP palette · ${pal.entries.length} colour${pal.entries.length === 1 ? '' : 's'}`)]
  if (pal.columns) sub.push(tr(`열 ${pal.columns}개`, `${pal.columns} columns`))
  page.append(h('p', 'gr-sub', sub.join(' · ')))
  if (pal.comments.length) {
    const c = h('ul', 'gr-notes')
    for (const t of pal.comments.slice(0, 20)) c.append(h('li', undefined, t))
    page.append(c)
  }
  if (!pal.entries.length) {
    page.append(h('p', undefined, tr('색이 없습니다.', 'No colours.')))
  } else {
    // GIMP's grid: the palette's own column count, scaled to the width
    const cols = pal.columns || Math.min(16, pal.entries.length)
    const chips = h('div', 'gr-chips')
    chips.style.gridTemplateColumns = `repeat(${cols}, minmax(0, ${cols > 16 ? '1fr' : '40px'}))`
    for (const e of pal.entries) {
      const chip = h('div', 'gr-chip')
      chip.style.background = hex(e.r, e.g, e.b)
      chip.title = `${e.name || hex(e.r, e.g, e.b)} ${hex(e.r, e.g, e.b)}`
      chips.append(chip)
    }
    page.append(h('h3', undefined, tr('견본', 'Swatches')), chips)
    const cards = h('div', 'gr-cards')
    for (const e of pal.entries.slice(0, 1024)) {
      const card = h('div', 'gr-card')
      const color = h('div')
      color.style.background = hex(e.r, e.g, e.b)
      const name = h('span', undefined, e.name || '—')
      name.title = e.name
      card.append(color, name, h('small', undefined, hex(e.r, e.g, e.b)))
      cards.append(card)
    }
    page.append(h('h3', undefined, tr('이름과 값', 'Names and values')), cards)
    const table = h('table', 'gr-table')
    const head = h('tr')
    for (const t of ['#', tr('색', 'Colour'), 'R', 'G', 'B', 'Hex', tr('이름', 'Name')]) head.append(h('th', undefined, t))
    table.append(head)
    pal.entries.forEach((e, i) => {
      const row = h('tr')
      const sw = h('td')
      sw.append(swatch(hex(e.r, e.g, e.b)))
      row.append(h('td', 'gr-num', String(i + 1)), sw, h('td', 'gr-num', String(e.r)), h('td', 'gr-num', String(e.g)), h('td', 'gr-num', String(e.b)), h('td', undefined, hex(e.r, e.g, e.b)), h('td', 'gr-name', e.name))
      table.append(row)
    })
    page.append(h('h3', undefined, tr('표', 'Table')))
    const tw = h('div', 'gr-table-wrap')
    tw.append(table)
    page.append(tw)
  }
  toolbar.info([pal.name, tr(`색 ${pal.entries.length}개`, `${pal.entries.length} colours`), formatBytes(ctx.bytes.byteLength)].filter(Boolean).join(' · '))
}
