/** What every ROS log reader of the worker (ROS 1 bag, MCAP, rosbag2 SQLite) answers, and the
 *  small pieces they share: positioned file reads, chunk decompression, type names.
 *
 *  Adapted from File Preview's readers (plugin/editor/renderers/ros/, same author, MIT) for Node:
 *  files are read with positioned `fs` reads, never whole, and a reader keeps only chunk-level
 *  facts and per-topic statistics in memory, so a bag of many GB needs a few MB. */
import { open, type FileHandle } from 'node:fs/promises'
import * as zlib from 'node:zlib'
import { bunzip2 } from './bzip2.ts'
import { lz4Frame } from './lz4.ts'
import { zstdDecompress as zstdCoreOrFzstd } from './zstd.ts'
import { CancelledError } from '../util.ts'

/** Ranged reads of one file. */
export interface ByteSource {
  readonly size: number
  read(offset: number, length: number): Promise<Uint8Array>
}

/** A file read by position (fs.read), never loaded whole. */
export class FileSource implements ByteSource {
  private constructor(
    private readonly fh: FileHandle,
    readonly size: number,
    readonly path: string
  ) {}
  static async open(path: string): Promise<FileSource> {
    const fh = await open(path, 'r')
    const st = await fh.stat()
    return new FileSource(fh, st.size, path)
  }
  async read(offset: number, length: number): Promise<Uint8Array> {
    const n = Math.max(0, Math.min(length, this.size - offset))
    const b = Buffer.allocUnsafe(n)
    let got = 0
    while (got < n) {
      const { bytesRead } = await this.fh.read(b, got, n - got, offset + got)
      if (!bytesRead) break
      got += bytesRead
    }
    return got === n ? b : b.subarray(0, got)
  }
  close(): Promise<void> {
    return this.fh.close()
  }
}

/** A source in memory (tests). */
export class MemorySource implements ByteSource {
  constructor(readonly bytes: Uint8Array) {}
  get size(): number {
    return this.bytes.length
  }
  async read(offset: number, length: number): Promise<Uint8Array> {
    return this.bytes.subarray(offset, Math.min(this.bytes.length, offset + length))
  }
}

/** Reads [offset, offset + length) and fails clearly when the file ends first. */
export async function readExact(src: ByteSource, offset: number, length: number): Promise<Uint8Array> {
  if (offset < 0 || length < 0 || offset + length > src.size) throw new RangeError(`truncated: ${offset}+${length} > ${src.size}`)
  const b = await src.read(offset, length)
  if (b.byteLength < length) throw new RangeError('truncated')
  return b
}

/** Largest decompressed chunk accepted (bombs, damaged size fields). */
export const MAX_CHUNK = 1 << 30

/** Node's own Zstandard (Node 22.15 / 23.8 and later; Orca's worker runs Node 24), else the Rust core
 *  (fpcore.wasm, a port of fzstd) or fzstd. */
const z = zlib as unknown as {
  zstdDecompressSync?: (b: Uint8Array, o?: { maxOutputLength?: number }) => Buffer
  zstdCompressSync?: (b: Uint8Array, o?: { params?: Record<number, number> }) => Buffer
  createZstdDecompress?: () => import('node:stream').Transform
}
export const nodeZstd = typeof z.zstdDecompressSync === 'function' && typeof z.zstdCompressSync === 'function'
/** Node's Zstandard functions when this Node has them. */
export const nodeZstdApi = nodeZstd ? z : null

export function zstdDecompress(data: Uint8Array, size = 0): Uint8Array {
  if (size > MAX_CHUNK) throw new RangeError(`zstd: ${size} bytes is too large`)
  if (z.zstdDecompressSync) return z.zstdDecompressSync(data, { maxOutputLength: MAX_CHUNK })
  return zstdCoreOrFzstd(data, size, MAX_CHUNK)
}

/** Decompresses a chunk or message. `kind`: '', 'none', 'bz2', 'lz4', 'zstd'. */
export function decompress(kind: string, data: Uint8Array, size: number): Uint8Array {
  switch (kind) {
    case '':
    case 'none':
      return data
    case 'bz2':
      return bunzip2(data, Math.min(MAX_CHUNK, size > 0 ? size + 16 : MAX_CHUNK))
    case 'lz4':
      return lz4Frame(data, size, MAX_CHUNK)
    case 'zstd':
      return zstdDecompress(data, size)
  }
  throw new Error(`unsupported compression: ${kind}`)
}

export const isZstd = (b: Uint8Array): boolean => b.length >= 4 && b[0] === 0x28 && b[1] === 0xb5 && b[2] === 0x2f && b[3] === 0xfd

/** Canonical type key: "pkg/msg/Name" → "pkg/Name". */
export const typeKey = (t: string): string => t.replace(/\/msg\//, '/')

/** Nanoseconds as a bigint from ROS 1 / ROS 2 seconds and nanoseconds. */
export const nsOf = (sec: number, nsec: number): bigint => BigInt(sec) * 1_000_000_000n + BigInt(nsec)

// ---------------------------------------------------------------------------------------------
// The reader contract

/** A topic as stored: its message encoding and the schema to write for it. */
export interface RosTopic {
  name: string
  /** Type name as stored (sensor_msgs/Image, sensor_msgs/msg/Image). */
  type: string
  /** MCAP message encoding: `ros1` or `cdr` (others are copied as they are). */
  encoding: string
  /** Schema encoding to write: ros1msg, ros2msg, ros2idl, or '' when the source has none. */
  schemaEncoding: string
  schemaData: Uint8Array
  /** MCAP channel metadata (md5sum, callerid, latching, offered_qos_profiles …). */
  metadata: Record<string, string>
}

/** Per-topic statistics; times in nanoseconds (as numbers: precise to about 0.3 µs). */
export interface TopicStats {
  count: number
  /** Message bytes (serialized data, without record framing); estimated from the index when the
   *  reader did not read the messages. */
  bytes: number
  start: number
  end: number
}

/** One message as a reader yields it. `data` may be a view into a reused buffer: copy to keep it. */
export interface RosMessage {
  topic: number
  logTime: bigint
  publishTime: bigint
  data: Uint8Array
}

/** Decides, from the index, whether a message is needed (before its bytes are read). */
export type Want = (topic: number, timeNs: number) => boolean

export type ReadProgress = (fraction: number, message?: string) => void

export interface RosReader {
  format: string
  /** 'ros1' or 'ros2'. */
  profile: 'ros1' | 'ros2'
  size: number
  compression: string
  /** True when the reader used the file's index; false when it scanned it. */
  indexed: boolean
  notes: string[]
  topics: RosTopic[]
  stats: TopicStats[]
  /** Messages for which `want` answers true, in file order (chunk by chunk). */
  messages(want: Want, progress?: ReadProgress, signal?: AbortSignal): AsyncGenerator<RosMessage>
  close(): Promise<void>
}

export class ReaderError extends Error {}

/** Throws the job's cancellation when its signal fired. */
export function checkAbort(signal?: AbortSignal): void {
  if (signal?.aborted) throw new CancelledError()
}

/** Per-message sizes inside a chunk from the sorted offsets of all messages in it. */
export function spans(offsets: number[], end: number): Map<number, number> {
  const sorted = [...offsets].sort((a, b) => a - b)
  const out = new Map<number, number>()
  for (let i = 0; i < sorted.length; i++) out.set(sorted[i], (i + 1 < sorted.length ? sorted[i + 1] : end) - sorted[i])
  return out
}

/** Statistics builder. */
export class StatsBuilder {
  readonly s: TopicStats[] = []
  add(topic: number, t: number, bytes: number): void {
    let x = this.s[topic]
    if (!x) x = this.s[topic] = { count: 0, bytes: 0, start: Infinity, end: -Infinity }
    x.count++
    x.bytes += bytes
    if (t < x.start) x.start = t
    if (t > x.end) x.end = t
  }
  finish(n: number): TopicStats[] {
    const out: TopicStats[] = []
    for (let i = 0; i < n; i++) out.push(this.s[i] ?? { count: 0, bytes: 0, start: 0, end: 0 })
    return out
  }
}
