/** Loads fpcore.wasm (File Preview's Rust compute core, rust/fpcore in the File Preview repository) into the
 *  worker, synchronously, on first use. Never fails: without it the kernels keep their TypeScript code. */
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { core, coreStatus, instantiateCoreSync, type FpCore } from './fpcore.ts'

let tried = false

export function loadCore(): FpCore | null {
  if (!tried) {
    tried = true
    try {
      instantiateCoreSync(readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'vendor', 'fpcore', 'fpcore.wasm')))
    } catch {
      // no file or no WebAssembly: TypeScript kernels
    }
  }
  return core()
}

export { coreStatus }
