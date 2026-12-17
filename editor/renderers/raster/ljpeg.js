// Lossless JPEG (ITU T.81 process 14, "LJ92", SOF3) as used by DNG raw data (Compression 7): Huffman
// coded differences, predictors 1-7, point transform, restart intervals, 1-4 components with 1×1
// sampling. Returns the samples as one stream: row by row, the components of each pixel interleaved.
// Plain JavaScript (types in ljpeg.d.ts) for the DNG worker.

export class LjpegError extends Error {}

function buildTable(bits, vals) {
  // canonical Huffman: lookup by (length, code) through maxcode/valptr, plus a 9-bit fast table
  const maxcode = new Int32Array(18).fill(-1)
  const valptr = new Int32Array(17)
  const mincode = new Int32Array(17)
  let code = 0
  let k = 0
  for (let l = 1; l <= 16; l++) {
    valptr[l] = k
    mincode[l] = code
    code += bits[l - 1]
    k += bits[l - 1]
    maxcode[l] = bits[l - 1] ? code - 1 : -1
    code <<= 1
  }
  maxcode[17] = 0x7fffffff
  const fast = new Int32Array(512).fill(-1) // (length << 8) | value
  code = 0
  k = 0
  for (let l = 1; l <= 9; l++) {
    for (let i = 0; i < bits[l - 1]; i++, k++, code++) {
      const shift = 9 - l
      for (let j = 0; j < 1 << shift; j++) fast[(code << shift) | j] = (l << 8) | vals[k]
    }
    code <<= 1
  }
  return { maxcode, valptr, mincode, vals, fast }
}

/** Decodes one lossless JPEG stream from `b[start..end)`. */
export function decodeLjpeg(b, start = 0, end = b.length) {
  let p = start
  const u16 = (q) => (b[q] << 8) | b[q + 1]
  if (u16(p) !== 0xffd8) throw new LjpegError('not a JPEG stream (no SOI marker)')
  p += 2
  const tables = []
  let frame = null
  let restart = 0
  for (;;) {
    while (p < end && b[p] !== 0xff) p++
    while (p < end && b[p] === 0xff) p++
    if (p >= end) throw new LjpegError('the JPEG stream ends before its image data')
    const marker = 0xff00 | b[p++]
    if (marker === 0xffd9) throw new LjpegError('the JPEG stream has no scan')
    const len = u16(p)
    const segEnd = p + len
    if (segEnd > end) throw new LjpegError('a JPEG segment is cut short')
    if (marker === 0xffc4) {
      let q = p + 2
      while (q < segEnd) {
        const id = b[q] & 15
        const bits = b.subarray(q + 1, q + 17)
        let n = 0
        for (let i = 0; i < 16; i++) n += bits[i]
        tables[id] = buildTable(bits, b.subarray(q + 17, q + 17 + n))
        q += 17 + n
      }
    } else if (marker === 0xffc3) {
      const precision = b[p + 2]
      const height = u16(p + 3)
      const width = u16(p + 5)
      const nc = b[p + 7]
      const comps = []
      for (let i = 0; i < nc; i++) {
        const q = p + 8 + i * 3
        comps.push({ id: b[q], h: b[q + 1] >> 4, v: b[q + 1] & 15 })
      }
      if (comps.some((c) => c.h !== 1 || c.v !== 1)) throw new LjpegError('subsampled lossless JPEG is not supported')
      frame = { precision, height, width, comps }
    } else if (marker === 0xffdd) {
      restart = u16(p + 2)
    } else if (marker >= 0xffc0 && marker <= 0xffcf && marker !== 0xffc4 && marker !== 0xffc8 && marker !== 0xffcc) {
      throw new LjpegError(`not a lossless JPEG (SOF${marker - 0xffc0})`)
    } else if (marker === 0xffda) {
      if (!frame) throw new LjpegError('scan before the frame header')
      const ns = b[p + 2]
      const sel = []
      for (let i = 0; i < ns; i++) {
        const id = b[p + 3 + i * 2]
        const ci = frame.comps.findIndex((c) => c.id === id)
        const t = tables[b[p + 4 + i * 2] >> 4]
        if (ci < 0 || !t) throw new LjpegError('the scan refers to a missing component or Huffman table')
        sel.push({ ci, t })
      }
      const q = p + 3 + ns * 2
      const predictor = b[q]
      const pt = b[q + 2] & 15
      if (ns !== frame.comps.length) throw new LjpegError('multi-scan lossless JPEG is not supported')
      return decodeScan(b, segEnd, end, frame, sel, predictor, pt, restart)
    }
    p = segEnd
  }
}

function decodeScan(b, p, end, frame, sel, predictor, pt, restart) {
  const { width, height, precision } = frame
  const nc = sel.length
  if (width * height * nc > 400_000_000) throw new LjpegError('the lossless JPEG image is too large')
  const out = new Uint16Array(width * height * nc)
  // bit reader with marker handling
  let acc = 0
  let have = 0
  let marker = false
  const fill = () => {
    while (have <= 24) {
      let byte = 0
      if (!marker && p < end) {
        byte = b[p]
        if (byte === 0xff) {
          const next = b[p + 1]
          if (next === 0) p += 2
          else {
            marker = true // a marker: feed zeros until the restart is handled
            byte = 0
          }
        } else p++
      }
      acc = ((acc << 8) | byte) >>> 0
      have += 8
    }
  }
  const getBits = (n) => {
    if (n === 0) return 0
    if (have < n) fill()
    have -= n
    const v = (acc >>> have) & ((1 << n) - 1)
    return v
  }
  const decodeHuff = (t) => {
    if (have < 16) fill()
    const look = (acc >>> (have - 9)) & 511
    const f = t.fast[look]
    if (f >= 0) {
      have -= f >> 8
      return f & 255
    }
    let code = 0
    for (let l = 1; l <= 16; l++) {
      code = (code << 1) | ((acc >>> (have - l)) & 1)
      if (code <= t.maxcode[l]) {
        have -= l
        return t.vals[t.valptr[l] + code - t.mincode[l]]
      }
    }
    throw new LjpegError('bad Huffman code in the lossless JPEG data')
  }
  const diff = (t) => {
    const s = decodeHuff(t)
    if (s === 0) return 0
    if (s === 16) return 32768
    if (s > 16) throw new LjpegError('bad difference size in the lossless JPEG data')
    let v = getBits(s)
    if (v < 1 << (s - 1)) v -= (1 << s) - 1
    return v
  }
  const initial = 1 << (precision - pt - 1)
  const rowLen = width * nc
  let mcu = 0
  let firstRowOfInterval = true
  for (let y = 0; y < height; y++) {
    const row = y * rowLen
    for (let x = 0; x < width; x++) {
      if (restart && mcu > 0 && mcu % restart === 0) {
        // byte-align, skip the RSTn marker, reset prediction
        have = 0
        acc = 0
        while (p < end && b[p] !== 0xff) p++
        if (p + 1 < end && b[p + 1] >= 0xd0 && b[p + 1] <= 0xd7) p += 2
        marker = false
        firstRowOfInterval = true
      }
      const startOfInterval = restart ? mcu % restart === 0 : mcu === 0
      for (let c = 0; c < nc; c++) {
        const i = row + x * nc + c
        let pred
        if (startOfInterval) pred = initial
        else if (firstRowOfInterval || y === 0) pred = out[i - nc]
        else if (x === 0) pred = out[i - rowLen]
        else {
          const ra = out[i - nc]
          const rb = out[i - rowLen]
          const rc = out[i - rowLen - nc]
          switch (predictor) {
            case 1: pred = ra; break
            case 2: pred = rb; break
            case 3: pred = rc; break
            case 4: pred = ra + rb - rc; break
            case 5: pred = ra + ((rb - rc) >> 1); break
            case 6: pred = rb + ((ra - rc) >> 1); break
            case 7: pred = (ra + rb) >> 1; break
            default: pred = ra
          }
        }
        out[i] = (pred + diff(sel[c].t)) & 0xffff
      }
      mcu++
    }
    firstRowOfInterval = false
  }
  if (pt) for (let i = 0; i < out.length; i++) out[i] <<= pt
  return { width, height, components: nc, precision, predictor, data: out }
}
