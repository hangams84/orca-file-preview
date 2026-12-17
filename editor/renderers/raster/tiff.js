// TIFF structure reading for DNG files and EXIF blocks: byte order (II/MM), the IFD chain, SubIFDs and
// the EXIF/GPS/Interop sub-directories. Values are decoded eagerly (numbers, strings) except long
// BYTE/UNDEFINED runs, which stay byte views. BigTIFF is not read. Plain JavaScript (types in
// tiff.d.ts) so the DNG worker can import it without a transpile step.

export class TiffError extends Error {
  constructor(code, en, ko) {
    super(en)
    this.code = code
    this.ko = ko ?? en
  }
}

const TYPE_SIZE = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8, 4, 0, 0, 8, 8, 8]
const MAX_VALUES = 4_000_000
const MAX_IFDS = 512

export const TAG = {
  NewSubfileType: 254,
  ImageWidth: 256,
  ImageLength: 257,
  BitsPerSample: 258,
  Compression: 259,
  Photometric: 262,
  Make: 271,
  Model: 272,
  StripOffsets: 273,
  Orientation: 274,
  SamplesPerPixel: 277,
  RowsPerStrip: 278,
  StripByteCounts: 279,
  PlanarConfiguration: 284,
  Predictor: 317,
  TileWidth: 322,
  TileLength: 323,
  TileOffsets: 324,
  TileByteCounts: 325,
  SubIFDs: 330,
  SampleFormat: 339,
  JPEGInterchangeFormat: 513,
  JPEGInterchangeFormatLength: 514,
  CFARepeatPatternDim: 33421,
  CFAPattern: 33422,
  ExifIFD: 34665,
  GpsIFD: 34853,
  InteropIFD: 40965
}

/** Reads a TIFF structure from `b` (offsets are relative to its start). */
export function readTiff(b, opts = {}) {
  if (b.length < 8) throw new TiffError('tiff-short', 'The TIFF header is cut short.', 'TIFF 헤더가 잘려 있습니다.')
  const order = String.fromCharCode(b[0], b[1])
  if (order !== 'II' && order !== 'MM') throw new TiffError('tiff-magic', 'This is not a TIFF/DNG file (no II/MM byte-order mark).', 'TIFF/DNG 파일이 아닙니다 (II/MM 바이트 순서 표시 없음).')
  const le = order === 'II'
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength)
  const magic = dv.getUint16(2, le)
  if (magic === 43) throw new TiffError('tiff-bigtiff', 'BigTIFF files are not supported by this preview.', '이 미리보기는 BigTIFF 파일을 지원하지 않습니다.')
  if (magic !== 42) throw new TiffError('tiff-magic', `Unexpected TIFF version ${magic} (expected 42): the file is damaged.`, `TIFF 버전 ${magic}이(가) 예상과 다릅니다 (42). 파일이 손상되었습니다.`)
  const seen = new Set()
  let count = 0
  const warnings = []

  const readIfd = (offset, depth, kind) => {
    if (offset <= 0 || offset + 2 > b.length) {
      warnings.push(`${kind} directory at ${offset} lies outside the file`)
      return null
    }
    if (seen.has(offset) || ++count > MAX_IFDS) {
      warnings.push(`${kind} directory at ${offset} repeats (loop)`)
      return null
    }
    seen.add(offset)
    const n = dv.getUint16(offset, le)
    if (offset + 2 + n * 12 + 4 > b.length) {
      warnings.push(`${kind} directory at ${offset} is cut short`)
      return null
    }
    const entries = new Map()
    for (let i = 0; i < n; i++) {
      const p = offset + 2 + i * 12
      const tag = dv.getUint16(p, le)
      const type = dv.getUint16(p + 2, le)
      const cnt = dv.getUint32(p + 4, le)
      const size = TYPE_SIZE[type] || 0
      if (!size) continue
      const total = size * cnt
      const at = total <= 4 ? p + 8 : dv.getUint32(p + 8, le)
      if (at + total > b.length || cnt > MAX_VALUES) {
        warnings.push(`tag ${tag} points outside the file`)
        continue
      }
      entries.set(tag, decodeEntry(dv, b, le, tag, type, cnt, at))
    }
    const next = dv.getUint32(offset + 2 + n * 12, le)
    const ifd = { offset, kind, entries, subIfds: [], exif: null, gps: null, interop: null, next }
    if (depth < 4) {
      const subs = entries.get(TAG.SubIFDs)
      if (subs && Array.isArray(subs.values)) {
        for (const o of subs.values) {
          const s = readIfd(o, depth + 1, 'SubIFD')
          if (s) ifd.subIfds.push(s)
        }
      }
      const ex = entries.get(TAG.ExifIFD)
      if (ex && Array.isArray(ex.values)) ifd.exif = readIfd(ex.values[0], depth + 1, 'EXIF')
      const gps = entries.get(TAG.GpsIFD)
      if (gps && Array.isArray(gps.values)) ifd.gps = readIfd(gps.values[0], depth + 1, 'GPS')
      const io = entries.get(TAG.InteropIFD)
      if (io && Array.isArray(io.values)) ifd.interop = readIfd(io.values[0], depth + 1, 'Interop')
    }
    return ifd
  }

  const ifds = []
  let off = dv.getUint32(4, le)
  while (off && ifds.length < (opts.maxChain ?? 64)) {
    const ifd = readIfd(off, 0, ifds.length === 0 ? 'IFD0' : `IFD${ifds.length}`)
    if (!ifd) break
    ifds.push(ifd)
    off = ifd.next
  }
  if (!ifds.length) throw new TiffError('tiff-ifd', 'The first TIFF directory cannot be read: the file is damaged.', '첫 TIFF 디렉터리를 읽을 수 없습니다. 파일이 손상되었습니다.')
  return { le, ifds, warnings }
}

function decodeEntry(dv, b, le, tag, type, count, at) {
  const e = { tag, type, count, offset: at, values: null, text: null, bytes: null }
  if (type === 2) {
    let s = ''
    for (let i = 0; i < count; i++) s += String.fromCharCode(b[at + i])
    e.text = s.replace(/\0+$/, '').replace(/\0/g, ' ')
    // ASCII is often UTF-8 in practice
    try {
      e.text = new TextDecoder('utf-8', { fatal: true }).decode(b.subarray(at, at + count)).replace(/\0+$/, '').replace(/\0/g, ' ')
    } catch {
      // keep the Latin-1 reading
    }
    return e
  }
  if ((type === 1 || type === 7 || type === 6) && count > 64) {
    e.bytes = b.subarray(at, at + count)
    return e
  }
  if (type === 7 || type === 1) e.bytes = b.subarray(at, at + count)
  const v = new Array(count)
  for (let i = 0; i < count; i++) {
    switch (type) {
      case 1:
      case 7:
        v[i] = b[at + i]
        break
      case 6:
        v[i] = dv.getInt8(at + i)
        break
      case 3:
        v[i] = dv.getUint16(at + i * 2, le)
        break
      case 8:
        v[i] = dv.getInt16(at + i * 2, le)
        break
      case 4:
      case 13:
        v[i] = dv.getUint32(at + i * 4, le)
        break
      case 9:
        v[i] = dv.getInt32(at + i * 4, le)
        break
      case 5: {
        const d = dv.getUint32(at + i * 8 + 4, le)
        v[i] = d ? dv.getUint32(at + i * 8, le) / d : 0
        break
      }
      case 10: {
        const d = dv.getInt32(at + i * 8 + 4, le)
        v[i] = d ? dv.getInt32(at + i * 8, le) / d : 0
        break
      }
      case 11:
        v[i] = dv.getFloat32(at + i * 4, le)
        break
      case 12:
        v[i] = dv.getFloat64(at + i * 8, le)
        break
      default:
        v[i] = 0
    }
  }
  e.values = v
  return e
}

/** First numeric value of a tag, or `fallback`. */
export function num(ifd, tag, fallback) {
  const e = ifd && ifd.entries.get(tag)
  if (!e) return fallback
  if (e.values && e.values.length) return e.values[0]
  if (e.bytes && e.bytes.length) return e.bytes[0]
  return fallback
}

/** All numeric values of a tag (bytes become numbers), or null. */
export function nums(ifd, tag) {
  const e = ifd && ifd.entries.get(tag)
  if (!e) return null
  if (e.values) return e.values
  if (e.bytes) return Array.from(e.bytes)
  return null
}

export function text(ifd, tag) {
  const e = ifd && ifd.entries.get(tag)
  return e && e.text != null ? e.text.trim() : null
}

/** Every IFD of the file: the chain and, depth first, their SubIFDs. */
export function allImageIfds(tiff) {
  const out = []
  const walk = (ifd) => {
    out.push(ifd)
    for (const s of ifd.subIfds) walk(s)
  }
  for (const ifd of tiff.ifds) walk(ifd)
  return out
}

/** Unpacks samples of `bits` (1-24) packed MSB first, as TIFF stores them; returns how many were read. */
export function unpackBits(src, bits, count, out, outOffset) {
  if (bits === 8) {
    const n = Math.min(count, src.length)
    for (let i = 0; i < n; i++) out[outOffset + i] = src[i]
    return n
  }
  let acc = 0
  let have = 0
  let p = 0
  const mask = (1 << bits) - 1
  for (let i = 0; i < count; i++) {
    while (have < bits) {
      if (p >= src.length) return i
      acc = (acc << 8) | src[p++]
      have += 8
    }
    have -= bits
    out[outOffset + i] = (acc >>> have) & mask
    acc &= (1 << have) - 1
  }
  return count
}
