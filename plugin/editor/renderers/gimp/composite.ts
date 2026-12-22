/** Layer compositing for XCF and OpenRaster: straight-alpha 8-bit sRGB buffers, GIMP's layer modes
 *  (legacy 0–22 and the 2.10+ set 23–63) and composite modes (union, clip to backdrop, clip to layer,
 *  intersection), layer masks, opacity, groups (isolated or pass-through). Blending happens in sRGB
 *  values; GIMP 2.10+ blends most modes in linear light, so those results are close, not identical. */

import { core } from '../../core/fpcore.ts'

export interface CNode {
  visible: boolean
  /** 0..1 */
  opacity: number
  /** GIMP layer mode (GimpLayerMode). */
  mode: number
  /** GimpLayerCompositeMode: 0 auto, 1 union, 2 clip to backdrop, 3 clip to layer, 4 intersection. */
  composite: number
  x: number
  y: number
  w: number
  h: number
  /** Straight RGBA, w × h (layers). */
  pixels?: () => Uint8ClampedArray
  /** Coverage 0..255, w × h, applied when present. */
  mask?: (() => Uint8Array) | null
  /** Group children, the top one first. */
  children?: CNode[]
}

export const MODE = {
  NORMAL_LEGACY: 0,
  DISSOLVE: 1,
  BEHIND_LEGACY: 2,
  OVERLAY: 23,
  NORMAL: 28,
  BEHIND: 29,
  MULTIPLY: 30,
  SCREEN: 31,
  DIFFERENCE: 32,
  ADDITION: 33,
  SUBTRACT: 34,
  DARKEN: 35,
  LIGHTEN: 36,
  HSV_HUE: 37,
  HSV_SATURATION: 38,
  HSL_COLOR: 39,
  HSV_VALUE: 40,
  DIVIDE: 41,
  DODGE: 42,
  BURN: 43,
  HARDLIGHT: 44,
  SOFTLIGHT: 45,
  GRAIN_EXTRACT: 46,
  GRAIN_MERGE: 47,
  EXCLUSION: 52,
  LUMINANCE: 56,
  ERASE: 58,
  PASS_THROUGH: 61,
  REPLACE: 62
} as const

export const MODE_NAMES: Record<number, string> = {
  0: 'Normal (legacy)', 1: 'Dissolve', 2: 'Behind (legacy)', 3: 'Multiply (legacy)', 4: 'Screen (legacy)', 5: 'Overlay (legacy)',
  6: 'Difference (legacy)', 7: 'Addition (legacy)', 8: 'Subtract (legacy)', 9: 'Darken only (legacy)', 10: 'Lighten only (legacy)',
  11: 'Hue (HSV, legacy)', 12: 'Saturation (HSV, legacy)', 13: 'Color (HSL, legacy)', 14: 'Value (HSV, legacy)', 15: 'Divide (legacy)',
  16: 'Dodge (legacy)', 17: 'Burn (legacy)', 18: 'Hard light (legacy)', 19: 'Soft light (legacy)', 20: 'Grain extract (legacy)',
  21: 'Grain merge (legacy)', 22: 'Color erase (legacy)', 23: 'Overlay', 24: 'Hue (LCh)', 25: 'Chroma (LCh)', 26: 'Color (LCh)',
  27: 'Lightness (LCh)', 28: 'Normal', 29: 'Behind', 30: 'Multiply', 31: 'Screen', 32: 'Difference', 33: 'Addition', 34: 'Subtract',
  35: 'Darken only', 36: 'Lighten only', 37: 'Hue (HSV)', 38: 'Saturation (HSV)', 39: 'Color (HSL)', 40: 'Value (HSV)', 41: 'Divide',
  42: 'Dodge', 43: 'Burn', 44: 'Hard light', 45: 'Soft light', 46: 'Grain extract', 47: 'Grain merge', 48: 'Vivid light', 49: 'Pin light',
  50: 'Linear light', 51: 'Hard mix', 52: 'Exclusion', 53: 'Linear burn', 54: 'Luma darken only', 55: 'Luma lighten only', 56: 'Luminance',
  57: 'Color erase', 58: 'Erase', 59: 'Merge', 60: 'Split', 61: 'Pass through', 62: 'Replace', 63: 'Anti erase'
}

/** Modes drawn only approximately here (beyond the linear-light difference of all 2.10+ modes). */
export const APPROXIMATE_MODES = new Set([22, 24, 25, 26, 27, 56, 57, 59, 60])

type Blend = (a: number, b: number) => number
const clamp = (v: number) => (v > 0 ? (v < 1 ? v : 1) : 0)
const burn = (a: number, b: number) => (b <= 0 ? (a >= 1 ? 1 : 0) : 1 - (1 - a) / b)
const dodge = (a: number, b: number) => (b >= 1 ? (a <= 0 ? 0 : 1) : a / (1 - b))
const softlight = (a: number, b: number) => (1 - a) * a * b + a * (1 - (1 - a) * (1 - b))

/** Per-channel blend functions: a = backdrop, b = layer. */
const CHANNEL: Record<number, Blend> = {
  3: (a, b) => a * b,
  30: (a, b) => a * b,
  4: (a, b) => 1 - (1 - a) * (1 - b),
  31: (a, b) => 1 - (1 - a) * (1 - b),
  5: (a, b) => a * (a + 2 * b * (1 - a)), // GIMP 2.8's overlay
  23: (a, b) => (a < 0.5 ? 2 * a * b : 1 - 2 * (1 - a) * (1 - b)),
  6: (a, b) => Math.abs(a - b),
  32: (a, b) => Math.abs(a - b),
  7: (a, b) => a + b,
  33: (a, b) => a + b,
  8: (a, b) => a - b,
  34: (a, b) => a - b,
  9: Math.min,
  35: Math.min,
  10: Math.max,
  36: Math.max,
  15: (a, b) => (b <= 0 ? (a > 0 ? 1 : 0) : a / b),
  41: (a, b) => (b <= 0 ? (a > 0 ? 1 : 0) : a / b),
  16: dodge,
  42: dodge,
  17: burn,
  43: burn,
  18: (a, b) => (b < 0.5 ? 2 * a * b : 1 - 2 * (1 - a) * (1 - b)),
  44: (a, b) => (b < 0.5 ? 2 * a * b : 1 - 2 * (1 - a) * (1 - b)),
  19: softlight,
  45: softlight,
  20: (a, b) => a - b + 0.5,
  46: (a, b) => a - b + 0.5,
  21: (a, b) => a + b - 0.5,
  47: (a, b) => a + b - 0.5,
  48: (a, b) => (b <= 0.5 ? burn(a, 2 * b) : dodge(a, 2 * (b - 0.5))),
  49: (a, b) => (b > 0.5 ? Math.max(a, 2 * (b - 0.5)) : Math.min(a, 2 * b)),
  50: (a, b) => a + 2 * b - 1,
  51: (a, b) => (a + b >= 1 ? 1 : 0),
  52: (a, b) => a + b - 2 * a * b,
  53: (a, b) => a + b - 1
}

// ---- whole-pixel modes ---------------------------------------------------------------------------
type Rgb = [number, number, number]
function rgbToHsv(r: number, g: number, b: number): Rgb {
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const d = max - min
  let h = 0
  if (d > 0) {
    if (max === r) h = ((g - b) / d) % 6
    else if (max === g) h = (b - r) / d + 2
    else h = (r - g) / d + 4
    h /= 6
    if (h < 0) h += 1
  }
  return [h, max > 0 ? d / max : 0, max]
}
export function hsvToRgb(h: number, s: number, v: number): Rgb {
  h = ((h % 1) + 1) % 1
  const i = Math.floor(h * 6)
  const f = h * 6 - i
  const p = v * (1 - s)
  const q = v * (1 - f * s)
  const t = v * (1 - (1 - f) * s)
  switch (i % 6) {
    case 0:
      return [v, t, p]
    case 1:
      return [q, v, p]
    case 2:
      return [p, v, t]
    case 3:
      return [p, q, v]
    case 4:
      return [t, p, v]
    default:
      return [v, p, q]
  }
}
function rgbToHsl(r: number, g: number, b: number): Rgb {
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const l = (max + min) / 2
  const d = max - min
  if (d === 0) return [0, 0, l]
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  return [rgbToHsv(r, g, b)[0], s, l]
}
function hslToRgb(h: number, s: number, l: number): Rgb {
  if (s === 0) return [l, l, l]
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s
  const p = 2 * l - q
  const f = (t: number) => {
    t = ((t % 1) + 1) % 1
    if (t < 1 / 6) return p + (q - p) * 6 * t
    if (t < 1 / 2) return q
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6
    return p
  }
  return [f(h + 1 / 3), f(h), f(h - 1 / 3)]
}
const luma = (r: number, g: number, b: number) => 0.2126 * r + 0.7152 * g + 0.0722 * b
function setLum(c: Rgb, l: number): Rgb {
  const d = l - luma(c[0], c[1], c[2])
  let r = c[0] + d
  let g = c[1] + d
  let b = c[2] + d
  const L = luma(r, g, b)
  const n = Math.min(r, g, b)
  const x = Math.max(r, g, b)
  if (n < 0) {
    r = L + ((r - L) * L) / (L - n)
    g = L + ((g - L) * L) / (L - n)
    b = L + ((b - L) * L) / (L - n)
  }
  if (x > 1) {
    r = L + ((r - L) * (1 - L)) / (x - L)
    g = L + ((g - L) * (1 - L)) / (x - L)
    b = L + ((b - L) * (1 - L)) / (x - L)
  }
  return [r, g, b]
}

type PixelBlend = (a: Rgb, b: Rgb) => Rgb
const hue: PixelBlend = (a, b) => {
  const hb = rgbToHsv(b[0], b[1], b[2])
  if (hb[1] === 0) return a
  const ha = rgbToHsv(a[0], a[1], a[2])
  return hsvToRgb(hb[0], ha[1], ha[2])
}
const saturation: PixelBlend = (a, b) => {
  const ha = rgbToHsv(a[0], a[1], a[2])
  return hsvToRgb(ha[0], rgbToHsv(b[0], b[1], b[2])[1], ha[2])
}
const value: PixelBlend = (a, b) => {
  const ha = rgbToHsv(a[0], a[1], a[2])
  return hsvToRgb(ha[0], ha[1], Math.max(b[0], b[1], b[2]))
}
const color: PixelBlend = (a, b) => {
  const hb = rgbToHsl(b[0], b[1], b[2])
  return hslToRgb(hb[0], hb[1], rgbToHsl(a[0], a[1], a[2])[2])
}
const lightness: PixelBlend = (a, b) => setLum(a, luma(b[0], b[1], b[2]))
const PIXEL: Record<number, PixelBlend> = {
  11: hue,
  37: hue,
  24: hue,
  12: saturation,
  38: saturation,
  25: saturation,
  14: value,
  40: value,
  13: color,
  39: color,
  26: color,
  27: lightness,
  56: lightness,
  54: (a, b) => (luma(b[0], b[1], b[2]) < luma(a[0], a[1], a[2]) ? b : a),
  55: (a, b) => (luma(b[0], b[1], b[2]) > luma(a[0], a[1], a[2]) ? b : a)
}

/** The composite mode a layer mode uses when the file says "auto". */
export function autoComposite(mode: number): number {
  // GIMP 2.8's modes (other than normal, dissolve, behind) only paint where the backdrop is
  if (mode >= 3 && mode <= 22) return 2
  return 1
}

function hash(x: number, y: number): number {
  let h = (x * 374761393 + y * 668265263) | 0
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

interface MaskRef {
  data: Uint8Array
  x: number
  y: number
  w: number
  h: number
}

/** `blendLayer` on the Rust core (fpcore.wasm) when it is loaded, for the rows y0…y1 it changes; false: use the
 *  TypeScript code (no core, fractional geometry, non-finite opacity, short buffers, a core failure). */
function blendViaCore(dst: Uint8ClampedArray, W: number, H: number, src: Uint8ClampedArray, sx: number, sy: number, sw: number, sh: number, opacity: number, mode: number, compositeMode: number, mask: MaskRef | null, y0: number, y1: number): boolean {
  const c = core()
  if (!c || !Number.isFinite(opacity) || !Number.isInteger(mode) || !Number.isInteger(compositeMode)) return false
  // measured (tools/rust-parity.mjs): the core gains on the arithmetic-heavy modes (per-channel and whole-pixel
  // blends) in union; normal, dissolve, behind, erase, replace and the clip-to-backdrop legacy modes are
  // as fast or faster in TypeScript once the copies in and out of the core are counted
  if (!(CHANNEL[mode] || PIXEL[mode]) || (compositeMode >= 1 && compositeMode <= 4 ? compositeMode : autoComposite(mode)) === 2) return false
  const ints = [W, H, sx, sy, sw, sh, ...(mask ? [mask.x, mask.y, mask.w, mask.h] : [])]
  if (!ints.every((v) => Number.isInteger(v) && Math.abs(v) <= 0x3fffffff) || src.length < sw * sh * 4 || dst.length < W * H * 4) return false
  if (mask && mask.data.length < mask.w * mask.h) return false
  try {
    const band = new Uint8Array(dst.buffer, dst.byteOffset + y0 * W * 4, (y1 - y0) * W * 4)
    band.set(c.gimpBlend(band, new Uint8Array(src.buffer, src.byteOffset, src.length), mask, y0, W, H, sx, sy, sw, sh, opacity, mode, compositeMode))
    return true
  } catch {
    return false // a WebAssembly failure (memory): the TypeScript code takes over
  }
}

/** Blends `src` (sw × sh at sx, sy) onto `dst` (W × H). */
export function blendLayer(dst: Uint8ClampedArray, W: number, H: number, src: Uint8ClampedArray, sx: number, sy: number, sw: number, sh: number, opacity: number, mode: number, compositeMode: number, mask: MaskRef | null): void {
  let x0 = Math.max(0, sx)
  let y0 = Math.max(0, sy)
  let x1 = Math.min(W, sx + sw)
  let y1 = Math.min(H, sy + sh)
  if (mask) {
    x0 = Math.max(x0, mask.x)
    y0 = Math.max(y0, mask.y)
    x1 = Math.min(x1, mask.x + mask.w)
    y1 = Math.min(y1, mask.y + mask.h)
  }
  if (x0 >= x1 || y0 >= y1 || opacity <= 0) return
  if (blendViaCore(dst, W, H, src, sx, sy, sw, sh, opacity, mode, compositeMode, mask, y0, y1)) return
  const comp = compositeMode >= 1 && compositeMode <= 4 ? compositeMode : autoComposite(mode)
  const ch = CHANNEL[mode]
  const px = PIXEL[mode]
  const normal = mode === 0 || mode === 28 || mode === 59 || mode === 1 || mode === 62 || (!ch && !px && ![2, 29, 22, 57, 58, 60, 63].includes(mode))
  const cb: Rgb = [0, 0, 0]
  const cs: Rgb = [0, 0, 0]
  for (let y = y0; y < y1; y++) {
    let si = ((y - sy) * sw + (x0 - sx)) * 4
    let di = (y * W + x0) * 4
    let mi = mask ? (y - mask.y) * mask.w + (x0 - mask.x) : 0
    for (let x = x0; x < x1; x++, si += 4, di += 4, mi++) {
      let as = (src[si + 3] / 255) * opacity
      if (mask) as *= mask.data[mi] / 255
      if (as <= 0) continue
      const ab = dst[di + 3] / 255
      if (mode === 1) as = hash(x, y) < as ? 1 : 0
      if (as <= 0) continue
      if (mode === 62) {
        // replace: the layer, faded by its opacity towards the backdrop
        for (let c = 0; c < 4; c++) dst[di + c] = dst[di + c] + (src[si + c] - dst[di + c]) * (mask ? (mask.data[mi] / 255) * opacity : opacity)
        continue
      }
      if (mode === 58 || mode === 60) {
        dst[di + 3] = ab * (1 - as) * 255
        continue
      }
      if (mode === 63) {
        dst[di + 3] = (ab + as * (1 - ab)) * 255
        continue
      }
      if (mode === 22 || mode === 57) {
        // colour erase (approximate): remove the backdrop as far as it resembles the layer colour
        const sim = 1 - Math.max(Math.abs(dst[di] - src[si]), Math.abs(dst[di + 1] - src[si + 1]), Math.abs(dst[di + 2] - src[si + 2])) / 255
        dst[di + 3] = ab * (1 - as * sim) * 255
        continue
      }
      if (mode === 2 || mode === 29) {
        const ao = ab + as * (1 - ab)
        if (ao <= 0) continue
        const ka = ab / ao
        const ks = (as * (1 - ab)) / ao
        dst[di] = dst[di] * ka + src[si] * ks
        dst[di + 1] = dst[di + 1] * ka + src[si + 1] * ks
        dst[di + 2] = dst[di + 2] * ka + src[si + 2] * ks
        dst[di + 3] = ao * 255
        continue
      }
      if (normal && comp === 1) {
        const ao = as + ab * (1 - as)
        const ks = as / ao
        const kb = 1 - ks
        dst[di] = src[si] * ks + dst[di] * kb
        dst[di + 1] = src[si + 1] * ks + dst[di + 1] * kb
        dst[di + 2] = src[si + 2] * ks + dst[di + 2] * kb
        dst[di + 3] = ao * 255
        continue
      }
      cb[0] = dst[di] / 255
      cb[1] = dst[di + 1] / 255
      cb[2] = dst[di + 2] / 255
      cs[0] = src[si] / 255
      cs[1] = src[si + 1] / 255
      cs[2] = src[si + 2] / 255
      let B: Rgb
      if (normal) B = cs
      else if (px) B = px(cb, cs)
      else B = [clamp(ch(cb[0], cs[0])), clamp(ch(cb[1], cs[1])), clamp(ch(cb[2], cs[2]))]
      let ao: number
      for (let c = 0; c < 3; c++) {
        let v: number
        if (comp === 2) v = cb[c] + (B[c] - cb[c]) * as
        else if (comp === 3) v = cs[c] + (B[c] - cs[c]) * ab
        else if (comp === 4) v = B[c]
        else {
          const u = as + ab - as * ab
          v = u > 0 ? (as * (1 - ab) * cs[c] + as * ab * B[c] + (1 - as) * ab * cb[c]) / u : 0
        }
        dst[di + c] = clamp(v) * 255
      }
      if (comp === 2) ao = ab
      else if (comp === 3) ao = as
      else if (comp === 4) ao = as * ab
      else ao = as + ab - as * ab
      dst[di + 3] = ao * 255
    }
  }
}

/** Composites `nodes` (the top one first) onto a transparent W × H canvas. */
export function compositeNodes(W: number, H: number, nodes: CNode[], dst: Uint8ClampedArray = new Uint8ClampedArray(W * H * 4)): Uint8ClampedArray {
  for (let i = nodes.length - 1; i >= 0; i--) drawNode(dst, W, H, nodes[i])
  return dst
}

function drawNode(dst: Uint8ClampedArray, W: number, H: number, n: CNode): void {
  if (!n.visible || n.opacity <= 0) return
  const m = n.mask?.()
  const mask: MaskRef | null = m ? { data: m, x: n.x, y: n.y, w: n.w, h: n.h } : null
  if (n.children) {
    if (n.mode === MODE.PASS_THROUGH) {
      // children land on the backdrop itself; opacity and mask fade between before and after
      if (n.opacity >= 1 && !mask) {
        compositeNodes(W, H, n.children, dst)
        return
      }
      const before = dst.slice()
      compositeNodes(W, H, n.children, dst)
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          let k = n.opacity
          if (mask) {
            const mx = x - mask.x
            const my = y - mask.y
            k *= mx >= 0 && my >= 0 && mx < mask.w && my < mask.h ? mask.data[my * mask.w + mx] / 255 : 0
          }
          if (k >= 1) continue
          const i = (y * W + x) * 4
          for (let c = 0; c < 4; c++) dst[i + c] = before[i + c] + (dst[i + c] - before[i + c]) * k
        }
      }
      return
    }
    const own = compositeNodes(W, H, n.children)
    blendLayer(dst, W, H, own, 0, 0, W, H, n.opacity, n.mode, n.composite, mask)
    return
  }
  if (!n.pixels) return
  blendLayer(dst, W, H, n.pixels(), n.x, n.y, n.w, n.h, n.opacity, n.mode, n.composite, mask)
}
