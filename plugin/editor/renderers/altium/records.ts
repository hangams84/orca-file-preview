/** Altium property records: `|KEY=VALUE|KEY=VALUE…` lists, as stored by schematic documents and libraries
 *  (binary streams of length-prefixed records, or the ASCII save format, one record per line) and by the
 *  text streams of PCB documents. Values are Windows-1252 (or the system code page); Altium adds a
 *  `%UTF8%KEY` copy in UTF-8 for text that does not fit, which wins here. */

export class AltiumError extends Error {
  constructor(
    readonly code: 'not-altium' | 'damaged' | 'empty' | 'unsupported',
    message: string
  ) {
    super(message)
    this.name = 'AltiumError'
  }
}

const cp1252 = new TextDecoder('windows-1252')
const utf8 = new TextDecoder('utf-8', { fatal: true })
const utf8Loose = new TextDecoder('utf-8')

/** One record. Keys are upper case; `bin` holds a binary record's body (SchLib pins). */
export interface Rec {
  /** `RECORD` as a number (0 for a header or a record without it). */
  type: number
  props: Map<string, string>
  /** Position among the records of its stream (header excluded), the target of OWNERINDEX. */
  index: number
  bin?: Uint8Array
}

/** Decodes one `|K=V|K=V` property list. */
export function parseProps(bytes: Uint8Array): Map<string, string> {
  const props = new Map<string, string>()
  let end = bytes.length
  while (end > 0 && bytes[end - 1] === 0) end--
  let start = 0
  const utf8Keys: [string, Uint8Array][] = []
  for (let i = 0; i <= end; i++) {
    if (i < end && bytes[i] !== 0x7c) continue
    if (i > start) {
      const part = bytes.subarray(start, i)
      const eq = part.indexOf(0x3d)
      if (eq > 0) {
        const key = cp1252.decode(part.subarray(0, eq)).trim().toUpperCase()
        const val = part.subarray(eq + 1)
        if (key.startsWith('%UTF8%')) utf8Keys.push([key.slice(6), val])
        else if (!props.has(key)) props.set(key, cp1252.decode(val))
      }
    }
    start = i + 1
  }
  for (const [k, v] of utf8Keys) {
    let s: string
    try {
      s = utf8.decode(v)
    } catch {
      s = utf8Loose.decode(v)
    }
    props.set(k, s)
  }
  return props
}

export function propsFromText(text: string): Map<string, string> {
  const props = new Map<string, string>()
  const later: [string, string][] = []
  for (const part of text.split('|')) {
    const eq = part.indexOf('=')
    if (eq <= 0) continue
    const key = part.slice(0, eq).trim().toUpperCase()
    const val = part.slice(eq + 1).replace(/\0+$/, '')
    if (key.startsWith('%UTF8%')) later.push([key.slice(6), val])
    else if (!props.has(key)) props.set(key, val)
  }
  for (const [k, v] of later) props.set(k, v)
  return props
}

function toRec(props: Map<string, string>, index: number): Rec {
  return { type: Number.parseInt(props.get('RECORD') ?? '0', 10) || 0, props, index }
}

/** Records of a binary schematic stream: each is a 32-bit little-endian word (24-bit length, 8-bit kind)
 *  then the payload; kind 0 is a NUL-terminated property list, kind 1 a binary record. The first record
 *  is the stream header (`|HEADER=…`), returned separately when `hasHeader`. */
export function readSchStream(d: Uint8Array, hasHeader = true, limit = 2_000_000): { header: Map<string, string> | null; records: Rec[]; truncated: boolean } {
  const dv = new DataView(d.buffer, d.byteOffset, d.byteLength)
  const records: Rec[] = []
  let header: Map<string, string> | null = null
  let o = 0
  let truncated = false
  while (o + 4 <= d.length && records.length < limit) {
    const word = dv.getUint32(o, true)
    const len = word & 0xffffff
    const kind = word >>> 24
    o += 4
    if (o + len > d.length || word === 0) {
      // a zero word is padding of a damaged file, not a record
      truncated = true
      break
    }
    const body = d.subarray(o, o + len)
    o += len
    if (kind === 0) {
      const props = parseProps(body)
      if (hasHeader && header === null && !records.length && !props.has('RECORD')) {
        header = props
        continue
      }
      records.push(toRec(props, records.length))
    } else if (kind === 1) {
      const rec = binaryRecord(body, records.length)
      records.push(rec)
    } else {
      truncated = true
      break
    }
  }
  if (o < d.length && !truncated && d.length - o > 4) truncated = true
  return { header, records, truncated }
}

/** SchLib binary pin record (kind 1): fixed fields, then short strings (length byte + bytes). */
function binaryRecord(b: Uint8Array, index: number): Rec {
  const props = new Map<string, string>()
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength)
  let type = 0
  try {
    type = dv.getInt32(0, true)
    if (type === 2) {
      let o = 5
      props.set('OWNERPARTID', String(dv.getInt16(o, true)))
      o += 2
      props.set('OWNERPARTDISPLAYMODE', String(b[o++]))
      props.set('SYMBOL_INNEREDGE', String(b[o++]))
      props.set('SYMBOL_OUTEREDGE', String(b[o++]))
      props.set('SYMBOL_INSIDE', String(b[o++]))
      props.set('SYMBOL_OUTSIDE', String(b[o++]))
      const pstr = () => {
        const n = b[o++] ?? 0
        const s = cp1252.decode(b.subarray(o, o + n))
        o += n
        return s
      }
      props.set('DESCRIPTION', pstr())
      o++ // formal type
      props.set('ELECTRICAL', String(b[o++]))
      props.set('PINCONGLOMERATE', String(b[o++]))
      props.set('PINLENGTH', String(dv.getInt16(o, true)))
      o += 2
      props.set('LOCATION.X', String(dv.getInt16(o, true)))
      o += 2
      props.set('LOCATION.Y', String(dv.getInt16(o, true)))
      o += 2
      props.set('COLOR', String(dv.getInt32(o, true)))
      o += 4
      props.set('NAME', pstr())
      props.set('DESIGNATOR', pstr())
      props.set('SWAPIDGROUP', pstr())
    }
  } catch {
    // a short record keeps what was read
  }
  props.set('RECORD', String(type))
  return { type, props, index, bin: b }
}

/** Records of the ASCII schematic format: one `|RECORD=…` property list per line, the first being the header. */
export function readSchAscii(text: string): { header: Map<string, string> | null; records: Rec[] } {
  const records: Rec[] = []
  let header: Map<string, string> | null = null
  for (const line of text.split(/\r?\n/)) {
    const t = line.trim()
    if (!t.startsWith('|') && !/^[A-Za-z%]/.test(t)) continue
    if (!t.includes('=')) continue
    const props = propsFromText(t)
    if (header === null && !records.length && props.has('HEADER')) {
      header = props
      continue
    }
    records.push(toRec(props, records.length))
  }
  return { header, records }
}

/** Property lists of a PCB text stream (Board6, Components6, Nets6, Polygons6 …): a 32-bit length then the text. */
export function readTextRecords(d: Uint8Array | null, limit = 500_000): Map<string, string>[] {
  const out: Map<string, string>[] = []
  if (!d) return out
  const dv = new DataView(d.buffer, d.byteOffset, d.byteLength)
  let o = 0
  while (o + 4 <= d.length && out.length < limit) {
    const len = dv.getUint32(o, true)
    o += 4
    if (len > d.length - o) {
      if (d.length - o > 8) out.push(parseProps(d.subarray(o)))
      break
    }
    out.push(parseProps(d.subarray(o, o + len)))
    o += len
  }
  return out
}

// ------------------------------------------------------------------------------------- value helpers

export const str = (r: Rec | Map<string, string>, k: string, d = ''): string => ('props' in r ? r.props : r).get(k) ?? d
export const int = (r: Rec | Map<string, string>, k: string, d = 0): number => {
  const v = ('props' in r ? r.props : r).get(k)
  if (v == null || v === '') return d
  const n = Number.parseInt(v, 10)
  return Number.isFinite(n) ? n : d
}
export const real = (r: Rec | Map<string, string>, k: string, d = 0): number => {
  const v = ('props' in r ? r.props : r).get(k)
  if (v == null || v === '') return d
  const n = Number.parseFloat(v.trim())
  return Number.isFinite(n) ? n : d
}
export const bool = (r: Rec | Map<string, string>, k: string): boolean => /^(T|TRUE)$/i.test((('props' in r ? r.props : r).get(k) ?? '').trim())
/** A schematic coordinate in 10-mil units: the integer and its `_FRAC` part (1/100000). */
export const coord = (r: Rec, k: string): number => int(r, k) + int(r, `${k}_FRAC`) / 100000

/** Delphi TColor (0x00BBGGRR) → CSS hex. */
export function color(v: number | undefined, d = '#000000'): string {
  if (v == null || !Number.isFinite(v) || v < 0) return d
  const r = v & 255
  const g = (v >> 8) & 255
  const b = (v >> 16) & 255
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, '0')}`
}
export const recColor = (r: Rec, k: string, d: string): string => (r.props.has(k) ? color(int(r, k), d) : d)

/** A PCB text value with a unit: `12.5mil`, `0.3mm`, or bare (mils) → mils. */
export function mils(v: string | undefined, d = 0): number {
  if (v == null) return d
  const m = /^\s*(-?[\d.]+(?:[eE][-+]?\d+)?)\s*(mil|mm|in)?\s*$/.exec(v)
  if (!m) return d
  const n = Number.parseFloat(m[1])
  if (!Number.isFinite(n)) return d
  return m[2] === 'mm' ? n / 0.0254 : m[2] === 'in' ? n * 1000 : n
}

/** A text property that may carry Altium's escapes: `~1` new line (text frames), a trailing `\` overline marker. */
export function plain(s: string): string {
  return s.replace(/~1/g, '\n')
}

/** Text with Altium's overline markers (`A\B\` → overlined A and B) split into runs. */
export function overlineRuns(s: string): { text: string; over: boolean }[] {
  if (!s.includes('\\')) return [{ text: s, over: false }]
  const all = s.startsWith('\\')
  const src = all ? s.slice(1) : s
  const out: { text: string; over: boolean }[] = []
  for (let i = 0; i < src.length; i++) {
    const c = src[i]
    if (c === '\\') continue
    const over = all || src[i + 1] === '\\'
    const last = out[out.length - 1]
    if (last && last.over === over) last.text += c
    else out.push({ text: c, over })
  }
  return out
}
