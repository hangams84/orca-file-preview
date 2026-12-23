// QOI image encoder (qoiformat.org reference specification), for synthetic thumbnails.
//   encodeQoi(width, height, rgba: Uint8Array | Uint8ClampedArray, channels = 4) → Uint8Array
export function encodeQoi(width, height, rgba, channels = 4) {
  const n = width * height
  if (rgba.length < n * 4) throw new Error('rgba buffer too small')
  const out = new Uint8Array(14 + n * 5 + 8)
  const dv = new DataView(out.buffer)
  out.set([0x71, 0x6f, 0x69, 0x66])
  dv.setUint32(4, width)
  dv.setUint32(8, height)
  out[12] = channels
  out[13] = 0
  let p = 14
  const index = new Uint8Array(64 * 4)
  let pr = 0, pg = 0, pb = 0, pa = 255
  let run = 0
  for (let i = 0; i < n; i++) {
    const r = rgba[i * 4], g = rgba[i * 4 + 1], b = rgba[i * 4 + 2], a = channels === 4 ? rgba[i * 4 + 3] : 255
    if (r === pr && g === pg && b === pb && a === pa) {
      run++
      if (run === 62 || i === n - 1) { out[p++] = 0xc0 | (run - 1); run = 0 }
      continue
    }
    if (run > 0) { out[p++] = 0xc0 | (run - 1); run = 0 }
    const h = ((r * 3 + g * 5 + b * 7 + a * 11) % 64) * 4
    if (index[h] === r && index[h + 1] === g && index[h + 2] === b && index[h + 3] === a) out[p++] = h / 4
    else {
      index[h] = r; index[h + 1] = g; index[h + 2] = b; index[h + 3] = a
      if (a === pa) {
        const vr = ((r - pr) << 24) >> 24, vg = ((g - pg) << 24) >> 24, vb = ((b - pb) << 24) >> 24
        const vgr = vr - vg, vgb = vb - vg
        if (vr > -3 && vr < 2 && vg > -3 && vg < 2 && vb > -3 && vb < 2) out[p++] = 0x40 | ((vr + 2) << 4) | ((vg + 2) << 2) | (vb + 2)
        else if (vgr > -9 && vgr < 8 && vg > -33 && vg < 32 && vgb > -9 && vgb < 8) { out[p++] = 0x80 | (vg + 32); out[p++] = ((vgr + 8) << 4) | (vgb + 8) }
        else { out[p++] = 0xfe; out[p++] = r; out[p++] = g; out[p++] = b }
      } else { out[p++] = 0xff; out[p++] = r; out[p++] = g; out[p++] = b; out[p++] = a }
    }
    pr = r; pg = g; pb = b; pa = a
  }
  out.set([0, 0, 0, 0, 0, 0, 0, 1], p)
  return out.slice(0, p + 8)
}
