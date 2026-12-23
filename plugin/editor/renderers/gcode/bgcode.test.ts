import { assert, test } from 'orca/testing'
import { heatshrinkDecode, isBgcode, meatpackDecode, readBgcode, streamBgcode } from './bgcode.ts'
import { decodeQoi } from './qoi.ts'
import { netcdfKind, readNetcdfHeader, readNetcdfValues } from './netcdf.ts'

// Inputs are built here with small encoders written after the published specifications.

const enc = (s: string) => new TextEncoder().encode(s)
const cat = (...parts: Uint8Array[]): Uint8Array => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let o = 0
  for (const p of parts) { out.set(p, o); o += p.length }
  return out
}
const u16 = (...v: number[]): Uint8Array => { const b = new Uint8Array(v.length * 2); v.forEach((x, i) => new DataView(b.buffer).setUint16(i * 2, x, true)); return b }
const rng = (seed: number) => () => ((seed = (seed * 1103515245 + 12345) >>> 0) >>> 16) & 0xff

function crc32(b: Uint8Array): number {
  let c = -1
  for (let i = 0; i < b.length; i++) { c ^= b[i]; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1 }
  return (c ^ -1) >>> 0
}

/** Heatshrink encoder, brute-force longest match (offsets 1..2^w, lengths 3..16). */
function hsEncode(src: Uint8Array, w: number): Uint8Array {
  const bits: number[] = []
  const put = (v: number, n: number) => { for (let k = n - 1; k >= 0; k--) bits.push((v >>> k) & 1) }
  for (let i = 0; i < src.length;) {
    let best = 0, off = 0
    for (let d = 1; d <= Math.min(i, 1 << w); d++) {
      let n = 0
      while (n < 16 && i + n < src.length && src[i + n - d] === src[i + n]) n++
      if (n > best) { best = n; off = d }
    }
    if (best >= 3) { put(0, 1); put(off - 1, w); put(best - 1, 4); i += best } else { put(1, 1); put(src[i], 8); i++ }
  }
  const out = new Uint8Array(Math.ceil(bits.length / 8))
  bits.forEach((b, i) => { if (b) out[i >> 3] |= 0x80 >> (i & 7) })
  return out
}

/** zlib wrapper around stored deflate blocks (BTYPE 00), with the Adler-32. */
function zlibStored(data: Uint8Array): Uint8Array {
  const parts: Uint8Array[] = [new Uint8Array([0x78, 0x01])]
  for (let i = 0; i === 0 || i < data.length; i += 65535) {
    const chunk = data.subarray(i, i + 65535)
    const last = i + 65535 >= data.length ? 1 : 0
    parts.push(new Uint8Array([last, chunk.length & 0xff, chunk.length >> 8, ~chunk.length & 0xff, (~chunk.length >> 8) & 0xff]), chunk)
  }
  let a = 1, b = 0
  for (const x of data) { a = (a + x) % 65521; b = (b + a) % 65521 }
  const ad = ((b << 16) | a) >>> 0
  parts.push(new Uint8Array([ad >>> 24, (ad >>> 16) & 0xff, (ad >>> 8) & 0xff, ad & 0xff]))
  return cat(...parts)
}

/** MeatPack encoder after libbgcode's MPBinarizer (no-spaces flag on; comments kept unless strip). */
function mpEncode(text: string, strip = false): Uint8Array {
  const V: Record<string, number> = { '0': 0, '1': 1, '2': 2, '3': 3, '4': 4, '5': 5, '6': 6, '7': 7, '8': 8, '9': 9, '.': 10, '\n': 12, G: 13, X: 14, E: 11 }
  const out: number[] = [255, 255, 251, 255, 255, 247]
  let packing = true
  for (const line of text.match(/[^\n]*\n|[^\n]+$/g) ?? []) {
    const t = line.replace(/^[ \t]+/, '')
    if (!strip && t[0] === ';') {
      if (packing) { out.push(255, 255, 250); packing = false }
      for (const ch of line) out.push(ch.charCodeAt(0))
      continue
    }
    if (!t || t[0] === ';' || t[0] === '\n' || line.length < 2) continue
    let m = line.split(';')[0].replace(/^[ \t]+|[ \t]+$/g, '')
    if (!m) continue
    if (/^G[0-9]/.test(m) && parseInt(m.slice(1), 10) <= 3) m = m.replace(/e/g, 'E').replace(/x/g, 'X').replace(/g/g, 'G').replace(/ /g, '') + '\n'
    if (!m.endsWith('\n')) m += '\n'
    const tmp: number[] = []
    for (let k = 0; k < m.length; k += 2) {
      const c1 = m[k], c2 = k === m.length - 1 ? '\n' : m[k + 1]
      const v1 = V[c1], v2 = V[c2]
      if (v1 !== undefined && v2 !== undefined) tmp.push((v2 << 4) | v1)
      else if (v1 !== undefined) tmp.push(0xf0 | v1, c2.charCodeAt(0))
      else if (v2 !== undefined) tmp.push((v2 << 4) | 0x0f, c1.charCodeAt(0))
      else tmp.push(0xff, c1.charCodeAt(0), c2.charCodeAt(0))
    }
    if (!packing && tmp.length) { out.push(255, 255, 251); packing = true }
    out.push(...tmp)
  }
  if (strip) out.push(255, 255, 249)
  return Uint8Array.from(out)
}

type Comp = 0 | 1 | 2 | 3
function block(type: number, comp: Comp, params: Uint8Array, data: Uint8Array, crc = true): Uint8Array {
  const stored = comp === 0 ? data : comp === 1 ? zlibStored(data) : hsEncode(data, comp === 2 ? 11 : 12)
  const head = comp === 0 ? new Uint8Array(8) : new Uint8Array(12)
  const dv = new DataView(head.buffer)
  dv.setUint16(0, type, true); dv.setUint16(2, comp, true); dv.setUint32(4, data.length, true)
  if (comp) dv.setUint32(8, stored.length, true)
  const body = cat(head, params, stored)
  if (!crc) return body
  const c = new Uint8Array(4)
  new DataView(c.buffer).setUint32(0, crc32(body), true)
  return cat(body, c)
}
const fileHeader = (crc = true) => new Uint8Array([0x47, 0x43, 0x44, 0x45, 1, 0, 0, 0, crc ? 1 : 0, 0])
const ini = (pairs: [string, string][]) => enc(pairs.map(([k, v]) => `${k}=${v}\n`).join(''))

/** Minimal QOI encoder (all six chunk kinds). */
function qoiEncode(w: number, h: number, px: Uint8Array): Uint8Array {
  const out: number[] = [0x71, 0x6f, 0x69, 0x66, w >>> 24, (w >>> 16) & 255, (w >>> 8) & 255, w & 255, h >>> 24, (h >>> 16) & 255, (h >>> 8) & 255, h & 255, 4, 0]
  const index = new Uint8Array(256)
  let pr = 0, pg = 0, pb = 0, pa = 255, run = 0
  for (let i = 0; i < w * h; i++) {
    const r = px[i * 4], g = px[i * 4 + 1], b = px[i * 4 + 2], a = px[i * 4 + 3]
    if (r === pr && g === pg && b === pb && a === pa) { if (++run === 62 || i === w * h - 1) { out.push(0xc0 | (run - 1)); run = 0 } continue }
    if (run) { out.push(0xc0 | (run - 1)); run = 0 }
    const hh = ((r * 3 + g * 5 + b * 7 + a * 11) % 64) * 4
    if (index[hh] === r && index[hh + 1] === g && index[hh + 2] === b && index[hh + 3] === a) out.push(hh / 4)
    else {
      index.set([r, g, b, a], hh)
      const s8 = (x: number) => (x << 24) >> 24
      const dr = s8(r - pr), dg = s8(g - pg), db = s8(b - pb)
      if (a !== pa) out.push(0xff, r, g, b, a)
      else if (dr >= -2 && dr <= 1 && dg >= -2 && dg <= 1 && db >= -2 && db <= 1) out.push(0x40 | ((dr + 2) << 4) | ((dg + 2) << 2) | (db + 2))
      else if (dg >= -32 && dg <= 31 && dr - dg >= -8 && dr - dg <= 7 && db - dg >= -8 && db - dg <= 7) out.push(0x80 | (dg + 32), ((dr - dg + 8) << 4) | (db - dg + 8))
      else out.push(0xfe, r, g, b)
    }
    pr = r; pg = g; pb = b; pa = a
  }
  out.push(0, 0, 0, 0, 0, 0, 0, 1)
  return Uint8Array.from(out)
}

function sampleImage(w: number, h: number): Uint8Array {
  const px = new Uint8Array(w * h * 4)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4
    px.set(y < 2 ? [10, 20, 30, 255] : x % 5 === 0 ? [x * 9, y * 7, 200, 128] : [x * 3, y * 2, (x + y) & 255, 255], i)
  }
  return px
}

const GCODE = '; header comment\nM104 S215\nG28 W ; home\nG1 X10.5 Y20 E0.25 F1800\nG1 x11 y21 e.5\nG0 Z0.2\nM73 P10 R5\n  ;indented comment\nG92 E0\nG2 X5 Y5 I1 J1 E0.1\nT0\n'

// ------------------------------------------------------------------------------------------------ heatshrink & MeatPack

test('bgcode heatshrink: 11/4 and 12/4 streams decode to the exact bytes', () => {
  const next = rng(7)
  const src = new Uint8Array(6000)
  for (let i = 0; i < src.length; i++) src[i] = i % 700 < 300 ? next() & 7 : 'G1 X10.5 Y'.charCodeAt(i % 10)
  for (const w of [11, 12]) {
    const out = heatshrinkDecode(hsEncode(src, w), src.length, w)
    assert.equal(out.length, src.length)
    assert.ok(out.every((b, i) => b === src[i]), `window ${w}`)
  }
  // a back-reference before the start reads the zeroed window
  const z = new Uint8Array([0x00, 0x20]) // 11/4: tag 0, offset 3 (stored 2), count 1 (stored 0)
  const d = heatshrinkDecode(z, 1, 11)
  assert.equal(d[0], 0)
})

test('bgcode heatshrink: short, long and empty streams are refused', () => {
  const src = enc('G1 X1 Y1\nG1 X1 Y1\nG1 X1 Y1\n')
  const hs = hsEncode(src, 12)
  assert.throws(() => heatshrinkDecode(hs, src.length + 5, 12), /ends after/)
  assert.throws(() => heatshrinkDecode(hs, src.length - 5, 12), /longer than declared/)
  assert.throws(() => heatshrinkDecode(hs.subarray(0, 4), src.length, 12))
})

test('bgcode MeatPack: G0–G3 lines get their spaces back, other lines and comments stay verbatim', () => {
  const text = new TextDecoder().decode(meatpackDecode(mpEncode(GCODE)))
  assert.equal(text, '; header comment\nM104 S215\nG28 W\nG1 X10.5 Y20 E0.25 F1800\nG1 X11y21 E.5\nG0 Z0.2\nM73 P10 R5\n  ;indented comment\nG92 E0\nG2 X5 Y5 I1 J1 E0.1\nT0\n')
  const stripped = new TextDecoder().decode(meatpackDecode(mpEncode(GCODE, true)))
  assert.equal(stripped, 'M104 S215\nG28 W\nG1 X10.5 Y20 E0.25 F1800\nG1 X11y21 E.5\nG0 Z0.2\nM73 P10 R5\nG92 E0\nG2 X5 Y5 I1 J1 E0.1\nT0\n')
})

test('bgcode MeatPack: a lone 0xFF is data, two start a command; packing off copies bytes', () => {
  // packing off by default: bytes copied, a single 0xFF passes through
  assert.equal(Array.from(meatpackDecode(new Uint8Array([65, 0xff, 66]))).join(), '65,255,66')
  // enable packing, then the pair ("1","2") and a full-width pair escape 0xFF 'M' 'Q'
  const d = meatpackDecode(new Uint8Array([255, 255, 251, 0x21, 0xff, 77, 81, 0xcc]))
  assert.equal(new TextDecoder().decode(d), '12MQ\n')
})

// ------------------------------------------------------------------------------------------------ files

function sampleFile(comp: Comp, encoding: 0 | 1 | 2, crc = true): Uint8Array {
  const qoi = qoiEncode(16, 12, sampleImage(16, 12))
  const half = GCODE.indexOf('G1 x11')
  const gdata = (s: string) => (encoding ? mpEncode(s, encoding === 1) : enc(s))
  return cat(fileHeader(crc),
    block(0, 0, u16(0), ini([['Producer', 'Sample Slicer 1.0']]), crc),
    block(3, 0, u16(0), ini([['printer_model', 'MODEL1'], ['nozzle_diameter', '0.4']]), crc),
    block(5, 0, u16(2, 16, 12), qoi, crc),
    block(5, 0, u16(0, 2, 2), enc('\x89PNG-ish'), crc),
    block(4, comp ? 1 : 0, u16(0), ini([['estimated printing time (normal mode)', '1m 2s']]), crc),
    block(2, comp ? 1 : 0, u16(0), ini([['layer_height', '0.2'], ['notes', 'a=b']]), crc),
    block(1, comp, u16(encoding), gdata(GCODE.slice(0, half)), crc),
    block(1, comp, u16(encoding), gdata(GCODE.slice(half)), crc))
}

test('bgcode file: header, metadata, thumbnails and G-code in every compression', () => {
  for (const comp of [0, 1, 2, 3] as Comp[]) {
    const r = readBgcode(sampleFile(comp, 0))
    assert.equal(r.version, 1)
    assert.equal(r.checksum, 'crc32')
    assert.equal(r.badChecksums, 0)
    assert.deepEqual(r.warnings, [])
    assert.equal(r.gcode, GCODE)
    assert.equal(r.truncated, false)
    assert.deepEqual(r.file, [['Producer', 'Sample Slicer 1.0']])
    assert.deepEqual(r.printer, [['printer_model', 'MODEL1'], ['nozzle_diameter', '0.4']])
    assert.deepEqual(r.slicer, [['layer_height', '0.2'], ['notes', 'a=b']])
    assert.deepEqual(r.print, [['estimated printing time (normal mode)', '1m 2s']])
    assert.equal(r.thumbnails.length, 2)
    assert.deepEqual([r.thumbnails[0].format, r.thumbnails[0].width, r.thumbnails[0].height], ['qoi', 16, 12])
    assert.equal(r.thumbnails[1].format, 'png')
    assert.equal(r.blocks.length, 8)
    assert.equal(r.blocks[6].compression, ['none', 'deflate', 'heatshrink-11-4', 'heatshrink-12-4'][comp])
    assert.equal(r.blocks[6].encoding, 'none')
    assert.equal(r.blocks[3].type, 'thumbnail')
    const img = decodeQoi(r.thumbnails[0].data)
    assert.equal(img.rgba.length, 16 * 12 * 4)
  }
  const mp = readBgcode(sampleFile(3, 2))
  assert.equal(mp.blocks[7].encoding, 'meatpack-comments')
  assert.ok(mp.gcode.includes('G1 X10.5 Y20 E0.25 F1800\n') && mp.gcode.includes('; header comment\n'))
  assert.ok(isBgcode(sampleFile(0, 0)) && !isBgcode(enc('G1 X0\n')))
  const nocrc = readBgcode(sampleFile(2, 1, false))
  assert.equal(nocrc.checksum, 'none')
  assert.ok(nocrc.gcode.startsWith('M104 S215\nG28 W\n'))
})

test('bgcode file: bad CRCs are counted, damage stops reading with a warning', () => {
  const good = sampleFile(3, 2)
  const bad = good.slice()
  bad[bad.length - 10] ^= 0x55 // inside the last block's data
  const r = readBgcode(bad)
  assert.equal(r.badChecksums, 1)
  assert.ok(r.warnings.some((w) => /CRC32/.test(w)))
  // cut inside the last block: the first G-code block is kept
  const cut = readBgcode(good.subarray(0, good.length - 7))
  assert.ok(cut.warnings.some((w) => /truncated/.test(w)))
  assert.ok(cut.gcode.startsWith('; header comment\nM104 S215'))
  assert.equal(cut.slicer.length, 2)
  // a heatshrink payload that does not fill its declared size
  const short = cat(fileHeader(false), block(1, 0, u16(0), enc('G1 X1\n'), false))
  const hsBad = cat(fileHeader(false), (() => { const b = block(1, 3, u16(0), enc('G1 X1\nG1 X2\n'), false); new DataView(b.buffer).setUint32(4, 40, true); return b })())
  assert.equal(readBgcode(short).gcode, 'G1 X1\n')
  const rb = readBgcode(hsBad)
  assert.equal(rb.gcode, '')
  assert.ok(rb.warnings.some((w) => /heatshrink/.test(w)))
  // an unknown block type and an oversized block stop reading
  const unknown = cat(fileHeader(false), block(1, 0, u16(0), enc('G1 X1\n'), false), block(42, 0, u16(0), enc('x'), false))
  const ru = readBgcode(unknown)
  assert.equal(ru.gcode, 'G1 X1\n')
  assert.ok(ru.warnings.some((w) => /unknown block type 42/.test(w)))
  const bomb = cat(fileHeader(false), (() => { const b = block(1, 1, u16(0), enc('G1\n'), false); new DataView(b.buffer).setUint32(4, 0x7fffffff, true); return b })())
  assert.ok(readBgcode(bomb).warnings.some((w) => /64 MiB/.test(w)))
  // deflate output longer than declared
  const over = cat(fileHeader(false), (() => { const b = block(1, 1, u16(0), enc('G1 X1\nG1 X2\n'), false); new DataView(b.buffer).setUint32(4, 6, true); return b })())
  assert.ok(readBgcode(over).warnings.some((w) => /deflate/.test(w)))
})

test('bgcode file: invalid headers throw, maxGcodeChars truncates at a line end', () => {
  assert.throws(() => readBgcode(enc('GCDX\x01\0\0\0\0\0')), /bgcode: not a binary G-code/)
  assert.throws(() => readBgcode(enc('GCDE')), /bgcode: file too short/)
  assert.throws(() => readBgcode(new Uint8Array([0x47, 0x43, 0x44, 0x45, 1, 0, 0, 0, 7, 0])), /checksum type 7/)
  const r = readBgcode(sampleFile(2, 0), { maxGcodeChars: 39 })
  assert.equal(r.truncated, true)
  assert.equal(r.gcode, '; header comment\nM104 S215\n')
  assert.equal(r.slicer.length, 2)
  const none = readBgcode(sampleFile(2, 0), { maxGcodeChars: 0 })
  assert.equal(none.gcode, '')
  assert.equal(none.truncated, true)
})

test('bgcode stream: same blocks, one at a time, abortable', async () => {
  const file = sampleFile(3, 2)
  const reads: number[] = []
  const read = async (o: number, n: number) => { reads.push(n); return file.slice(o, o + n) }
  const texts: string[] = []
  const info = await streamBgcode(read, file.length, async (t) => { texts.push(t) })
  assert.equal(texts.length, 2)
  assert.equal(texts.join(''), readBgcode(file).gcode)
  assert.equal(info.thumbnails.length, 2)
  assert.equal(info.slicer.length, 2)
  assert.equal(reads.length, 1 + 2 * 8, 'the file header, then each block header and block')
  const ac = new AbortController()
  let calls = 0
  let aborted = false
  try { await streamBgcode(read, file.length, () => { calls++; ac.abort() }, ac.signal) } catch { aborted = true }
  assert.ok(aborted && calls === 1)
})

// ------------------------------------------------------------------------------------------------ QOI

test('qoi: decodes every chunk kind, refuses damage and oversize', () => {
  const px = sampleImage(23, 9)
  const q = qoiEncode(23, 9, px)
  const img = decodeQoi(q)
  assert.equal(img.width, 23)
  assert.equal(img.height, 9)
  assert.ok(img.rgba.every((v, i) => v === px[i]))
  assert.throws(() => decodeQoi(q.subarray(0, q.length - 20)), /qoi:/)
  const big = q.slice(); big[4] = 1 // width ≥ 2^24
  assert.throws(() => decodeQoi(big), /exceeds/)
  const bad = q.slice(); bad[0] = 0x51
  assert.throws(() => decodeQoi(bad), /signature/)
})

// ------------------------------------------------------------------------------------------------ NetCDF

type NcAttr = { name: string; type: number; values: number[] | string }
/** Classic (CDF-1/2) or CDF-5 writer: dims, global attributes, variables with data. */
function ncWrite(version: 1 | 2 | 5, dims: [string, number][], attrs: NcAttr[], vars: { name: string; dims: number[]; type: number; attrs: NcAttr[]; data: number[] }[], numrecs: number, streaming = false): Uint8Array {
  const SZ = [0, 1, 1, 2, 4, 4, 8, 1, 2, 4, 8, 8]
  const big = version === 5
  const bytes: number[] = []
  const u32 = (v: number) => bytes.push(v >>> 24, (v >>> 16) & 255, (v >>> 8) & 255, v & 255)
  const u64 = (v: number) => { u32(Math.floor(v / 0x100000000)); u32(v >>> 0) }
  const nn = (v: number) => (big ? u64(v) : u32(v))
  const pad = () => { while (bytes.length % 4) bytes.push(0) }
  const name = (s: string) => { nn(s.length); for (const c of s) bytes.push(c.charCodeAt(0)); pad() }
  const value = (t: number, x: number) => {
    const b = new DataView(new ArrayBuffer(8))
    if (t === 1) b.setInt8(0, x); else if (t === 2) b.setUint8(0, x); else if (t === 3) b.setInt16(0, x); else if (t === 4) b.setInt32(0, x)
    else if (t === 5) b.setFloat32(0, x); else if (t === 6) b.setFloat64(0, x); else if (t === 10) b.setBigInt64(0, BigInt(x))
    for (let k = 0; k < SZ[t]; k++) bytes.push(b.getUint8(k))
  }
  const atts = (list: NcAttr[]) => {
    if (!list.length) { u32(0); nn(0); return }
    u32(12); nn(list.length)
    for (const a of list) {
      name(a.name); u32(a.type)
      if (typeof a.values === 'string') { nn(a.values.length); for (const c of a.values) bytes.push(c.charCodeAt(0)) } else { nn(a.values.length); for (const x of a.values) value(a.type, x) }
      pad()
    }
  }
  bytes.push(0x43, 0x44, 0x46, version)
  if (streaming) for (let k = 0; k < (big ? 8 : 4); k++) bytes.push(255)
  else nn(numrecs)
  u32(10); nn(dims.length)
  for (const [n, l] of dims) { name(n); nn(l) }
  atts(attrs)
  u32(11); nn(vars.length)
  const isRec = (v: { dims: number[] }) => v.dims.length > 0 && dims[v.dims[0]][1] === 0
  const slab = (v: { dims: number[]; type: number }) => (isRec(v) ? v.dims.slice(1) : v.dims).reduce((n, d) => n * dims[d][1], 1) * SZ[v.type]
  const fix: number[] = []
  for (const v of vars) {
    name(v.name); nn(v.dims.length); for (const d of v.dims) nn(d)
    atts(v.attrs); u32(v.type); const vs = (slab(v) + 3) & ~3; if (big) u64(vs); else u32(vs)
    fix.push(bytes.length); if (version === 1) u32(0); else u64(0)
  }
  const setOff = (at: number, off: number) => {
    const b: number[] = []
    if (version === 1) b.push(off >>> 24, (off >>> 16) & 255, (off >>> 8) & 255, off & 255)
    else b.push(0, 0, 0, 0, off >>> 24, (off >>> 16) & 255, (off >>> 8) & 255, off & 255)
    bytes.splice(at, b.length, ...b)
  }
  vars.forEach((v, i) => { if (!isRec(v)) { setOff(fix[i], bytes.length); v.data.forEach((x) => value(v.type, x)); pad() } })
  const recs = vars.filter(isRec)
  const recStart = bytes.length
  let off = 0
  vars.forEach((v, i) => { if (isRec(v)) { setOff(fix[i], recStart + off); off += recs.length === 1 ? slab(v) : (slab(v) + 3) & ~3 } })
  for (let r = 0; r < numrecs; r++) for (const v of recs) {
    const per = slab(v) / SZ[v.type]
    v.data.slice(r * per, (r + 1) * per).forEach((x) => value(v.type, x))
    if (recs.length > 1) pad()
  }
  return Uint8Array.from(bytes)
}

const ncSample = (version: 1 | 2 | 5, streaming = false) => ncWrite(version,
  [['time', 0], ['lat', 3], ['lon', 2]],
  [{ name: 'title', type: 2, values: 'Synthetic grid\0' }, { name: 'levels', type: 4, values: [1, 2, 3] }, { name: 'scale', type: 5, values: [0.1] }],
  [
    { name: 'lat', dims: [1], type: 6, attrs: [{ name: 'units', type: 2, values: 'degrees_north' }], data: [-10, 0, 10.5] },
    { name: 'mask', dims: [1, 2], type: 1, attrs: [], data: [1, 0, -1, 1, 0, 1] },
    { name: 'temp', dims: [0, 1, 2], type: 5, attrs: [{ name: 'missing', type: 3, values: [-999] }], data: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] },
    { name: 'step', dims: [0], type: 3, attrs: [], data: [100, 200] },
  ], 2, streaming)

test('netcdf: classic, 64-bit offset and CDF-5 headers and values', () => {
  for (const [version, kind] of [[1, 'classic'], [2, '64bit-offset'], [5, 'cdf5']] as const) {
    const b = ncSample(version)
    assert.equal(netcdfKind(b), kind)
    const h = readNetcdfHeader(b)
    assert.equal(h.kind, kind)
    assert.equal(h.numrecs, 2)
    assert.deepEqual(h.dims, [{ name: 'time', length: 2, unlimited: true }, { name: 'lat', length: 3, unlimited: false }, { name: 'lon', length: 2, unlimited: false }])
    assert.deepEqual(h.attrs, [{ name: 'title', type: 'char', value: 'Synthetic grid' }, { name: 'levels', type: 'int', value: '1, 2, 3' }, { name: 'scale', type: 'float', value: '0.1' }])
    const temp = h.vars.find((v) => v.name === 'temp')!
    assert.deepEqual([temp.dims, temp.shape, temp.type], [['time', 'lat', 'lon'], [2, 3, 2], 'float'])
    assert.deepEqual(temp.attrs, [{ name: 'missing', type: 'short', value: '-999' }])
    assert.deepEqual(readNetcdfValues(b, h, temp, 100), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])
    assert.deepEqual(readNetcdfValues(b, h, temp, 4), [1, 2, 3, 4])
    assert.deepEqual(readNetcdfValues(b, h, h.vars.find((v) => v.name === 'step')!, 10), [100, 200])
    assert.deepEqual(readNetcdfValues(b, h, h.vars.find((v) => v.name === 'lat')!, 10), [-10, 0, 10.5])
    assert.deepEqual(readNetcdfValues(b, h, h.vars.find((v) => v.name === 'mask')!, 10), [1, 0, -1, 1, 0, 1])
  }
})

test('netcdf: streaming record count, long attributes, HDF5 and damage', () => {
  const s = readNetcdfHeader(ncSample(1, true))
  assert.equal(s.streaming, true)
  assert.equal(s.numrecs, 2)
  const one = ncWrite(1, [['t', 0]], [{ name: 'many', type: 6, values: Array.from({ length: 100 }, (_, i) => i) }], [{ name: 'v', dims: [0], type: 3, attrs: [], data: [5, 6, 7] }], 3)
  const h = readNetcdfHeader(one)
  assert.ok(h.attrs[0].value.endsWith(', … (100 values)') && h.attrs[0].value.startsWith('0, 1, 2'))
  assert.deepEqual(readNetcdfValues(one, h, h.vars[0], 10), [5, 6, 7]) // single record variable: unpadded records
  const hdf = new Uint8Array(1024)
  hdf.set([0x89, 0x48, 0x44, 0x46, 0x0d, 0x0a, 0x1a, 0x0a], 512)
  assert.equal(netcdfKind(hdf), 'netcdf4-hdf5')
  assert.equal(readNetcdfHeader(hdf).kind, 'netcdf4-hdf5')
  assert.equal(netcdfKind(enc('G1 X0 Y0\n')), null)
  assert.throws(() => readNetcdfHeader(enc('G1 X0 Y0\n')), /netcdf: not a NetCDF/)
  const b = ncSample(2)
  assert.throws(() => readNetcdfHeader(b.subarray(0, 60)), /netcdf: header truncated/)
  const badTag = b.slice(); badTag[11] = 0x0b
  assert.throws(() => readNetcdfHeader(badTag), /netcdf:/)
  // values beyond the end of a cut file are simply not returned
  const full = readNetcdfHeader(b)
  const temp = full.vars.find((v) => v.name === 'temp')!
  assert.ok(readNetcdfValues(b.subarray(0, b.length - 20), full, temp, 100).length < 12)
})
