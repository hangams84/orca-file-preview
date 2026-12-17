/** OpenRaster (.ora): a zip with `mimetype` (image/openraster), `stack.xml` (nested stacks of layers, the
 *  top one first), the layer PNGs, `mergedimage.png` and `Thumbnails/thumbnail.png`. */
import { strFromU8, unzipSync } from '../../../vendor/zip.js'

export class OraError extends Error {
  constructor(
    readonly code: string,
    message: string
  ) {
    super(message)
    this.name = 'OraError'
  }
}

export interface OraNode {
  name: string
  kind: 'layer' | 'stack'
  src?: string
  x: number
  y: number
  opacity: number
  visible: boolean
  compositeOp: string
  isolation: string
  children: OraNode[]
}

export interface OraDoc {
  width: number
  height: number
  xres: number | null
  yres: number | null
  version: string
  mimetype: string
  stack: OraNode[]
  files: Record<string, Uint8Array>
  merged: Uint8Array | null
  thumbnail: Uint8Array | null
}

/** Largest single entry accepted, and all entries together (zip bombs). */
const MAX_ENTRY = 512 * 1024 * 1024
const MAX_TOTAL = 1024 * 1024 * 1024

export function readOra(bytes: Uint8Array): OraDoc {
  if (!(bytes[0] === 0x50 && bytes[1] === 0x4b)) throw new OraError('ora-zip', 'not an OpenRaster file (not a zip archive)')
  let files: Record<string, Uint8Array>
  let total = 0
  try {
    files = unzipSync(bytes, {
      filter: (f) => {
        if (f.originalSize > MAX_ENTRY) throw new OraError('ora-too-large', `${f.name} expands to more than ${MAX_ENTRY / 1024 / 1024} MB`)
        total += f.originalSize
        if (total > MAX_TOTAL) throw new OraError('ora-too-large', 'the archive expands to more than 1 GB')
        return true
      }
    })
  } catch (e) {
    if (e instanceof OraError) throw e
    throw new OraError('ora-zip', `the zip archive is damaged (${(e as Error)?.message ?? e})`)
  }
  const mimetype = files.mimetype ? strFromU8(files.mimetype).trim() : ''
  const xml = files['stack.xml']
  if (!xml) throw new OraError('ora-stack', mimetype === 'image/openraster' ? 'stack.xml is missing' : 'not an OpenRaster file (no stack.xml)')
  const doc = new DOMParser().parseFromString(strFromU8(xml), 'application/xml')
  const image = doc.documentElement
  if (!image || image.localName !== 'image' || doc.getElementsByTagName('parsererror').length) throw new OraError('ora-stack', 'stack.xml is damaged')
  const width = Number(image.getAttribute('w'))
  const height = Number(image.getAttribute('h'))
  if (!(width > 0 && height > 0)) throw new OraError('ora-size', 'stack.xml gives no image size')
  const root = [...image.children].find((c) => c.localName === 'stack')
  const num = (v: string | null, d: number) => (v != null && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : d)
  const read = (el: Element, depth: number): OraNode[] => {
    if (depth > 64) throw new OraError('ora-depth', 'stack.xml nests too deeply')
    const out: OraNode[] = []
    for (const c of el.children) {
      if (c.localName !== 'layer' && c.localName !== 'stack') continue
      const node: OraNode = {
        name: c.getAttribute('name') ?? '',
        kind: c.localName,
        src: c.getAttribute('src') ?? undefined,
        x: Math.round(num(c.getAttribute('x'), 0)),
        y: Math.round(num(c.getAttribute('y'), 0)),
        opacity: Math.min(1, Math.max(0, num(c.getAttribute('opacity'), 1))),
        visible: (c.getAttribute('visibility') ?? 'visible') !== 'hidden',
        compositeOp: c.getAttribute('composite-op') ?? 'svg:src-over',
        isolation: c.getAttribute('isolation') ?? 'auto',
        children: c.localName === 'stack' ? read(c, depth + 1) : []
      }
      out.push(node)
    }
    return out
  }
  return {
    width,
    height,
    xres: image.hasAttribute('xres') ? num(image.getAttribute('xres'), 0) || null : null,
    yres: image.hasAttribute('yres') ? num(image.getAttribute('yres'), 0) || null : null,
    version: image.getAttribute('version') ?? '',
    mimetype,
    stack: root ? read(root, 0) : [],
    files,
    merged: files['mergedimage.png'] ?? null,
    thumbnail: files['Thumbnails/thumbnail.png'] ?? null
  }
}

/** composite-op → [GIMP layer mode, composite mode]. Unknown operators draw as normal. */
export function oraMode(op: string): [number, number] {
  switch (op.replace(/^svg:/, '')) {
    case 'multiply':
      return [30, 1]
    case 'screen':
      return [31, 1]
    case 'overlay':
      return [23, 1]
    case 'darken':
      return [35, 1]
    case 'lighten':
      return [36, 1]
    case 'color-dodge':
      return [42, 1]
    case 'color-burn':
      return [43, 1]
    case 'hard-light':
      return [44, 1]
    case 'soft-light':
      return [45, 1]
    case 'difference':
      return [32, 1]
    case 'exclusion':
      return [52, 1]
    case 'hue':
      return [37, 1]
    case 'saturation':
      return [38, 1]
    case 'color':
      return [39, 1]
    case 'luminosity':
      return [56, 1]
    case 'plus':
      return [33, 1]
    case 'dst-out':
      return [58, 1]
    case 'src-atop':
      return [28, 2]
    case 'dst-atop':
    case 'dst-over':
      return [29, 1]
    default:
      return [28, 1]
  }
}

export const KNOWN_OPS = new Set(['src-over', 'multiply', 'screen', 'overlay', 'darken', 'lighten', 'color-dodge', 'color-burn', 'hard-light', 'soft-light', 'difference', 'exclusion', 'hue', 'saturation', 'color', 'luminosity', 'plus', 'dst-out', 'src-atop', 'dst-over'])

/** A PNG (or other browser image) as straight RGBA. */
export async function decodeImage(bytes: Uint8Array, mime = 'image/png'): Promise<{ width: number; height: number; rgba: Uint8ClampedArray; bitmap: ImageBitmap }> {
  const bitmap = await createImageBitmap(new Blob([bytes as BlobPart], { type: mime }), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' })
  const c = document.createElement('canvas')
  c.width = bitmap.width
  c.height = bitmap.height
  const g = c.getContext('2d', { willReadFrequently: true })!
  g.drawImage(bitmap, 0, 0)
  const rgba = g.getImageData(0, 0, c.width, c.height).data
  return { width: c.width, height: c.height, rgba, bitmap }
}
