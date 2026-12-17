import { assert, test } from 'orca/testing'
import { channelPixels, decodeTile, iccDescription, layerPixels, layerTree, parseXcf, precisionOf, XcfError } from './xcf.ts'

// ---- a small XCF writer for the tests --------------------------------------------------------------

interface TLayer {
  name: string
  type: number
  w: number
  h: number
  /** Raw bytes of one pixel, as stored (components big-endian). */
  px: (x: number, y: number) => number[]
  props?: number[]
  mask?: (x: number, y: number) => number[]
}

class Writer {
  b: number[] = []
  constructor(readonly wide: boolean) {}
  u32(v: number) {
    this.b.push((v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255)
  }
  ptrSlot(): number {
    const at = this.b.length
    for (let i = 0; i < (this.wide ? 8 : 4); i++) this.b.push(0)
    return at
  }
  patch(at: number, v: number) {
    const bytes = this.wide ? [0, 0, 0, 0, (v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255] : [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255]
    bytes.forEach((x, i) => (this.b[at + i] = x))
  }
  str(s: string) {
    const d = [...new TextEncoder().encode(s), 0]
    this.u32(d.length)
    this.b.push(...d)
  }
}

const be32 = (v: number) => [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255]
const prop = (t: number, payload: number[] = []) => [...be32(t), ...be32(payload.length), ...payload]
const f32 = (v: number) => {
  const dv = new DataView(new ArrayBuffer(4))
  dv.setFloat32(0, v)
  return [...new Uint8Array(dv.buffer)]
}
const f64 = (v: number) => {
  const dv = new DataView(new ArrayBuffer(8))
  dv.setFloat64(0, v)
  return [...new Uint8Array(dv.buffer)]
}
const u16 = (v: number) => [(v >>> 8) & 255, v & 255]

function rle(plane: number[]): number[] {
  const out: number[] = []
  let i = 0
  while (i < plane.length) {
    let j = i + 1
    while (j < plane.length && plane[j] === plane[i]) j++
    if (j - i >= 3) {
      const n = j - i
      if (n <= 127) out.push(n - 1)
      else out.push(127, n >> 8, n & 255)
      out.push(plane[i])
      i = j
      continue
    }
    j = i
    while (j < plane.length && !(j + 2 < plane.length && plane[j] === plane[j + 1] && plane[j] === plane[j + 2])) j++
    const n = j - i
    if (n <= 127) out.push(256 - n)
    else out.push(128, n >> 8, n & 255)
    out.push(...plane.slice(i, j))
    i = j
  }
  return out
}

/** zlib with stored (uncompressed) deflate blocks. */
function zlibStored(data: number[]): number[] {
  const out = [0x78, 0x01]
  for (let i = 0; i < data.length || i === 0; i += 65535) {
    const chunk = data.slice(i, i + 65535)
    const last = i + 65535 >= data.length ? 1 : 0
    out.push(last, chunk.length & 255, chunk.length >> 8, ~chunk.length & 255, (~chunk.length >> 8) & 255, ...chunk)
    if (last) break
  }
  let a = 1
  let b = 0
  for (const x of data) {
    a = (a + x) % 65521
    b = (b + a) % 65521
  }
  out.push(...be32(((b << 16) | a) >>> 0))
  return out
}

function hierarchy(w: Writer, width: number, height: number, px: (x: number, y: number) => number[], compression: number): number {
  const start = w.b.length
  const bpp = px(0, 0).length
  w.u32(width)
  w.u32(height)
  w.u32(bpp)
  const lp = w.ptrSlot()
  w.ptrSlot()
  w.patch(lp, w.b.length)
  w.u32(width)
  w.u32(height)
  const cols = Math.ceil(width / 64)
  const rows = Math.ceil(height / 64)
  const slots = Array.from({ length: cols * rows }, () => w.ptrSlot())
  w.ptrSlot()
  for (let ty = 0; ty < rows; ty++) {
    for (let tx = 0; tx < cols; tx++) {
      const tw = Math.min(64, width - tx * 64)
      const th = Math.min(64, height - ty * 64)
      const tile: number[] = []
      for (let y = 0; y < th; y++) for (let x = 0; x < tw; x++) tile.push(...px(tx * 64 + x, ty * 64 + y))
      w.patch(slots[ty * cols + tx], w.b.length)
      if (compression === 0) w.b.push(...tile)
      else if (compression === 1) for (let c = 0; c < bpp; c++) w.b.push(...rle(tile.filter((_, i) => i % bpp === c)))
      else w.b.push(...zlibStored(tile))
    }
  }
  return start
}

function xcf(o: { version: number; width: number; height: number; base?: number; precision?: number; compression?: number; props?: number[]; layers: TLayer[] }): Uint8Array {
  const w = new Writer(o.version >= 11)
  const tag = o.version === 0 ? 'file' : `v${String(o.version).padStart(3, '0')}`
  w.b.push(...new TextEncoder().encode(`gimp xcf ${tag}`), 0)
  w.u32(o.width)
  w.u32(o.height)
  w.u32(o.base ?? 0)
  if (o.version >= 4) w.u32(o.precision ?? 150)
  const compression = o.compression ?? 0
  w.b.push(...prop(17, [compression]), ...(o.props ?? []), ...prop(0))
  const slots = o.layers.map(() => w.ptrSlot())
  w.ptrSlot()
  w.ptrSlot() // no channels
  o.layers.forEach((l, i) => {
    w.patch(slots[i], w.b.length)
    w.u32(l.w)
    w.u32(l.h)
    w.u32(l.type)
    w.str(l.name)
    w.b.push(...(l.props ?? []), ...prop(0))
    const hp = w.ptrSlot()
    const mp = w.ptrSlot()
    w.patch(hp, hierarchy(w, l.w, l.h, l.px, compression))
    if (l.mask) {
      w.patch(mp, w.b.length)
      w.u32(l.w)
      w.u32(l.h)
      w.str(`${l.name} mask`)
      w.b.push(...prop(0))
      const mh = w.ptrSlot()
      w.patch(mh, hierarchy(w, l.w, l.h, l.mask, compression))
    }
  })
  return new Uint8Array(w.b)
}

const rgba = (p: Uint8ClampedArray, w: number, x: number, y: number) => [...p.subarray((y * w + x) * 4, (y * w + x) * 4 + 4)]

// ---- tests -----------------------------------------------------------------------------------------

test('xcf: version 0 ("file"), greyscale, uncompressed tiles', () => {
  const vals = [0, 64, 128, 255]
  const b = xcf({ version: 0, width: 2, height: 2, base: 1, layers: [{ name: 'Grey', type: 2, w: 2, h: 2, px: (x, y) => [vals[y * 2 + x]] }] })
  const img = parseXcf(b)
  assert.equal(img.version, 0)
  assert.equal(img.baseType, 1)
  assert.equal(img.precision.code, 150)
  const p = layerPixels(img, img.layers[0])
  assert.deepEqual(rgba(p, 2, 1, 0), [64, 64, 64, 255])
  assert.deepEqual(rgba(p, 2, 1, 1), [255, 255, 255, 255])
})

test('xcf: v11 64-bit offsets, RLE tiles across a tile edge, layer properties', () => {
  const props = [...prop(6, be32(128)), ...prop(8, be32(0)), ...prop(7, be32(30)), ...prop(15, [...be32(-5 >>> 0), ...be32(7)])]
  const b = xcf({
    version: 11,
    width: 80,
    height: 70,
    precision: 150,
    compression: 1,
    props: [...prop(19, [...f32(300), ...f32(150)])],
    layers: [{ name: 'Ramp', type: 1, w: 70, h: 66, px: (x, y) => [x * 3, y, x < 10 ? 7 : (x * y) & 255, 200], props }]
  })
  const img = parseXcf(b)
  assert.equal(img.version, 11)
  assert.equal(img.compression, 1)
  assert.deepEqual(img.resolution, [300, 150])
  const l = img.layers[0]
  assert.equal(l.name, 'Ramp')
  assert.equal(l.visible, false)
  assert.equal(l.mode, 30)
  assert.equal(Math.round(l.opacity * 255), 128)
  assert.deepEqual([l.x, l.y], [-5, 7])
  const p = layerPixels(img, l)
  for (const [x, y] of [[0, 0], [63, 63], [64, 0], [69, 65], [5, 64]]) assert.deepEqual(rgba(p, 70, x, y), [x * 3, y, x < 10 ? 7 : (x * y) & 255, 200], `pixel ${x},${y}`)
})

test('xcf: zlib tiles; 16-bit linear, half, float and double precisions become 8-bit sRGB', () => {
  // linear 0.214041 is sRGB 0.5
  const u16lin = xcf({ version: 12, width: 1, height: 1, precision: 200, compression: 2, layers: [{ name: 'a', type: 1, w: 1, h: 1, px: () => [...u16(14027), ...u16(0), ...u16(65535), ...u16(32768)] }] })
  let img = parseXcf(u16lin)
  assert.deepEqual(img.precision, { code: 200, bits: 16, kind: 'int', linear: true })
  let p = layerPixels(img, img.layers[0])
  assert.ok(Math.abs(p[0] - 128) <= 1, `got ${p[0]}`)
  assert.deepEqual([p[1], p[2], p[3]], [0, 255, 128])

  // half: 1.0 = 0x3c00, 0.5 = 0x3800 (linear 0.5 → sRGB 188), alpha 0.5
  const half = xcf({ version: 12, width: 1, height: 1, precision: 500, compression: 2, layers: [{ name: 'h', type: 1, w: 1, h: 1, px: () => [...u16(0x3c00), ...u16(0x3800), ...u16(0), ...u16(0x3800)] }] })
  img = parseXcf(half)
  p = layerPixels(img, img.layers[0])
  assert.deepEqual([...p], [255, 188, 0, 128])

  // float, perceptual (gamma): values are already sRGB; out-of-range values clamp
  const float = xcf({ version: 12, width: 1, height: 1, precision: 650, layers: [{ name: 'f', type: 0, w: 1, h: 1, px: () => [...f32(0.5), ...f32(1.7), ...f32(-0.2)] }] })
  img = parseXcf(float)
  assert.equal(img.precision.linear, false)
  p = layerPixels(img, img.layers[0])
  assert.deepEqual([...p], [128, 255, 0, 255])

  const dbl = xcf({ version: 12, width: 1, height: 1, base: 1, precision: 700, layers: [{ name: 'd', type: 3, w: 1, h: 1, px: () => [...f64(1), ...f64(0.25)] }] })
  img = parseXcf(dbl)
  p = layerPixels(img, img.layers[0])
  assert.deepEqual([...p], [255, 255, 255, 64])
})

test('xcf: indexed images map through the colour map', () => {
  const map = [10, 20, 30, 200, 100, 50, 0, 255, 0]
  const b = xcf({
    version: 3,
    width: 2,
    height: 1,
    base: 2,
    compression: 1,
    props: prop(1, [...be32(3), ...map]),
    layers: [{ name: 'idx', type: 5, w: 2, h: 1, px: (x) => [x + 1, x ? 128 : 255] }]
  })
  const img = parseXcf(b)
  assert.equal(img.colormap?.length, 9)
  const p = layerPixels(img, img.layers[0])
  assert.deepEqual([...p], [200, 100, 50, 255, 0, 255, 0, 128])
})

test('xcf: layer groups nest by item path; masks and parasites are read', () => {
  const comment = [...new TextEncoder().encode('gimp-comment'), 0]
  const text = [...new TextEncoder().encode('Demo'), 0]
  const parasite = [...be32(comment.length), ...comment, ...be32(1), ...be32(text.length), ...text]
  const px = () => [1, 2, 3, 255]
  const b = xcf({
    version: 11,
    width: 4,
    height: 4,
    props: prop(21, parasite),
    layers: [
      { name: 'Group', type: 1, w: 4, h: 4, px: () => [0, 0, 0, 0], props: [...prop(29), ...prop(31, be32(0))] },
      { name: 'A', type: 1, w: 2, h: 2, px, props: prop(30, [...be32(0), ...be32(0)]), mask: (x) => [x ? 255 : 0] },
      { name: 'B', type: 1, w: 2, h: 2, px, props: prop(30, [...be32(0), ...be32(1)]) },
      { name: 'Bottom', type: 0, w: 4, h: 4, px: () => [9, 9, 9] }
    ]
  })
  const img = parseXcf(b)
  assert.equal(new TextDecoder().decode(img.parasites.get('gimp-comment')!).replace(/\0$/, ''), 'Demo')
  const tree = layerTree(img.layers)
  assert.deepEqual(tree.map((n) => n.layer.name), ['Group', 'Bottom'])
  assert.deepEqual(tree[0].children.map((n) => n.layer.name), ['A', 'B'])
  assert.equal(tree[0].layer.isGroup, true)
  assert.equal(tree[0].layer.expanded, false)
  const a = img.layers[1]
  assert.ok(a.mask)
  assert.deepEqual([...channelPixels(img, a.mask!)], [0, 255, 0, 255])
})

test('xcf: precision codes of every XCF generation', () => {
  assert.equal(precisionOf(3, null).code, 150)
  assert.equal(precisionOf(4, 1).code, 250)
  assert.equal(precisionOf(4, 4).code, 600)
  assert.equal(precisionOf(5, 450).code, 550)
  assert.equal(precisionOf(6, 500).code, 600)
  assert.equal(precisionOf(7, 175).linear, false)
  assert.equal(precisionOf(7, 700).kind, 'double')
  assert.throws(() => precisionOf(7, 123), (e) => e instanceof XcfError)
})

test('xcf: RLE long runs and long literals', () => {
  // one plane of 300 bytes: a long run (opcode 127) of 200, then a long literal (opcode 128) of 100
  const lit = Array.from({ length: 100 }, (_, i) => i)
  const data = new Uint8Array([127, 0, 200, 42, 128, 0, 100, ...lit])
  const out = new Uint8Array(300)
  decodeTile(data, 0, data.length, 1, 30, 10, 1, out)
  assert.deepEqual([...out.subarray(0, 200)], new Array(200).fill(42))
  assert.deepEqual([...out.subarray(200)], lit)
  assert.throws(() => decodeTile(data.subarray(0, 20), 0, 20, 1, 30, 10, 1, out), (e) => (e as XcfError).code === 'xcf-rle')
})

test('xcf: damaged files give clear errors', () => {
  assert.throws(() => parseXcf(new TextEncoder().encode('not an xcf file')), (e) => (e as XcfError).code === 'xcf-magic')
  const good = xcf({ version: 11, width: 4, height: 4, layers: [{ name: 'x', type: 0, w: 4, h: 4, px: () => [1, 2, 3] }] })
  assert.throws(() => parseXcf(good.subarray(0, 30)), (e) => e instanceof XcfError)
  assert.throws(() => parseXcf(good.subarray(0, 70)), (e) => e instanceof XcfError)
  const img = parseXcf(good)
  // pixels cut off: the parse works (headers intact), the pixels fail
  const cut = parseXcf(good.subarray(0, good.length - 20))
  assert.throws(() => layerPixels(cut, cut.layers[0]), (e) => e instanceof XcfError)
  assert.equal(img.layers.length, 1)
})

test('xcf: ICC profile descriptions (v2 desc)', () => {
  const desc = [...new TextEncoder().encode('desc'), 0, 0, 0, 0, ...be32(9), ...new TextEncoder().encode('Demo RGB'), 0]
  const icc = new Uint8Array(132 + 12 + desc.length)
  icc.set(be32(1), 128)
  icc.set([...new TextEncoder().encode('desc'), ...be32(144), ...be32(desc.length)], 132)
  icc.set(desc, 144)
  assert.equal(iccDescription(icc), 'Demo RGB')
  assert.equal(iccDescription(new Uint8Array(10)), null)
})
