/** MCAP (.mcap): schemas, channels, chunks (none / lz4 / zstd) and messages. With a summary section the
 *  file is read through its chunk indexes and the message indexes after each chunk (message times and
 *  offsets without decompressing anything); without one (a recorder that stopped early, an unindexed
 *  writer) the records are scanned from the start, decompressing chunks. */
import { PreviewError } from '../../core/types.ts'
import { breathe, ChunkCache, decompress, readExact, TopicBuilder, typeKey, type Bag, type ByteSource, type Progress, type Topic, type Tr } from './model.ts'
import { idlNote, idlRegistry } from './idl.ts'
import { buildRegistry } from './msgdef.ts'

const MAGIC = [0x89, 0x4d, 0x43, 0x41, 0x50, 0x30, 0x0d, 0x0a]
const OP = { header: 1, footer: 2, schema: 3, channel: 4, message: 5, chunk: 6, messageIndex: 7, chunkIndex: 8, attachment: 9, statistics: 11, metadata: 12, dataEnd: 15 }

const utf8 = new TextDecoder()

/** Little-endian cursor over a record's content. */
class Cur {
  pos = 0
  readonly dv: DataView
  constructor(readonly b: Uint8Array) {
    this.dv = new DataView(b.buffer, b.byteOffset, b.byteLength)
  }
  need(n: number): void {
    if (n < 0 || this.pos + n > this.b.length) throw new RangeError('record content cut short')
  }
  u8(): number {
    this.need(1)
    return this.b[this.pos++]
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

const ns = (v: number) => v / 1e9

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

interface Chunk {
  recordsPos: number
  recordsLen: number
  compression: string
  usize: number
}

/** Records in a buffer: [opcode, content, offset of the opcode]. */
function* records(b: Uint8Array): Generator<[number, Uint8Array, number]> {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength)
  let i = 0
  while (i + 9 <= b.length) {
    const op = b[i]
    const len = dv.getUint32(i + 1, true) + dv.getUint32(i + 5, true) * 4294967296
    if (i + 9 + len > b.length) throw new RangeError('record past the end of its chunk')
    yield [op, b.subarray(i + 9, i + 9 + len), i]
    i += 9 + len
  }
}

function parseSchema(c: Uint8Array): Schema {
  const r = new Cur(c)
  const id = r.u16()
  const name = r.str()
  const encoding = r.str()
  const data = r.bytes(r.u32())
  return { id, name, encoding, data }
}

function parseChannel(c: Uint8Array): Channel {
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

export async function openMcap(src: ByteSource, tr: Tr, progress: Progress, signal: AbortSignal): Promise<Bag> {
  const size = src.size
  const head = await src.read(0, 8)
  if (head.length < 8 || MAGIC.some((v, i) => head[i] !== v)) throw new PreviewError('mcap-not-mcap', tr('MCAP 파일이 아닙니다 (MCAP 매직 바이트가 없음).', 'This is not an MCAP file (no MCAP magic bytes).'))
  const damaged = (hint: string) => new PreviewError('mcap-damaged', hint)
  const schemas = new Map<number, Schema>()
  const channels = new Map<number, Channel>()
  const chunks: Chunk[] = []
  const builders = new Map<number, TopicBuilder>()
  const builder = (ch: number) => {
    let b = builders.get(ch)
    if (!b) builders.set(ch, (b = new TopicBuilder()))
    return b
  }
  const notes: Bag['notes'] = []
  const cache = new ChunkCache()
  const chunkRecords = async (c: number): Promise<Uint8Array> => {
    const hit = cache.get(c)
    if (hit) return hit
    const ch = chunks[c]
    const raw = await readExact(src, ch.recordsPos, ch.recordsLen)
    const out = decompress(ch.compression, raw, ch.usize)
    cache.set(c, out)
    return out
  }
  let profile = ''
  let library = ''
  let indexed = false
  let statsCount = -1
  let attachments = 0
  let metadata = 0

  // 1. Summary: schemas, channels, chunk indexes, statistics.
  try {
    if (size < 8 + 9 + 20 + 8) throw new RangeError('no footer')
    const foot = await readExact(src, size - 37, 37)
    if (foot[0] !== OP.footer || MAGIC.some((v, i) => foot[29 + i] !== v)) throw new RangeError('no footer')
    const fr = new Cur(foot.subarray(9))
    const summaryStart = fr.u64()
    if (!summaryStart || summaryStart >= size - 37) throw new RangeError('no summary')
    const summary = await readExact(src, summaryStart, size - 37 - summaryStart)
    const chunkIndexes: { start: number; len: number; idxLen: number; compression: string; csize: number; usize: number }[] = []
    for (const [op, c] of records(summary)) {
      if (op === OP.schema) {
        const s = parseSchema(c)
        schemas.set(s.id, s)
      } else if (op === OP.channel) {
        const ch = parseChannel(c)
        channels.set(ch.id, ch)
      } else if (op === OP.chunkIndex) {
        const r = new Cur(c)
        r.u64() // message start
        r.u64() // message end
        const start = r.u64()
        const len = r.u64()
        r.map(
          () => r.u16(),
          () => r.u64()
        )
        const idxLen = r.u64()
        const compression = r.str()
        const csize = r.u64()
        const usize = r.u64()
        chunkIndexes.push({ start, len, idxLen, compression, csize, usize })
      } else if (op === OP.statistics) {
        const r = new Cur(c)
        statsCount = r.u64()
        r.u16()
        r.u32()
        attachments = r.u32()
        metadata = r.u32()
      }
    }
    if (!channels.size || (!chunkIndexes.length && statsCount !== 0)) throw new RangeError('summary without chunk indexes')
    chunkIndexes.sort((a, b) => a.start - b.start)
    let last = 0
    let total = 0
    for (let k = 0; k < chunkIndexes.length; k++) {
      signal.throwIfAborted?.()
      const ci = chunkIndexes[k]
      const c = chunks.length
      // the chunk record: opcode, length, start, end, uncompressed size, crc, compression, records length, records
      const recordsPos = ci.start + 9 + 8 + 8 + 8 + 4 + 4 + new TextEncoder().encode(ci.compression).length + 8
      chunks.push({ recordsPos, recordsLen: ci.csize, compression: ci.compression, usize: ci.usize })
      if (ci.idxLen > 0) {
        const idx = await readExact(src, ci.start + ci.len, ci.idxLen)
        for (const [op, content] of records(idx)) {
          if (op !== OP.messageIndex) continue
          const r = new Cur(content)
          const ch = r.u16()
          const n = r.u32() / 16
          const b = builder(ch)
          for (let m = 0; m < n; m++) {
            const t = r.u64()
            b.push(ns(t), c, r.u64())
          }
          total += n
        }
      } else {
        // no message index: read the chunk itself
        for (const [op, content, off] of records(await chunkRecords(c))) {
          if (op !== OP.message) continue
          const r = new Cur(content)
          const ch = r.u16()
          r.u32()
          builder(ch).push(ns(r.u64()), c, off)
          total++
        }
      }
      if (Date.now() - last > 100) {
        progress(k / chunkIndexes.length, tr('인덱스 읽는 중', 'Reading the index'))
        last = Date.now()
        await breathe()
      }
    }
    if (statsCount >= 0 && total < statsCount) throw new RangeError('messages outside chunks')
    indexed = true
  } catch (e) {
    if ((e as Error)?.name === 'AbortError') throw e
    chunks.length = 0
    builders.clear()
  }

  // 2. Linear scan.
  if (!indexed) {
    notes.push({ ko: '요약(인덱스) 섹션이 없거나 쓸 수 없어 파일을 처음부터 훑어 읽었습니다.', en: 'No usable summary (index) section: the file was scanned from the start.' })
    let pos = 8
    let last = 0
    for (;;) {
      signal.throwIfAborted?.()
      if (pos + 9 > size) break
      const h = await src.read(pos, 9)
      const op = h[0]
      const len = new DataView(h.buffer, h.byteOffset, 9).getUint32(1, true) + new DataView(h.buffer, h.byteOffset, 9).getUint32(5, true) * 4294967296
      if (op === OP.footer || op === OP.dataEnd) break
      if (pos + 9 + len > size || op === 0) {
        notes.push({ ko: `파일이 ${pos.toLocaleString()} 바이트에서 잘렸거나 손상되었습니다. 그 앞까지만 보여 줍니다.`, en: `The file is cut short or damaged at byte ${pos.toLocaleString()}: showing what comes before.` })
        break
      }
      const content = op === OP.attachment ? null : await readExact(src, pos + 9, len)
      try {
        if (op === OP.header && content) {
          const r = new Cur(content)
          profile = r.str()
          library = r.str()
        } else if (op === OP.schema && content) {
          const s = parseSchema(content)
          schemas.set(s.id, s)
        } else if (op === OP.channel && content) {
          const ch = parseChannel(content)
          channels.set(ch.id, ch)
        } else if (op === OP.message && content) {
          const r = new Cur(content)
          const ch = r.u16()
          r.u32()
          builder(ch).push(ns(r.u64()), -1, pos)
        } else if (op === OP.chunk && content) {
          const r = new Cur(content)
          r.u64()
          r.u64()
          const usize = r.u64()
          r.u32()
          const compression = r.str()
          const recordsLen = r.u64()
          const c = chunks.length
          chunks.push({ recordsPos: pos + 9 + r.pos, recordsLen, compression, usize })
          for (const [op2, c2, off] of records(await chunkRecords(c))) {
            if (op2 === OP.schema) {
              const s = parseSchema(c2)
              schemas.set(s.id, s)
            } else if (op2 === OP.channel) {
              const ch = parseChannel(c2)
              channels.set(ch.id, ch)
            } else if (op2 === OP.message) {
              const m = new Cur(c2)
              const ch = m.u16()
              m.u32()
              builder(ch).push(ns(m.u64()), c, off)
            }
          }
        } else if (op === OP.attachment) attachments++
        else if (op === OP.metadata) metadata++
      } catch (e) {
        notes.push({ ko: `레코드 하나를 읽지 못해 건너뛰었습니다: ${(e as Error).message}`, en: `A record could not be read and was skipped: ${(e as Error).message}` })
      }
      pos += 9 + len
      if (Date.now() - last > 100) {
        progress(pos / size, tr('파일 훑는 중', 'Scanning the file'))
        last = Date.now()
        await breathe()
      }
    }
  }
  if (!profile && indexed) {
    try {
      const h = await src.read(8, 9)
      if (h[0] === OP.header) {
        const len = new DataView(h.buffer, h.byteOffset, 9).getUint32(1, true)
        const r = new Cur(await readExact(src, 17, Math.min(len, 65536)))
        profile = r.str()
        library = r.str()
      }
    } catch {
      // the header is informative only
    }
  }

  // 3. Topics, one per channel.
  const topics: Topic[] = []
  const idlProblems: Parameters<typeof idlNote>[0] = []
  for (const ch of [...channels.values()].sort((a, b) => a.id - b.id)) {
    const s = schemas.get(ch.schemaId)
    const type = s?.name ?? ''
    const topic: Topic = {
      id: topics.length,
      name: ch.topic,
      type: type || tr('(스키마 없음)', '(no schema)'),
      key: typeKey(type),
      encoding: ch.encoding,
      defSource: 'none',
      schemaEncoding: s?.encoding ?? '',
      times: new Float64Array(0),
      locA: new Float64Array(0),
      locB: new Float64Array(0),
      count: 0,
      extra: [...ch.metadata].filter(([, v]) => v.length < 400) as [string, string][]
    }
    if ((ch.encoding === 'ros1' || ch.encoding === 'cdr') && s?.encoding === 'ros2idl' && s.data.length) {
      // ROS 2 IDL schema (idl.ts); built-in definitions when it uses something the decoder cannot read
      const r = idlRegistry(type, utf8.decode(s.data), ch.encoding === 'cdr')
      topic.registry = r.reg
      topic.defSource = r.source
      if (r.problem) idlProblems.push({ topic: ch.topic, problem: r.problem, source: r.source })
    } else if (ch.encoding === 'ros1' || ch.encoding === 'cdr') {
      const fileDef = s && (s.encoding === 'ros1msg' || s.encoding === 'ros2msg') ? utf8.decode(s.data) : null
      const ros2 = ch.encoding === 'cdr'
      const reg = buildRegistry(type, fileDef, ros2, ros2)
      topic.registry = reg
      topic.defSource = reg.complete ? (fileDef != null ? 'file' : 'builtin') : 'none'
    } else if (ch.encoding === 'json') {
      topic.defSource = 'file'
    } else if (ch.encoding === 'protobuf' && s) {
      topic.protoSchema = s.data
      topic.defSource = 'file'
    }
    const f = (builders.get(ch.id) ?? new TopicBuilder()).finish()
    Object.assign(topic, f, { count: f.times.length })
    topics.push(topic)
  }
  const idl = idlNote(idlProblems)
  if (idl) notes.push(idl)
  const messageCount = topics.reduce((a, t) => a + t.count, 0)
  if (!messageCount) {
    throw damaged(
      notes.length > 1 || !channels.size
        ? tr('MCAP 파일에서 읽을 수 있는 메시지가 없습니다. 파일이 잘렸거나 손상되었습니다.', 'No readable messages in this MCAP file: it is cut short or damaged.')
        : tr('MCAP 파일에 메시지가 없습니다.', 'The MCAP file holds no messages.')
    )
  }
  let start = Infinity
  let end = -Infinity
  for (const t of topics)
    if (t.count) {
      start = Math.min(start, t.times[0])
      end = Math.max(end, t.times[t.count - 1])
    }

  async function read(topic: Topic, i: number): Promise<Uint8Array> {
    const c = topic.locA[i]
    const off = topic.locB[i]
    let rec: Uint8Array
    if (c < 0) {
      const h = await readExact(src, off, 9)
      const len = new DataView(h.buffer, h.byteOffset, 9).getUint32(1, true)
      rec = await readExact(src, off + 9, len)
    } else {
      const all = await chunkRecords(c)
      const it = records(all.subarray(off)).next()
      if (it.done || it.value[0] !== OP.message) throw new RangeError('no message at this offset')
      rec = it.value[1]
    }
    return rec.subarray(2 + 4 + 8 + 8)
  }

  const comps = [...new Set(chunks.map((c) => c.compression || 'none'))]
  return {
    format: 'MCAP',
    size,
    topics,
    start,
    end,
    messageCount,
    compression: comps.join(', ') || 'none',
    info: [
      ['프로필', 'Profile', profile || '—'],
      ['기록 도구', 'Writer', library || '—'],
      ['청크', 'Chunks', chunks.length.toLocaleString()],
      ['스키마', 'Schemas', schemas.size.toLocaleString()],
      ['첨부·메타데이터', 'Attachments · metadata', `${attachments} · ${metadata}`],
      ['인덱스', 'Index', indexed ? tr('요약 섹션 (인덱스로 읽음)', 'summary section (read through it)') : tr('없음 (훑어 읽음)', 'none (scanned)')]
    ],
    notes,
    read
  }
}
