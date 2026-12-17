// Parses USD files off the main thread (a large crate or text layer can take seconds; a damaged one must not
// freeze the page, and the main thread can stop this worker at any time). Plain JavaScript (module worker).
//
// in:  { id, bytes: Uint8Array, name }
// out: { loaded: true } first, then per request { id, ok: true, file } | { id, ok: false, code, message }
import { parseFile } from './layers.js'

self.postMessage({ loaded: true })

self.onmessage = (e) => {
  const { id, bytes, name } = e.data
  try {
    const file = parseFile(bytes, name)
    self.postMessage({ id, ok: true, file })
  } catch (err) {
    self.postMessage({ id, ok: false, code: (err && err.code) || 'damaged', message: String((err && err.message) || err) })
  }
}
