// Binary G-code (.bgcode) writer for synthetic samples, after the open-source libbgcode
// (doc/specifications.md, binarize/binarize.cpp, binarize/meatpack.cpp). It writes what the slicer
// that introduced the format writes by default, as far as the published code tells:
//  - file header "GCDE", version 1, checksum type 1 (CRC32) or 0;
//  - file metadata, printer metadata, thumbnails, print metadata, slicer metadata, then G-code blocks
//    of at most 64 KiB of source text each, cut at line ends;
//  - metadata INI-encoded (key=value\n); file and printer metadata stored, print and slicer metadata
//    deflated (zlib wrapper) whenever the G-code is compressed; thumbnails stored;
//  - G-code compressed with heatshrink (window 11 or 12 bits, lookahead 4) or deflate, and MeatPack-
//    encoded keeping comment lines (encoding 2) with the no-spaces mode on, exactly as MPBinarizer does.
//
//   import { encodeBgcode } from './print/bgcode-encode.mjs'
//   encodeBgcode({ gcode, file, printer, print, slicer, thumbnails, compression, meatpack, checksum })
//     file/printer/print/slicer: [key, value][]; thumbnails: { format: 'png'|'jpg'|'qoi', width, height, data }[]
//     compression: 'none' | 'deflate' | 'heatshrink11' | 'heatshrink12'; meatpack: boolean (or 'strip' for
//     MeatPack without comments, encoding 1); checksum: boolean
import { deflateSync } from 'node:zlib'

const enc = new TextEncoder()
const COMPRESSION = { none: 0, deflate: 1, heatshrink11: 2, heatshrink12: 3 }
const FORMAT = { png: 0, jpg: 1, qoi: 2 }

// ------------------------------------------------------------------------------------------------ CRC32

const CRC = new Int32Array(256)
for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; CRC[n] = c }
export function crc32(bytes) {
  let c = -1
  for (let i = 0; i < bytes.length; i++) c = CRC[(c ^ bytes[i]) & 0xff] ^ (c >>> 8)
  return (c ^ -1) >>> 0
}

// ------------------------------------------------------------------------------------------------ heatshrink

/** Heatshrink encoder (window 2^w bytes, lookahead 2^l): greedy longest match over hash chains,
 *  back-references only for matches longer than the break-even point (1 + w + l) / 8 bytes, as the
 *  reference encoder decides. MSB-first bits, the last byte padded with zero bits. */
export function heatshrinkEncode(src, w = 12, l = 4) {
  const out = new Uint8Array(Math.ceil(src.length * 9 / 8) + 8)
  let o = 0, acc = 0, nbits = 0
  const put = (value, bits) => {
    acc = (acc << bits) | value
    nbits += bits
    while (nbits >= 8) { nbits -= 8; out[o++] = (acc >>> nbits) & 0xff }
    acc &= (1 << nbits) - 1
  }
  const window = 1 << w, maxLen = 1 << l
  const minLen = Math.floor((1 + w + l) / 8) + 1
  const HB = 1 << 15
  const head = new Int32Array(HB).fill(-1)
  const prev = new Int32Array(src.length)
  const hash = (i) => ((src[i] << 10) ^ (src[i + 1] << 5) ^ src[i + 2]) & (HB - 1)
  const insert = (i) => { if (i + 2 < src.length) { const h = hash(i); prev[i] = head[h]; head[h] = i } }
  let i = 0
  while (i < src.length) {
    let best = 0, bestOff = 0
    if (i + minLen <= src.length && i + 2 < src.length) {
      const limit = Math.min(maxLen, src.length - i)
      let cand = head[hash(i)]
      let chain = 256
      while (cand >= 0 && i - cand <= window && chain-- > 0) {
        let n = 0
        while (n < limit && src[cand + n] === src[i + n]) n++
        if (n > best) { best = n; bestOff = i - cand; if (n === limit) break }
        cand = prev[cand]
      }
    }
    if (best >= minLen) {
      put(0, 1)
      put(bestOff - 1, w)
      put(best - 1, l)
      for (let k = 0; k < best; k++) insert(i + k)
      i += best
    } else {
      put(1, 1)
      put(src[i], 8)
      insert(i)
      i++
    }
  }
  if (nbits > 0) out[o++] = (acc << (8 - nbits)) & 0xff
  return out.slice(0, o)
}

// ------------------------------------------------------------------------------------------------ MeatPack

const MP_VALUES = { '0': 0, '1': 1, '2': 2, '3': 3, '4': 4, '5': 5, '6': 6, '7': 7, '8': 8, '9': 9, '.': 10, ' ': 11, '\n': 12, 'G': 13, 'X': 14 }
const SIGNAL = 0xff, ENABLE_PACKING = 251, RESET_ALL = 249, DISABLE_PACKING = 250, ENABLE_NO_SPACES = 247

const ltrimEmpty = (s) => { const m = s.search(/[^ \t]/); return m < 0 ? '' : s.slice(m) }
const trimSt = (s) => s.replace(/^[ \t]+/, '').replace(/[ \t]+$/, '')

function compactLine(line) {
  let r = line.replace(/e/g, 'E').replace(/x/g, 'X').replace(/g/g, 'G').replace(/ /g, '')
  if (r.includes('*')) {
    r = r.replace(/\*/g, '')
    let cs = 0
    for (const ch of r) cs ^= ch.charCodeAt(0) & 0xff
    r += '*' + cs
  }
  return r + '\n'
}

/** MeatPack encoder: a port of libbgcode's MPBinarizer with the no-spaces flag (always set by the
 *  binarizer) and, for encoding 1, the remove-comments flag. Lines are UTF-16 strings of byte-sized
 *  characters (latin1). Returns null when a line holds 0xFF, which MeatPack cannot carry. */
function meatpackEncode(text, removeComments) {
  const dst = []
  const cmd = (c) => dst.push(SIGNAL, SIGNAL, c)
  const packable = (c) => c !== ' ' && (c === 'E' || MP_VALUES[c] !== undefined)
  const value = (c) => (c === 'E' ? 11 : c === '\0' ? 15 : MP_VALUES[c])
  cmd(ENABLE_PACKING)
  cmd(ENABLE_NO_SPACES)
  let binarizing = true
  const lines = text.match(/[^\n]*\n|[^\n]+$/g) ?? []
  for (const line of lines) {
    if (!line.length) continue
    const trimmed = ltrimEmpty(line)
    if (!removeComments && trimmed[0] === ';') {
      if (line.includes('\xff')) return null
      if (binarizing) { cmd(DISABLE_PACKING); binarizing = false }
      for (let k = 0; k < line.length; k++) dst.push(line.charCodeAt(k))
      continue
    }
    if (!trimmed.length || trimmed[0] === ';' || trimmed[0] === '\n' || trimmed[0] === '\r' || line.length < 2) continue
    const semi = line.indexOf(';')
    let mod = trimSt(semi >= 0 ? line.slice(0, semi) : line)
    if (!mod.length) continue
    const g = mod.indexOf('G')
    if (g === 0 && g + 1 < mod.length && mod[1] >= '0' && mod[1] <= '9') {
      const num = parseInt(mod.slice(1), 10)
      if (num <= 3) mod = compactLine(mod)
    }
    if (!mod.endsWith('\n')) mod += '\n'
    if (mod.includes('\xff')) return null
    const tmp = []
    for (let k = 0; k < mod.length; k += 2) {
      const c1 = mod[k], c2 = k === mod.length - 1 ? '\n' : mod[k + 1]
      const p1 = packable(c1), p2 = packable(c2)
      const pack = (lo, hi) => ((value(hi) & 0xf) << 4) | (value(lo) & 0xf)
      if (p1) {
        if (p2) tmp.push(pack(c1, c2))
        else tmp.push(pack(c1, '\0'), c2.charCodeAt(0))
      } else if (p2) tmp.push(pack('\0', c2), c1.charCodeAt(0))
      else tmp.push(0xff, c1.charCodeAt(0), c2.charCodeAt(0))
    }
    if (!binarizing && tmp.length) { cmd(ENABLE_PACKING); binarizing = true }
    for (const b of tmp) dst.push(b)
  }
  if (removeComments) cmd(RESET_ALL)
  return Uint8Array.from(dst)
}

// ------------------------------------------------------------------------------------------------ blocks

function compress(data, compression) {
  if (compression === 1) return new Uint8Array(deflateSync(data))
  if (compression === 2) return heatshrinkEncode(data, 11, 4)
  if (compression === 3) return heatshrinkEncode(data, 12, 4)
  return data
}

function block(type, compression, params, data, checksum) {
  const stored = compression ? compress(data, compression) : data
  const hs = compression ? 12 : 8
  const out = new Uint8Array(hs + params.length + stored.length + (checksum ? 4 : 0))
  const dv = new DataView(out.buffer)
  dv.setUint16(0, type, true)
  dv.setUint16(2, compression, true)
  dv.setUint32(4, data.length, true)
  if (compression) dv.setUint32(8, stored.length, true)
  out.set(params, hs)
  out.set(stored, hs + params.length)
  if (checksum) dv.setUint32(out.length - 4, crc32(out.subarray(0, out.length - 4)), true)
  return out
}

const u16s = (...v) => { const b = new Uint8Array(v.length * 2); const dv = new DataView(b.buffer); v.forEach((x, i) => dv.setUint16(i * 2, x, true)); return b }
const ini = (pairs) => enc.encode(pairs.map(([k, v]) => `${k}=${v}\n`).join(''))

/** Splits G-code text into chunks of at most `max` bytes, cut after a newline when possible. */
function chunks(text, max = 65536) {
  const out = []
  let start = 0
  while (start < text.length) {
    let end = Math.min(text.length, start + max)
    if (end < text.length) { const nl = text.lastIndexOf('\n', end - 1); if (nl >= start) end = nl + 1 }
    out.push(text.slice(start, end))
    start = end
  }
  return out
}

export function encodeBgcode({ gcode = '', file = [], printer = [], print = [], slicer = [], thumbnails = [], compression = 'heatshrink12', meatpack = true, checksum = true }) {
  const c = COMPRESSION[compression]
  if (c === undefined) throw new Error('unknown compression ' + compression)
  const metaC = c === 0 ? 0 : 1
  const parts = [new Uint8Array([0x47, 0x43, 0x44, 0x45, 1, 0, 0, 0, checksum ? 1 : 0, 0])]
  if (file.length) parts.push(block(0, 0, u16s(0), ini(file), checksum))
  parts.push(block(3, 0, u16s(0), ini(printer), checksum))
  for (const t of thumbnails) parts.push(block(5, 0, u16s(FORMAT[t.format], t.width, t.height), t.data, checksum))
  parts.push(block(4, metaC, u16s(0), ini(print), checksum))
  parts.push(block(2, metaC, u16s(0), ini(slicer), checksum))
  // G-code: UTF-8 bytes, handled byte-wise (latin1 view) by MeatPack like the C++ code does
  const bytes = Buffer.from(gcode, 'utf8').toString('latin1')
  const encoding = meatpack === 'strip' ? 1 : meatpack ? 2 : 0
  for (const text of chunks(bytes)) {
    let data = encoding ? meatpackEncode(text, encoding === 1) : null
    if (encoding && !data) throw new Error('G-code holds a 0xFF byte, which MeatPack cannot encode')
    if (!data) data = new Uint8Array(Buffer.from(text, 'latin1'))
    parts.push(block(1, c, u16s(encoding), data, checksum))
  }
  const total = parts.reduce((n, p) => n + p.length, 0)
  const out = new Uint8Array(total)
  let p = 0
  for (const part of parts) { out.set(part, p); p += part.length }
  return out
}
