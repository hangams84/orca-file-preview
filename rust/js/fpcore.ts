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

  // ---- pixels (shared) ----
  /** Numeric side results of the last pixel kernel (counts, ranges, bounds). */
  pxAux(i: number): number {
    return this.num('fp_px_aux', i)
  }

  // ---- pixels: BCn textures ----
  /** Decodes a surface of BC blocks starting at `blocks[0]`. `format`: 1 bc1 … 7 bc5s, 8 bc6h, 9 bc6hs, 10 bc7.
   *  Answers RGBA bytes (BC6H: little-endian float32 RGBA) and the count of missing blocks. */
  bcSurface(format: number, blocks: Uint8Array, w: number, h: number): { bytes: Uint8Array; missing: number } {
    const bytes = this.run('fp_bc_surface', blocks, format, w, h)
    return { bytes, missing: this.pxAux(0) }
  }

  // ---- pixels: ROS view ----
  /** Raw sensor_msgs/Image → RGBA (encoding ids: see rust/fpcore/src/rosview.rs); lo/hi: scalar range. */
  rosImage(data: Uint8Array, enc: number, w: number, h: number, step: number, big: boolean): { px: Uint8Array; lo: number; hi: number } {
    const px = this.run('fp_ros_image', data, enc, w, h, step, big ? 1 : 0)
    return { px, lo: this.pxAux(0), hi: this.pxAux(1) }
  }
  /** Occupancy grid cells (int8 bytes) → RGBA. */
  rosOccupancy(cells: Uint8Array, n: number): Uint8Array {
    return this.run('fp_ros_occupancy', cells, n)
  }
  /** PointCloud2 → positions then colours (float32 × 3 × cap each); fields as [offset, datatype] (datatype 0: none). */
  rosCloud(data: Uint8Array, width: number, height: number, step: number, row: number, little: boolean, x: [number, number], y: [number, number], z: [number, number], rgbOff: number, inten: [number, number]): { bytes: Uint8Array; n: number; bounds: [number, number, number, number, number, number]; fallback: boolean } {
    const bytes = this.run('fp_ros_cloud', data, width, height, step, row, little ? 1 : 0, ...x, ...y, ...z, rgbOff, ...inten)
    const a = (i: number) => this.pxAux(i)
    return { bytes, n: a(0), bounds: [a(1), a(2), a(3), a(4), a(5), a(6)], fallback: a(7) !== 0 }
  }

  // ---- pixels: ROS overview (Large File) ----
  /** Box filter of raw image data; kind 1 u8, 2 u16, 3 i16, 4 f32. */
  rosDownscale(data: Uint8Array, w: number, h: number, step: number, f: number, ch: number, kind: number, little: boolean): Uint8Array {
    return this.run('fp_ros_downscale', data, w, h, step, f, ch, kind, little ? 1 : 0)
  }
  /** PNG scanlines (Sub filter) of raw image data, before zlib. */
  rosPngRows(data: Uint8Array, w: number, h: number, step: number, ch: number, depth: number, swap: boolean, big: boolean): Uint8Array {
    return this.run('fp_ros_png_rows', data, w, h, step, ch, depth, swap ? 1 : 0, big ? 1 : 0)
  }
  /** Every `k`-th point of a PointCloud2's data, packed. */
  rosSubsample(data: Uint8Array, width: number, height: number, rowStep: number, pointStep: number, k: number): Uint8Array {
    return this.run('fp_ros_subsample', data, width, height, rowStep, pointStep, k)
  }

  // ---- pixels: image downscaling (Large File) ----
  /** Runs `name` with several inputs (each passed as pointer, length; null: pointer 0, length `absent`). */
  private runMany(name: string, inputs: (Uint8Array | null)[], absent: number, ...args: number[]): Uint8Array {
    const ptrs = inputs.map((b) => (b ? this.put(b) : 0))
    try {
      this.status(name, ...inputs.flatMap((b, i) => [ptrs[i], b ? b.length : absent]), ...args)
      return this.result()
    } finally {
      inputs.forEach((b, i) => b && this.free(ptrs[i], b.length))
    }
  }
  /** One band of `k` filtered PNG scanlines through the box filter: the output row (RGBA) then the last
   *  unfiltered scanline. `prev`: the scanline before the band (null for the first). */
  pngBand(prev: Uint8Array | null, rows: Uint8Array, palette: Uint8Array | null, trns: Uint8Array | null, w: number, f: number, depth: number, colorType: number, k: number): Uint8Array {
    const ptrs = [prev, rows, palette, trns].map((b) => (b ? this.put(b) : 0))
    try {
      this.status('fp_png_band', ptrs[0], prev?.length ?? 0, ptrs[1], rows.length, ptrs[2], palette ? palette.length : -1, ptrs[3], trns ? trns.length : -1, w, f, depth, colorType, k)
      return this.result()
    } finally {
      ;[prev, rows, palette, trns].forEach((b, i) => b && this.free(ptrs[i], b.length))
    }
  }
  /** One band of `k` BMP rows (8, 24 or 32 bits) through the box filter: the output row (RGBA). */
  bmpBand(rows: Uint8Array, palette: Uint8Array, w: number, f: number, bits: number, stride: number, k: number): Uint8Array {
    return this.runMany('fp_bmp_band', [rows, palette], 0, w, f, bits, stride, k)
  }
  /** One band of `k` RGBA rows through the box filter: the output row. */
  rgbaBand(rows: Uint8Array, w: number, f: number, k: number): Uint8Array {
    return this.run('fp_rgba_band', rows, w, f, k)
  }
  /** `encodePng`'s Sub-filtered scanlines (RGB when every pixel is opaque). */
  pngSubRgba(data: Uint8Array, w: number, h: number): { raw: Uint8Array; opaque: boolean } {
    const raw = this.run('fp_png_sub_rgba', data, w, h)
    return { raw, opaque: this.pxAux(0) === 1 }
  }

  // ---- pixels: GIMP layer blending ----
  /** Blends a layer onto `band` (canvas rows from `yBand`, `w` wide) and answers the blended rows. */
  gimpBlend(band: Uint8Array, src: Uint8Array, mask: { data: Uint8Array; x: number; y: number; w: number; h: number } | null, yBand: number, w: number, h: number, sx: number, sy: number, sw: number, sh: number, opacity: number, mode: number, composite: number): Uint8Array {
    const pb = this.put(band)
    const ps = this.put(src)
    const pm = mask ? this.put(mask.data) : 0
    try {
      this.status('fp_gimp_blend', pb, band.length, ps, src.length, pm, mask ? mask.data.length : 0, yBand, w, h, sx, sy, sw, sh, opacity, mode, composite, mask ? 1 : 0, mask?.x ?? 0, mask?.y ?? 0, mask?.w ?? 0, mask?.h ?? 0)
      this.x.fp_result_clear()
      return new Uint8Array(this.x.memory.buffer, pb, band.length).slice()
    } finally {
      this.free(pb, band.length)
      this.free(ps, src.length)
      if (mask) this.free(pm, mask.data.length)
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
