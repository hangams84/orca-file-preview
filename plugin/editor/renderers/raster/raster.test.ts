import { assert, test } from 'orca/testing'
import { decodeBlock, decodeBlockHdr, decodeSurface, halfToFloat, type BcFormat } from './bc.ts'
import { BC_VECTORS } from './bc-vectors.ts'
import { DdsError, decodeDdsSurface, parseDds, reconstructZ } from './dds.ts'
import { colourTransform, develop, locateImages, readRawSamples, type RawSamples } from './dng.js'
import { auxKind, colourOf, gridSize, parseHeif, standaloneItem } from './heif.ts'
import { decodeLjpeg } from './ljpeg.js'
import { channelView, linearToSrgb8, orient, toneMap } from './pixels.ts'
import { num, nums, readTiff, text, unpackBits, type Ifd } from './tiff.js'

const hex = (s: string) => new Uint8Array(s.match(/../g)!.map((x) => parseInt(x, 16)))

// ---------------------------------------------------------------------------------------------
// BCn

test('BC1-BC5 and BC7 blocks decode exactly as the reference decoder (Pillow)', () => {
  const out = new Uint8Array(64)
  const counts: Record<string, number> = {}
  for (const v of BC_VECTORS) {
    if (v.format === 'bc6h') continue
    const fmt = v.format as BcFormat
    decodeBlock(fmt, hex(v.block), 0, out)
    const want = hex(v.pixels)
    let got: number[]
    if (fmt === 'bc4') got = Array.from({ length: 16 }, (_, i) => out[i * 4])
    else if (fmt === 'bc5') got = Array.from({ length: 32 }, (_, i) => out[(i >> 1) * 4 + (i & 1)])
    else got = Array.from(out)
    assert.deepEqual(got, Array.from(want), `${fmt} block ${v.block}`)
    counts[fmt] = (counts[fmt] ?? 0) + 1
  }
  assert.ok(counts.bc7 >= 24 && counts.bc1 >= 10, JSON.stringify(counts))
})

test('BC7 covers all eight modes in the vectors', () => {
  const modes = new Set(BC_VECTORS.filter((v) => v.format === 'bc7').map((v) => Math.log2(hex(v.block)[0] & -hex(v.block)[0])))
  assert.equal(modes.size, 8)
})

test('BC6H (unsigned) blocks match the reference after clamping to 8 bits', () => {
  const out = new Float32Array(64)
  let n = 0
  for (const v of BC_VECTORS) {
    if (v.format !== 'bc6h') continue
    decodeBlockHdr(false, hex(v.block), 0, out)
    const want = hex(v.pixels)
    for (let i = 0; i < 16; i++) {
      for (let c = 0; c < 3; c++) {
        const f = out[i * 4 + c]
        const got = f < 0 ? 0 : f > 1 ? 255 : Math.trunc(f * 255)
        assert.ok(Math.abs(got - want[i * 3 + c]) <= 1, `bc6h ${v.block} pixel ${i} channel ${c}: ${got} vs ${want[i * 3 + c]}`)
      }
      assert.equal(out[i * 4 + 3], 1)
    }
    n++
  }
  assert.ok(n >= 28)
})

test('BC4 signed: endpoints at ±127 map to 255 and 0', () => {
  // a0 = 127, a1 = -127; pixel 0 uses index 0, pixel 1 index 1, rest 0
  const block = new Uint8Array([0x7f, 0x81, 0b00001000, 0, 0, 0, 0, 0])
  const out = new Uint8Array(64)
  decodeBlock('bc4s', block, 0, out)
  assert.equal(out[0], 255)
  assert.equal(out[4], 0)
  assert.equal(out[8], 255)
})

test('BC1 surface decode clips partial blocks and reports a truncated file', () => {
  // 6×5 needs 2×2 blocks; give only three
  const blk = new Uint8Array([0x00, 0xf8, 0x00, 0x00, 0, 0, 0, 0]) // c0 = red, all index 0
  const data = new Uint8Array(24)
  for (let i = 0; i < 3; i++) data.set(blk, i * 8)
  const { data: px, missing } = decodeSurface('bc1', data, 0, 6, 5)
  assert.equal(missing, 1)
  assert.equal(px.length, 6 * 5 * 4)
  assert.deepEqual(Array.from(px.slice(0, 4)), [255, 0, 0, 255])
  // the missing block (bottom right) stays transparent
  assert.equal(px[(4 * 6 + 5) * 4 + 3], 0)
})

test('half floats', () => {
  assert.equal(halfToFloat(0x3c00), 1)
  assert.equal(halfToFloat(0xc000), -2)
  assert.equal(halfToFloat(0x7bff), 65504)
  assert.equal(halfToFloat(0x0001), 5.960464477539063e-8)
  assert.equal(halfToFloat(0x7c00), Infinity)
})

// ---------------------------------------------------------------------------------------------
// DDS

function ddsHeader(o: { w: number; h: number; mips?: number; fourcc?: string; dxgi?: number; caps2?: number; array?: number; cube?: boolean; bits?: number; masks?: number[]; pfFlags?: number }): Uint8Array {
  const n = o.dxgi != null ? 148 : 128
  const b = new Uint8Array(n)
  const dv = new DataView(b.buffer)
  b.set([0x44, 0x44, 0x53, 0x20])
  dv.setUint32(4, 124, true)
  dv.setUint32(8, 0x1007, true)
  dv.setUint32(12, o.h, true)
  dv.setUint32(16, o.w, true)
  dv.setUint32(28, o.mips ?? 1, true)
  dv.setUint32(76, 32, true)
  const cc = o.dxgi != null ? 'DX10' : o.fourcc
  if (cc) {
    dv.setUint32(80, 4, true)
    for (let i = 0; i < 4; i++) b[84 + i] = cc.charCodeAt(i)
  } else {
    dv.setUint32(80, o.pfFlags ?? 0x41, true)
    dv.setUint32(88, o.bits ?? 32, true)
    o.masks?.forEach((m, i) => dv.setUint32(92 + i * 4, m, true))
  }
  dv.setUint32(108, 0x1000, true)
  dv.setUint32(112, o.caps2 ?? 0, true)
  if (o.dxgi != null) {
    dv.setUint32(128, o.dxgi, true)
    dv.setUint32(132, 3, true)
    dv.setUint32(136, o.cube ? 4 : 0, true)
    dv.setUint32(140, o.array ?? 1, true)
  }
  return b
}
const join = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0))
  let o = 0
  for (const p of parts) out.set(p, o), (o += p.length)
  return out
}

test('DDS: DX10 RGBA8 texture array with mips lays out every surface', () => {
  const head = ddsHeader({ w: 4, h: 2, mips: 3, dxgi: 28, array: 2 })
  // per element: 4×2 + 2×1 + 1×1 pixels × 4 bytes = 44 bytes
  const body = new Uint8Array(88).map((_, i) => i)
  const info = parseDds(join(head, body))
  assert.equal(info.format.name, 'R8G8B8A8_UNORM')
  assert.equal(info.mips, 3)
  assert.equal(info.arraySize, 2)
  assert.equal(info.surfaces.length, 6)
  assert.deepEqual(info.surfaces.map((s) => [s.layer, s.mip, s.width, s.height, s.offset - 148]), [
    [0, 0, 4, 2, 0],
    [0, 1, 2, 1, 32],
    [0, 2, 1, 1, 40],
    [1, 0, 4, 2, 44],
    [1, 1, 2, 1, 76],
    [1, 2, 1, 1, 84]
  ])
  const s = decodeDdsSurface(join(head, body), info, info.surfaces[4])
  assert.deepEqual(Array.from(s.data), [76, 77, 78, 79, 80, 81, 82, 83])
  assert.equal(info.expectedBytes, 148 + 88)
})

test('DDS: legacy cube map and BGRA masks, BGRX, R5G6B5', () => {
  const head = ddsHeader({ w: 1, h: 1, caps2: 0x200 | 0xfc00, bits: 32, masks: [0xff0000, 0xff00, 0xff, 0xff000000] })
  const faces = new Uint8Array(24).map((_, i) => i * 10)
  const info = parseDds(join(head, faces))
  assert.ok(info.cube)
  assert.deepEqual(info.faces, [0, 1, 2, 3, 4, 5])
  assert.equal(info.format.name, 'A8R8G8B8 (BGRA8)')
  const px = decodeDdsSurface(join(head, faces), info, info.surfaces[1])
  // face 1 bytes: 40 50 60 70 → B G R A
  assert.deepEqual(Array.from(px.data), [60, 50, 40, 70])
  const h565 = ddsHeader({ w: 1, h: 1, bits: 16, pfFlags: 0x40, masks: [0xf800, 0x7e0, 0x1f, 0] })
  const p565 = decodeDdsSurface(join(h565, new Uint8Array([0x1f, 0xf8])), parseDds(join(h565, new Uint8Array([0x1f, 0xf8]))), parseDds(join(h565, new Uint8Array(2))).surfaces[0])
  assert.deepEqual(Array.from(p565.data), [255, 0, 255, 255])
})

test('DDS: float formats decode to linear floats; tone mapping makes 8-bit sRGB', () => {
  const head = ddsHeader({ w: 2, h: 1, dxgi: 10 })
  const body = new Uint8Array(16)
  const dv = new DataView(body.buffer)
  ;[0x3c00, 0x3800, 0x0000, 0x3c00, 0x4400, 0, 0, 0x3c00].forEach((v, i) => dv.setUint16(i * 2, v, true)) // (1, .5, 0, 1) (4, 0, 0, 1)
  const b = join(head, body)
  const info = parseDds(b)
  assert.ok(info.format.hdr)
  const s = decodeDdsSurface(b, info, info.surfaces[0])
  assert.deepEqual(Array.from(s.data), [1, 0.5, 0, 1, 4, 0, 0, 1])
  const t = toneMap(s.data as Float32Array, 0, 'clamp')
  assert.deepEqual(Array.from(t), [255, 188, 0, 255, 255, 0, 0, 255])
  const r = toneMap(s.data as Float32Array, 0, 'reinhard')
  assert.equal(r[4], linearToSrgb8(0.8))
})

test('DDS: damaged files are refused with a reason', () => {
  assert.throws(() => parseDds(new Uint8Array([1, 2, 3, 4])), (e) => e instanceof DdsError && e.code === 'dds-magic')
  const bad = ddsHeader({ w: 4, h: 4, fourcc: 'DXT1' })
  new DataView(bad.buffer).setUint32(4, 99, true)
  assert.throws(() => parseDds(bad), (e) => e instanceof DdsError && e.code === 'dds-header')
  assert.throws(() => parseDds(join(ddsHeader({ w: 4, h: 4, fourcc: 'DXT1' }), new Uint8Array(3))), (e) => e instanceof DdsError && e.code === 'dds-truncated')
  assert.throws(() => parseDds(join(ddsHeader({ w: 4, h: 4, fourcc: 'ABCD' }), new Uint8Array(64))), (e) => e instanceof DdsError && e.code === 'dds-format')
  assert.throws(() => parseDds(join(ddsHeader({ w: 4, h: 4, dxgi: 134 }), new Uint8Array(64))), (e) => e instanceof DdsError && /ASTC/.test(e.message))
})

test('channel views and the normal map Z rebuild', () => {
  const px = new Uint8ClampedArray([10, 20, 30, 40])
  assert.deepEqual(Array.from(channelView(px, 'g')), [20, 20, 20, 255])
  assert.deepEqual(Array.from(channelView(px, 'a')), [40, 40, 40, 255])
  assert.deepEqual(Array.from(channelView(px, 'rgb')), [10, 20, 30, 255])
  // flat normal (0, 0) → z = 1 → 255
  const z = reconstructZ(new Uint8ClampedArray([128, 128, 0, 255]))
  assert.ok(z[2] >= 254)
})

test('orientation 6 turns clockwise, 8 counter-clockwise, 3 half a turn', () => {
  // 3×2 image with pixel values 0..5 in the red channel
  const data = new Uint8ClampedArray(24)
  for (let i = 0; i < 6; i++) data[i * 4] = i
  const red = (img: { data: Uint8ClampedArray }) => Array.from({ length: img.data.length / 4 }, (_, i) => img.data[i * 4])
  const r6 = orient({ width: 3, height: 2, data }, 6)
  assert.equal(r6.width, 2)
  assert.deepEqual(red(r6), [3, 0, 4, 1, 5, 2])
  assert.deepEqual(red(orient({ width: 3, height: 2, data }, 8)), [2, 5, 1, 4, 0, 3])
  assert.deepEqual(red(orient({ width: 3, height: 2, data }, 3)), [5, 4, 3, 2, 1, 0])
  assert.deepEqual(red(orient({ width: 3, height: 2, data }, 2)), [2, 1, 0, 5, 4, 3])
})

// ---------------------------------------------------------------------------------------------
// TIFF

type Entry = [tag: number, type: number, values: number[] | string]

/** A little TIFF writer for the tests. */
class TiffBuilder {
  buf: number[] = []
  constructor(readonly le: boolean) {
    this.buf.push(...(le ? [0x49, 0x49, 42, 0] : [0x4d, 0x4d, 0, 42]), 0, 0, 0, 0)
  }
  private put(at: number, v: number, n: number) {
    for (let i = 0; i < n; i++) this.buf[at + i] = this.le ? (v >>> (8 * i)) & 255 : (v >>> (8 * (n - 1 - i))) & 255
  }
  private bytesOf(v: number, n: number): number[] {
    const b: number[] = []
    for (let i = 0; i < n; i++) b.push(this.le ? (v >>> (8 * i)) & 255 : (v >>> (8 * (n - 1 - i))) & 255)
    return b
  }
  data(d: Uint8Array | number[]): number {
    if (this.buf.length % 2) this.buf.push(0)
    const at = this.buf.length
    this.buf.push(...d)
    return at
  }
  ifd(entries: Entry[], next = 0): number {
    if (this.buf.length % 2) this.buf.push(0)
    const start = this.buf.length
    entries = [...entries].sort((a, b) => a[0] - b[0])
    const head: number[] = [...this.bytesOf(entries.length, 2)]
    let extra: number[] = []
    const extraAt = start + 2 + entries.length * 12 + 4
    for (const [tag, type, values] of entries) {
      let raw: number[]
      let count: number
      if (typeof values === 'string') {
        raw = [...new TextEncoder().encode(values), 0]
        count = raw.length
      } else {
        const size = type === 3 ? 2 : type === 4 ? 4 : type === 5 ? 8 : 1
        raw = values.flatMap((v) => (type === 5 ? [...this.bytesOf(Math.round(v * 1000), 4), ...this.bytesOf(1000, 4)] : this.bytesOf(v, size)))
        count = values.length
      }
      head.push(...this.bytesOf(tag, 2), ...this.bytesOf(type, 2), ...this.bytesOf(count, 4))
      if (raw.length <= 4) head.push(...raw, ...new Array(4 - raw.length).fill(0))
      else {
        if ((extraAt + extra.length) % 2) extra.push(0)
        head.push(...this.bytesOf(extraAt + extra.length, 4))
        extra = extra.concat(raw)
      }
    }
    this.buf.push(...head, ...this.bytesOf(next, 4), ...extra)
    return start
  }
  finish(ifd0: number): Uint8Array {
    this.put(4, ifd0, 4)
    return new Uint8Array(this.buf)
  }
}

test('TIFF: both byte orders, SubIFDs, EXIF and GPS directories, rationals and text', () => {
  for (const le of [true, false]) {
    const t = new TiffBuilder(le)
    const sub = t.ifd([[256, 4, [640]], [257, 3, [480]], [262, 3, [32803]]])
    const exif = t.ifd([[33434, 5, [0.008]], [34855, 3, [400]], [36867, 2, '2026:01:02 03:04:05']])
    const gps = t.ifd([[1, 2, 'S'], [2, 5, [33, 51, 54]]])
    const ifd1 = t.ifd([[256, 3, [160]]])
    const ifd0 = t.ifd([[271, 2, 'Demo'], [330, 4, [sub]], [34665, 4, [exif]], [34853, 4, [gps]], [50706, 1, [1, 6, 0, 0]]], ifd1)
    const tiff = readTiff(t.finish(ifd0))
    assert.equal(tiff.le, le)
    assert.equal(tiff.ifds.length, 2)
    const [a, b] = tiff.ifds
    assert.equal(text(a, 271), 'Demo')
    assert.equal(num(b, 256), 160)
    assert.equal(a.subIfds.length, 1)
    assert.equal(num(a.subIfds[0], 256), 640)
    assert.equal(num(a.subIfds[0], 262), 32803)
    assert.equal(num(a.exif, 34855), 400)
    assert.ok(Math.abs(num(a.exif, 33434)! - 0.008) < 1e-9)
    assert.equal(text(a.exif, 36867), '2026:01:02 03:04:05')
    assert.deepEqual(nums(a.gps, 2), [33, 51, 54])
    assert.deepEqual(nums(a, 50706), [1, 6, 0, 0])
  }
})

test('TIFF: a directory chain that loops ends, and bad headers are refused', () => {
  const t = new TiffBuilder(true)
  const at = t.buf.length
  t.ifd([[256, 3, [1]]], at) // points to itself
  const tiff = readTiff(t.finish(at))
  assert.equal(tiff.ifds.length, 1)
  assert.throws(() => readTiff(new Uint8Array([0x49, 0x49, 43, 0, 8, 0, 0, 0])), /BigTIFF/)
  assert.throws(() => readTiff(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8])), /not a TIFF/)
  assert.throws(() => readTiff(new Uint8Array([0x49, 0x49, 42, 0, 0xff, 0xff, 0, 0])), /first TIFF directory/)
})

test('bit unpacking (MSB first) for 12- and 14-bit samples', () => {
  const out = new Uint16Array(2)
  unpackBits(new Uint8Array([0xab, 0xcd, 0xef]), 12, 2, out, 0)
  assert.deepEqual(Array.from(out), [0xabc, 0xdef])
  const v = [0x3fff, 0x0001, 0x2aaa, 0x1555]
  // pack four 14-bit values into 7 bytes
  let acc = 0n
  for (const x of v) acc = (acc << 14n) | BigInt(x)
  const bytes = new Uint8Array(7)
  for (let i = 6; i >= 0; i--) (bytes[i] = Number(acc & 255n)), (acc >>= 8n)
  const o14 = new Uint16Array(4)
  unpackBits(bytes, 14, 4, o14, 0)
  assert.deepEqual(Array.from(o14), v)
})

// ---------------------------------------------------------------------------------------------
// Lossless JPEG

/** A lossless JPEG encoder for the tests: canonical Huffman codes of 2, 4 and 10 bits (so the decoder's
 *  fast table and its slow path both run), any predictor, optional restart markers every row. */
function ljEncode(samples: Uint16Array, width: number, height: number, comps: number, precision: number, predictor: number, restartEveryRow = false): Uint8Array {
  const lengths = Array.from({ length: 17 }, (_, s) => (s === 0 ? 2 : s <= 3 ? 4 : 10))
  const order = Array.from({ length: 17 }, (_, s) => s).sort((a, b) => lengths[a] - lengths[b] || a - b)
  const bits = new Array(16).fill(0)
  for (const s of order) bits[lengths[s] - 1]++
  const codes: number[] = []
  let code = 0
  let len = lengths[order[0]]
  for (const s of order) {
    while (len < lengths[s]) (code <<= 1), len++
    codes[s] = code++
  }
  const out: number[] = []
  let acc = 0
  let n = 0
  const emit = (v: number, l: number) => {
    for (let i = l - 1; i >= 0; i--) {
      acc = (acc << 1) | ((v >> i) & 1)
      if (++n === 8) {
        out.push(acc)
        if (acc === 0xff) out.push(0)
        acc = 0
        n = 0
      }
    }
  }
  const flush = () => {
    if (n) emit(0xff, 8 - n)
  }
  const rowLen = width * comps
  for (let y = 0; y < height; y++) {
    if (restartEveryRow && y > 0) {
      flush()
      out.push(0xff, 0xd0 + ((y - 1) & 7))
    }
    const firstRow = y === 0 || restartEveryRow
    for (let x = 0; x < width; x++) {
      for (let c = 0; c < comps; c++) {
        const i = y * rowLen + x * comps + c
        let pred: number
        if (x === 0 && firstRow) pred = 1 << (precision - 1)
        else if (firstRow) pred = samples[i - comps]
        else if (x === 0) pred = samples[i - rowLen]
        else {
          const ra = samples[i - comps]
          const rb = samples[i - rowLen]
          const rc = samples[i - rowLen - comps]
          pred = [0, ra, rb, rc, ra + rb - rc, ra + ((rb - rc) >> 1), rb + ((ra - rc) >> 1), (ra + rb) >> 1][predictor]
        }
        let d = (samples[i] - pred) & 0xffff
        if (d >= 32768) d -= 65536
        const a = Math.abs(d)
        const s = a === 0 ? 0 : 32 - Math.clz32(a)
        emit(codes[s], lengths[s])
        if (s > 0 && s < 16) emit(d >= 0 ? d : d + (1 << s) - 1, s)
      }
    }
  }
  flush()
  const seg = (m: number, body: number[]) => [0xff, m, (body.length + 2) >> 8, (body.length + 2) & 255, ...body]
  const sof = [precision, height >> 8, height & 255, width >> 8, width & 255, comps, ...Array.from({ length: comps }, (_, i) => [i + 1, 0x11, 0]).flat()]
  const dht = [0, ...bits, ...order]
  const sos = [comps, ...Array.from({ length: comps }, (_, i) => [i + 1, 0]).flat(), predictor, 0, 0]
  const dri = restartEveryRow ? seg(0xdd, [width >> 8, width & 255]) : []
  return new Uint8Array([0xff, 0xd8, ...seg(0xc4, dht), ...seg(0xc3, sof), ...dri, ...seg(0xda, sos), ...out, 0xff, 0xd9])
}

function testImage(width: number, height: number, comps: number, max: number): Uint16Array {
  const s = new Uint16Array(width * height * comps)
  let seed = 12345
  for (let i = 0; i < s.length; i++) {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff
    const x = (i / comps) % width
    s[i] = Math.min(max, Math.round((x * max) / width + (seed % 200)))
  }
  return s
}

test('lossless JPEG: every predictor, two components, 12 and 16 bits round-trip', () => {
  for (const precision of [12, 16]) {
    for (let p = 1; p <= 7; p++) {
      const src = testImage(13, 7, 2, (1 << precision) - 1)
      const dec = decodeLjpeg(ljEncode(src, 13, 7, 2, precision, p))
      assert.equal(dec.width, 13)
      assert.equal(dec.components, 2)
      assert.equal(dec.predictor, p)
      assert.deepEqual(Array.from(dec.data), Array.from(src), `precision ${precision} predictor ${p}`)
    }
  }
})

test('lossless JPEG: restart markers every row', () => {
  const src = testImage(9, 6, 1, 4095)
  const dec = decodeLjpeg(ljEncode(src, 9, 6, 1, 12, 1, true))
  assert.deepEqual(Array.from(dec.data), Array.from(src))
})

test('lossless JPEG: baseline JPEG and garbage are refused', () => {
  assert.throws(() => decodeLjpeg(new Uint8Array([1, 2, 3])), /SOI/)
  assert.throws(() => decodeLjpeg(new Uint8Array([0xff, 0xd8, 0xff, 0xc0, 0, 11, 8, 0, 1, 0, 1, 1, 1, 0x11, 0])), /SOF0/)
})

// ---------------------------------------------------------------------------------------------
// DNG

function ifdOf(tags: Record<number, number[] | string>): Ifd {
  const entries = new Map()
  for (const [k, v] of Object.entries(tags)) {
    const tag = Number(k)
    entries.set(tag, { tag, type: typeof v === 'string' ? 2 : 4, count: v.length, offset: 0, values: typeof v === 'string' ? null : v, text: typeof v === 'string' ? v : null, bytes: null })
  }
  return { offset: 0, kind: 'test', entries, subIfds: [], exif: null, gps: null, interop: null, next: 0 }
}

/** A flat grey field seen through an RGGB filter with camera multipliers `neutral`. */
function flatRaw(w: number, h: number, level: number, neutral: number[], black: number, white: number): RawSamples {
  const data = new Uint16Array(w * h)
  const pat = [0, 1, 1, 2]
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data[y * w + x] = Math.round(black + level * neutral[pat[(y % 2) * 2 + (x % 2)]] * (white - black))
  return { width: w, height: h, spp: 1, bps: 16, isFloat: false, data, missing: 0, compression: 1 }
}

test('develop: a grey field under coloured light comes out neutral grey (white balance, black, white)', () => {
  const neutral = [0.5, 1, 0.25]
  const raw = flatRaw(10, 8, 0.5, neutral, 512, 16383)
  const rawIfd = ifdOf({ 262: [32803], 33421: [2, 2], 33422: [0, 1, 1, 2], 50714: [512], 50717: [16383], 50728: neutral })
  const ifd0 = ifdOf({})
  const out = develop(raw, ifd0, rawIfd)
  assert.equal(out.width, 10)
  assert.equal(out.height, 8)
  const want = linearToSrgb8(0.5)
  for (let i = 0; i < out.data.length; i += 4) {
    for (let c = 0; c < 3; c++) assert.ok(Math.abs(out.data[i + c] - want) <= 1, `pixel ${i / 4} channel ${c}: ${out.data[i + c]} vs ${want}`)
  }
  assert.deepEqual(out.wb.map((v) => +v.toFixed(3)), [2, 1, 4])
  // half-size binning gives the same colour
  const half = develop(raw, ifd0, rawIfd, { half: true })
  assert.equal(half.width, 5)
  assert.ok(Math.abs(half.data[0] - want) <= 1 && Math.abs(half.data[2] - want) <= 1)
})

test('develop: bilinear demosaic restores a colour step, crop and black level per 2×2 cell', () => {
  // left half pure red light, right half pure blue (camera = sRGB primaries, no matrix)
  const w = 12
  const h = 6
  const black = [100, 104, 108, 112]
  const data = new Uint16Array(w * h)
  const pat = [0, 1, 1, 2]
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const c = pat[(y % 2) * 2 + (x % 2)]
      const v = x < 6 ? (c === 0 ? 0.8 : 0) : c === 2 ? 0.8 : 0
      data[y * w + x] = Math.round(black[(y % 2) * 2 + (x % 2)] + v * 1000)
    }
  }
  const raw: RawSamples = { width: w, height: h, spp: 1, bps: 16, isFloat: false, data, missing: 0, compression: 1 }
  const rawIfd = ifdOf({ 262: [32803], 33421: [2, 2], 33422: [0, 1, 1, 2], 50713: [2, 2], 50714: black, 50717: [1000 + 112], 50719: [2, 1], 50720: [8, 4] })
  const out = develop(raw, ifdOf({}), rawIfd)
  assert.equal(out.width, 8)
  assert.equal(out.height, 4)
  const px = (x: number, y: number) => Array.from(out.data.slice((y * 8 + x) * 4, (y * 8 + x) * 4 + 3))
  // well inside each half (crop origin x = 2): red, then blue
  const red = px(1, 1)
  const blue = px(6, 2)
  assert.ok(red[0] > 200 && red[1] < 10 && red[2] < 10, `red ${red}`)
  assert.ok(blue[2] > 200 && blue[0] < 10 && blue[1] < 10, `blue ${blue}`)
})

test('develop: LinearizationTable and ColorMatrix (row-normalised) keep neutral grey', () => {
  // codes 0..255 map to 0..65535 linear by a square law
  const table = Array.from({ length: 256 }, (_, i) => Math.round(65535 * (i / 255) ** 2))
  const neutral = [0.6, 1, 0.7]
  const lin = 0.25
  const code = (v: number) => Math.round(Math.sqrt(v) * 255)
  const data = new Uint16Array(16)
  const pat = [0, 1, 1, 2]
  for (let i = 0; i < 16; i++) data[i] = code(lin * neutral[pat[(((i / 4) | 0) % 2) * 2 + ((i % 4) % 2)]])
  const raw: RawSamples = { width: 4, height: 4, spp: 1, bps: 8, isFloat: false, data, missing: 0, compression: 1 }
  const cm = [0.9, -0.2, -0.05, -0.4, 1.3, 0.1, -0.05, 0.2, 0.6]
  const rawIfd = ifdOf({ 262: [32803], 33421: [2, 2], 33422: [0, 1, 1, 2], 50712: table, 50717: [65535], 50728: neutral })
  const ifd0 = ifdOf({ 50721: cm, 50778: [21] })
  const ct = colourTransform(ifd0, rawIfd)
  assert.equal(ct.source, 'ColorMatrix1')
  // rows of the camera → sRGB matrix sum to 1 (white stays white)
  for (const row of ct.matrix) assert.ok(Math.abs(row[0] + row[1] + row[2] - 1) < 1e-9)
  const out = develop(raw, ifd0, rawIfd)
  const want = linearToSrgb8(lin)
  for (let c = 0; c < 3; c++) assert.ok(Math.abs(out.data[5 * 4 + c] - want) <= 3, `channel ${c}: ${out.data[5 * 4 + c]} vs ${want}`)
})

test('DNG: raw samples from strips (16-bit, 12-bit packed) and lossless JPEG tiles', async () => {
  const W = 20
  const H = 10
  const src = testImage(W, H, 1, 4095)
  for (const kind of ['u16', 'p12', 'lj92'] as const) {
    const t = new TiffBuilder(kind !== 'p12')
    const entries: Entry[] = [
      [254, 4, [0]],
      [256, 4, [W]],
      [257, 4, [H]],
      [262, 3, [32803]],
      [277, 3, [1]],
      [33421, 3, [2, 2]],
      [33422, 1, [0, 1, 1, 2]]
    ]
    if (kind === 'lj92') {
      // 16×8 tiles (two components per JPEG row), overhanging the image on the right and bottom
      const offs: number[] = []
      const lens: number[] = []
      for (let ty = 0; ty < 2; ty++) {
        for (let tx = 0; tx < 2; tx++) {
          const tile = new Uint16Array(16 * 8)
          for (let y = 0; y < 8; y++) for (let x = 0; x < 16; x++) tile[y * 16 + x] = src[Math.min(H - 1, ty * 8 + y) * W + Math.min(W - 1, tx * 16 + x)]
          const j = ljEncode(tile, 8, 8, 2, 12, 1)
          offs.push(t.data(j))
          lens.push(j.length)
        }
      }
      entries.push([258, 3, [12]], [259, 3, [7]], [322, 3, [16]], [323, 3, [8]], [324, 4, offs], [325, 4, lens])
    } else {
      const bytes: number[] = []
      if (kind === 'u16') for (const v of src) bytes.push(v & 255, v >> 8)
      else
        for (let y = 0; y < H; y++) {
          for (let x = 0; x < W; x += 2) {
            const a = src[y * W + x]
            const b = src[y * W + x + 1]
            bytes.push(a >> 4, ((a & 15) << 4) | (b >> 8), b & 255)
          }
        }
      const off = t.data(bytes)
      entries.push([258, 3, [kind === 'u16' ? 16 : 12]], [259, 3, [1]], [273, 4, [off]], [278, 4, [H]], [279, 4, [bytes.length]])
    }
    const rawIfd = t.ifd(entries)
    const ifd0 = t.ifd([[254, 4, [1]], [330, 4, [rawIfd]], [50706, 1, [1, 4, 0, 0]]])
    const b = t.finish(ifd0)
    const tiff = readTiff(b)
    const { raw } = locateImages(b, tiff)
    assert.ok(raw, kind)
    const s = await readRawSamples(b, tiff, raw!)
    assert.equal(s.missing, 0, kind)
    assert.deepEqual(Array.from(s.data), Array.from(src), kind)
  }
})

test('DNG: JPEG and RGB previews are found, largest first', () => {
  const t = new TiffBuilder(true)
  const jpeg = t.data([0xff, 0xd8, 0xff, 0xd9])
  const rgb = t.data(new Array(2 * 2 * 3).fill(7))
  const big = t.ifd([[254, 4, [1]], [256, 4, [320]], [257, 4, [200]], [259, 3, [7]], [262, 3, [6]], [273, 4, [jpeg]], [279, 4, [4]]])
  const ifd0 = t.ifd([[254, 4, [1]], [256, 4, [2]], [257, 4, [2]], [258, 3, [8, 8, 8]], [259, 3, [1]], [262, 3, [2]], [273, 4, [rgb]], [277, 3, [3]], [279, 4, [12]], [330, 4, [big]]])
  const b = t.finish(ifd0)
  const { raw, previews } = locateImages(b, readTiff(b))
  assert.equal(raw, null)
  assert.deepEqual(previews.map((p) => [p.kind, p.width]), [['jpeg', 320], ['rgb', 2]])
})

// ---------------------------------------------------------------------------------------------
// HEIF

function box(type: string, ...parts: (Uint8Array | number[])[]): Uint8Array {
  const body = join(...parts.map((p) => (p instanceof Uint8Array ? p : new Uint8Array(p))))
  const out = new Uint8Array(8 + body.length)
  new DataView(out.buffer).setUint32(0, out.length)
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i)
  out.set(body, 8)
  return out
}
const full = (type: string, version: number, ...parts: (Uint8Array | number[])[]) => box(type, [version, 0, 0, 0], ...parts)
const be16 = (v: number) => [v >> 8, v & 255]
const be32 = (v: number) => [(v >>> 24) & 255, (v >> 16) & 255, (v >> 8) & 255, v & 255]
const ascii = (s: string) => Array.from(s, (c) => c.charCodeAt(0))

test('HEIF: items, primary, rotation, thumbnail and depth references, grid size, colour; a single item re-wrapped', () => {
  const hvcC = box('hvcC', new Array(23).fill(0).map((_, i) => (i === 1 ? 1 : i === 16 ? 0xfd : i === 18 ? 0xf8 : i === 19 ? 0xf8 : 0)))
  const ispe = (w: number, h: number) => full('ispe', 0, be32(w), be32(h))
  const props = [hvcC, ispe(64, 48), box('irot', [1]), full('auxC', 0, ascii('urn:mpeg:hevc:2015:auxid:2'), [0]), box('colr', ascii('nclx'), be16(1), be16(13), be16(6), [0x80]), ispe(16, 12)]
  const ipco = box('ipco', ...props)
  // item 1: grid primary (props 2, 3); 2: tile; 3: thumbnail (1, 6, 3); 4: depth (1, 6, 4); 5: Exif
  const assoc = (id: number, list: number[]) => [...be16(id), list.length, ...list]
  const ipma = full('ipma', 0, be32(4), assoc(1, [2, 0x83, 5]), assoc(2, [0x81, 2]), assoc(3, [0x81, 6, 0x83]), assoc(4, [0x81, 6, 4]))
  const infe = (id: number, type: string, hidden = false) => box('infe', [2, 0, 0, hidden ? 1 : 0], be16(id), be16(0), ascii(type), [0])
  const iinf = full('iinf', 0, be16(5), infe(1, 'grid'), infe(2, 'hvc1', true), infe(3, 'hvc1'), infe(4, 'hvc1', true), infe(5, 'Exif', true))
  const ref = (type: string, from: number, to: number[]) => box(type, be16(from), be16(to.length), ...to.map(be16))
  const iref = full('iref', 0, ref('dimg', 1, [2]), ref('thmb', 3, [1]), ref('auxl', 4, [1]), ref('cdsc', 5, [1]))
  const ftyp = box('ftyp', ascii('heic'), be32(0), ascii('mif1heic'))
  const payload = { grid: [0, 0, 0, 0, ...be16(64), ...be16(48)], tile: [1, 2, 3, 4], thumb: [9, 8, 7], depth: [5, 5], exif: [0, 0, 0, 0] }
  const parts = [payload.grid, payload.tile, payload.thumb, payload.depth, payload.exif]
  const iloc = (base: number) => {
    let off = base
    const items = parts.map((p, i) => {
      const e = [...be16(i + 1), ...be16(0), ...be16(1), ...be32(off), ...be32(p.length)]
      off += p.length
      return e
    })
    return full('iloc', 0, [0x44, 0x00], be16(parts.length), ...items)
  }
  const hdlr = full('hdlr', 0, be32(0), ascii('pict'), new Array(13).fill(0))
  const pitm = full('pitm', 0, be16(1))
  const metaLen = full('meta', 0, hdlr, pitm, iloc(0), iinf, iref, box('iprp', ipco, ipma)).length
  const meta = full('meta', 0, hdlr, pitm, iloc(ftyp.length + metaLen + 8), iinf, iref, box('iprp', ipco, ipma))
  const file = join(ftyp, meta, box('mdat', parts.flat()))
  const info = parseHeif(file)
  assert.equal(info.major, 'heic')
  assert.equal(info.primaryId, 1)
  assert.deepEqual(info.images.map((i) => i.id), [1])
  assert.deepEqual(info.thumbnails.map((i) => i.id), [3])
  assert.deepEqual(info.auxiliary.map((i) => [i.id, auxKind(i)]), [[4, 'depth']])
  assert.equal(info.exif.length, 1)
  const primary = info.images[0]
  assert.equal(primary.rotation, 1)
  assert.deepEqual(gridSize(file, info, primary), { rows: 1, cols: 1, width: 64, height: 48 })
  assert.deepEqual(colourOf(file, primary), { kind: 'nclx', primaries: 1, transfer: 13, matrix: 6, fullRange: true })
  // the thumbnail alone, as a file of its own
  const one = standaloneItem(file, info, info.thumbnails[0])
  const again = parseHeif(one)
  assert.equal(again.primaryId, 1)
  assert.equal(again.images.length, 1)
  const it = again.images[0]
  assert.equal(it.type, 'hvc1')
  assert.equal(it.width, 16)
  assert.equal(it.rotation, 1)
  assert.ok(it.props.some((p) => p.type === 'hvcC'))
  const ext = it.extents[0]
  assert.deepEqual(Array.from(one.subarray(ext.offset, ext.offset + ext.length)), [9, 8, 7])
})

test('HEIF: not a HEIF file, no meta box', () => {
  assert.throws(() => parseHeif(new Uint8Array(32)), /ftyp/)
  assert.throws(() => parseHeif(join(box('ftyp', ascii('heic'), be32(0)), box('free', [1, 2, 3]))), /meta/)
})
