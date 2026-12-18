/** ROS 1 bag v2.0 (.bag) for the worker. An indexed bag is read through its index section
 *  (connections, chunk infos) and the index data records after each chunk: message times and
 *  offsets without decompressing anything. Uncompressed chunks are then read message by message
 *  (only the messages wanted); bz2 / lz4 chunks are decompressed whole. A bag without an index (a
 *  recorder that stopped early) is scanned record by record.
 *
 *  Record layout as in File Preview's reader (plugin/editor/renderers/ros/bag1.ts, same author, MIT). */
import { checkAbort, decompress, nsOf, readExact, ReaderError, spans, StatsBuilder, type ByteSource, type ReadProgress, type RosMessage, type RosReader, type RosTopic, type Want } from './model.ts'

const MAGIC = '#ROSBAG V2.0\n'
const OP_MSG = 2
const OP_BAG = 3
const OP_INDEX = 4
const OP_CHUNK = 5
const OP_CHUNK_INFO = 6
const OP_CONN = 7
/** Framing of a message record inside a chunk: header length, op/conn/time fields, data length. */
const MSG_OVERHEAD = 4 + (4 + 4) + (4 + 9) + (4 + 13) + 4

const latin1 = new TextDecoder('latin1')
const utf8 = new TextDecoder()

type Fields = Map<string, Uint8Array>

export function parseFields(b: Uint8Array): Fields {
  const out: Fields = new Map()
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength)
  let i = 0
  while (i + 4 <= b.length) {
    const len = dv.getUint32(i, true)
    i += 4
    if (len > b.length - i) throw new RangeError('header field past its end')
    const f = b.subarray(i, i + len)
    i += len
    const eq = f.indexOf(0x3d)
    if (eq < 0) continue
    out.set(latin1.decode(f.subarray(0, eq)), f.subarray(eq + 1))
  }
  return out
}

const u32 = (f: Uint8Array | undefined): number => (f && f.length >= 4 ? f[0] | (f[1] << 8) | (f[2] << 16) | (f[3] << 24) : 0) >>> 0
const u64 = (f: Uint8Array | undefined): number => (f && f.length >= 8 ? u32(f) + u32(f.subarray(4)) * 4294967296 : 0)
const str = (f: Uint8Array | undefined): string => (f ? utf8.decode(f) : '')
const timeOf = (f: Uint8Array | undefined): bigint => (f && f.length >= 8 ? nsOf(u32(f), u32(f.subarray(4))) : 0n)

/** Small reads through a read-ahead window. */
class ReadAhead {
  private pos = -1
  private buf: Uint8Array = new Uint8Array(0)
  constructor(
    private readonly src: ByteSource,
    private readonly ahead = 8192
  ) {}
  async get(pos: number, len: number): Promise<Uint8Array> {
    if (pos >= this.pos && pos + len <= this.pos + this.buf.length) return this.buf.subarray(pos - this.pos, pos - this.pos + len)
    if (pos + len > this.src.size) throw new RangeError('truncated')
    this.buf = await this.src.read(pos, Math.min(this.src.size - pos, Math.max(len, this.ahead)))
    this.pos = pos
    if (this.buf.length < len) throw new RangeError('truncated')
    return this.buf.subarray(0, len)
  }
}

interface Rec {
  pos: number
  header: Fields
  op: number
  dataPos: number
  dataLen: number
  end: number
}

async function record(ra: ReadAhead, pos: number, size: number): Promise<Rec> {
  const h = await ra.get(pos, 4)
  const hl = new DataView(h.buffer, h.byteOffset, 4).getUint32(0, true)
  if (hl > 1 << 24 || pos + 4 + hl + 4 > size) throw new RangeError(`record header at ${pos} runs past the end`)
  const header = parseFields((await ra.get(pos + 4, hl)).slice())
  const d = await ra.get(pos + 4 + hl, 4)
  const dl = new DataView(d.buffer, d.byteOffset, 4).getUint32(0, true)
  const dataPos = pos + 8 + hl
  return { pos, header, op: header.get('op')?.[0] ?? -1, dataPos, dataLen: dl, end: dataPos + dl }
}

/** Records inside a decompressed chunk. */
function* records(b: Uint8Array, from = 0): Generator<{ header: Fields; op: number; off: number; data: Uint8Array }> {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength)
  let i = from
  while (i + 8 <= b.length) {
    const hl = dv.getUint32(i, true)
    if (i + 4 + hl + 4 > b.length) throw new RangeError('chunk record header past the end')
    const header = parseFields(b.subarray(i + 4, i + 4 + hl))
    const dl = dv.getUint32(i + 4 + hl, true)
    const d0 = i + 8 + hl
    if (d0 + dl > b.length) throw new RangeError('chunk record data past the end')
    yield { header, op: header.get('op')?.[0] ?? -1, off: i, data: b.subarray(d0, d0 + dl) }
    i = d0 + dl
  }
}

/** One message record at `off` of a buffer: its header and data. */
function recordAt(b: Uint8Array, off: number): { header: Fields; data: Uint8Array } {
  const it = records(b, off).next()
  if (it.done) throw new RangeError('no record at this offset')
  return it.value
}

interface Conn {
  id: number
  topic: string
  type: string
  md5: string
  def: string
  callerid: string
  latching: string
}

interface Chunk {
  pos: number
  dataPos: number
  dataLen: number
  compression: string
  size: number
  /** Index data records after the chunk (indexed bags). */
  indexEnd: number
  conns: number
}

function connOf(header: Fields, data: Uint8Array): Conn {
  const f = parseFields(data)
  return {
    id: u32(header.get('conn')),
    topic: str(header.get('topic') ?? f.get('topic')),
    type: str(f.get('type')),
    md5: str(f.get('md5sum')),
    def: str(f.get('message_definition')),
    callerid: str(f.get('callerid')),
    latching: str(f.get('latching'))
  }
}

export async function openBag1(src: ByteSource, progress: ReadProgress = () => {}, signal?: AbortSignal): Promise<RosReader> {
  const head = await src.read(0, 13)
  const magic = latin1.decode(head)
  if (magic.startsWith('#ROSBAG V1.')) throw new ReaderError('ROS bag format 1.x is not supported: convert it to 2.0 with `rosbag fix`.')
  if (magic !== MAGIC) throw new ReaderError('This is not a ROS 1 bag (no "#ROSBAG V2.0" header).')
  const size = src.size
  const ra = new ReadAhead(src)
  let bagRec: Rec
  try {
    bagRec = await record(ra, 13, size)
  } catch {
    throw new ReaderError('The bag header record is cut short or damaged.')
  }
  if (bagRec.op !== OP_BAG) throw new ReaderError('The first record is not the bag header.')
  const indexPos = u64(bagRec.header.get('index_pos'))
  const chunkCount = u32(bagRec.header.get('chunk_count'))
  const conns = new Map<number, Conn>()
  const chunks: Chunk[] = []
  const notes: string[] = []
  const stats = new StatsBuilder()
  /** Connection id → topic index (set once the connections are known). */
  const topicOf = new Map<number, number>()
  const topics: RosTopic[] = []
  const topicIndex = (c: Conn): number => {
    let t = topicOf.get(c.id)
    if (t !== undefined) return t
    const k = topics.findIndex((x) => x.name === c.topic && x.type === c.type)
    if (k >= 0) t = k
    else {
      t = topics.length
      const metadata: Record<string, string> = { md5sum: c.md5 }
      if (c.callerid) metadata.callerid = c.callerid
      if (c.latching) metadata.latching = c.latching
      topics.push({ name: c.topic, type: c.type, encoding: 'ros1', schemaEncoding: 'ros1msg', schemaData: new TextEncoder().encode(c.def), metadata })
    }
    topicOf.set(c.id, t)
    return t
  }
  let indexed = false

  // 1. The index: connections and chunk infos at index_pos, then the index data after each chunk.
  if (indexPos > 0 && indexPos < size && chunkCount > 0) {
    try {
      const infos: { pos: number; conns: number }[] = []
      const tail = new ReadAhead(src, Math.min(size - indexPos, 32 << 20))
      let pos = indexPos
      while (pos < size) {
        const r = await record(tail, pos, size)
        if (r.end > size) throw new RangeError('index record past the end')
        const data = await tail.get(r.dataPos, r.dataLen)
        if (r.op === OP_CONN) {
          const c = connOf(r.header, data.slice())
          conns.set(c.id, c)
        } else if (r.op === OP_CHUNK_INFO) infos.push({ pos: u64(r.header.get('chunk_pos')), conns: u32(r.header.get('count')) })
        pos = r.end
      }
      if (!infos.length || !conns.size) throw new RangeError('no chunk infos')
      for (const c of [...conns.values()].sort((a, b) => a.id - b.id)) topicIndex(c)
      infos.sort((a, b) => a.pos - b.pos)
      let last = 0
      for (let k = 0; k < infos.length; k++) {
        checkAbort(signal)
        const ch = await record(ra, infos[k].pos, size)
        if (ch.op !== OP_CHUNK || ch.end > size) throw new RangeError('chunk info points at no chunk')
        const chunk: Chunk = { pos: ch.pos, dataPos: ch.dataPos, dataLen: ch.dataLen, compression: str(ch.header.get('compression')) || 'none', size: u32(ch.header.get('size')), indexEnd: ch.end, conns: infos[k].conns }
        const entries = await indexEntries(ra, chunk, size)
        const sz = spans(entries.map((e) => e.off), chunk.size)
        for (const e of entries) {
          const t = topicOf.get(e.conn)
          if (t !== undefined) stats.add(t, Number(e.time), Math.max(0, (sz.get(e.off) ?? MSG_OVERHEAD) - MSG_OVERHEAD))
        }
        chunks.push(chunk)
        if (Date.now() - last > 200) {
          last = Date.now()
          progress(k / infos.length, 'reading the bag index')
        }
      }
      indexed = true
    } catch (e) {
      if ((e as { code?: string }).code === 'cancelled') throw e
      notes.push('The bag index is damaged: the file was scanned instead.')
      conns.clear()
      chunks.length = 0
      topics.length = 0
      topicOf.clear()
      stats.s.length = 0
    }
  }

  // 2. No usable index: scan the records, decompressing every chunk.
  if (!indexed) {
    if (indexPos === 0 || indexPos >= size) notes.push('The bag has no index (the recording did not finish): it was scanned from the start.')
    let pos = bagRec.end
    let last = 0
    while (pos < size) {
      checkAbort(signal)
      let r: Rec
      try {
        r = await record(ra, pos, size)
      } catch {
        notes.push(`The file is cut short at byte ${pos}: what comes before is used.`)
        break
      }
      if (r.end > size) {
        notes.push('The last chunk is cut short and was skipped.')
        break
      }
      if (r.op === OP_CONN) {
        const c = connOf(r.header, await readExact(src, r.dataPos, r.dataLen))
        conns.set(c.id, c)
        topicIndex(c)
      } else if (r.op === OP_CHUNK) {
        const chunk: Chunk = { pos: r.pos, dataPos: r.dataPos, dataLen: r.dataLen, compression: str(r.header.get('compression')) || 'none', size: u32(r.header.get('size')), indexEnd: -1, conns: 0 }
        try {
          const data = decompress(chunk.compression, await readExact(src, r.dataPos, r.dataLen), chunk.size)
          for (const rec of records(data)) {
            if (rec.op === OP_CONN) {
              const cn = connOf(rec.header, rec.data)
              if (!conns.has(cn.id)) conns.set(cn.id, cn)
              topicIndex(conns.get(cn.id)!)
            } else if (rec.op === OP_MSG) {
              const c = conns.get(u32(rec.header.get('conn')))
              if (c) stats.add(topicIndex(c), Number(timeOf(rec.header.get('time'))), rec.data.length)
            }
          }
          chunks.push(chunk)
        } catch (e) {
          notes.push(`A chunk could not be read and was skipped: ${(e as Error).message}`)
        }
      } else if (r.op === OP_CHUNK_INFO || r.op === OP_INDEX) {
        if (r.op === OP_CHUNK_INFO) break
      }
      pos = r.end
      if (Date.now() - last > 200) {
        last = Date.now()
        progress(pos / size, 'scanning the bag')
      }
    }
  }
  if (!topics.length) throw new ReaderError('No readable messages in this bag.')
  const comps = [...new Set(chunks.map((c) => c.compression))]

  async function* messages(want: Want, prog: ReadProgress = () => {}, sig?: AbortSignal): AsyncGenerator<RosMessage> {
    const rah = new ReadAhead(src, 8192)
    let last = 0
    for (let k = 0; k < chunks.length; k++) {
      checkAbort(sig)
      const ch = chunks[k]
      if (Date.now() - last > 200) {
        last = Date.now()
        prog(k / chunks.length)
      }
      if (ch.indexEnd < 0) {
        // scanned bag: decompress and filter
        const data = decompress(ch.compression, await readExact(src, ch.dataPos, ch.dataLen), ch.size)
        for (const rec of records(data)) {
          if (rec.op !== OP_MSG) continue
          const t = topicOf.get(u32(rec.header.get('conn')))
          if (t === undefined) continue
          const time = timeOf(rec.header.get('time'))
          if (want(t, Number(time))) yield { topic: t, logTime: time, publishTime: time, data: rec.data }
        }
        continue
      }
      const entries = await indexEntries(rah, ch, size)
      const wanted = entries.filter((e) => {
        const t = topicOf.get(e.conn)
        return t !== undefined && want(t, Number(e.time))
      })
      if (!wanted.length) continue
      wanted.sort((a, b) => a.off - b.off)
      if (ch.compression === 'none') {
        // read only the wanted records, in runs of nearby ones
        const sz = spans(entries.map((e) => e.off), ch.size)
        let i = 0
        while (i < wanted.length) {
          let j = i
          const end = (e: Entry) => e.off + (sz.get(e.off) ?? 0)
          while (j + 1 < wanted.length && wanted[j + 1].off - end(wanted[j]) < 128 * 1024 && end(wanted[j + 1]) - wanted[i].off < 16 << 20) j++
          const from = wanted[i].off
          const buf = await readExact(src, ch.dataPos + from, Math.min(ch.dataLen, end(wanted[j])) - from)
          for (let m = i; m <= j; m++) {
            const e = wanted[m]
            const rec = recordAt(buf, e.off - from)
            yield { topic: topicOf.get(e.conn)!, logTime: e.time, publishTime: e.time, data: rec.data }
          }
          i = j + 1
        }
      } else {
        const data = decompress(ch.compression, await readExact(src, ch.dataPos, ch.dataLen), ch.size)
        for (const e of wanted) {
          const rec = recordAt(data, e.off)
          yield { topic: topicOf.get(e.conn)!, logTime: e.time, publishTime: e.time, data: rec.data }
        }
      }
    }
    prog(1)
  }

  return {
    format: 'ROS 1 bag 2.0',
    profile: 'ros1',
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

interface Entry {
  conn: number
  time: bigint
  off: number
}

/** The index data records after a chunk: one per connection in it. */
async function indexEntries(ra: ReadAhead, ch: Chunk, size: number): Promise<Entry[]> {
  const out: Entry[] = []
  let p = ch.indexEnd
  for (let j = 0; j < ch.conns; j++) {
    const ir = await record(ra, p, size)
    if (ir.op !== OP_INDEX) throw new RangeError('index data missing after a chunk')
    const conn = u32(ir.header.get('conn'))
    const n = u32(ir.header.get('count'))
    const data = await ra.get(ir.dataPos, Math.min(ir.dataLen, n * 12))
    const dv = new DataView(data.buffer, data.byteOffset, data.byteLength)
    for (let m = 0; m < n && m * 12 + 12 <= data.length; m++) out.push({ conn, time: nsOf(dv.getUint32(m * 12, true), dv.getUint32(m * 12 + 4, true)), off: dv.getUint32(m * 12 + 8, true) })
    p = ir.end
  }
  return out
}
