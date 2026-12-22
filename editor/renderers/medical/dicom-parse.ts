/** DICOM data sets (PS3.5, PS3.10): the Part 10 file (128-byte preamble, `DICM`, file meta group) and raw data
 *  sets without it; explicit and implicit VR, little and big endian, deflated data sets, sequences and items of
 *  defined and undefined length, encapsulated pixel data. Values are decoded on demand. */
import { REPEATERS, TAGS, UIDS } from './dicom-dict.ts'
import { MedError, type MetaRow } from './volume.ts'

export interface DicomElement {
  tag: number
  vr: string
  /** value offset in the data set's buffer */
  offset: number
  /** value length; -1: undefined length */
  length: number
  /** sequence items */
  items?: DicomDataSet[]
  /** item tag offsets (DICOMDIR record links point at them), in the data set's buffer */
  itemOffsets?: number[]
  /** encapsulated pixel data: [offset, length] of each item (the first is the Basic Offset Table) */
  fragments?: [number, number][]
}

export interface DicomDataSet {
  buf: Uint8Array
  little: boolean
  explicit: boolean
  elements: Map<number, DicomElement>
  /** in file order */
  list: DicomElement[]
  /** the text decoder for this data set's strings (Specific Character Set) */
  charset?: string
}

export interface DicomFile {
  /** the file meta group (empty without one) */
  meta: DicomDataSet
  ds: DicomDataSet
  transferSyntax: string
  /** 128-byte preamble and DICM present */
  part10: boolean
  /** the data stopped early (file cut short); elements read so far are kept */
  truncated: boolean
  /** a deflated data set was inflated */
  deflated: boolean
}

export const TS = {
  implicitLE: '1.2.840.10008.1.2',
  explicitLE: '1.2.840.10008.1.2.1',
  deflatedLE: '1.2.840.10008.1.2.1.99',
  explicitBE: '1.2.840.10008.1.2.2'
}

/** Two-byte lengths in explicit VR; the others carry two reserved bytes and a 4-byte length. */
const LONG_VR = new Set(['OB', 'OD', 'OF', 'OL', 'OV', 'OW', 'SQ', 'UC', 'UN', 'UR', 'UT', 'SV', 'UV'])
const KNOWN_VR = new Set(['AE', 'AS', 'AT', 'CS', 'DA', 'DS', 'DT', 'FL', 'FD', 'IS', 'LO', 'LT', 'OB', 'OD', 'OF', 'OL', 'OV', 'OW', 'PN', 'SH', 'SL', 'SQ', 'SS', 'ST', 'SV', 'TM', 'UC', 'UI', 'UL', 'UN', 'UR', 'US', 'UT', 'UV'])
const TEXT_VR = new Set(['PN', 'LO', 'SH', 'ST', 'LT', 'UT', 'UC'])

// ---- dictionary --------------------------------------------------------------------------------------------

let dict: Map<number, [string, string]> | null = null
let repeaters: [number, number, string, string][] | null = null
let uidNames: Map<string, string> | null = null

function loadDict(): Map<number, [string, string]> {
  if (dict) return dict
  dict = new Map()
  for (const line of TAGS.split('\n')) dict.set(parseInt(line.slice(0, 8), 16), [line.slice(8, 10), line.slice(10)])
  repeaters = []
  for (const line of REPEATERS.split('\n')) {
    const mask = line.slice(0, 8)
    repeaters.push([parseInt(mask.replace(/x/g, '0'), 16), parseInt(mask.replace(/[0-9A-F]/g, 'F').replace(/x/g, '0'), 16), line.slice(8, 10), line.slice(10)])
  }
  return dict
}

/** [VR, keyword] of a tag from the dictionary; private and unknown tags answer null. */
export function tagInfo(tag: number): [string, string] | null {
  const d = loadDict()
  const hit = d.get(tag >>> 0)
  if (hit) return hit
  const g = tag >>> 16
  if ((g & 1) === 1) {
    const el = tag & 0xffff
    if (el >= 0x10 && el <= 0xff) return ['LO', 'PrivateCreator']
    return null
  }
  if ((tag & 0xffff) === 0) return ['UL', 'GroupLength']
  for (const [value, mask, vr, kw] of repeaters!) if (((tag >>> 0) & mask) >>> 0 === value) return [vr, kw]
  return null
}

export function uidName(uid: string): string | undefined {
  if (!uidNames) {
    uidNames = new Map()
    for (const line of UIDS.split('\n')) {
      const i = line.indexOf('=')
      uidNames.set(line.slice(0, i), line.slice(i + 1))
    }
  }
  return uidNames.get(uid)
}

export const tagHex = (tag: number): string => `(${(tag >>> 16).toString(16).toUpperCase().padStart(4, '0')},${(tag & 0xffff).toString(16).toUpperCase().padStart(4, '0')})`

export const T = (g: number, e: number): number => ((g << 16) | e) >>> 0

// ---- parsing -----------------------------------------------------------------------------------------------

const ITEM = 0xfffee000
const ITEM_END = 0xfffee00d
const SEQ_END = 0xfffee0dd
const PIXEL_DATA = 0x7fe00010

class Truncated extends Error {}

/** Reads a DICOM file. `opts.headerOnly`: stop at the pixel data (for listing a folder's files). */
export async function readDicom(bytes: Uint8Array, opts: { headerOnly?: boolean } = {}): Promise<DicomFile> {
  let pos = 0
  let part10 = false
  if (bytes.length >= 132 && bytes[128] === 0x44 && bytes[129] === 0x49 && bytes[130] === 0x43 && bytes[131] === 0x4d) {
    pos = 132
    part10 = true
  } else if (bytes.length >= 4 && bytes[0] === 0x44 && bytes[1] === 0x49 && bytes[2] === 0x43 && bytes[3] === 0x4d) {
    pos = 4 // DICM without the preamble
    part10 = true
  }
  if (!part10 && !looksLikeDataSet(bytes, 0)) {
    throw new MedError('dicom-not-dicom', 'DICOM 파일이 아닙니다 (DICM 서명과 알아볼 수 있는 데이터 요소가 없음).', 'Not a DICOM file (no DICM signature and no recognisable data elements).')
  }
  let meta: DicomDataSet = emptySet(bytes)
  let truncated = false
  // file meta group: always explicit VR little endian
  if (bytes.length >= pos + 8 && bytes[pos] === 0x02 && bytes[pos + 1] === 0x00) {
    const explicit = isVr(bytes, pos + 4)
    meta = emptySet(bytes, true, explicit)
    try {
      pos = parseInto(meta, pos, bytes.length, 0, (tag) => tag >>> 16 !== 0x0002)
    } catch (e) {
      if (!(e instanceof Truncated)) throw e
      truncated = true
      pos = bytes.length
    }
  }
  let ts = str(meta, T(0x0002, 0x0010)).replace(/\0/g, '').trim()
  let deflated = false
  let buf = bytes
  if (ts === TS.deflatedLE && pos < bytes.length) {
    buf = await inflateRaw(bytes.subarray(pos))
    pos = 0
    deflated = true
  }
  let little = ts !== TS.explicitBE
  let explicit = ts !== TS.implicitLE
  if (!ts) {
    // no meta group: guess from the first element
    explicit = isVr(buf, pos + 4)
    little = !(buf[pos] === 0 && buf[pos + 1] !== 0) // big-endian groups start 00 08
    ts = explicit ? (little ? TS.explicitLE : TS.explicitBE) : TS.implicitLE
  } else if (explicit && pos + 6 <= buf.length && !isVr(buf, pos + 4) && looksImplicit(buf, pos)) {
    // a common writer bug: the meta group says explicit VR, the data set is implicit
    explicit = false
  }
  const ds = emptySet(buf, little, explicit)
  if (!truncated) {
    try {
      parseInto(ds, pos, buf.length, 0, opts.headerOnly ? (tag) => tag >= PIXEL_DATA : undefined)
    } catch (e) {
      if (!(e instanceof Truncated)) throw e
      truncated = true
    }
  }
  if (ds.list.length === 0 && meta.list.length === 0) {
    throw new MedError('dicom-empty', 'DICOM 데이터 요소를 읽을 수 없습니다.', 'No DICOM data elements could be read.')
  }
  const cs = str(ds, T(0x0008, 0x0005))
  if (cs) setCharset(ds, cs)
  return { meta, ds, transferSyntax: ts, part10, truncated, deflated }
}

function emptySet(buf: Uint8Array, little = true, explicit = true): DicomDataSet {
  return { buf, little, explicit, elements: new Map(), list: [] }
}

const isUpper = (c: number): boolean => c >= 0x41 && c <= 0x5a
function isVr(b: Uint8Array, p: number): boolean {
  return p + 1 < b.length && isUpper(b[p]) && isUpper(b[p + 1]) && KNOWN_VR.has(String.fromCharCode(b[p], b[p + 1]))
}

/** A plausible first element of a raw data set (group 0002, 0008 or another low even group). */
function looksLikeDataSet(b: Uint8Array, p: number): boolean {
  if (b.length < p + 8) return false
  const gLE = b[p] | (b[p + 1] << 8)
  const gBE = (b[p] << 8) | b[p + 1]
  const ok = (g: number) => g === 0x0002 || g === 0x0008 || g === 0x0010 || g === 0x0018 || g === 0x0020 || g === 0x0028
  if (!ok(gLE) && !ok(gBE)) return false
  if (isVr(b, p + 4)) return true
  return looksImplicit(b, p)
}

function looksImplicit(b: Uint8Array, p: number): boolean {
  if (b.length < p + 8) return false
  const len = (b[p + 4] | (b[p + 5] << 8) | (b[p + 6] << 16) | (b[p + 7] << 24)) >>> 0
  return len === 0xffffffff || (len < 1 << 24 && p + 8 + len <= b.length + 1)
}

/** Parses elements from `pos` to `end` into `set`; stops before an element `stop` accepts. Answers the position. */
function parseInto(set: DicomDataSet, pos: number, end: number, depth: number, stop?: (tag: number) => boolean): number {
  const b = set.buf
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength)
  const { little } = set
  while (pos < end) {
    if (pos + 8 > end) {
      if (end - pos > 0 && b.subarray(pos, end).some((x) => x !== 0)) throw new Truncated()
      return end
    }
    const g = dv.getUint16(pos, little)
    const e = dv.getUint16(pos + 2, little)
    const tag = ((g << 16) | e) >>> 0
    if (tag === ITEM_END || tag === SEQ_END) return pos // the caller handles delimiters
    if (stop?.(tag)) return pos
    let vr: string
    let length: number
    let valueAt: number
    if (g === 0xfffe) {
      vr = 'NA'
      length = dv.getUint32(pos + 4, little)
      valueAt = pos + 8
    } else if (set.explicit && isVr(b, pos + 4)) {
      vr = String.fromCharCode(b[pos + 4], b[pos + 5])
      if (LONG_VR.has(vr)) {
        if (pos + 12 > end) throw new Truncated()
        length = dv.getUint32(pos + 8, little)
        valueAt = pos + 12
      } else {
        length = dv.getUint16(pos + 6, little)
        valueAt = pos + 8
      }
    } else {
      // implicit VR (or an explicit data set element without a valid VR: read it the implicit way)
      vr = implicitVr(tag)
      length = dv.getUint32(pos + 4, little)
      valueAt = pos + 8
    }
    const el: DicomElement = { tag, vr, offset: valueAt, length: length === 0xffffffff ? -1 : length }
    if (tag === PIXEL_DATA && el.length === -1) {
      pos = readFragments(set, el, valueAt, end, dv)
    } else if (vr === 'SQ' || (el.length === -1 && (vr === 'UN' || vr === 'NA' || vr === 'OB' || vr === 'OW'))) {
      pos = readSequence(set, el, valueAt, end, depth, dv)
      if (vr !== 'SQ') el.vr = 'SQ'
    } else {
      if (el.length === -1) throw new Truncated()
      if (valueAt + length > end) {
        // keep what is there of the value (pixel data of a cut file shows the error later)
        el.length = Math.max(0, end - valueAt)
        add(set, el)
        throw new Truncated()
      }
      pos = valueAt + length
    }
    add(set, el)
    if (depth > 64) throw new MedError('dicom-depth', 'DICOM 시퀀스가 너무 깊게 중첩되어 있습니다.', 'DICOM sequences are nested too deeply.')
  }
  return pos
}

function add(set: DicomDataSet, el: DicomElement): void {
  if (!set.elements.has(el.tag)) set.elements.set(el.tag, el)
  set.list.push(el)
}

function implicitVr(tag: number): string {
  const info = tagInfo(tag)
  if (!info) return 'UN'
  const vr = info[0]
  if (vr === 'xs') return 'US'
  if (vr === 'ox' || vr === 'xw') return 'OW'
  return vr
}

function readSequence(set: DicomDataSet, el: DicomElement, pos: number, end: number, depth: number, dv: DataView): number {
  const limit = el.length === -1 ? end : Math.min(end, pos + el.length)
  if (el.length !== -1 && pos + el.length > end) {
    el.items = []
    el.itemOffsets = []
    throw new Truncated()
  }
  el.items = []
  el.itemOffsets = []
  const little = set.little
  // an undefined-length UN sequence is always implicit VR little endian (PS3.5 6.2.2)
  const explicit = el.vr === 'UN' ? false : set.explicit
  while (pos < limit) {
    if (pos + 8 > limit) throw new Truncated()
    const tag = ((dv.getUint16(pos, little) << 16) | dv.getUint16(pos + 2, little)) >>> 0
    const len = dv.getUint32(pos + 4, little)
    if (tag === SEQ_END) return pos + 8
    if (tag !== ITEM) {
      // not an item: a damaged sequence; skip the rest of it
      if (el.length === -1) throw new Truncated()
      return limit
    }
    const item: DicomDataSet = { buf: set.buf, little, explicit: el.vr === 'UN' ? explicit : set.explicit, elements: new Map(), list: [], charset: set.charset }
    el.itemOffsets.push(pos)
    const start = pos + 8
    if (len === 0xffffffff) {
      let p = parseInto(item, start, limit, depth + 1)
      if (p + 8 > limit) throw new Truncated()
      const t2 = ((dv.getUint16(p, little) << 16) | dv.getUint16(p + 2, little)) >>> 0
      if (t2 === ITEM_END) p += 8
      pos = p
    } else {
      if (start + len > limit) {
        el.items.push(item)
        throw new Truncated()
      }
      parseInto(item, start, start + len, depth + 1)
      pos = start + len
    }
    el.items.push(item)
  }
  if (el.length === -1) throw new Truncated()
  return limit
}

function readFragments(set: DicomDataSet, el: DicomElement, pos: number, end: number, dv: DataView): number {
  el.fragments = []
  const little = set.little
  while (pos + 8 <= end) {
    const tag = ((dv.getUint16(pos, little) << 16) | dv.getUint16(pos + 2, little)) >>> 0
    const len = dv.getUint32(pos + 4, little)
    if (tag === SEQ_END) return pos + 8
    if (tag !== ITEM) break
    if (pos + 8 + len > end) {
      el.fragments.push([pos + 8, Math.max(0, end - pos - 8)])
      throw new Truncated()
    }
    el.fragments.push([pos + 8, len])
    pos += 8 + len
  }
  throw new Truncated()
}

async function inflateRaw(b: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new MedError('dicom-deflate', '이 환경은 압축된(Deflated) DICOM을 풀 수 없습니다.', 'This environment cannot inflate a deflated DICOM data set.')
  }
  try {
    const stream = new Blob([b as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw'))
    return new Uint8Array(await new Response(stream).arrayBuffer())
  } catch {
    throw new MedError('dicom-deflate', '압축된(Deflated) DICOM 데이터가 손상되었습니다.', 'The deflated DICOM data set is damaged.')
  }
}

// ---- values ------------------------------------------------------------------------------------------------

const CHARSETS: [RegExp, string][] = [
  [/ISO_IR 192/, 'utf-8'],
  [/ISO 2022 IR 149|ISO_IR 149/, 'euc-kr'],
  [/GB18030/, 'gb18030'],
  [/GBK/, 'gbk'],
  [/ISO 2022 IR 87|ISO 2022 IR 159/, 'iso-2022-jp'],
  [/ISO_IR 13|ISO 2022 IR 13/, 'shift_jis'],
  [/ISO_IR 144|ISO 2022 IR 144/, 'iso-8859-5'],
  [/ISO_IR 101|ISO 2022 IR 101/, 'iso-8859-2'],
  [/ISO_IR 109|ISO 2022 IR 109/, 'iso-8859-3'],
  [/ISO_IR 110|ISO 2022 IR 110/, 'iso-8859-4'],
  [/ISO_IR 126|ISO 2022 IR 126/, 'iso-8859-7'],
  [/ISO_IR 127|ISO 2022 IR 127/, 'iso-8859-6'],
  [/ISO_IR 138|ISO 2022 IR 138/, 'iso-8859-8'],
  [/ISO_IR 148|ISO 2022 IR 148/, 'windows-1254'],
  [/ISO_IR 166|ISO 2022 IR 166/, 'windows-874'],
  [/ISO_IR 203|ISO 2022 IR 203/, 'iso-8859-15']
]

function setCharset(ds: DicomDataSet, cs: string): void {
  for (const [re, enc] of CHARSETS) {
    if (re.test(cs)) {
      ds.charset = enc
      for (const el of ds.list) for (const item of el.items ?? []) propagate(item, enc)
      return
    }
  }
}

function propagate(ds: DicomDataSet, enc: string): void {
  ds.charset ??= enc
  for (const el of ds.list) for (const item of el.items ?? []) propagate(item, enc)
}

const latin1 = new TextDecoder('latin1')
const decoders = new Map<string, TextDecoder>()
function decoder(enc: string): TextDecoder {
  let d = decoders.get(enc)
  if (!d) {
    try {
      d = new TextDecoder(enc)
    } catch {
      d = latin1
    }
    decoders.set(enc, d)
  }
  return d
}

/** Raw bytes of an element's value. */
export function valueBytes(ds: DicomDataSet, el: DicomElement): Uint8Array {
  return ds.buf.subarray(el.offset, el.offset + Math.max(0, el.length))
}

/** The string value (all values joined with `\`), trailing padding removed. */
export function str(ds: DicomDataSet, tag: number): string {
  const el = ds.elements.get(tag)
  return el ? elementString(ds, el) : ''
}

export function elementString(ds: DicomDataSet, el: DicomElement): string {
  if (el.length <= 0) return ''
  let b = valueBytes(ds, el)
  let text: string
  if (ds.charset && TEXT_VR.has(el.vr)) {
    // ISO 2022: drop the escape sequences; the code sets used by DICOM decode as their base encodings
    if (b.includes(0x1b)) b = stripEscapes(b)
    text = decoder(ds.charset).decode(b)
  } else text = latin1.decode(b)
  return text.replace(/[\0 ]+$/, '').replace(/^ +/, '')
}

function stripEscapes(b: Uint8Array): Uint8Array {
  const out: number[] = []
  for (let i = 0; i < b.length; i++) {
    if (b[i] === 0x1b) {
      // ESC + intermediate bytes (0x20-0x2F) + a final byte
      i++
      while (i < b.length && b[i] >= 0x20 && b[i] <= 0x2f) i++
      continue
    }
    out.push(b[i])
  }
  return new Uint8Array(out)
}

export function strings(ds: DicomDataSet, tag: number): string[] {
  const s = str(ds, tag)
  return s ? s.split('\\').map((x) => x.trim()) : []
}

/** Numeric values of a binary (US, SS, UL, SL, FL, FD, AT, OW …) or decimal/integer string (DS, IS) element. */
export function nums(ds: DicomDataSet, tag: number): number[] {
  const el = ds.elements.get(tag)
  return el ? elementNumbers(ds, el) : []
}

export function elementNumbers(ds: DicomDataSet, el: DicomElement, max = Infinity): number[] {
  if (el.length <= 0) return []
  const vr = el.vr
  if (vr === 'DS' || vr === 'IS') {
    return elementString(ds, el)
      .split('\\')
      .map((x) => x.trim())
      .filter(Boolean)
      .slice(0, max === Infinity ? undefined : max)
      .map(Number)
  }
  const size = { US: 2, SS: 2, UL: 4, SL: 4, FL: 4, FD: 8, AT: 4, OW: 2, OF: 4, OD: 8, OL: 4, SV: 8, UV: 8, OV: 8 }[vr]
  if (!size) return []
  const dv = new DataView(ds.buf.buffer, ds.buf.byteOffset + el.offset, el.length)
  const n = Math.min(max, Math.floor(el.length / size))
  const out: number[] = []
  for (let i = 0; i < n; i++) {
    const p = i * size
    switch (vr) {
      case 'US':
      case 'OW':
        out.push(dv.getUint16(p, ds.little))
        break
      case 'SS':
        out.push(dv.getInt16(p, ds.little))
        break
      case 'UL':
      case 'OL':
        out.push(dv.getUint32(p, ds.little))
        break
      case 'SL':
        out.push(dv.getInt32(p, ds.little))
        break
      case 'AT':
        out.push(((dv.getUint16(p, ds.little) << 16) | dv.getUint16(p + 2, ds.little)) >>> 0)
        break
      case 'FL':
      case 'OF':
        out.push(dv.getFloat32(p, ds.little))
        break
      case 'FD':
      case 'OD':
        out.push(dv.getFloat64(p, ds.little))
        break
      case 'SV':
        out.push(Number(dv.getBigInt64(p, ds.little)))
        break
      default:
        out.push(Number(dv.getBigUint64(p, ds.little)))
    }
  }
  return out
}

/** First numeric value or `def`. */
export function num(ds: DicomDataSet, tag: number, def: number): number
export function num(ds: DicomDataSet, tag: number): number | undefined
export function num(ds: DicomDataSet, tag: number, def?: number): number | undefined {
  const el = ds.elements.get(tag)
  if (!el) return def
  const v = elementNumbers(ds, el, 1)[0]
  return v === undefined || Number.isNaN(v) ? def : v
}

/** Items of a sequence. */
export function seq(ds: DicomDataSet, tag: number): DicomDataSet[] {
  return ds.elements.get(tag)?.items ?? []
}

/** The value as the metadata table shows it. */
export function displayValue(ds: DicomDataSet, el: DicomElement): string {
  const vr = el.vr
  if (vr === 'SQ') return `${el.items?.length ?? 0} item(s)`
  if (el.fragments) return `encapsulated: ${el.fragments.length - 1} fragment(s), ${el.fragments.reduce((s, f) => s + f[1], 0).toLocaleString('en-US')} bytes`
  if (el.length < 0) return ''
  if (el.tag === PIXEL_DATA || vr === 'OB' || vr === 'UN' || ((vr === 'OW' || vr === 'OF' || vr === 'OD' || vr === 'OL' || vr === 'OV') && el.length > 32)) {
    if (vr === 'UN' && el.length <= 64) {
      const b = valueBytes(ds, el)
      if (b.every((c) => c === 0 || (c >= 0x20 && c < 0x7f))) return latin1.decode(b).replace(/[\0 ]+$/, '')
    }
    const head = Array.from(valueBytes(ds, el).subarray(0, 12), (c) => c.toString(16).padStart(2, '0')).join(' ')
    return `${vr} ${el.length.toLocaleString('en-US')} bytes${head ? ` · ${head}${el.length > 12 ? ' …' : ''}` : ''}`
  }
  if (['US', 'SS', 'UL', 'SL', 'FL', 'FD', 'OW', 'OF', 'OD', 'OL', 'SV', 'UV', 'OV'].includes(vr)) {
    const all = elementNumbers(ds, el, 33)
    const shown = all.slice(0, 32).map((v) => (Number.isInteger(v) ? String(v) : String(Number(v.toPrecision(8)))))
    return shown.join('\\') + (all.length > 32 ? ' …' : '')
  }
  if (vr === 'AT') return elementNumbers(ds, el, 16).map(tagHex).join('\\')
  let s = elementString(ds, el)
  if (vr === 'UI') {
    const name = uidName(s.replace(/\0/g, ''))
    if (name) s = `${s} (${name})`
  }
  return s.length > 600 ? `${s.slice(0, 600)} …` : s
}

/** Metadata rows of a data set (sequences expanded, up to `cap` rows). */
export function metaRows(ds: DicomDataSet, cap = 20000, depth = 0, out: MetaRow[] = []): MetaRow[] {
  for (const el of ds.list) {
    if (out.length >= cap) break
    if (el.tag === ITEM_END || el.tag === SEQ_END) continue
    const info = tagInfo(el.tag)
    const name = info?.[1] ?? ((el.tag >>> 16) & 1 ? 'Private' : 'Unknown')
    out.push({ tag: tagHex(el.tag), name, vr: el.vr, value: displayValue(ds, el), depth })
    if (el.items) {
      el.items.forEach((item, i) => {
        if (out.length >= cap) return
        out.push({ tag: '', name: `Item ${i + 1}`, vr: '', value: '', depth: depth + 1 })
        metaRows(item, cap, depth + 2, out)
      })
    }
  }
  return out
}
