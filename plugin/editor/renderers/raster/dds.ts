/** DirectDraw Surface (.dds) reading: the DX9 header (FourCC or bit masks) and the DX10 extension
 *  (DXGI formats, texture arrays), the surface layout (mip chains per array element or cube face,
 *  volume slices) and pixel decoding of one surface into 8-bit RGBA or linear float RGBA (HDR). */
import { BLOCK_BYTES, decodeSurface, halfToFloat, type BcFormat } from './bc.ts'

export class DdsError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly ko: string
  ) {
    super(message)
  }
}

type Raw =
  | { kind: 'bc'; bc: BcFormat }
  /** Fixed per-pixel layouts: `read` decodes one pixel at byte offset p into out[o..o+4]. */
  | { kind: 'pixel'; bytes: number; hdr: boolean; read: (b: DataView, p: number, out: Float32Array | Uint8ClampedArray, o: number) => void }

export interface DdsFormat {
  /** Display name, e.g. "BC7_UNORM_SRGB" or "DXT1 (BC1)". */
  name: string
  raw: Raw
  srgb: boolean
  hdr: boolean
  /** Signed normalised data (BC4S/BC5S, *_SNORM). */
  signed: boolean
  /** Two-channel normal map storage (BC5/ATI2, R8G8): Z can be reconstructed. */
  twoChannel: boolean
  hasAlpha: boolean
}

export interface DdsSurface {
  /** Array element (cube faces count as six elements per cube). */
  layer: number
  /** Cube face 0-5 (+X −X +Y −Y +Z −Z), or −1. */
  face: number
  mip: number
  /** Volume depth slice, or 0. */
  slice: number
  width: number
  height: number
  offset: number
  size: number
}

export interface DdsInfo {
  width: number
  height: number
  depth: number
  mips: number
  /** Array elements (cubes count once). */
  arraySize: number
  cube: boolean
  /** Faces present in a (possibly partial, DX9) cube map, in storage order. */
  faces: number[]
  volume: boolean
  format: DdsFormat
  dx10: boolean
  fourCC: string
  dxgiFormat: number | null
  pitchOrLinearSize: number
  flags: number
  caps: number
  caps2: number
  alphaMode: number | null
  dataOffset: number
  surfaces: DdsSurface[]
  /** Bytes the layout needs; more than the file has when truncated. */
  expectedBytes: number
  fileBytes: number
}

const fourcc = (v: number) => String.fromCharCode(v & 255, (v >> 8) & 255, (v >> 16) & 255, (v >>> 24) & 255)

// ---------------------------------------------------------------------------------------------
// Pixel readers

const unorm = (v: number, max: number) => (v * 255) / max
const snorm8 = (v: number) => Math.max(-1, (v << 24 >> 24) / 127)

function px(bytes: number, hdr: boolean, read: (b: DataView, p: number, out: Float32Array | Uint8ClampedArray, o: number) => void): Raw {
  return { kind: 'pixel', bytes, hdr, read }
}

const RGBA8 = px(4, false, (b, p, o, i) => {
  o[i] = b.getUint8(p)
  o[i + 1] = b.getUint8(p + 1)
  o[i + 2] = b.getUint8(p + 2)
  o[i + 3] = b.getUint8(p + 3)
})
const RGBA8_SNORM = px(4, false, (b, p, o, i) => {
  for (let c = 0; c < 4; c++) o[i + c] = ((snorm8(b.getUint8(p + c)) + 1) * 255) / 2
})
const BGRA8 = px(4, false, (b, p, o, i) => {
  o[i] = b.getUint8(p + 2)
  o[i + 1] = b.getUint8(p + 1)
  o[i + 2] = b.getUint8(p)
  o[i + 3] = b.getUint8(p + 3)
})
const BGRX8 = px(4, false, (b, p, o, i) => {
  o[i] = b.getUint8(p + 2)
  o[i + 1] = b.getUint8(p + 1)
  o[i + 2] = b.getUint8(p)
  o[i + 3] = 255
})
const R8 = px(1, false, (b, p, o, i) => {
  o[i] = o[i + 1] = o[i + 2] = b.getUint8(p)
  o[i + 3] = 255
})
const R8_SNORM = px(1, false, (b, p, o, i) => {
  o[i] = o[i + 1] = o[i + 2] = ((snorm8(b.getUint8(p)) + 1) * 255) / 2
  o[i + 3] = 255
})
const A8 = px(1, false, (b, p, o, i) => {
  o[i] = o[i + 1] = o[i + 2] = 0
  o[i + 3] = b.getUint8(p)
})
const R8G8 = px(2, false, (b, p, o, i) => {
  o[i] = b.getUint8(p)
  o[i + 1] = b.getUint8(p + 1)
  o[i + 2] = 0
  o[i + 3] = 255
})
const R8G8_SNORM = px(2, false, (b, p, o, i) => {
  o[i] = ((snorm8(b.getUint8(p)) + 1) * 255) / 2
  o[i + 1] = ((snorm8(b.getUint8(p + 1)) + 1) * 255) / 2
  o[i + 2] = 0
  o[i + 3] = 255
})
const R16 = px(2, false, (b, p, o, i) => {
  o[i] = o[i + 1] = o[i + 2] = b.getUint16(p, true) / 257
  o[i + 3] = 255
})
const R16G16 = px(4, false, (b, p, o, i) => {
  o[i] = b.getUint16(p, true) / 257
  o[i + 1] = b.getUint16(p + 2, true) / 257
  o[i + 2] = 0
  o[i + 3] = 255
})
const RGBA16 = px(8, false, (b, p, o, i) => {
  for (let c = 0; c < 4; c++) o[i + c] = b.getUint16(p + c * 2, true) / 257
})
const B5G6R5 = px(2, false, (b, p, o, i) => {
  const v = b.getUint16(p, true)
  o[i] = unorm(v >> 11, 31)
  o[i + 1] = unorm((v >> 5) & 63, 63)
  o[i + 2] = unorm(v & 31, 31)
  o[i + 3] = 255
})
const B5G5R5A1 = px(2, false, (b, p, o, i) => {
  const v = b.getUint16(p, true)
  o[i] = unorm((v >> 10) & 31, 31)
  o[i + 1] = unorm((v >> 5) & 31, 31)
  o[i + 2] = unorm(v & 31, 31)
  o[i + 3] = v & 0x8000 ? 255 : 0
})
const B4G4R4A4 = px(2, false, (b, p, o, i) => {
  const v = b.getUint16(p, true)
  o[i] = unorm((v >> 8) & 15, 15)
  o[i + 1] = unorm((v >> 4) & 15, 15)
  o[i + 2] = unorm(v & 15, 15)
  o[i + 3] = unorm(v >> 12, 15)
})
const R10G10B10A2 = px(4, false, (b, p, o, i) => {
  const v = b.getUint32(p, true)
  o[i] = unorm(v & 1023, 1023)
  o[i + 1] = unorm((v >> 10) & 1023, 1023)
  o[i + 2] = unorm((v >> 20) & 1023, 1023)
  o[i + 3] = unorm(v >>> 30, 3)
})
const RGBA16F = px(8, true, (b, p, o, i) => {
  for (let c = 0; c < 4; c++) o[i + c] = halfToFloat(b.getUint16(p + c * 2, true))
})
const RG16F = px(4, true, (b, p, o, i) => {
  o[i] = halfToFloat(b.getUint16(p, true))
  o[i + 1] = halfToFloat(b.getUint16(p + 2, true))
  o[i + 2] = 0
  o[i + 3] = 1
})
const R16F = px(2, true, (b, p, o, i) => {
  o[i] = o[i + 1] = o[i + 2] = halfToFloat(b.getUint16(p, true))
  o[i + 3] = 1
})
const RGBA32F = px(16, true, (b, p, o, i) => {
  for (let c = 0; c < 4; c++) o[i + c] = b.getFloat32(p + c * 4, true)
})
const RGB32F = px(12, true, (b, p, o, i) => {
  for (let c = 0; c < 3; c++) o[i + c] = b.getFloat32(p + c * 4, true)
  o[i + 3] = 1
})
const RG32F = px(8, true, (b, p, o, i) => {
  o[i] = b.getFloat32(p, true)
  o[i + 1] = b.getFloat32(p + 4, true)
  o[i + 2] = 0
  o[i + 3] = 1
})
const R32F = px(4, true, (b, p, o, i) => {
  o[i] = o[i + 1] = o[i + 2] = b.getFloat32(p, true)
  o[i + 3] = 1
})
/** Unsigned 11/11/10-bit floats (no sign, 5-bit exponent). */
function smallFloat(v: number, mbits: number): number {
  const e = v >> mbits
  const m = v & ((1 << mbits) - 1)
  if (e === 0) return (m / (1 << mbits)) * Math.pow(2, -14)
  if (e === 31) return m ? NaN : Infinity
  return (1 + m / (1 << mbits)) * Math.pow(2, e - 15)
}
const R11G11B10F = px(4, true, (b, p, o, i) => {
  const v = b.getUint32(p, true)
  o[i] = smallFloat(v & 0x7ff, 6)
  o[i + 1] = smallFloat((v >> 11) & 0x7ff, 6)
  o[i + 2] = smallFloat((v >> 22) & 0x3ff, 5)
  o[i + 3] = 1
})
const RGB9E5 = px(4, true, (b, p, o, i) => {
  const v = b.getUint32(p, true)
  const scale = Math.pow(2, (v >>> 27) - 15 - 9)
  o[i] = (v & 511) * scale
  o[i + 1] = ((v >> 9) & 511) * scale
  o[i + 2] = ((v >> 18) & 511) * scale
  o[i + 3] = 1
})

/** A reader for legacy bit-mask formats (any of 8/16/24/32 bits per pixel). */
function maskReader(bitCount: number, masks: [number, number, number, number], luminance: boolean, alphaOnly: boolean): Raw {
  const bytes = bitCount >> 3
  const shiftOf = (m: number) => (m ? 31 - Math.clz32(m & -m) : 0)
  const fields = masks.map((m) => ({ m: m >>> 0, s: shiftOf(m), max: m ? (m >>> 0) / ((m & -m) >>> 0) : 0 }))
  return px(bytes, false, (b, p, o, i) => {
    let v = 0
    for (let k = 0; k < bytes; k++) v |= b.getUint8(p + k) << (8 * k)
    v >>>= 0
    const ch = (k: number) => (fields[k].m ? (((v & fields[k].m) >>> fields[k].s) * 255) / fields[k].max : -1)
    if (alphaOnly) {
      o[i] = o[i + 1] = o[i + 2] = 0
      o[i + 3] = ch(3) < 0 ? 255 : ch(3)
      return
    }
    const r = ch(0)
    if (luminance) {
      o[i] = o[i + 1] = o[i + 2] = r < 0 ? 0 : r
    } else {
      const g = ch(1)
      const bb = ch(2)
      o[i] = r < 0 ? 0 : r
      o[i + 1] = g < 0 ? 0 : g
      o[i + 2] = bb < 0 ? 0 : bb
    }
    const a = ch(3)
    o[i + 3] = a < 0 ? 255 : a
  })
}

// ---------------------------------------------------------------------------------------------
// Format tables

function fmt(name: string, raw: Raw, extra: Partial<DdsFormat> = {}): DdsFormat {
  const hdr = raw.kind === 'pixel' ? raw.hdr : raw.bc === 'bc6h' || raw.bc === 'bc6hs'
  return { name, raw, srgb: false, hdr, signed: false, twoChannel: false, hasAlpha: false, ...extra }
}
const bc = (b: BcFormat): Raw => ({ kind: 'bc', bc: b })

/** DXGI_FORMAT values this viewer decodes. */
const DXGI: Record<number, () => DdsFormat> = {
  2: () => fmt('R32G32B32A32_FLOAT', RGBA32F, { hasAlpha: true }),
  6: () => fmt('R32G32B32_FLOAT', RGB32F),
  10: () => fmt('R16G16B16A16_FLOAT', RGBA16F, { hasAlpha: true }),
  11: () => fmt('R16G16B16A16_UNORM', RGBA16, { hasAlpha: true }),
  16: () => fmt('R32G32_FLOAT', RG32F, { twoChannel: true }),
  24: () => fmt('R10G10B10A2_UNORM', R10G10B10A2, { hasAlpha: true }),
  26: () => fmt('R11G11B10_FLOAT', R11G11B10F),
  27: () => fmt('R8G8B8A8_TYPELESS', RGBA8, { hasAlpha: true }),
  28: () => fmt('R8G8B8A8_UNORM', RGBA8, { hasAlpha: true }),
  29: () => fmt('R8G8B8A8_UNORM_SRGB', RGBA8, { hasAlpha: true, srgb: true }),
  30: () => fmt('R8G8B8A8_UINT', RGBA8, { hasAlpha: true }),
  31: () => fmt('R8G8B8A8_SNORM', RGBA8_SNORM, { hasAlpha: true, signed: true }),
  34: () => fmt('R16G16_FLOAT', RG16F, { twoChannel: true }),
  35: () => fmt('R16G16_UNORM', R16G16, { twoChannel: true }),
  41: () => fmt('R32_FLOAT', R32F),
  49: () => fmt('R8G8_UNORM', R8G8, { twoChannel: true }),
  51: () => fmt('R8G8_SNORM', R8G8_SNORM, { twoChannel: true, signed: true }),
  54: () => fmt('R16_FLOAT', R16F),
  56: () => fmt('R16_UNORM', R16),
  61: () => fmt('R8_UNORM', R8),
  62: () => fmt('R8_UINT', R8),
  63: () => fmt('R8_SNORM', R8_SNORM, { signed: true }),
  65: () => fmt('A8_UNORM', A8, { hasAlpha: true }),
  67: () => fmt('R9G9B9E5_SHAREDEXP', RGB9E5),
  70: () => fmt('BC1_TYPELESS', bc('bc1'), { hasAlpha: true }),
  71: () => fmt('BC1_UNORM', bc('bc1'), { hasAlpha: true }),
  72: () => fmt('BC1_UNORM_SRGB', bc('bc1'), { hasAlpha: true, srgb: true }),
  73: () => fmt('BC2_TYPELESS', bc('bc2'), { hasAlpha: true }),
  74: () => fmt('BC2_UNORM', bc('bc2'), { hasAlpha: true }),
  75: () => fmt('BC2_UNORM_SRGB', bc('bc2'), { hasAlpha: true, srgb: true }),
  76: () => fmt('BC3_TYPELESS', bc('bc3'), { hasAlpha: true }),
  77: () => fmt('BC3_UNORM', bc('bc3'), { hasAlpha: true }),
  78: () => fmt('BC3_UNORM_SRGB', bc('bc3'), { hasAlpha: true, srgb: true }),
  79: () => fmt('BC4_TYPELESS', bc('bc4')),
  80: () => fmt('BC4_UNORM', bc('bc4')),
  81: () => fmt('BC4_SNORM', bc('bc4s'), { signed: true }),
  82: () => fmt('BC5_TYPELESS', bc('bc5'), { twoChannel: true }),
  83: () => fmt('BC5_UNORM', bc('bc5'), { twoChannel: true }),
  84: () => fmt('BC5_SNORM', bc('bc5s'), { twoChannel: true, signed: true }),
  85: () => fmt('B5G6R5_UNORM', B5G6R5),
  86: () => fmt('B5G5R5A1_UNORM', B5G5R5A1, { hasAlpha: true }),
  87: () => fmt('B8G8R8A8_UNORM', BGRA8, { hasAlpha: true }),
  88: () => fmt('B8G8R8X8_UNORM', BGRX8),
  90: () => fmt('B8G8R8A8_TYPELESS', BGRA8, { hasAlpha: true }),
  91: () => fmt('B8G8R8A8_UNORM_SRGB', BGRA8, { hasAlpha: true, srgb: true }),
  92: () => fmt('B8G8R8X8_TYPELESS', BGRX8),
  93: () => fmt('B8G8R8X8_UNORM_SRGB', BGRX8, { srgb: true }),
  94: () => fmt('BC6H_TYPELESS', bc('bc6h')),
  95: () => fmt('BC6H_UF16', bc('bc6h')),
  96: () => fmt('BC6H_SF16', bc('bc6hs'), { signed: true }),
  97: () => fmt('BC7_TYPELESS', bc('bc7'), { hasAlpha: true }),
  98: () => fmt('BC7_UNORM', bc('bc7'), { hasAlpha: true }),
  99: () => fmt('BC7_UNORM_SRGB', bc('bc7'), { hasAlpha: true, srgb: true }),
  115: () => fmt('B4G4R4A4_UNORM', B4G4R4A4, { hasAlpha: true })
}

/** Names of DXGI formats that are recognised but not decoded (for the error message). */
const DXGI_KNOWN: Record<number, string> = {
  1: 'R32G32B32A32_TYPELESS', 3: 'R32G32B32A32_UINT', 4: 'R32G32B32A32_SINT', 9: 'R16G16B16A16_TYPELESS', 12: 'R16G16B16A16_UINT',
  13: 'R16G16B16A16_SNORM', 14: 'R16G16B16A16_SINT', 20: 'R32G8X24_TYPELESS', 40: 'D32_FLOAT', 45: 'D24_UNORM_S8_UINT', 55: 'D16_UNORM',
  68: 'R8G8_B8G8_UNORM', 69: 'G8R8_G8B8_UNORM', 100: 'AYUV', 103: 'YUY2', 106: 'NV12', 107: 'P010', 130: 'ASTC (Xbox)', 134: 'ASTC_4X4_UNORM'
}

export function dxgiName(n: number): string {
  return DXGI[n]?.().name ?? DXGI_KNOWN[n] ?? `DXGI_FORMAT ${n}`
}

function legacyFormat(pfFlags: number, four: number, bitCount: number, masks: [number, number, number, number]): DdsFormat | null {
  const DDPF_ALPHAPIXELS = 0x1
  const DDPF_ALPHA = 0x2
  const DDPF_FOURCC = 0x4
  const DDPF_RGB = 0x40
  const DDPF_YUV = 0x200
  const DDPF_LUMINANCE = 0x20000
  const DDPF_BUMPDUDV = 0x80000
  if (pfFlags & DDPF_FOURCC) {
    const cc = fourcc(four)
    switch (cc) {
      case 'DXT1':
        return fmt('DXT1 (BC1)', bc('bc1'), { hasAlpha: true })
      case 'DXT2':
        return fmt('DXT2 (BC2, premultiplied)', bc('bc2'), { hasAlpha: true })
      case 'DXT3':
        return fmt('DXT3 (BC2)', bc('bc2'), { hasAlpha: true })
      case 'DXT4':
        return fmt('DXT4 (BC3, premultiplied)', bc('bc3'), { hasAlpha: true })
      case 'DXT5':
        return fmt('DXT5 (BC3)', bc('bc3'), { hasAlpha: true })
      case 'ATI1':
      case 'BC4U':
        return fmt(`${cc} (BC4)`, bc('bc4'))
      case 'BC4S':
        return fmt('BC4S (BC4 signed)', bc('bc4s'), { signed: true })
      case 'ATI2':
      case 'BC5U':
        return fmt(`${cc} (BC5)`, bc('bc5'), { twoChannel: true })
      case 'BC5S':
        return fmt('BC5S (BC5 signed)', bc('bc5s'), { twoChannel: true, signed: true })
    }
    // D3DFORMAT numbers stored in the FourCC field
    switch (four) {
      case 36:
        return fmt('A16B16G16R16', RGBA16, { hasAlpha: true })
      case 111:
        return fmt('R16F', R16F)
      case 112:
        return fmt('G16R16F', RG16F, { twoChannel: true })
      case 113:
        return fmt('A16B16G16R16F', RGBA16F, { hasAlpha: true })
      case 114:
        return fmt('R32F', R32F)
      case 115:
        return fmt('G32R32F', RG32F, { twoChannel: true })
      case 116:
        return fmt('A32B32G32R32F', RGBA32F, { hasAlpha: true })
    }
    return null
  }
  if (pfFlags & (DDPF_YUV | DDPF_BUMPDUDV)) return null
  if (![8, 16, 24, 32].includes(bitCount)) return null
  const hasA = !!(pfFlags & (DDPF_ALPHAPIXELS | DDPF_ALPHA)) && masks[3] !== 0
  const am: [number, number, number, number] = [masks[0], masks[1], masks[2], hasA ? masks[3] : 0]
  if (pfFlags & DDPF_LUMINANCE) return fmt(`L${bitCount}${hasA ? ' + alpha' : ''} (masks)`, maskReader(bitCount, am, true, false), { hasAlpha: hasA })
  if (pfFlags & DDPF_ALPHA && !(pfFlags & DDPF_RGB)) return fmt(`A${bitCount} (alpha only)`, maskReader(bitCount, am, false, true), { hasAlpha: true })
  if (pfFlags & DDPF_RGB) {
    // name the common layouts
    const m = am.map((x) => x >>> 0).join(',')
    const named: Record<string, string> = {
      [`${0xff0000},${0xff00},${0xff},${0xff000000}`]: 'A8R8G8B8 (BGRA8)',
      [`${0xff0000},${0xff00},${0xff},0`]: bitCount === 24 ? 'R8G8B8 (BGR8)' : 'X8R8G8B8 (BGRX8)',
      [`${0xff},${0xff00},${0xff0000},${0xff000000}`]: 'A8B8G8R8 (RGBA8)',
      [`${0xff},${0xff00},${0xff0000},0`]: 'X8B8G8R8 (RGBX8)',
      [`${0xf800},${0x7e0},${0x1f},0`]: 'R5G6B5',
      [`${0x7c00},${0x3e0},${0x1f},${0x8000}`]: 'A1R5G5B5',
      [`${0x7c00},${0x3e0},${0x1f},0`]: 'X1R5G5B5',
      [`${0xf00},${0xf0},${0xf},${0xf000}`]: 'A4R4G4B4',
      [`${0x3ff},${0xffc00},${0x3ff00000},${0xc0000000}`]: 'A2B10G10R10',
      [`${0x3ff00000},${0xffc00},${0x3ff},${0xc0000000}`]: 'A2R10G10B10'
    }
    return fmt(named[m] ?? `RGB${bitCount} (masks)`, maskReader(bitCount, am, false, false), { hasAlpha: hasA })
  }
  return null
}

// ---------------------------------------------------------------------------------------------
// Header and layout

const DDSCAPS2_CUBEMAP = 0x200
const DDSCAPS2_VOLUME = 0x200000
const FACE_BITS = [0x400, 0x800, 0x1000, 0x2000, 0x4000, 0x8000]
export const FACE_NAMES = ['+X', '−X', '+Y', '−Y', '+Z', '−Z']

function surfaceBytes(f: DdsFormat, w: number, h: number): number {
  if (f.raw.kind === 'bc') return Math.max(1, Math.ceil(w / 4)) * Math.max(1, Math.ceil(h / 4)) * BLOCK_BYTES[f.raw.bc]
  return w * h * f.raw.bytes
}

export function parseDds(b: Uint8Array): DdsInfo {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength)
  if (b.length < 4 || dv.getUint32(0, true) !== 0x20534444) {
    throw new DdsError('dds-magic', 'This is not a DDS file (no "DDS " signature).', 'DDS 파일이 아닙니다 ("DDS " 서명 없음).')
  }
  if (b.length < 128) throw new DdsError('dds-short', 'The DDS header is cut short.', 'DDS 헤더가 잘려 있습니다.')
  const size = dv.getUint32(4, true)
  if (size !== 124) throw new DdsError('dds-header', `The DDS header size is ${size}, expected 124: the file is damaged.`, `DDS 헤더 크기가 ${size}입니다 (124여야 함). 파일이 손상되었습니다.`)
  const flags = dv.getUint32(8, true)
  const height = dv.getUint32(12, true)
  const width = dv.getUint32(16, true)
  const pitchOrLinearSize = dv.getUint32(20, true)
  const depthField = dv.getUint32(24, true)
  const mipField = dv.getUint32(28, true)
  const pfFlags = dv.getUint32(80, true)
  const four = dv.getUint32(84, true)
  const bitCount = dv.getUint32(88, true)
  const masks: [number, number, number, number] = [dv.getUint32(92, true), dv.getUint32(96, true), dv.getUint32(100, true), dv.getUint32(104, true)]
  const caps = dv.getUint32(108, true)
  const caps2 = dv.getUint32(112, true)
  if (!width || !height || width > 65536 || height > 65536) {
    throw new DdsError('dds-size', `Implausible texture size ${width} × ${height}: the file is damaged.`, `텍스처 크기 ${width} × ${height}가 비정상입니다. 파일이 손상되었습니다.`)
  }
  const fourCC = pfFlags & 0x4 ? fourcc(four) : ''
  let dataOffset = 128
  let format: DdsFormat | null
  let dx10 = false
  let dxgiFormat: number | null = null
  let arraySize = 1
  let cube = !!(caps2 & DDSCAPS2_CUBEMAP)
  let volume = !!(caps2 & DDSCAPS2_VOLUME) && depthField > 1
  let alphaMode: number | null = null
  if (fourCC === 'DX10') {
    if (b.length < 148) throw new DdsError('dds-short', 'The DX10 header is cut short.', 'DX10 헤더가 잘려 있습니다.')
    dx10 = true
    dxgiFormat = dv.getUint32(128, true)
    const dim = dv.getUint32(132, true)
    const misc = dv.getUint32(136, true)
    arraySize = Math.max(1, dv.getUint32(140, true))
    alphaMode = dv.getUint32(144, true) & 7
    dataOffset = 148
    cube = !!(misc & 0x4)
    volume = dim === 4
    const make = DXGI[dxgiFormat]
    if (!make) {
      throw new DdsError(
        'dds-format',
        `The texture format ${dxgiName(dxgiFormat)} is not supported by this preview.`,
        `이 미리보기는 텍스처 형식 ${dxgiName(dxgiFormat)}을(를) 지원하지 않습니다.`
      )
    }
    format = make()
  } else {
    format = legacyFormat(pfFlags, four, bitCount, masks)
    if (!format) {
      const what = fourCC ? `FourCC "${fourCC.replace(/[^\x20-\x7e]/g, '?')}"${/^[\x20-\x7e]{4}$/.test(fourCC) ? '' : ` (${four})`}` : `${bitCount}-bit pixel format`
      throw new DdsError('dds-format', `The texture format (${what}) is not supported by this preview.`, `이 미리보기는 텍스처 형식(${what})을 지원하지 않습니다.`)
    }
  }
  const depth = volume ? Math.max(1, depthField) : 1
  // mip count: header field if DDSD_MIPMAPCOUNT or caps say so; clamp to the full chain
  const fullChain = 1 + Math.floor(Math.log2(Math.max(width, height, depth)))
  let mips = mipField > 0 ? mipField : 1
  if (mips > fullChain) mips = fullChain
  const faces = cube ? (dx10 ? [0, 1, 2, 3, 4, 5] : FACE_BITS.map((bit, i) => (caps2 & bit ? i : -1)).filter((i) => i >= 0)) : [-1]
  if (cube && faces.length === 0) faces.push(0, 1, 2, 3, 4, 5)
  const surfaces: DdsSurface[] = []
  let off = dataOffset
  let layer = 0
  for (let a = 0; a < arraySize; a++) {
    for (const face of faces) {
      for (let m = 0; m < mips; m++) {
        const w = Math.max(1, width >> m)
        const h = Math.max(1, height >> m)
        const d = volume ? Math.max(1, depth >> m) : 1
        const sz = surfaceBytes(format, w, h)
        for (let s = 0; s < d; s++) {
          surfaces.push({ layer, face, mip: m, slice: s, width: w, height: h, offset: off, size: sz })
          off += sz
        }
      }
      layer++
    }
  }
  if (surfaces.length > 200000) throw new DdsError('dds-layout', 'The texture layout is implausibly large: the file is damaged.', '텍스처 구성이 비정상적으로 큽니다. 파일이 손상되었습니다.')
  if (surfaces[0].offset + surfaces[0].size > b.length) {
    throw new DdsError(
      'dds-truncated',
      `The file ends before the first image (${b.length} of ${surfaces[0].offset + surfaces[0].size} bytes): it is cut short.`,
      `첫 이미지가 끝나기 전에 파일이 끝납니다 (${b.length} / ${surfaces[0].offset + surfaces[0].size}바이트). 파일이 잘렸습니다.`
    )
  }
  return {
    width,
    height,
    depth,
    mips,
    arraySize,
    cube,
    faces: cube ? faces : [],
    volume,
    format,
    dx10,
    fourCC,
    dxgiFormat,
    pitchOrLinearSize,
    flags,
    caps,
    caps2,
    alphaMode,
    dataOffset,
    surfaces,
    expectedBytes: off,
    fileBytes: b.length
  }
}

export interface DecodedSurface {
  width: number
  height: number
  /** 8-bit RGBA, or linear float RGBA when `hdr`. */
  data: Uint8ClampedArray | Float32Array
  hdr: boolean
  /** True when the file ends inside this surface (missing pixels are transparent). */
  truncated: boolean
}

/** Decodes one surface. */
export function decodeDdsSurface(b: Uint8Array, info: DdsInfo, s: DdsSurface): DecodedSurface {
  const f = info.format
  const { width: w, height: h } = s
  if (f.raw.kind === 'bc') {
    const { data, missing } = decodeSurface(f.raw.bc, b, s.offset, w, h)
    return { width: w, height: h, data, hdr: f.hdr, truncated: missing > 0 }
  }
  const raw = f.raw
  const data = raw.hdr ? new Float32Array(w * h * 4) : new Uint8ClampedArray(w * h * 4)
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength)
  const n = w * h
  let truncated = false
  for (let i = 0; i < n; i++) {
    const p = s.offset + i * raw.bytes
    if (p + raw.bytes > b.length) {
      truncated = true
      break
    }
    raw.read(dv, p, data, i * 4)
  }
  return { width: w, height: h, data, hdr: raw.hdr, truncated }
}

/** Replaces blue with the Z of a unit normal rebuilt from red and green (two-channel normal maps). */
export function reconstructZ(data: Uint8ClampedArray): Uint8ClampedArray {
  const out = new Uint8ClampedArray(data)
  for (let i = 0; i < out.length; i += 4) {
    const x = out[i] / 127.5 - 1
    const y = out[i + 1] / 127.5 - 1
    const z = Math.sqrt(Math.max(0, 1 - x * x - y * y))
    out[i + 2] = Math.round((z + 1) * 127.5)
  }
  return out
}

export const ALPHA_MODES = ['unknown', 'straight', 'premultiplied', 'opaque', 'custom']
