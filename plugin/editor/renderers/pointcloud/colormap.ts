/** Colour maps and value-range helpers shared by the point-cloud colour modes, the voxel views and the NumPy
 *  data images: viridis and turbo (sampled stops of the published maps), grey; categorical colours;
 *  percentile ranges that ignore NaN. All colours are 8-bit sRGB. */

export type MapName = 'viridis' | 'turbo' | 'gray'
export const MAP_NAMES: MapName[] = ['viridis', 'turbo', 'gray']

// 33 stops per map, interpolated linearly (tools/pointcloud/fit-colormaps.py; at most 3/255 off the originals):
// viridis (matplotlib, CC0) and turbo (Google LLC, Apache-2.0)
const STOPS: Record<Exclude<MapName, 'gray'>, string> = {
  viridis: '440154470d6048186a482374472d7b4537814240863e49893b528b375b8d33638d2f6b8e2c728e297a8e26828e23898e21918c1f988b1fa08822a78528ae8032b67a3fbc734ec36b5ec96270cf5784d44b98d83eaddc30c2df23d8e219ece51bfde725',
  turbo: '30123b392a734040a24456c7466be34680f64294ff37a8fa28bceb1ccdd818ddc21fe9af32f2984ef97d6dfe628bff4ba4fc3cb9f635cdec34dfdf37eecf3af8be39fdac34fe962bfb7e21f46617eb500edf3f08d02f05be2102a91601920b017a0403'
}

const luts = new Map<MapName, Uint8Array>()

/** 256 sRGB colours (768 bytes) of a map. */
export function lut(name: MapName): Uint8Array {
  let l = luts.get(name)
  if (l) return l
  l = new Uint8Array(768)
  const hex = name === 'gray' ? '' : STOPS[name]
  const n = hex.length / 6
  const stop = (j: number, k: number) => parseInt(hex.slice(j * 6 + k * 2, j * 6 + k * 2 + 2), 16)
  for (let i = 0; i < 256; i++) {
    if (!hex) {
      l[i * 3] = l[i * 3 + 1] = l[i * 3 + 2] = i
      continue
    }
    const x = (i / 255) * (n - 1)
    const j = Math.min(n - 2, Math.floor(x))
    const f = x - j
    for (let k = 0; k < 3; k++) l[i * 3 + k] = Math.round(stop(j, k) * (1 - f) + stop(j + 1, k) * f)
  }
  luts.set(name, l)
  return l
}

/** CSS linear-gradient of a map, for legends. */
export function gradientCss(name: MapName): string {
  const l = lut(name)
  const stops: string[] = []
  for (let i = 0; i <= 8; i++) {
    const k = Math.round((i / 8) * 255) * 3
    stops.push(`rgb(${l[k]},${l[k + 1]},${l[k + 2]}) ${(i / 8) * 100}%`)
  }
  return `linear-gradient(to right, ${stops.join(', ')})`
}

/** Twelve distinct colours for labels and other categories. */
export const CATEGORY_COLORS = ['#4e79a7', '#f28e2b', '#e15759', '#76b7b2', '#59a14f', '#edc948', '#b07aa1', '#ff9da7', '#9c755f', '#bab0ac', '#17becf', '#bcbd22']

export function hexRgb(hex: string): [number, number, number] {
  const v = parseInt(hex.replace('#', ''), 16)
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255]
}

export function categoryColor(value: number, fixed?: Record<number, string>): [number, number, number] {
  const f = fixed?.[value]
  if (f) return hexRgb(f)
  const i = ((Math.round(value) % CATEGORY_COLORS.length) + CATEGORY_COLORS.length) % CATEGORY_COLORS.length
  return hexRgb(CATEGORY_COLORS[i])
}

/** The values at fractions `lo` and `hi` (0–1) of the sorted finite values, from at most 200 000 samples.
 *  `skipZero`: zeros count as missing (depth maps). */
export function percentileRange(values: ArrayLike<number>, lo: number, hi: number, skipZero = false): [number, number] {
  const n = values.length
  const step = Math.max(1, Math.floor(n / 200_000))
  const s: number[] = []
  for (let i = 0; i < n; i += step) {
    const v = values[i]
    if (Number.isFinite(v) && !(skipZero && v === 0)) s.push(v)
  }
  if (!s.length) return [0, 1]
  s.sort((a, b) => a - b)
  const at = (f: number) => s[Math.min(s.length - 1, Math.max(0, Math.round(f * (s.length - 1))))]
  let a = at(lo)
  let b = at(hi)
  if (!(b > a)) {
    a = s[0]
    b = s[s.length - 1]
  }
  if (!(b > a)) b = a + 1
  return [a, b]
}

/** sRGB byte → linear float, for three.js vertex colours (which are linear). */
export const SRGB_TO_LINEAR = (() => {
  const t = new Float32Array(256)
  for (let i = 0; i < 256; i++) {
    const c = i / 255
    t[i] = c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }
  return t
})()

/** A compact number for legends and readouts. */
export function fmtNum(v: number): string {
  if (!Number.isFinite(v)) return String(v)
  const a = Math.abs(v)
  if (a !== 0 && (a >= 1e6 || a < 1e-3)) return v.toExponential(3)
  if (Number.isInteger(v)) return String(v)
  return v.toFixed(a >= 100 ? 1 : a >= 1 ? 3 : 4).replace(/\.?0+$/, '')
}
