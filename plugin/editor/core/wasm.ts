/** Loads fpcore.wasm (the Rust compute core, rust/fpcore) once per frame. Never fails: when WebAssembly or
 *  the file is unavailable the kernels keep using their TypeScript implementations. */
import { core, coreStatus, instantiateCore, type FpCore } from './fpcore.ts'

let loading: Promise<FpCore | null> | null = null

export function loadCore(timeoutMs = 5000): Promise<FpCore | null> {
  const ready = core()
  if (ready) return Promise.resolve(ready)
  loading ??= (async () => {
    if (typeof WebAssembly === 'undefined' || typeof fetch === 'undefined') return null
    try {
      const res = await fetch(new URL('../../vendor/fpcore/fpcore.wasm', import.meta.url))
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      await instantiateCore(await res.arrayBuffer())
      return core()
    } catch {
      return null
    }
  })()
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), timeoutMs)
  })
  return Promise.race([loading, timeout]).then(() => core()).finally(() => clearTimeout(timer))
}

export { core, coreStatus }
