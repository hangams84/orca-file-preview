/** MCAP (.mcap) for the worker. With a summary section the file is read through its chunk indexes
 *  and the message indexes after each chunk (times and offsets without decompressing anything);
 *  uncompressed chunks are then read message by message, compressed ones whole. Without a summary
 *  (a recorder that stopped early) the records are scanned from the start.
 *
 *  Record layout as in File Preview's reader (plugin/editor/renderers/ros/mcap.ts, same author, MIT). */
import { checkAbort, decompress, readExact, ReaderError, spans, StatsBuilder, type ByteSource, type ReadProgress, type RosMessage, type RosReader, type RosTopic, type Want } from './model.ts'

export const MCAP_MAGIC = [0x89, 0x4d, 0x43, 0x41, 0x50, 0x30, 0x0d, 0x0a]
export const OP = { header: 1, footer: 2, schema: 3, channel: 4, message: 5, chunk: 6, messageIndex: 7, chunkIndex: 8, attachment: 9, attachmentIndex: 10, statistics: 11, metadata: 12, metadataIndex: 13, summaryOffset: 14, dataEnd: 15 }
/** Framing of a message record: opcode, length, channel, sequence, log time, publish time. */
const MSG_OVERHEAD = 1 + 8 + 2 + 4 + 8 + 8

const utf8 = new TextDecoder()

/** Little-endian cursor over a record's content. */
export class Cur {
  pos = 0
  readonly dv: DataView
  constructor(readonly b: Uint8Array) {
    this.dv = new DataView(b.buffer, b.byteOffset, b.byteLength)
  }
  need(n: number): void {
    if (n < 0 || this.pos + n > this.b.length) throw new RangeError('record content cut short')
  }
  u16(): number {
    this.need(2)
    const v = this.dv.getUint16(this.pos, true)
    this.pos += 2
    return v
  }
  u32(): number {
    this.need(4)
    const v = this.dv.getUint32(this.pos, true)
    this.pos += 4
    return v
  }
  u64(): number {
    const lo = this.u32()
    return lo + this.u32() * 4294967296
  }
  big(): bigint {
    this.need(8)
    const v = this.dv.getBigUint64(this.pos, true)
    this.pos += 8
    return v
  }
  str(): string {
    const n = this.u32()
    this.need(n)
    const s = utf8.decode(this.b.subarray(this.pos, this.pos + n))
    this.pos += n
    return s
  }
  bytes(n: number): Uint8Array {
    this.need(n)
    const v = this.b.subarray(this.pos, this.pos + n)
    this.pos += n
    return v
  }
  map<K, V>(key: () => K, val: () => V): Map<K, V> {
    const len = this.u32()
    const end = this.pos + len
    this.need(len)
    const m = new Map<K, V>()
    while (this.pos < end) m.set(key(), val())
    return m
  }
}

/** Records in a buffer: [opcode, content, offset of the opcode]. */
export function* records(b: Uint8Array, from = 0): Generator<[number, Uint8Array, number]> {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength)
  let i = from
  while (i + 9 <= b.length) {
    const op = b[i]
    const len = dv.getUint32(i + 1, true) + dv.getUint32(i + 5, true) * 4294967296
    if (i + 9 + len > b.length) throw new RangeError('record past the end of its chunk')
    yield [op, b.subarray(i + 9, i + 9 + len), i]
    i += 9 + len
  }
}

interface Schema {
  id: number
  name: string
  encoding: string
  data: Uint8Array
}

interface Channel {
  id: number
  schemaId: number
  topic: string
  encoding: string
  metadata: Map<string, string>
}

export function parseSchema(c: Uint8Array): Schema {
  const r = new Cur(c)
  const id = r.u16()
  const name = r.str()
  const encoding = r.str()
  const data = r.bytes(r.u32())
  return { id, name, encoding, data }
}

export function parseChannel(c: Uint8Array): Channel {
  const r = new Cur(c)
  const id = r.u16()
  const schemaId = r.u16()
  const topic = r.str()
  const encoding = r.str()
  const metadata = r.map(
    () => r.str(),
    () => r.str()
  )
  return { id, schemaId, topic, encoding, metadata }
}

/** Parses a message record's content. */
function message(c: Uint8Array): { channel: number; logTime: bigint; publishTime: bigint; data: Uint8Array } {
  const r = new Cur(c)
  const channel = r.u16()
  r.u32()
  const logTime = r.big()
  const publishTime = r.big()
  return { channel, logTime, publishTime, data: c.subarray(r.pos) }
}

interface Block {
  /** Chunk records (compressed) in the file, or -1 for a run of messages outside chunks. */
  recordsPos: number
  recordsLen: number
  compression: string
  usize: number
  /** Message index records after the chunk (indexed files with one), else idxLen 0. */
  idxPos: number
  idxLen: number
  /** Messages outside chunks: positions of their records. */
  loose?: number[]
  start: number
  end: number
}

export async function openMcap(src: ByteSource, progress: ReadProgress = () => {}, signal?: AbortSignal): Promise<RosReader> {
  const size = src.size
  const head = await src.read(0, 8)
  if (head.length < 8 || MCAP_MAGIC.some((v, i) => head[i] !== v)) throw new ReaderError('This is not an MCAP file (no MCAP magic bytes).')
  const schemas = new Map<number, Schema>()
  const channels = new Map<number, Channel>()
  const blocks: Block[] = []
  const stats = new StatsBuilder()
  const notes: string[] = []
  let profile = ''
  let indexed = false
  /** Statistics per channel id, collected before the topics exist. */
  const perChannel = new Map<number, StatsBuilder>()
  const add = (ch: number, t: number, bytes: number): void => {
    let s = perChannel.get(ch)
    if (!s) perChannel.set(ch, (s = new StatsBuilder()))
    s.add(0, t, bytes)
  }

  const readHeader = async (): Promise<void> => {
    try {
      const h = await src.read(8, 9)
      if (h[0] !== OP.header) return
      const len = new DataView(h.buffer, h.byteOffset, 9).getUint32(1, true)
      profile = new Cur(await readExact(src, 17, Math.min(len, 65536))).str()
    } catch {
      // informative only
    }
  }

  // 1. The summary: schemas, channels, chunk indexes, statistics; then the message indexes.
  try {
    if (size < 8 + 9 + 20 + 8) throw new RangeError('no footer')
    const foot = await readExact(src, size - 37, 37)
    if (foot[0] !== OP.footer || MCAP_MAGIC.some((v, i) => foot[29 + i] !== v)) throw new RangeError('no footer')
    const summaryStart = new Cur(foot.subarray(9)).u64()
    if (!summaryStart || summaryStart >= size - 37) throw new RangeError('no summary')
    const summary = await readExact(src, summaryStart, size - 37 - summaryStart)
    let statsCount = -1
    for (const [op, c] of records(summary)) {
      if (op === OP.schema) {
        const s = parseSchema(c)
        schemas.set(s.id, { ...s, data: s.data.slice() })
      } else if (op === OP.channel) {
        const ch = parseChannel(c)
        channels.set(ch.id, ch)
      } else if (op === OP.chunkIndex) {
        const r = new Cur(c)
        const start = r.u64()
        const end = r.u64()
        const pos = r.u64()
        const len = r.u64()
        r.map(
          () => r.u16(),
          () => r.u64()
        )
        const idxLen = r.u64()
        const compression = r.str()
        const csize = r.u64()
        const usize = r.u64()
        const recordsPos = pos + 9 + 8 + 8 + 8 + 4 + 4 + Buffer.byteLength(compression) + 8
        blocks.push({ recordsPos, recordsLen: csize, compression, usize, idxPos: pos + len, idxLen, start, end })
      } else if (op === OP.statistics) statsCount = new Cur(c).u64()
    }
    if (!channels.size || (!blocks.length && statsCount !== 0)) throw new RangeError('summary without chunk indexes')
    blocks.sort((a, b) => a.recordsPos - b.recordsPos)
    let total = 0
    let last = 0
    for (let k = 0; k < blocks.length; k++) {
      checkAbort(signal)
      const b = blocks[k]
      if (b.idxLen > 0) {
        const entries = await indexEntries(src, b)
        const sz = spans(entries.map((e) => e.off), b.usize)
        for (const e of entries) add(e.channel, Number(e.time), Math.max(0, (sz.get(e.off) ?? MSG_OVERHEAD) - MSG_OVERHEAD))
        total += entries.length
      } else {
        for (const [op, content] of records(decompress(b.compression, await readExact(src, b.recordsPos, b.recordsLen), b.usize))) {
          if (op !== OP.message) continue
          const m = message(content)
          add(m.channel, Number(m.logTime), m.data.length)
          total++
        }
      }
      if (Date.now() - last > 200) {
        last = Date.now()
        progress(k / blocks.length, 'reading the MCAP index')
      }
    }
    if (statsCount >= 0 && total < statsCount) throw new RangeError('messages outside chunks')
    indexed = true
    await readHeader()
  } catch (e) {
    if ((e as { code?: string }).code === 'cancelled') throw e
    blocks.length = 0
    perChannel.clear()
  }

  // 2. Linear scan.
  if (!indexed) {
    notes.push('No usable summary (index) section: the file was scanned from the start.')
    let pos = 8
    let last = 0
    let loose: Block | null = null
    for (;;) {
      checkAbort(signal)
      if (pos + 9 > size) break
      const h = await src.read(pos, 9)
      const hv = new DataView(h.buffer, h.byteOffset, 9)
      const op = h[0]
      const len = hv.getUint32(1, true) + hv.getUint32(5, true) * 4294967296
      if (op === OP.footer || op === OP.dataEnd) break
      if (pos + 9 + len > size || op === 0) {
        notes.push(`The file is cut short or damaged at byte ${pos}: what comes before is used.`)
        break
      }
      const skip = op === OP.attachment || op === OP.metadata || op === OP.messageIndex
      const content = skip ? null : await readExact(src, pos + 9, len)
      try {
        if (op === OP.header && content) profile = new Cur(content).str()
        else if (op === OP.schema && content) {
          const s = parseSchema(content)
          schemas.set(s.id, { ...s, data: s.data.slice() })
        } else if (op === OP.channel && content) {
          const ch = parseChannel(content)
          channels.set(ch.id, ch)
        } else if (op === OP.message && content) {
          const m = message(content)
          if (!loose) blocks.push((loose = { recordsPos: -1, recordsLen: 0, compression: '', usize: 0, idxPos: 0, idxLen: 0, loose: [], start: 0, end: 0 }))
          loose.loose!.push(pos)
          add(m.channel, Number(m.logTime), m.data.length)
        } else if (op === OP.chunk && content) {
          loose = null
          const r = new Cur(content)
          const start = r.u64()
          const end = r.u64()
          const usize = r.u64()
          r.u32()
          const compression = r.str()
          const recordsLen = r.u64()
          const b: Block = { recordsPos: pos + 9 + r.pos, recordsLen, compression, usize, idxPos: 0, idxLen: 0, start, end }
          for (const [op2, c2] of records(decompress(compression, content.subarray(r.pos, r.pos + recordsLen), usize))) {
            if (op2 === OP.schema) {
              const s = parseSchema(c2)
              schemas.set(s.id, { ...s, data: s.data.slice() })
            } else if (op2 === OP.channel) {
              const ch = parseChannel(c2)
              channels.set(ch.id, ch)
            } else if (op2 === OP.message) {
              const m = message(c2)
              add(m.channel, Number(m.logTime), m.data.length)
            }
          }
          blocks.push(b)
        }
      } catch (e) {
        notes.push(`A record could not be read and was skipped: ${(e as Error).message}`)
      }
      pos += 9 + len
      if (Date.now() - last > 200) {
        last = Date.now()
        progress(pos / size, 'scanning the MCAP file')
      }
    }
  }

  // 3. Topics, one per channel.
  const topics: RosTopic[] = []
  const topicOf = new Map<number, number>()
  for (const ch of [...channels.values()].sort((a, b) => a.id - b.id)) {
    const s = schemas.get(ch.schemaId)
    topicOf.set(ch.id, topics.length)
    const st = perChannel.get(ch.id)?.finish(1)[0]
    if (st) stats.s[topics.length] = st
    topics.push({ name: ch.topic, type: s?.name ?? '', encoding: ch.encoding, schemaEncoding: s?.encoding ?? '', schemaData: s?.data ?? new Uint8Array(0), metadata: Object.fromEntries(ch.metadata) })
  }
  if (!topics.length) throw new ReaderError('No readable channels in this MCAP file.')
  const ros1 = profile === 'ros1' || (!profile && topics.every((t) => t.encoding === 'ros1'))

  async function* messages(want: Want, prog: ReadProgress = () => {}, sig?: AbortSignal): AsyncGenerator<RosMessage> {
    let last = 0
    for (let k = 0; k < blocks.length; k++) {
      checkAbort(sig)
      const b = blocks[k]
      if (Date.now() - last > 200) {
        last = Date.now()
        prog(k / blocks.length)
      }
      if (b.loose) {
        for (const pos of b.loose) {
          const h = await readExact(src, pos, 9)
          const len = new DataView(h.buffer, h.byteOffset, 9).getUint32(1, true)
          const m = message(await readExact(src, pos + 9, len))
          const t = topicOf.get(m.channel)
          if (t !== undefined && want(t, Number(m.logTime))) yield { topic: t, logTime: m.logTime, publishTime: m.publishTime, data: m.data }
        }
        continue
      }
      if (b.idxLen > 0) {
        const entries = await indexEntries(src, b)
        const wanted = entries.filter((e) => {
          const t = topicOf.get(e.channel)
          return t !== undefined && want(t, Number(e.time))
        })
        if (!wanted.length) continue
        wanted.sort((x, y) => x.off - y.off)
        if (b.compression === '' || b.compression === 'none') {
          const sz = spans(entries.map((e) => e.off), b.usize)
          const end = (e: { off: number }): number => e.off + (sz.get(e.off) ?? 0)
          let i = 0
          while (i < wanted.length) {
            let j = i
            while (j + 1 < wanted.length && wanted[j + 1].off - end(wanted[j]) < 128 * 1024 && end(wanted[j + 1]) - wanted[i].off < 16 << 20) j++
            const from = wanted[i].off
            const buf = await readExact(src, b.recordsPos + from, Math.min(b.recordsLen, end(wanted[j])) - from)
            for (let m = i; m <= j; m++) {
              const it = records(buf, wanted[m].off - from).next()
              if (it.done || it.value[0] !== OP.message) throw new RangeError('no message at an indexed offset')
              const msg = message(it.value[1])
              yield { topic: topicOf.get(msg.channel)!, logTime: msg.logTime, publishTime: msg.publishTime, data: msg.data }
            }
            i = j + 1
          }
        } else {
          const all = decompress(b.compression, await readExact(src, b.recordsPos, b.recordsLen), b.usize)
          for (const e of wanted) {
            const it = records(all, e.off).next()
            if (it.done || it.value[0] !== OP.message) throw new RangeError('no message at an indexed offset')
            const msg = message(it.value[1])
            yield { topic: topicOf.get(msg.channel)!, logTime: msg.logTime, publishTime: msg.publishTime, data: msg.data }
          }
        }
        continue
      }
      const all = decompress(b.compression, await readExact(src, b.recordsPos, b.recordsLen), b.usize)
      for (const [op, content] of records(all)) {
        if (op !== OP.message) continue
        const m = message(content)
        const t = topicOf.get(m.channel)
        if (t !== undefined && want(t, Number(m.logTime))) yield { topic: t, logTime: m.logTime, publishTime: m.publishTime, data: m.data }
      }
    }
    prog(1)
  }

  const comps = [...new Set(blocks.filter((b) => !b.loose).map((b) => b.compression || 'none'))]
  return {
    format: 'MCAP',
    profile: ros1 ? 'ros1' : 'ros2',
    size,
    compression: comps.join(', ') || 'none',
    indexed,
    notes,
    topics,
    stats: stats.finish(topics.length),
    messages,
    close: async () => {}
  }
}

/** The message index records after a chunk. */
async function indexEntries(src: ByteSource, b: Block): Promise<{ channel: number; time: bigint; off: number }[]> {
  const out: { channel: number; time: bigint; off: number }[] = []
  for (const [op, content] of records(await readExact(src, b.idxPos, b.idxLen))) {
    if (op !== OP.messageIndex) continue
    const r = new Cur(content)
    const channel = r.u16()
    const n = r.u32() / 16
    for (let m = 0; m < n; m++) {
      const time = r.big()
      out.push({ channel, time, off: r.u64() })
    }
  }
  return out
}
