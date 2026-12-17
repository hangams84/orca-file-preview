// HEIC / HEIF decoding off the main thread with libheif (vendor/libheif/: libheif-js 1.23.7, LGPL-3.0,
// shipped unmodified and replaceable; see vendor/libheif/README.md). Classic worker: the library is a
// classic script loaded with importScripts from the plugin's own files (no blob: scripts), and its
// WebAssembly is handed over as bytes. Plain JavaScript, no transpile step.
//
// in:  { key: string, bytes?: ArrayBuffer (once per key), index: number | 'primary', base: URL of vendor/libheif/ }
// out: { images: [{ width, height, primary, alpha }] } listing the file's top-level images, then
//      { result: { width, height, data: ArrayBuffer (RGBA), index } } | { error: message }

let engine = null
let current = { key: null, decoder: null, images: [] }

// not named `libheif`: the library's importScripts defines a global of that name, which would replace it
async function loadEngine(base) {
  if (!engine) {
    engine = (async () => {
      importScripts(base + 'libheif.js')
      const res = await fetch(base + 'libheif.wasm')
      if (!res.ok) throw new Error(`HEIF decoder download failed: HTTP ${res.status}`)
      const wasmBinary = new Uint8Array(await res.arrayBuffer())
      // eslint-disable-next-line no-undef
      const lib = await self.libheif({ wasmBinary, print: () => {}, printErr: () => {} })
      return lib
    })()
    engine.catch(() => (engine = null))
  }
  return engine
}

self.onmessage = async (e) => {
  const { key, bytes, index, base } = e.data
  try {
    const lib = await loadEngine(base)
    if (current.key !== key) {
      if (!bytes) throw new Error('no data for ' + key)
      try {
        current.decoder && current.decoder.decoder && lib.heif_context_free(current.decoder.decoder)
      } catch {
        // ignore
      }
      const decoder = new lib.HeifDecoder()
      const images = decoder.decode(new Uint8Array(bytes))
      current = { key, decoder, images }
      if (!images.length) throw new Error('libheif found no decodable image in the file')
    }
    const { images } = current
    self.postMessage({
      images: images.map((im) => ({ width: im.get_width(), height: im.get_height(), primary: !!im.is_primary(), alpha: !!im.has_alpha_channel() }))
    })
    let i = index === 'primary' ? images.findIndex((im) => im.is_primary()) : index
    if (i < 0) i = 0
    const im = images[i]
    if (!im) throw new Error('no such image')
    const width = im.get_width()
    const height = im.get_height()
    if (width * height > 200_000_000) throw new Error(`the image is too large (${width} × ${height})`)
    const target = { data: new Uint8ClampedArray(width * height * 4), width, height }
    const out = await new Promise((resolve) => im.display(target, resolve))
    if (!out) throw new Error('libheif could not decode the image')
    self.postMessage({ result: { width, height, data: out.data.buffer, index: i } }, [out.data.buffer])
  } catch (err) {
    self.postMessage({ error: String((err && err.message) || err) })
  }
}
