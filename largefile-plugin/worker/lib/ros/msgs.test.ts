import { assert, test } from 'orca/testing'
import { inflateSync } from 'node:zlib'
import { canPng, downscaleImage, imageToPng, readCompressedImage, readImage, readPointCloud2, subsampleCloud, writeCompressedImage, writeImage, writePointCloud2, type Image } from './msgs.ts'

const img = (encoding: string, w: number, h: number, bpp: number, fill: (i: number) => number): Image => ({
  header: { seq: 7, sec: 1704067200, nsec: 500, frameId: 'cam' },
  height: h,
  width: w,
  encoding,
  isBigendian: 0,
  step: w * bpp,
  data: Uint8Array.from({ length: w * h * bpp }, (_, i) => fill(i))
})

test('ROS 1 Image bytes are packed little-endian, as rosbag writes them', () => {
  const m = img('mono8', 2, 1, 1, (i) => 10 + i)
  const b = writeImage(m, false)
  const expect = [7, 0, 0, 0, 0x80, 0x00, 0x92, 0x65, 0xf4, 1, 0, 0, 3, 0, 0, 0, ...Buffer.from('cam'), 1, 0, 0, 0, 2, 0, 0, 0, 5, 0, 0, 0, ...Buffer.from('mono8'), 0, 2, 0, 0, 0, 2, 0, 0, 0, 10, 11]
  assert.deepEqual(Array.from(b), expect)
  assert.deepEqual(readImage(b, false), m)
})

test('CDR Image bytes: encapsulation, NUL-terminated strings, 4-byte alignment', () => {
  const m = img('rgb8', 1, 1, 3, (i) => i + 1)
  const b = writeImage(m, true)
  // header (4) · sec · nanosec · "cam\0" (len 4) · height · width · "rgb8\0" (len 5) · is_bigendian · pad 2 · step · data len · data
  const expect = [0, 1, 0, 0, 0x80, 0x00, 0x92, 0x65, 0xf4, 1, 0, 0, 4, 0, 0, 0, ...Buffer.from('cam'), 0, 1, 0, 0, 0, 1, 0, 0, 0, 5, 0, 0, 0, ...Buffer.from('rgb8'), 0, 0, 0, 0, 3, 0, 0, 0, 3, 0, 0, 0, 1, 2, 3]
  assert.deepEqual(Array.from(b), expect)
  const back = readImage(b, true)
  assert.deepEqual({ ...back, header: { ...back.header, seq: 7 } }, m)
})

test('CompressedImage and PointCloud2 round-trip in both serializations', () => {
  for (const cdr of [false, true]) {
    const c = { header: { seq: cdr ? 0 : 3, sec: 5, nsec: 6, frameId: 'f' }, format: 'png', data: Uint8Array.of(1, 2, 3, 4, 5) }
    assert.deepEqual(readCompressedImage(writeCompressedImage(c, cdr), cdr), c)
    const pc = {
      header: { seq: cdr ? 0 : 1, sec: 1, nsec: 2, frameId: 'lidar' },
      height: 2,
      width: 3,
      fields: ['x', 'y', 'z', 'intensity'].map((name, k) => ({ name, offset: k * 4, datatype: 7, count: 1 })),
      isBigendian: false,
      pointStep: 16,
      rowStep: 48,
      data: Uint8Array.from({ length: 96 }, (_, i) => i),
      isDense: true
    }
    const back = readPointCloud2(writePointCloud2(pc, cdr), cdr)
    assert.deepEqual(back, pc)
    const sub = subsampleCloud(back, 2)
    assert.equal(sub.width, 3)
    assert.equal(sub.height, 1)
    assert.equal(sub.rowStep, 48)
    // points 0, 2 and 4 (the second row's middle point)
    assert.deepEqual(Array.from(sub.data.subarray(16, 20)), [32, 33, 34, 35])
    assert.deepEqual(Array.from(sub.data.subarray(32, 36)), [64, 65, 66, 67])
  }
})

test('box-filter downscaling of 8-bit, 16-bit and float images', () => {
  const rgb = img('bgr8', 4, 2, 3, (i) => (i % 3 === 0 ? 100 : i % 3 === 1 ? 0 : 200))
  const d = downscaleImage(rgb, 2)
  assert.deepEqual([d.width, d.height, d.step], [2, 1, 6])
  assert.deepEqual(Array.from(d.data), [100, 0, 200, 100, 0, 200])
  const m16 = img('16UC1', 2, 2, 2, () => 0)
  new DataView(m16.data.buffer).setUint16(0, 1000, true)
  new DataView(m16.data.buffer).setUint16(6, 3000, true)
  assert.equal(new DataView(downscaleImage(m16, 2).data.buffer).getUint16(0, true), 1000)
  const f = img('32FC1', 2, 1, 4, () => 0)
  new DataView(f.data.buffer).setFloat32(0, 2, true)
  new DataView(f.data.buffer).setFloat32(4, NaN, true)
  assert.equal(new DataView(downscaleImage(f, 2).data.buffer).getFloat32(0, true), 2)
})

test('PNG output: grey, RGB from BGR, 16-bit big-endian; Bayer has none', () => {
  const unpng = (png: Buffer): { w: number; h: number; depth: number; type: number; rows: Buffer } => {
    assert.deepEqual(Array.from(png.subarray(0, 8)), [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    const idat = png.indexOf('IDAT')
    return { w: png.readUInt32BE(16), h: png.readUInt32BE(20), depth: png[24], type: png[25], rows: inflateSync(png.subarray(idat + 4, idat + 4 + png.readUInt32BE(idat - 4))) }
  }
  const bgr = img('bgr8', 2, 1, 3, (i) => [10, 20, 30, 40, 50, 60][i])
  const p = unpng(imageToPng(bgr)!)
  assert.deepEqual([p.w, p.h, p.depth, p.type], [2, 1, 8, 2])
  // Sub filter: first pixel as is (R G B = 30 20 10), second minus the first
  assert.deepEqual(Array.from(p.rows), [1, 30, 20, 10, 30, 30, 30])
  const g16 = img('mono16', 1, 1, 2, (i) => [0x34, 0x12][i])
  const q = unpng(imageToPng(g16)!)
  assert.deepEqual([q.depth, q.type, ...q.rows], [16, 0, 1, 0x12, 0x34])
  assert.equal(imageToPng(img('bayer_rggb8', 2, 2, 1, () => 1)), null)
  // the overview only turns 8-bit pictures into PNG: depth keeps its values (and the viewer its colour map)
  assert.deepEqual(['rgb8', 'mono8', 'bgra8', '16uc1', 'mono16', '32fc1', 'bayer_rggb8'].map(canPng), [true, true, true, false, false, false, false])
})
