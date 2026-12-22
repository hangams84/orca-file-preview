/** Block-compressed texture decoders (BC1-BC7, the DirectX/OpenGL S3TC, RGTC and BPTC families).
 *  Each decodes one 4×4 block into 16 RGBA pixels; `decodeBlocks` walks a whole surface.
 *  Bit layouts follow the D3D11 / ARB_texture_compression_bptc specifications. The BPTC tables
 *  (partitions, anchor indices, BC6H endpoint bit packings) are the specification's data, laid out as
 *  in Pillow's public-domain (CC0) BcnDecode.c; interpolation and rounding follow that decoder too, so
 *  its output can serve as the reference in the unit tests. */

import { core } from '../../core/fpcore.ts'

export type BcFormat = 'bc1' | 'bc2' | 'bc3' | 'bc4' | 'bc4s' | 'bc5' | 'bc5s' | 'bc6h' | 'bc6hs' | 'bc7'

export const BLOCK_BYTES: Record<BcFormat, number> = {
  bc1: 8,
  bc2: 16,
  bc3: 16,
  bc4: 8,
  bc4s: 8,
  bc5: 16,
  bc5s: 16,
  bc6h: 16,
  bc6hs: 16,
  bc7: 16
}

// ---------------------------------------------------------------------------------------------
// BC1-BC3 (DXT1-DXT5)

function rgb565(v: number, out: Uint8Array, o: number): void {
  const r = (v >> 11) & 31
  const g = (v >> 5) & 63
  const b = v & 31
  out[o] = (r << 3) | (r >> 2)
  out[o + 1] = (g << 2) | (g >> 4)
  out[o + 2] = (b << 3) | (b >> 2)
  out[o + 3] = 255
}

const pal = new Uint8Array(16)

/** BC1 colour part at `s[p..p+8]`. `fourColour`: BC2/BC3 always interpolate four colours. */
function colourBlock(s: Uint8Array, p: number, out: Uint8Array, fourColour: boolean): void {
  const c0 = s[p] | (s[p + 1] << 8)
  const c1 = s[p + 2] | (s[p + 3] << 8)
  rgb565(c0, pal, 0)
  rgb565(c1, pal, 4)
  if (c0 > c1 || fourColour) {
    for (let k = 0; k < 3; k++) {
      pal[8 + k] = ((2 * pal[k] + pal[4 + k]) / 3) | 0
      pal[12 + k] = ((pal[k] + 2 * pal[4 + k]) / 3) | 0
    }
    pal[11] = pal[15] = 255
  } else {
    for (let k = 0; k < 3; k++) {
      pal[8 + k] = (pal[k] + pal[4 + k]) >> 1
      pal[12 + k] = 0
    }
    pal[11] = 255
    pal[15] = 0
  }
  for (let i = 0; i < 16; i++) {
    const idx = (s[p + 4 + (i >> 2)] >> ((i & 3) * 2)) & 3
    out[i * 4] = pal[idx * 4]
    out[i * 4 + 1] = pal[idx * 4 + 1]
    out[i * 4 + 2] = pal[idx * 4 + 2]
    out[i * 4 + 3] = pal[idx * 4 + 3]
  }
}

const ramp = new Int32Array(8)

/** BC4-style 8-value ramp (BC3 alpha, BC4, BC5 channels) into channel `ch` of `out` (stride 4).
 *  Signed blocks give -127..127 mapped to 0..255 ((v + 127) / 254). */
function rampBlock(s: Uint8Array, p: number, out: Uint8Array, ch: number, signed: boolean): void {
  let a0 = s[p]
  let a1 = s[p + 1]
  if (signed) {
    a0 = a0 > 127 ? a0 - 256 : a0
    a1 = a1 > 127 ? a1 - 256 : a1
    if (a0 === -128) a0 = -127
    if (a1 === -128) a1 = -127
  }
  ramp[0] = a0
  ramp[1] = a1
  if (a0 > a1) {
    for (let i = 1; i < 7; i++) ramp[i + 1] = Math.trunc(((7 - i) * a0 + i * a1) / 7)
  } else {
    for (let i = 1; i < 5; i++) ramp[i + 1] = Math.trunc(((5 - i) * a0 + i * a1) / 5)
    ramp[6] = signed ? -127 : 0
    ramp[7] = signed ? 127 : 255
  }
  // 48 bits of 3-bit indices, little endian, in two 24-bit halves
  const lo = s[p + 2] | (s[p + 3] << 8) | (s[p + 4] << 16)
  const hi = s[p + 5] | (s[p + 6] << 8) | (s[p + 7] << 16)
  for (let i = 0; i < 16; i++) {
    const idx = i < 8 ? (lo >> (3 * i)) & 7 : (hi >> (3 * (i - 8))) & 7
    const v = ramp[idx]
    out[i * 4 + ch] = signed ? Math.round(((v + 127) * 255) / 254) : v
  }
}

// ---------------------------------------------------------------------------------------------
// BPTC tables

const P2 = [
  0xcccc, 0x8888, 0xeeee, 0xecc8, 0xc880, 0xfeec, 0xfec8, 0xec80, 0xc800, 0xffec, 0xfe80, 0xe800, 0xffe8, 0xff00, 0xfff0, 0xf000,
  0xf710, 0x008e, 0x7100, 0x08ce, 0x008c, 0x7310, 0x3100, 0x8cce, 0x088c, 0x3110, 0x6666, 0x366c, 0x17e8, 0x0ff0, 0x718e, 0x399c,
  0xaaaa, 0xf0f0, 0x5a5a, 0x33cc, 0x3c3c, 0x55aa, 0x9696, 0xa55a, 0x73ce, 0x13c8, 0x324c, 0x3bdc, 0x6996, 0xc33c, 0x9966, 0x0660,
  0x0272, 0x04e4, 0x4e40, 0x2720, 0xc936, 0x936c, 0x39c6, 0x639c, 0x9336, 0x9cc6, 0x817e, 0xe718, 0xccf0, 0x0fcc, 0x7744, 0xee22
]
const P3 = [
  0xaa685050, 0x6a5a5040, 0x5a5a4200, 0x5450a0a8, 0xa5a50000, 0xa0a05050, 0x5555a0a0, 0x5a5a5050, 0xaa550000, 0xaa555500, 0xaaaa5500,
  0x90909090, 0x94949494, 0xa4a4a4a4, 0xa9a59450, 0x2a0a4250, 0xa5945040, 0x0a425054, 0xa5a5a500, 0x55a0a0a0, 0xa8a85454, 0x6a6a4040,
  0xa4a45000, 0x1a1a0500, 0x0050a4a4, 0xaaa59090, 0x14696914, 0x69691400, 0xa08585a0, 0xaa821414, 0x50a4a450, 0x6a5a0200, 0xa9a58000,
  0x5090a0a8, 0xa8a09050, 0x24242424, 0x00aa5500, 0x24924924, 0x24499224, 0x50a50a50, 0x500aa550, 0xaaaa4444, 0x66660000, 0xa5a0a5a0,
  0x50a050a0, 0x69286928, 0x44aaaa44, 0x66666600, 0xaa444444, 0x54a854a8, 0x95809580, 0x96969600, 0xa85454a8, 0x80959580, 0xaa141414,
  0x96960000, 0xaaaa1414, 0xa05050a0, 0xa0a5a5a0, 0x96000000, 0x40804080, 0xa9a8a9a8, 0xaaaaaa44, 0x2a4a5254
]
const A2 = [
  15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 2, 8, 2, 2, 8, 8, 15, 2, 8, 2, 2, 8, 8, 2, 2, 15, 15, 6, 8, 2, 8, 15,
  15, 2, 8, 2, 2, 2, 15, 15, 6, 6, 2, 6, 8, 15, 15, 2, 2, 15, 15, 15, 15, 15, 2, 2, 15
]
const A3a = [
  3, 3, 15, 15, 8, 3, 15, 15, 8, 8, 6, 6, 6, 5, 3, 3, 3, 3, 8, 15, 3, 3, 6, 10, 5, 8, 8, 6, 8, 5, 15, 15, 8, 15, 3, 5, 6, 10, 8, 15, 15, 3,
  15, 5, 15, 15, 15, 15, 3, 15, 5, 5, 5, 8, 5, 10, 5, 10, 8, 13, 15, 12, 3, 3
]
const A3b = [
  15, 8, 8, 3, 15, 15, 3, 8, 15, 15, 15, 15, 15, 15, 15, 8, 15, 8, 15, 3, 15, 8, 15, 8, 3, 15, 6, 10, 15, 15, 10, 8, 15, 3, 15, 10, 10, 8,
  9, 10, 6, 15, 8, 15, 3, 6, 6, 8, 15, 3, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 3, 15, 15, 8
]
const W2 = [0, 21, 43, 64]
const W3 = [0, 9, 18, 27, 37, 46, 55, 64]
const W4 = [0, 4, 9, 13, 17, 21, 26, 30, 34, 38, 43, 47, 51, 55, 60, 64]
const weights = (bits: number) => (bits === 2 ? W2 : bits === 3 ? W3 : W4)

function subsetOf(ns: number, partition: number, i: number): number {
  if (ns === 2) return (P2[partition] >> i) & 1
  if (ns === 3) return (P3[partition] >>> (2 * i)) & 3
  return 0
}

/** Little-endian bit reader over a 16-byte block. */
function bits(s: Uint8Array, p: number, at: number, n: number): number {
  let v = 0
  for (let k = 0; k < n; k++) {
    const b = at + k
    v |= ((s[p + (b >> 3)] >> (b & 7)) & 1) << k
  }
  return v
}

// ---------------------------------------------------------------------------------------------
// BC7

// ns subsets, pb partition bits, rb rotation bits, isb index-selection bits, cb colour bits, ab alpha
// bits, epb per-endpoint p-bit, spb per-subset p-bit, ib index bits, ib2 second index bits
const BC7_MODES = [
  [3, 4, 0, 0, 4, 0, 1, 0, 3, 0],
  [2, 6, 0, 0, 6, 0, 0, 1, 3, 0],
  [3, 6, 0, 0, 5, 0, 0, 0, 2, 0],
  [2, 6, 0, 0, 7, 0, 1, 0, 2, 0],
  [1, 0, 2, 1, 5, 6, 0, 0, 2, 3],
  [1, 0, 2, 0, 7, 8, 0, 0, 2, 2],
  [1, 0, 0, 0, 7, 7, 1, 0, 4, 0],
  [2, 6, 0, 0, 5, 5, 1, 0, 2, 0]
]

const ep = new Int32Array(24) // 6 endpoints × RGBA

function bc7Block(s: Uint8Array, p: number, out: Uint8Array): void {
  const first = s[p]
  if (!first) {
    out.fill(0, 0, 64) // reserved mode: transparent black
    return
  }
  let mode = 0
  while (!(first & (1 << mode))) mode++
  const [ns, pb, rb, isb, cb0, ab0, epb, spb, ib, ib2] = BC7_MODES[mode]
  let bit = mode + 1
  const partition = bits(s, p, bit, pb)
  bit += pb
  const rotation = bits(s, p, bit, rb)
  bit += rb
  const indexSel = bits(s, p, bit, isb)
  bit += isb
  const numep = ns * 2
  for (let c = 0; c < 3; c++) {
    for (let i = 0; i < numep; i++) {
      ep[i * 4 + c] = bits(s, p, bit, cb0)
      bit += cb0
    }
  }
  for (let i = 0; i < numep; i++) {
    if (ab0) {
      ep[i * 4 + 3] = bits(s, p, bit, ab0)
      bit += ab0
    } else ep[i * 4 + 3] = 255
  }
  let cb = cb0
  let ab = ab0
  if (epb) {
    cb++
    if (ab) ab++
    for (let i = 0; i < numep; i++) {
      const v = bits(s, p, bit++, 1)
      for (let c = 0; c < (ab ? 4 : 3); c++) ep[i * 4 + c] = (ep[i * 4 + c] << 1) | v
    }
  }
  if (spb) {
    cb++
    if (ab) ab++
    for (let i = 0; i < numep; i += 2) {
      const v = bits(s, p, bit++, 1)
      for (let j = 0; j < 2; j++) for (let c = 0; c < (ab ? 4 : 3); c++) ep[(i + j) * 4 + c] = (ep[(i + j) * 4 + c] << 1) | v
    }
  }
  for (let i = 0; i < numep; i++) {
    for (let c = 0; c < 4; c++) {
      const nb = c < 3 ? cb : ab
      if (c === 3 && !ab) continue
      const v = (ep[i * 4 + c] << (8 - nb)) & 255
      ep[i * 4 + c] = v | (v >> nb)
    }
  }
  const cw = weights(ib)
  const aw = weights(ab0 && ib2 ? ib2 : ib)
  let cbit = bit
  let abit = cbit + 16 * ib - ns
  for (let i = 0; i < 16; i++) {
    const e = subsetOf(ns, partition, i) * 2
    let n = ib
    if (i === 0) n--
    else if (ns === 2 && i === A2[partition]) n--
    else if (ns === 3 && (i === A3a[partition] || i === A3b[partition])) n--
    const i0 = bits(s, p, cbit, n)
    cbit += n
    let sc = cw[i0]
    let sa = sc
    if (ab0 && ib2) {
      const n2 = i === 0 ? ib2 - 1 : ib2
      const i1 = bits(s, p, abit, n2)
      abit += n2
      if (indexSel) {
        sc = aw[i1]
        sa = cw[i0]
      } else sa = aw[i1]
    }
    const o = i * 4
    const a = e * 4
    const b = a + 4
    out[o] = ((64 - sc) * ep[a] + sc * ep[b] + 32) >> 6
    out[o + 1] = ((64 - sc) * ep[a + 1] + sc * ep[b + 1] + 32) >> 6
    out[o + 2] = ((64 - sc) * ep[a + 2] + sc * ep[b + 2] + 32) >> 6
    out[o + 3] = ((64 - sa) * ep[a + 3] + sa * ep[b + 3] + 32) >> 6
    if (rotation) {
      const k = rotation - 1
      const t = out[o + k]
      out[o + k] = out[o + 3]
      out[o + 3] = t
    }
  }
}

// ---------------------------------------------------------------------------------------------
// BC6H

// ns, tr (transformed/delta endpoints), pb, epb (endpoint bits), rb/gb/bb (delta bits)
const BC6_MODES = [
  [2, 1, 5, 10, 5, 5, 5],
  [2, 1, 5, 7, 6, 6, 6],
  [2, 1, 5, 11, 5, 4, 4],
  [2, 1, 5, 11, 4, 5, 4],
  [2, 1, 5, 11, 4, 4, 5],
  [2, 1, 5, 9, 5, 5, 5],
  [2, 1, 5, 8, 6, 5, 5],
  [2, 1, 5, 8, 5, 6, 5],
  [2, 1, 5, 8, 5, 5, 6],
  [2, 0, 5, 6, 6, 6, 6],
  [1, 0, 0, 10, 10, 10, 10],
  [1, 1, 0, 11, 9, 9, 9],
  [1, 1, 0, 12, 8, 8, 8],
  [1, 1, 0, 16, 4, 4, 4]
]

/** Where each header bit goes: (endpoint value index << 4) | bit, endpoint values r0 g0 b0 r1 g1 b1 r2 … */
const BC6_PACK: number[][] = [
  [116, 132, 180, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 48, 49, 50, 51, 52, 164, 112, 113, 114, 115, 64, 65, 66, 67, 68, 176, 160, 161, 162, 163, 80, 81, 82, 83, 84, 177, 128, 129, 130, 131, 96, 97, 98, 99, 100, 178, 144, 145, 146, 147, 148, 179],
  [117, 164, 165, 0, 1, 2, 3, 4, 5, 6, 176, 177, 132, 16, 17, 18, 19, 20, 21, 22, 133, 178, 116, 32, 33, 34, 35, 36, 37, 38, 179, 181, 180, 48, 49, 50, 51, 52, 53, 112, 113, 114, 115, 64, 65, 66, 67, 68, 69, 160, 161, 162, 163, 80, 81, 82, 83, 84, 85, 128, 129, 130, 131, 96, 97, 98, 99, 100, 101, 144, 145, 146, 147, 148, 149],
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 48, 49, 50, 51, 52, 10, 112, 113, 114, 115, 64, 65, 66, 67, 26, 176, 160, 161, 162, 163, 80, 81, 82, 83, 42, 177, 128, 129, 130, 131, 96, 97, 98, 99, 100, 178, 144, 145, 146, 147, 148, 179],
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 48, 49, 50, 51, 10, 164, 112, 113, 114, 115, 64, 65, 66, 67, 68, 26, 160, 161, 162, 163, 80, 81, 82, 83, 42, 177, 128, 129, 130, 131, 96, 97, 98, 99, 176, 178, 144, 145, 146, 147, 116, 179],
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 48, 49, 50, 51, 10, 132, 112, 113, 114, 115, 64, 65, 66, 67, 26, 176, 160, 161, 162, 163, 80, 81, 82, 83, 84, 42, 128, 129, 130, 131, 96, 97, 98, 99, 177, 178, 144, 145, 146, 147, 180, 179],
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 132, 16, 17, 18, 19, 20, 21, 22, 23, 24, 116, 32, 33, 34, 35, 36, 37, 38, 39, 40, 180, 48, 49, 50, 51, 52, 164, 112, 113, 114, 115, 64, 65, 66, 67, 68, 176, 160, 161, 162, 163, 80, 81, 82, 83, 84, 177, 128, 129, 130, 131, 96, 97, 98, 99, 100, 178, 144, 145, 146, 147, 148, 179],
  [0, 1, 2, 3, 4, 5, 6, 7, 164, 132, 16, 17, 18, 19, 20, 21, 22, 23, 178, 116, 32, 33, 34, 35, 36, 37, 38, 39, 179, 180, 48, 49, 50, 51, 52, 53, 112, 113, 114, 115, 64, 65, 66, 67, 68, 176, 160, 161, 162, 163, 80, 81, 82, 83, 84, 177, 128, 129, 130, 131, 96, 97, 98, 99, 100, 101, 144, 145, 146, 147, 148, 149],
  [0, 1, 2, 3, 4, 5, 6, 7, 176, 132, 16, 17, 18, 19, 20, 21, 22, 23, 117, 116, 32, 33, 34, 35, 36, 37, 38, 39, 165, 180, 48, 49, 50, 51, 52, 164, 112, 113, 114, 115, 64, 65, 66, 67, 68, 69, 160, 161, 162, 163, 80, 81, 82, 83, 84, 177, 128, 129, 130, 131, 96, 97, 98, 99, 100, 178, 144, 145, 146, 147, 148, 179],
  [0, 1, 2, 3, 4, 5, 6, 7, 177, 132, 16, 17, 18, 19, 20, 21, 22, 23, 133, 116, 32, 33, 34, 35, 36, 37, 38, 39, 181, 180, 48, 49, 50, 51, 52, 164, 112, 113, 114, 115, 64, 65, 66, 67, 68, 176, 160, 161, 162, 163, 80, 81, 82, 83, 84, 85, 128, 129, 130, 131, 96, 97, 98, 99, 100, 178, 144, 145, 146, 147, 148, 179],
  [0, 1, 2, 3, 4, 5, 164, 176, 177, 132, 16, 17, 18, 19, 20, 21, 117, 133, 178, 116, 32, 33, 34, 35, 36, 37, 165, 179, 181, 180, 48, 49, 50, 51, 52, 53, 112, 113, 114, 115, 64, 65, 66, 67, 68, 69, 160, 161, 162, 163, 80, 81, 82, 83, 84, 85, 128, 129, 130, 131, 96, 97, 98, 99, 100, 101, 144, 145, 146, 147, 148, 149],
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 48, 49, 50, 51, 52, 53, 54, 55, 56, 57, 64, 65, 66, 67, 68, 69, 70, 71, 72, 73, 80, 81, 82, 83, 84, 85, 86, 87, 88, 89],
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 48, 49, 50, 51, 52, 53, 54, 55, 56, 10, 64, 65, 66, 67, 68, 69, 70, 71, 72, 26, 80, 81, 82, 83, 84, 85, 86, 87, 88, 42],
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 48, 49, 50, 51, 52, 53, 54, 55, 11, 10, 64, 65, 66, 67, 68, 69, 70, 71, 27, 26, 80, 81, 82, 83, 84, 85, 86, 87, 43, 42],
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 48, 49, 50, 51, 15, 14, 13, 12, 11, 10, 64, 65, 66, 67, 31, 30, 29, 28, 27, 26, 80, 81, 82, 83, 47, 46, 45, 44, 43, 42]
]

const signExtend = (v: number, n: number) => (v & (1 << (n - 1)) ? v | -(1 << n) : v)

function unquantize(v: number, prec: number, signed: boolean): number {
  if (!signed) {
    if (prec >= 15 || v === 0) return v
    if (v === (1 << prec) - 1) return 0xffff
    return ((v << 15) + 0x4000) >> (prec - 1)
  }
  if (prec >= 16) return v
  let s = false
  let x = v
  if (x < 0) {
    s = true
    x = -x
  }
  if (x !== 0) x = x >= (1 << (prec - 1)) - 1 ? 0x7fff : ((x << 15) + 0x4000) >> (prec - 1)
  return s ? -x : x
}

const H2F = new Float32Array(1)
const H2U = new Uint32Array(H2F.buffer)
/** IEEE half (bits) to float. */
export function halfToFloat(h: number): number {
  const e = (h >> 10) & 31
  const m = h & 1023
  const s = h & 0x8000 ? -1 : 1
  if (e === 0) return s * m * 5.960464477539063e-8
  if (e === 31) return m ? NaN : s * Infinity
  H2U[0] = ((h & 0x8000) << 16) | ((e + 112) << 23) | (m << 13)
  return H2F[0]
}

function bc6Finish(v: number, signed: boolean): number {
  if (signed) return v < 0 ? halfToFloat(0x8000 | (((-v) * 31) >> 5)) : halfToFloat((v * 31) >> 5)
  return halfToFloat((v * 31) >> 6)
}

const e6 = new Int32Array(12)

function bc6Block(s: Uint8Array, p: number, out: Float32Array, o: number, signed: boolean): void {
  let mode = s[p] & 0x1f
  let bit = 5
  let epbits = 75
  let ib = 3
  if ((mode & 3) < 2) {
    mode &= 3
    bit = 2
  } else if ((mode & 3) === 2) {
    mode = 2 + (mode >> 2)
    epbits = 72
  } else {
    mode = 10 + (mode >> 2)
    epbits = 60
    ib = 4
  }
  if (mode >= 14) {
    // reserved modes decode to black
    for (let i = 0; i < 16; i++) out.set([0, 0, 0, 1], o + i * 4)
    return
  }
  const [ns, tr, pb, epb, rb, gb, bb] = BC6_MODES[mode]
  const pack = BC6_PACK[mode]
  e6.fill(0)
  for (let i = 0; i < epbits; i++) {
    const d = pack[i]
    e6[d >> 4] |= bits(s, p, bit + i, 1) << (d & 15)
  }
  bit += epbits
  const partition = bits(s, p, bit, pb)
  bit += pb
  const numep = ns === 2 ? 12 : 6
  const mask = (1 << epb) - 1
  if (signed) for (let c = 0; c < 3; c++) e6[c] = signExtend(e6[c], epb)
  if (signed || tr) {
    for (let i = 3; i < numep; i += 3) {
      e6[i] = signExtend(e6[i], rb)
      e6[i + 1] = signExtend(e6[i + 1], gb)
      e6[i + 2] = signExtend(e6[i + 2], bb)
    }
  }
  if (tr) {
    for (let i = 3; i < numep; i += 3) {
      for (let c = 0; c < 3; c++) {
        let v = (e6[i + c] + e6[c]) & mask
        if (signed) v = signExtend(v, epb)
        e6[i + c] = v
      }
    }
  }
  for (let i = 0; i < numep; i++) e6[i] = unquantize(e6[i], epb, signed)
  const w = weights(ib)
  for (let i = 0; i < 16; i++) {
    const sub = subsetOf(ns, partition, i) * 6
    let n = ib
    if (i === 0 || (ns === 2 && i === A2[partition])) n--
    const idx = bits(s, p, bit, n)
    bit += n
    const t = w[idx]
    const q = o + i * 4
    for (let c = 0; c < 3; c++) out[q + c] = bc6Finish((e6[sub + c] * (64 - t) + e6[sub + 3 + c] * t) >> 6, signed)
    out[q + 3] = 1
  }
}

// ---------------------------------------------------------------------------------------------
// Public API

/** Decodes one block into `out` (16 RGBA pixels, 8-bit). Not for BC6H (use decodeBlockHdr). */
export function decodeBlock(format: BcFormat, s: Uint8Array, p: number, out: Uint8Array): void {
  switch (format) {
    case 'bc1':
      colourBlock(s, p, out, false)
      return
    case 'bc2':
      colourBlock(s, p + 8, out, true)
      for (let i = 0; i < 16; i++) {
        const v = (s[p + (i >> 1)] >> ((i & 1) * 4)) & 15
        out[i * 4 + 3] = (v << 4) | v
      }
      return
    case 'bc3':
      colourBlock(s, p + 8, out, true)
      rampBlock(s, p, out, 3, false)
      return
    case 'bc4':
    case 'bc4s':
      rampBlock(s, p, out, 0, format === 'bc4s')
      for (let i = 0; i < 16; i++) {
        out[i * 4 + 1] = out[i * 4 + 2] = out[i * 4]
        out[i * 4 + 3] = 255
      }
      return
    case 'bc5':
    case 'bc5s':
      rampBlock(s, p, out, 0, format === 'bc5s')
      rampBlock(s, p + 8, out, 1, format === 'bc5s')
      for (let i = 0; i < 16; i++) {
        out[i * 4 + 2] = 0
        out[i * 4 + 3] = 255
      }
      return
    case 'bc7':
      bc7Block(s, p, out)
      return
    default:
      throw new Error(`${format} is an HDR format`)
  }
}

/** Decodes one BC6H block into 16 linear float RGBA pixels at `out[o]`. */
export function decodeBlockHdr(signed: boolean, s: Uint8Array, p: number, out: Float32Array, o = 0): void {
  bc6Block(s, p, out, o, signed)
}

/** Decodes a whole w×h surface of blocks starting at `offset`. Missing (truncated) blocks stay
 *  transparent black and are counted in `missing`. */
export function decodeSurface(format: BcFormat, s: Uint8Array, offset: number, w: number, h: number): { data: Uint8ClampedArray | Float32Array; missing: number } {
  const fast = viaCore(format, s, offset, w, h)
  if (fast) return fast
  const bw = Math.max(1, Math.ceil(w / 4))
  const bh = Math.max(1, Math.ceil(h / 4))
  const size = BLOCK_BYTES[format]
  const hdr = format === 'bc6h' || format === 'bc6hs'
  const data = hdr ? new Float32Array(w * h * 4) : new Uint8ClampedArray(w * h * 4)
  const blk8 = new Uint8Array(64)
  const blkF = new Float32Array(64)
  let missing = 0
  for (let by = 0; by < bh; by++) {
    for (let bx = 0; bx < bw; bx++) {
      const p = offset + (by * bw + bx) * size
      if (p + size > s.length) {
        missing++
        continue
      }
      if (hdr) decodeBlockHdr(format === 'bc6hs', s, p, blkF, 0)
      else decodeBlock(format, s, p, blk8)
      const src = hdr ? blkF : blk8
      for (let y = 0; y < 4; y++) {
        const yy = by * 4 + y
        if (yy >= h) break
        for (let x = 0; x < 4; x++) {
          const xx = bx * 4 + x
          if (xx >= w) break
          const d = (yy * w + xx) * 4
          const q = (y * 4 + x) * 4
          data[d] = src[q]
          data[d + 1] = src[q + 1]
          data[d + 2] = src[q + 2]
          data[d + 3] = src[q + 3]
        }
      }
    }
  }
  return { data, missing }
}

const CORE_FORMAT: Record<BcFormat, number> = { bc1: 1, bc2: 2, bc3: 3, bc4: 4, bc4s: 5, bc5: 6, bc5s: 7, bc6h: 8, bc6hs: 9, bc7: 10 }

/** The Rust kernel (fpcore.wasm) when it is loaded; null means "use the TypeScript code". */
function viaCore(format: BcFormat, s: Uint8Array, offset: number, w: number, h: number): { data: Uint8ClampedArray | Float32Array; missing: number } | null {
  const c = core()
  if (!c || !CORE_FORMAT[format] || !Number.isInteger(offset) || offset < 0 || !Number.isInteger(w) || !Number.isInteger(h) || w < 0 || h < 0) return null
  const hdr = format === 'bc6h' || format === 'bc6hs'
  if (w * h * (hdr ? 16 : 4) > 2 ** 30) return null
  const end = offset + Math.max(1, Math.ceil(w / 4)) * Math.max(1, Math.ceil(h / 4)) * BLOCK_BYTES[format]
  try {
    const { bytes, missing } = c.bcSurface(CORE_FORMAT[format], s.subarray(Math.min(offset, s.length), Math.min(end, s.length)), w, h)
    return { data: hdr ? new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength >> 2) : new Uint8ClampedArray(bytes.buffer, bytes.byteOffset, bytes.byteLength), missing }
  } catch {
    return null // a WebAssembly failure (memory): the TypeScript code takes over
  }
}
