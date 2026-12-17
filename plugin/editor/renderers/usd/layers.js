// Reads one USD file by its content, not its suffix: a crate layer (`PXR-USDC`), a text layer (`#usda`) or a
// USDZ package (a zip whose first entry is the root layer; its other layers and images come along).
// Plain JavaScript: the parse worker (usd/worker.js) and the main thread (fallback, tests) both use it.
import { unzipSync } from '../../../vendor/zip.js'
import { isCrate, parseCrate } from './crate.js'
import { isUsdaText, parseUsda } from './usda.js'

/** Largest package content unpacked (all entries together). */
export const MAX_UNPACKED = 768 * 1024 * 1024
const MAX_ENTRIES = 20000
const LAYER_EXT = /\.(usd|usda|usdc)$/i
const IMAGE_EXT = /\.(png|jpe?g|avif|webp|gif|bmp)$/i

export class LayerError extends Error {
  /** code: 'not-usd' | 'damaged' | 'too-large' | 'unsupported' */
  constructor(code, message) {
    super(message)
    this.name = 'LayerError'
    this.code = code
  }
}

/** 'usdc' | 'usda' | 'usdz' | null */
export function sniff(bytes) {
  if (isCrate(bytes)) return 'usdc'
  if (bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 3 && bytes[3] === 4) return 'usdz'
  if (isUsdaText(bytes)) return 'usda'
  return null
}

/** One layer (crate or text). */
export function parseLayer(bytes) {
  const kind = sniff(bytes)
  if (kind === 'usdc') {
    try {
      return { format: 'usdc', ...parseCrate(bytes) }
    } catch (err) {
      throw new LayerError('damaged', `crate: ${err && err.message ? err.message : err}`)
    }
  }
  if (kind === 'usda') {
    let text
    try {
      text = new TextDecoder('utf-8', { fatal: false }).decode(bytes)
    } catch {
      throw new LayerError('damaged', 'the text is not readable')
    }
    try {
      return { format: 'usda', ...parseUsda(text) }
    } catch (err) {
      throw new LayerError('damaged', err && err.message ? err.message : String(err))
    }
  }
  if (kind === 'usdz') throw new LayerError('unsupported', 'a USDZ package inside a package')
  throw new LayerError('not-usd', 'neither a crate (PXR-USDC) nor a text layer (#usda)')
}

/** A whole file: { kind, root, layers: { [name]: layer }, images: { [name]: Uint8Array }, entries, problems }.
 *  `name` is the file name (used as the root layer name for single layers). */
export function parseFile(bytes, name = 'layer') {
  const kind = sniff(bytes)
  if (kind !== 'usdz') {
    const layer = parseLayer(bytes)
    return { kind: layer.format, root: name, layers: { [name]: layer }, images: {}, entries: [], problems: [] }
  }
  let total = 0
  let count = 0
  let files
  try {
    files = unzipSync(bytes, {
      filter(f) {
        count++
        if (count > MAX_ENTRIES) throw new LayerError('too-large', `the package has more than ${MAX_ENTRIES} entries`)
        total += f.originalSize
        if (total > MAX_UNPACKED) throw new LayerError('too-large', 'the package unpacks to more than 768 MB')
        return true
      }
    })
  } catch (err) {
    if (err instanceof LayerError) throw err
    throw new LayerError('damaged', `zip: ${err && err.message ? err.message : err}`)
  }
  const names = Object.keys(files)
  const first = names.find((n) => !n.endsWith('/'))
  if (!first || !LAYER_EXT.test(first)) throw new LayerError('damaged', 'the first entry of a USDZ package must be a USD layer')
  const layers = {}
  const images = {}
  const problems = []
  const entries = []
  for (const n of names) {
    if (n.endsWith('/')) continue
    const b = files[n]
    entries.push({ name: n, size: b.byteLength })
    if (LAYER_EXT.test(n)) {
      try {
        layers[n] = parseLayer(b)
      } catch (err) {
        if (n === first) throw err
        problems.push(`${n}: ${err.message}`)
      }
    } else if (IMAGE_EXT.test(n)) images[n] = b
  }
  return { kind: 'usdz', root: first, layers, images, entries, problems }
}
