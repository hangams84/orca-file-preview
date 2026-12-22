// Copied from File Preview (plugin/editor/renderers/gimp/sink.ts + bzip2.ts, same author, MIT): bz2 chunks of ROS 1 bags.
import { CoreError } from '../fpcore.ts'
import { loadCore } from '../wasm.ts'
/** Growable output buffer with a hard size cap, shared by the decompressors. */

/** A decoding failure; `code` is a stable identifier, `message` English detail. */
export class DecodeError extends Error {
  constructor(
    readonly code: string,
    message: string
  ) {
    super(message)
    this.name = 'DecodeError'
  }
}

/** Raised when the output would grow past the cap (a decompression bomb or simply too large). */
export class TooLargeError extends DecodeError {
  constructor(readonly cap: number) {
    super('too-large', `the decompressed data exceeds ${cap} bytes`)
  }
}

export class Sink {
  buf: Uint8Array
  pos = 0
  constructor(
    initial: number,
    readonly cap: number
  ) {
    this.buf = new Uint8Array(Math.max(16, Math.min(initial, cap)))
  }
  /** Makes room for `n` more bytes. */
  ensure(n: number): void {
    const need = this.pos + n
    if (need <= this.buf.length) return
    if (need > this.cap) throw new TooLargeError(this.cap)
    let size = this.buf.length
    while (size < need) size = Math.min(this.cap, size * 2)
    const next = new Uint8Array(size)
    next.set(this.buf.subarray(0, this.pos))
    this.buf = next
  }
  push(byte: number): void {
    if (this.pos >= this.buf.length) this.ensure(1)
    this.buf[this.pos++] = byte
  }
  append(bytes: Uint8Array): void {
    this.ensure(bytes.length)
    this.buf.set(bytes, this.pos)
    this.pos += bytes.length
  }
  result(): Uint8Array {
    return this.pos === this.buf.length ? this.buf : this.buf.slice(0, this.pos)
  }
}

/** Runs the Rust kernel (fpcore.wasm) when it is loaded; null means "use the TypeScript code". Its errors
 *  carry the TypeScript code's DecodeError code and message (`code\nmessage`, or `too-large\n<cap>`). */
function viaCore(input: Uint8Array, cap: number): Uint8Array | null {
  const c = loadCore()
  if (!c || !(cap >= 0 && cap <= 0xffffffff)) return null
  try {
    return c.bunzip2(input, cap)
  } catch (e) {
    if (e instanceof CoreError) {
      const nl = e.message.indexOf('\n')
      const code = e.message.slice(0, nl)
      throw code === 'too-large' ? new TooLargeError(cap) : new DecodeError(code, e.message.slice(nl + 1))
    }
    return null // a WebAssembly failure (memory): the TypeScript code takes over
  }
}

/** A small bzip2 decoder (bunzip2): Huffman + MTF + inverse Burrows–Wheeler + the run-length stages,
 *  block CRCs checked, concatenated streams joined. Output is capped (decompression bombs). */

class BitReader {
  private pos = 0
  private buf = 0
  private n = 0
  constructor(private readonly b: Uint8Array) {}
  bits(count: number): number {
    // up to 24 bits at a time keeps the buffer within 32 bits
    while (this.n < count) {
      if (this.pos >= this.b.length) throw new DecodeError('bzip2-truncated', 'unexpected end of the bzip2 data')
      this.buf = ((this.buf << 8) | this.b[this.pos++]) >>> 0
      this.n += 8
    }
    this.n -= count
    return (this.buf >>> this.n) & ((1 << count) - 1)
  }
  bit(): number {
    return this.bits(1)
  }
  /** Drops the bits left in the current byte. */
  align(): void {
    this.n -= this.n % 8
  }
  atEnd(): boolean {
    return this.pos >= this.b.length && this.n < 8
  }
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256)
  for (let i = 0; i < 256; i++) {
    let c = i << 24
    for (let k = 0; k < 8; k++) c = c & 0x80000000 ? (c << 1) ^ 0x04c11db7 : c << 1
    t[i] = c >>> 0
  }
  return t
})()

const MAX_GROUPS = 6
const MAX_CODE_LEN = 20
const GROUP_SIZE = 50

/** Decodes a .bz2 file (one or more concatenated streams). `cap`: the most output bytes accepted. */
export function bunzip2(input: Uint8Array, cap: number): Uint8Array {
  const fast = viaCore(input, cap)
  if (fast) return fast
  const r = new BitReader(input)
  const out = new Sink(Math.min(cap, Math.max(1 << 16, input.length * 4)), cap)
  let streams = 0
  for (;;) {
    // another stream may follow (pbzip2, cat a.bz2 b.bz2); anything else after the first ends the data
    if (r.atEnd()) break
    if (r.bits(8) !== 0x42 || r.bits(8) !== 0x5a || r.bits(8) !== 0x68) {
      if (streams > 0) break
      throw new DecodeError('bzip2-magic', 'not bzip2 data (no "BZh" signature)')
    }
    const level = r.bits(8) - 0x30
    if (level < 1 || level > 9) throw new DecodeError('bzip2-level', 'invalid bzip2 block size')
    const maxBlock = level * 100000
    const tt = new Uint32Array(maxBlock)
    for (;;) {
      const hi = r.bits(24)
      const lo = r.bits(24)
      if (hi === 0x314159 && lo === 0x265359) {
        decodeBlock(r, tt, maxBlock, out)
        continue
      }
      if (hi === 0x177245 && lo === 0x385090) {
        r.bits(16)
        r.bits(16) // combined CRC (the block CRCs are checked)
        r.align()
        break
      }
      throw new DecodeError('bzip2-block', 'damaged bzip2 data (bad block signature)')
    }
    streams++
    if (r.atEnd()) break
  }
  return out.result()
}

function decodeBlock(r: BitReader, tt: Uint32Array, maxBlock: number, out: Sink): void {
  const blockCrc = ((r.bits(16) << 16) | r.bits(16)) >>> 0
  if (r.bit()) throw new DecodeError('bzip2-randomised', 'randomised bzip2 blocks (bzip2 0.9.0) are not supported')
  const origPtr = r.bits(24)

  // symbol map
  const used = r.bits(16)
  const seqToUnseq = new Uint8Array(256)
  let nInUse = 0
  for (let i = 0; i < 16; i++) {
    if (!(used & (0x8000 >> i))) continue
    const bits = r.bits(16)
    for (let j = 0; j < 16; j++) if (bits & (0x8000 >> j)) seqToUnseq[nInUse++] = i * 16 + j
  }
  if (nInUse === 0) throw new DecodeError('bzip2-symbols', 'damaged bzip2 block (no symbols)')
  const alphaSize = nInUse + 2

  const nGroups = r.bits(3)
  if (nGroups < 2 || nGroups > MAX_GROUPS) throw new DecodeError('bzip2-groups', 'damaged bzip2 block (Huffman groups)')
  const nSelectors = r.bits(15)
  if (nSelectors < 1) throw new DecodeError('bzip2-selectors', 'damaged bzip2 block (selectors)')
  const mtfGroups = [0, 1, 2, 3, 4, 5].slice(0, nGroups)
  const selectors = new Uint8Array(nSelectors)
  for (let i = 0; i < nSelectors; i++) {
    let j = 0
    while (r.bit()) {
      if (++j >= nGroups) throw new DecodeError('bzip2-selectors', 'damaged bzip2 block (selector)')
    }
    const v = mtfGroups[j]
    for (; j > 0; j--) mtfGroups[j] = mtfGroups[j - 1]
    mtfGroups[0] = v
    selectors[i] = v
  }

  // Huffman tables (canonical, as bzip2's hbCreateDecodeTables)
  const limits: Int32Array[] = []
  const bases: Int32Array[] = []
  const perms: Int32Array[] = []
  const minLens: number[] = []
  for (let t = 0; t < nGroups; t++) {
    const len = new Uint8Array(alphaSize)
    let curr = r.bits(5)
    for (let i = 0; i < alphaSize; i++) {
      for (;;) {
        if (curr < 1 || curr > MAX_CODE_LEN) throw new DecodeError('bzip2-codes', 'damaged bzip2 block (code lengths)')
        if (!r.bit()) break
        curr += r.bit() ? -1 : 1
      }
      len[i] = curr
    }
    let minLen = 32
    let maxLen = 0
    for (let i = 0; i < alphaSize; i++) {
      if (len[i] > maxLen) maxLen = len[i]
      if (len[i] < minLen) minLen = len[i]
    }
    const perm = new Int32Array(alphaSize)
    const base = new Int32Array(MAX_CODE_LEN + 2)
    const limit = new Int32Array(MAX_CODE_LEN + 2)
    let pp = 0
    for (let i = minLen; i <= maxLen; i++) for (let j = 0; j < alphaSize; j++) if (len[j] === i) perm[pp++] = j
    for (let i = 0; i < alphaSize; i++) base[len[i] + 1]++
    for (let i = 1; i < base.length; i++) base[i] += base[i - 1]
    let vec = 0
    for (let i = minLen; i <= maxLen; i++) {
      vec += base[i + 1] - base[i]
      limit[i] = vec - 1
      vec <<= 1
    }
    for (let i = maxLen + 1; i < limit.length; i++) limit[i] = 0x7fffffff
    for (let i = minLen + 1; i <= maxLen; i++) base[i] = ((limit[i - 1] + 1) << 1) - base[i]
    limits.push(limit)
    bases.push(base)
    perms.push(perm)
    minLens.push(minLen)
  }

  // MTF / RLE2 decode into tt (low byte = symbol)
  const EOB = nInUse + 1
  const mtf = new Uint8Array(256)
  for (let i = 0; i < 256; i++) mtf[i] = i
  const counts = new Int32Array(256)
  let nblock = 0
  let groupPos = 0
  let groupNo = -1
  let limit = limits[0]
  let base = bases[0]
  let perm = perms[0]
  let minLen = minLens[0]
  const nextSym = (): number => {
    if (groupPos === 0) {
      if (++groupNo >= nSelectors) throw new DecodeError('bzip2-selectors', 'damaged bzip2 block (ran out of selectors)')
      groupPos = GROUP_SIZE
      const g = selectors[groupNo]
      limit = limits[g]
      base = bases[g]
      perm = perms[g]
      minLen = minLens[g]
    }
    groupPos--
    let zn = minLen
    let zvec = r.bits(zn)
    while (zvec > limit[zn]) {
      if (++zn > MAX_CODE_LEN) throw new DecodeError('bzip2-huffman', 'damaged bzip2 block (Huffman code)')
      zvec = (zvec << 1) | r.bit()
    }
    const k = zvec - base[zn]
    if (k < 0 || k >= alphaSize) throw new DecodeError('bzip2-huffman', 'damaged bzip2 block (Huffman code)')
    return perm[k]
  }
  let sym = nextSym()
  for (;;) {
    if (sym === EOB) break
    if (sym <= 1) {
      let es = 0
      let n = 1
      do {
        es += sym === 0 ? n : 2 * n
        n <<= 1
        if (n > 1 << 21) throw new DecodeError('bzip2-run', 'damaged bzip2 block (run too long)')
        sym = nextSym()
      } while (sym <= 1)
      const uc = seqToUnseq[mtf[0]]
      if (nblock + es > maxBlock) throw new DecodeError('bzip2-overflow', 'damaged bzip2 block (block too long)')
      counts[uc] += es
      tt.fill(uc, nblock, nblock + es)
      nblock += es
      continue
    }
    const nn = sym - 1
    if (nn >= nInUse) throw new DecodeError('bzip2-symbol', 'damaged bzip2 block (symbol)')
    const v = mtf[nn]
    mtf.copyWithin(1, 0, nn)
    mtf[0] = v
    const uc = seqToUnseq[v]
    if (nblock >= maxBlock) throw new DecodeError('bzip2-overflow', 'damaged bzip2 block (block too long)')
    counts[uc]++
    tt[nblock++] = uc
    sym = nextSym()
  }
  if (origPtr >= nblock) throw new DecodeError('bzip2-origptr', 'damaged bzip2 block (origin pointer)')

  // inverse BWT
  const cftab = new Int32Array(256)
  for (let i = 0, sum = 0; i < 256; i++) {
    cftab[i] = sum
    sum += counts[i]
  }
  for (let i = 0; i < nblock; i++) {
    const uc = tt[i] & 0xff
    tt[cftab[uc]++] |= i << 8
  }

  // walk the permutation, undo the initial run-length stage (4 equal bytes + a count), check the CRC
  let pos = tt[origPtr] >>> 8
  let crc = 0xffffffff
  let last = -1
  let run = 0
  const emit = (byte: number) => {
    out.push(byte)
    crc = ((crc << 8) ^ CRC_TABLE[((crc >>> 24) ^ byte) & 0xff]) >>> 0
  }
  for (let k = 0; k < nblock; k++) {
    const e = tt[pos]
    const ch = e & 0xff
    pos = e >>> 8
    if (run === 4) {
      for (let i = 0; i < ch; i++) emit(last)
      run = 0
      last = -1
      continue
    }
    if (ch === last) run++
    else {
      run = 1
      last = ch
    }
    emit(ch)
  }
  if (((~crc) >>> 0) !== blockCrc) throw new DecodeError('bzip2-crc', 'damaged bzip2 data (block CRC mismatch)')
}
