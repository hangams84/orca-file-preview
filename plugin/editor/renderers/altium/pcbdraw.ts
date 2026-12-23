/** SVG drawing of an Altium board or footprint: one group per layer (class from the layer id, so the layer
 *  panel and the theme only restyle), copper grouped by net (net highlight), holes on top, hover and click
 *  targets. World units: mil, y down. */
import type { ThemeName } from '../../core/types.ts'
import { layerInfo, L_BOTTOM, L_MULTI, L_TOP, type Component, type Pad, type PcbLayer, type Prims } from './pcb.ts'
import { arcPoints, Box, esc, fmt, pathD, type Pt } from './svg.ts'

export const layerCls = (id: number | string): string => `al-L${id}`

const DARK: Record<string, string> = {
  background: '#000000',
  top: '#ff0000',
  bottom: '#3c64ff',
  topOverlay: '#ffff00',
  bottomOverlay: '#a0a000',
  topPaste: '#808080',
  bottomPaste: '#800000',
  topSolder: '#800080',
  bottomSolder: '#ff00ff',
  multi: '#c0c0c0',
  keepout: '#ff00ff',
  drill: '#ff002a',
  outline: '#e0e0e0',
  hole: '#000000',
  hl: '#ffffff'
}
const LIGHT: Record<string, string> = {
  background: '#fbfbf8',
  top: '#d00000',
  bottom: '#1f4fe0',
  topOverlay: '#9a8a00',
  bottomOverlay: '#6a6a00',
  topPaste: '#707070',
  bottomPaste: '#800000',
  topSolder: '#800080',
  bottomSolder: '#c000c0',
  multi: '#8a8a8a',
  keepout: '#c000c0',
  drill: '#c00020',
  outline: '#303030',
  hole: '#fbfbf8',
  hl: '#0a84ff'
}
const MID = ['#ffb000', '#00c000', '#00c0c0', '#c08000', '#8080ff', '#ff80c0', '#80c000', '#c0c080']
const PLANE = ['#008000', '#c06000', '#00a0a0', '#a000a0', '#808000', '#0080c0']
const MECH = ['#ff00ff', '#c000c0', '#00a000', '#a0a000', '#00a0a0', '#a000a0', '#a06000', '#0060c0', '#808080', '#c08080', '#80a0c0', '#c0a060', '#60c060', '#c060c0', '#6060c0', '#a0a0a0']

export function pcbPalette(theme: ThemeName): Record<string, string> {
  return theme === 'light' ? LIGHT : DARK
}

export function layerColor(theme: ThemeName, id: number): string {
  const t = pcbPalette(theme)
  if (id === L_TOP) return t.top
  if (id === L_BOTTOM) return t.bottom
  if (id >= 2 && id <= 31) return MID[(id - 2) % MID.length]
  if (id === 33) return t.topOverlay
  if (id === 34) return t.bottomOverlay
  if (id === 35) return t.topPaste
  if (id === 36) return t.bottomPaste
  if (id === 37) return t.topSolder
  if (id === 38) return t.bottomSolder
  if (id >= 39 && id <= 54) return PLANE[(id - 39) % PLANE.length]
  if (id === 56) return t.keepout
  if (id === 55 || id === 73) return t.drill
  if (id >= 57 && id <= 72) return MECH[(id - 57) % MECH.length]
  if (id === L_MULTI) return t.multi
  return t.multi
}

export function layerOpacity(id: number): number | undefined {
  if (id === 37 || id === 38) return 0.4
  if (id === 35 || id === 36) return 0.6
  return undefined
}

/** Order of layer groups, bottom first (from the top) or top first (flipped). */
export function drawOrder(layers: PcbLayer[], flipped: boolean): number[] {
  const rank = (l: PcbLayer): number => {
    const base: Record<string, number> = { mech: 0, other: 1 }
    if (l.kind === 'mech') return 0
    const top = !flipped
    const sideRank = (side: string, a: number, b: number) => (side === 'top' ? (top ? b : a) : side === 'bottom' ? (top ? a : b) : (a + b) / 2)
    // each side's mask, paste and overlay sit over that side's copper
    if (l.kind === 'overlay') return sideRank(l.side, 13, 60)
    if (l.kind === 'solder') return sideRank(l.side, 12, 59)
    if (l.kind === 'paste') return sideRank(l.side, 11, 58)
    if (l.kind === 'copper') return l.side === 'inner' ? 20 + (top ? -1 : 1) * (l.id / 100) : sideRank(l.side, 10, 50)
    if (l.kind === 'plane') return 30
    if (l.kind === 'multi') return 55
    return base[l.kind] ?? 70
  }
  return [...layers].sort((a, b) => rank(a) - rank(b)).map((l) => l.id)
}

export interface PcbHit {
  kind: 'pad' | 'via' | 'track' | 'component' | 'region'
  box: Box
  seg?: [number, number, number, number, number]
  title: string
  lines: string[]
  comp?: number
  net?: number
  d?: string
}

export interface PcbDrawing {
  /** SVG of each layer group by layer id. */
  groups: Map<number, string>
  /** Holes, outline and cut-outs (drawn last). */
  extra: string
  bounds: Box
  hits: PcbHit[]
  compBoxes: Map<number, Box>
}

class LayerOut {
  byNet = new Map<number, string[]>()
  push(net: number, s: string) {
    let a = this.byNet.get(net)
    if (!a) this.byNet.set(net, (a = []))
    a.push(s)
  }
}

const Y = (y: number) => -y

function padPath(shape: number, w: number, h: number, radiusPct: number): string {
  const hw = w / 2
  const hh = h / 2
  if (shape === 1) {
    if (Math.abs(w - h) < 1e-6) return `M${fmt(-hw)} 0a${fmt(hw)} ${fmt(hw)} 0 1 0 ${fmt(w)} 0a${fmt(hw)} ${fmt(hw)} 0 1 0 ${fmt(-w)} 0Z`
    if (w > h) return `M${fmt(-hw + hh)} ${fmt(-hh)}H${fmt(hw - hh)}a${fmt(hh)} ${fmt(hh)} 0 0 1 0 ${fmt(h)}H${fmt(-hw + hh)}a${fmt(hh)} ${fmt(hh)} 0 0 1 0 ${fmt(-h)}Z`
    return `M${fmt(-hw)} ${fmt(-hh + hw)}a${fmt(hw)} ${fmt(hw)} 0 0 1 ${fmt(w)} 0V${fmt(hh - hw)}a${fmt(hw)} ${fmt(hw)} 0 0 1 ${fmt(-w)} 0Z`
  }
  if (shape === 3) {
    const c = Math.min(w, h) / 4
    return pathD(
      [
        [-hw + c, -hh],
        [hw - c, -hh],
        [hw, -hh + c],
        [hw, hh - c],
        [hw - c, hh],
        [-hw + c, hh],
        [-hw, hh - c],
        [-hw, -hh + c]
      ],
      true
    )
  }
  if (shape === 9) {
    const r = (Math.min(w, h) / 2) * Math.min(Math.max(radiusPct, 0), 100) / 100
    return `M${fmt(-hw + r)} ${fmt(-hh)}H${fmt(hw - r)}a${fmt(r)} ${fmt(r)} 0 0 1 ${fmt(r)} ${fmt(r)}V${fmt(hh - r)}a${fmt(r)} ${fmt(r)} 0 0 1 ${fmt(-r)} ${fmt(r)}H${fmt(-hw + r)}a${fmt(r)} ${fmt(r)} 0 0 1 ${fmt(-r)} ${fmt(-r)}V${fmt(-hh + r)}a${fmt(r)} ${fmt(r)} 0 0 1 ${fmt(r)} ${fmt(-r)}Z`
  }
  return `M${fmt(-hw)} ${fmt(-hh)}H${fmt(hw)}V${fmt(hh)}H${fmt(-hw)}Z`
}

const xf = (x: number, y: number, rot: number) => `translate(${fmt(x)} ${fmt(Y(y))})${rot ? ` rotate(${fmt(-rot)})` : ''}`

function rotBox(b: Box, x: number, y: number, w: number, h: number, rot: number): void {
  const a = (rot * Math.PI) / 180
  const c = Math.abs(Math.cos(a))
  const s = Math.abs(Math.sin(a))
  const ew = (w * c + h * s) / 2
  const eh = (w * s + h * c) / 2
  b.add(x - ew, Y(y) - eh)
  b.add(x + ew, Y(y) + eh)
}

export interface DrawPcbOptions {
  components?: Component[]
  nets?: string[]
  outline?: Pt[]
  tr(ko: string, en: string): string
}

export function drawPcb(p: Prims, opts: DrawPcbOptions): PcbDrawing {
  const layers = new Map<number, LayerOut>()
  const L = (id: number) => {
    let l = layers.get(id)
    if (!l) layers.set(id, (l = new LayerOut()))
    return l
  }
  const holes: string[] = []
  const bounds = new Box()
  const hits: PcbHit[] = []
  const compBoxes = new Map<number, Box>()
  const cbox = (c: number) => {
    if (c < 0) return null
    let b = compBoxes.get(c)
    if (!b) compBoxes.set(c, (b = new Box()))
    return b
  }
  const netName = (n: number) => (n >= 0 ? opts.nets?.[n] ?? `#${n}` : '')
  const comps = opts.components ?? []
  const tr = opts.tr

  // pours and fills under the tracks of their layer
  for (const f of p.fills) {
    const w = Math.abs(f.x2 - f.x1)
    const h = Math.abs(f.y2 - f.y1)
    const cx = (f.x1 + f.x2) / 2
    const cy = (f.y1 + f.y2) / 2
    L(f.layer).push(f.net, `<path class="f" transform="${xf(cx, cy, f.rot)}" d="M${fmt(-w / 2)} ${fmt(-h / 2)}h${fmt(w)}v${fmt(h)}h${fmt(-w)}Z"/>`)
    const b = new Box()
    rotBox(b, cx, cy, w, h, f.rot)
    bounds.addBox(b)
    cbox(f.comp)?.addBox(b)
  }
  for (const r of p.regions) {
    if (r.outline.length < 3) continue
    let d = pathD(r.outline.map(([x, y]): Pt => [x, Y(y)]), true)
    for (const h of r.holes) d += pathD(h.map(([x, y]): Pt => [x, Y(y)]), true)
    const b = new Box()
    for (const q of r.outline) b.add(q[0], Y(q[1]))
    if (r.cutout) {
      L(-1).push(-1, `<path class="cut" d="${d}"/>`)
      continue
    }
    L(r.layer).push(r.net, `<path class="f" fill-rule="evenodd" d="${d}"/>`)
    bounds.addBox(b)
    cbox(r.comp)?.addBox(b)
  }
  for (const t of p.tracks) {
    const d = `M${fmt(t.x1)} ${fmt(Y(t.y1))}L${fmt(t.x2)} ${fmt(Y(t.y2))}`
    L(t.layer).push(t.net, `<path class="s" d="${d}" stroke-width="${fmt(Math.max(t.w, 0.1))}"/>`)
    const b = new Box()
    b.add(t.x1, Y(t.y1), t.w / 2)
    b.add(t.x2, Y(t.y2), t.w / 2)
    bounds.addBox(b)
    cbox(t.comp)?.addBox(b)
    if (layerInfo(t.layer).kind === 'copper') hits.push({ kind: 'track', box: b, seg: [t.x1, Y(t.y1), t.x2, Y(t.y2), t.w / 2], title: netName(t.net) || tr('트랙', 'Track'), lines: [`${layerInfo(t.layer).name} · ${tr('폭', 'width')} ${fmtMil(t.w)}`], net: t.net, d })
  }
  for (const a of p.arcs) {
    const pts = arcPoints(a.x, a.y, a.r, a.r, a.sa, Math.abs(a.ea - a.sa) < 1e-9 ? a.sa + 360 : a.ea).map(([x, y]): Pt => [x, Y(y)])
    const d = pathD(pts)
    L(a.layer).push(a.net, `<path class="s" d="${d}" stroke-width="${fmt(Math.max(a.w, 0.1))}"/>`)
    const b = new Box()
    for (const q of pts) b.add(q[0], q[1], a.w / 2)
    bounds.addBox(b)
    cbox(a.comp)?.addBox(b)
  }
  const padLabel = (pad: Pad) => {
    const comp = comps[pad.comp]
    return comp ? `${comp.designator}.${pad.name}` : pad.name || tr('패드', 'Pad')
  }
  for (const pad of p.pads) {
    const multi = pad.layer === L_MULTI
    const idx = multi ? 0 : pad.layer === L_BOTTOM ? 2 : 0
    const [w, h] = pad.size[idx][0] > 0 ? pad.size[idx] : pad.size[0]
    const d = padPath(pad.shape[idx] || pad.shape[0], w, h, pad.radius[idx])
    L(pad.layer).push(pad.net, `<path class="f" transform="${xf(pad.x, pad.y, pad.rot)}" d="${d}"/>`)
    if (multi && pad.size[2][0] > 0 && (pad.size[2][0] !== w || pad.size[2][1] !== h || pad.shape[2] !== pad.shape[0])) {
      L(L_BOTTOM).push(pad.net, `<path class="f" transform="${xf(pad.x, pad.y, pad.rot)}" d="${padPath(pad.shape[2], pad.size[2][0], pad.size[2][1], pad.radius[2])}"/>`)
    }
    const b = new Box()
    rotBox(b, pad.x, pad.y, w, h, pad.rot)
    bounds.addBox(b)
    cbox(pad.comp)?.addBox(b)
    if (pad.hole > 0) {
      if (pad.holeShape === 2 && pad.slot > pad.hole) holes.push(`<path transform="${xf(pad.x, pad.y, pad.rot + pad.slotRot)}" d="${padPath(1, pad.slot, pad.hole, 0)}"/>`)
      else if (pad.holeShape === 1) holes.push(`<path transform="${xf(pad.x, pad.y, pad.rot)}" d="${padPath(2, pad.hole, pad.hole, 0)}"/>`)
      else holes.push(`<circle cx="${fmt(pad.x)}" cy="${fmt(Y(pad.y))}" r="${fmt(pad.hole / 2)}"/>`)
    }
    const lines = [
      pad.net >= 0 ? `${tr('넷', 'Net')}: ${netName(pad.net)}` : tr('넷 없음', 'No net'),
      `${layerInfo(pad.layer).name} · ${fmtMil(w)} × ${fmtMil(h)} ${shapeName(pad.shape[idx], tr)}`,
      pad.hole > 0 ? `${tr('홀', 'Hole')} ${fmtMil(pad.hole)}${pad.plated ? '' : tr(' (비도금)', ' (non-plated)')}` : ''
    ].filter(Boolean)
    hits.push({ kind: 'pad', box: b, title: padLabel(pad), lines, comp: pad.comp >= 0 ? pad.comp : undefined, net: pad.net, d: `M${fmt(b.x0)} ${fmt(b.y0)}H${fmt(b.x1)}V${fmt(b.y1)}H${fmt(b.x0)}Z` })
  }
  for (const v of p.vias) {
    L(L_MULTI).push(v.net, `<circle class="f" cx="${fmt(v.x)}" cy="${fmt(Y(v.y))}" r="${fmt(v.d / 2)}"/>`)
    if (v.hole > 0) holes.push(`<circle cx="${fmt(v.x)}" cy="${fmt(Y(v.y))}" r="${fmt(v.hole / 2)}"/>`)
    const b = new Box()
    b.add(v.x, Y(v.y), v.d / 2)
    bounds.addBox(b)
    hits.push({ kind: 'via', box: b, title: netName(v.net) || tr('비아', 'Via'), lines: [`${tr('비아', 'Via')} ${fmtMil(v.d)} / ${tr('홀', 'hole')} ${fmtMil(v.hole)}`, `${layerInfo(v.from).name} → ${layerInfo(v.to).name}`], net: v.net })
  }
  for (const t of p.texts) {
    const comp = comps[t.comp]
    if (comp && t.isDesignator && !comp.nameOn) continue
    if (comp && t.isComment && !comp.commentOn) continue
    let s = t.text
    if (/^\.designator$/i.test(s)) s = comp?.designator ?? s
    else if (/^\.comment$/i.test(s)) s = comp ? comp.comment || comp.libRef || s : s
    if (!s) continue
    const size = t.h * (t.trueType ? 1.15 : 1.3)
    const lines = s.split(/\r?\n/)
    const fam = t.trueType && t.font ? `'${t.font.replace(/['"<>&;]/g, '')}', sans-serif` : "'Arial', 'Helvetica', sans-serif"
    let out = `<text class="t" transform="${xf(t.x, t.y, t.rot)}${t.mirror ? ' scale(-1 1)' : ''}" font-size="${fmt(size)}" font-family="${esc(fam)}">`
    lines.forEach((l, i) => (out += `<tspan x="0" y="${fmt(-(lines.length - 1 - i) * t.h * 1.4)}">${esc(l)}</tspan>`))
    L(t.layer).push(-1, out + '</text>')
    const b = new Box()
    const w = Math.max(...lines.map((l) => l.length)) * t.h * 0.75
    const hh = t.h * 1.4 * lines.length
    const a = (t.rot * Math.PI) / 180
    const dir = t.mirror ? -1 : 1
    for (const [lx, ly] of [
      [0, 0],
      [w * dir, 0],
      [0, hh],
      [w * dir, hh]
    ])
      b.add(t.x + lx * Math.cos(a) - ly * Math.sin(a), Y(t.y + lx * Math.sin(a) + ly * Math.cos(a)))
    bounds.addBox(b)
  }
  // board outline
  let outline = ''
  if (opts.outline && opts.outline.length > 2) {
    const pts = opts.outline.map(([x, y]): Pt => [x, Y(y)])
    outline = `<path class="s" d="${pathD(pts, true)}" stroke-width="1"/>`
    const b = new Box()
    for (const q of pts) b.add(q[0], q[1])
    bounds.addBox(b)
  }
  // component hits (after the pads, so pads win)
  for (const [ci, b] of compBoxes) {
    const comp = comps[ci]
    if (!comp || b.empty) continue
    hits.push({
      kind: 'component',
      box: b,
      title: comp.designator || comp.pattern,
      lines: [comp.pattern, comp.comment, comp.description, `${comp.layer === 'BOTTOM' ? tr('뒷면', 'Bottom') : tr('앞면', 'Top')} · ${fmtMil(comp.x)}, ${fmtMil(comp.y)} · ${fmt(comp.rot)}°`].filter(Boolean),
      comp: ci,
      d: `M${fmt(b.x0)} ${fmt(b.y0)}H${fmt(b.x1)}V${fmt(b.y1)}H${fmt(b.x0)}Z`
    })
  }
  // serialise
  const groups = new Map<number, string>()
  for (const [id, l] of layers) {
    if (id === -1) continue
    let s = ''
    for (const [net, items] of l.byNet) s += net >= 0 ? `<g data-n="${net}">${items.join('')}</g>` : items.join('')
    groups.set(id, `<g class="${layerCls(id)}">${s}</g>`)
  }
  const cut = layers.get(-1)
  const extra = `<g class="${layerCls('holes')}">${holes.join('')}</g><g class="${layerCls('outline')}">${outline}${cut ? [...cut.byNet.values()].flat().join('') : ''}</g>`
  return { groups, extra, bounds, hits, compBoxes }
}

/** Joins the layer groups in drawing order. */
export function pcbSvg(d: PcbDrawing, order: number[]): string {
  const g = d.groups
  let s = ''
  for (const id of order) s += g.get(id) ?? ''
  for (const [id, v] of g) if (!order.includes(id)) s += v
  return s + d.extra
}

export function fmtMil(v: number): string {
  const mm = v * 0.0254
  return `${Math.round(v * 100) / 100} mil (${Math.round(mm * 1000) / 1000} mm)`
}

function shapeName(n: number, tr: (ko: string, en: string) => string): string {
  return n === 1 ? tr('원형', 'round') : n === 2 ? tr('사각', 'rectangular') : n === 3 ? tr('팔각', 'octagonal') : n === 9 ? tr('둥근 사각', 'rounded rectangle') : ''
}

/** Stylesheet: colours per layer, hidden layers, net highlight. */
export function pcbCss(theme: ThemeName, layers: PcbLayer[], hidden: Set<string>, net: number | null): string {
  const t = pcbPalette(theme)
  let s = ''
  for (const l of layers) {
    const c = layerColor(theme, l.id)
    const op = layerOpacity(l.id)
    s += `.${layerCls(l.id)}{fill:${c};stroke:${c};color:${c}${op != null ? `;opacity:${op}` : ''}${hidden.has(String(l.id)) ? ';display:none' : ''}}`
  }
  s += `.${layerCls('holes')}{fill:${t.hole};stroke:none${hidden.has('holes') ? ';display:none' : ''}}`
  s += `.${layerCls('outline')}{stroke:${t.outline};fill:none${hidden.has('outline') ? ';display:none' : ''}}`
  s += `.${layerCls('outline')} .cut{stroke-dasharray:6 4;stroke-width:1;fill:none}`
  s += '.kc-stage path.s{fill:none;stroke-linecap:round;stroke-linejoin:round}.kc-stage path.f,.kc-stage circle.f{stroke:none}.kc-stage text.t{stroke:none}'
  if (net != null) s += `.kc-stage g[data-n]{opacity:.18}.kc-stage g[data-n="${net}"]{opacity:1}`
  s += `.kc-hl{stroke:${t.hl}}`
  return s
}
