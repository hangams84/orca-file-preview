/** Hand-written readers and writers for the three message types the overview changes:
 *  sensor_msgs/Image, sensor_msgs/CompressedImage and sensor_msgs/PointCloud2, in both ROS 1
 *  serialization (little-endian, packed) and ROS 2 CDR (encapsulation header, aligned fields,
 *  NUL-terminated strings). Plus the operations on them: box-filter downscaling, PNG encoding and
 *  point subsampling. Every other type is copied byte for byte. */
import { crc32, deflateSync } from 'node:zlib'
import { loadCore } from '../wasm.ts'
import { builtinRos2Text } from './msgdef.ts'

export interface Header {
  /** ROS 1 only. */
  seq: number
  sec: number
  nsec: number
  frameId: string
}

export interface Image {
  header: Header
  height: number
  width: number
  encoding: string
  isBigendian: number
  step: number
  data: Uint8Array
}

export interface CompressedImage {
  header: Header
  format: string
  data: Uint8Array
}

export interface PointField {
  name: string
  offset: number
  datatype: number
  count: number
}

export interface PointCloud2 {
  header: Header
  height: number
  width: number
  fields: PointField[]
  isBigendian: boolean
  pointStep: number
  rowStep: number
  data: Uint8Array
  isDense: boolean
}

const utf8 = new TextDecoder()
const enc = new TextEncoder()

/** Reads ROS 1 (`cdr` false) or little-endian CDR (`cdr` true) data. */
class Rd {
  pos: number
  private readonly dv: DataView
  private readonly base: number
  constructor(
    readonly b: Uint8Array,
    readonly cdr: boolean
  ) {
    this.dv = new DataView(b.buffer, b.byteOffset, b.byteLength)
    if (cdr) {
      if (b.length < 4) throw new RangeError('CDR data without its header')
      if (b[1] !== 1 && b[1] !== 3) throw new RangeError('only little-endian CDR is rewritten')
    }
    this.base = cdr ? 4 : 0
    this.pos = this.base
  }
  private align(n: number): void {
    if (this.cdr) this.pos = this.base + Math.ceil((this.pos - this.base) / n) * n
  }
  private need(n: number): void {
    if (this.pos + n > this.b.length) throw new RangeError('message cut short')
  }
  u8(): number {
    this.need(1)
    return this.b[this.pos++]
  }
  u32(): number {
    this.align(4)
    this.need(4)
    const v = this.dv.getUint32(this.pos, true)
    this.pos += 4
    return v
  }
  i32(): number {
    this.align(4)
    this.need(4)
    const v = this.dv.getInt32(this.pos, true)
    this.pos += 4
    return v
  }
  str(): string {
    const n = this.u32()
    this.need(n)
    const s = this.b.subarray(this.pos, this.pos + (this.cdr && n > 0 ? n - 1 : n))
    this.pos += n
    return utf8.decode(s)
  }
  bytes(): Uint8Array {
    const n = this.u32()
    this.need(n)
    const v = this.b.subarray(this.pos, this.pos + n)
    this.pos += n
    return v
  }
  header(): Header {
    if (this.cdr) {
      const sec = this.i32()
      const nsec = this.u32()
      return { seq: 0, sec, nsec, frameId: this.str() }
    }
    const seq = this.u32()
    const sec = this.u32()
    const nsec = this.u32()
    return { seq, sec, nsec, frameId: this.str() }
  }
}

/** Writes ROS 1 or little-endian CDR data. */
class Wr {
  private buf: Uint8Array
  private dv: DataView
  n: number
  private readonly base: number
  constructor(
    readonly cdr: boolean,
    size = 256
  ) {
    this.buf = new Uint8Array(size + 8)
    this.dv = new DataView(this.buf.buffer)
    this.base = cdr ? 4 : 0
    if (cdr) this.buf.set([0, 1, 0, 0])
    this.n = this.base
  }
  private ensure(k: number): void {
    if (this.n + k <= this.buf.length) return
    const b = new Uint8Array(Math.max(this.buf.length * 2, this.n + k + 64))
    b.set(this.buf.subarray(0, this.n))
    this.buf = b
    this.dv = new DataView(b.buffer)
  }
  private align(k: number): void {
    if (!this.cdr) return
    const to = this.base + Math.ceil((this.n - this.base) / k) * k
    this.ensure(to - this.n)
    this.buf.fill(0, this.n, to)
    this.n = to
  }
  u8(v: number): void {
    this.ensure(1)
    this.buf[this.n++] = v
  }
  u32(v: number): void {
    this.align(4)
    this.ensure(4)
    this.dv.setUint32(this.n, v >>> 0, true)
    this.n += 4
  }
  i32(v: number): void {
    this.align(4)
    this.ensure(4)
    this.dv.setInt32(this.n, v | 0, true)
    this.n += 4
  }
  str(s: string): void {
    const b = enc.encode(s)
    this.u32(b.length + (this.cdr ? 1 : 0))
    this.ensure(b.length + 1)
    this.buf.set(b, this.n)
    this.n += b.length
    if (this.cdr) this.buf[this.n++] = 0
  }
  bytes(b: Uint8Array): void {
    this.u32(b.length)
    this.ensure(b.length)
    this.buf.set(b, this.n)
    this.n += b.length
  }
  header(h: Header): void {
    if (this.cdr) {
      this.i32(h.sec)
      this.u32(h.nsec)
    } else {
      this.u32(h.seq)
      this.u32(h.sec)
      this.u32(h.nsec)
    }
    this.str(h.frameId)
  }
  done(): Uint8Array {
    return this.buf.subarray(0, this.n)
  }
}

export function readImage(b: Uint8Array, cdr: boolean): Image {
  const r = new Rd(b, cdr)
  const header = r.header()
  const height = r.u32()
  const width = r.u32()
  const encoding = r.str()
  const isBigendian = r.u8()
  const step = r.u32()
  const data = r.bytes()
  return { header, height, width, encoding, isBigendian, step, data }
}

export function writeImage(m: Image, cdr: boolean): Uint8Array {
  const w = new Wr(cdr, m.data.length + 128)
  w.header(m.header)
  w.u32(m.height)
  w.u32(m.width)
  w.str(m.encoding)
  w.u8(m.isBigendian)
  w.u32(m.step)
  w.bytes(m.data)
  return w.done()
}

export function readCompressedImage(b: Uint8Array, cdr: boolean): CompressedImage {
  const r = new Rd(b, cdr)
  const header = r.header()
  const format = r.str()
  return { header, format, data: r.bytes() }
}

export function writeCompressedImage(m: CompressedImage, cdr: boolean): Uint8Array {
  const w = new Wr(cdr, m.data.length + 128)
  w.header(m.header)
  w.str(m.format)
  w.bytes(m.data)
  return w.done()
}

export function readPointCloud2(b: Uint8Array, cdr: boolean): PointCloud2 {
  const r = new Rd(b, cdr)
  const header = r.header()
  const height = r.u32()
  const width = r.u32()
  const n = r.u32()
  const fields: PointField[] = []
  for (let i = 0; i < n; i++) {
    const name = r.str()
    const offset = r.u32()
    const datatype = r.u8()
    fields.push({ name, offset, datatype, count: r.u32() })
  }
  const isBigendian = r.u8() !== 0
  const pointStep = r.u32()
  const rowStep = r.u32()
  const data = r.bytes()
  return { header, height, width, fields, isBigendian, pointStep, rowStep, data, isDense: r.u8() !== 0 }
}

export function writePointCloud2(m: PointCloud2, cdr: boolean): Uint8Array {
  const w = new Wr(cdr, m.data.length + 256)
  w.header(m.header)
  w.u32(m.height)
  w.u32(m.width)
  w.u32(m.fields.length)
  for (const f of m.fields) {
    w.str(f.name)
    w.u32(f.offset)
    w.u8(f.datatype)
    w.u32(f.count)
  }
  w.u8(m.isBigendian ? 1 : 0)
  w.u32(m.pointStep)
  w.u32(m.rowStep)
  w.bytes(m.data)
  w.u8(m.isDense ? 1 : 0)
  return w.done()
}

// ---------------------------------------------------------------------------------------------
// The Rust kernels (fpcore.wasm), when the core loads: same bytes as the TypeScript code below

/** Runs `run` on the core when it is available and every number in `ints` is a non-negative 32-bit integer;
 *  null means "use the TypeScript code" (also after any core failure). */
function viaCore(run: (c: NonNullable<ReturnType<typeof loadCore>>) => Uint8Array, ints: number[]): Uint8Array | null {
  if (!ints.every((v) => Number.isInteger(v) && v >= 0 && v <= 0xffffffff)) return null
  const c = loadCore()
  if (!c) return null
  try {
    return run(c)
  } catch {
    return null
  }
}

// ---------------------------------------------------------------------------------------------
// Images

interface PixelFormat {
  channels: number
  /** Bytes per channel. */
  depth: 1 | 2 | 4
  float: boolean
  signed: boolean
  /** PNG colour type when it can be stored as PNG (-1: not), and whether R and B swap. */
  png: number
  swap: boolean
}

const FORMATS: Record<string, PixelFormat> = {
  mono8: { channels: 1, depth: 1, float: false, signed: false, png: 0, swap: false },
  '8uc1': { channels: 1, depth: 1, float: false, signed: false, png: 0, swap: false },
  rgb8: { channels: 3, depth: 1, float: false, signed: false, png: 2, swap: false },
  bgr8: { channels: 3, depth: 1, float: false, signed: false, png: 2, swap: true },
  '8uc3': { channels: 3, depth: 1, float: false, signed: false, png: 2, swap: true },
  rgba8: { channels: 4, depth: 1, float: false, signed: false, png: 6, swap: false },
  bgra8: { channels: 4, depth: 1, float: false, signed: false, png: 6, swap: true },
  '8uc4': { channels: 4, depth: 1, float: false, signed: false, png: 6, swap: true },
  mono16: { channels: 1, depth: 2, float: false, signed: false, png: 0, swap: false },
  '16uc1': { channels: 1, depth: 2, float: false, signed: false, png: 0, swap: false },
  '16sc1': { channels: 1, depth: 2, float: false, signed: true, png: -1, swap: false },
  '32fc1': { channels: 1, depth: 4, float: true, signed: false, png: -1, swap: false }
}

export const pixelFormat = (encoding: string): PixelFormat | null => FORMATS[encoding.toLowerCase()] ?? null
/** True when the overview can downscale this encoding (Bayer and YUV cannot be box-filtered). */
export const canDownscale = (encoding: string): boolean => pixelFormat(encoding) !== null
/** True when the overview may store this encoding as a PNG CompressedImage: 8-bit only. 16-bit depth stays raw
 *  (downscaled), because a viewer shows a PNG as a picture and would lose the depth colour map and range. */
export const canPng = (encoding: string): boolean => (pixelFormat(encoding)?.png ?? -1) >= 0 && pixelFormat(encoding)!.depth === 1

/** Averages `f`×`f` blocks. The result is little-endian with a packed step. */
export function downscaleImage(m: Image, f: number): Image {
  const pf = pixelFormat(m.encoding)
  if (!pf || f <= 1) return m
  const ow = Math.max(1, Math.floor(m.width / f))
  const oh = Math.max(1, Math.floor(m.height / f))
  const ch = pf.channels
  const bpp = ch * pf.depth
  const fast = viaCore((c) => c.rosDownscale(m.data, m.width, m.height, m.step, f, ch, pf.float ? 4 : pf.depth === 1 ? 1 : pf.signed ? 3 : 2, !m.isBigendian), [m.width, m.height, m.step, f])
  if (fast) return { ...m, width: ow, height: oh, step: ow * bpp, isBigendian: 0, data: fast }
  const out = new Uint8Array(ow * oh * bpp)
  const src = m.data
  const sdv = new DataView(src.buffer, src.byteOffset, src.byteLength)
  const odv = new DataView(out.buffer)
  const le = !m.isBigendian
  let n = 0
  const acc = new Float64Array(ch)
  for (let y = 0; y < oh; y++)
    for (let x = 0; x < ow; x++) {
      acc.fill(0)
      let valid = 0
      n = 0
      for (let dy = 0; dy < f; dy++) {
        const row = (y * f + dy) * m.step
        for (let dx = 0; dx < f; dx++) {
          const p = row + (x * f + dx) * bpp
          if ((x * f + dx) >= m.width || (y * f + dy) >= m.height || p + bpp > src.length) continue
          n++
          valid++
          for (let c = 0; c < ch; c++) {
            if (pf.depth === 1) acc[c] += src[p + c]
            else if (pf.depth === 2) acc[c] += pf.signed ? sdv.getInt16(p + c * 2, le) : sdv.getUint16(p + c * 2, le)
            else {
              const v = sdv.getFloat32(p + c * 4, le)
              if (Number.isFinite(v)) acc[c] += v
              else if (ch === 1) valid--
            }
          }
        }
      }
      const o = (y * ow + x) * bpp
      for (let c = 0; c < ch; c++) {
        if (pf.depth === 1) out[o + c] = n ? Math.round(acc[c] / n) : 0
        else if (pf.depth === 2) {
          if (pf.signed) odv.setInt16(o + c * 2, n ? Math.round(acc[c] / n) : 0, true)
          else odv.setUint16(o + c * 2, n ? Math.round(acc[c] / n) : 0, true)
        } else odv.setFloat32(o + c * 4, valid ? acc[c] / valid : NaN, true)
      }
    }
  return { ...m, width: ow, height: oh, step: ow * bpp, isBigendian: 0, data: out }
}

function pngChunk(type: string, data: Uint8Array): Buffer {
  const b = Buffer.alloc(12 + data.length)
  b.writeUInt32BE(data.length, 0)
  b.write(type, 4, 'latin1')
  b.set(data, 8)
  b.writeUInt32BE(crc32(b.subarray(4, 8 + data.length)) >>> 0, 8 + data.length)
  return b
}

/** Encodes an image as PNG (grey 8/16-bit, RGB, RGBA; BGR orders swapped), or null when its
 *  encoding has no PNG form. Rows use the Sub filter. */
export function imageToPng(m: Image, level = 6): Buffer | null {
  const pf = pixelFormat(m.encoding)
  if (!pf || pf.png < 0) return null
  const { width: w, height: h } = m
  const ch = pf.channels
  const bpp = ch * pf.depth
  const stride = w * bpp
  const fast = viaCore((c) => c.rosPngRows(m.data, w, h, m.step, ch, pf.depth, pf.swap, m.isBigendian !== 0), [w, h, m.step])
  const raw = fast ? Buffer.from(fast.buffer, fast.byteOffset, fast.byteLength) : Buffer.alloc((stride + 1) * h)
  const src = m.data
  const row = new Uint8Array(stride)
  for (let y = 0; y < (fast ? 0 : h); y++) {
    const s = y * m.step
    if (s + stride > src.length) break
    // the row in PNG order: RGB(A), 16-bit big-endian
    if (pf.depth === 1) {
      row.set(src.subarray(s, s + stride))
      if (pf.swap) for (let x = 0; x < w; x++) {
        const p = x * ch
        const t = row[p]
        row[p] = row[p + 2]
        row[p + 2] = t
      }
    } else {
      const big = m.isBigendian !== 0
      for (let i = 0; i < stride; i += 2) {
        row[i] = big ? src[s + i] : src[s + i + 1]
        row[i + 1] = big ? src[s + i + 1] : src[s + i]
      }
    }
    const o = y * (stride + 1)
    raw[o] = 1 // Sub
    for (let i = 0; i < stride; i++) raw[o + 1 + i] = (row[i] - (i >= bpp ? row[i - bpp] : 0)) & 255
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(w, 0)
  ihdr.writeUInt32BE(h, 4)
  ihdr[8] = pf.depth * 8
  ihdr[9] = pf.png
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), pngChunk('IHDR', ihdr), pngChunk('IDAT', deflateSync(raw, { level })), pngChunk('IEND', new Uint8Array(0))])
}

// ---------------------------------------------------------------------------------------------
// Point clouds

/** Keeps every `k`-th point; the result is one unorganized row. */
export function subsampleCloud(m: PointCloud2, k: number): PointCloud2 {
  if (k <= 1) return m
  const ps = m.pointStep
  const n = m.width * m.height
  const fast = m.width > 0 ? viaCore((c) => c.rosSubsample(m.data, m.width, m.height, m.rowStep, ps, k), [m.width, m.height, m.rowStep, ps, k]) : null
  if (fast) {
    const w = fast.length / ps
    return { ...m, height: 1, width: w, rowStep: w * ps, data: fast }
  }
  const keep = Math.ceil(n / k)
  const out = new Uint8Array(keep * ps)
  let o = 0
  for (let i = 0; i < n; i += k) {
    const y = Math.floor(i / m.width)
    const x = i - y * m.width
    const p = y * m.rowStep + x * ps
    if (p + ps > m.data.length) break
    out.set(m.data.subarray(p, p + ps), o)
    o += ps
  }
  const w = o / ps
  return { ...m, height: 1, width: w, rowStep: w * ps, data: out.subarray(0, o) }
}

// ---------------------------------------------------------------------------------------------
// The schema of sensor_msgs/CompressedImage, for image topics the overview turns into PNG

const ROS1_COMPRESSED = `# This message contains a compressed image
Header header        # Header timestamp should be acquisition time of image
string format        # Specifies the format of the data
uint8[] data         # Compressed image buffer

================================================================================
MSG: std_msgs/Header
uint32 seq
time stamp
string frame_id
`

/** Type name, schema encoding, schema text and channel metadata for CompressedImage. */
export function compressedImageSchema(profile: 'ros1' | 'ros2'): { type: string; encoding: string; text: string; metadata: Record<string, string> } {
  if (profile === 'ros1') return { type: 'sensor_msgs/CompressedImage', encoding: 'ros1msg', text: ROS1_COMPRESSED, metadata: { md5sum: '8f7a12909da2c9d3332d540a0977563f' } }
  return { type: 'sensor_msgs/msg/CompressedImage', encoding: 'ros2msg', text: builtinRos2Text('sensor_msgs/msg/CompressedImage') ?? 'std_msgs/Header header\nstring format\nuint8[] data', metadata: {} }
}
