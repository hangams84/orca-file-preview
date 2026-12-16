/** OrCAD Capture designs (.dsn) and libraries (.olb): OLE compound files (MS-CFB) whose storages
 *  hold one stream per schematic page, package, symbol and cell. Layouts follow the notes of the
 *  archived OpenOrCadParser project (github.com/Werni2A/OpenOrCadParser, MIT):
 *
 *  - `Views/<schematic>/Pages/<page>`: the schematic pages; `Views/<schematic>/Schematic` lists the
 *    page order;
 *  - `Packages`, `Symbols`, `Cells`, `Parts`, `Graphics`, `ExportBlocks`: one stream each, and a
 *    `<name> Directory` stream next to each that lists names, kinds and format versions;
 *  - `Library`: a header (`OrCAD Windows Design` / `OrCAD Windows Library`, version, dates), the
 *    part-field mapping and the design's string table;
 *  - `Cache` (designs): copies of the library parts the design uses.
 *
 *  Graphics records (wires, symbols, properties) are a long series of version-dependent structures;
 *  what this reader takes from page and package streams are the length-prefixed strings they carry,
 *  which name the placed parts, references, nets and pins. */
import { readCfb, isCfb, type Cfb } from '../legacy/cfb.ts'
import { decodeBytes, textByte, u16, u32, unixDate } from './strings.ts'

export class CaptureError extends Error {
  readonly code: 'not-cfb' | 'not-orcad' | 'damaged'
  constructor(code: 'not-cfb' | 'not-orcad' | 'damaged', message: string) {
    super(message)
    this.code = code
  }
}

export interface DirItem {
  name: string
  /** Component kind code (6 cell, 24 part, 31 package, 33 global, 34 port, 35 off-page, 64 title block, ...). */
  kind: number
  /** Per-item file-format number (around 445–475 for Capture 16–17). */
  version: number
}

export interface Directory {
  name: string
  modified?: Date
  items: DirItem[]
  /** False when the stream ended early or had an unexpected layout. */
  complete: boolean
}

export interface LibraryHeader {
  kind: 'design' | 'library'
  intro: string
  version: string
  created?: Date
  modified?: Date
  /** `Part Field 1`–`8` property mapping (SDT compatibility). */
  partFields: string[]
  /** The string table property names and values refer to. */
  strings: string[]
  aliases: [string, string][]
  /** Root schematic name (designs). */
  rootSchematic?: string
  /** False when only the start of the stream could be read. */
  complete: boolean
}

export interface PlacedPart {
  reference: string
  part: string
}

export interface StreamText {
  path: string
  name: string
  size: number
  strings: string[]
}

export interface Page extends StreamText {
  /** Page size label (A, B, A4, Custom, ...). */
  pageSize?: string
  parts: PlacedPart[]
}

export interface Schematic {
  name: string
  pages: Page[]
  hierarchy: boolean
}

export interface Package extends StreamText {
  /** Reference prefix (U, R, J, ...). */
  refPrefix?: string
  pcbFootprint?: string
  sourceLibrary?: string
  /** Number of devices (units / sections) in the package, when the header was found. */
  devices?: number
  /** Pin numbers and unit names that follow the package header, in order. */
  pins: string[]
}

export interface CaptureFile {
  kind: 'design' | 'library' | 'unknown'
  header: LibraryHeader | null
  directories: Directory[]
  schematics: Schematic[]
  packages: Package[]
  symbols: StreamText[]
  cells: string[]
  parts: string[]
  graphics: string[]
  exportBlocks: string[]
  /** From the design's `Cache`: parts it keeps copies of and the libraries they came from. */
  cache: { parts: string[]; libraries: string[]; strings: string[] }
  streams: { path: string; size: number }[]
  /** Streams OrCAD writes that this reader recognised; used to tell OrCAD files from other CFB files. */
  recognised: number
  /** A compound file is a whole number of 512-byte sectors; anything else was cut short. */
  truncated: boolean
}

const MAX_STREAMS = 20000
const MAX_STRINGS_PER_STREAM = 4000
const MAX_STREAM_SCAN = 32 * 1024 * 1024

/** Capture stores `/` in names as 0x02 (CFB names cannot hold `/`). */
export function displayName(raw: string): string {
  return raw.replace(/\x02/g, '/').replace(/[\x00-\x1f]/g, '?')
}

const byName = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true })

export function readCapture(bytes: Uint8Array): CaptureFile {
  if (!isCfb(bytes)) throw new CaptureError('not-cfb', 'not a compound file')
  let cfb: Cfb
  try {
    cfb = readCfb(bytes)
  } catch (e) {
    throw new CaptureError('damaged', (e as Error).message)
  }
  const list = (p: string) => cfb.list?.(p) ?? []
  const open = (p: string) => cfb.open?.(p) ?? null

  // every stream with its path, for the structure tab
  const streams: { path: string; size: number }[] = []
  const walk = (path: string, display: string, depth: number) => {
    for (const name of list(path).sort(byName)) {
      if (streams.length >= MAX_STREAMS) return
      const p = path ? `${path}/${name}` : name
      const d = display ? `${display}/${displayName(name).replace(/\//g, '\u2215')}` : displayName(name)
      const data = open(p)
      if (data) streams.push({ path: d, size: data.length })
      else if (depth < 8) walk(p, d, depth + 1)
    }
  }
  walk('', '', 0)

  const rootNames = new Set(list('').map((n) => n.toLowerCase()))
  const known = ['library', 'cache', 'views', 'packages', 'symbols', 'cells', 'parts', 'graphics', 'views directory', 'packages directory', 'symbols directory', 'cells directory', 'parts directory', 'dsnstream', 'admindata', 'hsobjects']
  const recognised = known.filter((k) => rootNames.has(k)).length

  const libBytes = open('Library')
  let header: LibraryHeader | null = null
  if (libBytes) {
    try {
      header = readLibraryStream(libBytes)
    } catch {
      header = null
    }
  }
  if (!header && recognised < 3) throw new CaptureError('not-orcad', 'no OrCAD streams')

  const directories: Directory[] = []
  for (const n of ['Views', 'Packages', 'Symbols', 'Cells', 'Parts', 'Graphics', 'ExportBlocks']) {
    const s = open(`${n} Directory`)
    if (s) directories.push(readDirectory(`${n} Directory`, s))
  }

  const schematics: Schematic[] = []
  for (const view of list('Views').sort(byName)) {
    const pageNames = list(`Views/${view}/Pages`)
    const order = pageOrder(open(`Views/${view}/Schematic`), displayName(view), pageNames)
    const pages: Page[] = []
    for (const p of order) {
      const path = `Views/${view}/Pages/${p}`
      const data = open(path)
      if (!data) continue
      pages.push(readPage(path, displayName(p), data))
    }
    schematics.push({ name: displayName(view), pages, hierarchy: list(`Views/${view}/Hierarchy`).length > 0 })
  }

  const packages: Package[] = list('Packages')
    .sort(byName)
    .map((n) => readPackage(`Packages/${n}`, displayName(n), open(`Packages/${n}`) ?? new Uint8Array(0)))

  const symbols: StreamText[] = list('Symbols')
    .filter((n) => n !== '$Types$')
    .sort(byName)
    .map((n) => {
      const path = `Symbols/${n}`
      const data = open(path) ?? new Uint8Array(0)
      return { path, name: displayName(n), size: data.length, strings: uniq(scanStrings(data)) }
    })

  const names = (storage: string) =>
    list(storage)
      .filter((n) => n !== '$Types$')
      .map(displayName)
      .sort(byName)

  const cacheBytes = open('Cache')
  const cacheStrings = cacheBytes ? uniq(scanStrings(cacheBytes, 20000)) : []
  const cache = {
    strings: cacheStrings,
    parts: uniq(cacheStrings.filter((s) => VIEW_SUFFIX.test(s)).map((s) => s.replace(VIEW_SUFFIX, ''))).sort(byName),
    libraries: uniq(cacheStrings.filter((s) => /\.(olb|obk|lib)$/i.test(s)))
  }
  const kind = header?.kind ?? (rootNames.has('dsnstream') || rootNames.has('views') ? 'design' : rootNames.has('library') ? 'library' : 'unknown')
  return {
    kind,
    header,
    directories,
    schematics,
    packages,
    symbols,
    cells: names('Cells'),
    parts: names('Parts'),
    graphics: names('Graphics'),
    exportBlocks: names('ExportBlocks'),
    cache,
    streams,
    recognised,
    truncated: bytes.length % 512 !== 0
  }
}

// ---------------------------------------------------------------------------------- strings

/** A `uint16 length, bytes, NUL` string at `o`, or null. */
export function lenString(b: Uint8Array, o: number, max = 4096): { text: string; end: number } | null {
  const n = u16(b, o)
  if (n < 0 || n > max) return null
  const s = o + 2
  if (s + n >= b.length || b[s + n] !== 0) return null
  for (let i = s; i < s + n; i++) if (b[i] === 0) return null
  return { text: decodeBytes(b.subarray(s, s + n)), end: s + n + 1 }
}

/** Every length-prefixed, NUL-terminated string in a stream (the way Capture stores names and
 *  property values), in order. Strings without a letter or digit are dropped as noise. */
export function scanStrings(b: Uint8Array, limit = MAX_STRINGS_PER_STREAM): string[] {
  const out: string[] = []
  const n = Math.min(b.length, MAX_STREAM_SCAN)
  for (let i = 0; i + 3 <= n && out.length < limit; ) {
    const len = b[i] | (b[i + 1] << 8)
    if (len >= 1 && len <= 512 && i + 2 + len < n && b[i + 2 + len] === 0) {
      let ok = true
      let alnum = false
      for (let k = i + 2; k < i + 2 + len; k++) {
        const c = b[k]
        if (!textByte(c)) {
          ok = false
          break
        }
        if ((c >= 0x30 && c <= 0x39) || ((c | 0x20) >= 0x61 && (c | 0x20) <= 0x7a) || c >= 0x80) alnum = true
      }
      if (ok) {
        if (alnum) out.push(decodeBytes(b.subarray(i + 2, i + 2 + len)).trim())
        i += 3 + len
        continue
      }
    }
    i++
  }
  return out.filter(Boolean)
}

export function uniq(a: string[]): string[] {
  return [...new Set(a)]
}

// ------------------------------------------------------------------------------- directories

/** `<kind> Directory`: modified date, then `name, kind, 14 bytes, version, time zone, 2 bytes`. */
export function readDirectory(name: string, b: Uint8Array): Directory {
  const items: DirItem[] = []
  const modified = unixDate(u32(b, 0))
  const count = u16(b, 4)
  let o = 6
  let complete = count >= 0
  for (let i = 0; i < count; i++) {
    const s = lenString(b, o, 1024)
    if (!s || s.end + 22 > b.length) {
      complete = false
      break
    }
    items.push({ name: s.text, kind: u16(b, s.end), version: u16(b, s.end + 16) })
    o = s.end + 22
  }
  return { name, modified, items, complete }
}

export function kindName(kind: number, tr: (ko: string, en: string) => string): string {
  switch (kind) {
    case 2:
      return tr('그래픽', 'Graphic')
    case 6:
      return tr('셀', 'Cell')
    case 9:
      return tr('뷰', 'View')
    case 24:
      return tr('파트', 'Part')
    case 31:
      return tr('패키지', 'Package')
    case 32:
      return tr('디바이스', 'Device')
    case 33:
      return tr('전원/그라운드 심볼', 'Power/ground symbol')
    case 34:
      return tr('계층 포트 심볼', 'Hierarchical port symbol')
    case 35:
      return tr('오프페이지 커넥터 심볼', 'Off-page connector symbol')
    case 64:
      return tr('타이틀 블록', 'Title block')
    case 75:
      return tr('ERC 심볼', 'ERC symbol')
    case 76:
      return tr('북마크 심볼', 'Bookmark symbol')
    case 98:
      return tr('핀 모양 심볼', 'Pin shape symbol')
    default:
      return `#${kind}`
  }
}

// ----------------------------------------------------------------------------------- Library

const LOGFONT_SIZE = 60
const PAGE_SETTINGS_SIZE = 156

/** The `Library` stream: header, fonts, part-field mapping, page defaults, string table, aliases. */
export function readLibraryStream(b: Uint8Array): LibraryHeader {
  let introEnd = 0
  while (introEnd < 32 && introEnd < b.length && b[introEnd] !== 0) introEnd++
  const intro = decodeBytes(b.subarray(0, introEnd)).trim()
  let kind: 'design' | 'library'
  if (intro.startsWith('OrCAD Windows Design')) kind = 'design'
  else if (intro.startsWith('OrCAD Windows Library')) kind = 'library'
  else throw new CaptureError('not-orcad', 'unknown Library header')
  const major = u16(b, 32)
  const minor = u16(b, 34)
  const header: LibraryHeader = {
    kind,
    intro,
    version: major >= 0 && minor >= 0 ? `${major}.${minor}` : '',
    created: unixDate(u32(b, 36)),
    modified: unixDate(u32(b, 40)),
    partFields: [],
    strings: [],
    aliases: [],
    complete: false
  }
  // The rest has one version-dependent field (the string count is 16 or 32 bits wide): try both
  // and keep the reading that ends exactly at the end of the stream.
  const rest = (wide: boolean): Partial<LibraryHeader> | null => {
    let o = 48
    const fonts = u16(b, o)
    if (fonts < 1 || fonts > 256) return null
    o += 2 + (fonts - 1) * LOGFONT_SIZE
    const someLen = u16(b, o)
    if (someLen !== 24) return null
    o += 2 + someLen * 2 + 8
    const partFields: string[] = []
    for (let i = 0; i < 8; i++) {
      const s = lenString(b, o)
      if (!s) return null
      partFields.push(s.text)
      o = s.end
    }
    o += PAGE_SETTINGS_SIZE
    const count = wide ? u32(b, o) : u16(b, o)
    o += wide ? 4 : 2
    if (count < 0 || count > 1_000_000) return null
    const strings: string[] = []
    for (let i = 0; i < count; i++) {
      const s = lenString(b, o, 65535)
      if (!s) return null
      strings.push(s.text)
      o = s.end
    }
    const na = u16(b, o)
    if (na < 0) return null
    o += 2
    const aliases: [string, string][] = []
    for (let i = 0; i < na; i++) {
      const a = lenString(b, o)
      if (!a) return null
      const p = lenString(b, a.end)
      if (!p) return null
      aliases.push([a.text, p.text])
      o = p.end
    }
    let rootSchematic: string | undefined
    if (kind === 'design') {
      const s = lenString(b, o + 8)
      if (!s) return null
      rootSchematic = s.text
      o = s.end
    }
    if (o !== b.length) return null
    return { partFields, strings, aliases, rootSchematic }
  }
  const got = rest(true) ?? rest(false)
  if (got) Object.assign(header, got, { complete: true })
  return header
}

// ------------------------------------------------------------------------------ views / pages

/** Page order from the `Schematic` stream (`name, 4 bytes, count, names`), else alphabetical. */
function pageOrder(schematic: Uint8Array | null, view: string, pages: string[]): string[] {
  const sorted = [...pages].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
  if (!schematic) return sorted
  const limit = Math.min(schematic.length, 4096)
  for (let o = 0; o < limit; o++) {
    const s = lenString(schematic, o, 1024)
    if (!s || s.text !== view) continue
    const count = u16(schematic, s.end + 4)
    if (count !== pages.length) continue
    const names: string[] = []
    let p = s.end + 6
    for (let i = 0; i < count; i++) {
      const n = lenString(schematic, p, 1024)
      if (!n) break
      names.push(n.text)
      p = n.end
    }
    const set = new Set(pages)
    if (names.length === count && names.every((n) => set.has(n))) return names
  }
  return sorted
}

const REF = /^[A-Za-z#_?][\w#?.\-]{0,31}$/
const VIEW_SUFFIX = /\.(Normal|Convert)$/

/** A page's strings and the parts placed on it. A placed part is stored as its package view name
 *  (`<part>.Normal` or `.Convert`), then its reference designator, then other text. */
export function readPage(path: string, name: string, data: Uint8Array): Page {
  const strings = scanStrings(data)
  const parts: PlacedPart[] = []
  const seen = new Set<string>()
  for (let i = 0; i < strings.length; i++) {
    const m = VIEW_SUFFIX.exec(strings[i])
    if (!m) continue
    const part = strings[i].slice(0, -m[0].length)
    const ref = strings[i + 1]
    if (!ref || !REF.test(ref) || VIEW_SUFFIX.test(ref) || ref === part) continue
    if (seen.has(ref)) continue
    seen.add(ref)
    parts.push({ reference: ref, part })
  }
  // the page header: name, then the page size label
  const pageSize = strings[0] === name && strings[1] && strings[1].length <= 16 ? strings[1] : undefined
  return { path, name, size: data.length, strings: uniq(strings), pageSize, parts }
}

/** Natural ordering for references: C2 before C10. */
export function compareRefs(a: string, b: string): number {
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })
}

/** A package stream: the part views, then the package record `name, source library, reference
 *  prefix, (unknown), PCB footprint, device count` and the devices with their pin numbers. The
 *  record is found by its name followed by four strings and a small device count. */
export function readPackage(path: string, name: string, data: Uint8Array): Package {
  const strings = uniq(scanStrings(data))
  const pkg: Package = { path, name, size: data.length, strings, pins: [] }
  const limit = Math.min(data.length, MAX_STREAM_SCAN)
  let found = -1
  let fields: string[] = []
  let devices = 0
  for (let o = 0; o + 3 < limit; o++) {
    const s = lenString(data, o, 1024)
    if (!s || s.text !== name) continue
    const f: string[] = []
    let p = s.end
    for (let k = 0; k < 4; k++) {
      const t = lenString(data, p, 4096)
      if (!t) break
      f.push(t.text)
      p = t.end
    }
    if (f.length < 4) continue
    const nd = u16(data, p)
    if (nd < 1 || nd > 1024) continue
    found = p + 2
    fields = f
    devices = nd
  }
  if (found >= 0) {
    pkg.sourceLibrary = fields[0] || undefined
    pkg.refPrefix = fields[1] || undefined
    pkg.pcbFootprint = fields[3] || undefined
    pkg.devices = devices
    pkg.pins = scanStrings(data.subarray(found)).filter((s) => s !== name)
  }
  return pkg
}
