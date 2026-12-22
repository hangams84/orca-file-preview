/** A small .xz decoder: the xz container (stream header, blocks, index, footer) with the LZMA2 filter
 *  (and the delta filter), written after the LZMA SDK's reference decoder (LzmaSpec). Branch/call/jump
 *  (BCJ) filters are refused. Output is capped (decompression bombs). */
import { core, CoreError } from '../../core/fpcore.ts'
import { DecodeError, Sink, TooLargeError } from './sink.ts'

/** Runs the Rust decoder (fpcore.wasm) when it is loaded; null means "use the TypeScript code". Its
 *  errors come back as `code<TAB>message` and become the same DecodeError / TooLargeError. */
function viaCore(b: Uint8Array, cap: number): Uint8Array | null {
  const c = core()
  if (!c || !Number.isInteger(cap) || cap < 0 || cap > 0xffffffff) return null
  try {
    return c.xzDecode(b, cap)
  } catch (e) {
    if (!(e instanceof CoreError)) return null // a WebAssembly failure (memory): the TypeScript code takes over
    const tab = e.message.indexOf('\t')
    const code = e.message.slice(0, tab)
    if (code === 'too-large') throw new TooLargeError(cap)
    throw new DecodeError(code, e.message.slice(tab + 1))
  }
}

const PROB_INIT = 1024

class RangeDecoder {
  range = 0xffffffff
  code = 0
  pos: number
  constructor(
    private readonly b: Uint8Array,
    start: number,
    private readonly end: number
  ) {
    this.pos = start
    if (this.byte() !== 0) throw new DecodeError('xz-range', 'damaged LZMA data (range coder)')
    for (let i = 0; i < 4; i++) this.code = ((this.code << 8) | this.byte()) >>> 0
    if (this.code === this.range) throw new DecodeError('xz-range', 'damaged LZMA data (range coder)')
  }
  private byte(): number {
    if (this.pos >= this.end) throw new DecodeError('xz-truncated', 'unexpected end of the LZMA data')
    return this.b[this.pos++]
  }
  bit(probs: Uint16Array, i: number): number {
    const p = probs[i]
    const bound = (this.range >>> 11) * p
    let bit: number
    if (this.code < bound) {
      this.range = bound
      probs[i] = p + ((2048 - p) >>> 5)
      bit = 0
    } else {
      this.code = (this.code - bound) >>> 0
      this.range = (this.range - bound) >>> 0
      probs[i] = p - (p >>> 5)
      bit = 1
    }
    if (this.range < 0x1000000) {
      this.range = (this.range << 8) >>> 0
      this.code = ((this.code << 8) | this.byte()) >>> 0
    }
    return bit
  }
  direct(count: number): number {
    let res = 0
    for (; count > 0; count--) {
      this.range >>>= 1
      let bit = 0
      if (this.code >= this.range) {
        this.code = (this.code - this.range) >>> 0
        bit = 1
      }
      res = ((res << 1) | bit) >>> 0
      if (this.range < 0x1000000) {
        this.range = (this.range << 8) >>> 0
        this.code = ((this.code << 8) | this.byte()) >>> 0
      }
    }
    return res
  }
  tree(probs: Uint16Array, base: number, bits: number): number {
    let m = 1
    for (let i = 0; i < bits; i++) m = (m << 1) + this.bit(probs, base + m)
    return m - (1 << bits)
  }
  reverse(probs: Uint16Array, base: number, bits: number): number {
    let m = 1
    let sym = 0
    for (let i = 0; i < bits; i++) {
      const bit = this.bit(probs, base + m)
      m = (m << 1) + bit
      sym |= bit << i
    }
    return sym
  }
}

class LenDecoder {
  choice = new Uint16Array(2)
  low = new Uint16Array(16 << 3)
  mid = new Uint16Array(16 << 3)
  high = new Uint16Array(256)
  reset(): void {
    this.choice.fill(PROB_INIT)
    this.low.fill(PROB_INIT)
    this.mid.fill(PROB_INIT)
    this.high.fill(PROB_INIT)
  }
  decode(rc: RangeDecoder, posState: number): number {
    if (!rc.bit(this.choice, 0)) return rc.tree(this.low, posState << 3, 3)
    if (!rc.bit(this.choice, 1)) return 8 + rc.tree(this.mid, posState << 3, 3)
    return 16 + rc.tree(this.high, 0, 8)
  }
}

/** LZMA state carried across LZMA2 chunks. The output buffer is the dictionary. */
class Lzma {
  lc = 0
  lp = 0
  pb = 0
  literal = new Uint16Array(0x300)
  isMatch = new Uint16Array(12 << 4)
  isRep = new Uint16Array(12)
  isRepG0 = new Uint16Array(12)
  isRepG1 = new Uint16Array(12)
  isRepG2 = new Uint16Array(12)
  isRep0Long = new Uint16Array(12 << 4)
  posSlot = new Uint16Array(4 << 6)
  posDecoders = new Uint16Array(115)
  align = new Uint16Array(16)
  len = new LenDecoder()
  repLen = new LenDecoder()
  state = 0
  rep0 = 0
  rep1 = 0
  rep2 = 0
  rep3 = 0
  /** Output position where the current dictionary starts (distances may not reach before it). */
  dictStart = 0

  setProps(byte: number): void {
    if (byte > 224) throw new DecodeError('xz-props', 'damaged LZMA2 data (properties)')
    this.lc = byte % 9
    byte = (byte / 9) | 0
    this.lp = byte % 5
    this.pb = (byte / 5) | 0
    if (this.lc + this.lp > 4) throw new DecodeError('xz-props', 'damaged LZMA2 data (lc + lp > 4)')
    const n = 0x300 << (this.lc + this.lp)
    if (this.literal.length !== n) this.literal = new Uint16Array(n)
  }
  resetState(): void {
    this.literal.fill(PROB_INIT)
    this.isMatch.fill(PROB_INIT)
    this.isRep.fill(PROB_INIT)
    this.isRepG0.fill(PROB_INIT)
    this.isRepG1.fill(PROB_INIT)
    this.isRepG2.fill(PROB_INIT)
    this.isRep0Long.fill(PROB_INIT)
    this.posSlot.fill(PROB_INIT)
    this.posDecoders.fill(PROB_INIT)
    this.align.fill(PROB_INIT)
    this.len.reset()
    this.repLen.reset()
    this.state = 0
    this.rep0 = this.rep1 = this.rep2 = this.rep3 = 0
  }

  /** Decodes exactly `size` bytes of one LZMA2 chunk into `out`. */
  chunk(rc: RangeDecoder, out: Sink, size: number): void {
    out.ensure(size)
    const o = out.buf
    let pos = out.pos
    const end = pos + size
    const pbMask = (1 << this.pb) - 1
    const lpMask = (1 << this.lp) - 1
    const lc = this.lc
    let { state, rep0, rep1, rep2, rep3 } = this
    const dictStart = this.dictStart
    while (pos < end) {
      const posState = (pos - dictStart) & pbMask
      if (!rc.bit(this.isMatch, (state << 4) + posState)) {
        const prev = pos > dictStart ? o[pos - 1] : 0
        const base = 0x300 * ((((pos - dictStart) & lpMask) << lc) + (prev >>> (8 - lc)))
        let sym = 1
        if (state >= 7) {
          if (pos - rep0 - 1 < dictStart) throw new DecodeError('xz-distance', 'damaged LZMA data (distance)')
          let match = o[pos - rep0 - 1]
          while (sym < 0x100) {
            const mbit = (match >>> 7) & 1
            match <<= 1
            const bit = rc.bit(this.literal, base + ((1 + mbit) << 8) + sym)
            sym = (sym << 1) | bit
            if (mbit !== bit) break
          }
        }
        while (sym < 0x100) sym = (sym << 1) | rc.bit(this.literal, base + sym)
        o[pos++] = sym & 0xff
        state = state < 4 ? 0 : state < 10 ? state - 3 : state - 6
        continue
      }
      let len: number
      if (rc.bit(this.isRep, state)) {
        if (pos === dictStart) throw new DecodeError('xz-rep', 'damaged LZMA data (repeat at start)')
        if (!rc.bit(this.isRepG0, state)) {
          if (!rc.bit(this.isRep0Long, (state << 4) + posState)) {
            state = state < 7 ? 9 : 11
            if (pos - rep0 - 1 < dictStart) throw new DecodeError('xz-distance', 'damaged LZMA data (distance)')
            o[pos] = o[pos - rep0 - 1]
            pos++
            continue
          }
        } else {
          let dist: number
          if (!rc.bit(this.isRepG1, state)) dist = rep1
          else {
            if (!rc.bit(this.isRepG2, state)) dist = rep2
            else {
              dist = rep3
              rep3 = rep2
            }
            rep2 = rep1
          }
          rep1 = rep0
          rep0 = dist
        }
        len = this.repLen.decode(rc, posState)
        state = state < 7 ? 8 : 11
      } else {
        rep3 = rep2
        rep2 = rep1
        rep1 = rep0
        len = this.len.decode(rc, posState)
        state = state < 7 ? 7 : 10
        // distance
        const lenState = len < 3 ? len : 3
        const slot = rc.tree(this.posSlot, lenState << 6, 6)
        if (slot < 4) rep0 = slot
        else {
          const numDirect = (slot >>> 1) - 1
          let dist = ((2 | (slot & 1)) << numDirect) >>> 0
          if (slot < 14) dist = (dist + rc.reverse(this.posDecoders, dist - slot, numDirect)) >>> 0
          else {
            dist = (dist + ((rc.direct(numDirect - 4) << 4) >>> 0)) >>> 0
            dist = (dist + rc.reverse(this.align, 0, 4)) >>> 0
          }
          if (dist === 0xffffffff) throw new DecodeError('xz-marker', 'damaged LZMA2 data (end marker inside a chunk)')
          rep0 = dist
        }
      }
      len += 2
      const from = pos - rep0 - 1
      if (from < dictStart) throw new DecodeError('xz-distance', 'damaged LZMA data (distance)')
      if (pos + len > end) throw new DecodeError('xz-length', 'damaged LZMA data (match past the chunk)')
      if (rep0 + 1 >= len) {
        o.copyWithin(pos, from, from + len)
        pos += len
      } else for (let i = 0; i < len; i++) o[pos++] = o[from + i]
    }
    this.state = state
    this.rep0 = rep0
    this.rep1 = rep1
    this.rep2 = rep2
    this.rep3 = rep3
    out.pos = pos
  }
}

/** Decodes LZMA2 data at b[start..end); returns where it stopped (after the end byte 0x00). */
function lzma2(b: Uint8Array, start: number, end: number, out: Sink): number {
  const lz = new Lzma()
  let p = start
  let needDictReset = true
  let needProps = true
  for (;;) {
    if (p >= end) throw new DecodeError('xz-truncated', 'unexpected end of the LZMA2 data')
    const control = b[p++]
    if (control === 0) return p
    if (control === 1 || control === 2) {
      if (control === 1) {
        lz.dictStart = out.pos
        needDictReset = false
      } else if (needDictReset) throw new DecodeError('xz-dict', 'damaged LZMA2 data (no dictionary reset)')
      if (p + 2 > end) throw new DecodeError('xz-truncated', 'unexpected end of the LZMA2 data')
      const size = ((b[p] << 8) | b[p + 1]) + 1
      p += 2
      if (p + size > end) throw new DecodeError('xz-truncated', 'unexpected end of the LZMA2 data')
      out.append(b.subarray(p, p + size))
      p += size
      continue
    }
    if (control < 0x80) throw new DecodeError('xz-control', 'damaged LZMA2 data (control byte)')
    if (p + 4 > end) throw new DecodeError('xz-truncated', 'unexpected end of the LZMA2 data')
    const unpacked = ((control & 0x1f) * 65536 + (b[p] << 8) + b[p + 1]) + 1
    const packed = ((b[p + 2] << 8) | b[p + 3]) + 1
    p += 4
    const reset = (control >>> 5) & 3
    if (reset === 3) {
      lz.dictStart = out.pos
      needDictReset = false
    } else if (needDictReset) throw new DecodeError('xz-dict', 'damaged LZMA2 data (no dictionary reset)')
    if (reset >= 2) {
      if (p >= end) throw new DecodeError('xz-truncated', 'unexpected end of the LZMA2 data')
      lz.setProps(b[p++])
      needProps = false
    } else if (needProps) throw new DecodeError('xz-props', 'damaged LZMA2 data (no properties)')
    if (reset >= 1) lz.resetState()
    if (p + packed > end) throw new DecodeError('xz-truncated', 'unexpected end of the LZMA2 data')
    const rc = new RangeDecoder(b, p, p + packed)
    lz.chunk(rc, out, unpacked)
    p += packed
  }
}

function varint(b: Uint8Array, p: { i: number }, end: number): number {
  let v = 0
  let mul = 1
  for (let n = 0; n < 9; n++) {
    if (p.i >= end) throw new DecodeError('xz-truncated', 'unexpected end of the xz data')
    const byte = b[p.i++]
    v += (byte & 0x7f) * mul
    if (!(byte & 0x80)) return v
    mul *= 128
  }
  throw new DecodeError('xz-varint', 'damaged xz data (integer)')
}

const XZ_MAGIC = [0xfd, 0x37, 0x7a, 0x58, 0x5a, 0x00]
const CHECK_SIZE = [0, 4, 4, 4, 8, 8, 8, 16, 16, 16, 32, 32, 32, 64, 64, 64]

export function isXz(b: Uint8Array): boolean {
  return XZ_MAGIC.every((v, i) => b[i] === v)
}

/** Decodes an .xz file (concatenated streams and stream padding allowed). */
export function unxz(b: Uint8Array, cap: number): Uint8Array {
  const fast = viaCore(b, cap)
  if (fast) return fast
  const out = new Sink(Math.min(cap, Math.max(1 << 16, b.length * 4)), cap)
  let p = 0
  let streams = 0
  while (p < b.length) {
    // stream padding: zero bytes in multiples of four
    if (streams > 0 && b[p] === 0) {
      p++
      continue
    }
    if (p + 12 > b.length || !XZ_MAGIC.every((v, i) => b[p + i] === v)) {
      if (streams > 0) break
      throw new DecodeError('xz-magic', 'not xz data (no xz signature)')
    }
    const checkType = b[p + 7] & 0x0f
    if (b[p + 6] !== 0 || b[p + 7] & 0xf0) throw new DecodeError('xz-flags', 'unsupported xz stream flags')
    p += 12
    // blocks until the index (whose first byte is 0x00)
    for (;;) {
      if (p >= b.length) throw new DecodeError('xz-truncated', 'unexpected end of the xz data')
      if (b[p] === 0) break
      const headerSize = (b[p] + 1) * 4
      const hEnd = p + headerSize
      if (hEnd > b.length) throw new DecodeError('xz-truncated', 'unexpected end of the xz data')
      const flags = b[p + 1]
      const q = { i: p + 2 }
      if (flags & 0x40) varint(b, q, hEnd) // compressed size
      if (flags & 0x80) varint(b, q, hEnd) // uncompressed size
      const nFilters = (flags & 3) + 1
      const filters: { id: number; props: Uint8Array }[] = []
      for (let f = 0; f < nFilters; f++) {
        const id = varint(b, q, hEnd)
        const size = varint(b, q, hEnd)
        if (q.i + size > hEnd) throw new DecodeError('xz-header', 'damaged xz block header')
        filters.push({ id, props: b.subarray(q.i, q.i + size) })
        q.i += size
      }
      const last = filters[filters.length - 1]
      if (last.id !== 0x21) throw new DecodeError('xz-filter', `unsupported xz filter 0x${last.id.toString(16)} (only LZMA2 and delta)`)
      for (const f of filters.slice(0, -1)) {
        if (f.id !== 0x03) throw new DecodeError('xz-filter', `unsupported xz filter 0x${f.id.toString(16)} (only LZMA2 and delta)`)
      }
      p = hEnd
      const blockStart = out.pos
      p = lzma2(b, p, b.length, out)
      // delta filters run after LZMA2 on decode, innermost (last before LZMA2) first
      for (let f = filters.length - 2; f >= 0; f--) undelta(out.buf, blockStart, out.pos, (filters[f].props[0] ?? 0) + 1)
      while (p % 4) p++ // block padding (relative to the stream start, which is 4-aligned)
      p += CHECK_SIZE[checkType]
    }
    // index: skip it with its records, then the 12-byte footer
    const q = { i: p + 1 }
    const records = varint(b, q, b.length)
    for (let r = 0; r < records; r++) {
      varint(b, q, b.length)
      varint(b, q, b.length)
    }
    p = q.i
    while (p % 4) p++
    p += 4 // index CRC32
    p += 12 // stream footer
    if (p > b.length) throw new DecodeError('xz-truncated', 'unexpected end of the xz data')
    streams++
  }
  return out.result()
}

function undelta(buf: Uint8Array, start: number, end: number, distance: number): void {
  for (let i = start + distance; i < end; i++) buf[i] = (buf[i] + buf[i - distance]) & 0xff
}
