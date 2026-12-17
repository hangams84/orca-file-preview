/** GIMP resource files: brushes (.gbr), image pipes (.gih), patterns (.pat), parametric brushes (.vbr),
 *  gradients (.ggr) and palettes (.gpl). Pure parsers and evaluators (no DOM), so they unit-test in Node. */
import { hsvToRgb } from './composite.ts'

export class ResourceError extends Error {
  constructor(
    readonly code: string,
    message: string
  ) {
    super(message)
    this.name = 'ResourceError'
  }
}

const latin1 = (b: Uint8Array) => new TextDecoder('latin1').decode(b)
const utf8 = (b: Uint8Array) => new TextDecoder().decode(b)

// ---- GBR brushes ---------------------------------------------------------------------------------

export interface Brush {
  name: string
  version: number
  width: number
  height: number
  /** 1 grey (a mask: 255 = full paint) or 4 RGBA (colour brush). */
  bytes: number
  spacing: number | null
  /** Straight RGBA for display: grey brushes as black ink whose alpha is the mask. */
  rgba: Uint8ClampedArray
  /** Bytes the brush took in the file. */
  size: number
}

/** Reads one brush at `offset` (GIH pipes hold several in a row). */
export function parseGbr(b: Uint8Array, offset = 0): Brush {
  if (b.length - offset < 20) throw new ResourceError('gbr-short', 'the brush file is too short')
  const dv = new DataView(b.buffer, b.byteOffset + offset, b.length - offset)
  const headerSize = dv.getUint32(0)
  const version = dv.getUint32(4)
  const width = dv.getUint32(8)
  const height = dv.getUint32(12)
  const bytes = dv.getUint32(16)
  if (version !== 1 && version !== 2 && version !== 3) throw new ResourceError('gbr-version', `unknown brush version ${version}`)
  if (![1, 2, 3, 4].includes(bytes)) throw new ResourceError('gbr-depth', `unsupported brush depth (${bytes} bytes per pixel)`)
  if (width < 1 || height < 1 || width > 10000 || height > 10000) throw new ResourceError('gbr-size', `invalid brush size ${width} × ${height}`)
  let spacing: number | null = null
  let nameStart = 20
  if (version >= 2) {
    if (headerSize < 28 || latin1(b.subarray(offset + 20, offset + 24)) !== 'GIMP') throw new ResourceError('gbr-magic', 'not a GIMP brush (no "GIMP" signature)')
    spacing = dv.getUint32(24)
    nameStart = 28
  }
  if (headerSize < nameStart || headerSize > 65536) throw new ResourceError('gbr-header', 'damaged brush header')
  const nameBytes = b.subarray(offset + nameStart, offset + headerSize)
  const nul = nameBytes.indexOf(0)
  const name = utf8(nul >= 0 ? nameBytes.subarray(0, nul) : nameBytes).trim()
  const dataStart = offset + headerSize
  const n = width * height
  const dataSize = n * bytes
  if (dataStart + dataSize > b.length) throw new ResourceError('gbr-truncated', 'the brush file ends early (truncated or damaged)')
  const d = b.subarray(dataStart, dataStart + dataSize)
  const rgba = new Uint8ClampedArray(n * 4)
  for (let i = 0; i < n; i++) {
    const o = i * 4
    if (bytes === 1) {
      rgba[o + 3] = d[i]
    } else if (bytes === 2) {
      rgba[o] = rgba[o + 1] = rgba[o + 2] = d[i * 2]
      rgba[o + 3] = d[i * 2 + 1]
    } else if (bytes === 3) {
      rgba[o] = d[i * 3]
      rgba[o + 1] = d[i * 3 + 1]
      rgba[o + 2] = d[i * 3 + 2]
      rgba[o + 3] = 255
    } else {
      rgba[o] = d[i * 4]
      rgba[o + 1] = d[i * 4 + 1]
      rgba[o + 2] = d[i * 4 + 2]
      rgba[o + 3] = d[i * 4 + 3]
    }
  }
  return { name, version, width, height, bytes, spacing, rgba, size: headerSize + dataSize }
}

// ---- GIH image pipes -------------------------------------------------------------------------------

export interface PipeHeader {
  name: string
  ncells: number
  params: Record<string, string>
  /** Where the first brush starts. */
  offset: number
}

/** The two text lines that start an image pipe: the name, then "ncells key:value …". */
export function parseGihHeader(b: Uint8Array): PipeHeader {
  const nl1 = b.indexOf(10)
  if (nl1 < 0 || nl1 > 4096) throw new ResourceError('gih-header', 'not a GIMP image pipe (no header line)')
  const nl2 = b.indexOf(10, nl1 + 1)
  if (nl2 < 0 || nl2 - nl1 > 4096) throw new ResourceError('gih-header', 'not a GIMP image pipe (no parameter line)')
  const name = utf8(b.subarray(0, nl1)).replace(/\r$/, '').trim()
  const line = latin1(b.subarray(nl1 + 1, nl2)).replace(/\r$/, '').trim()
  const parts = line.split(/\s+/)
  const ncells = Number(parts[0])
  if (!Number.isInteger(ncells) || ncells < 1 || ncells > 100000) throw new ResourceError('gih-ncells', `damaged image pipe header ("${line.slice(0, 40)}")`)
  const params: Record<string, string> = {}
  for (const p of parts.slice(1)) {
    const i = p.indexOf(':')
    if (i > 0) params[p.slice(0, i)] = p.slice(i + 1)
  }
  return { name, ncells, params, offset: nl2 + 1 }
}

export interface Pipe extends PipeHeader {
  cells: Brush[]
  /** Ranks per dimension with their selection modes (rank0:4 sel0:random …). */
  dims: { rank: number; selection: string }[]
}

export function parseGih(b: Uint8Array, maxCells = 4096): Pipe {
  const head = parseGihHeader(b)
  const cells: Brush[] = []
  let p = head.offset
  for (let i = 0; i < Math.min(head.ncells, maxCells); i++) {
    const cell = parseGbr(b, p)
    cells.push(cell)
    p += cell.size
  }
  const dimCount = Number(head.params.dim ?? '1') || 1
  const dims: Pipe['dims'] = []
  for (let i = 0; i < Math.min(dimCount, 4); i++) {
    dims.push({ rank: Number(head.params[`rank${i}`] ?? (i === 0 ? head.ncells : 1)), selection: head.params[`sel${i}`] ?? head.params[`selection${i}`] ?? 'random' })
  }
  return { ...head, cells, dims }
}

// ---- PAT patterns ----------------------------------------------------------------------------------

export interface Pattern {
  name: string
  version: number
  width: number
  height: number
  bytes: number
  rgba: Uint8ClampedArray
}

export function parsePat(b: Uint8Array): Pattern {
  if (b.length < 24) throw new ResourceError('pat-short', 'the pattern file is too short')
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength)
  const headerSize = dv.getUint32(0)
  const version = dv.getUint32(4)
  const width = dv.getUint32(8)
  const height = dv.getUint32(12)
  const bytes = dv.getUint32(16)
  if (latin1(b.subarray(20, 24)) !== 'GPAT') throw new ResourceError('pat-magic', 'not a GIMP pattern (no "GPAT" signature)')
  if (version !== 1) throw new ResourceError('pat-version', `unknown pattern version ${version}`)
  if (bytes < 1 || bytes > 4) throw new ResourceError('pat-depth', `unsupported pattern depth (${bytes} bytes per pixel)`)
  if (width < 1 || height < 1 || width > 16384 || height > 16384) throw new ResourceError('pat-size', `invalid pattern size ${width} × ${height}`)
  if (headerSize < 24 || headerSize > 65536) throw new ResourceError('pat-header', 'damaged pattern header')
  const nameBytes = b.subarray(24, headerSize)
  const nul = nameBytes.indexOf(0)
  const name = utf8(nul >= 0 ? nameBytes.subarray(0, nul) : nameBytes).trim()
  const n = width * height
  if (headerSize + n * bytes > b.length) throw new ResourceError('pat-truncated', 'the pattern file ends early (truncated or damaged)')
  const d = b.subarray(headerSize)
  const rgba = new Uint8ClampedArray(n * 4)
  for (let i = 0; i < n; i++) {
    const o = i * 4
    const s = i * bytes
    if (bytes <= 2) {
      rgba[o] = rgba[o + 1] = rgba[o + 2] = d[s]
      rgba[o + 3] = bytes === 2 ? d[s + 1] : 255
    } else {
      rgba[o] = d[s]
      rgba[o + 1] = d[s + 1]
      rgba[o + 2] = d[s + 2]
      rgba[o + 3] = bytes === 4 ? d[s + 3] : 255
    }
  }
  return { name, version, width, height, bytes, rgba }
}

// ---- VBR parametric brushes ------------------------------------------------------------------------

export type VbrShape = 'circle' | 'square' | 'diamond'
export interface Vbr {
  name: string
  version: string
  shape: VbrShape
  spacing: number
  spikes: number
  radius: number
  hardness: number
  aspect: number
  angle: number
}

export function parseVbr(text: string): Vbr {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).map((l) => l.trim())
  if (lines[0] !== 'GIMP-VBR') throw new ResourceError('vbr-magic', 'not a GIMP parametric brush (no "GIMP-VBR" line)')
  const version = lines[1]
  if (version !== '1.0' && version !== '1.5') throw new ResourceError('vbr-version', `unknown parametric brush version "${version ?? ''}"`)
  const name = lines[2] ?? ''
  let i = 3
  let shape: VbrShape = 'circle'
  if (version === '1.5') {
    const s = (lines[i++] ?? '').toLowerCase()
    if (s !== 'circle' && s !== 'square' && s !== 'diamond') throw new ResourceError('vbr-shape', `unknown brush shape "${s}"`)
    shape = s
  }
  const num = (label: string) => {
    const v = Number(lines[i++])
    if (!Number.isFinite(v)) throw new ResourceError('vbr-value', `damaged parametric brush (${label})`)
    return v
  }
  const spacing = num('spacing')
  const spikes = version === '1.5' ? Math.round(num('spikes')) : 2
  const radius = num('radius')
  const hardness = num('hardness')
  const aspect = num('aspect ratio')
  const angle = num('angle')
  if (radius <= 0 || radius > 4000) throw new ResourceError('vbr-radius', `invalid brush radius ${radius}`)
  return { name, version, shape, spacing, spikes: Math.max(2, Math.min(20, spikes)), radius, hardness: Math.min(1, Math.max(0, hardness)), aspect: Math.min(1000, Math.max(1, aspect)), angle }
}

/** The brush mask GIMP generates (gimp_brush_generated_calc), 0..255, oversampled 4 × 4. */
export function vbrMask(v: Vbr): { width: number; height: number; data: Uint8Array } {
  const rad = (v.angle * Math.PI) / 180
  const c = Math.cos(rad)
  const s = Math.sin(rad)
  const shortR = v.radius / v.aspect
  // half extents of the rotated shape's bounding box
  let hw: number
  let hh: number
  if (v.shape === 'diamond') {
    hw = Math.max(Math.abs(v.radius * c), Math.abs(shortR * s))
    hh = Math.max(Math.abs(v.radius * s), Math.abs(shortR * c))
  } else if (v.shape === 'square' && v.spikes <= 2) {
    hw = Math.abs(v.radius * c) + Math.abs(shortR * s)
    hh = Math.abs(v.radius * s) + Math.abs(shortR * c)
  } else {
    hw = Math.hypot(v.radius * c, shortR * s)
    hh = Math.hypot(v.radius * s, shortR * c)
  }
  if (v.spikes > 2 || v.shape === 'square') {
    hw = hh = Math.max(hw, hh) * (v.shape === 'square' ? Math.SQRT2 : 1)
  }
  const halfW = Math.ceil(hw)
  const halfH = Math.ceil(hh)
  const width = Math.max(1, halfW * 2 + 1)
  const height = Math.max(1, halfH * 2 + 1)
  const data = new Uint8Array(width * height)
  const exponent = v.hardness < 0.0000004 ? 1000000 : 0.4 / (1 - v.hardness)
  const falloff = (d: number) => (d >= v.radius ? 0 : v.hardness >= 1 ? 1 : 1 - Math.pow(d / v.radius, exponent))
  const OS = 4
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let sum = 0
      for (let sy = 0; sy < OS; sy++) {
        for (let sx = 0; sx < OS; sx++) {
          const px = x - halfW + (sx + 0.5) / OS - 0.5
          const py = y - halfH + (sy + 0.5) / OS - 0.5
          let tx = c * px - s * py
          let ty = Math.abs(s * px + c * py)
          if (v.spikes > 2) {
            let a = Math.atan2(ty, tx)
            while (a > Math.PI / v.spikes) a = Math.abs(a - (2 * Math.PI) / v.spikes)
            tx = Math.hypot(tx, ty) * Math.cos(a)
            // as GIMP: the second radius uses the new tx, which is what sharpens the spikes
            ty = Math.hypot(tx, ty) * Math.sin(a)
          }
          ty *= v.aspect
          const d = v.shape === 'square' ? Math.max(Math.abs(tx), Math.abs(ty)) : v.shape === 'diamond' ? Math.abs(tx) + Math.abs(ty) : Math.hypot(tx, ty)
          sum += falloff(d)
        }
      }
      data[y * width + x] = Math.round((sum / (OS * OS)) * 255)
    }
  }
  return { width, height, data }
}

// ---- GGR gradients ---------------------------------------------------------------------------------

export type Rgba = [number, number, number, number]
export interface Segment {
  left: number
  middle: number
  right: number
  leftColor: Rgba
  rightColor: Rgba
  /** 0 linear, 1 curved, 2 sine, 3 sphere increasing, 4 sphere decreasing, 5 step */
  blend: number
  /** 0 RGB, 1 HSV counter-clockwise, 2 HSV clockwise */
  coloring: number
  /** 0 fixed, 1 foreground, 2 foreground transparent, 3 background, 4 background transparent */
  leftType: number
  rightType: number
}
export interface Gradient {
  name: string
  segments: Segment[]
}

export const BLEND_NAMES = ['Linear', 'Curved', 'Sinusoidal', 'Spherical (increasing)', 'Spherical (decreasing)', 'Step']
export const COLORING_NAMES = ['RGB', 'HSV (counter-clockwise hue)', 'HSV (clockwise hue)']
export const ENDPOINT_NAMES = ['Fixed', 'Foreground', 'Foreground (transparent)', 'Background', 'Background (transparent)']

export function parseGgr(text: string): Gradient {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/)
  if (lines[0].trim() !== 'GIMP Gradient') throw new ResourceError('ggr-magic', 'not a GIMP gradient (no "GIMP Gradient" line)')
  let i = 1
  let name = ''
  if (/^Name:/.test(lines[i] ?? '')) name = lines[i++].slice(5).trim()
  const n = Number((lines[i++] ?? '').trim())
  if (!Number.isInteger(n) || n < 1 || n > 10000) throw new ResourceError('ggr-count', 'damaged gradient (segment count)')
  const segments: Segment[] = []
  for (let k = 0; k < n; k++) {
    const f = (lines[i++] ?? '').trim().split(/\s+/).map(Number)
    if (f.length < 13 || f.slice(0, 13).some((x) => !Number.isFinite(x))) throw new ResourceError('ggr-segment', `damaged gradient (segment ${k + 1})`)
    segments.push({
      left: f[0],
      middle: f[1],
      right: f[2],
      leftColor: [f[3], f[4], f[5], f[6]],
      rightColor: [f[7], f[8], f[9], f[10]],
      blend: Math.round(f[11]),
      coloring: Math.round(f[12]),
      leftType: f.length >= 15 ? Math.round(f[13]) : 0,
      rightType: f.length >= 15 ? Math.round(f[14]) : 0
    })
  }
  return { name, segments }
}

const EPS = 1e-10
function linearFactor(middle: number, pos: number): number {
  if (pos <= middle) return middle < EPS ? 0 : (0.5 * pos) / middle
  pos -= middle
  middle = 1 - middle
  return middle < EPS ? 1 : 0.5 + (0.5 * pos) / middle
}

function rgbToHsv(r: number, g: number, b: number): [number, number, number] {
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

/** The endpoint colour, with GIMP's default foreground (black) and background (white). */
export function endpointColor(c: Rgba, type: number): Rgba {
  switch (type) {
    case 1:
      return [0, 0, 0, 1]
    case 2:
      return [0, 0, 0, 0]
    case 3:
      return [1, 1, 1, 1]
    case 4:
      return [1, 1, 1, 0]
    default:
      return c
  }
}

/** The gradient's colour at `pos` (0..1), as gimp_gradient_get_color_at (no reversal, no dithering). */
export function gradientAt(g: Gradient, pos: number): Rgba {
  pos = Math.min(1, Math.max(0, pos))
  const segs = g.segments
  let seg = segs[segs.length - 1]
  for (const s of segs) {
    if (pos >= s.left && pos <= s.right) {
      seg = s
      break
    }
  }
  const len = seg.right - seg.left
  let middle: number
  if (len < EPS) {
    middle = 0.5
    pos = 0.5
  } else {
    middle = (seg.middle - seg.left) / len
    pos = (pos - seg.left) / len
  }
  let f: number
  switch (seg.blend) {
    case 1: {
      const m = middle < EPS ? EPS : middle
      f = Math.pow(pos, Math.log(0.5) / Math.log(m))
      break
    }
    case 2:
      f = (Math.sin(-Math.PI / 2 + Math.PI * linearFactor(middle, pos)) + 1) / 2
      break
    case 3: {
      const p = linearFactor(middle, pos) - 1
      f = Math.sqrt(Math.max(0, 1 - p * p))
      break
    }
    case 4: {
      const p = linearFactor(middle, pos)
      f = 1 - Math.sqrt(Math.max(0, 1 - p * p))
      break
    }
    case 5:
      f = pos >= middle ? 1 : 0
      break
    default:
      f = linearFactor(middle, pos)
  }
  const c0 = endpointColor(seg.leftColor, seg.leftType)
  const c1 = endpointColor(seg.rightColor, seg.rightType)
  const a = c0[3] + (c1[3] - c0[3]) * f
  if (seg.coloring === 1 || seg.coloring === 2) {
    const h0 = rgbToHsv(c0[0], c0[1], c0[2])
    const h1 = rgbToHsv(c1[0], c1[1], c1[2])
    const s = h0[1] + (h1[1] - h0[1]) * f
    const v = h0[2] + (h1[2] - h0[2]) * f
    let h: number
    if (seg.coloring === 1) {
      h = h0[0] < h1[0] ? h0[0] + (h1[0] - h0[0]) * f : h0[0] + (1 - (h0[0] - h1[0])) * f
      if (h > 1) h -= 1
    } else {
      h = h1[0] < h0[0] ? h0[0] - (h0[0] - h1[0]) * f : h0[0] - (1 - (h1[0] - h0[0])) * f
      if (h < 0) h += 1
    }
    const [r, gg, b] = hsvToRgb(h, s, v)
    return [r, gg, b, a]
  }
  return [c0[0] + (c1[0] - c0[0]) * f, c0[1] + (c1[1] - c0[1]) * f, c0[2] + (c1[2] - c0[2]) * f, a]
}

// ---- GPL palettes ----------------------------------------------------------------------------------

export interface PaletteEntry {
  r: number
  g: number
  b: number
  name: string
}
export interface Palette {
  name: string
  columns: number
  entries: PaletteEntry[]
  comments: string[]
}

export function parseGpl(text: string): Palette {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/)
  if (!/^GIMP Palette\b/.test(lines[0] ?? '')) throw new ResourceError('gpl-magic', 'not a GIMP palette (no "GIMP Palette" line)')
  let name = ''
  let columns = 0
  const entries: PaletteEntry[] = []
  const comments: string[] = []
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i]
    const t = line.trim()
    if (!t) continue
    if (t.startsWith('#')) {
      const c = t.replace(/^#+\s?/, '').trim()
      if (c) comments.push(c)
      continue
    }
    let m = /^Name:\s*(.*)$/.exec(t)
    if (m) {
      name = m[1].trim()
      continue
    }
    m = /^Columns:\s*(\d+)/.exec(t)
    if (m) {
      columns = Math.min(256, Number(m[1]))
      continue
    }
    m = /^(-?\d+)\s+(-?\d+)\s+(-?\d+)(?:\s+(.*))?$/.exec(t)
    if (m) {
      const c = (v: string) => Math.min(255, Math.max(0, Number(v)))
      entries.push({ r: c(m[1]), g: c(m[2]), b: c(m[3]), name: (m[4] ?? '').trim() })
      continue
    }
    // GIMP skips lines it cannot read
  }
  return { name, columns, entries, comments }
}

export const hex = (r: number, g: number, b: number) => '#' + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')
