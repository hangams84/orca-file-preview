import { assert, test } from 'orca/testing'
import { after } from 'node:test'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { downscaleImageBytes, downscaleImageFile, downscalePngStream, encodePng, factorFor } from './image.ts'
import { cleanup, tmp } from '../test/tmp.ts'

after(cleanup)

const gradient = (w: number, h: number, alpha = 255): { width: number; height: number; data: Uint8Array } => {
  const data = new Uint8Array(w * h * 4)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data.set([x % 256, y % 256, 128, alpha], (y * w + x) * 4)
  return { width: w, height: h, data }
}

test('PNG encode → streaming decode round trip, also in 1-byte chunks', async () => {
  const img = gradient(37, 23, 200)
  const png = encodePng(img)
  const r = await downscalePngStream(Readable.from([png]), () => 1)
  assert.deepEqual([r.width, r.height], [37, 23])
  assert.deepEqual([...r.data.subarray(0, 8)], [...img.data.subarray(0, 8)])
  const bytes = [...png].map((b) => Buffer.from([b]))
  const r2 = await downscalePngStream(Readable.from(bytes), () => 1)
  assert.deepEqual(Buffer.from(r2.data), Buffer.from(img.data))
})

test('box downscale: factor from the longest side; averages pixels', async () => {
  assert.equal(factorFor(15000, 15000, 8192), 2)
  assert.equal(factorFor(100, 50, 100), 1)
  const r = await downscalePngStream(Readable.from([encodePng(gradient(100, 40))]), () => 4)
  assert.deepEqual([r.width, r.height], [25, 10])
  // red is x: the first output pixel averages x = 0..3
  assert.equal(r.data[0], 2)
})

test('PNG and BMP files are fit into a byte budget', async () => {
  const d = tmp()
  const p = join(d, 'g.png')
  writeFileSync(p, encodePng(gradient(1200, 900)))
  const r = await downscaleImageFile(p, 'png', 600, 1e9)
  assert.deepEqual([r.width, r.height], [600, 450])
  // BMP 24-bit, bottom-up, 3x2
  const w = 3, h = 2, stride = 12
  const bmp = Buffer.alloc(54 + stride * h)
  bmp.write('BM', 0, 'latin1')
  bmp.writeUInt32LE(bmp.length, 2)
  bmp.writeUInt32LE(54, 10)
  bmp.writeUInt32LE(40, 14)
  bmp.writeInt32LE(w, 18)
  bmp.writeInt32LE(h, 22)
  bmp.writeUInt16LE(1, 26)
  bmp.writeUInt16LE(24, 28)
  bmp[54] = 255 // bottom-left pixel blue (BGR)
  bmp[54 + stride + 2] = 255 // top-left pixel red
  const bp = join(d, 'x.bmp')
  writeFileSync(bp, bmp)
  const rb = await downscaleImageFile(bp, 'bmp', 100, 1e9)
  const back = await downscalePngStream(Readable.from([rb.png]), () => 1)
  assert.deepEqual([...back.data.subarray(0, 3)], [255, 0, 0]) // top-left red
  assert.deepEqual([...back.data.subarray(12, 15)], [0, 0, 255]) // bottom-left blue
})

test('JPEG in memory (vendored jpeg-js)', async () => {
  const { createRequire } = await import('node:module')
  const enc = createRequire(import.meta.url)('../../vendor/jpeg-js/encoder.cjs') as (i: unknown, q: number) => { data: Buffer }
  const jpg = enc(gradient(800, 600), 90).data
  const r = await downscaleImageBytes(Buffer.from(jpg), 'jpeg', 200)
  assert.ok(r)
  assert.deepEqual([r!.width, r!.height], [200, 150])
  assert.equal(r!.bytes[0], 0xff)
  assert.equal(await downscaleImageBytes(Buffer.from(jpg), 'jpeg', 1000), null)
})
