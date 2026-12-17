/** Pixel helpers for the raster previews (no DOM, so the unit tests can run them): channel views,
 *  HDR tone mapping, the sRGB curve and EXIF/TIFF orientation. */

export interface Rgba8 {
  width: number
  height: number
  data: Uint8ClampedArray
}

export type ChannelMode = 'rgba' | 'rgb' | 'r' | 'g' | 'b' | 'a'

/** Channel view of RGBA pixels: colour with or without alpha, or one channel as grey. */
export function channelView(src: Uint8ClampedArray, mode: ChannelMode): Uint8ClampedArray {
  if (mode === 'rgba') return src
  const out = new Uint8ClampedArray(src.length)
  const k = mode === 'r' ? 0 : mode === 'g' ? 1 : mode === 'b' ? 2 : mode === 'a' ? 3 : -1
  for (let i = 0; i < src.length; i += 4) {
    if (k < 0) {
      out[i] = src[i]
      out[i + 1] = src[i + 1]
      out[i + 2] = src[i + 2]
    } else {
      const v = src[i + k]
      out[i] = out[i + 1] = out[i + 2] = v
    }
    out[i + 3] = 255
  }
  return out
}

const SRGB_LUT = (() => {
  // linear 0..1 in 4096 steps → sRGB 8-bit
  const t = new Uint8ClampedArray(4097)
  for (let i = 0; i <= 4096; i++) {
    const v = i / 4096
    t[i] = Math.round(255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055))
  }
  return t
})()

/** Linear 0..1 → sRGB 0..255 (clamped). */
export function linearToSrgb8(v: number): number {
  if (!(v > 0)) return 0
  if (v >= 1) return 255
  return SRGB_LUT[(v * 4096 + 0.5) | 0]
}

/** HDR (linear float RGBA) to displayable sRGB 8-bit: exposure in stops, then a filmic-ish curve
 *  (`clamp` keeps 0..1 as is and clips above). Alpha is clamped. */
export function toneMap(src: Float32Array, exposure: number, curve: 'clamp' | 'reinhard'): Uint8ClampedArray {
  const out = new Uint8ClampedArray(src.length)
  const m = Math.pow(2, exposure)
  for (let i = 0; i < src.length; i += 4) {
    for (let c = 0; c < 3; c++) {
      let v = src[i + c] * m
      if (curve === 'reinhard') v = v / (1 + v)
      out[i + c] = linearToSrgb8(v)
    }
    const a = src[i + 3]
    out[i + 3] = a >= 1 ? 255 : a <= 0 ? 0 : Math.round(a * 255)
  }
  return out
}

/** Value range of float RGB (for the info line of HDR images). */
export function floatRange(src: Float32Array): { min: number; max: number } {
  let min = Infinity
  let max = -Infinity
  for (let i = 0; i < src.length; i += 4) {
    for (let c = 0; c < 3; c++) {
      const v = src[i + c]
      if (v < min) min = v
      if (v > max) max = v
    }
  }
  return { min: Number.isFinite(min) ? min : 0, max: Number.isFinite(max) ? max : 0 }
}

/** Rotates/mirrors RGBA pixels by a TIFF/EXIF orientation (1-8). */
export function orient(img: Rgba8, orientation: number): Rgba8 {
  if (!(orientation >= 2 && orientation <= 8)) return img
  const { width: w, height: hh, data } = img
  const swap = orientation >= 5
  const ow = swap ? hh : w
  const oh = swap ? w : hh
  const out = new Uint8ClampedArray(ow * oh * 4)
  const src32 = new Uint32Array(data.buffer, data.byteOffset, w * hh)
  const dst32 = new Uint32Array(out.buffer)
  for (let y = 0; y < oh; y++) {
    for (let x = 0; x < ow; x++) {
      let sx: number
      let sy: number
      switch (orientation) {
        case 2: sx = w - 1 - x; sy = y; break
        case 3: sx = w - 1 - x; sy = hh - 1 - y; break
        case 4: sx = x; sy = hh - 1 - y; break
        case 5: sx = y; sy = x; break
        case 6: sx = y; sy = hh - 1 - x; break
        case 7: sx = w - 1 - y; sy = hh - 1 - x; break
        default: sx = w - 1 - y; sy = x; break // 8
      }
      dst32[y * ow + x] = src32[sy * w + sx]
    }
  }
  return { width: ow, height: oh, data: out }
}
