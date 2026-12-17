/** HEIF / HEIC / AVIF container reading (ISO/IEC 23008-12 on ISO BMFF): brands, the item table
 *  (images, grids, thumbnails, auxiliary alpha/depth images, EXIF and XMP), item properties
 *  (size, rotation, mirror, colour, bit depth, codec configuration) and references. It also builds a
 *  minimal stand-alone HEIF file around one coded item, so a decoder that only decodes primary images
 *  can show a thumbnail or a depth map too. */

export class HeifError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly ko: string
  ) {
    super(message)
  }
}

export interface Box {
  type: string
  start: number
  /** Payload start (after the header). */
  body: number
  end: number
}

export interface Prop {
  type: string
  box: Box
  essential: boolean
}

export interface Item {
  id: number
  type: string
  name: string
  contentType: string
  hidden: boolean
  props: Prop[]
  /** Byte ranges in the file (construction method 0) or in idat (method 1). */
  extents: { offset: number; length: number }[]
  construction: number
  /** References from this item: type → target ids. */
  refs: { type: string; to: number[] }[]
  width: number
  height: number
  rotation: number // counter-clockwise quarter turns
  mirror: number | null // 0: vertical axis (left-right), 1: horizontal axis (top-bottom)
  auxType: string | null
}

export interface Colour {
  kind: 'nclx' | 'icc' | 'none'
  primaries?: number
  transfer?: number
  matrix?: number
  fullRange?: boolean
  iccSize?: number
  iccName?: string
}

export interface HeifInfo {
  major: string
  minor: number
  compatible: string[]
  primaryId: number
  items: Item[]
  /** Top-level images: coded or derived images that are not thumbnails or auxiliary images. */
  images: Item[]
  thumbnails: Item[]
  auxiliary: Item[]
  exif: Item[]
  xmp: Item[]
  avif: boolean
  idat: Box | null
}

const ascii = (b: Uint8Array, p: number, n: number) => String.fromCharCode(...b.subarray(p, p + n))

function u32(b: Uint8Array, p: number): number {
  return ((b[p] << 24) | (b[p + 1] << 16) | (b[p + 2] << 8) | b[p + 3]) >>> 0
}
const u16 = (b: Uint8Array, p: number) => (b[p] << 8) | b[p + 1]
function uN(b: Uint8Array, p: number, n: number): number {
  let v = 0
  for (let i = 0; i < n; i++) v = v * 256 + b[p + i]
  return v
}

/** Child boxes of the range [start, end). */
export function boxes(b: Uint8Array, start: number, end: number): Box[] {
  const out: Box[] = []
  let p = start
  while (p + 8 <= end) {
    let size = u32(b, p)
    const type = ascii(b, p + 4, 4)
    let body = p + 8
    if (size === 1) {
      if (p + 16 > end) break
      size = uN(b, p + 8, 8)
      body = p + 16
    } else if (size === 0) size = end - p
    if (size < body - p || p + size > end) break
    out.push({ type, start: p, body, end: p + size })
    p += size
    if (out.length > 100000) break
  }
  return out
}

const child = (b: Uint8Array, box: Box, type: string, skip = 0) => boxes(b, box.body + skip, box.end).find((x) => x.type === type) ?? null

export function parseHeif(b: Uint8Array): HeifInfo {
  if (b.length < 16 || ascii(b, 4, 4) !== 'ftyp') {
    throw new HeifError('heif-magic', 'This is not a HEIF/HEIC file (no "ftyp" box at the start).', 'HEIF/HEIC 파일이 아닙니다 (첫 부분에 "ftyp" 상자가 없음).')
  }
  const top = boxes(b, 0, b.length)
  const ftyp = top[0]
  const major = ascii(b, ftyp.body, 4)
  const minor = u32(b, ftyp.body + 4)
  const compatible: string[] = []
  for (let p = ftyp.body + 8; p + 4 <= ftyp.end; p += 4) compatible.push(ascii(b, p, 4))
  const meta = top.find((x) => x.type === 'meta')
  if (!meta) {
    throw new HeifError('heif-meta', 'The file has no "meta" box (item table): it is damaged or not a still image.', '"meta" 상자(항목 표)가 없습니다. 파일이 손상되었거나 정지 이미지가 아닙니다.')
  }
  const mb = boxes(b, meta.body + 4, meta.end) // full box
  const find = (t: string) => mb.find((x) => x.type === t) ?? null
  // primary item
  const pitm = find('pitm')
  const primaryId = pitm ? (b[pitm.body] === 0 ? u16(b, pitm.body + 4) : u32(b, pitm.body + 4)) : 0
  // items
  const items = new Map<number, Item>()
  const newItem = (id: number): Item => {
    let it = items.get(id)
    if (!it) {
      it = { id, type: '', name: '', contentType: '', hidden: false, props: [], extents: [], construction: 0, refs: [], width: 0, height: 0, rotation: 0, mirror: null, auxType: null }
      items.set(id, it)
    }
    return it
  }
  const iinf = find('iinf')
  if (iinf) {
    const v = b[iinf.body]
    const skip = 4 + (v === 0 ? 2 : 4)
    for (const infe of boxes(b, iinf.body + skip, iinf.end)) {
      if (infe.type !== 'infe') continue
      const ver = b[infe.body]
      const flags = uN(b, infe.body + 1, 3)
      if (ver < 2) continue
      let p = infe.body + 4
      const id = ver === 2 ? u16(b, p) : u32(b, p)
      p += ver === 2 ? 2 : 4
      p += 2 // protection index
      const it = newItem(id)
      it.type = ascii(b, p, 4)
      p += 4
      const strEnd = (q: number) => {
        let e = q
        while (e < infe.end && b[e]) e++
        return e
      }
      const ne = strEnd(p)
      it.name = new TextDecoder().decode(b.subarray(p, ne))
      p = ne + 1
      if (it.type === 'mime' && p < infe.end) {
        const ce = strEnd(p)
        it.contentType = new TextDecoder().decode(b.subarray(p, ce))
      }
      it.hidden = (flags & 1) === 1
    }
  }
  // locations
  const iloc = find('iloc')
  if (iloc) {
    const ver = b[iloc.body]
    let p = iloc.body + 4
    const offSize = b[p] >> 4
    const lenSize = b[p] & 15
    const baseSize = b[p + 1] >> 4
    const idxSize = ver === 1 || ver === 2 ? b[p + 1] & 15 : 0
    p += 2
    const count = ver < 2 ? u16(b, p) : u32(b, p)
    p += ver < 2 ? 2 : 4
    for (let i = 0; i < count && p < iloc.end; i++) {
      const id = ver < 2 ? u16(b, p) : u32(b, p)
      p += ver < 2 ? 2 : 4
      let construction = 0
      if (ver === 1 || ver === 2) {
        construction = u16(b, p) & 15
        p += 2
      }
      p += 2 // data reference index
      const base = uN(b, p, baseSize)
      p += baseSize
      const n = u16(b, p)
      p += 2
      const it = newItem(id)
      it.construction = construction
      for (let k = 0; k < n; k++) {
        p += idxSize
        const off = uN(b, p, offSize)
        p += offSize
        const len = uN(b, p, lenSize)
        p += lenSize
        it.extents.push({ offset: base + off, length: len })
      }
    }
  }
  // references
  const iref = find('iref')
  if (iref) {
    const ver = b[iref.body]
    const w = ver === 0 ? 2 : 4
    for (const r of boxes(b, iref.body + 4, iref.end)) {
      let p = r.body
      const from = uN(b, p, w)
      p += w
      const n = u16(b, p)
      p += 2
      const to: number[] = []
      for (let k = 0; k < n && p + w <= r.end; k++, p += w) to.push(uN(b, p, w))
      newItem(from).refs.push({ type: r.type, to })
    }
  }
  // properties
  const iprp = find('iprp')
  if (iprp) {
    const ipco = child(b, iprp, 'ipco')
    const props = ipco ? boxes(b, ipco.body, ipco.end) : []
    for (const ipma of boxes(b, iprp.body, iprp.end).filter((x) => x.type === 'ipma')) {
      const ver = b[ipma.body]
      const flags = uN(b, ipma.body + 1, 3)
      let p = ipma.body + 4
      const n = u32(b, p)
      p += 4
      for (let i = 0; i < n && p < ipma.end; i++) {
        const id = ver < 1 ? u16(b, p) : u32(b, p)
        p += ver < 1 ? 2 : 4
        const m = b[p++]
        const it = newItem(id)
        for (let k = 0; k < m; k++) {
          let v: number
          if (flags & 1) {
            v = u16(b, p)
            p += 2
          } else v = b[p++]
          const big = flags & 1 ? 0x8000 : 0x80
          const index = v & (big - 1)
          const box = props[index - 1]
          if (box) it.props.push({ type: box.type, box, essential: (v & big) !== 0 })
        }
      }
    }
  }
  for (const it of items.values()) {
    for (const pr of it.props) {
      const p = pr.box.body
      if (pr.type === 'ispe') {
        it.width = u32(b, p + 4)
        it.height = u32(b, p + 8)
      } else if (pr.type === 'irot') it.rotation = b[p] & 3
      else if (pr.type === 'imir') it.mirror = b[p] & 1
      else if (pr.type === 'auxC') {
        let e = p + 4
        while (e < pr.box.end && b[e]) e++
        it.auxType = new TextDecoder().decode(b.subarray(p + 4, e))
      }
    }
  }
  const all = [...items.values()].filter((it) => it.type)
  const refsTo = (type: string) => new Set(all.flatMap((it) => it.refs.filter((r) => r.type === type).map(() => it.id)))
  const thumbIds = refsTo('thmb')
  const auxIds = refsTo('auxl')
  const tileIds = new Set(all.flatMap((it) => it.refs.filter((r) => r.type === 'dimg').flatMap((r) => r.to)))
  const imageTypes = new Set(['hvc1', 'av01', 'grid', 'iden', 'iovl', 'jpeg', 'unci', 'j2k1', 'vvc1', 'avc1'])
  const images = all.filter((it) => imageTypes.has(it.type) && !thumbIds.has(it.id) && !auxIds.has(it.id) && !tileIds.has(it.id) && (!it.hidden || it.id === primaryId))
  images.sort((a, c) => (a.id === primaryId ? -1 : c.id === primaryId ? 1 : a.id - c.id))
  return {
    major,
    minor,
    compatible,
    primaryId,
    items: all,
    images,
    thumbnails: all.filter((it) => thumbIds.has(it.id)),
    auxiliary: all.filter((it) => auxIds.has(it.id)),
    exif: all.filter((it) => it.type === 'Exif'),
    xmp: all.filter((it) => it.type === 'mime' && /xmp|rdf\+xml/i.test(it.contentType)),
    avif: major === 'avif' || major === 'avis' || (!['heic', 'heix', 'mif1', 'msf1', 'heim', 'heis'].includes(major) && compatible.includes('avif')),
    idat: find('idat')
  }
}

/** The bytes of an item (its extents joined). */
export function itemData(b: Uint8Array, info: HeifInfo, it: Item, max = 256 * 1024 * 1024): Uint8Array {
  const total = it.extents.reduce((s, e) => s + e.length, 0)
  if (total > max) throw new HeifError('heif-item-size', 'An item is implausibly large.', '항목 크기가 비정상적으로 큽니다.')
  const base = it.construction === 1 ? (info.idat?.body ?? 0) : 0
  if (it.extents.length === 1) {
    const e = it.extents[0]
    const len = e.length || b.length - (base + e.offset)
    return b.subarray(base + e.offset, Math.min(b.length, base + e.offset + len))
  }
  const out = new Uint8Array(total)
  let o = 0
  for (const e of it.extents) {
    const part = b.subarray(base + e.offset, Math.min(b.length, base + e.offset + e.length))
    out.set(part, o)
    o += part.length
  }
  return out
}

/** Which image the auxiliary item belongs to and what it holds. */
export function auxKind(it: Item): 'alpha' | 'depth' | 'gainmap' | 'other' {
  const t = it.auxType ?? ''
  if (/auxid:1$|auxiliary:alpha/.test(t)) return 'alpha'
  if (/auxid:2$|auxiliary:depth|disparity/.test(t)) return 'depth'
  if (/hdrgainmap|gainmap/i.test(t)) return 'gainmap'
  return 'other'
}

export function gridSize(b: Uint8Array, info: HeifInfo, it: Item): { rows: number; cols: number; width: number; height: number } | null {
  if (it.type !== 'grid') return null
  try {
    const d = itemData(b, info, it)
    const large = d[1] & 1
    const rows = d[2] + 1
    const cols = d[3] + 1
    const width = large ? u32(d, 4) : u16(d, 4)
    const height = large ? u32(d, 8) : u16(d, 6)
    return { rows, cols, width, height }
  } catch {
    return null
  }
}

/** Colour information of an item (nclx or ICC). */
export function colourOf(b: Uint8Array, it: Item): Colour {
  const colr = it.props.find((p) => p.type === 'colr')
  if (!colr) return { kind: 'none' }
  const p = colr.box.body
  const kind = ascii(b, p, 4)
  if (kind === 'nclx') return { kind: 'nclx', primaries: u16(b, p + 4), transfer: u16(b, p + 6), matrix: u16(b, p + 8), fullRange: (b[p + 10] & 0x80) !== 0 }
  if (kind === 'prof' || kind === 'rICC') {
    const icc = b.subarray(p + 4, colr.box.end)
    return { kind: 'icc', iccSize: icc.length, iccName: iccDescription(icc) ?? undefined }
  }
  return { kind: 'none' }
}

/** The profile description ('desc' tag) of an ICC profile. */
export function iccDescription(icc: Uint8Array): string | null {
  if (icc.length < 132) return null
  const n = u32(icc, 128)
  for (let i = 0; i < n && 132 + i * 12 + 12 <= icc.length; i++) {
    const q = 132 + i * 12
    if (ascii(icc, q, 4) !== 'desc') continue
    const off = u32(icc, q + 4)
    const len = u32(icc, q + 8)
    if (off + len > icc.length) return null
    const t = ascii(icc, off, 4)
    if (t === 'desc') {
      const l = u32(icc, off + 8)
      return ascii(icc, off + 12, Math.max(0, Math.min(l - 1, len - 12))).trim()
    }
    if (t === 'mluc') {
      const so = u32(icc, off + 20)
      const sl = u32(icc, off + 16)
      const s = icc.subarray(off + so, off + so + sl)
      let str = ''
      for (let k = 0; k + 1 < s.length; k += 2) str += String.fromCharCode((s[k] << 8) | s[k + 1])
      return str.trim()
    }
  }
  return null
}

export function bitDepth(b: Uint8Array, it: Item): number[] | null {
  const pixi = it.props.find((p) => p.type === 'pixi')
  if (pixi) {
    const n = b[pixi.box.body + 4]
    return Array.from(b.subarray(pixi.box.body + 5, pixi.box.body + 5 + n))
  }
  const hvcc = it.props.find((p) => p.type === 'hvcC')
  if (hvcc) {
    const p = hvcc.box.body
    return [(b[p + 18] & 7) + 8, (b[p + 19] & 7) + 8]
  }
  return null
}

/** HEVC profile and chroma format from hvcC. */
export function hevcConfig(b: Uint8Array, it: Item): { profile: string; chroma: string } | null {
  const hvcc = it.props.find((p) => p.type === 'hvcC')
  if (!hvcc) return null
  const p = hvcc.box.body
  const idc = b[p + 1] & 31
  const profiles: Record<number, string> = { 1: 'Main', 2: 'Main 10', 3: 'Main Still Picture', 4: 'Range extensions' }
  const chroma = ['monochrome', '4:2:0', '4:2:2', '4:4:4'][b[p + 16] & 3]
  return { profile: profiles[idc] ?? `profile ${idc}`, chroma }
}

// ---------------------------------------------------------------------------------------------
// Writing a minimal HEIF around one item

function box(type: string, ...parts: Uint8Array[]): Uint8Array {
  const size = 8 + parts.reduce((s, p) => s + p.length, 0)
  const out = new Uint8Array(size)
  const dv = new DataView(out.buffer)
  dv.setUint32(0, size)
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i)
  let o = 8
  for (const p of parts) {
    out.set(p, o)
    o += p.length
  }
  return out
}
const bytesOf = (...v: number[]) => new Uint8Array(v)
const be32 = (v: number) => bytesOf((v >>> 24) & 255, (v >> 16) & 255, (v >> 8) & 255, v & 255)
const be16 = (v: number) => bytesOf((v >> 8) & 255, v & 255)
const str = (s: string) => new TextEncoder().encode(s)

/** A stand-alone HEIF file whose primary image is the coded item `it` (hvc1/av01), with its
 *  properties (codec configuration, size, colour, rotation, mirror). */
export function standaloneItem(b: Uint8Array, info: HeifInfo, it: Item): Uint8Array {
  const data = itemData(b, info, it)
  const keep = it.props.filter((p) => ['hvcC', 'av1C', 'ispe', 'colr', 'pixi', 'irot', 'imir', 'clap', 'pasp'].includes(p.type))
  const ipco = box('ipco', ...keep.map((p) => b.subarray(p.box.start, p.box.end)))
  const assoc = keep.map((p, i) => (i + 1) | (p.essential || p.type === 'hvcC' || p.type === 'av1C' ? 0x80 : 0))
  const ipma = box('ipma', bytesOf(0, 0, 0, 0), be32(1), be16(1), bytesOf(assoc.length, ...assoc))
  const brand = it.type === 'av01' ? 'avif' : 'heic'
  const ftyp = box('ftyp', str(brand), be32(0), str('mif1'), str(brand))
  const hdlr = box('hdlr', bytesOf(0, 0, 0, 0), be32(0), str('pict'), new Uint8Array(12), bytesOf(0))
  const pitm = box('pitm', bytesOf(0, 0, 0, 0), be16(1))
  const infe = box('infe', bytesOf(2, 0, 0, 0), be16(1), be16(0), str(it.type), bytesOf(0))
  const iinf = box('iinf', bytesOf(0, 0, 0, 0), be16(1), infe)
  const iprp = box('iprp', ipco, ipma)
  // iloc v0, offset/length 4 bytes, no base offset; the offset is patched once the layout is known
  const iloc = box('iloc', bytesOf(0, 0, 0, 0), bytesOf(0x44, 0x00), be16(1), be16(1), be16(0), be16(1), be32(0), be32(data.length))
  const meta = box('meta', bytesOf(0, 0, 0, 0), hdlr, pitm, iloc, iinf, iprp)
  const mdat = box('mdat', data)
  const out = new Uint8Array(ftyp.length + meta.length + mdat.length)
  out.set(ftyp, 0)
  out.set(meta, ftyp.length)
  out.set(mdat, ftyp.length + meta.length)
  // patch the extent offset: iloc sits at a known place inside meta
  const ilocAt = ftyp.length + 8 + 4 + hdlr.length + pitm.length
  const offAt = ilocAt + 8 + 4 + 2 + 2 + 2 + 2 + 2 // header, version/flags, sizes, count, id, data ref, extent count
  new DataView(out.buffer).setUint32(offAt, ftyp.length + meta.length + 8)
  return out
}

export const NCLX_PRIMARIES: Record<number, string> = { 1: 'BT.709 / sRGB', 9: 'BT.2020', 12: 'Display P3', 11: 'DCI-P3', 2: 'unspecified' }
export const NCLX_TRANSFER: Record<number, string> = { 1: 'BT.709', 13: 'sRGB', 16: 'PQ (HDR)', 18: 'HLG (HDR)', 8: 'linear', 2: 'unspecified' }
export const NCLX_MATRIX: Record<number, string> = { 0: 'identity (RGB)', 1: 'BT.709', 5: 'BT.601', 6: 'BT.601', 9: 'BT.2020', 2: 'unspecified' }
