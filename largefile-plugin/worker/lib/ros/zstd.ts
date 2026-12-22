// Adapted from File Preview (plugin/editor/renderers/ros/zstd.ts, same author, MIT): the core loads with loadCore().
/** Zstandard decoding for the ROS readers: fpcore.wasm (the Rust core, a port of fzstd) when it is loaded,
 *  fzstd (vendor/fzstd) otherwise. Same output and the same errors (an Error with fzstd's message and
 *  `code`) either way. On damaged data that fzstd handles in a JavaScript-specific way, the core answers
 *  "fallback" and fzstd itself decodes the input. */
import { decompress as fzstd, Decompress } from '../../../vendor/fzstd/fzstd.js'
import { CoreError, type FpCore } from '../fpcore.ts'
import { loadCore } from '../wasm.ts'

/** The streaming core gave up on damaged data: decode the whole stream again with fzstd. */
export class ZstdFallback extends Error {
  constructor() {
    super('zstd: decode again with fzstd')
    this.name = 'ZstdFallback'
  }
}

/** fzstd's error, rebuilt from the core's `<code>\t<message>`; null for "fallback". */
function fzstdError(e: CoreError): Error | null {
  const tab = e.message.indexOf('\t')
  if (tab < 0) return null
  const err = new Error(e.message.slice(tab + 1)) as Error & { code?: number }
  err.code = Number(e.message.slice(0, tab))
  return err
}

/** fzstd's `decompress(data, size > 0 ? new Uint8Array(size) : undefined)`. */
export function zstdDecompress(data: Uint8Array, size = 0, cap = 1 << 30): Uint8Array {
  const c = loadCore()
  if (c && Number.isInteger(size) && size >= 0 && size < 2 ** 31) {
    try {
      return c.zstdDecompress(data, size, cap)
    } catch (e) {
      const err = e instanceof CoreError ? fzstdError(e) : null
      if (err) throw err
      // "fallback", or a WebAssembly failure (memory): fzstd
    }
  }
  return size > 0 ? fzstd(data, new Uint8Array(size)) : fzstd(data)
}

/** fzstd's streaming `Decompress` (`ondata` per output piece, `push(chunk, final)`), in the core when it
 *  is loaded. A push may throw ZstdFallback: then decode the stream from its start with fzstd's
 *  Decompress. Call `close()` when done (frees the core's decoder). */
export class ZstdStream {
  private readonly rs: FpCore | null
  private h = 0
  private readonly ts: Decompress | null

  constructor(private readonly ondata: (data: Uint8Array, final?: boolean) => void) {
    let rs = loadCore()
    if (rs) {
      try {
        this.h = rs.zstdStreamNew()
      } catch {
        rs = null
      }
    }
    this.rs = rs
    this.ts = rs ? null : new Decompress(ondata)
  }

  /** True when the Rust core decodes this stream. */
  get native(): boolean {
    return this.rs !== null
  }

  push(chunk: Uint8Array, final = false): void {
    if (this.ts) return this.ts.push(chunk, final)
    let inSink = false
    try {
      this.rs!.zstdStreamPush(this.h, chunk, final, (out) => {
        inSink = true
        this.ondata(out, false)
        inSink = false
      })
    } catch (e) {
      if (inSink) throw e // the ondata callback's own error
      throw (e instanceof CoreError && fzstdError(e)) || new ZstdFallback() // "fallback", or a WebAssembly failure
    }
  }

  close(): void {
    if (this.rs && this.h) {
      this.rs.zstdStreamFree(this.h)
      this.h = 0
    }
  }
}
