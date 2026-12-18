/** The common description every ROS log reader (ROS1 bag, MCAP, rosbag2 SQLite) produces and the viewer
 *  consumes: topics with per-message times and locators, and a ranged `read` of one message's bytes.
 *
 *  Rules for readers: never load the whole file (read by range through ByteSource), index lazily,
 *  decompress only chunks that are needed, refuse damaged input with PreviewError (bilingual hint). */
import { decompress as zstdDecompress } from '../../../vendor/zstd.js'
import type { ByteSource } from '../aimodel/ir.ts'
import { bunzip2 } from '../gimp/bzip2.ts'
import { lz4Frame } from './lz4.ts'
import type { MsgRegistry } from './msgdef.ts'

export type { ByteSource }

export type Tr = (ko: string, en: string) => string

/** Message bytes encodings the decoder understands. */
export type Encoding = 'ros1' | 'cdr' | 'json' | 'protobuf' | string

export interface Topic {
  /** Index in Bag.topics. */
  id: number
  name: string
  /** Type name as stored (sensor_msgs/Image, sensor_msgs/msg/Image, foxglove.RawImage …). */
  type: string
  /** pkg/Name (the "/msg/" dropped), used to match panels and definitions. */
  key: string
  encoding: Encoding
  /** Where the definition came from: the file, the built-in set, or nowhere (shown as hex). */
  defSource: 'file' | 'builtin' | 'none'
  /** Schema encoding (ros1msg, ros2msg, ros2idl, jsonschema, protobuf …), for the overview. */
  schemaEncoding: string
  /** Message definition registry for this topic's type, when decodable. */
  registry?: MsgRegistry
  /** Protobuf descriptors, for protobuf channels. */
  protoSchema?: Uint8Array
  /** Message times (seconds since the Unix epoch, or bag clock) in ascending order. */
  times: Float64Array
  /** Two numbers locating each message (meaning per reader), same order as `times`. */
  locA: Float64Array
  locB: Float64Array
  count: number
  /** Extra facts (md5, QoS, latching, caller id) for the overview. */
  extra: [string, string][]
}

export interface Note {
  ko: string
  en: string
}

export interface Bag {
  format: string
  size: number
  topics: Topic[]
  /** First and last message time (seconds). */
  start: number
  end: number
  messageCount: number
  /** e.g. "lz4, bz2" or "zstd (messages)" or "none". */
  compression: string
  /** More file facts for the overview: [label ko, label en, value]. */
  info: [string, string, string][]
  notes: Note[]
  /** The raw (decompressed) bytes of message `index` of `topic`. */
  read(topic: Topic, index: number): Promise<Uint8Array>
}

/** Growable arrays used while indexing one topic. */
export class TopicBuilder {
  times = new Float64Array(64)
  a = new Float64Array(64)
  b = new Float64Array(64)
  n = 0
  push(t: number, a: number, b: number): void {
    if (this.n === this.times.length) {
      const grow = (x: Float64Array) => {
        const y = new Float64Array(x.length * 2)
        y.set(x)
        return y
      }
      this.times = grow(this.times)
      this.a = grow(this.a)
      this.b = grow(this.b)
    }
    this.times[this.n] = t
    this.a[this.n] = a
    this.b[this.n] = b
    this.n++
  }
  /** Sorted (stable by time) arrays trimmed to size. */
  finish(): { times: Float64Array; locA: Float64Array; locB: Float64Array } {
    const n = this.n
    let sorted = true
    for (let i = 1; i < n; i++)
      if (this.times[i] < this.times[i - 1]) {
        sorted = false
        break
      }
    if (sorted) return { times: this.times.slice(0, n), locA: this.a.slice(0, n), locB: this.b.slice(0, n) }
    const order = new Uint32Array(n)
    for (let i = 0; i < n; i++) order[i] = i
    const t = this.times
    order.sort((x, y) => t[x] - t[y] || x - y)
    const times = new Float64Array(n)
    const locA = new Float64Array(n)
    const locB = new Float64Array(n)
    for (let i = 0; i < n; i++) {
      times[i] = t[order[i]]
      locA[i] = this.a[order[i]]
      locB[i] = this.b[order[i]]
    }
    return { times, locA, locB }
  }
}

/** Index of the last element <= t, or -1. */
export function lastAtOrBefore(times: Float64Array, t: number, n = times.length): number {
  let lo = 0
  let hi = n
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (times[mid] <= t) lo = mid + 1
    else hi = mid
  }
  return lo - 1
}

/** Index of the first element > t, or n. */
export function firstAfter(times: Float64Array, t: number, n = times.length): number {
  return lastAtOrBefore(times, t, n) + 1
}

/** Decompressed bytes are kept per chunk in a small LRU cache (by total size). */
export class ChunkCache {
  private map = new Map<number, Uint8Array>()
  private bytes = 0
  constructor(private readonly limit = 96 * 1024 * 1024) {}
  get(key: number): Uint8Array | undefined {
    const v = this.map.get(key)
    if (v) {
      this.map.delete(key)
      this.map.set(key, v)
    }
    return v
  }
  set(key: number, v: Uint8Array): void {
    this.map.set(key, v)
    this.bytes += v.byteLength
    while (this.bytes > this.limit && this.map.size > 1) {
      const [k, old] = this.map.entries().next().value as [number, Uint8Array]
      this.map.delete(k)
      this.bytes -= old.byteLength
    }
  }
}

/** Largest decompressed chunk accepted (bombs, damaged size fields). */
export const MAX_CHUNK = 1 << 30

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
    case 'zstd': {
      if (size > MAX_CHUNK) throw new Error(`zstd: ${size} bytes is too large`)
      return size > 0 ? zstdDecompress(data, new Uint8Array(size)) : zstdDecompress(data)
    }
  }
  throw new Error(`unsupported compression: ${kind}`)
}

export const isZstd = (b: Uint8Array) => b.length >= 4 && b[0] === 0x28 && b[1] === 0xb5 && b[2] === 0x2f && b[3] === 0xfd

/** Reads [offset, offset + length) and fails with a clear message when the file ends first. */
export async function readExact(src: ByteSource, offset: number, length: number): Promise<Uint8Array> {
  if (offset < 0 || length < 0 || offset + length > src.size) throw new RangeError(`truncated: ${offset}+${length} > ${src.size}`)
  const b = await src.read(offset, length)
  if (b.byteLength < length) throw new RangeError('truncated')
  return b
}

/** Yields to the event loop (keeps the page responsive while indexing). */
export const breathe = () => new Promise<void>((r) => setTimeout(r, 0))

/** Canonical type key: "pkg/msg/Name" → "pkg/Name". */
export const typeKey = (t: string) => t.replace(/\/msg\//, '/')

/** Progress callback: fraction 0…1 and a short label. */
export type Progress = (fraction: number, what?: string) => void
