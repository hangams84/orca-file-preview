// Reads point clouds off the main thread (PCD, LAS, LAZ, point-only PLY), so a large cloud never freezes the
// page. LAZ is decompressed by laz-perf (vendor/lazperf.js + vendor/lazperf/laz-perf.wasm, Apache-2.0): its
// WebAssembly is fetched from the plugin and handed in as `wasmBinary` (Orca's frames allow WebAssembly but
// no eval and no blob: scripts). Plain JavaScript (module worker).
//
// in:  { kind: 'pcd' | 'las' | 'laz' | 'ply', buffer: ArrayBuffer, maxPoints, base: URL of vendor/lazperf/ }
// out: { loaded: true } first, then { progress: 0..1 }…, then { ok: true, cloud } | { ok: false, code, message, ko }
import { parseFile } from './read.js'

self.postMessage({ loaded: true })

self.onmessage = async (e) => {
  const { kind, buffer, maxPoints, base } = e.data
  try {
    let last = 0
    const cloud = await parseFile(kind, new Uint8Array(buffer), { maxPoints, base, onProgress: (f) => {
      const now = Date.now()
      if (now - last < 200) return
      last = now
      self.postMessage({ progress: f })
    } })
    const { transferables } = await import('./parse.js')
    self.postMessage({ ok: true, cloud }, transferables(cloud))
  } catch (err) {
    self.postMessage({ ok: false, code: err?.code ?? 'pointcloud-failed', message: String(err?.message ?? err), ko: err?.ko })
  }
}
