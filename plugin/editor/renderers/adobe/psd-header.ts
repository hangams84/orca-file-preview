/** Photoshop file header (.psd version 1, .psb version 2) and the small pieces the preview reads itself:
 *  colour mode names, the ICC profile description, and the colour-mode substitution that lets ag-psd decode
 *  Lab, Duotone and Multichannel documents (which it refuses) as RGB / Grayscale channel data. */

export const MODE_NAMES: Record<number, string> = {
  0: 'Bitmap',
  1: 'Grayscale',
  2: 'Indexed',
  3: 'RGB',
  4: 'CMYK',
  7: 'Multichannel',
  8: 'Duotone',
  9: 'Lab'
}

export interface PsdHeader {
  /** 1 = PSD, 2 = PSB (large document format). */
  version: 1 | 2
  channels: number
  width: number
  height: number
  depth: number
  mode: number
}

export class PsdFormatError extends Error {
  constructor(
    readonly code: string,
    message: string
  ) {
    super(message)
  }
}

/** Reads and validates the 26-byte header. Throws PsdFormatError with a code. */
export function readPsdHeader(b: Uint8Array): PsdHeader {
  if (b.byteLength < 26 || b[0] !== 0x38 || b[1] !== 0x42 || b[2] !== 0x50 || b[3] !== 0x53) {
    throw new PsdFormatError('psd-signature', 'no 8BPS signature')
  }
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength)
  const version = dv.getUint16(4)
  if (version !== 1 && version !== 2) throw new PsdFormatError('psd-version', `unknown version ${version}`)
  const channels = dv.getUint16(12)
  const height = dv.getUint32(14)
  const width = dv.getUint32(18)
  const depth = dv.getUint16(22)
  const mode = dv.getUint16(24)
  const max = version === 1 ? 30000 : 300000
  if (!width || !height || width > max || height > max) throw new PsdFormatError('psd-size', `invalid size ${width}×${height}`)
  if (channels < 1 || channels > 57) throw new PsdFormatError('psd-channels', `invalid channel count ${channels}`)
  if (![1, 8, 16, 32].includes(depth)) throw new PsdFormatError('psd-depth', `invalid bit depth ${depth}`)
  if (!(mode in MODE_NAMES)) throw new PsdFormatError('psd-mode', `unknown colour mode ${mode}`)
  return { version, channels, width, height, depth, mode }
}

/** The colour mode ag-psd is told to read: Lab's three channels come back in the RGB slots (converted
 *  afterwards), Duotone and Multichannel data as grey levels of the first channel. */
export function decodeMode(mode: number): number {
  if (mode === 9) return 3
  if (mode === 8 || mode === 7) return 1
  return mode
}

/** A copy of the file with the header's colour mode replaced (only when it differs). */
export function withDecodeMode(b: Uint8Array, h: PsdHeader): Uint8Array {
  const m = decodeMode(h.mode)
  if (m === h.mode) return b
  const copy = b.slice()
  copy[24] = m >> 8
  copy[25] = m & 0xff
  return copy
}

/** The description ("sRGB IEC61966-2.1", "Adobe RGB (1998)" …) of an ICC profile: its 'desc' tag (v2 textDescriptionType
 *  or v4 multiLocalizedUnicodeType). Null when the bytes are not a profile. */
export function iccDescription(p: Uint8Array | undefined): string | null {
  if (!p || p.byteLength < 132) return null
  const dv = new DataView(p.buffer, p.byteOffset, p.byteLength)
  if (dv.getUint32(36) !== 0x61637370) return null // 'acsp'
  const n = dv.getUint32(128)
  for (let i = 0; i < n && 132 + i * 12 + 12 <= p.byteLength; i++) {
    const at = 132 + i * 12
    if (dv.getUint32(at) !== 0x64657363) continue // 'desc'
    const off = dv.getUint32(at + 4)
    const size = dv.getUint32(at + 8)
    if (off + Math.min(size, 12) > p.byteLength || size < 12) return null
    const type = dv.getUint32(off)
    if (type === 0x64657363) {
      // textDescriptionType: ASCII count (with the terminating NUL) and the string
      const len = dv.getUint32(off + 8)
      const end = Math.min(off + 12 + len, p.byteLength)
      return new TextDecoder('latin1').decode(p.subarray(off + 12, end)).replace(/\0+$/, '').trim() || null
    }
    if (type === 0x6d6c7563) {
      // multiLocalizedUnicodeType: records of (language, country, length, offset); the first, UTF-16BE
      const count = dv.getUint32(off + 8)
      if (!count) return null
      const len = dv.getUint32(off + 20)
      const start = off + dv.getUint32(off + 24)
      if (start + len > p.byteLength) return null
      let s = ''
      for (let j = 0; j + 1 < len; j += 2) s += String.fromCharCode(dv.getUint16(start + j))
      return s.replace(/\0+$/, '').trim() || null
    }
    return null
  }
  return null
}

/** Resolution in pixels per inch (Photoshop stores PPI or pixels per cm). */
export function ppi(res: { horizontalResolution: number; horizontalResolutionUnit: string } | undefined): number | null {
  if (!res || !(res.horizontalResolution > 0)) return null
  return res.horizontalResolutionUnit === 'PPCM' ? res.horizontalResolution * 2.54 : res.horizontalResolution
}
