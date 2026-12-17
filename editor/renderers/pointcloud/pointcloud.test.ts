import { assert, test } from 'orca/testing'
import { cloudFromColumns, describeGeoKeys, lzfDecompress, parseLAS, parsePCD, parsePLY, plyPointsOnly, sampler } from './parse.js'
import { percentileRange, lut } from './colormap.ts'
import { meshGrid } from '../voxel/mesh.ts'
import { parseVox, rotationOf } from '../voxel/vox.ts'
import { dataModes } from '../aimodel/views/data-kinds.ts'

const enc = (s: string) => new TextEncoder().encode(s)
const concat = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0))
  let o = 0
  for (const p of parts) out.set(p, o), (o += p.length)
  return out
}

test('sampler keeps exactly the cap, spread over the whole range', () => {
  const keep = sampler(1000, 100)
  const kept: number[] = []
  for (let i = 0; i < 1000; i++) if (keep(i)) kept.push(i)
  assert.equal(kept.length, 100)
  assert.ok(kept[0] < 10 && kept[99] > 990)
  assert.ok(sampler(5, 10)(3))
})

test('LZF: literals and back-references; damaged input throws', () => {
  // "abc" literal, then a 6-byte match 3 back
  const out = lzfDecompress(new Uint8Array([2, 97, 98, 99, 0x80, 2]), 9)
  assert.equal(new TextDecoder().decode(out), 'abcabcabc')
  assert.throws(() => lzfDecompress(new Uint8Array([2, 97, 98, 99, 0x80, 9]), 9))
  assert.throws(() => lzfDecompress(new Uint8Array([2, 97, 98]), 3))
})

test('PCD ascii: packed rgb float, NaN points dropped, label as a categorical mode', () => {
  const f = new Float32Array(1)
  const u = new Uint32Array(f.buffer)
  u[0] = (255 << 16) | (128 << 8) | 7
  const rgb = String(f[0])
  const text = `# .PCD v0.7\nVERSION 0.7\nFIELDS x y z rgb label\nSIZE 4 4 4 4 4\nTYPE F F F F U\nCOUNT 1 1 1 1 1\nWIDTH 3\nHEIGHT 1\nVIEWPOINT 0 0 0 1 0 0 0\nPOINTS 3\nDATA ascii\n1 2 3 ${rgb} 4\nnan nan nan ${rgb} 0\n-1 0.5 2 ${rgb} 9\n`
  const c = parsePCD(enc(text))
  assert.equal(c.total, 3)
  assert.equal(c.count, 2)
  assert.equal(c.invalid, 1)
  assert.deepEqual(Array.from(c.rgb!.slice(0, 3)), [255, 128, 7])
  const label = c.scalars.find((s) => s.key === 'label')!
  assert.ok(label.categorical)
  assert.deepEqual(Array.from(label.values), [4, 9])
  assert.deepEqual(c.bounds.min, [-1, 0.5, 2])
})

test('PCD binary and binary_compressed (column-major after LZF)', () => {
  const head = (data: string) => enc(`VERSION .7\nFIELDS x y z intensity\nSIZE 4 4 4 2\nTYPE F F F U\nCOUNT 1 1 1 1\nWIDTH 2\nHEIGHT 1\nPOINTS 2\nDATA ${data}\n`)
  const rec = new DataView(new ArrayBuffer(28))
  ;[1, 2, 3].forEach((v, i) => rec.setFloat32(i * 4, v, true))
  rec.setUint16(12, 500, true)
  ;[4, 5, 6].forEach((v, i) => rec.setFloat32(14 + i * 4, v, true))
  rec.setUint16(26, 700, true)
  const b = parsePCD(concat(head('binary'), new Uint8Array(rec.buffer)))
  assert.equal(b.count, 2)
  assert.deepEqual(Array.from(b.scalars[0].values), [500, 700])
  // column-major: x x y y z z i i, stored as literals
  const cols = new DataView(new ArrayBuffer(28))
  ;[1, 4, 2, 5, 3, 6].forEach((v, i) => cols.setFloat32(i * 4, v, true))
  cols.setUint16(24, 500, true)
  cols.setUint16(26, 700, true)
  const raw = new Uint8Array(cols.buffer)
  const lzf = new Uint8Array([27, ...raw])
  const sizes = new DataView(new ArrayBuffer(8))
  sizes.setUint32(0, lzf.length, true)
  sizes.setUint32(4, 28, true)
  const c = parsePCD(concat(head('binary_compressed'), new Uint8Array(sizes.buffer), lzf))
  assert.deepEqual(Array.from(c.position), Array.from(b.position))
  assert.deepEqual(Array.from(c.scalars[0].values), [500, 700])
  assert.throws(() => parsePCD(concat(head('binary'), new Uint8Array(10))), /cut short/)
  assert.throws(() => parsePCD(enc('VERSION .7\nFIELDS a b\nDATA ascii\n')), /x, y, z/)
})

/** A LAS file: header, VLRs, point records (fill(i, view, offset)). */
function lasFile(opts: { minor: number; format: number; recLen: number; points: number; vlrs?: { user: string; id: number; data: Uint8Array }[]; fill: (i: number, dv: DataView, o: number) => void }): Uint8Array {
  const hs = opts.minor >= 4 ? 375 : 227
  const vlrBytes = (opts.vlrs ?? []).map((v) => {
    const b = new Uint8Array(54 + v.data.length)
    b.set(enc(v.user).subarray(0, 16), 2)
    new DataView(b.buffer).setUint16(18, v.id, true)
    new DataView(b.buffer).setUint16(20, v.data.length, true)
    b.set(v.data, 54)
    return b
  })
  const vlen = vlrBytes.reduce((s, b) => s + b.length, 0)
  const head = new Uint8Array(hs)
  const dv = new DataView(head.buffer)
  head.set(enc('LASF'))
  head[24] = 1
  head[25] = opts.minor
  dv.setUint16(94, hs, true)
  dv.setUint32(96, hs + vlen, true)
  dv.setUint32(100, vlrBytes.length, true)
  head[104] = opts.format
  dv.setUint16(105, opts.recLen, true)
  dv.setUint32(107, opts.points, true)
  ;[0.01, 0.01, 0.01].forEach((s, k) => dv.setFloat64(131 + k * 8, s, true))
  ;[1000, 2000, 0].forEach((s, k) => dv.setFloat64(155 + k * 8, s, true))
  ;[1010, 1000, 2010, 2000, 10, 0].forEach((s, k) => dv.setFloat64(179 + k * 8, s, true))
  if (opts.minor >= 4) dv.setBigUint64(247, BigInt(opts.points), true)
  const pts = new Uint8Array(opts.points * opts.recLen)
  const pdv = new DataView(pts.buffer)
  for (let i = 0; i < opts.points; i++) opts.fill(i, pdv, i * opts.recLen)
  return concat(head, ...vlrBytes, pts)
}

test('LAS 1.2 format 3: scale and offset, classes with names, 16-bit RGB, GeoKeys CRS', () => {
  const keys = new Uint16Array([1, 1, 0, 2, 1024, 0, 1, 1, 3072, 0, 1, 32767])
  const bytes = lasFile({
    minor: 2,
    format: 3,
    recLen: 34,
    points: 3,
    vlrs: [{ user: 'LASF_Projection', id: 34735, data: new Uint8Array(keys.buffer) }],
    fill: (i, dv, o) => {
      dv.setInt32(o, 100 * i, true)
      dv.setInt32(o + 4, 50, true)
      dv.setInt32(o + 8, 250 + i, true)
      dv.setUint16(o + 12, 10 * i, true)
      dv.setUint8(o + 14, 1 | (2 << 3))
      dv.setUint8(o + 15, [2, 6, 2][i])
      dv.setFloat64(o + 20, 1000 + i, true)
      dv.setUint16(o + 28, 65535, true)
      dv.setUint16(o + 30, 256 * 128, true)
    }
  })
  const c = parseLAS(bytes)
  assert.equal(c.count, 3)
  assert.equal(c.label, 'LAS 1.2 · format 3')
  assert.deepEqual(c.bounds.min.map((v) => Math.round(v * 100) / 100), [1000, 2000.5, 2.5])
  assert.deepEqual(Array.from(c.rgb!.slice(0, 3)), [255, 128, 0])
  assert.deepEqual(c.classes!.map((k) => [k.code, k.count, k.en]), [[2, 2, 'Ground'], [6, 1, 'Building']])
  assert.ok(c.scalars.some((s) => s.key === 'classification'))
  assert.ok(!c.scalars.some((s) => s.key === 'return')) // every point is return 1
  assert.match(c.crs ?? '', /ProjectedCSType = 32767 \(user-defined\)/)
  assert.equal(c.vlrs[0].user, 'LASF_Projection')
  // cut short: the points that are present are read, with a note
  const cut = parseLAS(bytes.subarray(0, bytes.length - 34))
  assert.equal(cut.count, 2)
  assert.match(cut.notes[0][1], /cut short/)
  assert.throws(() => parseLAS(bytes.subarray(0, 300)), /point data|none/)
  assert.throws(() => parseLAS(enc('LASX' + ' '.repeat(300))), /LASF/)
})

test('LAS 1.4 format 6: 4-bit return numbers, scan angle, scaled extra bytes', () => {
  const eb = new Uint8Array(192)
  eb[2] = 3 // u16
  eb[3] = 8 // scale present
  eb.set(enc('height'), 4)
  new DataView(eb.buffer).setFloat64(112, 0.5, true)
  const bytes = lasFile({
    minor: 4,
    format: 6,
    recLen: 32,
    points: 2,
    vlrs: [{ user: 'LASF_Spec', id: 4, data: eb }],
    fill: (i, dv, o) => {
      dv.setInt32(o, i * 100, true)
      dv.setUint8(o + 14, (i + 1) | (2 << 4))
      dv.setUint8(o + 16, 9)
      dv.setInt16(o + 18, 1000, true)
      dv.setUint16(o + 30, 7 + i, true)
    }
  })
  const c = parseLAS(bytes)
  assert.equal(c.count, 2)
  const ret = c.scalars.find((s) => s.key === 'return')!
  assert.deepEqual(Array.from(ret.values), [1, 2])
  const h = c.scalars.find((s) => s.key === 'extra:height')!
  assert.deepEqual(Array.from(h.values), [3.5, 4])
  const angle = c.stats.find((s) => s.name === 'Scan angle')!
  assert.ok(Math.abs((angle.max ?? 0) - 6) < 1e-9)
})

test('GeoKeys: codes and citations described', () => {
  const lines = describeGeoKeys([1, 1, 0, 2, 3072, 0, 1, 32633, 1026, 34737, 5, 0], null, 'Grid|')
  assert.deepEqual(lines, ['ProjectedCSType = EPSG:32633', 'GTCitation = Grid'])
})

test('PLY: points only goes to the point viewer; faces do not', () => {
  const ply = 'ply\nformat ascii 1.0\nelement vertex 2\nproperty float x\nproperty float y\nproperty float z\nproperty uchar red\nproperty uchar green\nproperty uchar blue\nproperty float intensity\nend_header\n0 0 0 255 0 0 1\n1 1 1 0 255 0 2\n'
  assert.ok(plyPointsOnly(enc(ply)))
  assert.ok(!plyPointsOnly(enc(ply.replace('end_header', 'element face 1\nproperty list uchar int vertex_indices\nend_header') + '3 0 1 1\n')))
  assert.ok(plyPointsOnly(enc(ply.replace('end_header', 'element face 0\nproperty list uchar int vertex_indices\nend_header'))))
  const c = parsePLY(enc(ply))
  assert.equal(c.count, 2)
  assert.deepEqual(Array.from(c.rgb!), [255, 0, 0, 0, 255, 0])
  assert.deepEqual(Array.from(c.scalars[0].values), [1, 2])
})

test('NumPy columns: xyz, RGB in 0–1, the rest as scalars', () => {
  const v = new Float32Array([0, 0, 0, 1, 0, 0, 5, 1, 1, 1, 0, 1, 0, 6, NaN, 0, 0, 0, 0, 0, 7])
  const c = cloudFromColumns(v, 3, 7)
  assert.equal(c.count, 2)
  assert.equal(c.invalid, 1)
  assert.deepEqual(Array.from(c.rgb!), [255, 0, 0, 0, 255, 0])
  assert.deepEqual(Array.from(c.scalars[0].values), [5, 6])
})

test('colour maps and percentile ranges', () => {
  assert.equal(lut('gray')[255 * 3], 255)
  assert.equal(lut('viridis').length, 768)
  const v = new Float32Array(101).map((_, i) => i)
  v[0] = NaN
  assert.deepEqual(percentileRange(v, 0, 1), [1, 100])
  assert.deepEqual(percentileRange(new Float32Array([0, 0, 3, 4]), 0, 1, true), [3, 4])
})

test('voxel mesh: hidden faces culled, cut from the top', () => {
  const one = meshGrid(new Uint8Array([1]), 1, 1, 1, () => [255, 0, 0])
  assert.equal(one.faces, 6)
  assert.equal(one.index.length, 36)
  const two = meshGrid(new Uint8Array([1, 1]), 2, 1, 1, () => [255, 0, 0])
  assert.equal(two.faces, 10)
  const tower = meshGrid(new Uint8Array([1, 1, 1]), 1, 1, 3, () => [0, 0, 255], { zMax: 0 })
  assert.equal(tower.faces, 6)
})

function voxFile(chunks: Uint8Array): Uint8Array {
  const head = new Uint8Array(8)
  head.set(enc('VOX '))
  new DataView(head.buffer).setInt32(4, 200, true)
  return concat(head, chunk('MAIN', new Uint8Array(0), chunks))
}
function chunk(id: string, content: Uint8Array, children: Uint8Array = new Uint8Array(0)): Uint8Array {
  const h = new Uint8Array(12)
  h.set(enc(id))
  new DataView(h.buffer).setInt32(4, content.length, true)
  new DataView(h.buffer).setInt32(8, children.length, true)
  return concat(h, content, children)
}
const i32s = (...v: number[]) => new Uint8Array(new Int32Array(v).buffer)

test('VOX: models, default palette, rotations; damaged sizes refused', () => {
  const size = chunk('SIZE', i32s(2, 1, 1))
  const xyzi = chunk('XYZI', concat(i32s(2), new Uint8Array([0, 0, 0, 1, 1, 0, 0, 2])))
  const v = parseVox(voxFile(concat(size, xyzi)))
  assert.equal(v.models.length, 1)
  assert.equal(v.models[0].count, 2)
  assert.ok(!v.paletteFromFile)
  assert.deepEqual(Array.from(v.palette.subarray(4, 8)), [255, 255, 255, 255]) // default colour 1 is white
  assert.equal(v.instances.length, 1)
  assert.deepEqual(rotationOf(17), [0, -1, 0, 1, 0, 0, 0, 0, 1])
  const bad = voxFile(concat(size, xyzi))
  new DataView(bad.buffer).setInt32(12, 1 << 30, true)
  assert.throws(() => parseVox(bad), /past the end/)
  assert.throws(() => parseVox(enc('VOX? ')), /VOX/)
})

test('NumPy data views: shapes decide image, RGB, points, voxels, slices', () => {
  const t = (shape: number[], dtype: string) => ({ name: 'a', shape, dtype, byteLength: 8, read: async () => new Uint8Array(0) })
  assert.deepEqual(dataModes(t([240, 320], 'f32')), ['image'])
  assert.deepEqual(dataModes(t([1000, 6], 'f32')), ['points'])
  assert.deepEqual(dataModes(t([1000, 12], 'f32')), ['points', 'image'])
  assert.deepEqual(dataModes(t([1000, 6], 'i32')), [])
  assert.deepEqual(dataModes(t([1000, 8], 'i32')), ['image'])
  assert.deepEqual(dataModes(t([3, 4], 'f32')), [])
  assert.deepEqual(dataModes(t([64, 64, 3], 'u8')), ['rgb'])
  assert.deepEqual(dataModes(t([64, 64, 4], 'u8')), ['rgb', 'voxels'])
  assert.deepEqual(dataModes(t([32, 32, 32], 'bool')), ['voxels', 'slices'])
  assert.deepEqual(dataModes(t([8, 16, 16], 'f32')), ['slices'])
  assert.deepEqual(dataModes(t([10], 'f32')), [])
  assert.deepEqual(dataModes(t([4, 4], 'object')), [])
})
