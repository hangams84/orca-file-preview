import { assert, test } from 'orca/testing'
import { lz4Block, lz4CompressBlock, lz4CompressFrame, lz4Frame, xxh32 } from './lz4.ts'

test('xxHash32 matches the reference values', () => {
  assert.equal(xxh32(new Uint8Array(0)), 0x02cc5d05)
  assert.equal(xxh32(new TextEncoder().encode('abc')), 0x32d153ff)
  // the LZ4 frame header checksum of FLG 0x60 BD 0x70 is the second byte of xxh32
  assert.equal((xxh32(Uint8Array.of(0x60, 0x70)) >>> 8) & 255, 0x73)
})

test('the block compressor round-trips repetitive, random and tiny data', () => {
  const repetitive = new Uint8Array(300000)
  for (let i = 0; i < repetitive.length; i++) repetitive[i] = (i % 97) ^ (i >> 12)
  const random = new Uint8Array(70000)
  let x = 12345
  for (let i = 0; i < random.length; i++) random[i] = (x = (Math.imul(x, 1103515245) + 12345) >>> 0) >>> 24
  for (const src of [repetitive, random, new Uint8Array(0), Uint8Array.of(1, 2, 3), new Uint8Array(13).fill(7), new Uint8Array(100000)]) {
    const c = lz4CompressBlock(src)
    assert.deepEqual(lz4Block(c, src.length), src)
  }
  assert.ok(lz4CompressBlock(repetitive).length < repetitive.length / 4)
})

test('frames: several blocks, stored blocks for incompressible data', () => {
  const big = new Uint8Array(9 << 20)
  for (let i = 0; i < big.length; i++) big[i] = (i * 7) & 0xff
  const f = lz4CompressFrame(big)
  assert.deepEqual(Array.from(f.subarray(0, 4)), [0x04, 0x22, 0x4d, 0x18])
  assert.deepEqual(lz4Frame(f, big.length), big)
  const noise = new Uint8Array(5000)
  let x = 7
  for (let i = 0; i < noise.length; i++) noise[i] = (x = (Math.imul(x, 1664525) + 1013904223) >>> 0) >>> 24
  assert.deepEqual(lz4Frame(lz4CompressFrame(noise)), noise)
})
