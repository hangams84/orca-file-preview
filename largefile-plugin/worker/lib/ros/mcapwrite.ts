/** A streaming MCAP writer: header, schemas and channels first, then chunks of messages (lz4, zstd or
 *  uncompressed), each followed by its message index records, then a summary section with the
 *  schemas, channels, statistics and chunk indexes, summary offsets and the footer. Readers (File
 *  Preview, Foxglove, the mcap CLI) find every message through the summary without scanning.
 *  https://mcap.dev/spec */
import { open, type FileHandle } from 'node:fs/promises'
import { crc32 } from 'node:zlib'
import { lz4CompressFrame } from './lz4.ts'
import { MCAP_MAGIC, OP } from './mcap.ts'
import { nodeZstdApi } from './model.ts'

export type ChunkCompression = 'lz4' | 'zstd' | 'none'

/** zstd when this Node has it (Node 22.15 / 23.8 and later), else lz4. */
export const bestCompression = (): ChunkCompression => (nodeZstdApi ? 'zstd' : 'lz4')

class Out {
  buf: Buffer
  n = 0
  constructor(size = 1 << 16) {
    this.buf = Buffer.allocUnsafe(size)
  }
  ensure(more: number): void {
    if (this.n + more <= this.buf.length) return
    let size = this.buf.length * 2
    while (size < this.n + more) size *= 2
    const b = Buffer.allocUnsafe(size)
    this.buf.copy(b, 0, 0, this.n)
    this.buf = b
  }
  u8(v: number): void {
    this.ensure(1)
    this.buf[this.n++] = v
  }
  u16(v: number): void {
    this.ensure(2)
    this.buf.writeUInt16LE(v, this.n)
    this.n += 2
  }
  u32(v: number): void {
    this.ensure(4)
    this.buf.writeUInt32LE(v >>> 0, this.n)
    this.n += 4
  }
  u64(v: number | bigint): void {
    this.ensure(8)
    this.buf.writeBigUInt64LE(BigInt(v), this.n)
    this.n += 8
  }
  bytes(b: Uint8Array): void {
    this.ensure(b.length)
    this.buf.set(b, this.n)
    this.n += b.length
  }
  str(s: string): void {
    const b = Buffer.from(s, 'utf8')
    this.u32(b.length)
    this.bytes(b)
  }
  map(m: Record<string, string>): void {
    const inner = new Out(256)
    for (const [k, v] of Object.entries(m)) {
      inner.str(k)
      inner.str(v)
    }
    this.u32(inner.n)
    this.bytes(inner.view())
  }
  /** A record: opcode, u64 length, then what `body` writes. */
  record(op: number, body: (o: Out) => void): void {
    this.u8(op)
    const at = this.n
    this.u64(0)
    body(this)
    this.buf.writeBigUInt64LE(BigInt(this.n - at - 8), at)
  }
  view(): Buffer {
    return this.buf.subarray(0, this.n)
  }
  reset(): void {
    this.n = 0
  }
}

export interface SchemaIn {
  name: string
  encoding: string
  data: Uint8Array
}

export interface ChannelIn {
  topic: string
  messageEncoding: string
  schemaId: number
  metadata: Record<string, string>
}

interface ChunkIndex {
  start: bigint
  end: bigint
  pos: number
  len: number
  idx: Map<number, number>
  idxLen: number
  compression: string
  csize: number
  usize: number
}

export class McapWriter {
  private pos = 0
  private schemas: (SchemaIn & { id: number })[] = []
  private channels: (ChannelIn & { id: number })[] = []
  private chunk = new Out(2 << 20)
  private chunkStart = -1n
  private chunkEnd = 0n
  private chunkIdx = new Map<number, number[]>()
  private chunkIdxTimes = new Map<number, bigint[]>()
  private chunkIndexes: ChunkIndex[] = []
  private counts = new Map<number, number>()
  private seq = new Map<number, number>()
  private started = false
  private messageStart = -1n
  private messageEnd = 0n
  messageCount = 0
  /** Uncompressed message bytes written (data only). */
  dataBytes = 0

  private constructor(
    private readonly fh: FileHandle,
    readonly opts: { profile: string; library: string; compression: ChunkCompression; chunkSize: number }
  ) {}

  static async create(path: string, opts: { profile: string; library?: string; compression?: ChunkCompression; chunkSize?: number }): Promise<McapWriter> {
    const fh = await open(path, 'w')
    return new McapWriter(fh, { profile: opts.profile, library: opts.library ?? 'File Preview Large File Extension', compression: opts.compression ?? 'lz4', chunkSize: opts.chunkSize ?? 1 << 20 })
  }

  /** Schema ids start at 1 (0 means "no schema"). */
  addSchema(s: SchemaIn): number {
    if (this.started) throw new Error('schemas are added before the first message')
    const id = this.schemas.length + 1
    this.schemas.push({ ...s, id })
    return id
  }

  addChannel(c: ChannelIn): number {
    if (this.started) throw new Error('channels are added before the first message')
    const id = this.channels.length + 1
    this.channels.push({ ...c, id })
    return id
  }

  /** Bytes in the file so far plus the open chunk (uncompressed): an upper bound of the size. */
  get size(): number {
    return this.pos + this.chunk.n
  }

  private async write(b: Uint8Array): Promise<void> {
    let off = 0
    while (off < b.length) {
      const { bytesWritten } = await this.fh.write(b, off, b.length - off, this.pos + off)
      off += bytesWritten
    }
    this.pos += b.length
  }

  private schemaRec(o: Out, s: SchemaIn & { id: number }): void {
    o.record(OP.schema, (r) => {
      r.u16(s.id)
      r.str(s.name)
      r.str(s.encoding)
      r.u32(s.data.length)
      r.bytes(s.data)
    })
  }

  private channelRec(o: Out, c: ChannelIn & { id: number }): void {
    o.record(OP.channel, (r) => {
      r.u16(c.id)
      r.u16(c.schemaId)
      r.str(c.topic)
      r.str(c.messageEncoding)
      r.map(c.metadata)
    })
  }

  private async begin(): Promise<void> {
    this.started = true
    const o = new Out()
    o.bytes(Uint8Array.from(MCAP_MAGIC))
    o.record(OP.header, (r) => {
      r.str(this.opts.profile)
      r.str(this.opts.library)
    })
    for (const s of this.schemas) this.schemaRec(o, s)
    for (const c of this.channels) this.channelRec(o, c)
    await this.write(o.view())
  }

  async add(channel: number, logTime: bigint, publishTime: bigint, data: Uint8Array): Promise<void> {
    if (!this.started) await this.begin()
    const c = this.chunk
    const off = c.n
    const s = this.seq.get(channel) ?? 0
    this.seq.set(channel, s + 1)
    c.record(OP.message, (r) => {
      r.u16(channel)
      r.u32(s)
      r.u64(logTime)
      r.u64(publishTime)
      r.bytes(data)
    })
    let offs = this.chunkIdx.get(channel)
    if (!offs) {
      this.chunkIdx.set(channel, (offs = []))
      this.chunkIdxTimes.set(channel, [])
    }
    offs.push(off)
    this.chunkIdxTimes.get(channel)!.push(logTime)
    if (this.chunkStart < 0n || logTime < this.chunkStart) this.chunkStart = logTime
    if (logTime > this.chunkEnd) this.chunkEnd = logTime
    if (this.messageStart < 0n || logTime < this.messageStart) this.messageStart = logTime
    if (logTime > this.messageEnd) this.messageEnd = logTime
    this.counts.set(channel, (this.counts.get(channel) ?? 0) + 1)
    this.messageCount++
    this.dataBytes += data.length
    if (c.n >= this.opts.chunkSize) await this.flush()
  }

  private async flush(): Promise<void> {
    if (!this.chunk.n) return
    const raw = this.chunk.view()
    let compression = this.opts.compression === 'none' ? '' : this.opts.compression
    let body: Uint8Array = raw
    if (compression === 'lz4') body = lz4CompressFrame(raw)
    else if (compression === 'zstd') body = nodeZstdApi!.zstdCompressSync!(raw)
    if (compression && body.length >= raw.length) {
      compression = ''
      body = raw
    }
    const o = new Out(body.length + 256)
    const pos = this.pos
    o.record(OP.chunk, (r) => {
      r.u64(this.chunkStart)
      r.u64(this.chunkEnd)
      r.u64(raw.length)
      r.u32(crc32(raw))
      r.str(compression)
      r.u64(body.length)
      r.bytes(body)
    })
    const len = o.n
    const idx = new Map<number, number>()
    for (const [ch, offs] of [...this.chunkIdx].sort((a, b) => a[0] - b[0])) {
      idx.set(ch, pos + o.n)
      const times = this.chunkIdxTimes.get(ch)!
      // entries sorted by time, as the spec asks
      const order = offs.map((_, i) => i).sort((a, b) => (times[a] < times[b] ? -1 : times[a] > times[b] ? 1 : a - b))
      o.record(OP.messageIndex, (r) => {
        r.u16(ch)
        r.u32(offs.length * 16)
        for (const i of order) {
          r.u64(times[i])
          r.u64(offs[i])
        }
      })
    }
    this.chunkIndexes.push({ start: this.chunkStart, end: this.chunkEnd, pos, len, idx, idxLen: o.n - len, compression, csize: body.length, usize: raw.length })
    await this.write(o.view())
    this.chunk.reset()
    if (this.chunk.buf.length > 8 << 20) this.chunk = new Out(2 << 20)
    this.chunkIdx.clear()
    this.chunkIdxTimes.clear()
    this.chunkStart = -1n
    this.chunkEnd = 0n
  }

  /** Writes the rest (last chunk, summary, footer) and closes the file; answers its size. */
  async finish(): Promise<number> {
    if (!this.started) await this.begin()
    await this.flush()
    const o = new Out()
    o.record(OP.dataEnd, (r) => r.u32(0))
    await this.write(o.view())
    o.reset()
    const summaryStart = this.pos
    const groups: { op: number; start: number; len: number }[] = []
    const group = (op: number, fn: () => void): void => {
      const start = summaryStart + o.n
      fn()
      if (summaryStart + o.n > start) groups.push({ op, start, len: summaryStart + o.n - start })
    }
    group(OP.schema, () => this.schemas.forEach((s) => this.schemaRec(o, s)))
    group(OP.channel, () => this.channels.forEach((c) => this.channelRec(o, c)))
    group(OP.statistics, () =>
      o.record(OP.statistics, (r) => {
        r.u64(this.messageCount)
        r.u16(this.schemas.length)
        r.u32(this.channels.length)
        r.u32(0)
        r.u32(0)
        r.u32(this.chunkIndexes.length)
        r.u64(this.messageStart < 0n ? 0n : this.messageStart)
        r.u64(this.messageEnd)
        const inner = new Out(256)
        for (const [ch, n] of [...this.counts].sort((a, b) => a[0] - b[0])) {
          inner.u16(ch)
          inner.u64(n)
        }
        r.u32(inner.n)
        r.bytes(inner.view())
      })
    )
    group(OP.chunkIndex, () => {
      for (const ci of this.chunkIndexes)
        o.record(OP.chunkIndex, (r) => {
          r.u64(ci.start)
          r.u64(ci.end)
          r.u64(ci.pos)
          r.u64(ci.len)
          const inner = new Out(64)
          for (const [ch, p] of ci.idx) {
            inner.u16(ch)
            inner.u64(p)
          }
          r.u32(inner.n)
          r.bytes(inner.view())
          r.u64(ci.idxLen)
          r.str(ci.compression)
          r.u64(ci.csize)
          r.u64(ci.usize)
        })
    })
    const offsetStart = summaryStart + o.n
    for (const g of groups)
      o.record(OP.summaryOffset, (r) => {
        r.u8(g.op)
        r.u64(g.start)
        r.u64(g.len)
      })
    o.record(OP.footer, (r) => {
      r.u64(summaryStart)
      r.u64(offsetStart)
      r.u32(0)
    })
    o.bytes(Uint8Array.from(MCAP_MAGIC))
    await this.write(o.view())
    await this.fh.close()
    return this.pos
  }

  /** Closes the file without finishing it (the caller removes it). */
  async abort(): Promise<void> {
    await this.fh.close().catch(() => {})
  }
}
