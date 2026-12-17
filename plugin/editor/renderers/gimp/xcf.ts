/** GIMP's native XCF format (devel-docs/xcf.txt in the GIMP sources): every version, 0 ("file") to the
 *  current ones; 32-bit pointers up to v10 and 64-bit from v11; image properties, layers (with masks,
 *  group items and their item paths), channels, parasites; tiles stored raw, RLE or zlib; precisions 8,
 *  16, 32-bit integer, half, float and double, linear or perceptual, all converted to 8-bit sRGB. */
import { inflateSync } from '../../../vendor/zip.js'

export class XcfError extends Error {
  constructor(
    readonly code: string,
    message: string
  ) {
    super(message)
    this.name = 'XcfError'
  }
}

/** Largest canvas accepted (megapixels); the compositor holds a few RGBA buffers of this size. */
export const MAX_MEGAPIXELS = 250
/** Bytes all decoded layers may take together (8-bit RGBA). */
export const MAX_LAYER_BYTES = 1.5 * 1024 ** 3

export const BASE_TYPES = ['RGB', 'Grayscale', 'Indexed'] as const
const LAYER_COMPONENTS = [3, 4, 1, 2, 1, 2]

export interface Precision {
  /** GimpPrecision value (100 u8 linear, 150 u8 non-linear, 175 u8 perceptual, … 750 double). */
  code: number
  bits: 8 | 16 | 32 | 64
  kind: 'int' | 'half' | 'float' | 'double'
  linear: boolean
}

export interface XcfChannel {
  name: string
  width: number
  height: number
  opacity: number
  visible: boolean
  color: [number, number, number] | null
  selection: boolean
  hptr: number
}

export interface XcfLayer {
  name: string
  width: number
  height: number
  /** 0 RGB, 1 RGBA, 2 Gray, 3 GrayA, 4 Indexed, 5 IndexedA */
  type: number
  x: number
  y: number
  opacity: number
  visible: boolean
  mode: number
  /** GimpLayerCompositeMode: 0 auto, 1 union, 2 clip to backdrop, 3 clip to layer, 4 intersection */
  compositeMode: number
  isGroup: boolean
  expanded: boolean
  itemPath: number[] | null
  text: boolean
  floating: boolean
  mask: XcfChannel | null
  applyMask: boolean
  hptr: number
  parasites: Map<string, Uint8Array>
}

export interface XcfImage {
  version: number
  width: number
  height: number
  baseType: number
  precision: Precision
  compression: number
  colormap: Uint8Array | null
  resolution: [number, number] | null
  unit: number | null
  guides: number
  samplePoints: number
  parasites: Map<string, Uint8Array>
  /** File order: the top layer first; group children follow their group. */
  layers: XcfLayer[]
  channels: XcfChannel[]
  paths: number
  /** The raw file, for decoding pixels on demand. */
  data: Uint8Array
}

// property types
const P = {
  END: 0,
  COLORMAP: 1,
  FLOATING_SELECTION: 5,
  OPACITY: 6,
  MODE: 7,
  VISIBLE: 8,
  APPLY_MASK: 11,
  OFFSETS: 15,
  COLOR: 16,
  COMPRESSION: 17,
  GUIDES: 18,
  RESOLUTION: 19,
  PARASITES: 21,
  UNIT: 22,
  PATHS: 23,
  VECTORS: 25,
  TEXT_LAYER_FLAGS: 26,
  OLD_SAMPLE_POINTS: 27,
  GROUP_ITEM: 29,
  ITEM_PATH: 30,
  GROUP_ITEM_FLAGS: 31,
  FLOAT_OPACITY: 33,
  COMPOSITE_MODE: 35,
  FLOAT_COLOR: 38,
  SAMPLE_POINTS: 39,
  SELECTION: 4
}

class Reader {
  pos: number
  readonly dv: DataView
  constructor(
    readonly b: Uint8Array,
    pos = 0,
    readonly wide = false
  ) {
    this.pos = pos
    this.dv = new DataView(b.buffer, b.byteOffset, b.byteLength)
  }
  need(n: number): void {
    if (n < 0 || this.pos + n > this.b.length) throw new XcfError('xcf-truncated', 'the file ends early (truncated or damaged)')
  }
  u8(): number {
    this.need(1)
    return this.b[this.pos++]
  }
  u32(): number {
    this.need(4)
    const v = this.dv.getUint32(this.pos)
    this.pos += 4
    return v
  }
  i32(): number {
    this.need(4)
    const v = this.dv.getInt32(this.pos)
    this.pos += 4
    return v
  }
  f32(): number {
    this.need(4)
    const v = this.dv.getFloat32(this.pos)
    this.pos += 4
    return v
  }
  ptr(): number {
    if (!this.wide) return this.u32()
    const hi = this.u32()
    const lo = this.u32()
    return hi * 2 ** 32 + lo
  }
  bytes(n: number): Uint8Array {
    this.need(n)
    const v = this.b.subarray(this.pos, this.pos + n)
    this.pos += n
    return v
  }
  /** XCF string: uint32 length including the NUL, then UTF-8 bytes. */
  str(): string {
    const n = this.u32()
    if (n === 0) return ''
    if (n > 1 << 20) throw new XcfError('xcf-string', 'damaged file (string too long)')
    const s = this.bytes(n)
    return new TextDecoder().decode(s[n - 1] === 0 ? s.subarray(0, n - 1) : s)
  }
  at(pos: number): Reader {
    if (pos <= 0 || pos >= this.b.length) throw new XcfError('xcf-pointer', 'damaged file (pointer outside the file)')
    return new Reader(this.b, pos, this.wide)
  }
}

export function isXcf(b: Uint8Array): boolean {
  return b.length >= 14 && new TextDecoder('latin1').decode(b.subarray(0, 9)) === 'gimp xcf '
}

export function precisionOf(version: number, p: number | null): Precision {
  const make = (code: number): Precision => {
    const comp = Math.floor(code / 100)
    const lin = code % 100 === 0
    switch (comp) {
      case 1:
        return { code, bits: 8, kind: 'int', linear: lin }
      case 2:
        return { code, bits: 16, kind: 'int', linear: lin }
      case 3:
        return { code, bits: 32, kind: 'int', linear: lin }
      case 5:
        return { code, bits: 16, kind: 'half', linear: lin }
      case 6:
        return { code, bits: 32, kind: 'float', linear: lin }
      case 7:
        return { code, bits: 64, kind: 'double', linear: lin }
    }
    throw new XcfError('xcf-precision', `unknown precision ${code}`)
  }
  if (p === null || version < 4) return make(150)
  if (version === 4) {
    const v4 = [150, 250, 300, 500, 600][p]
    if (v4 === undefined) throw new XcfError('xcf-precision', `unknown precision ${p}`)
    return make(v4)
  }
  if (version <= 6) {
    // XCF 5–6 numbered half 400/450 and float 500/550
    const map: Record<number, number> = { 100: 100, 150: 150, 200: 200, 250: 250, 300: 300, 350: 350, 400: 500, 450: 550, 500: 600, 550: 650 }
    if (!(p in map)) throw new XcfError('xcf-precision', `unknown precision ${p}`)
    return make(map[p])
  }
  if (![0, 50, 75].includes(p % 100)) throw new XcfError('xcf-precision', `unknown precision ${p}`)
  return make(p)
}

export function precisionLabel(p: Precision, tr: (ko: string, en: string) => string): string {
  const kind = p.kind === 'int' ? tr(`${p.bits}비트 정수`, `${p.bits}-bit integer`) : p.kind === 'half' ? tr('16비트 부동소수(half)', '16-bit floating point (half)') : tr(`${p.bits}비트 부동소수`, `${p.bits}-bit floating point`)
  const curve = p.linear ? tr('선형', 'linear') : p.code % 100 === 75 ? tr('지각(perceptual)', 'perceptual') : tr('비선형(감마)', 'non-linear (gamma)')
  return `${kind}, ${curve}`
}

interface Prop {
  type: number
  r: Reader
  size: number
}

function* props(r: Reader): Generator<Prop> {
  for (let guard = 0; guard < 100000; guard++) {
    const type = r.u32()
    const size = r.u32()
    if (type === P.END) return
    r.need(size)
    const sub = new Reader(r.b.subarray(0, r.pos + size), r.pos, r.wide)
    yield { type, r: sub, size }
    r.pos += size
  }
  throw new XcfError('xcf-props', 'damaged file (property list does not end)')
}

function parasites(p: Prop, into: Map<string, Uint8Array>): void {
  const r = p.r
  const end = r.pos + p.size
  while (r.pos < end) {
    const name = r.str()
    r.u32() // flags
    const n = r.u32()
    into.set(name, r.bytes(n))
  }
}

export function parseXcf(b: Uint8Array): XcfImage {
  if (!isXcf(b)) throw new XcfError('xcf-magic', 'not an XCF file (no "gimp xcf" signature)')
  const tag = new TextDecoder('latin1').decode(b.subarray(9, 13))
  let version: number
  if (tag === 'file') version = 0
  else if (/^v\d{3}$/.test(tag)) version = Number(tag.slice(1))
  else throw new XcfError('xcf-version', `unknown XCF version "${tag}"`)
  if (b[13] !== 0) throw new XcfError('xcf-magic', 'damaged XCF header')
  const r = new Reader(b, 14, version >= 11)
  const width = r.u32()
  const height = r.u32()
  const baseType = r.u32()
  if (baseType > 2) throw new XcfError('xcf-base', `unknown image type ${baseType}`)
  if (width === 0 || height === 0 || width > 524288 || height > 524288) throw new XcfError('xcf-size', `invalid image size ${width} × ${height}`)
  const precision = precisionOf(version, version >= 4 ? r.u32() : null)

  const image: XcfImage = {
    version,
    width,
    height,
    baseType,
    precision,
    compression: 0,
    colormap: null,
    resolution: null,
    unit: null,
    guides: 0,
    samplePoints: 0,
    parasites: new Map(),
    layers: [],
    channels: [],
    paths: 0,
    data: b
  }
  for (const p of props(r)) {
    switch (p.type) {
      case P.COLORMAP: {
        const n = p.r.u32()
        if (n > 256) throw new XcfError('xcf-colormap', 'damaged colour map')
        // XCF 0 wrote a broken colour map: GIMP reads it as grey
        image.colormap = version === 0 ? greyMap(n) : p.r.bytes(n * 3).slice()
        break
      }
      case P.COMPRESSION:
        image.compression = p.r.u8()
        break
      case P.RESOLUTION:
        image.resolution = [p.r.f32(), p.r.f32()]
        break
      case P.UNIT:
        image.unit = p.r.u32()
        break
      case P.GUIDES:
        image.guides = Math.floor(p.size / 5)
        break
      case P.SAMPLE_POINTS:
      case P.OLD_SAMPLE_POINTS:
        image.samplePoints = p.type === P.OLD_SAMPLE_POINTS ? Math.floor(p.size / 8) : Math.floor(p.size / 12)
        break
      case P.PARASITES:
        parasites(p, image.parasites)
        break
      case P.PATHS:
        p.r.u32()
        image.paths += p.r.u32()
        break
      case P.VECTORS:
        p.r.u32()
        p.r.u32()
        image.paths += p.r.u32()
        break
    }
  }
  if (image.compression > 2) throw new XcfError('xcf-compression', image.compression === 3 ? 'fractal compression is not supported (GIMP never wrote it)' : `unknown compression ${image.compression}`)

  const layerPtrs = pointerList(r)
  const channelPtrs = pointerList(r)
  // XCF 18+ (GIMP 3) stores paths as items after the channels
  if (version >= 18) {
    try {
      const pathPtrs = pointerList(r)
      if (pathPtrs.every((x) => x < b.length)) image.paths += pathPtrs.length
    } catch {
      // a file that ends here simply has no path list
    }
  }

  for (const lp of layerPtrs) image.layers.push(readLayer(r.at(lp), version))
  for (const cp of channelPtrs) image.channels.push(readChannel(r.at(cp)))
  return image
}

function greyMap(n: number): Uint8Array {
  const m = new Uint8Array(n * 3)
  for (let i = 0; i < n; i++) m.fill(Math.round((i * 255) / Math.max(1, n - 1)), i * 3, i * 3 + 3)
  return m
}

function pointerList(r: Reader): number[] {
  const out: number[] = []
  for (;;) {
    const p = r.ptr()
    if (p === 0) return out
    if (p >= r.b.length) throw new XcfError('xcf-pointer', 'damaged file (pointer outside the file)')
    out.push(p)
    if (out.length > 100000) throw new XcfError('xcf-pointer', 'damaged file (too many items)')
  }
}

function readLayer(r: Reader, version: number): XcfLayer {
  const width = r.u32()
  const height = r.u32()
  const type = r.u32()
  if (type > 5) throw new XcfError('xcf-layer-type', `unknown layer type ${type}`)
  const name = r.str()
  const layer: XcfLayer = {
    name,
    width,
    height,
    type,
    x: 0,
    y: 0,
    opacity: 1,
    visible: true,
    mode: 0,
    compositeMode: 0,
    isGroup: false,
    expanded: true,
    itemPath: null,
    text: false,
    floating: false,
    mask: null,
    applyMask: true,
    hptr: 0,
    parasites: new Map()
  }
  let floatOpacity = false
  for (const p of props(r)) {
    switch (p.type) {
      case P.OPACITY:
        if (!floatOpacity) layer.opacity = Math.min(255, p.r.u32()) / 255
        break
      case P.FLOAT_OPACITY:
        layer.opacity = clamp01(p.r.f32())
        floatOpacity = true
        break
      case P.MODE:
        layer.mode = p.r.u32()
        break
      case P.VISIBLE:
        layer.visible = p.r.u32() !== 0
        break
      case P.APPLY_MASK:
        layer.applyMask = p.r.u32() !== 0
        break
      case P.OFFSETS:
        layer.x = p.r.i32()
        layer.y = p.r.i32()
        break
      case P.FLOATING_SELECTION:
        layer.floating = true
        break
      case P.TEXT_LAYER_FLAGS:
        layer.text = true
        break
      case P.GROUP_ITEM:
        layer.isGroup = true
        break
      case P.GROUP_ITEM_FLAGS:
        layer.expanded = (p.r.u32() & 1) !== 0
        break
      case P.ITEM_PATH: {
        const path: number[] = []
        for (let i = 0; i < p.size / 4; i++) path.push(p.r.u32())
        layer.itemPath = path
        break
      }
      case P.COMPOSITE_MODE:
        layer.compositeMode = Math.abs(p.r.i32())
        break
      case P.PARASITES:
        parasites(p, layer.parasites)
        break
    }
  }
  if (layer.parasites.has('gimp-text-layer')) layer.text = true
  layer.hptr = r.ptr()
  const mptr = r.ptr()
  if (mptr) layer.mask = readChannel(r.at(mptr))
  void version
  return layer
}

function readChannel(r: Reader): XcfChannel {
  const ch: XcfChannel = { name: '', width: r.u32(), height: r.u32(), opacity: 1, visible: true, color: null, selection: false, hptr: 0 }
  ch.name = r.str()
  for (const p of props(r)) {
    switch (p.type) {
      case P.OPACITY:
        ch.opacity = Math.min(255, p.r.u32()) / 255
        break
      case P.FLOAT_OPACITY:
        ch.opacity = clamp01(p.r.f32())
        break
      case P.VISIBLE:
        ch.visible = p.r.u32() !== 0
        break
      case P.COLOR:
        ch.color = [p.r.u8(), p.r.u8(), p.r.u8()]
        break
      case P.SELECTION:
        ch.selection = true
        break
    }
  }
  ch.hptr = r.ptr()
  return ch
}

const clamp01 = (v: number) => (v > 0 ? (v < 1 ? v : 1) : 0)

// ---------------------------------------------------------------------------------------------
// Pixels

/** Linear light → sRGB-encoded 0..1. */
export function linearToSrgb(v: number): number {
  if (!(v > 0)) return 0
  if (v >= 1) return 1
  return v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055
}

function halfToFloat(h: number): number {
  const s = h & 0x8000 ? -1 : 1
  const e = (h >>> 10) & 0x1f
  const f = h & 0x3ff
  if (e === 0) return s * f * 2 ** -24
  if (e === 31) return f ? NaN : s * Infinity
  return s * (1 + f / 1024) * 2 ** (e - 15)
}

/** Reads one component (big-endian) as a number where 1 is full scale. */
type CompReader = (dv: DataView, off: number) => number
function compReader(p: Precision): { size: number; read: CompReader } {
  switch (p.kind) {
    case 'int':
      if (p.bits === 8) return { size: 1, read: (dv, o) => dv.getUint8(o) / 255 }
      if (p.bits === 16) return { size: 2, read: (dv, o) => dv.getUint16(o) / 65535 }
      return { size: 4, read: (dv, o) => dv.getUint32(o) / 4294967295 }
    case 'half':
      return { size: 2, read: (dv, o) => halfToFloat(dv.getUint16(o)) }
    case 'float':
      return { size: 4, read: (dv, o) => dv.getFloat32(o) }
    case 'double':
      return { size: 8, read: (dv, o) => dv.getFloat64(o) }
  }
}

interface Level {
  width: number
  height: number
  bpp: number
  tiles: number[]
}

function readLevel(image: XcfImage, hptr: number, expectW: number, expectH: number): Level {
  const r = new Reader(image.data, 0, image.version >= 11).at(hptr)
  const width = r.u32()
  const height = r.u32()
  const bpp = r.u32()
  if (width !== expectW || height !== expectH) throw new XcfError('xcf-hierarchy', 'damaged file (pixel data size does not match its layer)')
  if (bpp < 1 || bpp > 32) throw new XcfError('xcf-bpp', `damaged file (${bpp} bytes per pixel)`)
  const lr = r.at(r.ptr())
  const lw = lr.u32()
  const lh = lr.u32()
  if (lw !== width || lh !== height) throw new XcfError('xcf-level', 'damaged file (level size)')
  const n = Math.ceil(width / 64) * Math.ceil(height / 64)
  const tiles: number[] = []
  for (let i = 0; i < n; i++) {
    const t = lr.ptr()
    if (t === 0 || t >= image.data.length) throw new XcfError('xcf-tiles', 'damaged file (missing tiles)')
    tiles.push(t)
  }
  return { width, height, bpp, tiles }
}

/** Decodes one tile's bytes (interleaved, components big-endian) into `out`. */
export function decodeTile(data: Uint8Array, start: number, end: number, compression: number, tw: number, th: number, bpp: number, out: Uint8Array): void {
  const n = tw * th
  const size = n * bpp
  if (compression === 0) {
    if (start + size > data.length) throw new XcfError('xcf-truncated', 'the file ends early (truncated or damaged)')
    out.set(data.subarray(start, start + size))
    return
  }
  if (compression === 2) {
    let got: Uint8Array
    try {
      // zlib: 2-byte header, raw deflate, Adler-32
      got = inflateSync(data.subarray(start + 2, Math.max(start + 2, end)), { out: new Uint8Array(size) })
    } catch {
      throw new XcfError('xcf-zlib', 'damaged file (zlib tile data)')
    }
    if (got.length < size) throw new XcfError('xcf-zlib', 'damaged file (short zlib tile)')
    out.set(got.subarray(0, size))
    return
  }
  // RLE: each byte of the pixel as its own stream
  let p = start
  const lim = data.length
  for (let c = 0; c < bpp; c++) {
    let i = 0
    while (i < n) {
      if (p >= lim) throw new XcfError('xcf-rle', 'damaged file (RLE tile data)')
      const op = data[p++]
      if (op >= 128) {
        // literal run
        let count: number
        if (op === 128) {
          if (p + 2 > lim) throw new XcfError('xcf-rle', 'damaged file (RLE tile data)')
          count = (data[p] << 8) | data[p + 1]
          p += 2
        } else count = 256 - op
        if (i + count > n || p + count > lim) throw new XcfError('xcf-rle', 'damaged file (RLE tile data)')
        for (let k = 0; k < count; k++) out[(i + k) * bpp + c] = data[p + k]
        p += count
        i += count
      } else {
        let count: number
        if (op === 127) {
          if (p + 2 > lim) throw new XcfError('xcf-rle', 'damaged file (RLE tile data)')
          count = (data[p] << 8) | data[p + 1]
          p += 2
        } else count = op + 1
        if (i + count > n || p >= lim) throw new XcfError('xcf-rle', 'damaged file (RLE tile data)')
        const v = data[p++]
        for (let k = 0; k < count; k++) out[(i + k) * bpp + c] = v
        i += count
      }
    }
  }
}

/** Iterates the tiles of a pixel hierarchy, calling `put` with each decoded tile. */
function forTiles(image: XcfImage, hptr: number, w: number, h: number, put: (tile: Uint8Array, dv: DataView, tx: number, ty: number, tw: number, th: number, bpp: number) => void): void {
  const level = readLevel(image, hptr, w, h)
  const cols = Math.ceil(w / 64)
  const buf = new Uint8Array(64 * 64 * level.bpp)
  const dv = new DataView(buf.buffer)
  const sorted = [...level.tiles].sort((a, b) => a - b)
  const nextOf = (t: number) => {
    // the next stored block after this tile bounds its compressed data
    let lo = 0
    let hi = sorted.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (sorted[mid] <= t) lo = mid + 1
      else hi = mid
    }
    return lo < sorted.length ? sorted[lo] : image.data.length
  }
  level.tiles.forEach((t, i) => {
    const tx = (i % cols) * 64
    const ty = Math.floor(i / cols) * 64
    const tw = Math.min(64, w - tx)
    const th = Math.min(64, h - ty)
    decodeTile(image.data, t, image.compression === 2 ? Math.min(nextOf(t), image.data.length) : image.data.length, image.compression, tw, th, level.bpp, buf)
    put(buf, dv, tx, ty, tw, th, level.bpp)
  })
}

const SRGB8 = (() => {
  // linear 8-bit → sRGB 8-bit
  const t = new Uint8Array(256)
  for (let i = 0; i < 256; i++) t[i] = Math.round(linearToSrgb(i / 255) * 255)
  return t
})()

/** A layer's pixels as straight-alpha 8-bit sRGB RGBA, width × height. */
export function layerPixels(image: XcfImage, layer: { width: number; height: number; type: number; hptr: number }): Uint8ClampedArray {
  const { width: w, height: h, type } = layer
  const out = new Uint8ClampedArray(w * h * 4)
  if (!w || !h) return out
  const ncomp = LAYER_COMPONENTS[type]
  const indexed = type >= 4
  const map = image.colormap ?? greyMap(256)
  const hasAlpha = type % 2 === 1
  const gray = type === 2 || type === 3
  const p = image.precision
  const fast8 = p.bits === 8 && p.kind === 'int'
  const comp = compReader(p)
  forTiles(image, layer.hptr, w, h, (tile, dv, tx, ty, tw, th, bpp) => {
    // components are as wide as the precision; indexed data stays 8-bit
    const csize = indexed ? Math.max(1, Math.floor(bpp / ncomp)) : bpp / ncomp
    if (!Number.isInteger(csize) || (!indexed && csize !== comp.size && !fast8)) throw new XcfError('xcf-bpp', 'damaged file (bytes per pixel do not match the precision)')
    for (let y = 0; y < th; y++) {
      let o = ((ty + y) * w + tx) * 4
      let s = y * tw * bpp
      for (let x = 0; x < tw; x++, o += 4, s += bpp) {
        if (indexed) {
          const idx = tile[s] * 3
          out[o] = map[idx] ?? 0
          out[o + 1] = map[idx + 1] ?? 0
          out[o + 2] = map[idx + 2] ?? 0
          out[o + 3] = hasAlpha ? tile[s + csize] : 255
          continue
        }
        if (fast8 && csize === 1) {
          if (gray) {
            const v = p.linear ? SRGB8[tile[s]] : tile[s]
            out[o] = out[o + 1] = out[o + 2] = v
            out[o + 3] = hasAlpha ? tile[s + 1] : 255
          } else {
            out[o] = p.linear ? SRGB8[tile[s]] : tile[s]
            out[o + 1] = p.linear ? SRGB8[tile[s + 1]] : tile[s + 1]
            out[o + 2] = p.linear ? SRGB8[tile[s + 2]] : tile[s + 2]
            out[o + 3] = hasAlpha ? tile[s + 3] : 255
          }
          continue
        }
        const enc = (v: number) => Math.round((p.linear ? linearToSrgb(v) : v > 0 ? (v < 1 ? v : 1) : 0) * 255)
        if (gray) {
          const v = enc(comp.read(dv, s))
          out[o] = out[o + 1] = out[o + 2] = v
          out[o + 3] = hasAlpha ? Math.round(clamp01(comp.read(dv, s + csize)) * 255) : 255
        } else {
          out[o] = enc(comp.read(dv, s))
          out[o + 1] = enc(comp.read(dv, s + csize))
          out[o + 2] = enc(comp.read(dv, s + 2 * csize))
          out[o + 3] = hasAlpha ? Math.round(clamp01(comp.read(dv, s + 3 * csize)) * 255) : 255
        }
      }
    }
  })
  return out
}

/** A channel's (or layer mask's) values as 8-bit, width × height. Channels are linear coverage. */
export function channelPixels(image: XcfImage, ch: XcfChannel): Uint8Array {
  const { width: w, height: h } = ch
  const out = new Uint8Array(w * h)
  if (!w || !h) return out
  const comp = compReader(image.precision)
  forTiles(image, ch.hptr, w, h, (tile, dv, tx, ty, tw, th, bpp) => {
    for (let y = 0; y < th; y++) {
      let o = (ty + y) * w + tx
      let s = y * tw * bpp
      for (let x = 0; x < tw; x++, o++, s += bpp) {
        if (bpp === 1) out[o] = tile[s]
        else {
          const v = bpp === comp.size ? comp.read(dv, s) : tile[s] / 255
          // a mask in a non-linear image is stored non-linear too: use it as coverage directly
          out[o] = Math.round(clamp01(v) * 255)
        }
      }
    }
  })
  return out
}

/** The layer list as a tree (item paths for XCF 3+, else flat). Children keep the file order (top first). */
export interface LayerTreeNode {
  layer: XcfLayer
  index: number
  children: LayerTreeNode[]
}

export function layerTree(layers: XcfLayer[]): LayerTreeNode[] {
  const roots: LayerTreeNode[] = []
  const nodes = layers.map((layer, index) => ({ layer, index, children: [] as LayerTreeNode[] }))
  // file order is depth-first (a group, then its children); item paths place each one
  for (const n of nodes) {
    if (n.layer.floating) continue
    const path = n.layer.itemPath
    if (path && path.length > 1) {
      let list = roots
      for (const i of path.slice(0, -1)) {
        const parent: LayerTreeNode | undefined = list[i]
        if (!parent) {
          list = roots
          break
        }
        list = parent.children
      }
      list.push(n)
    } else roots.push(n)
  }
  return roots
}

/** ICC profile description (v2 'desc' or v4 'mluc'), when it can be read. */
export function iccDescription(icc: Uint8Array): string | null {
  if (icc.length < 132) return null
  const dv = new DataView(icc.buffer, icc.byteOffset, icc.byteLength)
  const n = dv.getUint32(128)
  for (let i = 0; i < n && 132 + i * 12 + 12 <= icc.length; i++) {
    const at = 132 + i * 12
    const sig = String.fromCharCode(...icc.subarray(at, at + 4))
    if (sig !== 'desc') continue
    const off = dv.getUint32(at + 4)
    const size = dv.getUint32(at + 8)
    if (off + size > icc.length || size < 12) return null
    const type = String.fromCharCode(...icc.subarray(off, off + 4))
    if (type === 'desc') {
      const len = dv.getUint32(off + 8)
      return new TextDecoder('latin1').decode(icc.subarray(off + 12, off + 12 + Math.max(0, len - 1))).trim() || null
    }
    if (type === 'mluc') {
      const count = dv.getUint32(off + 8)
      if (count < 1) return null
      const len = dv.getUint32(off + 20)
      const so = dv.getUint32(off + 24)
      const s = icc.subarray(off + so, off + so + len)
      let str = ''
      for (let k = 0; k + 1 < s.length; k += 2) str += String.fromCharCode((s[k] << 8) | s[k + 1])
      return str.trim() || null
    }
  }
  return null
}
