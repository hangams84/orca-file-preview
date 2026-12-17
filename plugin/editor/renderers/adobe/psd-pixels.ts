/** Pixel conversion for the Photoshop preview: 8/16/32-bit channel data (as ag-psd decodes it) to 8-bit
 *  sRGB RGBA, with an integer box downscale, Lab → sRGB (D50 → D65, approximate, no ICC transform), and
 *  32-bit linear light → sRGB transfer curve (values above 1 are clipped, no HDR toning). Pure functions. */

export interface SrcPixels {
  width: number
  height: number
  data: ArrayLike<number>
}

export interface Rgba8 {
  width: number
  height: number
  data: Uint8ClampedArray
}

export interface ConvertOptions {
  depth: number
  /** The channels hold L, a, b (a Lab document read as RGB). */
  lab?: boolean
  /** Integer downscale factor (1 = full size). */
  k?: number
}

/** Linear-light value (0..1) to the sRGB transfer curve (0..1). */
export function linearToSrgb(v: number): number {
  if (!(v > 0)) return 0
  if (v >= 1) return 1
  return v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055
}

/** CIE L*a*b* (D50, as Photoshop stores it) to sRGB 0..255 (Bradford D50 → D65). */
export function labToSrgb(L: number, a: number, b: number, out: number[] = [0, 0, 0]): number[] {
  const fy = (L + 16) / 116
  const fx = fy + a / 500
  const fz = fy - b / 200
  const e = 216 / 24389
  const kappa = 24389 / 27
  const xr = fx * fx * fx > e ? fx * fx * fx : (116 * fx - 16) / kappa
  const yr = L > kappa * e ? fy * fy * fy : L / kappa
  const zr = fz * fz * fz > e ? fz * fz * fz : (116 * fz - 16) / kappa
  // D50 white
  const X = xr * 0.96422
  const Y = yr
  const Z = zr * 0.82521
  // XYZ (D50) → linear sRGB (D65), Bradford-adapted matrix
  const r = 3.1338561 * X - 1.6168667 * Y - 0.4906146 * Z
  const g = -0.9787684 * X + 1.9161415 * Y + 0.033454 * Z
  const bl = 0.0719453 * X - 0.2289914 * Y + 1.4052427 * Z
  out[0] = Math.round(linearToSrgb(r) * 255)
  out[1] = Math.round(linearToSrgb(g) * 255)
  out[2] = Math.round(linearToSrgb(bl) * 255)
  return out
}

/** Converts RGBA channel data of any bit depth to 8-bit sRGB RGBA, averaging k×k blocks. */
export function toRgba8(src: SrcPixels, opts: ConvertOptions): Rgba8 {
  const k = Math.max(1, Math.floor(opts.k ?? 1))
  const W = src.width
  const H = src.height
  const w = Math.max(1, Math.ceil(W / k))
  const h = Math.max(1, Math.ceil(H / k))
  const out = new Uint8ClampedArray(w * h * 4)
  const d = src.data
  const float = opts.depth === 32
  const scale = opts.depth === 16 ? 1 / 65535 : opts.depth === 32 ? 1 : 1 / 255
  const lab = !!opts.lab
  const tmp = [0, 0, 0]
  for (let oy = 0; oy < h; oy++) {
    const y0 = oy * k
    const y1 = Math.min(H, y0 + k)
    for (let ox = 0; ox < w; ox++) {
      const x0 = ox * k
      const x1 = Math.min(W, x0 + k)
      // alpha-weighted average of the block (so transparent pixels do not darken edges)
      let r = 0
      let g = 0
      let b = 0
      let a = 0
      let n = 0
      for (let y = y0; y < y1; y++) {
        let i = (y * W + x0) * 4
        for (let x = x0; x < x1; x++, i += 4) {
          const al = Math.min(1, Math.max(0, d[i + 3] * scale))
          r += d[i] * scale * al
          g += d[i + 1] * scale * al
          b += d[i + 2] * scale * al
          a += al
          n++
        }
      }
      const o = (oy * w + ox) * 4
      if (a <= 0) {
        out[o] = out[o + 1] = out[o + 2] = out[o + 3] = 0
        continue
      }
      r /= a
      g /= a
      b /= a
      if (lab) {
        labToSrgb(r * 100, g * 255 - 128, b * 255 - 128, tmp)
        out[o] = tmp[0]
        out[o + 1] = tmp[1]
        out[o + 2] = tmp[2]
      } else if (float) {
        out[o] = Math.round(linearToSrgb(r) * 255)
        out[o + 1] = Math.round(linearToSrgb(g) * 255)
        out[o + 2] = Math.round(linearToSrgb(b) * 255)
      } else {
        out[o] = Math.round(r * 255)
        out[o + 1] = Math.round(g * 255)
        out[o + 2] = Math.round(b * 255)
      }
      out[o + 3] = Math.round((a / n) * 255)
    }
  }
  return { width: w, height: h, data: out }
}

/** Grey mask values (red channel of ag-psd's mask data) to an alpha-only RGBA image, k×k averaged. */
export function maskToAlpha(src: SrcPixels, depth: number, k: number): Rgba8 {
  const W = src.width
  const H = src.height
  const w = Math.max(1, Math.ceil(W / k))
  const h = Math.max(1, Math.ceil(H / k))
  const out = new Uint8ClampedArray(w * h * 4)
  const scale = depth === 16 ? 255 / 65535 : depth === 32 ? 255 : 1
  for (let oy = 0; oy < h; oy++) {
    for (let ox = 0; ox < w; ox++) {
      let s = 0
      let n = 0
      for (let y = oy * k; y < Math.min(H, oy * k + k); y++) {
        for (let x = ox * k; x < Math.min(W, ox * k + k); x++) {
          s += src.data[(y * W + x) * 4] * scale
          n++
        }
      }
      out[(oy * w + ox) * 4 + 3] = Math.round(s / Math.max(1, n))
    }
  }
  return { width: w, height: h, data: out }
}

/** True when every pixel has (nearly) the same colour and alpha: a composite Photoshop left empty
 *  ("Maximize Compatibility" off stores a white or transparent placeholder). Samples a grid. */
export function isUniform(img: Rgba8, tolerance = 2): boolean {
  const d = img.data
  if (d.length < 4) return true
  const n = img.width * img.height
  const step = Math.max(1, Math.floor(n / 200000))
  for (let p = 0; p < n; p += step) {
    const i = p * 4
    if (Math.abs(d[i] - d[0]) > tolerance || Math.abs(d[i + 1] - d[1]) > tolerance || Math.abs(d[i + 2] - d[2]) > tolerance || Math.abs(d[i + 3] - d[3]) > tolerance) return false
  }
  return true
}

/** Integer downscale factor that keeps a w×h image within `budget` pixels. */
export function workingFactor(w: number, h: number, budget: number): number {
  return Math.max(1, Math.ceil(Math.sqrt((w * h) / budget)))
}
