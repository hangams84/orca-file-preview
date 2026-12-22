/** DICOM pixel data: native (1/8/16/32-bit, signed, BitsStored masks, planar RGB, YBR_FULL and YBR_FULL_422,
 *  PALETTE COLOR, float and double float pixel data), RLE Lossless, JPEG Baseline/Extended 8-bit (the browser's
 *  decoder), JPEG Lossless (renderers/raster/ljpeg.js) and frames split by the Basic or Extended Offset Table.
 *  JPEG-LS, JPEG 2000, HTJ2K and video are recognised and refused with a message. */
import { decodeLjpeg } from '../raster/ljpeg.js'
import { nums, num, str, T, uidName, type DicomDataSet, type DicomElement, type DicomFile } from './dicom-parse.ts'
import { MedError, samplesOf, type SampleKind, type VoxelArray } from './volume.ts'

export interface PixelInfo {
  rows: number
  cols: number
  spp: 1 | 3
  photometric: string
  bitsAllocated: number
  bitsStored: number
  highBit: number
  signed: boolean
  planar: boolean
  frames: number
  /** the pixel data element, or null (no image) */
  element: DicomElement | null
  /** 'native' | 'rle' | 'jpeg' | 'jpeg-lossless' | 'unsupported' */
  codec: 'native' | 'rle' | 'jpeg' | 'jpeg-lossless' | 'unsupported'
  /** transfer syntax name for messages */
  tsName: string
  /** float pixel data (7FE0,0008) / double (7FE0,0009) */
  float: 0 | 32 | 64
}

const JPEG_BASELINE = new Set(['1.2.840.10008.1.2.4.50', '1.2.840.10008.1.2.4.51'])
const JPEG_LOSSLESS = new Set(['1.2.840.10008.1.2.4.57', '1.2.840.10008.1.2.4.70'])
const RLE = '1.2.840.10008.1.2.5'
const NATIVE = new Set(['1.2.840.10008.1.2', '1.2.840.10008.1.2.1', '1.2.840.10008.1.2.1.99', '1.2.840.10008.1.2.2', ''])

export function pixelInfo(file: DicomFile): PixelInfo {
  const ds = file.ds
  const ts = file.transferSyntax
  const element = ds.elements.get(T(0x7fe0, 0x0010)) ?? ds.elements.get(T(0x7fe0, 0x0008)) ?? ds.elements.get(T(0x7fe0, 0x0009)) ?? null
  const float = element?.tag === T(0x7fe0, 0x0008) ? 32 : element?.tag === T(0x7fe0, 0x0009) ? 64 : 0
  const bitsAllocated = float || num(ds, T(0x0028, 0x0100), 16)
  const spp = num(ds, T(0x0028, 0x0002), 1) === 3 ? 3 : 1
  let codec: PixelInfo['codec']
  if (element?.fragments) {
    if (ts === RLE) codec = 'rle'
    else if (JPEG_BASELINE.has(ts)) codec = 'jpeg'
    else if (JPEG_LOSSLESS.has(ts)) codec = 'jpeg-lossless'
    else codec = 'unsupported'
  } else codec = NATIVE.has(ts) || !uidName(ts) ? 'native' : element ? 'unsupported' : 'native'
  return {
    rows: num(ds, T(0x0028, 0x0010), 0),
    cols: num(ds, T(0x0028, 0x0011), 0),
    spp,
    photometric: str(ds, T(0x0028, 0x0004)).toUpperCase() || (spp === 3 ? 'RGB' : 'MONOCHROME2'),
    bitsAllocated,
    bitsStored: float || num(ds, T(0x0028, 0x0101), bitsAllocated),
    highBit: num(ds, T(0x0028, 0x0102), bitsAllocated - 1),
    signed: num(ds, T(0x0028, 0x0103), 0) === 1,
    planar: num(ds, T(0x0028, 0x0006), 0) === 1,
    frames: Math.max(1, Math.floor(num(ds, T(0x0028, 0x0008), 1)) || 1),
    element,
    codec,
    tsName: uidName(ts) ?? (ts || 'Implicit VR Little Endian'),
    float
  }
}

/** Why pixels cannot be shown (unsupported codec), or null. */
export function unsupportedReason(p: PixelInfo, ts: string, tr: (ko: string, en: string) => string): string | null {
  if (!p.element) return tr('이 DICOM 파일에는 영상(Pixel Data)이 없습니다.', 'This DICOM file has no image (Pixel Data).')
  if (p.codec === 'unsupported') {
    const kind = /\.4\.(80|81)$/.test(ts) ? 'JPEG-LS' : /\.4\.(90|91|92|93)$/.test(ts) ? 'JPEG 2000' : /\.4\.20[1-4]$/.test(ts) ? 'HTJ2K' : /\.4\.(10[0-9]|11[0-9])$/.test(ts) ? 'MPEG/HEVC video' : p.tsName
    return tr(`압축 방식 ${kind}(${ts})은 지원하지 않습니다. 헤더와 태그만 표시합니다.`, `The ${kind} codec (${ts}) is not supported. Showing the header and tags only.`)
  }
  if (p.rows <= 0 || p.cols <= 0) return tr('영상 크기(Rows/Columns)가 없습니다.', 'The image size (Rows/Columns) is missing.')
  if (![1, 8, 16, 32, 64].includes(p.bitsAllocated)) return tr(`BitsAllocated ${p.bitsAllocated}은 지원하지 않습니다.`, `BitsAllocated ${p.bitsAllocated} is not supported.`)
  if (p.codec === 'jpeg' && p.bitsStored > 8 && ts.endsWith('.51')) return tr('12비트 JPEG(Extended)은 브라우저가 풀 수 없습니다.', 'The browser cannot decode 12-bit JPEG (Extended).')
  return null
}

/** Sample kind of decoded frames (before colour conversion). */
export function frameKind(p: PixelInfo): SampleKind {
  if (p.float === 32) return 'f32'
  if (p.float === 64) return 'f64'
  if (p.spp === 3 || p.photometric === 'PALETTE COLOR') return 'u8'
  if (p.bitsAllocated <= 8 || p.codec === 'jpeg') return p.signed ? 'i8' : 'u8'
  if (p.bitsAllocated === 32) return p.signed ? 'i32' : 'u32'
  return p.signed ? 'i16' : 'u16'
}

/** Decodes frame `f` to `rows × cols × (1 or 3)` samples (RGB interleaved, colour-converted). */
export async function decodeFrame(file: DicomFile, p: PixelInfo, f: number): Promise<VoxelArray> {
  const ds = file.ds
  const el = p.element
  if (!el) throw new MedError('dicom-no-pixels', '영상 데이터가 없습니다.', 'There is no pixel data.')
  const n = p.rows * p.cols
  let samples: VoxelArray
  if (p.codec === 'native') samples = nativeFrame(ds, el, p, f, file.truncated)
  else {
    const frag = frameFragments(ds, el, p.frames, f)
    if (p.codec === 'rle') samples = decodeRle(frag, p)
    else if (p.codec === 'jpeg-lossless') samples = losslessFrame(frag, p)
    else samples = await browserJpeg(frag, p)
  }
  // colour
  if (p.photometric === 'PALETTE COLOR') return applyPalette(ds, samples, n)
  if (p.spp === 3) {
    let rgb = samples as Uint8Array
    if (p.codec === 'native' && p.planar) rgb = interleave(rgb, n)
    if (p.codec !== 'jpeg' && (p.photometric === 'YBR_FULL' || (p.photometric === 'YBR_FULL_422' && p.codec !== 'native'))) rgb = ybrToRgb(rgb)
    return rgb
  }
  return samples
}

function nativeFrame(ds: DicomDataSet, el: DicomElement, p: PixelInfo, f: number, truncated: boolean): VoxelArray {
  const n = p.rows * p.cols
  const bytes = ds.buf
  if (p.bitsAllocated === 1) {
    const start = f * n
    const out = new Uint8Array(n)
    const need = Math.ceil((start + n) / 8)
    if (need > el.length) throw cut()
    for (let i = 0; i < n; i++) {
      const bit = start + i
      out[i] = (bytes[el.offset + (bit >> 3)] >> (bit & 7)) & 1
    }
    return out
  }
  if (p.photometric === 'YBR_FULL_422' && p.spp === 3) {
    const len = n * 2
    const off = el.offset + f * len
    if ((f + 1) * len > el.length) throw cut()
    return ybr422ToRgb(bytes.subarray(off, off + len), p.rows, p.cols)
  }
  const bpp = p.bitsAllocated / 8
  const per = n * p.spp
  const off = f * per * bpp
  if (off + per * bpp > el.length || (truncated && off + per * bpp > el.length)) throw cut()
  const kind = frameKind(p)
  // 8-bit signed and colour: plain bytes
  let a = samplesOf(bytes, el.offset + off, per, p.float ? kind : bpp === 1 ? (p.signed && p.spp === 1 ? 'i8' : 'u8') : bpp === 4 ? (p.signed ? 'i32' : 'u32') : p.signed ? 'i16' : 'u16', ds.little)
  if (!p.float && p.bitsStored < p.bitsAllocated && p.spp === 1) a = maskBits(a, p)
  return a
}

/** Keeps the BitsStored bits below HighBit (+1) and sign-extends them for signed data. */
function maskBits(a: VoxelArray, p: PixelInfo): VoxelArray {
  const bits = p.bitsStored
  const shift = p.highBit + 1 - bits
  const mask = bits >= 32 ? 0xffffffff : (1 << bits) - 1
  // only copy when a value actually has bits outside the stored range
  let clean = true
  if (shift === 0 && !p.signed) {
    for (let i = 0; i < a.length; i++)
      if (a[i] > mask) {
        clean = false
        break
      }
    if (clean) return a
  }
  const out = new (a.constructor as new (n: number) => VoxelArray)(a.length)
  const sign = 1 << (bits - 1)
  for (let i = 0; i < a.length; i++) {
    let v = ((a[i] >>> shift) & mask) >>> 0
    if (p.signed && bits < 32 && v & sign) v -= 1 << bits
    out[i] = v
  }
  return out
}

const cut = () => new MedError('dicom-truncated', 'DICOM 파일이 잘렸습니다: 영상 데이터가 끝까지 없습니다.', 'The DICOM file is cut short: the pixel data ends early.')

/** The bytes of frame `f` of encapsulated pixel data (fragments joined as needed). */
export function frameFragments(ds: DicomDataSet, el: DicomElement, frames: number, f: number): Uint8Array {
  const frags = el.fragments ?? []
  const items = frags.slice(1) // first: the Basic Offset Table
  if (!items.length) throw cut()
  const bytes = ds.buf
  const join = (list: [number, number][]) => {
    if (list.length === 1) return bytes.subarray(list[0][0], list[0][0] + list[0][1])
    const out = new Uint8Array(list.reduce((s, x) => s + x[1], 0))
    let o = 0
    for (const [p, n] of list) {
      out.set(bytes.subarray(p, p + n), o)
      o += n
    }
    return out
  }
  if (frames === 1) return join(items)
  // Extended Offset Table (7FE0,0001) / lengths (7FE0,0002): 64-bit values
  const eot = ds.elements.get(T(0x7fe0, 0x0001))
  const eotLen = ds.elements.get(T(0x7fe0, 0x0002))
  const first = items[0][0] - 8 // item tag of the first fragment
  if (eot && eot.length >= frames * 8) {
    const dv = new DataView(bytes.buffer, bytes.byteOffset + eot.offset, eot.length)
    const start = first + Number(dv.getBigUint64(f * 8, ds.little))
    let len = 0
    if (eotLen && eotLen.length >= frames * 8) len = Number(new DataView(bytes.buffer, bytes.byteOffset + eotLen.offset, eotLen.length).getBigUint64(f * 8, ds.little))
    const inside = items.filter(([p]) => p - 8 >= start && (len ? p - 8 < start + 8 + len : true))
    if (inside.length) return len ? join(inside).subarray(0, len) : join(inside.slice(0, 1))
  }
  const bot = frags[0]
  if (bot[1] >= frames * 4) {
    const dv = new DataView(bytes.buffer, bytes.byteOffset + bot[0], bot[1])
    const offs = Array.from({ length: frames }, (_, i) => dv.getUint32(i * 4, ds.little))
    const lo = first + offs[f]
    const hi = f + 1 < frames ? first + offs[f + 1] : Infinity
    const inside = items.filter(([p]) => p - 8 >= lo && p - 8 < hi)
    if (inside.length) return join(inside)
  }
  if (items.length === frames) return join([items[f]])
  // no table, more fragments than frames: a frame starts at each JPEG SOI / the fragments split evenly
  const starts = items.map(([p], i) => (bytes[p] === 0xff && bytes[p + 1] === 0xd8 ? i : -1)).filter((i) => i >= 0)
  if (starts.length === frames) return join(items.slice(starts[f], starts[f + 1] ?? items.length))
  if (items.length % frames === 0) {
    const k = items.length / frames
    return join(items.slice(f * k, f * k + k))
  }
  throw new MedError('dicom-frames', '압축된 프레임의 경계를 찾을 수 없습니다 (오프셋 표 없음).', 'Cannot find the compressed frames (no offset table).')
}

/** RLE Lossless (PS3.5 Annex G): a 64-byte header of segment offsets, PackBits segments, most significant byte
 *  plane first; one segment per byte of each sample. */
export function decodeRle(frame: Uint8Array, p: PixelInfo): VoxelArray {
  const n = p.rows * p.cols
  const bpp = Math.ceil(p.bitsAllocated / 8)
  const segs = bpp * p.spp
  if (frame.length < 64) throw cut()
  const dv = new DataView(frame.buffer, frame.byteOffset, frame.byteLength)
  const count = dv.getUint32(0, true)
  if (count !== segs || count > 15) throw new MedError('dicom-rle', `RLE 세그먼트 수(${count})가 영상과 맞지 않습니다.`, `The RLE segment count (${count}) does not match the image.`)
  const offsets = Array.from({ length: count }, (_, i) => dv.getUint32(4 + i * 4, true))
  const planes = offsets.map((o, i) => unpackBits(frame, o, i + 1 < count ? offsets[i + 1] : frame.length, n))
  if (bpp === 1) {
    if (p.spp === 1) return p.signed ? new Int8Array(planes[0].buffer) : planes[0]
    const out = new Uint8Array(n * 3)
    for (let i = 0; i < n; i++) {
      out[i * 3] = planes[0][i]
      out[i * 3 + 1] = planes[1][i]
      out[i * 3 + 2] = planes[2][i]
    }
    return out
  }
  if (p.spp !== 1) throw new MedError('dicom-rle', '16비트 컬러 RLE는 지원하지 않습니다.', '16-bit colour RLE is not supported.')
  const out = p.bitsAllocated === 32 ? (p.signed ? new Int32Array(n) : new Uint32Array(n)) : p.signed ? new Int16Array(n) : new Uint16Array(n)
  for (let i = 0; i < n; i++) {
    let v = 0
    for (let b = 0; b < bpp; b++) v = v * 256 + planes[b][i]
    out[i] = v
  }
  return p.bitsStored < p.bitsAllocated ? maskBits(out, { ...p, highBit: p.bitsStored - 1 }) : out
}

/** PackBits: n ≥ 0 copies n+1 bytes, n < 0 (not −128) repeats the next byte 1−n times. */
export function unpackBits(src: Uint8Array, start: number, end: number, n: number): Uint8Array {
  const out = new Uint8Array(n)
  let o = 0
  let p = start
  end = Math.min(end, src.length)
  while (o < n && p < end) {
    const c = (src[p++] << 24) >> 24
    if (c >= 0) {
      const k = Math.min(c + 1, n - o, end - p)
      out.set(src.subarray(p, p + k), o)
      o += k
      p += c + 1
    } else if (c !== -128) {
      const k = Math.min(1 - c, n - o)
      out.fill(src[p++], o, o + k)
      o += k
    }
  }
  if (o < n) throw cut()
  return out
}

function losslessFrame(frag: Uint8Array, p: PixelInfo): VoxelArray {
  let img
  try {
    img = decodeLjpeg(frag)
  } catch (e) {
    throw new MedError('dicom-jpeg-lossless', `무손실 JPEG 프레임을 풀 수 없습니다: ${(e as Error).message}`, `Cannot decode the lossless JPEG frame: ${(e as Error).message}`)
  }
  const n = p.rows * p.cols
  if (img.width !== p.cols || img.height !== p.rows) throw new MedError('dicom-jpeg-size', 'JPEG 프레임 크기가 Rows/Columns와 다릅니다.', 'The JPEG frame size differs from Rows/Columns.')
  const data = img.data
  if (p.spp === 3 || p.bitsAllocated <= 8) {
    const out = new Uint8Array(data.length)
    for (let i = 0; i < data.length; i++) out[i] = data[i]
    return p.signed && p.spp === 1 ? new Int8Array(out.buffer) : out
  }
  if (!p.signed) return data.length === n ? data : data.subarray(0, n)
  const out = new Int16Array(n)
  const bits = p.bitsStored
  const sign = 1 << (bits - 1)
  for (let i = 0; i < n; i++) {
    let v = data[i] & ((1 << bits) - 1)
    if (v & sign) v -= 1 << bits
    out[i] = v
  }
  return out
}

/** JPEG Baseline through the browser's decoder (8-bit grey or colour). */
async function browserJpeg(frag: Uint8Array, p: PixelInfo): Promise<VoxelArray> {
  if (typeof createImageBitmap === 'undefined' || typeof document === 'undefined') {
    throw new MedError('dicom-jpeg-env', '이 환경에는 JPEG 디코더가 없습니다.', 'No JPEG decoder in this environment.')
  }
  let bmp: ImageBitmap
  try {
    bmp = await createImageBitmap(new Blob([frag as BlobPart], { type: 'image/jpeg' }), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' })
  } catch {
    throw new MedError('dicom-jpeg', 'JPEG 프레임을 풀 수 없습니다 (손상되었거나 브라우저가 지원하지 않는 JPEG).', 'Cannot decode the JPEG frame (damaged, or a JPEG variant the browser does not support).')
  }
  const c = document.createElement('canvas')
  c.width = bmp.width
  c.height = bmp.height
  const g = c.getContext('2d', { willReadFrequently: true })!
  g.drawImage(bmp, 0, 0)
  bmp.close()
  const rgba = g.getImageData(0, 0, c.width, c.height).data
  if (c.width !== p.cols || c.height !== p.rows) throw new MedError('dicom-jpeg-size', 'JPEG 프레임 크기가 Rows/Columns와 다릅니다.', 'The JPEG frame size differs from Rows/Columns.')
  const n = p.rows * p.cols
  if (p.spp === 1) {
    const out = new Uint8Array(n)
    for (let i = 0; i < n; i++) out[i] = rgba[i * 4]
    return out
  }
  const out = new Uint8Array(n * 3)
  for (let i = 0; i < n; i++) {
    out[i * 3] = rgba[i * 4]
    out[i * 3 + 1] = rgba[i * 4 + 1]
    out[i * 3 + 2] = rgba[i * 4 + 2]
  }
  return out
}

function interleave(planar: Uint8Array, n: number): Uint8Array {
  const out = new Uint8Array(n * 3)
  for (let i = 0; i < n; i++) {
    out[i * 3] = planar[i]
    out[i * 3 + 1] = planar[n + i]
    out[i * 3 + 2] = planar[2 * n + i]
  }
  return out
}

const clamp8 = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : Math.round(v))

/** YCbCr (full range, PS3.3 C.7.6.3.1.2) → RGB, in place on a copy. */
export function ybrToRgb(ybr: Uint8Array): Uint8Array {
  const out = new Uint8Array(ybr.length)
  for (let i = 0; i < ybr.length; i += 3) {
    const y = ybr[i]
    const cb = ybr[i + 1] - 128
    const cr = ybr[i + 2] - 128
    out[i] = clamp8(y + 1.402 * cr)
    out[i + 1] = clamp8(y - 0.344136 * cb - 0.714136 * cr)
    out[i + 2] = clamp8(y + 1.772 * cb)
  }
  return out
}

/** YBR_FULL_422 native: Y1 Y2 Cb Cr per pixel pair → RGB. */
function ybr422ToRgb(src: Uint8Array, rows: number, cols: number): Uint8Array {
  const ybr = new Uint8Array(rows * cols * 3)
  for (let i = 0, o = 0; i + 3 < src.length + 1 && o < ybr.length; i += 4) {
    const cb = src[i + 2]
    const cr = src[i + 3]
    ybr[o++] = src[i]
    ybr[o++] = cb
    ybr[o++] = cr
    if (o < ybr.length) {
      ybr[o++] = src[i + 1]
      ybr[o++] = cb
      ybr[o++] = cr
    }
  }
  return ybrToRgb(ybr)
}

/** PALETTE COLOR: indices through the red/green/blue LUTs (8 or 16-bit entries) → RGB. */
function applyPalette(ds: DicomDataSet, idx: VoxelArray, n: number): Uint8Array {
  const lut = (c: number): { first: number; data: number[] } => {
    const desc = nums(ds, T(0x0028, 0x1101 + c))
    const el = ds.elements.get(T(0x0028, 0x1201 + c))
    if (desc.length < 3 || !el) throw new MedError('dicom-palette', '팔레트 색표(LUT)가 없습니다.', 'The palette colour lookup tables are missing.')
    const entries = desc[0] === 0 ? 65536 : desc[0]
    const bits = desc[2]
    const dv = new DataView(ds.buf.buffer, ds.buf.byteOffset + el.offset, el.length)
    const data: number[] = []
    if (bits === 8 && el.length === entries) for (let i = 0; i < entries; i++) data.push(dv.getUint8(i))
    else {
      const words = Math.min(entries, el.length >> 1)
      let max = 0
      for (let i = 0; i < words; i++) max = Math.max(max, dv.getUint16(i * 2, ds.little))
      const shift = bits === 8 || max < 256 ? 0 : 8
      for (let i = 0; i < words; i++) data.push(dv.getUint16(i * 2, ds.little) >> shift)
    }
    // the first mapped value is US or SS by PixelRepresentation
    let first = desc[1]
    if (first > 32767 && num(ds, T(0x0028, 0x0103), 0) === 1) first -= 65536
    return { first, data }
  }
  const [r, g, b] = [lut(0), lut(1), lut(2)]
  const out = new Uint8Array(n * 3)
  const at = (l: { first: number; data: number[] }, v: number) => l.data[Math.max(0, Math.min(l.data.length - 1, v - l.first))] ?? 0
  for (let i = 0; i < n; i++) {
    const v = idx[i]
    out[i * 3] = at(r, v)
    out[i * 3 + 1] = at(g, v)
    out[i * 3 + 2] = at(b, v)
  }
  return out
}
