/** Simulink models (.slx, .mdl): the block diagram drawn as SVG, one system at a time. Blocks sit at
 *  their stored Position with their names, ports and a short icon text (gain, constant, transfer
 *  function …); lines follow their stored points and branches. Subsystems open with a double click
 *  or the inspector's button and a breadcrumb leads back; a click on a block shows its parameters.
 *  The side panel shows the model information (release, solver settings), the thumbnail of an .slx,
 *  and the Stateflow charts. Nothing in the model runs. Read by sim/simulink.ts. */
import { formatBytes } from '../core/i18n.ts'
import { decodeText } from '../core/encoding.ts'
import { PreviewError, type PreviewContext } from '../core/types.ts'
import { h, objectUrl } from '../core/ui.ts'
import { isZip, listZip, readZipEntry } from './legacy/zip.ts'
import { allBlocks, readMdlText, readOpcModel, SimulinkError, type Rect, type SlBlock, type SlBranch, type SlEnd, type SlModel, type SlSystem } from './sim/simulink.ts'

const MAX_BYTES = 200 * 1024 * 1024
const SVG = 'http://www.w3.org/2000/svg'

const STYLE = `.fp-sl{position:absolute;inset:0;display:flex;flex-direction:column;overflow:hidden;font-size:12px}
.fp-sl-crumbs{display:flex;flex-wrap:wrap;gap:2px;align-items:center;padding:5px 10px;border-bottom:1px solid var(--orca-border,#ddd);background:var(--orca-card,#fafafa)}
.fp-sl-crumbs button{font:inherit;border:0;background:none;color:#2f6bff;cursor:pointer;padding:1px 4px;border-radius:4px}
.fp-sl-crumbs button[aria-current]{color:inherit;font-weight:600;cursor:default}
.fp-sl-main{flex:1 1 auto;min-height:0;display:flex}
.fp-sl-stage{flex:1 1 auto;min-width:0;position:relative;overflow:hidden;background:var(--orca-background,#fff);touch-action:none;cursor:grab}
.fp-sl-stage svg{position:absolute;inset:0;width:100%;height:100%}
.fp-sl-panel{flex:0 0 300px;overflow:auto;border-left:1px solid var(--orca-border,#ddd);background:var(--orca-card,#fafafa);padding:0 0 12px}
.fp-sl-panel h3{font-size:12px;margin:0;padding:8px 10px 4px;color:var(--orca-muted-foreground,#666);text-transform:uppercase;letter-spacing:.03em}
.fp-sl-panel dl{display:grid;grid-template-columns:max-content 1fr;gap:2px 10px;margin:0;padding:0 10px}
.fp-sl-panel dt{color:var(--orca-muted-foreground,#666)}.fp-sl-panel dd{margin:0;word-break:break-word}
.fp-sl-panel img{display:block;max-width:calc(100% - 20px);margin:4px 10px;border:1px solid var(--orca-border,#ddd);border-radius:4px}
.fp-sl-panel ul{margin:0;padding:0 10px 0 26px}.fp-sl-panel li{margin:2px 0;word-break:break-word}
.fp-sl-panel .hint{padding:2px 10px;color:var(--orca-muted-foreground,#666)}
.fp-sl-panel button{font:inherit;margin:4px 10px;cursor:pointer;color:var(--orca-secondary-foreground,inherit);background:var(--orca-secondary,#eee);border:1px solid var(--orca-border,#ccc);border-radius:var(--orca-radius,6px);padding:2px 10px}
.fp-sl-block rect,.fp-sl-block path.body,.fp-sl-block circle{fill:var(--orca-card,#fff);stroke:var(--orca-foreground,#222);stroke-width:1}
.fp-sl-block.sub rect{stroke-width:1.6}
.fp-sl-block.sel rect,.fp-sl-block.sel path.body,.fp-sl-block.sel circle{stroke:#2f6bff;stroke-width:2.4}
.fp-sl-block{cursor:pointer}
.fp-sl-block text{fill:var(--orca-foreground,#222);font:11px system-ui,sans-serif}
.fp-sl-block text.name{fill:var(--orca-foreground,#222)}
.fp-sl-line{fill:none;stroke:var(--orca-foreground,#333);stroke-width:1}
.fp-sl-dot{fill:var(--orca-foreground,#333)}
.fp-sl-port{fill:var(--orca-foreground,#333)}
@media (max-width:600px){.fp-sl-panel{position:absolute;right:0;top:0;bottom:0;width:min(300px,85%);z-index:2;box-shadow:-2px 0 8px rgba(0,0,0,.25)}}`

export async function render(ctx: PreviewContext): Promise<() => void> {
  const { tr, bytes } = ctx
  if (bytes.byteLength > MAX_BYTES) throw new PreviewError('too-large', tr(`파일이 너무 큽니다 (${formatBytes(bytes.byteLength)}).`, `This file is too large (${formatBytes(bytes.byteLength)}).`))
  let model: SlModel
  try {
    model = await readModel(bytes)
  } catch (e) {
    if (e instanceof SimulinkError) {
      throw new PreviewError(
        e.code,
        tr(`Simulink 모델로 읽을 수 없습니다: ${e.message}`, `This cannot be read as a Simulink model: ${e.message}`)
      )
    }
    throw e
  }
  return mount(ctx, model)
}

async function readModel(bytes: Uint8Array): Promise<SlModel> {
  if (isZip(bytes)) {
    let entries
    try {
      entries = listZip(bytes)
    } catch (e) {
      throw new SimulinkError('slx-zip', (e as Error).message)
    }
    const read = async (name: string) => {
      const e = entries.find((x) => x.name === name || x.name === `/${name}`)
      if (!e) return null
      try {
        return await readZipEntry(bytes, e)
      } catch {
        return null
      }
    }
    return readOpcModel(read, entries.map((e) => e.name.replace(/^\//, '')), 'slx')
  }
  const { text } = decodeText(bytes)
  if (/^__MWOPC_PACKAGE_BEGIN__/m.test(text)) {
    const { splitTextPackage } = await import('./sim/simulink.ts')
    const parts = splitTextPackage(text)
    return readOpcModel(async (n) => parts.get(n) ?? null, [...parts.keys()], 'mdl-package')
  }
  return readMdlText(text)
}

/** Port anchor of a block side: inputs on the left (right when flipped), outputs on the right. */
function portXY(b: SlBlock, out: boolean, port: string): [number, number] {
  const r = b.pos ?? [0, 0, 30, 30]
  const [l, t, rr, bb] = r
  const n = Number(port)
  if (!Number.isFinite(n)) {
    // enable / trigger / ifaction on top, state / connections on the bottom
    const top = /^(enable|trigger|ifaction|reset)/.test(port)
    return [(l + rr) / 2, top ? t : bb]
  }
  const count = Math.max(1, out ? b.ports.out : b.ports.in)
  const k = Math.min(n, count)
  const frac = (2 * k - 1) / (2 * count)
  let side: 'l' | 'r' | 't' | 'b'
  if (b.orientation === 'right') side = out ? 'r' : 'l'
  else if (b.orientation === 'left') side = out ? 'l' : 'r'
  else if (b.orientation === 'down') side = out ? 'b' : 't'
  else side = out ? 't' : 'b'
  if (side === 'l') return [l, t + (bb - t) * frac]
  if (side === 'r') return [rr, t + (bb - t) * frac]
  if (side === 't') return [l + (rr - l) * frac, t]
  return [l + (rr - l) * frac, bb]
}

function iconText(b: SlBlock): string {
  const p = (k: string) => b.params.find(([n]) => n === k)?.[1]
  switch (b.type) {
    case 'Gain':
      return p('Gain') ?? 'K'
    case 'Constant':
      return p('Value') ?? '1'
    case 'Integrator':
      return '1/s'
    case 'Derivative':
      return 'du/dt'
    case 'TransferFcn':
      return `${p('Numerator') ?? '[1]'} / ${p('Denominator') ?? '[1 1]'}`
    case 'Inport':
    case 'Outport':
      return p('Port') ?? '1'
    case 'Sum':
      return (p('Inputs') ?? '++').replace(/\|/g, '')
    case 'Product':
      return '×'
    case 'Step':
      return '⎍'
    case 'Scope':
      return '▭'
    case 'Saturate':
      return '⟋'
    case 'UnitDelay':
      return '1/z'
    case 'SubSystem':
      return b.chart ? (b.chart === 'Chart' ? 'Stateflow' : b.chart) : ''
    case 'Reference':
      return (p('SourceBlock') ?? '').split('/').pop() ?? ''
    case 'Mux':
    case 'Demux':
      return ''
    default:
      return b.type
  }
}

function mount(ctx: PreviewContext, model: SlModel): () => void {
  const { tr, root, toolbar, signal } = ctx
  root.replaceChildren()
  root.style.overflow = 'hidden'
  const wrap = h('div', 'fp-sl')
  const crumbs = h('nav', 'fp-sl-crumbs')
  crumbs.setAttribute('aria-label', tr('서브시스템 경로', 'Subsystem path'))
  const main = h('div', 'fp-sl-main')
  const stage = h('div', 'fp-sl-stage')
  const panel = h('div', 'fp-sl-panel')
  panel.setAttribute('role', 'complementary')
  main.append(stage, panel)
  wrap.append(h('style', undefined, STYLE), crumbs, main)
  root.append(wrap)

  const svg = document.createElementNS(SVG, 'svg')
  svg.setAttribute('role', 'img')
  stage.append(svg)
  let view = { x: 0, y: 0, w: 100, h: 100 }
  const setView = () => svg.setAttribute('viewBox', `${view.x} ${view.y} ${view.w} ${view.h}`)

  // navigation
  const path: { name: string; sys: SlSystem }[] = [{ name: model.name || tr('(모델)', '(model)'), sys: model.root }]
  let selected: SlBlock | null = null
  let bounds: Rect = [0, 0, 100, 100]

  const el = <K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>, parent?: Element): SVGElementTagNameMap[K] => {
    const e = document.createElementNS(SVG, tag)
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v))
    parent?.append(e)
    return e
  }

  const drawSystem = () => {
    const sys = path[path.length - 1].sys
    svg.replaceChildren()
    svg.dataset.system = path.map((p) => p.name).join('/')
    const defs = el('defs', {}, svg)
    const marker = el('marker', { id: 'fp-sl-arrow', viewBox: '0 0 10 10', refX: 9, refY: 5, markerWidth: 7, markerHeight: 7, orient: 'auto-start-reverse' }, defs)
    el('path', { d: 'M0,0 L10,5 L0,10 z', class: 'fp-sl-port' }, marker)
    // blocks without a position: a grid below the others
    const placed = sys.blocks.filter((b) => b.pos)
    let maxY = placed.reduce((m, b) => Math.max(m, b.pos![3]), 0)
    let gx = 0
    for (const b of sys.blocks) {
      if (b.pos) continue
      b.pos = [gx * 90 + 20, maxY + 40, gx * 90 + 70, maxY + 80]
      gx++
      if (gx > 10) {
        gx = 0
        maxY += 70
      }
    }
    const by = new Map(sys.blocks.map((b) => [b.key, b]))
    const lines = el('g', {}, svg)
    const blocks = el('g', {}, svg)
    let minX = Infinity
    let minY = Infinity
    let mxX = -Infinity
    let mxY = -Infinity
    const grow = (x: number, y: number) => {
      minX = Math.min(minX, x)
      minY = Math.min(minY, y)
      mxX = Math.max(mxX, x)
      mxY = Math.max(mxY, y)
    }
    const endXY = (e: SlEnd, out: boolean): [number, number] | null => {
      const b = by.get(e.block)
      return b ? portXY(b, out, e.port) : null
    }
    const polyline = (pts: [number, number][], arrow: boolean) => {
      if (pts.length < 2) return
      for (const p of pts) grow(p[0], p[1])
      el('polyline', { class: 'fp-sl-line', points: pts.map((p) => p.join(',')).join(' '), ...(arrow ? { 'marker-end': 'url(#fp-sl-arrow)' } : {}) }, lines)
    }
    const follow = (start: [number, number], rel: [number, number][]): [number, number][] => {
      const pts: [number, number][] = [start]
      let [x, y] = start
      for (const [dx, dy] of rel) {
        x += dx
        y += dy
        pts.push([x, y])
      }
      return pts
    }
    const branch = (start: [number, number], br: SlBranch[]) => {
      for (const b of br) {
        const pts = follow(start, b.points)
        const end = pts[pts.length - 1]
        const d = b.dst ? endXY(b.dst, false) : null
        if (d) pts.push(d)
        polyline(pts, !!d)
        if (b.branches.length) {
          el('circle', { class: 'fp-sl-dot', cx: end[0], cy: end[1], r: 2.5 }, lines)
          branch(end, b.branches)
        }
      }
    }
    for (const l of sys.lines) {
      const s = l.src ? endXY(l.src, true) : null
      if (!s) continue
      const pts = follow(s, l.points)
      const end = pts[pts.length - 1]
      const d = l.dst ? endXY(l.dst, false) : null
      if (d) pts.push(d)
      polyline(pts, !!d)
      if (l.branches.length) {
        el('circle', { class: 'fp-sl-dot', cx: end[0], cy: end[1], r: 2.5 }, lines)
        branch(end, l.branches)
      }
      if (l.name && pts.length >= 2) {
        const t = el('text', { x: (pts[0][0] + pts[1][0]) / 2, y: (pts[0][1] + pts[1][1]) / 2 - 3, 'font-size': 10, fill: 'currentColor', 'text-anchor': 'middle' }, lines)
        t.textContent = l.name
      }
    }
    for (const b of sys.blocks) {
      const [l, t, r, bt] = b.pos!
      const w = Math.max(1, r - l)
      const hgt = Math.max(1, bt - t)
      grow(l, t)
      grow(r, bt + (b.showName ? 16 : 0))
      const g = el('g', { class: `fp-sl-block${b.system ? ' sub' : ''}`, 'data-key': b.key, 'data-type': b.type, tabindex: 0, role: 'button', 'aria-label': `${b.type} ${b.name}` }, blocks)
      if (b.type === 'Gain') {
        const pts = b.orientation === 'left' ? `${r},${t} ${l},${(t + bt) / 2} ${r},${bt}` : `${l},${t} ${r},${(t + bt) / 2} ${l},${bt}`
        el('path', { class: 'body', d: `M${pts.replace(/ /g, ' L')} Z` }, g)
      } else if (b.type === 'Sum' && /round/.test(b.params.find(([k]) => k === 'IconShape')?.[1] ?? 'round')) {
        el('circle', { cx: l + w / 2, cy: t + hgt / 2, r: Math.min(w, hgt) / 2 }, g)
      } else {
        el('rect', { x: l, y: t, width: w, height: hgt, rx: b.type === 'Inport' || b.type === 'Outport' ? Math.min(w, hgt) / 3 : 1 }, g)
        if (b.type === 'Mux' || b.type === 'Demux') el('rect', { x: l, y: t, width: w, height: hgt, style: 'fill:var(--orca-foreground,#222)' }, g)
      }
      const icon = iconText(b)
      if (icon && w > 12 && hgt > 8) {
        const tx = el('text', { x: l + w / 2, y: t + hgt / 2 + 4, 'text-anchor': 'middle' }, g)
        const max = Math.max(3, Math.floor(w / 6.5))
        tx.textContent = icon.length > max ? icon.slice(0, max - 1) + '…' : icon
      }
      if (b.showName && b.name) {
        const nm = el('text', { class: 'name', x: l + w / 2, y: bt + 13, 'text-anchor': 'middle' }, g)
        nm.textContent = b.name.replace(/\n/g, ' ')
      }
      const title = el('title', {}, g)
      title.textContent = `${b.name} (${b.type})`
      g.addEventListener('click', () => select(b))
      g.addEventListener('dblclick', () => b.system && open(b))
      g.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') b.system ? open(b) : select(b)
      })
    }
    if (!Number.isFinite(minX)) {
      minX = minY = 0
      mxX = mxY = 100
    }
    bounds = [minX, minY, mxX, mxY]
    fit()
    renderCrumbs()
    renderInspector()
    toolbar.info(
      [
        model.format === 'slx' ? 'SLX' : model.format === 'mdl-package' ? tr('MDL (OPC 텍스트 패키지)', 'MDL (OPC text package)') : 'MDL',
        model.name || tr('(이름 없음)', '(unnamed)'),
        tr(`블록 ${sys.blocks.length} / 전체 ${model.blockCount}`, `${sys.blocks.length} blocks here · ${model.blockCount} in total`),
        formatBytes(ctx.bytes.byteLength)
      ].join(' · ')
    )
  }
  const fit = () => {
    const [x0, y0, x1, y1] = bounds
    const pad = Math.max(20, (x1 - x0 + y1 - y0) * 0.04)
    const r = stage.getBoundingClientRect()
    const aspect = r.width > 0 && r.height > 0 ? r.width / r.height : 1.6
    let w = x1 - x0 + 2 * pad
    let hh = y1 - y0 + 2 * pad
    if (w / hh > aspect) hh = w / aspect
    else w = hh * aspect
    view = { x: (x0 + x1) / 2 - w / 2, y: (y0 + y1) / 2 - hh / 2, w, h: hh }
    setView()
  }
  const open = (b: SlBlock) => {
    if (!b.system) return
    path.push({ name: b.name, sys: b.system })
    selected = null
    drawSystem()
  }
  const select = (b: SlBlock | null) => {
    selected = b
    for (const g of svg.querySelectorAll('.fp-sl-block')) g.classList.toggle('sel', !!b && (g as SVGGElement).dataset.key === b.key)
    renderInspector()
  }
  const renderCrumbs = () => {
    crumbs.replaceChildren()
    path.forEach((p, i) => {
      if (i) crumbs.append(document.createTextNode('›'))
      const b = h('button', undefined, p.name || '?')
      b.type = 'button'
      if (i === path.length - 1) b.setAttribute('aria-current', 'page')
      else
        b.addEventListener('click', () => {
          path.length = i + 1
          selected = null
          drawSystem()
        })
      crumbs.append(b)
    })
  }

  // panel
  const inspector = h('div')
  const renderInspector = () => {
    inspector.replaceChildren()
    inspector.append(h('h3', undefined, tr('블록', 'Block')))
    if (!selected) {
      inspector.append(h('div', 'hint', tr('블록을 누르면 파라미터를 보여 줍니다. 서브시스템은 두 번 눌러 엽니다.', 'Click a block to see its parameters; double-click a subsystem to open it.')))
      return
    }
    const b = selected
    const dl = h('dl')
    const row = (k: string, v: string) => dl.append(h('dt', undefined, k), h('dd', undefined, v.length > 400 ? v.slice(0, 400) + '…' : v))
    row(tr('이름', 'Name'), b.name)
    row(tr('종류', 'Type'), b.type + (b.chart ? ` · ${b.chart}` : ''))
    if (b.sid) row('SID', b.sid)
    if (b.pos) row('Position', `[${b.pos.join(', ')}]`)
    row(tr('포트', 'Ports'), `${b.ports.in} in · ${b.ports.out} out${b.ports.special ? ` · ${b.ports.special} special` : ''}`)
    for (const [k, v] of b.params) if (!/^(Name|BlockType|SID|Position|Ports|ZOrder)$/.test(k)) row(k, v)
    inspector.append(dl)
    if (b.system) {
      const btn = h('button', undefined, tr(`서브시스템 열기 (블록 ${b.system.blocks.length})`, `Open subsystem (${b.system.blocks.length} blocks)`))
      btn.type = 'button'
      btn.className = 'fp-sl-open'
      btn.addEventListener('click', () => open(b))
      inspector.append(btn)
    }
  }
  panel.append(inspector)
  {
    panel.append(h('h3', undefined, model.kind === 'library' ? tr('라이브러리', 'Library') : tr('모델', 'Model')))
    const dl = h('dl')
    const row = (k: string, v: string) => dl.append(h('dt', undefined, k), h('dd', undefined, v))
    row(tr('이름', 'Name'), model.name || '?')
    row(tr('형식', 'Format'), model.format === 'slx' ? 'SLX (OPC zip)' : model.format === 'mdl-package' ? 'MDL (OPC text package)' : 'MDL (text)')
    row(tr('블록', 'Blocks'), String(model.blockCount))
    for (const [k, v] of model.info) row(k, v)
    panel.append(dl)
    if (model.thumbnail?.length) {
      const img = h('img')
      img.alt = tr('모델 썸네일', 'Model thumbnail')
      img.src = objectUrl(model.thumbnail, 'image/png', signal)
      panel.append(h('h3', undefined, tr('썸네일', 'Thumbnail')), img)
    }
    if (model.charts.length) {
      panel.append(h('h3', undefined, tr(`Stateflow 차트 (${model.charts.length})`, `Stateflow charts (${model.charts.length})`)))
      const ul = h('ul')
      for (const c of model.charts) {
        const li = h('li', undefined, `${c.name} — ${c.type}: ${tr(`상태 ${c.states.length} · 전이 ${c.transitions} · 데이터 ${c.data.length}`, `${c.states.length} states · ${c.transitions} transitions · ${c.data.length} data`)}`)
        if (c.states.length) li.title = c.states.join(', ')
        ul.append(li)
      }
      panel.append(ul, h('div', 'hint', tr('차트 그림은 그리지 않고 목록만 보여 줍니다.', 'Charts are listed, not drawn.')))
    }
    const types = new Map<string, number>()
    for (const { block } of allBlocks(model.root)) types.set(block.type, (types.get(block.type) ?? 0) + 1)
    if (types.size) {
      panel.append(h('h3', undefined, tr('블록 종류', 'Block types')))
      const ul = h('ul')
      for (const [t, n] of [...types].sort((a, b) => b[1] - a[1]).slice(0, 40)) ul.append(h('li', undefined, `${t} × ${n}`))
      panel.append(ul)
    }
    if (model.notes.length) {
      panel.append(h('h3', undefined, tr(`알림 ${model.notes.length}`, `Notes ${model.notes.length}`)))
      const ul = h('ul')
      for (const n of model.notes.slice(0, 100)) ul.append(h('li', undefined, n))
      panel.append(ul)
    }
  }

  // pan and zoom on the SVG view box
  let drag: { x: number; y: number; vx: number; vy: number } | null = null
  stage.addEventListener(
    'pointerdown',
    (e) => {
      if ((e.target as Element).closest('.fp-sl-block')) return
      drag = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y }
      stage.setPointerCapture(e.pointerId)
    },
    { signal }
  )
  stage.addEventListener(
    'pointermove',
    (e) => {
      if (!drag) return
      const r = stage.getBoundingClientRect()
      const s = view.w / Math.max(1, r.width)
      view.x = drag.vx - (e.clientX - drag.x) * s
      view.y = drag.vy - (e.clientY - drag.y) * s
      setView()
    },
    { signal }
  )
  stage.addEventListener('pointerup', () => (drag = null), { signal })
  stage.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault()
      const r = stage.getBoundingClientRect()
      const k = Math.exp(Math.sign(e.deltaY) * 0.12)
      const fx = (e.clientX - r.left) / Math.max(1, r.width)
      const fy = (e.clientY - r.top) / Math.max(1, r.height)
      const nw = Math.min(1e6, Math.max(10, view.w * k))
      const nh = (view.h * nw) / view.w
      view = { x: view.x + (view.w - nw) * fx, y: view.y + (view.h - nh) * fy, w: nw, h: nh }
      setView()
    },
    { signal, passive: false }
  )
  const zoomBy = (k: number) => {
    const nw = view.w * k
    const nh = view.h * k
    view = { x: view.x + (view.w - nw) / 2, y: view.y + (view.h - nh) / 2, w: nw, h: nh }
    setView()
  }
  toolbar.button({ label: '⤢', title: tr('화면에 맞추기', 'Fit to view'), onClick: fit })
  toolbar.button({ label: '−', title: tr('축소', 'Zoom out'), onClick: () => zoomBy(1.25) })
  toolbar.button({ label: '+', title: tr('확대', 'Zoom in'), onClick: () => zoomBy(0.8) })
  toolbar.button({
    label: '↑',
    title: tr('상위 시스템으로', 'Up to the parent system'),
    onClick: () => {
      if (path.length > 1) {
        path.pop()
        selected = null
        drawSystem()
      }
    }
  })
  const panelBtn = toolbar.button({
    label: '☰',
    title: tr('정보 패널', 'Information panel'),
    onClick: () => {
      panel.hidden = !panel.hidden
      panelBtn.setAttribute('aria-pressed', String(!panel.hidden))
    }
  })
  if (ctx.compact) panel.hidden = true
  panelBtn.setAttribute('aria-pressed', String(!panel.hidden))
  const ro = new ResizeObserver(() => fit())
  ro.observe(stage)
  drawSystem()
  return () => ro.disconnect()
}
