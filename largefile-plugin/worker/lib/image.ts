/** Built-in image engine. PNG is decoded row by row from a stream (inflate → unfilter → box filter),
 *  so a 15000×15000 image needs a few rows of memory, not 900 MB; BMP likewise. The output is a
 *  PNG. JPEG (for Office packages) goes through the vendored jpeg-js in memory. */
import { createReadStream } from 'node:fs'
import { open } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { Readable } from 'node:stream'
import { createInflate, crc32, deflateSync } from 'node:zlib'
import { CancelledError, tick, UserError } from './util.ts'
import { loadCore } from './wasm.ts'

export interface RasterInfo {
  width: number
  height: number
}

/** RGBA rows of a downscaled image. */
export interface Raster {
  width: number
  height: number
  /** 4 bytes per pixel. */
  data: Uint8Array
}

/** Integer box-filter factor so that both sides fit `maxSide`. */
export const factorFor = (w: number, h: number, maxSide: number): number => Math.max(1, Math.ceil(Math.max(w, h) / maxSide))

/** Accumulates full-resolution RGBA rows into a downscaled raster (box filter of `f`×`f`). */
class BoxDownscaler {
  readonly ow: number
  readonly oh: number
  private acc: Float64Array
  private cnt: Uint32Array
  readonly out: Uint8Array
  private row = 0
  constructor(readonly w: number, readonly h: number, readonly f: number, readonly bottomUp = false) {
    this.ow = Math.ceil(w / f)
    this.oh = Math.ceil(h / f)
    this.acc = new Float64Array(this.ow * 4)
    this.cnt = new Uint32Array(this.ow)
    this.out = new Uint8Array(this.ow * this.oh * 4)
  }
  /** One source row of RGBA bytes. */
  push(rgba: Uint8Array): void {
    const { f, ow, acc, cnt } = this
    for (let x = 0; x < this.w; x++) {
      const o = ((x / f) | 0) * 4
      const s = x * 4
      acc[o] += rgba[s]
      acc[o + 1] += rgba[s + 1]
      acc[o + 2] += rgba[s + 2]
      acc[o + 3] += rgba[s + 3]
      cnt[(x / f) | 0]++
    }
    this.row++
    if (this.row % f === 0 || this.row === this.h) {
      const srcRowBand = Math.floor((this.row - 1) / f)
      const oy = this.bottomUp ? this.oh - 1 - srcRowBand : srcRowBand
      for (let x = 0; x < ow; x++) {
        const c = cnt[x] || 1
        const d = (oy * ow + x) * 4
        this.out[d] = acc[x * 4] / c + 0.5
        this.out[d + 1] = acc[x * 4 + 1] / c + 0.5
        this.out[d + 2] = acc[x * 4 + 2] / c + 0.5
        this.out[d + 3] = acc[x * 4 + 3] / c + 0.5
      }
      acc.fill(0)
      cnt.fill(0)
    }
  }
  raster(): Raster {
    return { width: this.ow, height: this.oh, data: this.out }
  }
  /** True when the next row starts a band of `f` rows (nothing accumulated). */
  atBandStart(): boolean {
    return this.row % this.f === 0 && this.row < this.h
  }
  /** Rows of the band starting at the next row. */
  bandRows(): number {
    return Math.min(this.f, this.h - this.row)
  }
  /** A whole band computed elsewhere (the Rust core): `k` rows whose output row is `rgba`. */
  pushBand(k: number, rgba: Uint8Array): void {
    this.row += k
    const band = Math.floor((this.row - 1) / this.f)
    const oy = this.bottomUp ? this.oh - 1 - band : band
    if (oy >= 0 && oy < this.oh && rgba.length === this.ow * 4) this.out.set(rgba, oy * this.ow * 4)
  }
}

/** Runs a band kernel on the Rust core (fpcore.wasm) when it is loaded; null: use the TypeScript code. */
function bandViaCore(run: (c: NonNullable<ReturnType<typeof loadCore>>) => Uint8Array): Uint8Array | null {
  const c = loadCore()
  if (!c) return null
  try {
    return run(c)
  } catch {
    return null
  }
}
const coreOk = (f: number, ...ints: number[]): boolean => Number.isInteger(f) && f >= 1 && ints.every((v) => Number.isInteger(v) && v > 0 && v <= 0x7fffffff) && loadCore() !== null

// ---------------------------------------------------------------------------------------------
// PNG

interface PngHeader {
  width: number
  height: number
  depth: number
  colorType: number
  interlace: number
}

const CHANNELS: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }

/** Reads a PNG from a stream of its bytes, downscaling by `factor(w, h)` as rows arrive. */
export async function downscalePngStream(src: AsyncIterable<Buffer>, factor: (w: number, h: number) => number, signal?: AbortSignal): Promise<Raster & { source: RasterInfo }> {
  let buf: Buffer = Buffer.alloc(0)
  let pos = 8
  let sigChecked = false
  let header: PngHeader | null = null
  let palette: Buffer | null = null
  let trns: Buffer | null = null
  const inflate = createInflate()
  let scaler: BoxDownscaler | null = null
  let bpp = 0
  let stride = 0
  let prev: Buffer | null = null
  let pending: Buffer = Buffer.alloc(0)
  let rowsDone = 0
  let rgba: Uint8Array | null = null
  let ended = false
  let failed = null as Error | null

  const expand = (line: Buffer): Uint8Array => {
    const h = header!
    const out = rgba!
    const w = h.width
    const ch = CHANNELS[h.colorType]
    if (h.depth === 8 || h.depth === 16) {
      const step = h.depth / 8
      for (let x = 0; x < w; x++) {
        const s = x * ch * step
        const v = (k: number): number => line[s + k * step]
        let r: number, g: number, b: number, a = 255
        if (h.colorType === 0) r = g = b = v(0)
        else if (h.colorType === 2) (r = v(0)), (g = v(1)), (b = v(2))
        else if (h.colorType === 3) {
          const i = line[x]
          r = palette ? palette[i * 3] : i
          g = palette ? palette[i * 3 + 1] : i
          b = palette ? palette[i * 3 + 2] : i
          a = trns && i < trns.length ? trns[i] : 255
        } else if (h.colorType === 4) (r = g = b = v(0)), (a = v(1))
        else (r = v(0)), (g = v(1)), (b = v(2)), (a = v(3))
        out[x * 4] = r
        out[x * 4 + 1] = g
        out[x * 4 + 2] = b
        out[x * 4 + 3] = a
      }
    } else {
      // 1, 2 or 4 bit gray or palette
      const d = h.depth
      const max = (1 << d) - 1
      for (let x = 0; x < w; x++) {
        const bit = x * d
        const v = (line[bit >> 3] >> (8 - d - (bit & 7))) & max
        let r: number, g: number, b: number, a = 255
        if (h.colorType === 3) {
          r = palette ? palette[v * 3] : v
          g = palette ? palette[v * 3 + 1] : v
          b = palette ? palette[v * 3 + 2] : v
          a = trns && v < trns.length ? trns[v] : 255
        } else r = g = b = Math.round((v * 255) / max)
        out[x * 4] = r
        out[x * 4 + 1] = g
        out[x * 4 + 2] = b
        out[x * 4 + 3] = a
      }
    }
    return out
  }

  const unfilter = (ft: number, cur: Buffer, up: Buffer | null): void => {
    for (let i = 0; i < cur.length; i++) {
      const a = i >= bpp ? cur[i - bpp] : 0
      const b = up ? up[i] : 0
      const c = up && i >= bpp ? up[i - bpp] : 0
      switch (ft) {
        case 1: cur[i] = (cur[i] + a) & 255; break
        case 2: cur[i] = (cur[i] + b) & 255; break
        case 3: cur[i] = (cur[i] + ((a + b) >> 1)) & 255; break
        case 4: {
          const p = a + b - c
          const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c)
          cur[i] = (cur[i] + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c)) & 255
          break
        }
      }
    }
  }

  // the Rust core takes whole bands of f rows (stateless); rows before a band boundary, and a last partial
  // band of a truncated image, go through the TypeScript code
  let fast = false
  const consume = (final: boolean): void => {
    if (failed || !header) return
    let p = 0
    while (p + 1 + stride <= pending.length && rowsDone < header.height) {
      if (fast && scaler!.atBandStart()) {
        const k = scaler!.bandRows()
        const end = p + k * (1 + stride)
        if (end <= pending.length) {
          const hd = header
          const out = bandViaCore((c) => c.pngBand(prev, pending.subarray(p, end), palette, trns, hd.width, scaler!.f, hd.depth, hd.colorType, k))
          if (out) {
            scaler!.pushBand(k, out.subarray(0, scaler!.ow * 4))
            prev = Buffer.from(out.buffer, out.byteOffset + scaler!.ow * 4, stride)
            rowsDone += k
            p = end
            continue
          }
          fast = false
        } else if (!final) break // wait for the rest of the band
      }
      const ft = pending[p]
      const cur = Buffer.from(pending.subarray(p + 1, p + 1 + stride))
      unfilter(ft, cur, prev)
      scaler!.push(expand(cur))
      prev = cur
      rowsDone++
      p += 1 + stride
    }
    pending = pending.subarray(p)
  }
  inflate.on('data', (chunk: Buffer) => {
    if (failed) return
    pending = pending.length ? Buffer.concat([pending, chunk]) : chunk
    consume(false)
  })
  inflate.on('error', (e) => (failed = e))
  // a zlib error ends the stream without 'end' (a damaged last block or checksum): settle on 'close' too,
  // or the decode would wait forever
  const inflated = new Promise<void>((res) => {
    inflate.on('end', () => {
      consume(true)
      res()
    })
    inflate.on('close', () => res())
  })

  for await (const chunk of src) {
    if (signal?.aborted) throw new CancelledError()
    if (failed) throw new UserError(`PNG data is damaged: ${failed.message}`)
    // `pos` indexes `buf`; consumed bytes are dropped after each chunk
    buf = buf.length ? Buffer.concat([buf, chunk]) : chunk
    if (!header && !sigChecked && buf.length >= 8) {
      if (buf.readUInt32BE(0) !== 0x89504e47) throw new UserError('This is not a PNG file.')
      sigChecked = true
    }
    while (pos + 8 <= buf.length) {
      const len = buf.readUInt32BE(pos)
      const type = buf.toString('latin1', pos + 4, pos + 8)
      if (type === 'IDAT') {
        // stream IDAT data as it arrives, without waiting for the whole chunk
        const avail = Math.min(len, buf.length - pos - 8)
        if (avail <= 0) break
        if (!header) throw new UserError('PNG data before its header.')
        const piece = buf.subarray(pos + 8, pos + 8 + avail)
        if (!inflate.write(piece)) await new Promise((r) => inflate.once('drain', r))
        if (avail < len) {
          // rewrite the remaining length in place so the next loop continues this chunk
          const rest = Buffer.alloc(8)
          rest.writeUInt32BE(len - avail, 0)
          rest.write('IDAT', 4, 'latin1')
          buf = Buffer.concat([rest, buf.subarray(pos + 8 + avail)])
          pos = 0
          break
        }
        pos += 12 + len
        continue
      }
      if (pos + 12 + len > buf.length) break
      const data = buf.subarray(pos + 8, pos + 8 + len)
      if (type === 'IHDR') {
        header = { width: data.readUInt32BE(0), height: data.readUInt32BE(4), depth: data[8], colorType: data[9], interlace: data[12] }
        if (header.interlace) throw new UserError('Interlaced PNG cannot be streamed: use the ffmpeg engine.')
        const ch = CHANNELS[header.colorType]
        if (!ch) throw new UserError(`Unknown PNG colour type ${header.colorType}.`)
        bpp = Math.max(1, (ch * header.depth) >> 3)
        stride = Math.ceil((header.width * ch * header.depth) / 8)
        rgba = new Uint8Array(header.width * 4)
        scaler = new BoxDownscaler(header.width, header.height, factor(header.width, header.height))
        fast = [1, 2, 4, 8, 16].includes(header.depth) && coreOk(scaler.f, header.width, header.height, stride)
      } else if (type === 'PLTE') palette = Buffer.from(data)
      else if (type === 'tRNS') trns = Buffer.from(data)
      else if (type === 'IEND') ended = true
      pos += 12 + len
    }
    if (pos > 0 && pos <= buf.length) {
      buf = buf.subarray(pos)
      pos = 0
    }
    await tick()
    if (ended) break
  }
  inflate.end()
  await inflated
  if (failed) throw new UserError(`PNG data is damaged: ${(failed as Error).message}`)
  if (!header || !scaler) throw new UserError('This PNG has no header.')
  if (rowsDone < header.height) throw new UserError(`The PNG is truncated: ${rowsDone} of ${header.height} rows.`)
  return { ...scaler.raster(), source: { width: header.width, height: header.height } }
}

export async function pngInfo(path: string): Promise<RasterInfo> {
  const fh = await open(path, 'r')
  const b = Buffer.alloc(24)
  await fh.read(b, 0, 24, 0)
  await fh.close()
  if (b.readUInt32BE(0) !== 0x89504e47) throw new UserError('This is not a PNG file.')
  return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) }
}

// ---------------------------------------------------------------------------------------------
// BMP (uncompressed 8, 24, 32 bit)

export async function downscaleBmp(path: string, factor: (w: number, h: number) => number, signal?: AbortSignal): Promise<Raster & { source: RasterInfo }> {
  const fh = await open(path, 'r')
  const head = Buffer.alloc(1078)
  await fh.read(head, 0, head.length, 0)
  await fh.close()
  if (head.toString('latin1', 0, 2) !== 'BM') throw new UserError('This is not a BMP file.')
  const dataOff = head.readUInt32LE(10)
  const hdrSize = head.readUInt32LE(14)
  const w = head.readInt32LE(18)
  const hRaw = head.readInt32LE(22)
  const bits = head.readUInt16LE(28)
  const comp = head.readUInt32LE(30)
  if (![8, 24, 32].includes(bits) || (comp !== 0 && comp !== 3)) throw new UserError(`BMP with ${bits} bits and compression ${comp} is not supported by the built-in engine: use ffmpeg.`)
  const h = Math.abs(hRaw)
  const bottomUp = hRaw > 0
  const pal = bits === 8 ? head.subarray(14 + hdrSize, 14 + hdrSize + 1024) : null
  const stride = Math.ceil((w * bits) / 32) * 4
  const sc = new BoxDownscaler(w, h, factor(w, h), bottomUp)
  const row = new Uint8Array(w * 4)
  let fast = coreOk(sc.f, w, h, stride)
  const rs = createReadStream(path, { start: dataOff, end: dataOff + stride * h - 1, highWaterMark: Math.max(stride, 1 << 20) })
  let carry: Buffer = Buffer.alloc(0)
  for await (const chunk of rs as AsyncIterable<Buffer>) {
    if (signal?.aborted) {
      rs.destroy()
      throw new CancelledError()
    }
    const b = carry.length ? Buffer.concat([carry, chunk]) : chunk
    const p = bmpRows(b, false)
    carry = b.subarray(p)
    await tick()
  }
  // rows held back for a band the file did not complete
  bmpRows(carry, true)
  return { ...sc.raster(), source: { width: w, height: h } }

  /** Pushes the whole rows of `b`; answers the offset of the first byte not used. */
  function bmpRows(b: Buffer, final: boolean): number {
    let p = 0
    for (; p + stride <= b.length; p += stride) {
      if (fast && sc.atBandStart()) {
        const k = sc.bandRows()
        if (p + k * stride <= b.length) {
          const out = bandViaCore((c) => c.bmpBand(b.subarray(p, p + k * stride), pal ?? new Uint8Array(0), w, sc.f, bits, stride, k))
          if (out) {
            sc.pushBand(k, out)
            p += (k - 1) * stride
            continue
          }
          fast = false
        } else if (!final) break // wait for the rest of the band
      }
      for (let x = 0; x < w; x++) {
        if (bits === 8) {
          const i = b[p + x] * 4
          row[x * 4] = pal![i + 2]
          row[x * 4 + 1] = pal![i + 1]
          row[x * 4 + 2] = pal![i]
          row[x * 4 + 3] = 255
        } else {
          const s = p + x * (bits / 8)
          row[x * 4] = b[s + 2]
          row[x * 4 + 1] = b[s + 1]
          row[x * 4 + 2] = b[s]
          row[x * 4 + 3] = bits === 32 ? b[s + 3] || 255 : 255
        }
      }
      sc.push(row)
    }
    return p
  }
}

// ---------------------------------------------------------------------------------------------
// PNG encoder

function chunk(type: string, data: Buffer): Buffer {
  const b = Buffer.alloc(12 + data.length)
  b.writeUInt32BE(data.length, 0)
  b.write(type, 4, 'latin1')
  data.copy(b, 8)
  b.writeUInt32BE(crc32(b.subarray(4, 8 + data.length)) >>> 0, 8 + data.length)
  return b
}

/** Encodes RGBA as PNG (RGB when every pixel is opaque), Sub filter, zlib level 6. */
export function encodePng(r: Raster): Buffer {
  const { width: w, height: h, data } = r
  let opaque = true
  let raw: Buffer | null = null
  const c = coreOk(1, w, h) && data.length === w * h * 4 ? loadCore() : null
  if (c) {
    try {
      const s = c.pngSubRgba(data, w, h)
      raw = Buffer.from(s.raw.buffer, s.raw.byteOffset, s.raw.byteLength)
      opaque = s.opaque
    } catch {
      raw = null // the TypeScript code below
    }
  }
  if (!raw) {
    for (let i = 3; i < data.length; i += 4) if (data[i] !== 255) {
      opaque = false
      break
    }
    const ch = opaque ? 3 : 4
    const stride = w * ch
    raw = Buffer.alloc((stride + 1) * h)
    for (let y = 0; y < h; y++) {
      const o = y * (stride + 1)
      raw[o] = 1 // Sub
      for (let x = 0; x < w; x++) for (let c = 0; c < ch; c++) {
        const i = o + 1 + x * ch + c
        const v = data[(y * w + x) * 4 + c]
        const left = x ? data[(y * w + x - 1) * 4 + c] : 0
        raw[i] = (v - left) & 255
      }
    }
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(w, 0)
  ihdr.writeUInt32BE(h, 4)
  ihdr[8] = 8
  ihdr[9] = opaque ? 2 : 6
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 6 })), chunk('IEND', Buffer.alloc(0))])
}

// ---------------------------------------------------------------------------------------------
// in-memory helpers for Office packages

const require = createRequire(import.meta.url)
type JpegDecode = (b: Uint8Array, o: { useTArray: boolean; formatAsRGBA: boolean; maxResolutionInMP?: number; maxMemoryUsageInMB?: number }) => { width: number; height: number; data: Uint8Array }
type JpegEncode = (img: { width: number; height: number; data: Uint8Array }, quality: number) => { data: Buffer }
let jpeg: { decode: JpegDecode; encode: JpegEncode } | null = null
const jpegLib = (): { decode: JpegDecode; encode: JpegEncode } =>
  (jpeg ??= { decode: require('../../vendor/jpeg-js/decoder.cjs') as JpegDecode, encode: require('../../vendor/jpeg-js/encoder.cjs') as JpegEncode })

/** Downscales a whole image held in memory so its longer side is at most `maxSide`; null when it
 *  is already small enough or the format is not one the engine reads. */
export async function downscaleImageBytes(bytes: Buffer, kind: 'png' | 'jpeg', maxSide: number, quality = 80): Promise<{ bytes: Buffer; width: number; height: number; source: RasterInfo } | null> {
  if (kind === 'png') {
    const w = bytes.readUInt32BE(16)
    const h = bytes.readUInt32BE(20)
    if (Math.max(w, h) <= maxSide) return null
    const r = await downscalePngStream(Readable.from([bytes]), (a, b) => factorFor(a, b, maxSide))
    return { bytes: encodePng(r), width: r.width, height: r.height, source: r.source }
  }
  const lib = jpegLib()
  const img = lib.decode(bytes, { useTArray: true, formatAsRGBA: true, maxResolutionInMP: 400, maxMemoryUsageInMB: 2048 })
  if (Math.max(img.width, img.height) <= maxSide) return null
  const f = factorFor(img.width, img.height, maxSide)
  const sc = new BoxDownscaler(img.width, img.height, f)
  const row = img.width * 4
  let fast = coreOk(f, img.width, img.height)
  for (let y = 0; y < img.height; ) {
    if (fast && sc.atBandStart()) {
      const k = sc.bandRows()
      const out = bandViaCore((c) => c.rgbaBand(img.data.subarray(y * row, (y + k) * row), img.width, f, k))
      if (out) {
        sc.pushBand(k, out)
        y += k
        continue
      }
      fast = false
    }
    sc.push(img.data.subarray(y * row, (y + 1) * row))
    y++
  }
  const r = sc.raster()
  return { bytes: Buffer.from(lib.encode(r, quality).data), width: r.width, height: r.height, source: { width: img.width, height: img.height } }
}

/** Downscales a PNG or BMP file into a PNG under `budget` bytes, shrinking further when needed. */
export async function downscaleImageFile(path: string, ext: 'png' | 'bmp', maxSide: number, budget: number, signal?: AbortSignal, onStep?: (side: number) => void): Promise<{ png: Buffer; width: number; height: number; source: RasterInfo }> {
  let side = maxSide
  for (;;) {
    onStep?.(side)
    const r = ext === 'png'
      ? await downscalePngStream(createReadStream(path, { highWaterMark: 1 << 20 }) as AsyncIterable<Buffer>, (w, h) => factorFor(w, h, side), signal)
      : await downscaleBmp(path, (w, h) => factorFor(w, h, side), signal)
    const png = encodePng(r)
    if (png.length <= budget || side <= 256) return { png, width: r.width, height: r.height, source: r.source }
    side = Math.floor(side * Math.sqrt(budget / png.length) * 0.9)
  }
}
