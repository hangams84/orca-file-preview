/** Altium schematics (.SchDoc, .SchDot; binary OLE/CFB or the ASCII save format) and the symbol drawing
 *  shared with schematic libraries: the record tree, an SVG drawing in 10-mil units (y down), hover and
 *  click targets, the component list and the nets of a sheet. */
import { unzlibSync } from '../../../vendor/zip.js'
import { isCfb, readCfb } from '../legacy/cfb.ts'
import { AltiumError, bool, color, coord, int, overlineRuns, plain, readSchAscii, readSchStream, real, recColor, str, type Rec } from './records.ts'
import { arcPoints, Box, esc, fmt, pathD, Svg, type Pt } from './svg.ts'

export interface SchFont {
  name: string
  size: number
  bold: boolean
  italic: boolean
  underline: boolean
}

export interface SchModel {
  header: Map<string, string> | null
  records: Rec[]
  /** Children by owner index. */
  kids: Rec[][]
  sheet: Rec | null
  fonts: SchFont[]
  systemFont: number
  /** Embedded images by lower-case file name (and base name). */
  images: Map<string, Uint8Array>
  ascii: boolean
  truncated: boolean
  /** The file is a library (its records are symbols, not a sheet). */
  library: boolean
}

const BASE = (p: string) => p.replace(/\\/g, '/').split('/').pop()!.toLowerCase()

/** Reads a schematic document from its bytes (CFB or ASCII). */
export function readSchematic(bytes: Uint8Array): SchModel {
  if (isCfb(bytes)) {
    let cfb
    try {
      cfb = readCfb(bytes)
    } catch (e) {
      throw new AltiumError('damaged', (e as Error).message)
    }
    const fh = cfb.stream('FileHeader')
    if (!fh) throw new AltiumError('not-altium', 'no FileHeader stream')
    const main = readSchStream(fh)
    const head = main.header?.get('HEADER') ?? ''
    if (!/schematic|protel/i.test(head) && !main.records.length) throw new AltiumError('not-altium', 'no schematic records')
    const library = /library/i.test(head)
    const records = main.records
    let truncated = main.truncated
    // The Additional stream continues the record list (harnesses and other newer objects).
    const add = cfb.stream('Additional')
    if (add) {
      const extra = readSchStream(add)
      truncated ||= extra.truncated
      const base = records.length
      for (const r of extra.records) {
        r.index = base + r.index
        if (r.props.has('OWNERINDEX') && bool(r, 'OWNERINDEXADDITIONALLIST')) r.props.set('OWNERINDEX', String(int(r, 'OWNERINDEX') + base))
        records.push(r)
      }
    }
    const images = new Map<string, Uint8Array>()
    const storage = cfb.stream('Storage')
    if (storage) readImages(storage, images)
    return finish(main.header, records, images, false, truncated, library)
  }
  // ASCII: Windows-1252 text unless it is valid UTF-8.
  let text: string
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    text = new TextDecoder('windows-1252').decode(bytes)
  }
  text = text.replace(/^\uFEFF/, '')
  if (!/^\s*\|?HEADER=/i.test(text) && !/^\s*\|RECORD=/i.test(text)) throw new AltiumError('not-altium', 'not an Altium schematic')
  const { header, records } = readSchAscii(text)
  if (!records.length) throw new AltiumError('empty', 'no records')
  return finish(header, records, new Map(), true, false, /library/i.test(header?.get('HEADER') ?? ''))
}

function readImages(d: Uint8Array, out: Map<string, Uint8Array>): void {
  const dv = new DataView(d.buffer, d.byteOffset, d.byteLength)
  let o = 0
  let first = true
  while (o + 4 <= d.length) {
    const word = dv.getUint32(o, true)
    const len = word & 0xffffff
    o += 4
    if (o + len > d.length) break
    const body = d.subarray(o, o + len)
    o += len
    if (first) {
      first = false
      if ((word >>> 24) === 0) continue
    }
    if (body[0] !== 0xd0) continue
    const n = body[1]
    const name = new TextDecoder('windows-1252').decode(body.subarray(2, 2 + n))
    const p = 2 + n
    if (p + 4 > body.length) continue
    const size = new DataView(body.buffer, body.byteOffset + p, 4).getUint32(0, true)
    const z = body.subarray(p + 4, p + 4 + size)
    try {
      const data = unzlibSync(z)
      out.set(name.toLowerCase(), data)
      out.set(BASE(name), data)
    } catch {
      // a damaged image is skipped (drawn as a placeholder)
    }
  }
}

export function finish(header: Map<string, string> | null, records: Rec[], images: Map<string, Uint8Array>, ascii: boolean, truncated: boolean, library: boolean): SchModel {
  const kids: Rec[][] = records.map(() => [])
  // Entries and labels of sheet symbols, C-code symbols and harness connectors without an owner index
  // (the Additional stream marks them OWNERINDEXADDITIONALLIST) follow their owner (depth-first order).
  let container = -1
  for (const r of records) {
    if (r.type === 15 || r.type === 215 || r.type === 220) container = r.index
    else if ((r.type === 16 || r.type === 216 || r.type === 217 || r.type === 221 || r.type === 222 || r.type === 223) && container >= 0) {
      const o = r.props.has('OWNERINDEX') ? int(r, 'OWNERINDEX', -1) : -1
      const owner = records[o]
      if (!owner || !(owner.type === 15 || owner.type === 215 || owner.type === 220)) r.props.set('OWNERINDEX', String(container))
    } else if (r.type !== 32 && r.type !== 33) container = -1
  }
  for (const r of records) {
    const o = r.props.has('OWNERINDEX') ? int(r, 'OWNERINDEX', -1) : -1
    if (o >= 0 && o < records.length && o !== r.index) kids[o].push(r)
  }
  const sheet = records.find((r) => r.type === 31) ?? null
  const fontSrc = sheet ?? (header && header.has('FONTIDCOUNT') ? { type: 0, props: header, index: -1 } : null)
  const fonts: SchFont[] = []
  if (fontSrc) {
    const n = Math.min(int(fontSrc, 'FONTIDCOUNT'), 1000)
    for (let i = 1; i <= n; i++)
      fonts[i] = {
        name: str(fontSrc, `FONTNAME${i}`, 'Times New Roman'),
        size: int(fontSrc, `SIZE${i}`, 10) || 10,
        bold: bool(fontSrc, `BOLD${i}`),
        italic: bool(fontSrc, `ITALIC${i}`),
        underline: bool(fontSrc, `UNDERLINE${i}`)
      }
  }
  const systemFont = fontSrc ? int(fontSrc, 'SYSTEMFONT', 1) || 1 : 1
  return { header, records, kids, sheet, fonts, systemFont, images, ascii, truncated, library }
}

// --------------------------------------------------------------------------------------- sheet sizes

/** Drawing area of the standard sheet styles, in 10-mil units (landscape). */
export const SHEET_SIZES: [string, number, number][] = [
  ['A4', 1150, 760],
  ['A3', 1550, 1110],
  ['A2', 2230, 1570],
  ['A1', 3150, 2230],
  ['A0', 4460, 3150],
  ['A', 950, 750],
  ['B', 1500, 950],
  ['C', 2000, 1500],
  ['D', 3200, 2000],
  ['E', 4200, 3200],
  ['Letter', 1100, 850],
  ['Legal', 1400, 850],
  ['Tabloid', 1700, 1100],
  ['OrCAD A', 990, 790],
  ['OrCAD B', 1540, 990],
  ['OrCAD C', 2060, 1560],
  ['OrCAD D', 3260, 2060],
  ['OrCAD E', 4280, 3280]
]

export function sheetSize(sheet: Rec | null): { name: string; w: number; h: number } {
  if (!sheet) return { name: '', w: 1150, h: 760 }
  if (bool(sheet, 'USECUSTOMSHEET')) {
    const w = coord(sheet, 'CUSTOMX') || 1150
    const h = coord(sheet, 'CUSTOMY') || 760
    return { name: 'Custom', w: Math.min(Math.max(w, 10), 200000), h: Math.min(Math.max(h, 10), 200000) }
  }
  const s = SHEET_SIZES[int(sheet, 'SHEETSTYLE')] ?? SHEET_SIZES[0]
  const portrait = int(sheet, 'WORKSPACEORIENTATION') === 1
  return { name: s[0], w: portrait ? s[2] : s[1], h: portrait ? s[1] : s[2] }
}

// ---------------------------------------------------------------------------------------- components

export interface PinInfo {
  designator: string
  name: string
  electrical: number
  hidden: boolean
  part: number
  /** Electrical end (sheet coordinates, y up). */
  end: Pt
  description: string
}

export interface SchComponent {
  index: number
  rec: Rec
  designator: string
  /** Designator with the part letter of a multi-part component (U1A). */
  shown: string
  libRef: string
  description: string
  comment: string
  footprint: string
  models: { type: string; name: string; library: string; current: boolean; description: string }[]
  params: [string, string][]
  parts: number
  currentPart: number
  displayModes: number
  displayMode: number
  kind: number
  library: string
  box: Box
  pins: PinInfo[]
}

const ELECTRICAL = ['Input', 'I/O', 'Output', 'Open Collector', 'Passive', 'HiZ', 'Open Emitter', 'Power']
export const electricalName = (n: number): string => ELECTRICAL[n] ?? String(n)

/** Visible for the component's current part and display mode. */
export function partVisible(r: Rec, part: number, mode: number): boolean {
  const p = int(r, 'OWNERPARTID', -1)
  if (p > 0 && part > 0 && p !== part) return false
  return int(r, 'OWNERPARTDISPLAYMODE', 0) === mode
}

/** A `=Name` reference among parameters (case-insensitive), or the text itself. */
export function resolveRef(text: string, lookup: (name: string) => string | undefined): string {
  const m = /^=\s*(.+)$/.exec(text)
  if (!m) return text
  const v = lookup(m[1].trim())
  if (v != null) return v
  return m[1].trim()
}

export function componentInfo(model: SchModel, c: Rec, inLibrary = false, children?: Rec[]): SchComponent {
  const kids = children ?? model.kids[c.index] ?? []
  const params = new Map<string, string>()
  const plist: [string, string][] = []
  let designator = ''
  for (const k of kids) {
    if (k.type === 41 && k.props.has('NAME')) {
      plist.push([str(k, 'NAME'), str(k, 'TEXT')])
      params.set(str(k, 'NAME').toLowerCase(), str(k, 'TEXT'))
    }
    if (k.type === 34) designator = str(k, 'TEXT')
  }
  const lookup = (n: string) => {
    const v = params.get(n.toLowerCase())
    return v == null ? undefined : v.startsWith('=') ? params.get(v.slice(1).trim().toLowerCase()) ?? v : v
  }
  const models: SchComponent['models'] = []
  const walk = (list: Rec[], depth: number) => {
    for (const k of list) {
      if (k.type === 45)
        models.push({
          type: str(k, 'MODELTYPE'),
          name: str(k, 'MODELNAME'),
          library: str(k, 'MODELDATAFILEENTITY0'),
          current: bool(k, 'ISCURRENT'),
          description: str(k, 'DESCRIPTION')
        })
      if (depth < 2 && (k.type === 44 || k.type === 45)) walk(model.kids[k.index] ?? [], depth + 1)
    }
  }
  walk(kids.filter((k) => k.type === 44 || k.type === 45), 0)
  const seen = new Set<string>()
  const uniq = models.filter((m) => {
    const key = `${m.type}|${m.name}|${m.library}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
  const fp = uniq.find((m) => /^PCBLIB$/i.test(m.type) && m.current) ?? uniq.find((m) => /^PCBLIB$/i.test(m.type))
  const parts = Math.max(1, int(c, 'PARTCOUNT', 2) - 1)
  const cur = int(c, 'CURRENTPARTID', 1)
  const commentRaw = params.get('comment') ?? ''
  const comment = commentRaw ? resolveRef(commentRaw, lookup) : ''
  const shown = designator && parts > 1 && cur >= 1 && cur <= 26 && !inLibrary ? designator + String.fromCharCode(64 + cur) : designator
  const pins: PinInfo[] = []
  for (const k of kids)
    if (k.type === 2) {
      const cong = int(k, 'PINCONGLOMERATE')
      const o = cong & 3
      const len = coord(k, 'PINLENGTH')
      const x = coord(k, 'LOCATION.X')
      const y = coord(k, 'LOCATION.Y')
      const dir = DIRS[o]
      pins.push({
        designator: str(k, 'DESIGNATOR'),
        name: str(k, 'NAME'),
        electrical: int(k, 'ELECTRICAL'),
        hidden: (cong & 4) !== 0,
        part: int(k, 'OWNERPARTID', -1),
        end: [x + dir[0] * len, y + dir[1] * len],
        description: str(k, 'DESCRIPTION')
      })
    }
  return {
    index: c.index,
    rec: c,
    designator,
    shown,
    libRef: str(c, 'LIBREFERENCE') || str(c, 'DESIGNITEMID'),
    description: str(c, 'COMPONENTDESCRIPTION'),
    comment,
    footprint: fp ? fp.name : '',
    models: uniq,
    params: plist,
    parts,
    currentPart: cur,
    displayModes: Math.max(1, int(c, 'DISPLAYMODECOUNT', 1)),
    displayMode: int(c, 'DISPLAYMODE'),
    kind: int(c, 'COMPONENTKIND'),
    library: str(c, 'SOURCELIBRARYNAME') || str(c, 'LIBRARYPATH'),
    box: new Box(),
    pins
  }
}

// ------------------------------------------------------------------------------------------- drawing

export const DIRS: Pt[] = [
  [1, 0],
  [0, 1],
  [-1, 0],
  [0, -1]
]

export interface HitItem {
  kind: 'component' | 'pin' | 'net' | 'wire' | 'sheet' | 'port' | 'text'
  box: Box
  /** Segment for wires (world coordinates). */
  seg?: [number, number, number, number]
  title: string
  lines: string[]
  /** Component index (records) for click → inspector. */
  comp?: number
  /** Net index for wires and labels. */
  net?: number
  /** Sheet symbol file name. */
  file?: string
}

export interface DrawEnv {
  model: SchModel
  svg: Svg
  hits: HitItem[]
  tr(ko: string, en: string): string
  /** Sheet-level parameter values (title block, `=Name` labels). */
  sheetParam(name: string): string | undefined
  /** Image data URLs by name. */
  imageUrl(name: string): string | null
  /** Kinds of records not drawn, with counts. */
  skipped: Map<number, number>
  /** For the component being drawn: its box grows. */
  probe?: Box
}

const W = (r: Rec) => {
  if (!r.props.has('LINEWIDTH')) return 0.4
  const n = int(r, 'LINEWIDTH')
  return [0.4, 1, 2, 4][n] ?? 1
}
const wx = (x: number) => x
const wy = (y: number) => -y
const P = (x: number, y: number): Pt => [wx(x), wy(y)]

function grow(env: DrawEnv, x: number, y: number, pad = 0) {
  env.svg.grow(x, y, pad)
  env.probe?.add(x, y, pad)
}

function stroke(env: DrawEnv, d: string, c: string, w: number, extra = ''): void {
  env.svg.push(`<path d="${d}" fill="none" stroke="${env.svg.paint(c)}" stroke-width="${fmt(Math.max(w, 0.2))}" stroke-linecap="round" stroke-linejoin="round"${extra}/>`)
}
function fillPath(env: DrawEnv, d: string, fill: string, c: string | null, w: number, opacity = 1): void {
  env.svg.push(
    `<path d="${d}" fill="${env.svg.paint(fill)}"${opacity < 1 ? ` fill-opacity="${opacity}"` : ''}${c ? ` stroke="${env.svg.paint(c)}" stroke-width="${fmt(Math.max(w, 0.2))}" stroke-linejoin="round"` : ' stroke="none"'}/>`
  )
}
function polyline(env: DrawEnv, pts: Pt[], c: string, w: number, closed = false): void {
  if (pts.length < 2) return
  const wp = pts.map(([x, y]) => P(x, y))
  for (const p of wp) grow(env, p[0], p[1], w / 2)
  stroke(env, pathD(wp, closed), c, w)
}

const FAMILY = (name: string) => {
  const n = name.replace(/["<>&;]/g, '')
  const generic = /courier|mono|consol/i.test(n) ? 'monospace' : /times|serif|roman|georgia|garamond/i.test(n) && !/sans/i.test(n) ? 'serif' : 'sans-serif'
  return `'${n.replace(/'/g, '')}', ${generic === 'serif' ? 'serif' : generic === 'monospace' ? 'monospace' : 'system-ui, sans-serif'}`
}

export function fontOf(model: SchModel, id: number): SchFont {
  return model.fonts[id] ?? model.fonts[model.systemFont] ?? { name: 'Times New Roman', size: 10, bold: false, italic: false, underline: false }
}

/** Text in sheet coordinates. `just` 0–8 (bottom-left … top-right), `orient` 0–3 (×90° anticlockwise). */
export function drawText(env: DrawEnv, s: string, x: number, y: number, o: { font?: number; just?: number; orient?: number; color: string; mirror?: boolean; size?: number; bold?: boolean; italic?: boolean; underline?: boolean; frame?: boolean }): Box {
  const f = fontOf(env.model, o.font ?? 0)
  const S = o.size ?? f.size
  let orient = ((o.orient ?? 0) % 4 + 4) % 4
  let hj = (o.just ?? 0) % 3
  let vj = Math.floor((o.just ?? 0) / 3)
  if (o.mirror) hj = 2 - hj
  if (orient >= 2) {
    orient -= 2
    hj = 2 - hj
    vj = 2 - vj
  }
  const lines = plain(s).split('\n')
  const em = S * 0.875
  const anchor = hj === 0 ? 'start' : hj === 1 ? 'middle' : 'end'
  const total = S * lines.length
  // baseline of the first line, relative to the anchor (y down, unrotated)
  const top = vj === 0 ? -total : vj === 1 ? -total / 2 : 0
  const base0 = top + S * 0.78
  const X = wx(x)
  const Y = wy(y)
  const rot = orient === 1 ? -90 : 0
  const width = Math.max(...lines.map((l) => l.length)) * em * 0.55
  const x0 = hj === 0 ? 0 : hj === 1 ? -width / 2 : -width
  const b = new Box()
  const corners: Pt[] = [
    [x0, top],
    [x0 + width, top + total]
  ]
  for (const [cx, cy] of corners) {
    const [rx, ry] = orient === 1 ? [cy, -cx] : [cx, cy]
    b.add(X + rx, Y + ry)
  }
  grow(env, b.x0, b.y0)
  grow(env, b.x1, b.y1)
  const weight = o.bold ?? f.bold ? ' font-weight="bold"' : ''
  const style = o.italic ?? f.italic ? ' font-style="italic"' : ''
  const deco = o.underline ?? f.underline ? ' text-decoration="underline"' : ''
  let out = `<text x="${fmt(X)}" y="${fmt(Y)}"${rot ? ` transform="rotate(${rot} ${fmt(X)} ${fmt(Y)})"` : ''} font-family="${esc(FAMILY(f.name))}" font-size="${fmt(em)}"${weight}${style}${deco} text-anchor="${anchor}" fill="${env.svg.paint(o.color)}" stroke="none" xml:space="preserve">`
  lines.forEach((l, i) => {
    const runs = overlineRuns(l)
    const y1 = fmt(Y + base0 + i * S)
    if (runs.length === 1 && !runs[0].over) out += `<tspan x="${fmt(X)}" y="${y1}">${esc(l)}</tspan>`
    else {
      out += `<tspan x="${fmt(X)}" y="${y1}">`
      for (const r of runs) out += r.over ? `<tspan text-decoration="overline">${esc(r.text)}</tspan>` : esc(r.text)
      out += '</tspan>'
    }
  })
  env.svg.push(out + '</text>')
  return b
}

const lineShape = (env: DrawEnv, at: Pt, from: Pt, kind: number, size: number, c: string, w: number) => {
  const dx = at[0] - from[0]
  const dy = at[1] - from[1]
  const l = Math.hypot(dx, dy) || 1
  const ux = dx / l
  const uy = dy / l
  const s = [2, 3, 5, 7][size] ?? 2
  const A = P(at[0], at[1])
  const back = (k: number, side: number): Pt => P(at[0] - ux * s * k - uy * s * side * 0.5, at[1] - uy * s * k + ux * s * side * 0.5)
  if (kind === 1) stroke(env, pathD([back(1, 1), A, back(1, -1)]), c, w)
  else if (kind === 2) fillPath(env, pathD([back(1.2, 1), A, back(1.2, -1)], true), c, null, 0)
  else if (kind === 3 || kind === 4) {
    const pts = [P(at[0] + uy * s * 0.5, at[1] - ux * s * 0.5), back(1, 0), P(at[0] - uy * s * 0.5, at[1] + ux * s * 0.5)]
    if (kind === 3) stroke(env, pathD(pts), c, w)
    else fillPath(env, pathD(pts, true), c, null, 0)
  } else if (kind === 5) env.svg.push(`<circle cx="${fmt(A[0])}" cy="${fmt(A[1])}" r="${fmt(s / 2)}" fill="${env.svg.paint(c)}"/>`)
  else if (kind === 6) env.svg.push(`<rect x="${fmt(A[0] - s / 2)}" y="${fmt(A[1] - s / 2)}" width="${fmt(s)}" height="${fmt(s)}" fill="${env.svg.paint(c)}"/>`)
}

function points(r: Rec): Pt[] {
  const n = Math.min(int(r, 'LOCATIONCOUNT'), 100000)
  const out: Pt[] = []
  for (let i = 1; i <= n; i++) out.push([coord(r, `X${i}`), coord(r, `Y${i}`)])
  const e = Math.min(int(r, 'EXTRALOCATIONCOUNT'), 100000)
  for (let i = 1; i <= e; i++) out.push([coord(r, `EX${n + i}`), coord(r, `EY${n + i}`)])
  return out
}

/** Draws one graphical record (component bodies, sheet graphics). Returns false when the kind is not drawn. */
export function drawPrimitive(env: DrawEnv, r: Rec, labelText?: (r: Rec) => string): boolean {
  const c = recColor(r, 'COLOR', '#000080')
  const fill = recColor(r, 'AREACOLOR', '#ffffb0')
  const lw = W(r)
  const X = coord(r, 'LOCATION.X')
  const Y = coord(r, 'LOCATION.Y')
  switch (r.type) {
    case 13: {
      polyline(env, [[X, Y], [coord(r, 'CORNER.X'), coord(r, 'CORNER.Y')]], c, lw)
      return true
    }
    case 6:
    case 7:
    case 26:
    case 27:
    case 218: {
      const pts = points(r)
      if (pts.length < 2) return true
      if (r.type === 7) {
        const d = pathD(pts.map(([x, y]) => P(x, y)), true)
        for (const p of pts) grow(env, wx(p[0]), wy(p[1]), lw)
        fillPath(env, d, bool(r, 'ISSOLID') ? fill : 'none', c, lw, bool(r, 'TRANSPARENT') ? 0.5 : 1)
        return true
      }
      const width = r.type === 26 ? Math.max(lw, 3) : r.type === 218 ? Math.max(lw * 2, 4) : lw
      const col = r.type === 27 ? recColor(r, 'COLOR', '#000080') : c
      polyline(env, pts, col, width)
      if (r.type === 6) {
        const st = int(r, 'STARTLINESHAPE')
        const en = int(r, 'ENDLINESHAPE')
        const size = int(r, 'LINESHAPESIZE')
        if (st) lineShape(env, pts[0], pts[1], st, size, c, lw)
        if (en) lineShape(env, pts[pts.length - 1], pts[pts.length - 2], en, size, c, lw)
      }
      return true
    }
    case 14:
    case 10: {
      const x1 = coord(r, 'CORNER.X')
      const y1 = coord(r, 'CORNER.Y')
      const a = P(Math.min(X, x1), Math.max(Y, y1))
      const w = Math.abs(x1 - X)
      const h = Math.abs(y1 - Y)
      grow(env, a[0], a[1], lw)
      grow(env, a[0] + w, a[1] + h, lw)
      const rx = r.type === 10 ? Math.min(coord(r, 'CORNERXRADIUS'), w / 2) : 0
      const ry = r.type === 10 ? Math.min(coord(r, 'CORNERYRADIUS'), h / 2) : 0
      const solid = bool(r, 'ISSOLID')
      env.svg.push(
        `<rect x="${fmt(a[0])}" y="${fmt(a[1])}" width="${fmt(w)}" height="${fmt(h)}"${rx ? ` rx="${fmt(rx)}" ry="${fmt(ry)}"` : ''} fill="${solid ? env.svg.paint(fill) : 'none'}"${solid && bool(r, 'TRANSPARENT') ? ' fill-opacity="0.5"' : ''} stroke="${env.svg.paint(c)}" stroke-width="${fmt(Math.max(lw, 0.2))}"/>`
      )
      return true
    }
    case 8: {
      const rx = coord(r, 'RADIUS')
      const ry = r.props.has('SECONDARYRADIUS') ? coord(r, 'SECONDARYRADIUS') : rx
      grow(env, wx(X - rx), wy(Y + ry))
      grow(env, wx(X + rx), wy(Y - ry))
      const solid = bool(r, 'ISSOLID')
      env.svg.push(`<ellipse cx="${fmt(wx(X))}" cy="${fmt(wy(Y))}" rx="${fmt(rx)}" ry="${fmt(ry)}" fill="${solid ? env.svg.paint(fill) : 'none'}"${solid && bool(r, 'TRANSPARENT') ? ' fill-opacity="0.5"' : ''} stroke="${env.svg.paint(c)}" stroke-width="${fmt(Math.max(lw, 0.2))}"/>`)
      return true
    }
    case 11:
    case 12:
    case 9: {
      const rx = coord(r, 'RADIUS')
      const ry = r.type === 11 ? coord(r, 'SECONDARYRADIUS') || rx : rx
      let a0 = real(r, 'STARTANGLE')
      let a1 = real(r, 'ENDANGLE', r.props.has('ENDANGLE') ? 0 : 360)
      if (a0 === a1) {
        a0 = 0
        a1 = 360
      }
      // angles are measured on the ellipse; convert to the parametric angle
      const param = (a: number) => (rx === ry ? a : (Math.atan2(rx * Math.sin((a * Math.PI) / 180), ry * Math.cos((a * Math.PI) / 180)) * 180) / Math.PI)
      let p0 = param(a0)
      let p1 = param(a1)
      if (Math.abs(a1 - a0) >= 360) p1 = p0 + 360
      if (p1 <= p0) p1 += 360
      const pts = arcPoints(X, Y, rx, ry, p0, p1)
      if (r.type === 9) {
        const all: Pt[] = [[X, Y], ...pts]
        for (const p of all) grow(env, wx(p[0]), wy(p[1]), lw)
        fillPath(env, pathD(all.map(([x, y]) => P(x, y)), true), bool(r, 'ISSOLID') ? fill : 'none', c, lw)
      } else polyline(env, pts, c, lw)
      return true
    }
    case 5: {
      const pts = points(r)
      if (pts.length < 2) return true
      const wp = pts.map(([x, y]) => P(x, y))
      for (const p of wp) grow(env, p[0], p[1], lw)
      let d = `M${fmt(wp[0][0])} ${fmt(wp[0][1])}`
      let i = 1
      for (; i + 2 < wp.length; i += 3) d += `C${fmt(wp[i][0])} ${fmt(wp[i][1])} ${fmt(wp[i + 1][0])} ${fmt(wp[i + 1][1])} ${fmt(wp[i + 2][0])} ${fmt(wp[i + 2][1])}`
      for (; i < wp.length; i++) d += `L${fmt(wp[i][0])} ${fmt(wp[i][1])}`
      stroke(env, d, c, lw)
      return true
    }
    case 4:
    case 32:
    case 33:
    case 34:
    case 41:
    case 222:
    case 223:
    case 226: {
      if (bool(r, 'ISHIDDEN')) return true
      const t = labelText ? labelText(r) : str(r, 'TEXT')
      if (!t) return true
      const shown = r.type === 41 && bool(r, 'SHOWNAME') ? `${str(r, 'NAME')}: ${t}` : t
      drawText(env, shown, X, Y, {
        font: int(r, 'FONTID'),
        just: int(r, 'JUSTIFICATION'),
        orient: int(r, 'ORIENTATION'),
        mirror: bool(r, 'ISMIRRORED'),
        color: r.type === 226 ? recColor(r, 'COLOR', '#0000ff') : c,
        underline: r.type === 226 ? true : undefined
      })
      return true
    }
    case 28:
    case 209: {
      const x1 = coord(r, 'CORNER.X')
      const y1 = coord(r, 'CORNER.Y')
      const left = Math.min(X, x1)
      const top = Math.max(Y, y1)
      const w = Math.abs(x1 - X)
      const h = Math.abs(y1 - Y)
      const a = P(left, top)
      grow(env, a[0], a[1])
      grow(env, a[0] + w, a[1] + h)
      const isNote = r.type === 209
      if (bool(r, 'ISSOLID') || isNote) env.svg.push(`<rect x="${fmt(a[0])}" y="${fmt(a[1])}" width="${fmt(w)}" height="${fmt(h)}" fill="${env.svg.paint(recColor(r, 'AREACOLOR', isNote ? '#ffffb0' : '#ffffff'))}" stroke="none"/>`)
      if (bool(r, 'SHOWBORDER') || isNote) env.svg.push(`<rect x="${fmt(a[0])}" y="${fmt(a[1])}" width="${fmt(w)}" height="${fmt(h)}" fill="none" stroke="${env.svg.paint(c)}" stroke-width="${fmt(Math.max(lw, 0.4))}"/>`)
      const font = fontOf(env.model, int(r, 'FONTID'))
      const em = font.size * 0.875
      const margin = coord(r, 'TEXTMARGIN') || 5
      let text = plain(str(r, 'TEXT'))
      if (isNote && str(r, 'AUTHOR')) text = text
      const maxChars = Math.max(1, Math.floor((w - 2 * margin) / (em * 0.55)))
      const lines: string[] = []
      for (const para of text.split('\n')) {
        if (!bool(r, 'WORDWRAP') || para.length <= maxChars) {
          lines.push(para)
          continue
        }
        let line = ''
        for (const word of para.split(/(\s+)/)) {
          if ((line + word).length > maxChars && line.trim()) {
            lines.push(line.trimEnd())
            line = word.trimStart()
          } else line += word
        }
        if (line) lines.push(line)
      }
      const shownLines = bool(r, 'CLIPTORECT') ? lines.slice(0, Math.max(1, Math.floor((h - margin) / font.size))) : lines
      const al = int(r, 'ALIGNMENT')
      const just = al === 1 ? 6 : al === 2 ? 8 : 7
      const tx = al === 1 ? left + margin : al === 2 ? left + w - margin : left + w / 2
      if (shownLines.join('').trim()) drawText(env, shownLines.join('\n'), tx, top - margin / 2, { font: int(r, 'FONTID'), just, color: recColor(r, 'TEXTCOLOR', c) })
      return true
    }
    case 29: {
      const s = int(r, 'SIZE')
      const rad = [1.5, 2, 3, 4][s] ?? 2
      grow(env, wx(X), wy(Y), rad)
      env.svg.push(`<circle cx="${fmt(wx(X))}" cy="${fmt(wy(Y))}" r="${fmt(rad)}" fill="${env.svg.paint(recColor(r, 'COLOR', '#000080'))}"/>`)
      return true
    }
    case 22: {
      if (r.props.has('ISACTIVE') && !bool(r, 'ISACTIVE')) return true
      const s = 3
      const col = recColor(r, 'COLOR', '#ff0000')
      polyline(env, [[X - s, Y - s], [X + s, Y + s]], col, 0.8)
      polyline(env, [[X - s, Y + s], [X + s, Y - s]], col, 0.8)
      return true
    }
    case 37: {
      polyline(env, [[X, Y], [coord(r, 'CORNER.X'), coord(r, 'CORNER.Y')]], c, Math.max(lw, 1))
      return true
    }
    case 30: {
      const x1 = coord(r, 'CORNER.X')
      const y1 = coord(r, 'CORNER.Y')
      const a = P(Math.min(X, x1), Math.max(Y, y1))
      const w = Math.abs(x1 - X)
      const h = Math.abs(y1 - Y)
      grow(env, a[0], a[1])
      grow(env, a[0] + w, a[1] + h)
      const url = env.imageUrl(str(r, 'FILENAME'))
      if (url) env.svg.push(`<image x="${fmt(a[0])}" y="${fmt(a[1])}" width="${fmt(w)}" height="${fmt(h)}" preserveAspectRatio="${bool(r, 'KEEPASPECT') ? 'xMidYMid meet' : 'none'}" href="${url}"/>`)
      else {
        env.svg.push(`<rect x="${fmt(a[0])}" y="${fmt(a[1])}" width="${fmt(w)}" height="${fmt(h)}" fill="none" stroke="${env.svg.paint('#808080')}" stroke-width="0.5" stroke-dasharray="3 2"/>`)
        env.svg.push(`<path d="M${fmt(a[0])} ${fmt(a[1])}l${fmt(w)} ${fmt(h)}M${fmt(a[0] + w)} ${fmt(a[1])}l${fmt(-w)} ${fmt(h)}" stroke="${env.svg.paint('#808080')}" stroke-width="0.3" fill="none"/>`)
        const name = str(r, 'FILENAME').split(/[\\/]/).pop() ?? ''
        if (name && w > 20) drawText(env, name, Math.min(X, x1) + w / 2, Math.max(Y, y1) - h / 2, { just: 4, color: '#808080', size: Math.min(10, h / 2) })
      }
      return true
    }
    case 211: {
      const x1 = coord(r, 'CORNER.X')
      const y1 = coord(r, 'CORNER.Y')
      const a = P(Math.min(X, x1), Math.max(Y, y1))
      env.svg.push(`<rect x="${fmt(a[0])}" y="${fmt(a[1])}" width="${fmt(Math.abs(x1 - X))}" height="${fmt(Math.abs(y1 - Y))}" fill="${env.svg.paint('#c0c0c0')}" fill-opacity="0.25" stroke="${env.svg.paint('#808080')}" stroke-width="0.5" stroke-dasharray="4 2"/>`)
      return true
    }
    case 43: {
      const name = str(r, 'NAME')
      if (name) drawText(env, name, X + 2, Y + 2, { color: c, size: 8 })
      polyline(env, [[X, Y], [X, Y + 8]], c, 0.5)
      return true
    }
    case 3:
      return true // IEEE symbols: small decorations, not drawn
    default:
      return false
  }
}

// ---------------------------------------------------------------------------------------------- pins

export function drawPin(env: DrawEnv, r: Rec, comp?: SchComponent): Box | null {
  const cong = int(r, 'PINCONGLOMERATE')
  if (cong & 4) return null
  const o = cong & 3
  const dir = DIRS[o]
  const len = coord(r, 'PINLENGTH')
  const X = coord(r, 'LOCATION.X')
  const Y = coord(r, 'LOCATION.Y')
  const E: Pt = [X + dir[0] * len, Y + dir[1] * len]
  const c = recColor(r, 'COLOR', '#000000')
  const outer = int(r, 'SYMBOL_OUTEREDGE')
  const inner = int(r, 'SYMBOL_INNEREDGE')
  const start: Pt = outer === 1 ? [X + dir[0] * 6, Y + dir[1] * 6] : [X, Y]
  polyline(env, [start, E], c, 1)
  if (outer === 1) {
    const cc = P(X + dir[0] * 3, Y + dir[1] * 3)
    env.svg.push(`<circle cx="${fmt(cc[0])}" cy="${fmt(cc[1])}" r="3" fill="none" stroke="${env.svg.paint(c)}" stroke-width="0.6"/>`)
  }
  if (inner === 3) {
    const px = -dir[1]
    const py = dir[0]
    polyline(env, [[X + px * 3, Y + py * 3], [X - dir[0] * 5, Y - dir[1] * 5], [X - px * 3, Y - py * 3]], c, 0.6)
  }
  const font = env.model.systemFont
  const name = str(r, 'NAME')
  const des = str(r, 'DESIGNATOR')
  const vertical = o === 1 || o === 3
  if (cong & 8 && name) {
    const m = 5 + (inner === 3 ? 4 : 0)
    const at: Pt = [X - dir[0] * m, Y - dir[1] * m]
    drawText(env, name, at[0], at[1], { font, just: o === 0 || o === 1 ? 5 : 3, orient: vertical ? 1 : 0, color: recColor(r, 'NAME_COLOR', '#000000') })
  }
  if (cong & 16 && des) {
    const at: Pt = [X + dir[0] * 3 + (vertical ? -1 : 0), Y + dir[1] * 3 + (vertical ? 0 : 1)]
    drawText(env, des, at[0], at[1], { font, just: o === 0 || o === 1 ? 0 : 2, orient: vertical ? 1 : 0, color: '#000000' })
  }
  const b = new Box()
  const a = P(X, Y)
  const e = P(E[0], E[1])
  b.add(a[0], a[1], 2)
  b.add(e[0], e[1], 2)
  const lines = [
    `${env.tr('핀', 'Pin')} ${des}${name ? ` · ${name.replace(/\\/g, '')}` : ''}`,
    `${env.tr('전기 타입', 'Electrical type')}: ${electricalName(int(r, 'ELECTRICAL'))}`
  ]
  if (str(r, 'DESCRIPTION')) lines.push(str(r, 'DESCRIPTION'))
  env.hits.push({ kind: 'pin', box: b, title: comp ? `${comp.shown || comp.libRef}.${des}` : des, lines, comp: comp?.index })
  return b
}

// ------------------------------------------------------------------------------- power ports, ports

const POWER_STYLES = ['circle', 'arrow', 'bar', 'wave', 'power ground', 'signal ground', 'earth', 'GOST arrow', 'GOST power ground', 'GOST earth', 'GOST bar']

function drawPower(env: DrawEnv, r: Rec): Box {
  const X = coord(r, 'LOCATION.X')
  const Y = coord(r, 'LOCATION.Y')
  const o = int(r, 'ORIENTATION') & 3
  const d = DIRS[o]
  const p: Pt = [-d[1], d[0]]
  const c = recColor(r, 'COLOR', '#000080')
  const at = (along: number, side: number): Pt => [X + d[0] * along + p[0] * side, Y + d[1] * along + p[1] * side]
  const b = new Box()
  let textAt = 12
  if (bool(r, 'ISCROSSSHEETCONNECTOR')) {
    // two chevrons, pointing away from the connection (style 0) or back at it (style 1)
    const back = int(r, 'STYLE') === 1
    for (const off of [0, 4]) polyline(env, back ? [at(off + 5, 3), at(off + 2, 0), at(off + 5, -3)] : [at(off + 2, 3), at(off + 5, 0), at(off + 2, -3)], c, 0.8)
    polyline(env, [at(0, 0), at(2, 0)], c, 0.8)
    textAt = 12
  } else {
    const style = int(r, 'STYLE')
    switch (style) {
      case 0: // circle
        polyline(env, [at(0, 0), at(6, 0)], c, 1)
        {
          const cc = P(...at(8, 0))
          env.svg.push(`<circle cx="${fmt(cc[0])}" cy="${fmt(cc[1])}" r="2" fill="none" stroke="${env.svg.paint(c)}" stroke-width="0.8"/>`)
        }
        textAt = 12
        break
      case 1:
      case 7: // arrow
        polyline(env, [at(0, 0), at(6, 0)], c, 1)
        polyline(env, [at(6, 3), at(10, 0), at(6, -3), at(6, 3)], c, 0.8)
        textAt = 12
        break
      case 3: // wave
        polyline(env, [at(0, 0), at(6, 0)], c, 1)
        polyline(env, arcWave(at, 6), c, 0.8)
        textAt = 12
        break
      case 4:
      case 8: // power ground
        polyline(env, [at(0, 0), at(10, 0)], c, 1)
        ;[10, 7, 4, 1].forEach((w, i) => polyline(env, [at(10 + i * 3, w), at(10 + i * 3, -w)], c, 1))
        textAt = 22
        break
      case 5: // signal ground
        polyline(env, [at(0, 0), at(10, 0)], c, 1)
        polyline(env, [at(10, 10), at(20, 0), at(10, -10), at(10, 10)], c, 1)
        textAt = 24
        break
      case 6:
      case 9: // earth
        polyline(env, [at(0, 0), at(10, 0)], c, 1)
        polyline(env, [at(10, 10), at(10, -10)], c, 1)
        ;[-10, -2, 6].forEach((s) => polyline(env, [at(10, s + 4), at(16, s)], c, 1))
        textAt = 20
        break
      default: // bar (2, 10)
        polyline(env, [at(0, 0), at(10, 0)], c, 1)
        polyline(env, [at(10, 10), at(10, -10)], c, 1.5)
        textAt = 13
    }
  }
  for (const q of [at(0, 10), at(textAt, -10)]) {
    const w = P(q[0], q[1])
    b.add(w[0], w[1])
  }
  if (r.props.has('SHOWNETNAME') ? bool(r, 'SHOWNETNAME') : true) {
    const t = str(r, 'TEXT')
    if (t) {
      const q = at(textAt, 0)
      // the name sits beyond the symbol, reading left to right
      const just = o === 0 ? 3 : o === 2 ? 5 : o === 1 ? 1 : 7
      const tb = drawText(env, t, q[0], q[1], { font: int(r, 'FONTID'), just, color: c })
      b.addBox(tb)
    }
  }
  return b
}

function arcWave(at: (a: number, s: number) => Pt, base: number): Pt[] {
  const out: Pt[] = []
  for (let i = 0; i <= 16; i++) {
    const t = (i / 16) * 2 * Math.PI
    out.push(at(base + 2 + Math.sin(t) * 2, -6 + (12 * i) / 16))
  }
  return out
}

/** Port: a box with pointed ends; horizontal styles 0–3, vertical 4–7. */
function drawPort(env: DrawEnv, r: Rec): Box {
  const X = coord(r, 'LOCATION.X')
  const Y = coord(r, 'LOCATION.Y')
  const style = int(r, 'STYLE')
  const len = coord(r, 'WIDTH') || 50
  const hh = (coord(r, 'HEIGHT') || 10) / 2
  const vertical = style >= 4
  const s = style % 4
  const point = Math.min(hh, len / 2)
  const startPoint = s === 1 || s === 3
  const endPoint = s === 2 || s === 3
  const along = (a: number, side: number): Pt => (vertical ? [X + side, Y + a] : [X + a, Y + side])
  const pts: Pt[] = [
    startPoint ? along(0, 0) : along(0, hh),
    along(startPoint ? point : 0, hh),
    along(endPoint ? len - point : len, hh),
    endPoint ? along(len, 0) : along(len, hh),
    along(endPoint ? len - point : len, -hh),
    along(startPoint ? point : 0, -hh),
    ...(startPoint ? [] : [along(0, -hh)])
  ]
  const wp = pts.map(([x, y]) => P(x, y))
  const b = new Box()
  for (const p of wp) {
    b.add(p[0], p[1])
    grow(env, p[0], p[1])
  }
  fillPath(env, pathD(wp, true), recColor(r, 'AREACOLOR', '#ffff80'), recColor(r, 'COLOR', '#800000'), 0.6)
  const name = str(r, 'NAME')
  if (name) {
    const al = int(r, 'ALIGNMENT')
    const pad = point + 2
    const [tx, ty] = al === 1 ? along(len - pad, 0) : al === 2 ? along(pad, 0) : along(len / 2, 0)
    drawText(env, name, tx, ty, { font: int(r, 'FONTID'), just: al === 1 ? 5 : al === 2 ? 3 : 4, orient: vertical ? 1 : 0, color: recColor(r, 'TEXTCOLOR', '#800000') })
  }
  return b
}

/** Sheet symbol (15) or C-code symbol (220): a box from its top-left corner, with entries on its sides. */
function drawSheetSymbol(env: DrawEnv, r: Rec): Box {
  const X = coord(r, 'LOCATION.X')
  const Y = coord(r, 'LOCATION.Y')
  const w = coord(r, 'XSIZE')
  const h = coord(r, 'YSIZE')
  const a = P(X, Y)
  grow(env, a[0], a[1])
  grow(env, a[0] + w, a[1] + h)
  env.svg.push(
    `<rect x="${fmt(a[0])}" y="${fmt(a[1])}" width="${fmt(w)}" height="${fmt(h)}" fill="${bool(r, 'ISSOLID') ? env.svg.paint(recColor(r, 'AREACOLOR', '#ffffff')) : 'none'}" stroke="${env.svg.paint(recColor(r, 'COLOR', '#800000'))}" stroke-width="${fmt(Math.max(W(r), 0.6))}"/>`
  )
  const b = new Box()
  b.add(a[0], a[1])
  b.add(a[0] + w, a[1] + h)
  for (const k of env.model.kids[r.index] ?? []) {
    if (k.type === 16 || k.type === 221 || k.type === 216) drawEntry(env, k, X, Y, w, h)
    else if (k.type === 32 || k.type === 33 || k.type === 222 || k.type === 223 || k.type === 217) drawPrimitive(env, k)
  }
  return b
}

function entryOffset(k: Rec): number {
  return int(k, 'DISTANCEFROMTOP') * 10 + int(k, 'DISTANCEFROMTOP_FRAC1') / 100000
}

function drawEntry(env: DrawEnv, k: Rec, X: number, Y: number, w: number, h: number): void {
  const side = int(k, 'SIDE')
  const off = entryOffset(k)
  const c = recColor(k, 'COLOR', '#800000')
  const fill = recColor(k, 'AREACOLOR', '#ffff80')
  const name = str(k, 'NAME')
  const ew = 10
  const hh = 3.5
  let pts: Pt[]
  let tx: number
  let ty: number
  let just: number
  let orient = 0
  if (side === 0 || side === 1) {
    const y = Y - off
    const x0 = side === 0 ? X : X + w
    const dx = side === 0 ? 1 : -1
    pts = [
      [x0, y + hh],
      [x0 + dx * ew, y + hh],
      [x0 + dx * (ew + hh), y],
      [x0 + dx * ew, y - hh],
      [x0, y - hh]
    ]
    tx = x0 + dx * (ew + hh + 2)
    ty = y
    just = side === 0 ? 3 : 5
  } else {
    const x = X + off
    const y0 = side === 2 ? Y : Y - h
    const dy = side === 2 ? -1 : 1
    pts = [
      [x - hh, y0],
      [x - hh, y0 + dy * ew],
      [x, y0 + dy * (ew + hh)],
      [x + hh, y0 + dy * ew],
      [x + hh, y0]
    ]
    tx = x
    ty = y0 + dy * (ew + hh + 2)
    just = side === 2 ? 5 : 3
    orient = 1
  }
  const wp = pts.map(([x, y]) => P(x, y))
  fillPath(env, pathD(wp, true), fill, c, 0.5)
  if (name) drawText(env, name, tx, ty, { font: int(k, 'TEXTFONTID') || int(k, 'FONTID'), just, orient, color: recColor(k, 'TEXTCOLOR', c) })
}

/** Harness connector (215): like a sheet symbol, with its entries (216) on the side. */
function drawHarness(env: DrawEnv, r: Rec): Box {
  return drawSheetSymbol(env, r)
}

// ------------------------------------------------------------------------------------- whole sheet

export interface SheetDrawing {
  svg: string
  bounds: Box
  hits: HitItem[]
  components: SchComponent[]
  skipped: Map<number, number>
  size: { name: string; w: number; h: number }
}

export interface SheetOptions {
  tr(ko: string, en: string): string
  paint(c: string): string
  /** Extra sheet parameters (project parameters) for `=Name` and the title block. */
  projectParams?: Map<string, string>
  fileName?: string
  sheetNumber?: string
  sheetTotal?: string
}

/** Data URL for an embedded image (PNG, JPEG, GIF, BMP); null for other formats. */
export function imageDataUrl(b: Uint8Array): string | null {
  let mime = ''
  if (b[0] === 0x89 && b[1] === 0x50) mime = 'image/png'
  else if (b[0] === 0xff && b[1] === 0xd8) mime = 'image/jpeg'
  else if (b[0] === 0x47 && b[1] === 0x49) mime = 'image/gif'
  else if (b[0] === 0x42 && b[1] === 0x4d) mime = 'image/bmp'
  if (!mime) return null
  let s = ''
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000))
  return `data:${mime};base64,${btoa(s)}`
}

export function sheetParams(model: SchModel, extra?: Map<string, string>): Map<string, string> {
  const m = new Map<string, string>()
  if (extra) for (const [k, v] of extra) m.set(k.toLowerCase(), v)
  const sheetIdx = model.sheet?.index ?? 0
  for (const r of model.records)
    if (r.type === 41 && r.props.has('NAME')) {
      const owner = r.props.has('OWNERINDEX') ? int(r, 'OWNERINDEX', -1) : -1
      if (owner <= 0 || owner === sheetIdx) m.set(str(r, 'NAME').toLowerCase(), str(r, 'TEXT'))
    }
  return m
}

export function drawSheet(model: SchModel, opts: SheetOptions): SheetDrawing {
  const svg = new Svg(opts.paint)
  const hits: HitItem[] = []
  const params = sheetParams(model, opts.projectParams)
  const now = new Date()
  const special: Record<string, string> = {
    currentdate: now.toLocaleDateString(),
    currenttime: now.toLocaleTimeString(),
    date: params.get('date') ?? now.toLocaleDateString(),
    documentname: opts.fileName ?? '',
    documentfullpathandname: opts.fileName ?? '',
    sheetnumber: params.get('sheetnumber') ?? opts.sheetNumber ?? '',
    sheettotal: params.get('sheettotal') ?? opts.sheetTotal ?? ''
  }
  const sheetParam = (n: string) => {
    const k = n.toLowerCase()
    const v = params.get(k)
    if (v != null && v !== '*') return v
    return special[k] ?? v
  }
  const urls = new Map<string, string | null>()
  const env: DrawEnv = {
    model,
    svg,
    hits,
    tr: opts.tr,
    sheetParam,
    imageUrl: (name) => {
      const k = name.toLowerCase()
      if (urls.has(k)) return urls.get(k)!
      const b = model.images.get(k) ?? model.images.get(BASE(name))
      const u = b ? imageDataUrl(b) : null
      urls.set(k, u)
      return u
    },
    skipped: new Map()
  }
  const size = sheetSize(model.sheet)
  const sheet = model.sheet
  // the sheet: background, border, title block
  const bg = sheet ? recColor(sheet, 'AREACOLOR', '#fffcf8') : '#fffcf8'
  svg.push(`<rect x="0" y="${fmt(-size.h)}" width="${fmt(size.w)}" height="${fmt(size.h)}" fill="${svg.paint(bg)}" stroke="none"/>`)
  svg.grow(0, 0)
  svg.grow(size.w, -size.h)
  if (!sheet || !sheet.props.has('BORDERON') || bool(sheet, 'BORDERON')) drawBorder(env, size.w, size.h, sheet)
  if (sheet && bool(sheet, 'TITLEBLOCKON') && !bool(sheet, 'SHOWTEMPLATEGRAPHICS')) drawTitleBlock(env, size.w, sheet, sheetParam, opts.fileName ?? '')
  else if (sheet && bool(sheet, 'TITLEBLOCKON') && !model.records.some((r) => r.type === 39)) drawTitleBlock(env, size.w, sheet, sheetParam, opts.fileName ?? '')

  const sheetLabel = (r: Rec) => {
    const t = str(r, 'TEXT')
    if (/^=/.test(t)) return resolveRef(t, sheetParam)
    if (/^\.[A-Z]/i.test(t) && sheetParam(t.slice(1)) != null) return sheetParam(t.slice(1))!
    return t
  }
  // components first collected, so labels owned by them are drawn with them
  const components: SchComponent[] = []
  const compByIndex = new Map<number, SchComponent>()
  for (const r of model.records) if (r.type === 1) {
    const info = componentInfo(model, r)
    components.push(info)
    compByIndex.set(r.index, info)
  }
  const ownerOf = (r: Rec) => (r.props.has('OWNERINDEX') ? int(r, 'OWNERINDEX', -1) : -1)
  // records owned by a component or a sheet symbol are drawn by their owner
  const ownerKind = (r: Rec): number => {
    let o = ownerOf(r)
    let guard = 0
    while (o >= 0 && guard++ < 8) {
      const p = model.records[o]
      if (!p) return -1
      if (p.type === 1 || p.type === 15 || p.type === 215 || p.type === 220 || p.type === 44 || p.type === 45) return p.type
      o = ownerOf(p)
    }
    return -1
  }
  const order: Rec[] = []
  for (const r of model.records) {
    if (r.type === 31 || r.type === 0) continue
    const k = ownerKind(r)
    if (k !== -1) continue
    order.push(r)
  }
  // draw: graphics and wires, then components, then labels/ports on top
  const drawTop = (r: Rec) => {
    switch (r.type) {
      case 1: {
        const info = compByIndex.get(r.index)!
        drawComponent(env, model, info, model.kids[r.index] ?? [], int(r, 'CURRENTPARTID', 1), int(r, 'DISPLAYMODE'))
        return
      }
      case 15:
      case 220: {
        const b = drawSheetSymbol(env, r)
        const kids = model.kids[r.index] ?? []
        const name = str(kids.find((k) => k.type === 32 || k.type === 222) ?? r, 'TEXT')
        const file = str(kids.find((k) => k.type === 33 || k.type === 223) ?? r, 'TEXT')
        hits.push({
          kind: 'sheet',
          box: b,
          title: name || env.tr('시트 심볼', 'Sheet symbol'),
          lines: [file, env.tr(`시트 입구 ${kids.filter((k) => k.type === 16 || k.type === 221).length}개`, `${kids.filter((k) => k.type === 16 || k.type === 221).length} sheet entries`)].filter(Boolean),
          file
        })
        return
      }
      case 215: {
        const b = drawHarness(env, r)
        const kids = model.kids[r.index] ?? []
        hits.push({ kind: 'sheet', box: b, title: env.tr('하네스 커넥터', 'Harness connector'), lines: [str(kids.find((k) => k.type === 217) ?? r, 'TEXT'), ...kids.filter((k) => k.type === 216).map((k) => str(k, 'NAME'))].filter(Boolean).slice(0, 12) })
        return
      }
      case 17: {
        const b = drawPower(env, r)
        const t = str(r, 'TEXT')
        hits.push({ kind: 'net', box: b, title: t, lines: [bool(r, 'ISCROSSSHEETCONNECTOR') ? env.tr('시트 간 연결', 'Off-sheet connector') : `${env.tr('전원 포트', 'Power port')} · ${POWER_STYLES[int(r, 'STYLE')] ?? ''}`] })
        return
      }
      case 18: {
        const b = drawPort(env, r)
        hits.push({ kind: 'port', box: b, title: str(r, 'NAME'), lines: [env.tr('포트', 'Port') + ` · ${['', 'Output', 'Input', 'Bidirectional'][int(r, 'IOTYPE')] || 'Unspecified'}`] })
        return
      }
      case 25: {
        const b = drawText(env, str(r, 'TEXT'), coord(r, 'LOCATION.X'), coord(r, 'LOCATION.Y'), { font: int(r, 'FONTID'), orient: int(r, 'ORIENTATION'), just: int(r, 'JUSTIFICATION'), mirror: bool(r, 'ISMIRRORED'), color: recColor(r, 'COLOR', '#800000') })
        hits.push({ kind: 'net', box: b, title: str(r, 'TEXT'), lines: [env.tr('넷 라벨', 'Net label')] })
        return
      }
      case 27: {
        drawPrimitive(env, r)
        const pts = points(r)
        for (let i = 1; i < pts.length; i++) {
          const b = new Box()
          b.add(pts[i - 1][0], -pts[i - 1][1], 1)
          b.add(pts[i][0], -pts[i][1], 1)
          hits.push({ kind: 'wire', box: b, seg: [pts[i - 1][0], -pts[i - 1][1], pts[i][0], -pts[i][1]], title: env.tr('와이어', 'Wire'), lines: [] })
        }
        return
      }
      case 39:
        return // template: its graphics are separate records
      default:
        if (!drawPrimitive(env, r, sheetLabel)) env.skipped.set(r.type, (env.skipped.get(r.type) ?? 0) + 1)
    }
  }
  const layer = (r: Rec) => (r.type === 27 || r.type === 26 || r.type === 37 || r.type === 218 ? 1 : r.type === 1 || r.type === 15 || r.type === 215 || r.type === 220 ? 2 : r.type === 29 ? 4 : r.type === 25 || r.type === 17 || r.type === 18 || r.type === 22 ? 3 : 0)
  for (const pass of [0, 1, 2, 3, 4]) for (const r of order) if (layer(r) === pass) drawTop(r)
  return { svg: svg.toString(), bounds: svg.box, hits, components, skipped: env.skipped, size }
}

/** Draws a component's visible children (its current part and display mode). Fills `info.box`. */
export function drawComponent(env: DrawEnv, model: SchModel, info: SchComponent | null, kids: Rec[], part: number, mode: number, inLibrary = false): Box {
  const probe = new Box()
  env.probe = probe
  const params = new Map<string, string>()
  for (const k of kids) if (k.type === 41 && k.props.has('NAME')) params.set(str(k, 'NAME').toLowerCase(), str(k, 'TEXT'))
  const lookup = (n: string) => {
    const v = params.get(n.toLowerCase())
    if (v == null) return env.sheetParam(n)
    return v.startsWith('=') ? params.get(v.slice(1).trim().toLowerCase()) ?? v.slice(1) : v
  }
  const label = (r: Rec) => {
    if (r.type === 34) return info ? (inLibrary ? str(r, 'TEXT') : info.shown || str(r, 'TEXT')) : str(r, 'TEXT')
    return resolveRef(str(r, 'TEXT'), lookup)
  }
  // bodies first, then pins, then text
  const visible = kids.filter((k) => k.type !== 34 && k.type !== 41 ? partVisible(k, part, mode) : true)
  for (const k of visible) if (k.type !== 2 && k.type !== 34 && k.type !== 41 && k.type !== 4 && k.type !== 44 && k.type !== 45) {
    if (!drawPrimitive(env, k, label)) env.skipped.set(k.type, (env.skipped.get(k.type) ?? 0) + 1)
  }
  for (const k of visible) if (k.type === 2) drawPin(env, k, info ?? undefined)
  for (const k of visible) if (k.type === 4) drawPrimitive(env, k, label)
  env.probe = undefined
  // designator and parameters do not count toward the body's box
  for (const k of visible) if (k.type === 34 || k.type === 41) drawPrimitive(env, k, label)
  if (info) {
    info.box = probe
    const lines: string[] = []
    if (info.comment) lines.push(info.comment)
    if (info.libRef) lines.push(`${env.tr('라이브러리 참조', 'Library ref')}: ${info.libRef}`)
    if (info.footprint) lines.push(`${env.tr('풋프린트', 'Footprint')}: ${info.footprint}`)
    if (info.description) lines.push(info.description)
    if (info.parts > 1) lines.push(env.tr(`파트 ${info.currentPart}/${info.parts}`, `Part ${info.currentPart} of ${info.parts}`))
    env.hits.push({ kind: 'component', box: probe, title: info.shown || info.libRef, lines, comp: info.index })
  }
  return probe
}

function drawBorder(env: DrawEnv, w: number, h: number, sheet: Rec | null): void {
  const m = sheet && sheet.props.has('CUSTOMMARGINWIDTH') && bool(sheet, 'USECUSTOMSHEET') ? coord(sheet, 'CUSTOMMARGINWIDTH') : 20
  const xz = sheet && bool(sheet, 'USECUSTOMSHEET') && sheet.props.has('CUSTOMXZONES') ? int(sheet, 'CUSTOMXZONES') : Math.max(2, Math.round(w / 250))
  const yz = sheet && bool(sheet, 'USECUSTOMSHEET') && sheet.props.has('CUSTOMYZONES') ? int(sheet, 'CUSTOMYZONES') : Math.max(2, Math.round(h / 250))
  const c = sheet ? recColor(sheet, 'COLOR', '#000000') : '#000000'
  const col = env.svg.paint(c)
  env.svg.push(`<rect x="0" y="${fmt(-h)}" width="${fmt(w)}" height="${fmt(h)}" fill="none" stroke="${col}" stroke-width="0.8"/>`)
  if (m <= 0) return
  env.svg.push(`<rect x="${fmt(m)}" y="${fmt(-h + m)}" width="${fmt(w - 2 * m)}" height="${fmt(h - 2 * m)}" fill="none" stroke="${col}" stroke-width="0.8"/>`)
  const showZones = !sheet || !sheet.props.has('REFERENCEZONESON') || bool(sheet, 'REFERENCEZONESON')
  if (!showZones) return
  let d = ''
  const zx = Math.max(1, Math.min(xz, 64))
  const zy = Math.max(1, Math.min(yz, 64))
  for (let i = 1; i < zx; i++) {
    const x = (w * i) / zx
    d += `M${fmt(x)} ${fmt(-h)}v${fmt(m)}M${fmt(x)} 0v${fmt(-m)}`
  }
  for (let i = 1; i < zy; i++) {
    const y = -h + (h * i) / zy
    d += `M0 ${fmt(y)}h${fmt(m)}M${fmt(w)} ${fmt(y)}h${fmt(-m)}`
  }
  env.svg.push(`<path d="${d}" stroke="${col}" stroke-width="0.6" fill="none"/>`)
  const fs = Math.min(m * 0.6, 10)
  for (let i = 0; i < zx; i++) {
    const x = (w * (i + 0.5)) / zx
    for (const y of [-h + m / 2, -m / 2]) env.svg.push(`<text x="${fmt(x)}" y="${fmt(y + fs * 0.35)}" font-size="${fmt(fs)}" text-anchor="middle" font-family="system-ui, sans-serif" fill="${col}">${i + 1}</text>`)
  }
  for (let i = 0; i < zy; i++) {
    const y = -h + (h * (i + 0.5)) / zy
    const letter = String.fromCharCode(65 + (i % 26))
    for (const x of [m / 2, w - m / 2]) env.svg.push(`<text x="${fmt(x)}" y="${fmt(y + fs * 0.35)}" font-size="${fmt(fs)}" text-anchor="middle" font-family="system-ui, sans-serif" fill="${col}">${letter}</text>`)
  }
}

/** Altium's standard title block, filled from the sheet parameters. */
function drawTitleBlock(env: DrawEnv, w: number, sheet: Rec, param: (n: string) => string | undefined, fileName: string): void {
  const m = 20
  const bw = 350
  const bh = 80
  const x0 = w - m - bw
  const y0 = m // bottom (sheet coords, y up)
  const c = recColor(sheet, 'COLOR', '#000000')
  const col = env.svg.paint(c)
  const Y = (y: number) => fmt(-y)
  let d = `M${fmt(x0)} ${Y(y0)}V${Y(y0 + bh)}H${fmt(x0 + bw)}`
  d += `M${fmt(x0)} ${Y(y0 + 50)}H${fmt(x0 + bw)}M${fmt(x0)} ${Y(y0 + 30)}H${fmt(x0 + bw)}M${fmt(x0)} ${Y(y0 + 20)}H${fmt(x0 + bw)}M${fmt(x0)} ${Y(y0 + 10)}H${fmt(x0 + bw)}`
  d += `M${fmt(x0 + 50)} ${Y(y0 + 50)}V${Y(y0 + 30)}M${fmt(x0 + 280)} ${Y(y0 + 50)}V${Y(y0 + 30)}M${fmt(x0 + 200)} ${Y(y0 + 20)}V${Y(y0 + 0)}`
  env.svg.push(`<path d="${d}" stroke="${col}" stroke-width="0.8" fill="none"/>`)
  const lbl = (t: string, x: number, y: number, size = 6) => drawText(env, t, x, y, { color: c, size })
  const val = (t: string | undefined, x: number, y: number) => t && t !== '*' && drawText(env, t, x, y, { color: c, size: 10, font: env.model.systemFont })
  lbl('Title', x0 + 2, y0 + 74)
  val(param('title'), x0 + 30, y0 + 55)
  lbl('Size', x0 + 2, y0 + 44)
  val(sizeLetter(sheet), x0 + 8, y0 + 33)
  lbl('Number', x0 + 52, y0 + 44)
  val(param('documentnumber'), x0 + 60, y0 + 33)
  lbl('Revision', x0 + 282, y0 + 44)
  val(param('revision'), x0 + 290, y0 + 33)
  lbl('Date:', x0 + 2, y0 + 22)
  val(param('date') ?? param('currentdate'), x0 + 30, y0 + 22)
  lbl('Sheet', x0 + 202, y0 + 22)
  const sn = param('sheetnumber')
  const st = param('sheettotal')
  if (sn || st) lbl(`${sn ?? '*'} of ${st ?? '*'}`, x0 + 230, y0 + 22, 8)
  lbl('File:', x0 + 2, y0 + 12)
  val(fileName || param('documentname'), x0 + 30, y0 + 12)
  lbl('Drawn By:', x0 + 202, y0 + 12)
  val(param('drawnby') ?? param('author'), x0 + 240, y0 + 12)
}

const sizeLetter = (sheet: Rec) => (bool(sheet, 'USECUSTOMSHEET') ? '' : SHEET_SIZES[int(sheet, 'SHEETSTYLE')]?.[0] ?? '')

// -------------------------------------------------------------------------------------------- nets

export interface SchNet {
  name: string
  /** Named by a label, port or power object (not generated). */
  named: boolean
  pins: { comp: string; pin: string; name: string }[]
  labels: string[]
}

/** Connectivity of one sheet: wires joined where an end touches another wire (or a junction), pins,
 *  net labels, power ports, ports and sheet entries on wires; same-named labels and power ports join. */
export function buildNets(model: SchModel, components: SchComponent[]): { nets: SchNet[]; wireNet: Map<string, number> } {
  type Seg = [number, number, number, number, number]
  const segs: Seg[] = []
  const wires: Rec[] = []
  for (const r of model.records)
    if (r.type === 27) {
      const pts = points(r)
      for (let i = 1; i < pts.length; i++) segs.push([pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1], wires.length])
      wires.push(r)
    }
  const parent: number[] = []
  const node = () => {
    parent.push(parent.length)
    return parent.length - 1
  }
  const find = (a: number): number => {
    while (parent[a] !== a) {
      parent[a] = parent[parent[a]]
      a = parent[a]
    }
    return a
  }
  const union = (a: number, b: number) => {
    const x = find(a)
    const y = find(b)
    if (x !== y) parent[x] = y
  }
  const wireNode = wires.map(() => node())
  // spatial grid of segments
  const CELL = 50
  const grid = new Map<string, number[]>()
  segs.forEach((s, i) => {
    const x0 = Math.floor(Math.min(s[0], s[2]) / CELL)
    const x1 = Math.floor(Math.max(s[0], s[2]) / CELL)
    const y0 = Math.floor(Math.min(s[1], s[3]) / CELL)
    const y1 = Math.floor(Math.max(s[1], s[3]) / CELL)
    if ((x1 - x0 + 1) * (y1 - y0 + 1) > 4000) return
    for (let gx = x0; gx <= x1; gx++)
      for (let gy = y0; gy <= y1; gy++) {
        const k = `${gx},${gy}`
        const a = grid.get(k)
        if (a) a.push(i)
        else grid.set(k, [i])
      }
  })
  const onSeg = (x: number, y: number, s: Seg) => {
    const eps = 0.01
    if (x < Math.min(s[0], s[2]) - eps || x > Math.max(s[0], s[2]) + eps || y < Math.min(s[1], s[3]) - eps || y > Math.max(s[1], s[3]) + eps) return false
    const cross = (s[2] - s[0]) * (y - s[1]) - (s[3] - s[1]) * (x - s[0])
    const len = Math.hypot(s[2] - s[0], s[3] - s[1]) || 1
    return Math.abs(cross) / len < eps * 5
  }
  const segsAt = (x: number, y: number): Seg[] => (grid.get(`${Math.floor(x / CELL)},${Math.floor(y / CELL)}`) ?? []).map((i) => segs[i]).filter((s) => onSeg(x, y, s))
  const key = (x: number, y: number) => `${Math.round(x * 100)},${Math.round(y * 100)}`
  const points0 = new Map<string, number>()
  const atPoint = (x: number, y: number, n: number) => {
    const k = key(x, y)
    const o = points0.get(k)
    if (o != null) union(o, n)
    else points0.set(k, n)
    for (const s of segsAt(x, y)) union(n, wireNode[s[4]])
  }
  // wire ends touch other wires
  for (const s of segs) {
    atPoint(s[0], s[1], wireNode[s[4]])
    atPoint(s[2], s[3], wireNode[s[4]])
  }
  for (const r of model.records) if (r.type === 29) atPoint(coord(r, 'LOCATION.X'), coord(r, 'LOCATION.Y'), node())
  const names: { n: number; name: string; rank: number }[] = []
  const pinNodes: { n: number; comp: string; pin: string; name: string }[] = []
  for (const c of components) {
    if (!c.designator) continue
    for (const p of c.pins) {
      if (p.part > 0 && c.parts > 1 && p.part !== c.currentPart) continue
      const n = node()
      atPoint(p.end[0], p.end[1], n)
      pinNodes.push({ n, comp: c.shown || c.designator, pin: p.designator, name: p.name })
      if (p.hidden && p.name && p.electrical === 7) names.push({ n, name: p.name, rank: 0 })
    }
  }
  for (const r of model.records) {
    const X = coord(r, 'LOCATION.X')
    const Y = coord(r, 'LOCATION.Y')
    if (r.type === 25 && str(r, 'TEXT')) {
      const n = node()
      atPoint(X, Y, n)
      names.push({ n, name: str(r, 'TEXT'), rank: 2 })
    } else if (r.type === 17 && str(r, 'TEXT')) {
      const n = node()
      atPoint(X, Y, n)
      names.push({ n, name: str(r, 'TEXT'), rank: 3 })
    } else if (r.type === 18 && str(r, 'NAME')) {
      const n = node()
      const len = coord(r, 'WIDTH') || 50
      const vertical = int(r, 'STYLE') >= 4
      atPoint(X, Y, n)
      atPoint(vertical ? X : X + len, vertical ? Y + len : Y, n)
      names.push({ n, name: str(r, 'NAME'), rank: 2 })
    } else if ((r.type === 16 || r.type === 221) && str(r, 'NAME')) {
      const owner = model.records[int(r, 'OWNERINDEX', -1)]
      if (!owner) continue
      const SX = coord(owner, 'LOCATION.X')
      const SY = coord(owner, 'LOCATION.Y')
      const side = int(r, 'SIDE')
      const off = entryOffset(r)
      const at: Pt = side === 0 ? [SX, SY - off] : side === 1 ? [SX + coord(owner, 'XSIZE'), SY - off] : side === 2 ? [SX + off, SY] : [SX + off, SY - coord(owner, 'YSIZE')]
      const n = node()
      atPoint(at[0], at[1], n)
      names.push({ n, name: str(r, 'NAME'), rank: 1 })
    }
  }
  // same names join (labels and power ports are global to the sheet)
  const byName = new Map<string, number>()
  for (const x of names) {
    const k = x.name.toUpperCase()
    const o = byName.get(k)
    if (o != null) union(o, x.n)
    else byName.set(k, x.n)
  }
  const groups = new Map<number, SchNet & { rank: number }>()
  const get = (n: number) => {
    const root = find(n)
    let g = groups.get(root)
    if (!g) groups.set(root, (g = { name: '', named: false, pins: [], labels: [], rank: -1 }))
    return g
  }
  for (const x of names) {
    const g = get(x.n)
    if (!g.labels.includes(x.name)) g.labels.push(x.name)
    if (x.rank > g.rank) {
      g.rank = x.rank
      g.name = x.name
      g.named = true
    }
  }
  for (const p of pinNodes) get(p.n).pins.push({ comp: p.comp, pin: p.pin, name: p.name })
  const nets: SchNet[] = []
  const rootIndex = new Map<number, number>()
  for (const [root, g] of groups) {
    if (!g.pins.length && !g.named) continue
    if (!g.named) {
      if (g.pins.length < 2) continue
      const first = [...g.pins].sort((a, b) => natural(a.comp, b.comp) || natural(a.pin, b.pin))[0]
      g.name = `Net${first.comp}_${first.pin}`
    }
    g.pins.sort((a, b) => natural(a.comp, b.comp) || natural(a.pin, b.pin))
    rootIndex.set(root, nets.length)
    nets.push({ name: g.name, named: g.named, pins: g.pins, labels: g.labels })
  }
  const wireNet = new Map<string, number>()
  for (const s of segs) {
    const i = rootIndex.get(find(wireNode[s[4]]))
    if (i != null) wireNet.set(`${s[0]},${-s[1]},${s[2]},${-s[3]}`, i)
  }
  return { nets: nets.sort((a, b) => natural(a.name, b.name)), wireNet }
}

/** Natural order: U2 before U10. */
export function natural(a: string, b: string): number {
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })
}

// --------------------------------------------------------------------------------------------- BOM

export interface BomRow {
  qty: number
  designators: string[]
  comment: string
  footprint: string
  libRef: string
  description: string
}

/** Components grouped by comment, footprint and library reference; multi-part components count once;
 *  graphical and "no BOM" kinds are left out. */
export function bom(components: SchComponent[]): BomRow[] {
  const rows = new Map<string, BomRow>()
  const seen = new Set<string>()
  for (const c of components) {
    if (c.kind === 2 || c.kind === 4 || c.kind === 5) continue
    const des = c.designator || '?'
    const key = `${c.comment}\u0000${c.footprint}\u0000${c.libRef}`
    if (seen.has(`${key}\u0000${des}`)) continue
    seen.add(`${key}\u0000${des}`)
    let row = rows.get(key)
    if (!row) rows.set(key, (row = { qty: 0, designators: [], comment: c.comment, footprint: c.footprint, libRef: c.libRef, description: c.description }))
    row.qty++
    row.designators.push(des)
  }
  const out = [...rows.values()]
  for (const r of out) r.designators.sort(natural)
  return out.sort((a, b) => natural(a.designators[0] ?? '', b.designators[0] ?? ''))
}

/** Sheet symbols on this sheet: name, file name, entries. */
export function sheetSymbols(model: SchModel): { name: string; file: string; entries: string[] }[] {
  const out: { name: string; file: string; entries: string[] }[] = []
  for (const r of model.records)
    if (r.type === 15) {
      const kids = model.kids[r.index] ?? []
      out.push({
        name: str(kids.find((k) => k.type === 32) ?? r, 'TEXT'),
        file: str(kids.find((k) => k.type === 33) ?? r, 'TEXT'),
        entries: kids.filter((k) => k.type === 16).map((k) => str(k, 'NAME'))
      })
    }
  return out
}

export { color }
