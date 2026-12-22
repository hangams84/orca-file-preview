/** Binding for fpcore.wasm, File Preview's Rust compute core (source: rust/fpcore). The same file is copied
 *  into both plugins by `node tools/build-rust.mjs`; edit rust/js/fpcore.ts, never the copies.
 *
 *  The core is optional: every kernel has a TypeScript implementation, used when WebAssembly is
 *  unavailable, the core failed to load, or it was turned off (`globalThis.__fpNoWasm = true`). */

export interface CoreExports {
  memory: WebAssembly.Memory
  fp_abi_version(): number
  fp_alloc(len: number): number
  fp_free(ptr: number, len: number): void
  fp_result_ptr(): number
  fp_result_len(): number
  fp_result_clear(): void
  fp_error_ptr(): number
  fp_error_len(): number
  [kernel: string]: unknown
}

export const ABI_VERSION = 1

/** A kernel's own failure (bad or truncated data, output cap): the message matches the TypeScript code's. */
export class CoreError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'CoreError'
  }
}

type Kernel = (...args: number[]) => number

export class FpCore {
  private readonly x: CoreExports
  private readonly dec = new TextDecoder()

  constructor(instance: WebAssembly.Instance) {
    this.x = instance.exports as unknown as CoreExports
    const v = this.x.fp_abi_version()
    if (v !== ABI_VERSION) throw new Error(`fpcore: ABI ${v}, expected ${ABI_VERSION}`)
  }

  /** True when the core exports `name` (a newer binding may run against an older core file). */
  has(name: string): boolean {
    return typeof this.x[name] === 'function'
  }

  /** Copies `bytes` into core memory; answers the pointer (free with `free`). */
  put(bytes: Uint8Array): number {
    const p = this.x.fp_alloc(bytes.length)
    new Uint8Array(this.x.memory.buffer, p, bytes.length).set(bytes)
    return p
  }

  free(ptr: number, len: number): void {
    this.x.fp_free(ptr, len)
  }

  /** The last kernel's result, copied out of core memory. */
  result(): Uint8Array {
    const p = this.x.fp_result_ptr() >>> 0
    const n = this.x.fp_result_len() >>> 0
    const out = new Uint8Array(this.x.memory.buffer, p, n).slice()
    this.x.fp_result_clear()
    return out
  }

  private error(): CoreError {
    const p = this.x.fp_error_ptr() >>> 0
    const n = this.x.fp_error_len() >>> 0
    return new CoreError(this.dec.decode(new Uint8Array(this.x.memory.buffer, p, n)))
  }

  /** Raw kernel call: numbers in, status out; throws the kernel's error. */
  status(name: string, ...args: number[]): void {
    const code = (this.x[name] as Kernel)(...args)
    if (code !== 0) throw this.error()
  }

  /** Raw numeric call (no status). */
  num(name: string, ...args: number[]): number {
    return (this.x[name] as Kernel)(...args)
  }

  /** Runs kernel `name` on `input` (+ numeric arguments) and answers its result bytes. */
  run(name: string, input: Uint8Array, ...args: number[]): Uint8Array {
    const p = this.put(input)
    try {
      this.status(name, p, input.length, ...args)
      return this.result()
    } finally {
      this.free(p, input.length)
    }
  }

  // ---- LZ4 ----
  lz4Block(src: Uint8Array, size: number, cap: number): Uint8Array {
    return this.run('fp_lz4_block', src, size, cap)
  }
  lz4Frame(src: Uint8Array, size: number, cap: number): Uint8Array {
    return this.run('fp_lz4_frame', src, size, cap)
  }
  lz4CompressBlock(src: Uint8Array): Uint8Array {
    return this.run('fp_lz4_compress_block', src)
  }
  lz4CompressFrame(src: Uint8Array): Uint8Array {
    return this.run('fp_lz4_compress_frame', src)
  }
  xxh32(src: Uint8Array, seed = 0): number {
    const p = this.put(src)
    try {
      return this.num('fp_xxh32', p, src.length, seed) >>> 0
    } finally {
      this.free(p, src.length)
    }
  }

  // ---- bzip2 ----
  /** bunzip2 (gimp/bzip2.ts, ros/bzip2.ts). A CoreError's message is `code\nmessage` (DecodeError) or
   *  `too-large\n<cap>` (TooLargeError). */
  bunzip2(src: Uint8Array, cap: number): Uint8Array {
    return this.run('fp_bzip2_decode', src, Math.max(0, Math.min(cap, 0xffffffff)))
  }

  // ---- xz / lzma ----
  /** .xz → bytes; a failure's message is `code<TAB>text` (gimp/sink.ts DecodeError codes). */
  xzDecode(src: Uint8Array, cap: number): Uint8Array {
    return this.run('fp_xz_decode', src, cap)
  }
  /** Raw LZMA (7z): `props0` the first of `propsLen` property bytes. */
  lzmaDecode(src: Uint8Array, props0: number, propsLen: number, outSize: number): Uint8Array {
    return this.run('fp_lzma_decode', src, props0, propsLen, outSize)
  }
  lzma2Decode(src: Uint8Array, outSize: number): Uint8Array {
    return this.run('fp_lzma2_decode', src, outSize)
  }
  // ---- zstd ----
  /** fzstd's `decompress(src, size > 0 ? new Uint8Array(size) : undefined)`. A CoreError's message is
   *  `<fzstd code>\t<fzstd message>`, or `fallback`: rerun fzstd itself (damaged data it treats in a
   *  JavaScript-specific way). Output over `cap` bytes also answers `fallback`. */
  zstdDecompress(src: Uint8Array, size: number, cap: number): Uint8Array {
    return this.run('fp_zstd_decompress', src, size, cap)
  }
  /** A streaming decoder (fzstd's Decompress); free it with zstdStreamFree. */
  zstdStreamNew(): number {
    return this.num('fp_zstd_stream_new')
  }
  /** Pushes a chunk: `emit` gets the output first, then a failure throws (as zstdDecompress). */
  zstdStreamPush(h: number, chunk: Uint8Array, final: boolean, emit: (out: Uint8Array) => void): void {
    const p = this.put(chunk)
    try {
      this.status('fp_zstd_stream_push', h, p, chunk.length, final ? 1 : 0)
    } finally {
      this.free(p, chunk.length)
    }
    const out = this.result()
    if (out.length) emit(out)
    this.status('fp_zstd_stream_check', h)
  }
  zstdStreamFree(h: number): void {
    this.num('fp_zstd_stream_free', h)
  }
}

let current: FpCore | null = null
let failure: string | null = null

const disabled = (): boolean => (globalThis as { __fpNoWasm?: boolean }).__fpNoWasm === true

/** The loaded core, or null (not loaded yet, failed, or turned off): callers then use TypeScript. */
export function core(): FpCore | null {
  return disabled() ? null : current
}

/** Why the core is not in use (for the info panels), or null when it is. */
export function coreStatus(): string | null {
  if (disabled()) return 'off'
  return current ? null : (failure ?? 'not loaded')
}

/** Instantiates the core from its compiled module or bytes; answers null (and remembers why) on failure. */
export async function instantiateCore(source: WebAssembly.Module | BufferSource): Promise<FpCore | null> {
  try {
    const instance = source instanceof WebAssembly.Module ? await WebAssembly.instantiate(source, {}) : (await WebAssembly.instantiate(source, {})).instance
    current = new FpCore(instance)
    failure = null
  } catch (e) {
    current = null
    failure = e instanceof Error ? e.message : String(e)
  }
  return current
}

/** Synchronous variant (Node workers, tests): small modules only in browsers. */
export function instantiateCoreSync(bytes: BufferSource): FpCore | null {
  try {
    current = new FpCore(new WebAssembly.Instance(new WebAssembly.Module(bytes), {}))
    failure = null
  } catch (e) {
    current = null
    failure = e instanceof Error ? e.message : String(e)
  }
  return current
}
