// Copied from File Preview (plugin/editor/renderers/ros/lz4.ts, same author, MIT); the compressor at the end is new.
/** LZ4 decompression: the block format and the frame format (magic 0x184D2204) used by ROS1 bag chunks
 *  (roslz4) and MCAP chunks. Linked and independent blocks, optional checksums (not verified), skippable
 *  frames, concatenated frames. Output is capped (decompression bombs).
 *  Every function runs in fpcore.wasm (the Rust core) when it loads; this code is the fallback. */

import { CoreError, type FpCore } from '../fpcore.ts'
import { loadCore } from '../wasm.ts'

/** Runs the Rust kernel when the core is available; null means "use the TypeScript code". */
function viaCore<T>(run: (c: FpCore) => T): T | null {
  const c = loadCore()
  if (!c) return null
  try {
    return run(c)
  } catch (e) {
    if (e instanceof CoreError) throw new Lz4Error(e.message)
    return null // a WebAssembly failure (memory): the TypeScript code takes over
  }
}

export class Lz4Error extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'Lz4Error'
  }
}

/** A growable output buffer; back-references read from everything written so far. */
class Out {
  buf: Uint8Array
  n = 0
  constructor(
    size: number,
    readonly cap: number
  ) {
    this.buf = new Uint8Array(Math.max(16, Math.min(size, cap)))
  }
  ensure(more: number): void {
    const need = this.n + more
    if (need <= this.buf.length) return
    if (need > this.cap) throw new Lz4Error(`lz4: output larger than ${this.cap} bytes`)
    let size = this.buf.length * 2
    while (size < need) size *= 2
    const b = new Uint8Array(Math.min(size, this.cap))
    b.set(this.buf.subarray(0, this.n))
    this.buf = b
  }
}

/** Decodes one LZ4 block `src` into `out` (appending). */
function block(src: Uint8Array, out: Out): void {
  let i = 0
  const end = src.length
  while (i < end) {
    const token = src[i++]
    let lit = token >>> 4
    if (lit === 15) {
      let b: number
      do {
        if (i >= end) throw new Lz4Error('lz4: truncated literal length')
        b = src[i++]
        lit += b
      } while (b === 255)
    }
    if (i + lit > end) throw new Lz4Error('lz4: truncated literals')
    out.ensure(lit)
    out.buf.set(src.subarray(i, i + lit), out.n)
    out.n += lit
    i += lit
    if (i >= end) break // the last sequence has literals only
    if (i + 2 > end) throw new Lz4Error('lz4: truncated match offset')
    const offset = src[i] | (src[i + 1] << 8)
    i += 2
    if (offset === 0 || offset > out.n) throw new Lz4Error('lz4: invalid match offset')
    let len = token & 15
    if (len === 15) {
      let b: number
      do {
        if (i >= end) throw new Lz4Error('lz4: truncated match length')
        b = src[i++]
        len += b
      } while (b === 255)
    }
    len += 4
    out.ensure(len)
    const buf = out.buf
    let from = out.n - offset
    let to = out.n
    if (offset >= len) {
      buf.copyWithin(to, from, from + len)
    } else {
      // overlapping copy (run-length style)
      for (let k = 0; k < len; k++) buf[to++] = buf[from++]
    }
    out.n += len
  }
}

/** Decodes a raw LZ4 block. `size`: expected output size (a hint; the output grows as needed). */
export function lz4Block(src: Uint8Array, size = src.length * 4, cap = 1 << 30): Uint8Array {
  const fast = viaCore((c) => c.lz4Block(src, size, cap))
  if (fast) return fast
  const out = new Out(size, cap)
  block(src, out)
  return out.buf.subarray(0, out.n)
}

const MAGIC = 0x184d2204

/** Decodes LZ4 frame data (one or more frames). `size`: the decompressed size when known. */
export function lz4Frame(src: Uint8Array, size = src.length * 4, cap = 1 << 30): Uint8Array {
  const fast = viaCore((c) => c.lz4Frame(src, size, cap))
  if (fast) return fast
  const out = new Out(size || src.length * 4, cap)
  const dv = new DataView(src.buffer, src.byteOffset, src.byteLength)
  let i = 0
  let frames = 0
  while (i + 4 <= src.length) {
    const magic = dv.getUint32(i, true)
    if ((magic & 0xfffffff0) === 0x184d2a50) {
      // skippable frame
      if (i + 8 > src.length) break
      i += 8 + dv.getUint32(i + 4, true)
      continue
    }
    if (magic !== MAGIC) {
      if (frames > 0) break
      throw new Lz4Error('lz4: not an LZ4 frame (bad magic number)')
    }
    i += 4
    if (i + 3 > src.length) throw new Lz4Error('lz4: truncated frame header')
    const flg = src[i]
    if (flg >> 6 !== 1) throw new Lz4Error('lz4: unsupported frame version')
    const blockChecksum = (flg & 0x10) !== 0
    const contentSize = (flg & 0x08) !== 0
    const contentChecksum = (flg & 0x04) !== 0
    const dictId = (flg & 0x01) !== 0
    if (dictId) throw new Lz4Error('lz4: frames with a dictionary are not supported')
    i += 2 + (contentSize ? 8 : 0) + 1 // FLG, BD, [size], HC
    for (;;) {
      if (i + 4 > src.length) throw new Lz4Error('lz4: truncated block')
      const word = dv.getUint32(i, true)
      i += 4
      if (word === 0) break
      const len = word & 0x7fffffff
      if (i + len > src.length) throw new Lz4Error('lz4: truncated block data')
      const data = src.subarray(i, i + len)
      if (word & 0x80000000) {
        out.ensure(len)
        out.buf.set(data, out.n)
        out.n += len
      } else block(data, out)
      i += len + (blockChecksum ? 4 : 0)
    }
    if (contentChecksum) i += 4
    frames++
  }
  if (!frames) throw new Lz4Error('lz4: no frame')
  return out.buf.subarray(0, out.n)
}

// ---------------------------------------------------------------------------------------------
// Compression (for the MCAP chunks the worker writes): a greedy single-pass block compressor with
// a 64 K-entry hash table, framed as LZ4 frames with independent blocks and a correct header checksum.

const P1 = 2654435761
const P2 = 2246822519
const P3 = 3266489917
const P4 = 668265263
const P5 = 374761393
const rotl = (x: number, r: number): number => (x << r) | (x >>> (32 - r))
const rd32 = (b: Uint8Array, i: number): number => (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24)) >>> 0

/** xxHash32 (the LZ4 frame format's checksum). */
export function xxh32(b: Uint8Array, seed = 0): number {
  const fast = viaCore((c) => c.xxh32(b, seed))
  if (fast !== null) return fast
  const n = b.length
  let i = 0
  let h: number
  const round = (acc: number, x: number): number => Math.imul(rotl((acc + Math.imul(x, P2)) | 0, 13), P1)
  if (n >= 16) {
    let v1 = (seed + P1 + P2) | 0
    let v2 = (seed + P2) | 0
    let v3 = seed | 0
    let v4 = (seed - P1) | 0
    while (i <= n - 16) {
      v1 = round(v1, rd32(b, i))
      v2 = round(v2, rd32(b, i + 4))
      v3 = round(v3, rd32(b, i + 8))
      v4 = round(v4, rd32(b, i + 12))
      i += 16
    }
    h = (rotl(v1, 1) + rotl(v2, 7) + rotl(v3, 12) + rotl(v4, 18)) | 0
  } else h = (seed + P5) | 0
  h = (h + n) | 0
  while (i + 4 <= n) {
    h = Math.imul(rotl((h + Math.imul(rd32(b, i), P3)) | 0, 17), P4)
    i += 4
  }
  while (i < n) {
    h = Math.imul(rotl((h + Math.imul(b[i], P5)) | 0, 11), P1)
    i++
  }
  h ^= h >>> 15
  h = Math.imul(h, P2)
  h ^= h >>> 13
  h = Math.imul(h, P3)
  h ^= h >>> 16
  return h >>> 0
}

const MIN_MATCH = 4
const LAST_LITERALS = 5
const MF_LIMIT = 12
const HASH_LOG = 16
const table = new Int32Array(1 << HASH_LOG)

/** Compresses one LZ4 block; answers the compressed bytes. */
export function lz4CompressBlock(src: Uint8Array): Uint8Array {
  const fast = viaCore((c) => c.lz4CompressBlock(src))
  if (fast) return fast
  const n = src.length
  const out = new Uint8Array(n + Math.ceil(n / 255) + 16)
  let o = 0
  let anchor = 0
  const lengthBytes = (len: number): void => {
    while (len >= 255) {
      out[o++] = 255
      len -= 255
    }
    out[o++] = len
  }
  if (n >= MF_LIMIT + 1) {
    table.fill(-1)
    const matchLimit = n - LAST_LITERALS
    const ipLimit = n - MF_LIMIT
    let ip = 0
    while (ip < ipLimit) {
      const seq = rd32(src, ip)
      const h = Math.imul(seq, 2654435761) >>> (32 - HASH_LOG)
      const ref = table[h]
      table[h] = ip
      if (ref < 0 || ip - ref > 65535 || rd32(src, ref) !== seq) {
        ip += 1 + ((ip - anchor) >>> 6)
        continue
      }
      let len = MIN_MATCH
      while (ip + len < matchLimit && src[ref + len] === src[ip + len]) len++
      const lit = ip - anchor
      const ml = len - MIN_MATCH
      out[o++] = (Math.min(lit, 15) << 4) | Math.min(ml, 15)
      if (lit >= 15) lengthBytes(lit - 15)
      out.set(src.subarray(anchor, ip), o)
      o += lit
      const off = ip - ref
      out[o++] = off & 255
      out[o++] = off >>> 8
      if (ml >= 15) lengthBytes(ml - 15)
      ip += len
      anchor = ip
      if (ip - 2 >= 0 && ip - 2 < ipLimit) table[Math.imul(rd32(src, ip - 2), 2654435761) >>> (32 - HASH_LOG)] = ip - 2
    }
  }
  const lit = n - anchor
  out[o++] = Math.min(lit, 15) << 4
  if (lit >= 15) lengthBytes(lit - 15)
  out.set(src.subarray(anchor), o)
  o += lit
  return out.subarray(0, o)
}

/** Compresses `src` into one LZ4 frame (independent 4 MB blocks, no checksums but the header's). */
export function lz4CompressFrame(src: Uint8Array): Uint8Array {
  const fast = viaCore((c) => c.lz4CompressFrame(src))
  if (fast) return fast
  const BLOCK = 4 << 20
  const parts: Uint8Array[] = []
  const head = new Uint8Array(7)
  new DataView(head.buffer).setUint32(0, MAGIC, true)
  head[4] = 0x60 // version 01, independent blocks
  head[5] = 0x70 // 4 MB blocks
  head[6] = (xxh32(head.subarray(4, 6)) >>> 8) & 255
  parts.push(head)
  let total = 7
  for (let i = 0; i < src.length; i += BLOCK) {
    const raw = src.subarray(i, Math.min(src.length, i + BLOCK))
    const c = lz4CompressBlock(raw)
    const stored = c.length >= raw.length
    const body = stored ? raw : c
    const size = new Uint8Array(4)
    new DataView(size.buffer).setUint32(0, (body.length | (stored ? 0x80000000 : 0)) >>> 0, true)
    parts.push(size, stored ? raw.slice() : body.slice())
    total += 4 + body.length
  }
  parts.push(new Uint8Array(4)) // end mark
  total += 4
  const out = new Uint8Array(total)
  let p = 0
  for (const x of parts) {
    out.set(x, p)
    p += x.length
  }
  return out
}
