/** Prusa binary G-code (.bgcode), read after the open-source libbgcode (doc/specifications.md,
 *  core/core.cpp, binarize/binarize.cpp, binarize/meatpack.cpp):
 *  - a 10-byte file header: "GCDE", u32 version (1), u16 checksum type (0 none, 1 CRC32);
 *  - blocks: u16 type, u16 compression, u32 uncompressed size, u32 compressed size (only when
 *    compressed); then the block parameters (u16 encoding; thumbnails u16 format, width, height),
 *    the data and, with CRC32, a u32 over header + parameters + data. All little-endian.
 *  - types: 0 file metadata, 1 G-code, 2 slicer metadata, 3 printer metadata, 4 print metadata,
 *    5 thumbnail; printer firmware adds 6 identity, 7 key, 8 encrypted (skipped, never decoded).
 *  - compression: 0 none, 1 deflate (zlib wrapper), 2 heatshrink 11/4, 3 heatshrink 12/4.
 *  - G-code encoding: 0 none, 1 MeatPack, 2 MeatPack keeping comment lines; metadata: 0 INI
 *    (key=value lines), 1 JSON.
 *  No DOM: unit tests run in Node. */

import { inflateSync } from '../../../vendor/zip.js'

export interface BgThumb { format: 'png' | 'jpg' | 'qoi'; width: number; height: number; data: Uint8Array }
export interface BgcodeInfo {
  version: number
  checksum: 'none' | 'crc32'
  badChecksums: number
  blocks: { type: string; compression: string; encoding?: string; size: number; stored: number }[]
  file: [string, string][]
  printer: [string, string][]
  print: [string, string][]
  slicer: [string, string][]
  thumbnails: BgThumb[]
  warnings: string[]
}

/** Largest block payload accepted (libbgcode uses the same 64 MiB limit). */
const MAX_BLOCK = 64 * 1024 * 1024
const MAX_BLOCK_LIST = 100_000
const BLOCK_TYPES = ['file-metadata', 'gcode', 'slicer-metadata', 'printer-metadata', 'print-metadata', 'thumbnail', 'identity', 'key', 'encrypted']
const PARAM_SIZES = [2, 2, 2, 2, 2, 6, 3, 2, 3]
const COMPRESSIONS = ['none', 'deflate', 'heatshrink-11-4', 'heatshrink-12-4']
const GCODE_ENCODINGS = ['none', 'meatpack', 'meatpack-comments']
const META_ENCODINGS = ['ini', 'json']
const THUMB_FORMATS: BgThumb['format'][] = ['png', 'jpg', 'qoi']

const fail = (reason: string): never => { throw new Error('bgcode: ' + reason) }

export function isBgcode(head: Uint8Array): boolean {
  return head.length >= 4 && head[0] === 0x47 && head[1] === 0x43 && head[2] === 0x44 && head[3] === 0x45
}

// ------------------------------------------------------------------------------------------------ CRC32

let crcTable: Int32Array | null = null
function crc32(parts: Uint8Array[]): number {
  if (!crcTable) {
    crcTable = new Int32Array(256)
    for (let n = 0; n < 256; n++) {
      let c = n
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
      crcTable[n] = c
    }
  }
  const t = crcTable
  let c = -1
  for (const p of parts) for (let i = 0; i < p.length; i++) c = t[(c ^ p[i]) & 0xff] ^ (c >>> 8)
  return (c ^ -1) >>> 0
}

// ------------------------------------------------------------------------------------------------ decompression

/** Heatshrink (window 2^w, lookahead 2^4) decoder: MSB-first bits; tag 1 = 8-bit literal, tag 0 =
 *  back-reference (w-bit offset - 1, 4-bit count - 1) into a zero-initialised window. Output must
 *  be exactly `size` bytes; zero bits padding the last byte are ignored. */
export function heatshrinkDecode(src: Uint8Array, size: number, w: number, lookahead = 4): Uint8Array {
  const out = new Uint8Array(size)
  const total = src.length * 8
  let bit = 0
  let o = 0
  const need = 1 + w + lookahead
  if (w < 4 || lookahead < 1 || lookahead >= w || w + lookahead > 16) fail('bad heatshrink parameters')
  while (true) {
    if (total - bit < 9) break // not even a literal left: padding
    const tagged = (src[bit >>> 3] >>> (7 - (bit & 7))) & 1
    bit++
    if (tagged) {
      // literal: 8 bits
      const i = bit >>> 3, s = bit & 7
      const v = s === 0 ? src[i] : ((src[i] << s) | (src[i + 1] >>> (8 - s))) & 0xff
      bit += 8
      if (o >= size) fail('heatshrink stream longer than declared')
      out[o++] = v
    } else {
      if (total - bit < need - 1) break
      // w + lookahead ≤ 16 bits starting anywhere in a byte fit in a 24-bit window
      const i = bit >>> 3
      const win = (src[i] << 16) | ((src[i + 1] ?? 0) << 8) | (src[i + 2] ?? 0)
      const v = (win >>> (24 - (bit & 7) - (need - 1))) & ((1 << (need - 1)) - 1)
      bit += need - 1
      const index = (v >>> lookahead) + 1
      const count = (v & ((1 << lookahead) - 1)) + 1
      if (o + count > size) fail('heatshrink stream longer than declared')
      for (let k = 0; k < count; k++, o++) out[o] = o >= index ? out[o - index] : 0
    }
  }
  if (o !== size) fail(`heatshrink stream ends after ${o} of ${size} bytes`)
  return out
}

/** zlib (RFC 1950) inflate capped at the declared size; checks the header and the Adler-32. */
function zlibDecode(src: Uint8Array, size: number): Uint8Array {
  if (size === 0 && src.length === 0) return new Uint8Array(0)
  if (src.length < 6) fail('deflate stream too short')
  const cmf = src[0], flg = src[1]
  if ((cmf & 0x0f) !== 8 || ((cmf << 8) | flg) % 31 !== 0) fail('bad zlib header')
  if (flg & 0x20) fail('zlib preset dictionary not supported')
  // one spare byte reveals a stream longer than declared; the vendored inflater never grows `out`
  const out = new Uint8Array(size + 1)
  let res: Uint8Array
  try { res = inflateSync(src.subarray(2, src.length - 4), { out }) } catch { return fail('deflate data is damaged or longer than declared') }
  if (res.length !== size) fail(`deflate output ${res.length > size ? 'exceeds' : 'is shorter than'} the declared ${size} bytes`)
  let a = 1, b = 0
  for (let i = 0; i < size;) {
    const end = Math.min(size, i + 5552)
    for (; i < end; i++) { a += res[i]; b += a }
    a %= 65521; b %= 65521
  }
  const n = src.length
  const want = ((src[n - 4] << 24) | (src[n - 3] << 16) | (src[n - 2] << 8) | src[n - 1]) >>> 0
  if ((((b << 16) | a) >>> 0) !== want) fail('deflate Adler-32 mismatch')
  return res.subarray(0, size)
}

// ------------------------------------------------------------------------------------------------ MeatPack

const MP_CHARS = new Uint8Array([48, 49, 50, 51, 52, 53, 54, 55, 56, 57, 46, 32, 10, 71, 88, 0])
// in no-spaces mode the space code stands for 'E'
const MP_CHARS_NOSPACE = MP_CHARS.map((c) => (c === 32 ? 69 : c))
// X Y Z E F I J R S G P W H C A: parameters a space is put back in front of on G lines
const MP_PARAM = new Uint8Array(256)
for (const c of 'XYZEFIJRSGPWHCA') MP_PARAM[c.charCodeAt(0)] = 1

/** MeatPack decoder, a literal port of libbgcode's MeatPack::unbinarize (state per block):
 *  0xFF 0xFF <cmd> switches packing (251 on, 250 off, 249 reset), no-spaces mode (247 on, 246 off);
 *  packed bytes carry two 4-bit codes (low first, 0b1111 = a full byte follows); in no-spaces
 *  mode code 0b1011 is 'E'. Spaces are put back before parameters on lines starting with 'G'
 *  until a space or newline is seen, and runs of newlines collapse to one, as libbgcode does. */
export function meatpackDecode(src: Uint8Array): Uint8Array {
  let buf = new Uint8Array(Math.max(64, src.length * 2 + 16))
  let n = 0
  let unbinarizing = false, cmdActive = false
  let table = MP_CHARS
  let charBuf = 0, cmdCount = 0, queue = 0
  let addSpace = false
  const pending = new Uint8Array(4)
  const len = src.length

  for (let i = 0; i < len; i++) {
    const byte = src[i]
    if (byte === 0xff) {
      if (cmdCount > 0) { cmdActive = true; cmdCount = 0 } else cmdCount++
      continue
    }
    if (cmdActive) {
      if (byte === 251) unbinarizing = true
      else if (byte === 250 || byte === 249) unbinarizing = false
      else if (byte === 247) table = MP_CHARS_NOSPACE
      else if (byte === 246) table = MP_CHARS
      cmdActive = false
      continue
    }
    let pc = 0
    // a single 0xFF before a data byte is data itself (the "both full-width" marker)
    for (let q = cmdCount > 0 ? 0 : 1; q < 2; q++) {
      const c = q === 0 ? 0xff : byte
      if (!unbinarizing) pending[pc++] = c
      else if (queue > 0) {
        pending[pc++] = c
        if (charBuf > 0) { pending[pc++] = charBuf; charBuf = 0 }
        queue--
      } else {
        const lo = c & 0x0f, hi = c >>> 4
        if (lo === 0x0f) {
          queue++
          if (hi === 0x0f) queue++
          else charBuf = table[hi]
        } else {
          const c0 = table[lo]
          pending[pc++] = c0
          if (c0 !== 10) {
            if (hi === 0x0f) queue++
            else pending[pc++] = table[hi]
          }
        }
      }
    }
    cmdCount = 0
    if (pc === 0) continue
    if (n + 2 * pc > buf.length) { const nb = new Uint8Array(buf.length * 2 + 16); nb.set(buf.subarray(0, n)); buf = nb }
    for (let k = 0; k < pc; k++) {
      const ch = pending[k]
      const last = n === 0 ? 10 : buf[n - 1]
      if (ch === 71 && last === 10) addSpace = true // a 'G' starting a line
      else {
        if (ch === 10 || ch === 32) addSpace = false
        else if (addSpace && MP_PARAM[ch] === 1) buf[n++] = 32
      }
      if (ch !== 10 || n === 0 || buf[n - 1] !== 10) buf[n++] = ch
    }
  }
  return buf.subarray(0, n)
}

// ------------------------------------------------------------------------------------------------ blocks

const utf8 = new TextDecoder('utf-8')

function parseIni(bytes: Uint8Array): [string, string][] {
  const out: [string, string][] = []
  for (const line of utf8.decode(bytes).split('\n')) {
    const eq = line.indexOf('=')
    if (eq >= 0) out.push([line.slice(0, eq), line.slice(eq + 1).replace(/\r$/, '')])
  }
  return out
}

function parseJsonMeta(bytes: Uint8Array): [string, string][] {
  const text = utf8.decode(bytes)
  try {
    const v: unknown = JSON.parse(text)
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      return Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, typeof x === 'string' ? x : JSON.stringify(x)])
    }
  } catch { /* shown raw below */ }
  return [['json', text]]
}

interface Header { type: number; compression: number; size: number; stored: number; headerSize: number; paramSize: number }

/** Parses a block header at `p`; null when there are not enough bytes for it. */
function blockHeader(b: Uint8Array, p: number): Header | null {
  if (p + 8 > b.length) return null
  const dv = new DataView(b.buffer, b.byteOffset + p)
  const type = dv.getUint16(0, true)
  const compression = dv.getUint16(2, true)
  const size = dv.getUint32(4, true)
  let stored = size, headerSize = 8
  if (compression !== 0) {
    if (p + 12 > b.length) return null
    stored = dv.getUint32(8, true)
    headerSize = 12
  }
  return { type, compression, size, stored, headerSize, paramSize: PARAM_SIZES[type] ?? -1 }
}

interface Ctx {
  info: BgcodeInfo
  crc: boolean
  crcWarned: boolean
  /** False once the caller has all the G-code it wants: G-code blocks are then skipped. */
  wantGcode: boolean
}

function newInfo(version: number, crc: boolean): BgcodeInfo {
  return { version, checksum: crc ? 'crc32' : 'none', badChecksums: 0, blocks: [], file: [], printer: [], print: [], slicer: [], thumbnails: [], warnings: [] }
}

function readFileHeader(b: Uint8Array): { version: number; crc: boolean } {
  if (b.length < 10) fail('file too short for a header')
  if (!isBgcode(b)) fail('not a binary G-code file (no GCDE signature)')
  const dv = new DataView(b.buffer, b.byteOffset, 10)
  const version = dv.getUint32(4, true)
  const cs = dv.getUint16(8, true)
  if (version === 0) fail('invalid version 0')
  if (cs > 1) fail(`unknown checksum type ${cs}`)
  return { version, crc: cs === 1 }
}

/** Validates a block header; returns the total block length or a reason it cannot be read. */
function blockLength(h: Header, crc: boolean): number | string {
  if (h.paramSize < 0) return `unknown block type ${h.type}`
  if (h.size > MAX_BLOCK || h.stored > MAX_BLOCK) return `block of ${Math.max(h.size, h.stored)} bytes exceeds the 64 MiB limit`
  return h.headerSize + h.paramSize + h.stored + (crc ? 4 : 0)
}

/** Decodes one complete block (`blk` holds exactly the bytes from its header on); returns G-code
 *  text for G-code blocks. Throws Error('bgcode: …') on damage. */
function decodeBlock(ctx: Ctx, h: Header, blk: Uint8Array): string | null {
  const info = ctx.info
  const params = blk.subarray(h.headerSize, h.headerSize + h.paramSize)
  const data = blk.subarray(h.headerSize + h.paramSize, h.headerSize + h.paramSize + h.stored)
  const typeName = BLOCK_TYPES[h.type]
  const pv = new DataView(params.buffer, params.byteOffset, params.length)
  const encodingNum = h.paramSize >= 2 ? pv.getUint16(0, true) : 0
  let encoding: string | undefined
  if (h.type === 1) encoding = GCODE_ENCODINGS[encodingNum] ?? `unknown-${encodingNum}`
  else if (h.type === 0 || (h.type >= 2 && h.type <= 4)) encoding = META_ENCODINGS[encodingNum] ?? `unknown-${encodingNum}`
  const entry: BgcodeInfo['blocks'][number] = { type: typeName, compression: COMPRESSIONS[h.compression] ?? `unknown-${h.compression}`, size: h.size, stored: h.stored }
  if (encoding !== undefined) entry.encoding = encoding
  if (info.blocks.length < MAX_BLOCK_LIST) info.blocks.push(entry)
  else if (info.blocks.length === MAX_BLOCK_LIST) { info.blocks.push({ type: '…', compression: '', size: 0, stored: 0 }); info.warnings.push(`block list cut at ${MAX_BLOCK_LIST} entries`) }

  if (ctx.crc) {
    const end = blk.length - 4
    const want = (blk[end] | (blk[end + 1] << 8) | (blk[end + 2] << 16) | (blk[end + 3] << 24)) >>> 0
    if (crc32([blk.subarray(0, end)]) !== want) {
      info.badChecksums++
      if (!ctx.crcWarned) { ctx.crcWarned = true; info.warnings.push('CRC32 mismatch: the file is damaged (decoded anyway)') }
    }
  }

  if (h.type >= 6) {
    if (!info.warnings.includes('signed or encrypted blocks are skipped')) info.warnings.push('signed or encrypted blocks are skipped')
    return null
  }
  if (h.type === 1 && !ctx.wantGcode) return null
  if (h.compression > 3) fail(`unknown compression ${h.compression}`)

  const raw = h.compression === 0 ? data
    : h.compression === 1 ? zlibDecode(data, h.size)
    : h.size === 0 && data.length === 0 ? new Uint8Array(0)
    : heatshrinkDecode(data, h.size, h.compression === 2 ? 11 : 12)

  switch (h.type) {
    case 1: {
      if (encodingNum > 2) fail(`unknown G-code encoding ${encodingNum}`)
      return utf8.decode(encodingNum === 0 ? raw : meatpackDecode(raw))
    }
    case 5: {
      const format = THUMB_FORMATS[encodingNum]
      if (!format) { info.warnings.push(`thumbnail of unknown format ${encodingNum} skipped`); return null }
      info.thumbnails.push({ format, width: pv.getUint16(2, true), height: pv.getUint16(4, true), data: raw.slice() })
      return null
    }
    default: {
      if (encodingNum > 1) { info.warnings.push(`metadata of unknown encoding ${encodingNum} skipped`); return null }
      const pairs = encodingNum === 0 ? parseIni(raw) : parseJsonMeta(raw)
      const dst = h.type === 0 ? info.file : h.type === 2 ? info.slicer : h.type === 3 ? info.printer : info.print
      dst.push(...pairs)
      return null
    }
  }
}

const reason = (e: unknown): string => (e instanceof Error ? e.message : String(e)).replace(/^bgcode: /, '')

/** Whole file in memory. Throws Error('bgcode: <reason>') when the file header is invalid; a
 *  damaged/truncated later block stops reading, adds a warning and returns what was decoded. */
export function readBgcode(bytes: Uint8Array, opts?: { maxGcodeChars?: number }): BgcodeInfo & { gcode: string; truncated: boolean } {
  const { version, crc } = readFileHeader(bytes)
  const info = newInfo(version, crc)
  if (version > 1) info.warnings.push(`version ${version} is newer than the known version 1`)
  const max = opts?.maxGcodeChars ?? Infinity
  const ctx: Ctx = { info, crc, crcWarned: false, wantGcode: max > 0 }
  const parts: string[] = []
  let chars = 0
  let truncated = false
  let p = 10
  while (p < bytes.length) {
    const h = blockHeader(bytes, p)
    if (!h) { info.warnings.push(`truncated block header at byte ${p}`); break }
    const len = blockLength(h, crc)
    if (typeof len === 'string') { info.warnings.push(`${len} at byte ${p}; reading stopped`); break }
    if (p + len > bytes.length) { info.warnings.push(`block at byte ${p} is truncated; reading stopped`); break }
    let text: string | null
    try { text = decodeBlock(ctx, h, bytes.subarray(p, p + len)) } catch (e) { info.warnings.push(`block at byte ${p}: ${reason(e)}; reading stopped`); break }
    if (text !== null) {
      if (chars + text.length > max) {
        let cut = text.slice(0, max - chars)
        const nl = cut.lastIndexOf('\n')
        if (nl >= 0) cut = cut.slice(0, nl + 1)
        parts.push(cut)
        chars += cut.length
        truncated = true
        ctx.wantGcode = false
      } else {
        parts.push(text)
        chars += text.length
      }
    } else if (h.type === 1 && !ctx.wantGcode) truncated = true
    p += len
  }
  return { ...info, gcode: parts.join(''), truncated }
}

/** Ranged/streaming: reads block by block through `read(offset, length)` (file of `size` bytes),
 *  calls onGcode with each decoded G-code block's text in order (await it), never holding more
 *  than one block. */
export async function streamBgcode(read: (offset: number, length: number) => Promise<Uint8Array>, size: number,
  onGcode: (text: string) => void | Promise<void>, signal?: AbortSignal): Promise<BgcodeInfo> {
  const check = (): void => {
    if (signal?.aborted) throw signal.reason instanceof Error ? signal.reason : new DOMException('Aborted', 'AbortError')
  }
  check()
  const head = await read(0, Math.min(10, size))
  const { version, crc } = readFileHeader(head)
  const info = newInfo(version, crc)
  if (version > 1) info.warnings.push(`version ${version} is newer than the known version 1`)
  const ctx: Ctx = { info, crc, crcWarned: false, wantGcode: true }
  let p = 10
  while (p < size) {
    check()
    const hb = await read(p, Math.min(12, size - p))
    const h = blockHeader(hb, 0)
    if (!h) { info.warnings.push(`truncated block header at byte ${p}`); break }
    const len = blockLength(h, crc)
    if (typeof len === 'string') { info.warnings.push(`${len} at byte ${p}; reading stopped`); break }
    if (p + len > size) { info.warnings.push(`block at byte ${p} is truncated; reading stopped`); break }
    const blk = await read(p, len)
    if (blk.length < len) { info.warnings.push(`block at byte ${p} could not be read in full; reading stopped`); break }
    check()
    let text: string | null
    try { text = decodeBlock(ctx, h, blk.length === len ? blk : blk.subarray(0, len)) } catch (e) { info.warnings.push(`block at byte ${p}: ${reason(e)}; reading stopped`); break }
    if (text !== null) await onGcode(text)
    p += len
  }
  return info
}
