/** LZ4 decompression: the block format and the frame format (magic 0x184D2204) used by ROS1 bag chunks
 *  (roslz4) and MCAP chunks. Linked and independent blocks, optional checksums (not verified), skippable
 *  frames, concatenated frames. Output is capped (decompression bombs). */

import { core, CoreError } from '../../core/fpcore.ts'

/** Runs the Rust kernel (fpcore.wasm) when it is loaded; null means "use the TypeScript code". */
function viaCore(run: (c: NonNullable<ReturnType<typeof core>>) => Uint8Array): Uint8Array | null {
  const c = core()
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
