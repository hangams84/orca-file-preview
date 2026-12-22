/** Per-pixel work of the medical viewer: a slice through window/level and a colour map into RGBA, a
 *  maximum intensity projection (MIP) ray cast, max-pooled downsampling for it, and the value histogram.
 *  These stay in TypeScript: a Rust port of the MIP (fpcore) gave identical output but only ×0.9–1.15 the
 *  speed (both are bound by memory access and the same per-sample arithmetic), and a slice of 512×512 takes
 *  under 3 ms here. */
import type { VoxelArray } from './volume.ts'

export type ColormapName = 'grey' | 'inverted' | 'hot' | 'viridis' | 'cool'
export const COLORMAPS: ColormapName[] = ['grey', 'inverted', 'hot', 'viridis', 'cool']

/** viridis (matplotlib, CC0) at ten even stops, interpolated */
const VIRIDIS = [0x440154, 0x482878, 0x3e4a89, 0x31688e, 0x26828e, 0x1f9e89, 0x35b779, 0x6dcd59, 0xb4de2c, 0xfde725]

/** 256 packed RGBA entries (little-endian: R in the low byte) for a colour map. */
export function colormapLut(name: ColormapName): Uint32Array {
  const lut = new Uint32Array(256)
  for (let i = 0; i < 256; i++) {
    let r: number, g: number, b: number
    const t = i / 255
    switch (name) {
      case 'inverted':
        r = g = b = 255 - i
        break
      case 'hot':
        r = Math.min(255, Math.round(t * 3 * 255))
        g = Math.min(255, Math.max(0, Math.round((t * 3 - 1) * 255)))
        b = Math.min(255, Math.max(0, Math.round((t * 3 - 2) * 255)))
        break
      case 'viridis': {
        const x = t * (VIRIDIS.length - 1)
        const k = Math.min(VIRIDIS.length - 2, Math.floor(x))
        const f = x - k
        const a = VIRIDIS[k]
        const c = VIRIDIS[k + 1]
        r = Math.round(((a >> 16) & 255) * (1 - f) + ((c >> 16) & 255) * f)
        g = Math.round(((a >> 8) & 255) * (1 - f) + ((c >> 8) & 255) * f)
        b = Math.round((a & 255) * (1 - f) + (c & 255) * f)
        break
      }
      case 'cool':
        // blue → white → red (diverging), for signed maps
        if (t < 0.5) {
          const f = t * 2
          r = Math.round(59 + (240 - 59) * f)
          g = Math.round(76 + (240 - 76) * f)
          b = Math.round(192 + (240 - 192) * f)
        } else {
          const f = (t - 0.5) * 2
          r = Math.round(240 + (180 - 240) * f)
          g = Math.round(240 + (4 - 240) * f)
          b = Math.round(240 + (38 - 240) * f)
        }
        break
      default:
        r = g = b = i
    }
    lut[i] = (r | (g << 8) | (b << 16) | (255 << 24)) >>> 0
  }
  return lut
}

/** Window/level and colour map for one draw: display value = raw × slope + intercept; [lo, hi] maps to the
 *  map's 256 entries (below: the first, above: the last). */
export interface Mapping {
  slope: number
  intercept: number
  lo: number
  hi: number
  lut: Uint32Array
}

/** LUT index (0..255) of a display value. NaN → 0. */
export function lutIndex(d: number, lo: number, hi: number): number {
  const t = (d - lo) / (hi - lo)
  if (!(t > 0)) return 0
  if (t >= 1) return 255
  return Math.floor(t * 255 + 0.5)
}

let rawCache: { key: string; table: Uint32Array; min: number } | null = null

/** A raw-value → RGBA table for 8/16-bit integer data (65,536 entries at most), cached per mapping. */
function rawTable(src: VoxelArray, m: Mapping): { table: Uint32Array; min: number } | null {
  let min: number
  let size: number
  if (src instanceof Uint8Array) [min, size] = [0, 256]
  else if (src instanceof Int8Array) [min, size] = [-128, 256]
  else if (src instanceof Uint16Array) [min, size] = [0, 65536]
  else if (src instanceof Int16Array) [min, size] = [-32768, 65536]
  else return null
  const key = `${min}|${size}|${m.slope}|${m.intercept}|${m.lo}|${m.hi}|${lutId(m.lut)}`
  if (rawCache?.key === key) return rawCache
  const table = new Uint32Array(size)
  for (let r = 0; r < size; r++) table[r] = m.lut[lutIndex((r + min) * m.slope + m.intercept, m.lo, m.hi)]
  rawCache = { key, table, min }
  return rawCache
}

const lutIds = new WeakMap<Uint32Array, number>()
let nextLut = 1
function lutId(l: Uint32Array): number {
  let id = lutIds.get(l)
  if (!id) lutIds.set(l, (id = nextLut++))
  return id
}

/** Writes a `w`×`h` slice into `out` (packed RGBA): pixel (x, y) reads `src[(base + x·stepU + y·stepV) · comp]`.
 *  RGB data (comp 3) windows each channel and ignores the colour map. */
export function renderSlice(src: VoxelArray, comp: 1 | 3, base: number, stepU: number, stepV: number, w: number, h: number, m: Mapping, out: Uint32Array): void {
  if (comp === 3) {
    const span = m.hi - m.lo
    for (let y = 0; y < h; y++) {
      let p = base + y * stepV
      let o = y * w
      for (let x = 0; x < w; x++, p += stepU, o++) {
        const q = p * 3
        const r = lutIndex(src[q] * m.slope + m.intercept, m.lo, m.lo + span)
        const g = lutIndex(src[q + 1] * m.slope + m.intercept, m.lo, m.lo + span)
        const b = lutIndex(src[q + 2] * m.slope + m.intercept, m.lo, m.lo + span)
        out[o] = (r | (g << 8) | (b << 16) | 0xff000000) >>> 0
      }
    }
    return
  }
  const t = rawTable(src, m)
  if (t) {
    const { table, min } = t
    for (let y = 0; y < h; y++) {
      let p = base + y * stepV
      let o = y * w
      for (let x = 0; x < w; x++, p += stepU, o++) out[o] = table[src[p] - min]
    }
    return
  }
  const { slope, intercept, lo, hi, lut } = m
  for (let y = 0; y < h; y++) {
    let p = base + y * stepV
    let o = y * w
    for (let x = 0; x < w; x++, p += stepU, o++) out[o] = lut[lutIndex(src[p] * slope + intercept, lo, hi)]
  }
}

/** Max-pools a volume (display values, RGB as the channel mean) so no axis exceeds `cap` voxels. */
export function downsampleMax(src: VoxelArray, comp: 1 | 3, dims: [number, number, number], slope: number, intercept: number, cap: number): { data: Float32Array; dims: [number, number, number]; factor: [number, number, number] } {
  const f = dims.map((n) => Math.max(1, Math.ceil(n / cap))) as [number, number, number]
  const nd = dims.map((n, a) => Math.ceil(n / f[a])) as [number, number, number]
  const out = new Float32Array(nd[0] * nd[1] * nd[2]).fill(-Infinity)
  const [nx, ny, nz] = dims
  // output column of each input column (no division per voxel)
  const col = new Int32Array(nx)
  for (let i = 0; i < nx; i++) col[i] = Math.floor(i / f[0])
  // max of the raw values first, rescaled once per output voxel (a positive slope keeps the order)
  const flip = slope < 0
  for (let k = 0; k < nz; k++) {
    const ko = Math.floor(k / f[2]) * nd[0] * nd[1]
    for (let j = 0; j < ny; j++) {
      const jo = ko + Math.floor(j / f[1]) * nd[0]
      let p = (k * ny + j) * nx
      if (comp === 3) {
        for (let i = 0; i < nx; i++, p++) {
          const v = (src[p * 3] + src[p * 3 + 1] + src[p * 3 + 2]) / 3
          const o = jo + col[i]
          if (v > out[o]) out[o] = v
        }
      } else if (flip) {
        for (let i = 0; i < nx; i++, p++) {
          const v = -src[p]
          const o = jo + col[i]
          if (v > out[o]) out[o] = v
        }
      } else {
        for (let i = 0; i < nx; i++, p++) {
          const v = src[p]
          const o = jo + col[i]
          if (v > out[o]) out[o] = v
        }
      }
    }
  }
  for (let o = 0; o < out.length; o++) {
    const v = out[o]
    if (v !== -Infinity) out[o] = (flip ? -v : v) * slope + intercept
  }
  return { data: out, dims: nd, factor: f }
}

/** Orthographic MIP: output pixel (x, y) casts the ray p(t) = c + ex·fx + ey·fy + t·ez (voxel units,
 *  fx = x + 0.5 − w/2, fy = y + 0.5 − h/2; integer t) through the volume and keeps the largest sample
 *  (nearest voxel). `m` holds ex, ey, ez; `c` the centre. Pixels whose ray misses the volume get −∞. */
export function mipRender(vol: Float32Array, dims: [number, number, number], m: readonly number[], c: readonly number[], w: number, h: number): Float32Array {
  const [nx, ny, nz] = dims
  const out = new Float32Array(w * h)
  const n = [nx, ny, nz]
  const sxy = nx * ny
  for (let y = 0; y < h; y++) {
    const fy = y + 0.5 - h / 2
    for (let x = 0; x < w; x++) {
      const fx = x + 0.5 - w / 2
      const p0 = [c[0] + m[0] * fx + m[3] * fy, c[1] + m[1] * fx + m[4] * fy, c[2] + m[2] * fx + m[5] * fy]
      const d = [m[6], m[7], m[8]]
      let t0 = -Infinity
      let t1 = Infinity
      for (let a = 0; a < 3; a++) {
        if (Math.abs(d[a]) < 1e-12) {
          if (p0[a] < -0.5 || p0[a] > n[a] - 0.5) {
            t0 = Infinity
            break
          }
          continue
        }
        const ta = (-0.5 - p0[a]) / d[a]
        const tb = (n[a] - 0.5 - p0[a]) / d[a]
        t0 = Math.max(t0, Math.min(ta, tb))
        t1 = Math.min(t1, Math.max(ta, tb))
      }
      let best = -Infinity
      if (t0 <= t1 && Number.isFinite(t0)) {
        for (let t = Math.ceil(t0); t <= t1; t++) {
          let i = Math.floor(p0[0] + t * d[0] + 0.5)
          let j = Math.floor(p0[1] + t * d[1] + 0.5)
          let k = Math.floor(p0[2] + t * d[2] + 0.5)
          i = i < 0 ? 0 : i >= nx ? nx - 1 : i
          j = j < 0 ? 0 : j >= ny ? ny - 1 : j
          k = k < 0 ? 0 : k >= nz ? nz - 1 : k
          const v = vol[i + nx * j + sxy * k]
          if (v > best) best = v
        }
      }
      out[x + y * w] = best
    }
  }
  return out
}

/** Histogram of display values in [lo, hi] over at most `maxSamples` evenly spaced voxels. */
export function histogram(src: VoxelArray, comp: 1 | 3, slope: number, intercept: number, lo: number, hi: number, bins: number, maxSamples = 4_000_000): Uint32Array {
  const hist = new Uint32Array(bins)
  const n = Math.floor(src.length / comp)
  const step = Math.max(1, Math.floor(n / maxSamples))
  const span = hi - lo || 1
  for (let p = 0; p < n; p += step) {
    const raw = comp === 3 ? (src[p * 3] + src[p * 3 + 1] + src[p * 3 + 2]) / 3 : src[p]
    const v = raw * slope + intercept
    if (!Number.isFinite(v)) continue
    let b = Math.floor(((v - lo) / span) * bins)
    if (b < 0) b = 0
    else if (b >= bins) b = bins - 1
    hist[b]++
  }
  return hist
}

/** The display value below which `q` (0..1) of the histogram's samples lie. */
export function percentile(hist: Uint32Array, lo: number, hi: number, q: number): number {
  let total = 0
  for (const c of hist) total += c
  if (!total) return lo
  const want = q * total
  let acc = 0
  for (let b = 0; b < hist.length; b++) {
    acc += hist[b]
    if (acc >= want) return lo + ((b + 1) / hist.length) * (hi - lo)
  }
  return hi
}
