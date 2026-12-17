// DNG raw development: finds the raw image and the embedded previews in the TIFF structure, reads the
// raw samples (uncompressed, lossless JPEG or Deflate; strips or tiles; 8-32 bits, integer or float),
// then linearises (LinearizationTable, BlackLevel with repeat and row/column deltas, WhiteLevel),
// demosaics a colour filter array (bilinear over the CFAPattern, any repeat size; 2×2 binning for very
// large images), applies the as-shot white balance and the camera colour matrices (ColorMatrix or
// ForwardMatrix, with CameraCalibration and AnalogBalance) to linear sRGB, BaselineExposure, and the sRGB
// curve, and crops to the DefaultCrop. Orientation is left to the caller. Plain JavaScript (types in
// dng.d.ts) so it runs in dng-worker.js.
import { decodeLjpeg } from './ljpeg.js'
import { allImageIfds, nums, num, TAG, unpackBits } from './tiff.js'

export class DngError extends Error {
  constructor(code, en, ko) {
    super(en)
    this.code = code
    this.ko = ko ?? en
  }
}

export const DNG = {
  DNGVersion: 50706,
  UniqueCameraModel: 50708,
  CFAPlaneColor: 50710,
  CFALayout: 50711,
  LinearizationTable: 50712,
  BlackLevelRepeatDim: 50713,
  BlackLevel: 50714,
  BlackLevelDeltaH: 50715,
  BlackLevelDeltaV: 50716,
  WhiteLevel: 50717,
  DefaultScale: 50718,
  DefaultCropOrigin: 50719,
  DefaultCropSize: 50720,
  ColorMatrix1: 50721,
  ColorMatrix2: 50722,
  CameraCalibration1: 50723,
  CameraCalibration2: 50724,
  AnalogBalance: 50727,
  AsShotNeutral: 50728,
  AsShotWhiteXY: 50729,
  BaselineExposure: 50730,
  CalibrationIlluminant1: 50778,
  CalibrationIlluminant2: 50779,
  ActiveArea: 50829,
  ProfileName: 50936,
  ForwardMatrix1: 50964,
  ForwardMatrix2: 50965,
  OpcodeList1: 51008,
  OpcodeList2: 51009,
  OpcodeList3: 51022
}

export const MAX_PIXELS = 100_000_000

const RAW_CFA = 32803
const LINEAR_RAW = 34892

/** The raw image directory (CFA or LinearRaw, full resolution) and the preview images of a TIFF/DNG. */
export function locateImages(b, tiff) {
  const ifds = allImageIfds(tiff)
  let raw = null
  for (const ifd of ifds) {
    const ph = num(ifd, TAG.Photometric, 0)
    if (ph !== RAW_CFA && ph !== LINEAR_RAW) continue
    const sub = num(ifd, TAG.NewSubfileType, 0)
    const area = num(ifd, TAG.ImageWidth, 0) * num(ifd, TAG.ImageLength, 0)
    const score = (sub === 0 ? 1e12 : 0) + area
    if (!raw || score > raw.score) raw = { ifd, score }
  }
  const previews = []
  for (const ifd of ifds) {
    if (raw && ifd === raw.ifd) continue
    const ph = num(ifd, TAG.Photometric, -1)
    const comp = num(ifd, TAG.Compression, 1)
    const w = num(ifd, TAG.ImageWidth, 0)
    const h = num(ifd, TAG.ImageLength, 0)
    if (ph === RAW_CFA || ph === LINEAR_RAW) continue
    const offs = nums(ifd, TAG.StripOffsets) ?? nums(ifd, TAG.TileOffsets)
    const lens = nums(ifd, TAG.StripByteCounts) ?? nums(ifd, TAG.TileByteCounts)
    if ((comp === 7 || comp === 6) && (ph === 6 || ph === 2 || ph === 1) && offs && lens && offs.length === 1) {
      const o = offs[0]
      const n = lens[0]
      if (o + n <= b.length && b[o] === 0xff && b[o + 1] === 0xd8) previews.push({ ifd, kind: 'jpeg', width: w, height: h, offset: o, length: n })
    } else if (comp === 1 && ph === 2 && num(ifd, TAG.SamplesPerPixel, 1) >= 3 && num(ifd, TAG.BitsPerSample, 8) === 8 && offs && lens && w && h) {
      previews.push({ ifd, kind: 'rgb', width: w, height: h, offset: offs[0], length: lens.reduce((a, c) => a + c, 0) })
    }
    const jo = num(ifd, TAG.JPEGInterchangeFormat, 0)
    const jl = num(ifd, TAG.JPEGInterchangeFormatLength, 0)
    if (jo && jl && jo + jl <= b.length && b[jo] === 0xff && b[jo + 1] === 0xd8 && !previews.some((p) => p.offset === jo)) {
      previews.push({ ifd, kind: 'jpeg', width: 0, height: 0, offset: jo, length: jl })
    }
  }
  previews.sort((a, c) => c.width * c.height - a.width * a.height)
  return { raw: raw ? raw.ifd : null, previews }
}

/** Uncompressed 8-bit RGB preview strips → RGBA. */
export function readRgbPreview(b, ifd) {
  const w = num(ifd, TAG.ImageWidth, 0)
  const h = num(ifd, TAG.ImageLength, 0)
  const spp = num(ifd, TAG.SamplesPerPixel, 3)
  const offs = nums(ifd, TAG.StripOffsets)
  const lens = nums(ifd, TAG.StripByteCounts)
  const out = new Uint8ClampedArray(w * h * 4)
  let px = 0
  for (let s = 0; s < offs.length && px < w * h; s++) {
    const end = Math.min(b.length, offs[s] + lens[s])
    for (let p = offs[s]; p + spp <= end && px < w * h; p += spp, px++) {
      out[px * 4] = b[p]
      out[px * 4 + 1] = b[p + 1]
      out[px * 4 + 2] = b[p + 2]
      out[px * 4 + 3] = 255
    }
  }
  return { width: w, height: h, data: out }
}

// ---------------------------------------------------------------------------------------------
// Raw samples

async function inflate(bytes) {
  if (typeof DecompressionStream === 'undefined') throw new DngError('dng-deflate', 'This browser cannot inflate Deflate-compressed raw data.', '이 브라우저는 Deflate로 압축된 raw 데이터를 풀 수 없습니다.')
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

function halfBitsToFloat(h) {
  const e = (h >> 10) & 31
  const m = h & 1023
  const s = h & 0x8000 ? -1 : 1
  if (e === 0) return s * m * 5.960464477539063e-8
  if (e === 31) return m ? NaN : s * Infinity
  return s * (1 + m / 1024) * Math.pow(2, e - 15)
}

/** Undoes the TIFF floating-point predictor (Adobe tech note 3) on one row of `w * spp` samples. */
function floatPredictorRow(src, w, spp, bytesPer, out, outOffset) {
  const n = w * spp
  const row = src
  for (let i = spp; i < n * bytesPer; i++) row[i] = (row[i] + row[i - spp]) & 255
  for (let i = 0; i < n; i++) {
    let v = 0
    for (let k = 0; k < bytesPer; k++) v = v * 256 + row[k * n + i] // big-endian byte planes
    if (bytesPer === 2) out[outOffset + i] = halfBitsToFloat(v)
    else if (bytesPer === 4) {
      F32U[0] = v >>> 0
      out[outOffset + i] = F32[0]
    } else {
      // 24-bit float: 1 sign, 7 exponent, 16 mantissa
      const s = v & 0x800000 ? -1 : 1
      const e = (v >> 16) & 127
      const m = v & 0xffff
      out[outOffset + i] = e === 0 ? s * m * Math.pow(2, -78) : s * (1 + m / 65536) * Math.pow(2, e - 63)
    }
  }
}
const F32 = new Float32Array(1)
const F32U = new Uint32Array(F32.buffer)

/** Reads the raw samples of `ifd` into one array of width × height × samplesPerPixel. */
export async function readRawSamples(b, tiff, ifd, onProgress) {
  const width = num(ifd, TAG.ImageWidth, 0)
  const height = num(ifd, TAG.ImageLength, 0)
  const spp = num(ifd, TAG.SamplesPerPixel, 1)
  const bps = num(ifd, TAG.BitsPerSample, 16)
  const comp = num(ifd, TAG.Compression, 1)
  const fmt = num(ifd, TAG.SampleFormat, 1)
  const predictor = num(ifd, TAG.Predictor, 1)
  const planar = num(ifd, TAG.PlanarConfiguration, 1)
  if (!width || !height) throw new DngError('dng-size', 'The raw image has no size.', 'raw 이미지 크기 정보가 없습니다.')
  if (width * height > MAX_PIXELS) {
    throw new DngError('dng-too-large', `The raw image has ${Math.round((width * height) / 1e6)} megapixels; this preview develops up to ${MAX_PIXELS / 1e6} MP.`, `raw 이미지가 ${Math.round((width * height) / 1e6)}메가픽셀입니다. 이 미리보기는 ${MAX_PIXELS / 1e6}MP까지 현상합니다.`)
  }
  if (planar !== 1 && spp > 1) throw new DngError('dng-planar', 'Planar raw data is not supported.', '평면(planar) 배치 raw 데이터는 지원하지 않습니다.')
  if (![1, 7, 8].includes(comp)) {
    const what = comp === 34892 ? 'lossy JPEG (DNG 1.4)' : comp === 52546 ? 'JPEG XL (DNG 1.7)' : `compression ${comp}`
    throw new DngError('dng-compression', `The raw data uses ${what}, which this preview cannot decode. The embedded preview is shown instead.`, `raw 데이터가 ${what} 방식이라 이 미리보기에서 풀 수 없습니다. 내장 미리보기를 대신 보여 줍니다.`)
  }
  const isFloat = fmt === 3
  if (isFloat && comp !== 8 && bps !== 32) throw new DngError('dng-float', `${bps}-bit float raw data is only read with Deflate compression.`, `${bps}비트 부동소수 raw 데이터는 Deflate 압축일 때만 읽습니다.`)
  if (!isFloat && (bps < 1 || bps > 16) && !(bps === 32 && comp === 1)) throw new DngError('dng-bits', `${bps}-bit raw samples are not supported.`, `${bps}비트 raw 샘플은 지원하지 않습니다.`)
  const data = isFloat ? new Float32Array(width * height * spp) : bps > 16 ? new Float32Array(width * height * spp) : new Uint16Array(width * height * spp)
  const tiled = ifd.entries.has(TAG.TileWidth)
  const tw = tiled ? num(ifd, TAG.TileWidth, width) : width
  const th = tiled ? num(ifd, TAG.TileLength, height) : Math.min(height, num(ifd, TAG.RowsPerStrip, height) || height)
  const offs = nums(ifd, tiled ? TAG.TileOffsets : TAG.StripOffsets)
  const lens = nums(ifd, tiled ? TAG.TileByteCounts : TAG.StripByteCounts)
  if (!offs || !lens) throw new DngError('dng-layout', 'The raw image has no strip or tile offsets.', 'raw 이미지의 스트립/타일 위치 정보가 없습니다.')
  const across = tiled ? Math.ceil(width / tw) : 1
  const down = Math.ceil(height / th)
  let missing = 0
  const total = across * down
  for (let t = 0; t < total; t++) {
    if (t >= offs.length) {
      missing++
      continue
    }
    const tx = (t % across) * tw
    const ty = Math.floor(t / across) * th
    const o = offs[t]
    const n = Math.min(lens[t] ?? 0, b.length - o)
    if (!(o < b.length) || n <= 0) {
      missing++
      continue
    }
    const tileW = tiled ? tw : width
    const rows = Math.min(th, height - ty)
    const tileRowSamples = tileW * spp
    // per-tile samples in a scratch buffer, then copied into place (tiles may overhang the edge)
    let samples
    if (comp === 7) {
      try {
        const j = decodeLjpeg(b, o, o + n)
        samples = j.data
      } catch (e) {
        missing++
        if (t === 0) throw new DngError('dng-ljpeg', `The lossless JPEG raw data cannot be decoded: ${e.message}`, `무손실 JPEG raw 데이터를 풀 수 없습니다: ${e.message}`)
        continue
      }
    } else {
      let src = b.subarray(o, o + n)
      if (comp === 8) src = await inflate(src)
      const count = tileRowSamples * (tiled ? th : rows)
      if (isFloat) {
        samples = new Float32Array(count)
        const bytesPer = bps / 8
        const rowBytes = tileRowSamples * bytesPer
        const sdv = new DataView(src.buffer, src.byteOffset, src.byteLength)
        for (let r = 0; r < count / tileRowSamples && (r + 1) * rowBytes <= src.length; r++) {
          if (predictor === 3) floatPredictorRow(src.subarray(r * rowBytes, (r + 1) * rowBytes), tileW, spp, bytesPer, samples, r * tileRowSamples)
          else
            for (let i = 0; i < tileRowSamples; i++) {
              const q = r * rowBytes + i * bytesPer
              samples[r * tileRowSamples + i] = bytesPer === 4 ? sdv.getFloat32(q, tiff.le) : bytesPer === 2 ? halfBitsToFloat(sdv.getUint16(q, tiff.le)) : 0
            }
        }
      } else if (bps === 16) {
        samples = new Uint16Array(count)
        const sdv = new DataView(src.buffer, src.byteOffset, src.byteLength)
        const m = Math.min(count, src.length >> 1)
        for (let i = 0; i < m; i++) samples[i] = sdv.getUint16(i * 2, tiff.le)
      } else if (bps === 32) {
        samples = new Float32Array(count)
        const sdv = new DataView(src.buffer, src.byteOffset, src.byteLength)
        const m = Math.min(count, src.length >> 2)
        for (let i = 0; i < m; i++) samples[i] = sdv.getUint32(i * 4, tiff.le)
      } else {
        samples = new Uint16Array(count)
        // rows start on byte boundaries
        const rowBytes = Math.ceil((tileRowSamples * bps) / 8)
        for (let r = 0; r * rowBytes < src.length && r < count / tileRowSamples; r++) unpackBits(src.subarray(r * rowBytes, (r + 1) * rowBytes), bps, tileRowSamples, samples, r * tileRowSamples)
      }
      if (predictor === 2 && !isFloat) {
        const mask = bps >= 16 ? 0xffff : (1 << bps) - 1
        for (let r = 0; r < count / tileRowSamples; r++) {
          const base = r * tileRowSamples
          for (let i = spp; i < tileRowSamples; i++) samples[base + i] = (samples[base + i] + samples[base + i - spp]) & mask
        }
      }
    }
    // place: samples are a row-major stream of tileW × spp per row
    const cols = Math.min(tw, width - tx)
    for (let r = 0; r < rows; r++) {
      const srcBase = r * tileRowSamples
      if (srcBase >= samples.length) break
      const dst = ((ty + r) * width + tx) * spp
      const len = Math.min(cols * spp, samples.length - srcBase)
      data.set(samples.subarray(srcBase, srcBase + len), dst)
    }
    if (onProgress && (t & 7) === 0) onProgress(t / total)
  }
  return { width, height, spp, bps, isFloat: isFloat || bps > 16, data, missing, compression: comp }
}

// ---------------------------------------------------------------------------------------------
// Colour

const mat3 = (v) => (v && v.length >= 9 ? [v.slice(0, 3), v.slice(3, 6), v.slice(6, 9)] : null)
const mul = (a, b) => a.map((r) => [0, 1, 2].map((j) => r[0] * b[0][j] + r[1] * b[1][j] + r[2] * b[2][j]))
function inv(m) {
  const [[a, b, c], [d, e, f], [g, h, i]] = m
  const A = e * i - f * h
  const B = -(d * i - f * g)
  const C = d * h - e * g
  const det = a * A + b * B + c * C
  if (!det || !Number.isFinite(det)) return null
  return [
    [A / det, -(b * i - c * h) / det, (b * f - c * e) / det],
    [B / det, (a * i - c * g) / det, -(a * f - c * d) / det],
    [C / det, -(a * h - b * g) / det, (a * e - b * d) / det]
  ]
}
const diag = (v) => [
  [v[0], 0, 0],
  [0, v[1], 0],
  [0, 0, v[2]]
]

// linear sRGB (D65) → XYZ, and XYZ (D50) → linear sRGB (Bradford adapted)
const SRGB_TO_XYZ = [
  [0.4124564, 0.3575761, 0.1804375],
  [0.2126729, 0.7151522, 0.072175],
  [0.0193339, 0.119192, 0.9503041]
]
const XYZD50_TO_SRGB = [
  [3.1338561, -1.6168667, -0.4906146],
  [-0.9787684, 1.9161415, 0.033454],
  [0.0719453, -0.2289914, 1.4052427]
]

const DAYLIGHT = new Set([1, 4, 9, 10, 20, 21, 22, 23])

/** Camera (white balanced, neutral = 1,1,1) → linear sRGB, and what it was built from. */
export function colourTransform(ifd0, rawIfd) {
  const get = (tag) => nums(rawIfd, tag) ?? nums(ifd0, tag)
  const ill1 = num(ifd0, DNG.CalibrationIlluminant1, 0)
  const ill2 = num(ifd0, DNG.CalibrationIlluminant2, 0)
  const cm1 = mat3(get(DNG.ColorMatrix1))
  const cm2 = mat3(get(DNG.ColorMatrix2))
  const fm1 = mat3(get(DNG.ForwardMatrix1))
  const fm2 = mat3(get(DNG.ForwardMatrix2))
  // the calibration nearest daylight (no interpolation by colour temperature)
  const use2 = !!cm2 && (DAYLIGHT.has(ill2) || !DAYLIGHT.has(ill1))
  const cm = use2 ? cm2 : cm1
  const fm = use2 ? fm2 ?? null : fm1 ?? null
  const ill = use2 ? ill2 : ill1
  const cc = mat3(get(use2 ? DNG.CameraCalibration2 : DNG.CameraCalibration1))
  const ab = get(DNG.AnalogBalance)
  if (fm) return { matrix: mul(XYZD50_TO_SRGB, fm), source: `ForwardMatrix${use2 ? 2 : 1}`, illuminant: ill }
  if (!cm) return { matrix: diag([1, 1, 1]), source: 'none', illuminant: 0 }
  let xyzToCam = cm
  if (cc) xyzToCam = mul(cc, xyzToCam)
  if (ab && ab.length >= 3) xyzToCam = mul(diag(ab), xyzToCam)
  const camRgb = mul(xyzToCam, SRGB_TO_XYZ)
  for (const row of camRgb) {
    const s = row[0] + row[1] + row[2]
    if (s) for (let j = 0; j < 3; j++) row[j] /= s
  }
  const m = inv(camRgb)
  return { matrix: m ?? diag([1, 1, 1]), source: m ? `ColorMatrix${use2 ? 2 : 1}` : 'none', illuminant: ill }
}

// ---------------------------------------------------------------------------------------------
// Development

const SRGB = (() => {
  const t = new Uint8Array(4097)
  for (let i = 0; i <= 4096; i++) {
    const v = i / 4096
    t[i] = Math.round(255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055))
  }
  return t
})()

/** Develops raw samples into 8-bit sRGB RGBA (cropped, not rotated). */
export function develop(raw, ifd0, rawIfd, opts = {}, onProgress) {
  const { width: RW, height: RH, spp, data } = raw
  const notes = []
  const ph = num(rawIfd, TAG.Photometric, RAW_CFA)
  // active area and default crop
  const aa = nums(rawIfd, DNG.ActiveArea)
  let top = 0
  let left = 0
  let bottom = RH
  let right = RW
  if (aa && aa.length >= 4 && aa[2] > aa[0] && aa[3] > aa[1] && aa[2] <= RH && aa[3] <= RW) [top, left, bottom, right] = aa
  const AW = right - left
  const AH = bottom - top
  const co = nums(rawIfd, DNG.DefaultCropOrigin)
  const cs = nums(rawIfd, DNG.DefaultCropSize)
  let cx = 0
  let cy = 0
  let cw = AW
  let ch = AH
  if (co && cs && cs[0] > 0 && cs[1] > 0) {
    cx = Math.max(0, Math.round(co[0]))
    cy = Math.max(0, Math.round(co[1]))
    cw = Math.min(AW - cx, Math.round(cs[0]))
    ch = Math.min(AH - cy, Math.round(cs[1]))
    if (cw <= 0 || ch <= 0) {
      cx = cy = 0
      cw = AW
      ch = AH
    }
  }
  // levels
  const lin = nums(rawIfd, DNG.LinearizationTable)
  const repeat = nums(rawIfd, DNG.BlackLevelRepeatDim) ?? [1, 1]
  const br = Math.max(1, repeat[0] | 0)
  const bc = Math.max(1, repeat[1] | 0)
  const black = nums(rawIfd, DNG.BlackLevel) ?? [0]
  const dH = nums(rawIfd, DNG.BlackLevelDeltaH)
  const dV = nums(rawIfd, DNG.BlackLevelDeltaV)
  const defWhite = raw.isFloat ? 1 : lin ? lin.length && Math.max(...lin) : Math.pow(2, raw.bps) - 1
  const white = nums(rawIfd, DNG.WhiteLevel) ?? [defWhite]
  const blackAt = (y, x, s) => {
    const k = ((y % br) * bc + (x % bc)) * spp + s
    let v = black.length > k ? black[k] : black[s] ?? black[0] ?? 0
    if (dH && x < dH.length) v += dH[x]
    if (dV && y < dV.length) v += dV[y]
    return v
  }
  const uniformBlack = black.every((v) => v === black[0]) && !dH && !dV
  // white balance
  const neutral = nums(rawIfd, DNG.AsShotNeutral) ?? nums(ifd0, DNG.AsShotNeutral)
  const camSpp = ph === RAW_CFA ? 3 : spp
  let wb = [1, 1, 1]
  if (neutral && neutral.length >= 3 && neutral.every((v) => v > 0)) wb = [1 / neutral[0], 1 / neutral[1], 1 / neutral[2]]
  else if (camSpp === 3) notes.push('no AsShotNeutral: white balance left as recorded')
  const wbMin = Math.min(...wb)
  const wbn = wb.map((v) => v / wbMin)
  const colour = colourTransform(ifd0, rawIfd)
  const M = colour.matrix
  const baseline = num(ifd0, DNG.BaselineExposure, num(rawIfd, DNG.BaselineExposure, 0)) || 0
  const gain = Math.pow(2, baseline + (opts.exposure ?? 0)) * wbMin
  const norm = (v, y, x, s) => {
    if (lin && !raw.isFloat) v = lin[Math.min(lin.length - 1, v | 0)]
    const bl = uniformBlack ? black[0] ?? 0 : blackAt(y, x, s)
    const w = white[s] ?? white[0]
    const r = (v - bl) / (w - bl)
    return r > 0 ? (r < 1 ? r : 1) : 0
  }
  // output
  let half = false
  let OW = cw
  let OH = ch
  const out = { width: 0, height: 0, data: null, notes, colour, wb: wbn, baseline, half: false }
  const finish = (r, g, b, o, rgba) => {
    // r, g, b: white-balanced camera values 0..1 (clipped)
    let R = (M[0][0] * r + M[0][1] * g + M[0][2] * b) * gain
    let G = (M[1][0] * r + M[1][1] * g + M[1][2] * b) * gain
    let B = (M[2][0] * r + M[2][1] * g + M[2][2] * b) * gain
    rgba[o] = R > 0 ? (R < 1 ? SRGB[(R * 4096 + 0.5) | 0] : 255) : 0
    rgba[o + 1] = G > 0 ? (G < 1 ? SRGB[(G * 4096 + 0.5) | 0] : 255) : 0
    rgba[o + 2] = B > 0 ? (B < 1 ? SRGB[(B * 4096 + 0.5) | 0] : 255) : 0
    rgba[o + 3] = 255
  }

  if (ph !== RAW_CFA) {
    // LinearRaw (already one value per colour) or monochrome
    const rgba = new Uint8ClampedArray(OW * OH * 4)
    for (let y = 0; y < OH; y++) {
      const ry = top + cy + y
      for (let x = 0; x < OW; x++) {
        const rx = left + cx + x
        const p = (ry * RW + rx) * spp
        const o = (y * OW + x) * 4
        if (spp >= 3) {
          const r = Math.min(1, norm(data[p], ry - top, rx - left, 0) * wbn[0])
          const g = Math.min(1, norm(data[p + 1], ry - top, rx - left, 1) * wbn[1])
          const b = Math.min(1, norm(data[p + 2], ry - top, rx - left, 2) * wbn[2])
          finish(r, g, b, o, rgba)
        } else {
          const v = norm(data[p], ry - top, rx - left, 0) * Math.pow(2, baseline + (opts.exposure ?? 0))
          rgba[o] = rgba[o + 1] = rgba[o + 2] = v >= 1 ? 255 : SRGB[(v * 4096 + 0.5) | 0]
          rgba[o + 3] = 255
        }
      }
      if (onProgress && (y & 63) === 0) onProgress(y / OH)
    }
    out.width = OW
    out.height = OH
    out.data = rgba
    return out
  }

  // CFA
  if (spp !== 1) throw new DngError('dng-cfa', 'A colour filter array image must have one sample per pixel.', '컬러 필터 배열 이미지는 픽셀당 샘플이 하나여야 합니다.')
  const dim = nums(rawIfd, TAG.CFARepeatPatternDim) ?? [2, 2]
  const pr = Math.max(1, dim[0] | 0)
  const pc = Math.max(1, dim[1] | 0)
  const patRaw = nums(rawIfd, TAG.CFAPattern) ?? nums(ifd0, TAG.CFAPattern)
  if (!patRaw || patRaw.length < pr * pc) throw new DngError('dng-cfa', 'The raw image has no CFAPattern.', 'raw 이미지에 CFAPattern 정보가 없습니다.')
  const planes = nums(rawIfd, DNG.CFAPlaneColor) ?? [0, 1, 2]
  const pat = patRaw.slice(0, pr * pc).map((v) => planes.indexOf(v))
  if (pat.some((v) => v < 0 || v > 2) || planes.length > 3) throw new DngError('dng-cfa-colours', 'Only red/green/blue colour filter arrays are supported.', '빨강/초록/파랑 컬러 필터 배열만 지원합니다.')
  if (num(rawIfd, DNG.CFALayout, 1) !== 1) throw new DngError('dng-cfa-layout', 'Staggered colour filter layouts are not supported.', '엇갈린 컬러 필터 배치는 지원하지 않습니다.')
  // colour of active-area pixel (x, y): the pattern starts at the active area's corner
  const colourAt = (y, x) => pat[(y % pr) * pc + (x % pc)]

  // normalised mosaic over the crop plus a 2-pixel margin inside the active area
  const mx0 = Math.max(0, cx - 2)
  const my0 = Math.max(0, cy - 2)
  const mx1 = Math.min(AW, cx + cw + 2)
  const my1 = Math.min(AH, cy + ch + 2)
  const MW = mx1 - mx0
  const MH = my1 - my0
  half = (opts.half ?? MW * MH > 48_000_000) && pr === 2 && pc === 2
  const mosaic = new Float32Array(MW * MH)
  const colourMap = new Uint8Array(MW * MH)
  for (let y = 0; y < MH; y++) {
    const ay = my0 + y
    const rowBase = (top + ay) * RW + left
    for (let x = 0; x < MW; x++) {
      const ax = mx0 + x
      const c = colourAt(ay, ax)
      colourMap[y * MW + x] = c
      mosaic[y * MW + x] = Math.min(1, norm(data[rowBase + ax], ay, ax, 0) * wbn[c])
    }
    if (onProgress && (y & 127) === 0) onProgress(0.3 * (y / MH))
  }

  if (half) {
    // 2×2 binning: one output pixel per pattern cell
    OW = cw >> 1
    OH = ch >> 1
    const rgba = new Uint8ClampedArray(OW * OH * 4)
    const ox = cx - mx0
    const oy = cy - my0
    for (let y = 0; y < OH; y++) {
      for (let x = 0; x < OW; x++) {
        const s = [0, 0, 0]
        const n = [0, 0, 0]
        for (let k = 0; k < 4; k++) {
          const yy = oy + y * 2 + (k >> 1)
          const xx = ox + x * 2 + (k & 1)
          const i = yy * MW + xx
          s[colourMap[i]] += mosaic[i]
          n[colourMap[i]]++
        }
        finish(n[0] ? s[0] / n[0] : 0, n[1] ? s[1] / n[1] : 0, n[2] ? s[2] / n[2] : 0, (y * OW + x) * 4, rgba)
      }
      if (onProgress && (y & 63) === 0) onProgress(0.3 + 0.7 * (y / OH))
    }
    notes.push('developed at half size (2×2 binning) because the image is very large')
    Object.assign(out, { width: OW, height: OH, data: rgba, half: true })
    return out
  }

  // bilinear demosaic over the pattern: for each pattern cell and missing colour, the same-colour
  // neighbours within one pixel (two when the pattern has none that close, e.g. X-Trans)
  const neigh = []
  for (let py = 0; py < pr; py++) {
    for (let px = 0; px < pc; px++) {
      const lists = []
      for (let c = 0; c < 3; c++) {
        let list = []
        for (const radius of [1, 2, 3]) {
          list = []
          for (let dy = -radius; dy <= radius; dy++)
            for (let dx = -radius; dx <= radius; dx++) if ((dy || dx) && pat[(((py + dy) % pr) + pr) % pr * pc + ((((px + dx) % pc) + pc) % pc)] === c) list.push([dy, dx])
          if (list.length) break
        }
        lists.push(list)
      }
      neigh.push(lists)
    }
  }
  const rgba = new Uint8ClampedArray(cw * ch * 4)
  const v = [0, 0, 0]
  for (let y = 0; y < ch; y++) {
    const my = cy - my0 + y
    const ay = cy + y
    for (let x = 0; x < cw; x++) {
      const mxx = cx - mx0 + x
      const ax = cx + x
      const i = my * MW + mxx
      const own = colourMap[i]
      const lists = neigh[(ay % pr) * pc + (ax % pc)]
      for (let c = 0; c < 3; c++) {
        if (c === own) {
          v[c] = mosaic[i]
          continue
        }
        const list = lists[c]
        let s = 0
        let n = 0
        for (let k = 0; k < list.length; k++) {
          const yy = my + list[k][0]
          const xx = mxx + list[k][1]
          if (yy < 0 || xx < 0 || yy >= MH || xx >= MW) continue
          s += mosaic[yy * MW + xx]
          n++
        }
        v[c] = n ? s / n : 0
      }
      finish(v[0], v[1], v[2], (y * cw + x) * 4, rgba)
    }
    if (onProgress && (y & 63) === 0) onProgress(0.3 + 0.7 * (y / ch))
  }
  Object.assign(out, { width: cw, height: ch, data: rgba })
  return out
}

/** Short summary of the raw IFD for the information table. */
export function rawSummary(rawIfd) {
  const dim = nums(rawIfd, TAG.CFARepeatPatternDim) ?? [2, 2]
  const pat = nums(rawIfd, TAG.CFAPattern)
  const planes = nums(rawIfd, DNG.CFAPlaneColor) ?? [0, 1, 2]
  const names = 'RGBCMYW'
  let cfa = null
  if (pat) {
    const cells = pat.slice(0, dim[0] * dim[1]).map((v) => names[planes.indexOf(v)] ?? '?')
    cfa = dim[0] === 2 && dim[1] === 2 ? cells.join('') : `${dim[0]}×${dim[1]} ${cells.join('')}`
  }
  return {
    width: num(rawIfd, TAG.ImageWidth, 0),
    height: num(rawIfd, TAG.ImageLength, 0),
    bits: num(rawIfd, TAG.BitsPerSample, 0),
    spp: num(rawIfd, TAG.SamplesPerPixel, 1),
    compression: num(rawIfd, TAG.Compression, 1),
    photometric: num(rawIfd, TAG.Photometric, 0),
    tiled: rawIfd.entries.has(TAG.TileWidth),
    cfa,
    black: nums(rawIfd, DNG.BlackLevel),
    white: nums(rawIfd, DNG.WhiteLevel),
    activeArea: nums(rawIfd, DNG.ActiveArea),
    cropOrigin: nums(rawIfd, DNG.DefaultCropOrigin),
    cropSize: nums(rawIfd, DNG.DefaultCropSize),
    linearization: (nums(rawIfd, DNG.LinearizationTable) ?? []).length,
    opcodes: [DNG.OpcodeList1, DNG.OpcodeList2, DNG.OpcodeList3].filter((t) => rawIfd.entries.has(t)).map((t) => t - (t === DNG.OpcodeList3 ? 51019 : 51007))
  }
}
