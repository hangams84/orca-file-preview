/** Altium PCB documents (.PcbDoc) and footprint libraries (.PcbLib): OLE/CFB storages of binary primitive
 *  records (Tracks6, Arcs6, Pads6, Vias6, Fills6, Texts6, (ShapeBased)Regions6) and property lists (Board6,
 *  Components6, Nets6, Polygons6, Classes6), read into one model and drawn as a layered 2D board.
 *  Coordinates are stored in 1/10000 mil; the model uses mils. */
import { isCfb, readCfb, type Cfb } from '../legacy/cfb.ts'
import { AltiumError, mils, parseProps, readTextRecords, real, str, bool, int } from './records.ts'
import type { Pt } from './svg.ts'

export const L_TOP = 1
export const L_BOTTOM = 32
export const L_MULTI = 74

export interface PcbLayer {
  id: number
  name: string
  /** copper, overlay, paste, solder, plane, mech, other */
  kind: 'copper' | 'overlay' | 'paste' | 'solder' | 'plane' | 'mech' | 'other' | 'multi'
  side: 'top' | 'bottom' | 'inner' | 'none'
}

export interface Track {
  layer: number
  net: number
  comp: number
  x1: number
  y1: number
  x2: number
  y2: number
  w: number
}
export interface Arc {
  layer: number
  net: number
  comp: number
  x: number
  y: number
  r: number
  sa: number
  ea: number
  w: number
}
export interface Pad {
  layer: number
  net: number
  comp: number
  name: string
  x: number
  y: number
  /** Top, middle and bottom sizes and shapes (1 round, 2 rect, 3 octagonal, 9 rounded rect). */
  size: [number, number][]
  shape: number[]
  /** Corner radius in percent for rounded rectangles (top, bottom). */
  radius: number[]
  hole: number
  holeShape: number
  slot: number
  slotRot: number
  rot: number
  plated: boolean
}
export interface Via {
  net: number
  x: number
  y: number
  d: number
  hole: number
  from: number
  to: number
}
export interface Fill {
  layer: number
  net: number
  comp: number
  x1: number
  y1: number
  x2: number
  y2: number
  rot: number
}
export interface Region {
  layer: number
  net: number
  comp: number
  outline: Pt[]
  holes: Pt[][]
  cutout: boolean
  kind: number
}
export interface Text {
  layer: number
  comp: number
  x: number
  y: number
  h: number
  rot: number
  mirror: boolean
  text: string
  isDesignator: boolean
  isComment: boolean
  font: string
  trueType: boolean
}
export interface Component {
  designator: string
  pattern: string
  x: number
  y: number
  rot: number
  layer: string
  description: string
  libRef: string
  footprintLib: string
  nameOn: boolean
  commentOn: boolean
  comment: string
  params: [string, string][]
}

export interface Prims {
  tracks: Track[]
  arcs: Arc[]
  pads: Pad[]
  vias: Via[]
  fills: Fill[]
  regions: Region[]
  texts: Text[]
  /** Kinds of primitives not drawn (3D bodies …). */
  skipped: number
}

export interface Footprint extends Prims {
  name: string
  description: string
  height: string
}

export interface PcbModel extends Prims {
  library: boolean
  version: string
  layers: PcbLayer[]
  /** Board outline (mils, y up), from Board6. */
  outline: Pt[]
  components: Component[]
  nets: string[]
  classes: { name: string; kind: number; members: string[] }[]
  polygons: { layer: string; net: string; name: string }[]
  footprints: Footprint[]
  board: Map<string, string>
  truncated: boolean
}

// ------------------------------------------------------------------------------------------ layers

const MECH_NAMES = (n: number) => `Mechanical ${n}`
/** Name and kind of a legacy layer id (1–74). */
export function layerInfo(id: number, names?: Map<number, string>): PcbLayer {
  const named = names?.get(id)
  const mk = (name: string, kind: PcbLayer['kind'], side: PcbLayer['side']): PcbLayer => ({ id, name: named || name, kind, side })
  if (id === 1) return mk('Top Layer', 'copper', 'top')
  if (id >= 2 && id <= 31) return mk(`Mid-Layer ${id - 1}`, 'copper', 'inner')
  if (id === 32) return mk('Bottom Layer', 'copper', 'bottom')
  if (id === 33) return mk('Top Overlay', 'overlay', 'top')
  if (id === 34) return mk('Bottom Overlay', 'overlay', 'bottom')
  if (id === 35) return mk('Top Paste', 'paste', 'top')
  if (id === 36) return mk('Bottom Paste', 'paste', 'bottom')
  if (id === 37) return mk('Top Solder', 'solder', 'top')
  if (id === 38) return mk('Bottom Solder', 'solder', 'bottom')
  if (id >= 39 && id <= 54) return mk(`Internal Plane ${id - 38}`, 'plane', 'inner')
  if (id === 55) return mk('Drill Guide', 'other', 'none')
  if (id === 56) return mk('Keep-Out Layer', 'other', 'none')
  if (id >= 57 && id <= 72) return mk(MECH_NAMES(id - 56), 'mech', 'none')
  if (id === 73) return mk('Drill Drawing', 'other', 'none')
  if (id === 74) return mk('Multi-Layer', 'multi', 'none')
  return mk(`Layer ${id}`, 'other', 'none')
}

/** V7 layer names of property-list primitives (`TOP`, `MID1`, `MECHANICAL3` …) → legacy id. */
export function v7Layer(name: string): number {
  const n = name.toUpperCase().replace(/\s+/g, '')
  const fixed: Record<string, number> = {
    TOP: 1,
    BOTTOM: 32,
    TOPOVERLAY: 33,
    BOTTOMOVERLAY: 34,
    TOPPASTE: 35,
    BOTTOMPASTE: 36,
    TOPSOLDER: 37,
    BOTTOMSOLDER: 38,
    DRILLGUIDE: 55,
    KEEPOUT: 56,
    DRILLDRAWING: 73,
    MULTILAYER: 74
  }
  if (fixed[n]) return fixed[n]
  let m = /^MID(\d+)$/.exec(n)
  if (m) return 1 + Number(m[1])
  m = /^PLANE(\d+)$/.exec(n)
  if (m) return 38 + Number(m[1])
  m = /^MECHANICAL(\d+)$/.exec(n)
  if (m && Number(m[1]) <= 16) return 56 + Number(m[1])
  return 0
}

// --------------------------------------------------------------------------------------- binary reading

const U = 1 / 10000 // internal units → mil

class Reader {
  dv: DataView
  constructor(public b: Uint8Array) {
    this.dv = new DataView(b.buffer, b.byteOffset, b.byteLength)
  }
  i32(o: number): number {
    return o + 4 <= this.b.length ? this.dv.getInt32(o, true) : 0
  }
  u32(o: number): number {
    return o + 4 <= this.b.length ? this.dv.getUint32(o, true) : 0
  }
  u16(o: number): number {
    return o + 2 <= this.b.length ? this.dv.getUint16(o, true) : 0
  }
  f64(o: number): number {
    if (o + 8 > this.b.length) return 0
    const v = this.dv.getFloat64(o, true)
    return Number.isFinite(v) ? v : 0
  }
  u8(o: number): number {
    return this.b[o] ?? 0
  }
}

const net16 = (r: Reader, o: number) => {
  const v = r.u16(o)
  return v === 0xffff ? -1 : v
}

/** Subrecords per primitive kind (each: 32-bit length + bytes). */
const SUBRECORDS: Record<number, number> = { 1: 1, 2: 6, 3: 1, 4: 1, 5: 2, 6: 1, 11: 1, 12: 1 }

export function emptyPrims(): Prims {
  return { tracks: [], arcs: [], pads: [], vias: [], fills: [], regions: [], texts: [], skipped: 0 }
}

/** Reads a stream of primitives (one kind per PcbDoc stream; mixed in a footprint). Stops at an unknown kind. */
export function readPrims(d: Uint8Array, start: number, out: Prims, wide?: Map<number, string>, shapeHint?: boolean, limit = 2_000_000): boolean {
  const r = new Reader(d)
  let o = start
  let n = 0
  while (o < d.length && n++ < limit) {
    const kind = d[o]
    const subs = SUBRECORDS[kind]
    if (!subs) return o >= d.length
    o++
    const parts: Uint8Array[] = []
    for (let i = 0; i < subs; i++) {
      const len = r.u32(o)
      o += 4
      if (len > d.length - o) return false
      parts.push(d.subarray(o, o + len))
      o += len
    }
    try {
      addPrim(kind, parts, out, wide, shapeHint)
    } catch {
      out.skipped++
    }
  }
  return true
}

function addPrim(kind: number, parts: Uint8Array[], out: Prims, wide?: Map<number, string>, shapeHint?: boolean): void {
  const b = parts[0]
  const r = new Reader(b)
  const layer = r.u8(0)
  const net = net16(r, 3)
  const comp = net16(r, 7)
  switch (kind) {
    case 4:
      out.tracks.push({ layer, net, comp, x1: r.i32(13) * U, y1: r.i32(17) * U, x2: r.i32(21) * U, y2: r.i32(25) * U, w: r.i32(29) * U })
      return
    case 1:
      out.arcs.push({ layer, net, comp, x: r.i32(13) * U, y: r.i32(17) * U, r: r.i32(21) * U, sa: r.f64(25), ea: r.f64(33), w: r.i32(41) * U })
      return
    case 3:
      out.vias.push({ net, x: r.i32(13) * U, y: r.i32(17) * U, d: r.i32(21) * U, hole: r.i32(25) * U, from: r.u8(29), to: r.u8(30) })
      return
    case 6:
      out.fills.push({ layer, net, comp, x1: r.i32(13) * U, y1: r.i32(17) * U, x2: r.i32(21) * U, y2: r.i32(25) * U, rot: r.f64(29) })
      return
    case 5: {
      const s = parts[1] ?? new Uint8Array(0)
      let text = new TextDecoder('windows-1252').decode(s.subarray(1, 1 + (s[0] ?? 0)))
      const wi = b.length >= 119 ? r.u32(115) : -1
      const w = wide?.get(wi)
      if (w != null && (text.includes('?') || !text) && w.length >= text.length - 1) text = w
      let font = ''
      for (let i = 46; i + 1 < Math.min(b.length, 110); i += 2) {
        const c = r.u16(i)
        if (!c) break
        font += String.fromCharCode(c)
      }
      out.texts.push({
        layer,
        comp,
        x: r.i32(13) * U,
        y: r.i32(17) * U,
        h: r.i32(21) * U,
        rot: r.f64(27),
        mirror: r.u8(35) !== 0,
        text,
        isComment: r.u8(40) !== 0,
        isDesignator: r.u8(41) !== 0,
        trueType: r.u8(43) === 1,
        font
      })
      return
    }
    case 2: {
      const name = new TextDecoder('windows-1252').decode(b.subarray(1, 1 + (b[0] ?? 0)))
      const m = new Reader(parts[4] ?? new Uint8Array(0))
      const ss = parts[5] && parts[5].length >= 596 ? new Reader(parts[5]) : null
      const size: [number, number][] = [
        [m.i32(21) * U, m.i32(25) * U],
        [m.i32(29) * U, m.i32(33) * U],
        [m.i32(37) * U, m.i32(41) * U]
      ]
      const shape = [m.u8(49), m.u8(50), m.u8(51)]
      const radius = [0, 0, 0]
      let holeShape = 0
      let slot = 0
      let slotRot = 0
      if (ss) {
        holeShape = ss.u8(262)
        slot = ss.i32(263) * U
        slotRot = ss.f64(267)
        if (ss.u8(531)) {
          const top = ss.u8(532)
          const bot = ss.u8(532 + 31)
          if (top === 9) {
            shape[0] = 9
            radius[0] = ss.u8(564)
          }
          if (bot === 9) {
            shape[2] = 9
            radius[2] = ss.u8(564 + 31)
          }
        }
      }
      out.pads.push({
        layer: m.u8(0),
        net: net16(m, 3),
        comp: net16(m, 7),
        name,
        x: m.i32(13) * U,
        y: m.i32(17) * U,
        size,
        shape,
        radius,
        hole: m.i32(45) * U,
        holeShape,
        slot,
        slotRot,
        rot: m.f64(52),
        plated: m.u8(60) !== 0
      })
      return
    }
    case 11: {
      const propLen = r.u32(18)
      if (22 + propLen > b.length) throw new Error('region')
      const props = parseProps(b.subarray(22, 22 + propLen))
      let o = 22 + propLen
      const count = r.u32(o)
      o += 4
      const outline: Pt[] = []
      const rest = b.length - o
      const shapeBased = shapeHint ?? (rest === count * 16 ? false : rest === count * 37 ? true : guessShapeBased(r, o, count))
      if (shapeBased) {
        for (let i = 0; i < count && o + 37 <= b.length; i++, o += 37) outline.push([r.i32(o + 1) * U, r.i32(o + 5) * U])
      } else {
        for (let i = 0; i < count && o + 16 <= b.length; i++, o += 16) outline.push([r.f64(o) * U, r.f64(o + 8) * U])
      }
      const holes: Pt[][] = []
      const holeCount = r.u16(14)
      for (let h = 0; h < holeCount && o + 4 <= b.length; h++) {
        const n = r.u32(o)
        o += 4
        const hole: Pt[] = []
        for (let i = 0; i < n && o + 16 <= b.length; i++, o += 16) hole.push([r.f64(o) * U, r.f64(o + 8) * U])
        if (hole.length > 2) holes.push(hole)
      }
      const v7 = str(props, 'V7_LAYER')
      const lay = v7 ? v7Layer(v7) || layer : layer
      out.regions.push({ layer: lay, net, comp, outline, holes, cutout: bool(props, 'ISBOARDCUTOUT') || int(props, 'KIND') === 1, kind: int(props, 'KIND') })
      return
    }
    default:
      out.skipped++
  }
}

/** Shape-based vertices are 37 bytes (flag, 5 int32, 2 doubles); plain ones two doubles. Tell them apart by the
 *  first vertex: a plain vertex's doubles are large and finite; a shape-based one starts with a 0/1 flag. */
function guessShapeBased(r: Reader, o: number, count: number): boolean {
  if (!count) return false
  const flag = r.u8(o)
  if (flag > 1) return false
  const x = r.i32(o + 1)
  const y = r.i32(o + 5)
  const dx = r.f64(o)
  // a plain vertex: the double is a plausible coordinate in internal units
  const plain = Math.abs(dx) > 1 && Math.abs(dx) < 1e10 && Number.isInteger(Math.round(dx))
  const sb = Math.abs(x) < 2e9 && Math.abs(y) < 2e9
  return sb && !plain
}

function readWide(d: Uint8Array | null): Map<number, string> {
  const out = new Map<number, string>()
  if (!d) return out
  const r = new Reader(d)
  let o = 0
  // the stream is property lists: |ENCODEDTEXT<n>=<UTF-16 code units, comma-separated>|
  const records = readTextRecords(d)
  for (const p of records)
    for (const [k, v] of p) {
      const m = /^ENCODEDTEXT(\d+)$/.exec(k)
      if (m) out.set(Number(m[1]), String.fromCharCode(...v.split(',').map(Number).filter((n) => n > 0 && n < 65536)))
    }
  if (out.size) return out
  // otherwise: index, byte length, UTF-16LE text
  while (o + 8 <= d.length) {
    const idx = r.u32(o)
    const len = r.u32(o + 4)
    o += 8
    if (len > d.length - o) break
    let s = ''
    for (let i = 0; i + 1 < len; i += 2) {
      const c = r.u16(o + i)
      if (!c) break
      s += String.fromCharCode(c)
    }
    out.set(idx, s)
    o += len
  }
  return out
}

// --------------------------------------------------------------------------------------------- PcbDoc

const textOf = (b: Uint8Array | null): string => {
  if (!b) return ''
  let s = ''
  for (let i = 0; i < Math.min(b.length, 200); i++) if (b[i] >= 32 && b[i] < 127) s += String.fromCharCode(b[i])
  return s
}

export function isPcbDoc(c: Cfb): boolean {
  return !!c.open?.('Board6/Data') || !!c.open?.('Tracks6/Data') || /PCB\s*\d/.test(textOf(c.stream('FileHeader')))
}

export function readPcb(bytes: Uint8Array): PcbModel {
  if (!isCfb(bytes)) throw new AltiumError('unsupported', 'ASCII PCB')
  let c: Cfb
  try {
    c = readCfb(bytes)
  } catch (e) {
    throw new AltiumError('damaged', (e as Error).message)
  }
  const open = (p: string) => c.open?.(p) ?? null
  const head = textOf(c.stream('FileHeader'))
  const library = /Library/i.test(head) || (!!open('Library/Data') && !open('Board6/Data'))
  if (!library && !open('Board6/Data') && !open('Tracks6/Data') && !/PCB/i.test(head)) throw new AltiumError('not-altium', 'not an Altium PCB file')
  const model: PcbModel = {
    ...emptyPrims(),
    library,
    version: /PCB \d+\.\d+[A-Za-z ]*File/.exec(head)?.[0] ?? head.replace(/^[^A-Za-z]*/, '').trim().slice(0, 40),
    layers: [],
    outline: [],
    components: [],
    nets: [],
    classes: [],
    polygons: [],
    footprints: [],
    board: new Map(),
    truncated: false
  }
  const names = new Map<number, string>()
  const enabledMech = new Set<number>()
  const boardRec = readTextRecords(open(library ? 'Library/Data' : 'Board6/Data'), 4)[0] ?? new Map<string, string>()
  model.board = boardRec
  for (let i = 1; i <= 82; i++) {
    const n = boardRec.get(`LAYER${i}NAME`)
    if (n) names.set(i, n)
    if (bool(boardRec, `LAYER${i}MECHENABLED`)) enabledMech.add(i)
  }
  // copper stack: from Top along LAYERnNEXT to Bottom
  const stack: number[] = []
  if (boardRec.has('LAYER1NEXT')) {
    let id = 1
    const seen = new Set<number>()
    while (id && !seen.has(id) && stack.length < 90) {
      seen.add(id)
      stack.push(id)
      if (id === 32) break
      id = int(boardRec, `LAYER${id}NEXT`)
    }
  }
  if (library) {
    readLibrary(c, model)
  } else {
    const wide = readWide(open('WideStrings6/Data'))
    const prim = (s: string) => {
      const d = open(`${s}/Data`)
      if (d && !readPrims(d, 0, model, wide, s === 'ShapeBasedRegions6' ? true : s === 'Regions6' ? false : undefined)) model.truncated = true
    }
    for (const s of ['Tracks6', 'Arcs6', 'Pads6', 'Vias6', 'Fills6', 'Texts6']) prim(s)
    if (open('ShapeBasedRegions6/Data')?.length) prim('ShapeBasedRegions6')
    else prim('Regions6')
    for (const p of readTextRecords(open('Nets6/Data'))) model.nets.push(str(p, 'NAME'))
    for (const p of readTextRecords(open('Components6/Data')))
      model.components.push({
        designator: str(p, 'SOURCEDESIGNATOR') || str(p, 'NAME'),
        pattern: str(p, 'PATTERN'),
        x: mils(p.get('X')),
        y: mils(p.get('Y')),
        rot: real(p, 'ROTATION'),
        layer: str(p, 'LAYER'),
        description: str(p, 'SOURCEDESCRIPTION') || str(p, 'FOOTPRINTDESCRIPTION'),
        libRef: str(p, 'SOURCELIBREFERENCE'),
        footprintLib: str(p, 'SOURCEFOOTPRINTLIBRARY'),
        nameOn: p.has('NAMEON') ? bool(p, 'NAMEON') : true,
        commentOn: bool(p, 'COMMENTON'),
        comment: '',
        params: []
      })
    for (const t of model.texts) {
      const comp = model.components[t.comp]
      if (!comp) continue
      if (t.isComment && !/^\./.test(t.text)) comp.comment = t.text
      if (t.isDesignator && !/^\./.test(t.text) && !comp.designator) comp.designator = t.text
    }
    for (const p of readTextRecords(open('Classes6/Data'))) {
      const members: string[] = []
      for (let i = 0; i < 100000 && p.has(`M${i}`); i++) members.push(str(p, `M${i}`))
      model.classes.push({ name: str(p, 'NAME'), kind: int(p, 'KIND'), members })
    }
    for (const p of readTextRecords(open('Polygons6/Data'))) {
      const n = int(p, 'NET', -1)
      model.polygons.push({ layer: str(p, 'LAYER'), net: n >= 0 ? model.nets[n] ?? '' : '', name: str(p, 'NAME') })
    }
    model.outline = boardOutline(boardRec)
  }
  // layers in use, ordered like the stack
  const used = new Set<number>()
  const use = (l: number) => l > 0 && used.add(l)
  const all: Prims[] = [model, ...model.footprints]
  for (const p of all) {
    for (const x of p.tracks) use(x.layer)
    for (const x of p.arcs) use(x.layer)
    for (const x of p.fills) use(x.layer)
    for (const x of p.regions) use(x.layer)
    for (const x of p.texts) use(x.layer)
    for (const x of p.pads) use(x.layer)
    if (p.vias.length) used.add(L_MULTI)
  }
  for (const id of stack) used.add(id)
  for (const id of enabledMech) if (id >= 57 && id <= 72) used.add(id)
  used.add(L_TOP)
  used.add(L_BOTTOM)
  const order = (id: number) => {
    const s = stack.indexOf(id)
    if (s >= 0) return s
    if (id === 1) return -1
    if (id >= 2 && id <= 31) return id
    if (id >= 39 && id <= 54) return 40 + id
    if (id === 32) return 99
    return 100 + id
  }
  model.layers = [...used].sort((a, b) => order(a) - order(b)).map((id) => layerInfo(id, names))
  return model
}

function readLibrary(c: Cfb, model: PcbModel): void {
  const storages = c.list?.('') ?? []
  const limit = 5000
  for (const st of storages) {
    if (model.footprints.length >= limit) break
    const data = c.open?.(`${st}/Data`)
    if (!data || /^(Library|FileVersionInfo|Textures|ModelsNoEmbed|Models|ComponentParamsTOC|LayerKindMapping|PadViaLibrary.*|EmbeddedFonts|FileHeader)$/i.test(st)) continue
    const params = c.open?.(`${st}/Parameters`)
    const p = params ? readTextRecords(params, 2)[0] ?? parseProps(params.subarray(4)) : new Map<string, string>()
    const fp: Footprint = { ...emptyPrims(), name: str(p, 'PATTERN') || st, description: str(p, 'DESCRIPTION'), height: str(p, 'HEIGHT') }
    // Data: the name (32-bit length, then a length byte and the text), then the primitives
    const r = new Reader(data)
    const len = r.u32(0)
    if (len > data.length - 4) {
      model.truncated = true
      continue
    }
    if (!str(p, 'PATTERN') && len > 1) fp.name = new TextDecoder('windows-1252').decode(data.subarray(5, 5 + data[4]))
    const wide = readWide(c.open?.(`${st}/WideStrings`) ?? null)
    if (!readPrims(data, 4 + len, fp, wide)) model.truncated = true
    model.footprints.push(fp)
  }
  model.footprints.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
}

/** Board outline vertices from Board6 (`KINDn`, `VXn`, `VYn`; arc vertices carry centre, radius and angles). */
export function boardOutline(p: Map<string, string>): Pt[] {
  const out: Pt[] = []
  for (let i = 0; i < 100000 && p.has(`VX${i}`); i++) {
    const x = mils(p.get(`VX${i}`))
    const y = mils(p.get(`VY${i}`))
    if (int(p, `KIND${i}`) === 1) {
      const cx = mils(p.get(`CX${i}`))
      const cy = mils(p.get(`CY${i}`))
      const r = mils(p.get(`R${i}`))
      const sa = real(p, `SA${i}`)
      const ea = real(p, `EA${i}`)
      // the arc runs from this vertex to the next; pick the direction whose start is nearest this vertex
      const pa = (a: number): Pt => [cx + r * Math.cos((a * Math.PI) / 180), cy + r * Math.sin((a * Math.PI) / 180)]
      const ds = Math.hypot(pa(sa)[0] - x, pa(sa)[1] - y)
      const de = Math.hypot(pa(ea)[0] - x, pa(ea)[1] - y)
      let span = ea - sa
      while (span <= 0) span += 360
      const n = Math.max(4, Math.ceil(span / 6))
      if (ds <= de) for (let k = 0; k <= n; k++) out.push(pa(sa + (span * k) / n))
      else for (let k = 0; k <= n; k++) out.push(pa(ea - (span * k) / n))
    } else out.push([x, y])
  }
  return out
}
