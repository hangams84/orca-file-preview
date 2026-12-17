/** Runs ag-psd in a module worker (psd-worker.js) so a large document does not freeze the view; falls back
 *  to the main thread when the worker cannot start. Parse errors come back as rejections. */
import type { Psd, ReadOptions } from '../../../vendor/agpsd.js'

export class PsdParseError extends Error {}

export function readPsdOffThread(bytes: Uint8Array, options: ReadOptions, signal: AbortSignal): Promise<Psd> {
  return new Promise((resolve, reject) => {
    let worker: Worker
    try {
      worker = new Worker(new URL('./psd-worker.js', import.meta.url), { type: 'module' })
    } catch {
      resolve(readHere(bytes, options))
      return
    }
    let settled = false
    const done = () => {
      settled = true
      worker.terminate()
      signal.removeEventListener('abort', abort)
    }
    const abort = () => {
      if (settled) return
      done()
      reject(new DOMException('aborted', 'AbortError'))
    }
    signal.addEventListener('abort', abort, { once: true })
    worker.onmessage = (e: MessageEvent<{ psd?: Psd; error?: string }>) => {
      if (settled) return
      done()
      if (e.data.error != null) reject(new PsdParseError(e.data.error))
      else resolve(e.data.psd!)
    }
    // The worker script failed to load or crashed (not a parse error): read on this thread instead.
    worker.onerror = (e) => {
      if (settled) return
      e.preventDefault?.()
      done()
      readHere(bytes, options).then(resolve, reject)
    }
    const copy = bytes.slice()
    worker.postMessage({ bytes: copy.buffer, options }, [copy.buffer])
  })
}

async function readHere(bytes: Uint8Array, options: ReadOptions): Promise<Psd> {
  const { readPsd } = await import('../../../vendor/agpsd.js')
  try {
    return readPsd(bytes, { ...options, useImageData: true, useRawThumbnail: true })
  } catch (e) {
    throw new PsdParseError(String((e as Error)?.message ?? e))
  }
}
