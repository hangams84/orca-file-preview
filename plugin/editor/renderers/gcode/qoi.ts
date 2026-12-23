/** QOI ("Quite OK Image") decoder after the reference specification (qoiformat.org, qoi.h):
 *  a 14-byte header ("qoif", u32 BE width, u32 BE height, u8 channels 3|4, u8 colorspace), then
 *  chunks — RGB (0xFE), RGBA (0xFF), INDEX (00iiiiii), DIFF (01rrggbb, bias 2), LUMA (10gggggg,
 *  rrrrbbbb relative to green, bias 32/8), RUN (11llllll, bias 1) — and the end marker 7×0x00 0x01.
 *  The running pixel starts at opaque black and a 64-slot table is indexed by
 *  (r·3 + g·5 + b·7 + a·11) mod 64. Thumbnails only: images above 4096×4096 are refused. */

const MAX_SIDE = 4096

export function decodeQoi(bytes: Uint8Array): { width: number; height: number; rgba: Uint8ClampedArray } {
  const fail = (reason: string): never => { throw new Error('qoi: ' + reason) }
  if (bytes.length < 14 + 8) fail('file too short')
  if (bytes[0] !== 0x71 || bytes[1] !== 0x6f || bytes[2] !== 0x69 || bytes[3] !== 0x66) fail('no qoif signature')
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.length)
  const width = dv.getUint32(4), height = dv.getUint32(8)
  const channels = bytes[12], colorspace = bytes[13]
  if (width === 0 || height === 0) fail('empty image')
  if (width > MAX_SIDE || height > MAX_SIDE) fail(`image ${width}×${height} exceeds ${MAX_SIDE}×${MAX_SIDE}`)
  if (channels !== 3 && channels !== 4) fail(`bad channel count ${channels}`)
  if (colorspace > 1) fail(`bad colorspace ${colorspace}`)

  const total = width * height * 4
  const rgba = new Uint8ClampedArray(total)
  const index = new Uint8Array(64 * 4)
  const end = bytes.length - 8
  let p = 14
  let r = 0, g = 0, b = 0, a = 255
  let run = 0
  for (let o = 0; o < total; o += 4) {
    if (run > 0) run--
    else {
      if (p >= end) fail('pixel data ends early')
      const b1 = bytes[p++]
      if (b1 === 0xfe) {
        if (p + 3 > end) fail('pixel data ends early')
        r = bytes[p++]; g = bytes[p++]; b = bytes[p++]
      } else if (b1 === 0xff) {
        if (p + 4 > end) fail('pixel data ends early')
        r = bytes[p++]; g = bytes[p++]; b = bytes[p++]; a = bytes[p++]
      } else {
        const op = b1 & 0xc0
        if (op === 0x00) {
          const i = (b1 & 0x3f) * 4
          r = index[i]; g = index[i + 1]; b = index[i + 2]; a = index[i + 3]
        } else if (op === 0x40) {
          r = (r + ((b1 >> 4) & 3) - 2) & 0xff
          g = (g + ((b1 >> 2) & 3) - 2) & 0xff
          b = (b + (b1 & 3) - 2) & 0xff
        } else if (op === 0x80) {
          if (p >= end) fail('pixel data ends early')
          const b2 = bytes[p++]
          const vg = (b1 & 0x3f) - 32
          r = (r + vg - 8 + ((b2 >> 4) & 0x0f)) & 0xff
          g = (g + vg) & 0xff
          b = (b + vg - 8 + (b2 & 0x0f)) & 0xff
        } else run = b1 & 0x3f
      }
      const h = ((r * 3 + g * 5 + b * 7 + a * 11) % 64) * 4
      index[h] = r; index[h + 1] = g; index[h + 2] = b; index[h + 3] = a
    }
    rgba[o] = r; rgba[o + 1] = g; rgba[o + 2] = b; rgba[o + 3] = a
  }
  for (let k = 0; k < 7; k++) if (bytes[end + k] !== 0) fail('missing end marker')
  if (bytes[end + 7] !== 1) fail('missing end marker')
  return { width, height, rgba }
}
