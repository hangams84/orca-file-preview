// Parity of the Large File extension's image downscaling on the Rust core (rust/fpcore/src/boxscale.rs) with
// its TypeScript code (largefile-plugin/worker/lib/image.ts): streamed PNG (every colour type, bit depth and
// filter, palettes with tRNS, truncated images, small stream chunks), BMP (8/24/32 bit, both row orders),
// JPEG rows and the PNG encoder's scanlines. Registered by tools/rust-parity.mjs.
import { mkdirSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { crc32, deflateSync } from 'node:zlib'

function rand(n, seed = 1) {
  const b = new Uint8Array(n)
  let x = seed >>> 0 || 1
  for (let i = 0; i < n; i++) {
    x ^= x << 13
    x ^= x >>> 17
    x ^= x << 5
    b[i] = x & 255
  }
  return b
}

function chunk(type, data) {
  const b = Buffer.alloc(12 + data.length)
  b.writeUInt32BE(data.length, 0)
  b.write(type, 4, 'latin1')
  Buffer.from(data).copy(b, 8)
  b.writeUInt32BE(crc32(b.subarray(4, 8 + data.length)) >>> 0, 8 + data.length)
  return b
}

const CH = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }

/** A PNG with random scanline bytes and filter types (`filters`: list cycled per row), `rows` rows of data. */
function png(w, h, depth, ct, { seed = 1, filters = [0, 1, 2, 3, 4], rows = h, palette = null, trns = null, level = 1 } = {}) {
  const stride = Math.ceil((w * CH[ct] * depth) / 8)
  const data = rand((stride + 1) * rows, seed)
  for (let y = 0; y < rows; y++) data[y * (stride + 1)] = filters[y % filters.length]
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(w, 0)
  ihdr.writeUInt32BE(h, 4)
  ihdr[8] = depth
  ihdr[9] = ct
  const parts = [Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr)]
  if (palette) parts.push(chunk('PLTE', palette))
  if (trns) parts.push(chunk('tRNS', trns))
  const z = deflateSync(data, { level })
  // two IDAT chunks
  parts.push(chunk('IDAT', z.subarray(0, z.length >> 1)), chunk('IDAT', z.subarray(z.length >> 1)), chunk('IEND', new Uint8Array(0)))
  return Buffer.concat(parts)
}

function bmp(w, h, bits, { topDown = false, seed = 3 } = {}) {
  const stride = Math.ceil((w * bits) / 32) * 4
  const palSize = bits === 8 ? 1024 : 0
  const off = 54 + palSize
  const b = Buffer.alloc(off + stride * h)
  b.write('BM', 0, 'latin1')
  b.writeUInt32LE(b.length, 2)
  b.writeUInt32LE(off, 10)
  b.writeUInt32LE(40, 14)
  b.writeInt32LE(w, 18)
  b.writeInt32LE(topDown ? -h : h, 22)
  b.writeUInt16LE(1, 26)
  b.writeUInt16LE(bits, 28)
  b.writeUInt32LE(0, 30)
  Buffer.from(rand(palSize + stride * h, seed)).copy(b, 54)
  // some fully transparent 32-bit pixels (alpha 0 reads as 255)
  if (bits === 32) for (let i = off + 3; i < b.length; i += 28) b[i] = 0
  return b
}

const pieces = (b, size) => {
  const out = []
  for (let i = 0; i < b.length; i += size) out.push(b.subarray(i, i + size))
  return out
}

export default ({ register, imp, ROOT }) => {
  register('lfimage', async () => {
    const I = await imp('largefile-plugin/worker/lib/image.ts')
    const require = createRequire(join(ROOT, 'largefile-plugin/worker/lib/image.ts'))
    const jpegEncode = require('../../vendor/jpeg-js/encoder.cjs')
    const tmp = join(ROOT, '.orca', 'rust-parity-tmp')
    mkdirSync(tmp, { recursive: true })
    const cases = []
    const stream = async (bytes, f, size = 1 << 20) => {
      const r = await I.downscalePngStream(Readable.from(pieces(bytes, size)), () => f)
      return r
    }
    const pal = (n) => rand(n * 3, 42)
    const kinds = [
      [0, 1],
      [0, 2],
      [0, 4],
      [0, 8],
      [0, 16],
      [2, 8],
      [2, 16],
      [3, 1],
      [3, 2],
      [3, 4],
      [3, 8],
      [4, 8],
      [4, 16],
      [6, 8],
      [6, 16]
    ]
    for (const [ct, depth] of kinds) {
      for (const [w, h, f] of [
        [37, 29, 1],
        [37, 29, 2],
        [64, 64, 3],
        [5, 41, 7],
        [1, 1, 1]
      ]) {
        const opts = ct === 3 ? { palette: pal(1 << Math.min(depth, 8)), trns: rand(5, 7) } : {}
        const b = png(w, h, depth, ct, { seed: w * 7 + h + depth, ...opts })
        cases.push({ name: `png ct ${ct} depth ${depth} ${w}×${h} /${f}`, bytes: 0, time: false, run: () => stream(b, f) })
      }
      const b = png(50, 40, depth, ct, { seed: 11, ...(ct === 3 ? { palette: pal(3) } : {}) })
      cases.push({ name: `png ct ${ct} depth ${depth} small chunks /3`, bytes: 0, time: false, run: () => stream(b, 3, 97) })
      const t = png(50, 40, depth, ct, { seed: 12, rows: 33 })
      cases.push({ name: `png ct ${ct} depth ${depth} truncated /4`, bytes: 0, time: false, run: () => stream(t, 4, 333) })
    }
    // damaged zlib data: a bad checksum after the last row, a broken block in the middle
    const bad = png(30, 30, 8, 2, { seed: 8 })
    const idat2 = bad.lastIndexOf(Buffer.from('IEND')) - 4 - 4 // CRC of the second IDAT
    const badEnd = Buffer.from(bad)
    badEnd[idat2 - 2] ^= 0xff
    cases.push({ name: 'png damaged checksum', bytes: 0, time: false, run: () => stream(badEnd, 2) })
    const badMid = Buffer.from(bad)
    for (let i = 60; i < 80; i++) badMid[i] ^= 0x5a
    cases.push({ name: 'png damaged data', bytes: 0, time: false, run: () => stream(badMid, 2, 50) })
    cases.push({ name: 'png palette without PLTE', bytes: 0, time: false, run: () => stream(png(20, 20, 8, 3, { seed: 5 }), 2) })
    cases.push({ name: 'png invalid filter types', bytes: 0, time: false, run: () => stream(png(20, 20, 8, 2, { filters: [5, 0, 255, 4] }), 2) })
    cases.push({ name: 'png only Paeth / Up / Average', bytes: 0, time: false, run: () => stream(png(33, 21, 16, 6, { filters: [4, 2, 3] }), 2) })
    // BMP files
    let k = 0
    const bmpFile = (b) => {
      const p = join(tmp, `t${k++}.bmp`)
      writeFileSync(p, b)
      return p
    }
    for (const bits of [8, 24, 32])
      for (const [w, h, f] of [
        [37, 29, 1],
        [37, 29, 2],
        [64, 63, 4],
        [3, 17, 5]
      ])
        for (const topDown of [false, true]) {
          const p = bmpFile(bmp(w, h, bits, { topDown, seed: w + h + bits }))
          cases.push({ name: `bmp ${bits} bit ${w}×${h} /${f}${topDown ? ' top-down' : ''}`, bytes: 0, time: false, run: () => I.downscaleBmp(p, () => f) })
        }
    const cut = bmp(40, 40, 24)
    const pcut = bmpFile(cut.subarray(0, cut.length - 1000))
    cases.push({ name: 'bmp 24 bit truncated /3', bytes: 0, time: false, run: () => I.downscaleBmp(pcut, () => 3) })
    // encodePng and the in-memory paths
    const opaque = rand(37 * 23 * 4, 9)
    for (let i = 3; i < opaque.length; i += 4) opaque[i] = 255
    cases.push({ name: 'encodePng opaque', bytes: 0, time: false, run: () => I.encodePng({ width: 37, height: 23, data: opaque }) })
    cases.push({ name: 'encodePng with alpha', bytes: 0, time: false, run: () => I.encodePng({ width: 37, height: 23, data: rand(37 * 23 * 4, 10) }) })
    const jw = 301
    const jh = 203
    const jpg = Buffer.from(jpegEncode({ width: jw, height: jh, data: rand(jw * jh * 4, 13) }, 90).data)
    cases.push({ name: 'jpeg 301×203 → 100', bytes: 0, time: false, run: () => I.downscaleImageBytes(jpg, 'jpeg', 100) })
    cases.push({ name: 'png bytes 300×200 → 64', bytes: 0, time: false, run: () => I.downscaleImageBytes(png(300, 200, 8, 6, { seed: 2 }), 'png', 64) })

    // timing: large images
    const bigPng = png(4000, 3000, 8, 2, { seed: 21, filters: [1, 2, 4, 0, 3], level: 0 })
    cases.push({ name: 'png RGB 4000×3000 /2 (with inflate)', bytes: 4000 * 3000 * 3, run: () => stream(bigPng, 2) })
    const bigPngA = png(4000, 3000, 8, 6, { seed: 22, filters: [4], level: 0 })
    cases.push({ name: 'png RGBA 4000×3000 Paeth /4 (with inflate)', bytes: 4000 * 3000 * 4, run: () => stream(bigPngA, 4) })
    const bigBmp = bmpFile(bmp(4000, 3000, 24, { seed: 23 }))
    cases.push({ name: 'bmp 24 bit 4000×3000 /2 (with file reads)', bytes: 4000 * 3000 * 3, run: () => I.downscaleBmp(bigBmp, () => 2) })
    const rast = rand(2000 * 2000 * 4, 24)
    for (let i = 3; i < rast.length; i += 4) rast[i] = 255
    cases.push({ name: 'encodePng 2000×2000 (with zlib)', bytes: rast.length, run: () => I.encodePng({ width: 2000, height: 2000, data: rast }) })
    const bigJpg = Buffer.from(jpegEncode({ width: 3000, height: 2000, data: rand(3000 * 2000 * 4, 25) }, 80).data)
    cases.push({ name: 'jpeg 3000×2000 → 1000 (with jpeg-js)', bytes: 3000 * 2000 * 4, run: () => I.downscaleImageBytes(bigJpg, 'jpeg', 1000) })
    return cases
  })
}
