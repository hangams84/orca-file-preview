// Photoshop (.psd/.psb) reading off the main thread with ag-psd (vendor/agpsd.js, MIT). Module worker;
// plain JavaScript. Pixels stay in their bit depth (8: Uint8ClampedArray, 16: Uint16Array, 32: Float32Array);
// renderers/adobe/psd-pixels.ts converts them on the main thread.
//
// in:  { bytes: ArrayBuffer, options: ReadOptions }
// out: { psd } | { error: message }
import { initializeCanvas, readPsd } from '../../../vendor/agpsd.js'

// Workers have no document: ag-psd's ImageData and (unused) canvases come from these.
initializeCanvas(
  (w, h) => new OffscreenCanvas(Math.max(1, w), Math.max(1, h)),
  (w, h) => new ImageData(Math.max(1, w), Math.max(1, h))
)

/** Copies the parsed document into plain data (no canvases or functions) and collects pixel buffers to transfer. */
function plain(value, transfer, depth = 0) {
  if (value === null || typeof value !== 'object') return typeof value === 'function' ? undefined : value
  if (depth > 40) return undefined
  if (ArrayBuffer.isView(value)) {
    if (value.byteLength > 4096 && value.byteOffset === 0 && value.byteLength === value.buffer.byteLength) transfer.add(value.buffer)
    return value
  }
  if (typeof ImageData !== 'undefined' && value instanceof ImageData) {
    transfer.add(value.data.buffer)
    return { width: value.width, height: value.height, data: value.data }
  }
  if (typeof OffscreenCanvas !== 'undefined' && value instanceof OffscreenCanvas) return undefined
  if (Array.isArray(value)) return value.map((v) => plain(v, transfer, depth + 1))
  const out = {}
  for (const [k, v] of Object.entries(value)) {
    if (k === 'rawData' || k === 'engineData' || k === 'canvas') continue
    const p = plain(v, transfer, depth + 1)
    if (p !== undefined) out[k] = p
  }
  return out
}

self.onmessage = (e) => {
  const { bytes, options } = e.data
  try {
    const psd = readPsd(new Uint8Array(bytes), { ...options, useImageData: true, useRawThumbnail: true })
    const transfer = new Set()
    const data = plain(psd, transfer)
    self.postMessage({ psd: data }, [...transfer])
  } catch (err) {
    self.postMessage({ error: String(err?.message ?? err) })
  }
}
