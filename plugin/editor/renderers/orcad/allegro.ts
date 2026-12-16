/** Cadence Allegro / OrCAD PCB Editor boards (.brd) and package drawings (.dra): an undocumented
 *  binary database. Format facts used here come from the reverse-engineering notes of KiCad's
 *  Allegro importer (gitlab.com/kicad/code/kicad, pcbnew/pcb_io/allegro/FORMAT.md); this is an
 *  independent, read-only reader of the parts that are stable across versions:
 *
 *  - the file header: magic (format generation), file role, object count, the Allegro version
 *    text, board units and divisor, string count and the heads of the top-level linked lists;
 *  - the string table at 0x1200 (`id, NUL-terminated text` padded to 4 bytes): net names,
 *    reference designators, padstack, footprint and device names and other text;
 *  - a few object kinds reached from the header's lists, located by their type tag and key:
 *    nets (0x1B), padstacks (0x1C), device types (0x06), footprint definitions (0x2B) with their
 *    placed instances (0x2D, position, rotation and side) and reference designators (0x07).
 *
 *  Board geometry (outline, tracks, pads, shapes) is not decoded. */
import { decodeBytes, i32, u32 } from './strings.ts'

export class AllegroError extends Error {
  readonly code: 'not-allegro' | 'damaged'
  constructor(code: 'not-allegro' | 'damaged', message: string) {
    super(message)
    this.code = code
  }
}

/** Header layout generations: before 18.0, 18.0, and 18.1 onwards. */
type Layout = 'v16' | 'v180' | 'v181'

export interface AllegroHeader {
  magic: number
  /** Release family, e.g. `17.2`, from the magic. */
  release: string
  layout: Layout | 'pre16'
  /** True when the magic is not one of the known values (read with the closest layout). */
  guessed: boolean
  role: number
  writer: number
  objectCount: number
  maxKey: number
  versionText: string
  units: number
  divisor: number
  stringCount: number
  /** File offset where the object data ends (the end of the 0x27 table), 0 when not known. */
  dataEnd: number
  lists: { head: number; tail: number }[]
}

export interface Placement {
  reference: string
  footprint: string
  x: number
  y: number
  /** Degrees. */
  rotation: number
  bottom: boolean
}

export interface Board {
  header: AllegroHeader
  /** id → text, in file order. */
  strings: Map<number, string>
  /** False when the string table ended before the count in the header. */
  stringsComplete: boolean
  nets: string[]
  padstacks: string[]
  footprints: { name: string; count: number }[]
  devices: string[]
  placements: Placement[]
  /** Lists (nets, padstacks, devices, footprints) that ended at a key this reader could not find. */
  listsBroken: string[]
  /** The header says the data runs past the end of the file. */
  truncated: boolean
}

const STRING_TABLE = 0x1200
const MAX_STRINGS = 5_000_000
const MAX_WALK = 2_000_000

const KNOWN: [number, string, Layout][] = [
  [0x00130000, '16.0', 'v16'],
  [0x00130200, '16.0–16.2', 'v16'],
  [0x00130400, '16.2', 'v16'],
  [0x00130500, '16.2', 'v16'],
  [0x00130c00, '16.4', 'v16'],
  [0x00131000, '16.5', 'v16'],
  [0x00131500, '16.6', 'v16'],
  [0x00140400, '17.2', 'v16'],
  [0x00140500, '17.2', 'v16'],
  [0x00140600, '17.2', 'v16'],
  [0x00140700, '17.2', 'v16'],
  [0x00140900, '17.4', 'v16'],
  [0x00140e00, '17.4', 'v16'],
  [0x00141500, '17.5', 'v16'],
  [0x00150000, '18.0', 'v180'],
  [0x00150200, '18.1', 'v181'],
  [0x00160100, '19.0', 'v181']
]

/** Format generation from the magic: `null` when the bytes are not an Allegro header. */
export function formatOf(magic: number): { release: string; layout: Layout | 'pre16'; guessed: boolean } | null {
  const masked = (magic & 0xffffff00) >>> 0
  for (const [m, release, layout] of KNOWN) if (m === masked) return { release, layout, guessed: false }
  const major = (magic >>> 16) & 0xffff
  const top = magic >>> 24
  // Allegro 14 and 15 keep the family in the top byte
  if (top >= 0x0f && top <= 0x12 && (magic & 0x00ff0000) === 0) return { release: "14–15", layout: 'pre16', guessed: false }
  if (major >= 0x0d && major <= 0x12) return { release: `${major - 3}.x`, layout: 'pre16', guessed: false }
  // later revisions of a known family: read with that family's layout, and say so
  if (major === 0x13 || major === 0x14) return { release: `${major - 3}.x`, layout: 'v16', guessed: true }
  if (major === 0x15) return { release: '18.x', layout: (magic & 0xff00) === 0 ? 'v180' : 'v181', guessed: true }
  if (major >= 0x16 && major <= 0x20) return { release: `${major - 3}.x`, layout: 'v181', guessed: true }
  return null
}

/** True when the first bytes look like an Allegro database header. */
export function isAllegro(b: Uint8Array): boolean {
  if (b.length < 0x200) return false
  const fmt = formatOf(u32(b, 0))
  if (!fmt) return false
  // older databases: only accept them when the header names Allegro
  if (fmt.layout === 'pre16') return /allegro/i.test(findVersionText(b))
  // role (1 board, 2 drawing, 7 module) and the two constant words around it
  const role = u32(b, 8)
  return u32(b, 4) < 0x100 && role > 0 && role < 0x100 && u32(b, 12) < 0x100
}

function cText(b: Uint8Array, o: number, max: number): string {
  let e = o
  while (e < o + max && e < b.length && b[e] !== 0) e++
  return decodeBytes(b.subarray(o, e)).trim()
}

export function readHeader(b: Uint8Array): AllegroHeader {
  if (!isAllegro(b)) throw new AllegroError('not-allegro', 'no Allegro header')
  const magic = u32(b, 0)
  const fmt = formatOf(magic)!
  const layout = fmt.layout
  const h: AllegroHeader = {
    magic,
    release: fmt.release,
    layout,
    guessed: fmt.guessed,
    role: u32(b, 8),
    writer: u32(b, 16),
    objectCount: u32(b, 20),
    maxKey: 0,
    versionText: '',
    units: 0,
    divisor: 0,
    stringCount: 0,
    dataEnd: 0,
    lists: []
  }
  if (layout === 'pre16') {
    // only the version text is in a predictable place; search the first header page for it
    h.versionText = findVersionText(b)
    return h
  }
  const v16 = layout === 'v16'
  const listBase = v16 ? 0x3c : 0x60
  const listCount = v16 ? 23 : 24
  for (let i = 0; i < listCount; i++) h.lists.push({ tail: u32(b, listBase + i * 8), head: u32(b, listBase + i * 8 + 4) })
  const vOff = v16 ? 0xf8 : layout === 'v180' ? 0x124 : 0x144
  h.versionText = cText(b, vOff, 60)
  h.maxKey = u32(b, vOff + 64)
  const unitsOff = v16 ? 0x180 : layout === 'v180' ? 0x18c : 0x1ac
  h.units = b[unitsOff]
  h.divisor = u32(b, v16 || layout === 'v180' ? 0x26c : 0x28c)
  h.stringCount = v16 ? u32(b, 0x194) : u32(b, 0x34)
  h.dataEnd = v16 ? u32(b, 0x18c) : u32(b, 0x28)
  return h
}

function findVersionText(b: Uint8Array): string {
  const head = decodeBytes(b.subarray(0, Math.min(b.length, 0x1200)).map((c) => (c >= 0x20 && c < 0x7f ? c : 0x0a)))
  const m = /[^\n]*allegro[^\n]*/i.exec(head)
  return m ? m[0].trim() : ''
}

/** The string table: `count` entries of `uint32 id, text, NUL`, each padded to 4 bytes. */
export function readStrings(b: Uint8Array, count: number): { strings: Map<number, string>; end: number; complete: boolean } {
  const strings = new Map<number, string>()
  let o = STRING_TABLE
  const n = Math.min(count, MAX_STRINGS)
  for (let i = 0; i < n; i++) {
    if (o + 4 > b.length) return { strings, end: o, complete: false }
    const id = u32(b, o)
    let e = o + 4
    while (e < b.length && b[e] !== 0) e++
    if (e >= b.length) return { strings, end: o, complete: false }
    strings.set(id, decodeBytes(b.subarray(o + 4, e)))
    o = (e + 4) & ~3
  }
  return { strings, end: o, complete: n === count }
}

// List positions in the header (see FORMAT.md, "Linked List Descriptors").
const LL_DEVICES = 1
const LL_NETS = 5
const LL_PADSTACKS = 6
const LL_FOOTPRINTS = 9

/** Locates objects by type tag and key: objects start on 4-byte boundaries with the type in the
 *  first byte and the key at +4. Candidates are checked with a per-type test; when random data
 *  also passes, following the list picks the candidate whose `next` leads on. */
class ObjectIndex {
  private maps = new Map<number, Map<number, number[]>>()
  private b: Uint8Array
  constructor(b: Uint8Array, start: number, tests: Map<number, (o: number) => boolean>) {
    this.b = b
    for (const t of tests.keys()) this.maps.set(t, new Map())
    const end = b.length - 16
    for (let o = start; o < end; o += 4) {
      const test = tests.get(b[o])
      if (!test) continue
      const key = u32(b, o + 4)
      if (key === 0 || !test(o)) continue
      const m = this.maps.get(b[o])!
      const at = m.get(key)
      if (!at) m.set(key, [o])
      else if (at.length < 8) at.push(o)
    }
  }
  /** The best candidate of `type` for `key`. */
  find(type: number, key: number): number | undefined {
    return this.maps.get(type)?.get(key)?.[0]
  }
  private has(types: number[], key: number): boolean {
    return types.some((t) => this.maps.get(t)?.has(key))
  }
  /** Follows `next` pointers from `head` until the tail key, 0, a loop or an unknown key. Lists may
   *  pass through objects of the other `via` types (their `next` is at +8); only objects of
   *  `type` are visited. Returns false when the list ended at a key that could not be found. */
  walk(type: number, via: number[], head: number, tail: number, nextAt: number, visit: (o: number) => void): boolean {
    const types = [type, ...via]
    const seen = new Set<number>()
    let key = head
    let n = 0
    while (key !== 0 && key !== tail && !seen.has(key) && n++ < MAX_WALK) {
      seen.add(key)
      // prefer a candidate whose `next` is the end or an object of the list's own type, then one
      // whose `next` is any object the list may pass through, then the first one found
      let pick: { o: number; t: number } | null = null
      let second: { o: number; t: number } | null = null
      let first: { o: number; t: number } | null = null
      for (const t of types) {
        for (const o of this.maps.get(t)?.get(key) ?? []) {
          first ??= { o, t }
          const next = u32(this.b, o + (t === type ? nextAt : 8))
          if (next === 0 || next === tail || this.has([type], next)) {
            pick = { o, t }
            break
          }
          if (!second && this.has(types, next)) second = { o, t }
        }
        if (pick) break
      }
      pick ??= second
      pick ??= first
      if (!pick) return false
      if (pick.t === type) visit(pick.o)
      key = u32(this.b, pick.o + (pick.t === type ? nextAt : 8))
    }
    return true
  }
}

export function readBoard(b: Uint8Array): Board {
  const header = readHeader(b)
  const board: Board = { header, strings: new Map(), stringsComplete: true, nets: [], padstacks: [], footprints: [], devices: [], placements: [], listsBroken: [], truncated: header.dataEnd > b.length }
  if (header.layout === 'pre16') return board
  if (header.stringCount > MAX_STRINGS || b.length < STRING_TABLE) throw new AllegroError('damaged', 'string table out of range')
  const st = readStrings(b, header.stringCount)
  board.strings = st.strings
  board.stringsComplete = st.complete
  if (!st.complete) return board

  const str = (id: number) => (id ? st.strings.get(id) : undefined)
  const isStr = (o: number) => st.strings.has(u32(b, o))
  const v172 = header.layout !== 'v16' || header.magic >= 0x00140400
  const refAt = v172 ? 28 : 20
  const instRefAt = v172 ? 40 : 12
  const any = () => true
  const tests = new Map<number, (o: number) => boolean>([
    [0x1b, (o) => isStr(o + 12)],
    [0x1c, (o) => isStr(o + 12)],
    [0x06, (o) => isStr(o + 12) || isStr(o + 16)],
    [0x2b, (o) => isStr(o + 8)],
    [0x2d, (o) => b[o + 1] <= 1], // the byte before the side byte is 0 or 1 in real records
    [0x07, (o) => isStr(o + refAt)],
    [0x1d, any],
    [0x1e, any],
    [0x1f, any]
  ])
  const idx = new ObjectIndex(b, st.end, tests)
  const list = (i: number) => header.lists[i] ?? { head: 0, tail: 0 }

  const nets: string[] = []
  if (!idx.walk(0x1b, [], list(LL_NETS).head, list(LL_NETS).tail, 8, (o) => nets.push(str(u32(b, o + 12)) ?? ''))) board.listsBroken.push('nets')
  board.nets = nets

  const pads: string[] = []
  if (!idx.walk(0x1c, [0x1d, 0x1e, 0x1f], list(LL_PADSTACKS).head, list(LL_PADSTACKS).tail, 8, (o) => pads.push(str(u32(b, o + 12)) ?? ''))) board.listsBroken.push('padstacks')
  board.padstacks = pads.filter(Boolean)

  const devices: string[] = []
  if (!idx.walk(0x06, [0x07], list(LL_DEVICES).head, list(LL_DEVICES).tail, 8, (o) => devices.push(str(u32(b, o + 12)) ?? str(u32(b, o + 16)) ?? ''))) board.listsBroken.push('devices')
  board.devices = devices.filter(Boolean)

  const scale = header.divisor > 0 ? 1 / header.divisor : 1
  const fps = list(LL_FOOTPRINTS)
  const ok = idx.walk(0x2b, [], fps.head, fps.tail, 32, (o) => {
    const name = str(u32(b, o + 8)) ?? ''
    const defKey = u32(b, o + 4)
    let count = 0
    idx.walk(0x2d, [], u32(b, o + 36), defKey, 8, (p) => {
      count++
      const inst = idx.find(0x07, u32(b, p + instRefAt))
      const reference = inst !== undefined ? (str(u32(b, inst + refAt)) ?? '') : ''
      const base = v172 ? 24 : 20
      board.placements.push({
        reference,
        footprint: name,
        rotation: u32(b, p + base + 4) / 1000,
        x: i32(b, p + base + 8) * scale,
        y: i32(b, p + base + 12) * scale,
        bottom: b[p + 2] !== 0
      })
    })
    board.footprints.push({ name, count })
  })
  if (!ok) board.listsBroken.push('footprints')
  return board
}

export function unitName(units: number): string {
  return ['', 'mil', 'inch', 'mm', 'cm', 'µm'][units] ?? ''
}

export function roleName(role: number, tr: (ko: string, en: string) => string): string {
  if (role === 1) return tr('보드 (.brd)', 'Board (.brd)')
  if (role === 2) return tr('패키지 심볼 도면 (.dra)', 'Package symbol drawing (.dra)')
  if (role === 7) return tr('모듈 (.mdd)', 'Module (.mdd)')
  return `#${role}`
}

/** Groups string-table entries that are not already named nets, footprints, padstacks or references. */
export function otherStrings(board: Board): string[] {
  const known = new Set<string>([...board.nets, ...board.padstacks, ...board.devices, ...board.footprints.map((f) => f.name), ...board.placements.map((p) => p.reference)])
  const out: string[] = []
  for (const s of board.strings.values()) if (s && !known.has(s)) out.push(s)
  return out
}
