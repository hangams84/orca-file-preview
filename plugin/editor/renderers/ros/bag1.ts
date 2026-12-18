/** ROS1 bag v2.0 (.bag): records (header fields "name=value" + data), connections with embedded message
 *  definitions, chunks (none / bz2 / lz4) and index records. An indexed bag is read through its index
 *  section (connections and chunk infos at index_pos) and the index data records after each chunk:
 *  message times and offsets without decompressing anything. A bag without an index (a recorder that
 *  stopped early) or with a damaged index is scanned record by record, decompressing its chunks. */
import { PreviewError } from '../../core/types.ts'
import { breathe, ChunkCache, decompress, readExact, TopicBuilder, typeKey, type Bag, type ByteSource, type Progress, type Topic, type Tr } from './model.ts'
import { buildRegistry } from './msgdef.ts'

const MAGIC = '#ROSBAG V2.0\n'
const OP_MSG = 2
const OP_BAG = 3
const OP_INDEX = 4
const OP_CHUNK = 5
const OP_CHUNK_INFO = 6
const OP_CONN = 7

const latin1 = new TextDecoder('latin1')
const utf8 = new TextDecoder()

type Fields = Map<string, Uint8Array>

/** Header fields of a record header (or a connection header). */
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

const u32 = (f: Uint8Array | undefined) => (f && f.length >= 4 ? f[0] | (f[1] << 8) | (f[2] << 16) | (f[3] << 24) : 0) >>> 0
const u64 = (f: Uint8Array | undefined) => (f && f.length >= 8 ? u32(f) + u32(f.subarray(4)) * 4294967296 : 0)
const str = (f: Uint8Array | undefined) => (f ? utf8.decode(f) : '')
const time = (f: Uint8Array | undefined) => (f && f.length >= 8 ? u32(f) + u32(f.subarray(4)) * 1e-9 : 0)

/** Reads small pieces through a read-ahead window (fewer reads of a File). */
class ReadAhead {
  private pos = -1
  private buf: Uint8Array = new Uint8Array(0)
  constructor(
    private readonly src: ByteSource,
    private readonly ahead = 64 * 1024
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
  const hl = new DataView((await ra.get(pos, 4)).slice().buffer).getUint32(0, true)
  if (hl > 1 << 24 || pos + 4 + hl + 4 > size) throw new RangeError(`record header at ${pos} runs past the end`)
  const header = parseFields(await ra.get(pos + 4, hl))
  const dl = new DataView((await ra.get(pos + 4 + hl, 4)).slice().buffer).getUint32(0, true)
  const dataPos = pos + 8 + hl
  return { pos, header, op: header.get('op')?.[0] ?? -1, dataPos, dataLen: dl, end: dataPos + dl }
}

/** Records inside a decompressed chunk (or any buffer). */
function* records(b: Uint8Array): Generator<{ header: Fields; op: number; off: number; data: Uint8Array }> {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength)
  let i = 0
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

export async function openBag1(src: ByteSource, tr: Tr, progress: Progress, signal: AbortSignal): Promise<Bag> {
  const notReadable = (hint: string) => new PreviewError('rosbag-damaged', hint)
  const head = await src.read(0, 13)
  const magic = latin1.decode(head)
  if (magic.startsWith('#ROSBAG V1.')) throw new PreviewError('rosbag-v1', tr('ROS bag 1.x 형식(아주 오래된 bag)은 지원하지 않습니다. `rosbag fix`로 2.0 형식으로 바꿔 주세요.', 'ROS bag format 1.x (very old bags) is not supported. Convert it to 2.0 with `rosbag fix`.'))
  if (magic !== MAGIC) throw new PreviewError('rosbag-not-bag', tr('ROS1 bag 파일이 아닙니다 ("#ROSBAG V2.0" 머리글이 없음).', 'This is not a ROS1 bag file (no "#ROSBAG V2.0" header).'))
  const ra = new ReadAhead(src)
  const size = src.size
  let bagRec: Rec
  try {
    bagRec = await record(ra, 13, size)
  } catch {
    throw notReadable(tr('bag 머리글 레코드가 잘렸거나 손상되었습니다.', 'The bag header record is cut short or damaged.'))
  }
  if (bagRec.op !== OP_BAG) throw notReadable(tr('첫 레코드가 bag 머리글이 아닙니다.', 'The first record is not the bag header.'))
  const indexPos = u64(bagRec.header.get('index_pos'))
  const connCount = u32(bagRec.header.get('conn_count'))
  const chunkCount = u32(bagRec.header.get('chunk_count'))
  const conns = new Map<number, Conn>()
  const chunks: Chunk[] = []
  const notes: Bag['notes'] = []
  const builders = new Map<number, TopicBuilder>() // by connection id
  const builder = (conn: number) => {
    let b = builders.get(conn)
    if (!b) builders.set(conn, (b = new TopicBuilder()))
    return b
  }
  const cache = new ChunkCache()
  const chunkData = async (c: number): Promise<Uint8Array> => {
    const hit = cache.get(c)
    if (hit) return hit
    const ch = chunks[c]
    const raw = await readExact(src, ch.dataPos, ch.dataLen)
    const out = ch.compression === 'none' ? raw : decompress(ch.compression, raw, ch.size)
    cache.set(c, out)
    return out
  }
  let indexed = false

  // 1. The index section: connections and chunk infos, then the index data after each chunk.
  if (indexPos > 0 && indexPos < size && chunkCount > 0) {
    try {
      const infos: { pos: number; counts: [number, number][] }[] = []
      let pos = indexPos
      const tail = new ReadAhead(src, Math.min(size - indexPos, 32 * 1024 * 1024))
      while (pos < size) {
        const r = await record(tail, pos, size)
        if (r.end > size) throw new RangeError('index record past the end')
        const data = await tail.get(r.dataPos, r.dataLen)
        if (r.op === OP_CONN) {
          const c = connOf(r.header, data)
          conns.set(c.id, c)
        } else if (r.op === OP_CHUNK_INFO) {
          const n = u32(r.header.get('count'))
          const dv = new DataView(data.buffer, data.byteOffset, data.byteLength)
          const counts: [number, number][] = []
          for (let k = 0; k < n && k * 8 + 8 <= data.length; k++) counts.push([dv.getUint32(k * 8, true), dv.getUint32(k * 8 + 4, true)])
          infos.push({ pos: u64(r.header.get('chunk_pos')), counts })
        }
        pos = r.end
      }
      if (!infos.length || conns.size === 0) throw new RangeError('no chunk infos')
      infos.sort((a, b) => a.pos - b.pos)
      let last = 0
      for (let k = 0; k < infos.length; k++) {
        signal.throwIfAborted?.()
        const info = infos[k]
        const ch = await record(ra, info.pos, size)
        if (ch.op !== OP_CHUNK || ch.end > size) throw new RangeError('chunk info points at no chunk')
        const c = chunks.length
        chunks.push({ pos: ch.pos, dataPos: ch.dataPos, dataLen: ch.dataLen, compression: str(ch.header.get('compression')) || 'none', size: u32(ch.header.get('size')) })
        // index data records follow the chunk, one per connection in it
        let p = ch.end
        for (let j = 0; j < info.counts.length; j++) {
          const ir = await record(ra, p, size)
          if (ir.op !== OP_INDEX) throw new RangeError('index data missing after a chunk')
          const conn = u32(ir.header.get('conn'))
          const n = u32(ir.header.get('count'))
          const data = await ra.get(ir.dataPos, Math.min(ir.dataLen, n * 12))
          const dv = new DataView(data.buffer, data.byteOffset, data.byteLength)
          const b = builder(conn)
          for (let m = 0; m < n; m++) b.push(dv.getUint32(m * 12, true) + dv.getUint32(m * 12 + 4, true) * 1e-9, c, dv.getUint32(m * 12 + 8, true))
          p = ir.end
        }
        if (Date.now() - last > 100) {
          progress(k / infos.length, tr('인덱스 읽는 중', 'Reading the index'))
          last = Date.now()
          await breathe()
        }
      }
      indexed = true
    } catch (e) {
      if ((e as Error)?.name === 'AbortError') throw e
      notes.push({ ko: '인덱스가 손상되어 파일을 처음부터 훑어 읽었습니다.', en: 'The index is damaged: the file was scanned from the start instead.' })
      conns.clear()
      chunks.length = 0
      builders.clear()
    }
  }

  // 2. No usable index: scan the records, decompressing every chunk.
  if (!indexed) {
    if (indexPos === 0 || indexPos >= size) notes.push({ ko: '인덱스가 없는 bag입니다(녹화가 비정상 종료된 파일). 처음부터 훑어 읽었습니다.', en: 'The bag has no index (the recording did not finish): it was scanned from the start.' })
    let pos = bagRec.end
    let last = 0
    while (pos < size) {
      signal.throwIfAborted?.()
      let r: Rec
      try {
        r = await record(ra, pos, size)
      } catch {
        notes.push({ ko: `파일이 ${pos.toLocaleString()} 바이트에서 잘렸습니다. 그 앞까지만 보여 줍니다.`, en: `The file is cut short at byte ${pos.toLocaleString()}: showing what comes before.` })
        break
      }
      if (r.end > size) {
        notes.push({ ko: '마지막 청크가 잘려 있어 건너뛰었습니다.', en: 'The last chunk is cut short and was skipped.' })
        break
      }
      if (r.op === OP_CONN) {
        const c = connOf(r.header, await readExact(src, r.dataPos, r.dataLen))
        conns.set(c.id, c)
      } else if (r.op === OP_MSG) {
        builder(u32(r.header.get('conn'))).push(time(r.header.get('time')), -1, r.pos)
      } else if (r.op === OP_CHUNK) {
        const c = chunks.length
        chunks.push({ pos: r.pos, dataPos: r.dataPos, dataLen: r.dataLen, compression: str(r.header.get('compression')) || 'none', size: u32(r.header.get('size')) })
        let data: Uint8Array
        try {
          data = await chunkData(c)
        } catch (e) {
          notes.push({ ko: `청크 하나를 풀지 못해 건너뛰었습니다: ${(e as Error).message}`, en: `A chunk could not be decompressed and was skipped: ${(e as Error).message}` })
          pos = r.end
          continue
        }
        try {
          for (const rec of records(data)) {
            if (rec.op === OP_CONN) {
              const cn = connOf(rec.header, rec.data)
              conns.set(cn.id, cn)
            } else if (rec.op === OP_MSG) builder(u32(rec.header.get('conn'))).push(time(rec.header.get('time')), c, rec.off)
          }
        } catch {
          notes.push({ ko: '청크 안의 레코드가 손상되어 일부만 읽었습니다.', en: 'Records inside a chunk are damaged: only part of it was read.' })
        }
      } else if (r.op === OP_CHUNK_INFO) {
        break // the index section starts
      }
      pos = r.end
      if (Date.now() - last > 100) {
        progress(pos / size, tr('파일 훑는 중', 'Scanning the file'))
        last = Date.now()
        await breathe()
      }
    }
  }

  // 3. Topics: connections with the same topic and type share one.
  const topics: Topic[] = []
  const byKey = new Map<string, { topic: Topic; parts: TopicBuilder[]; conns: Conn[] }>()
  for (const c of [...conns.values()].sort((a, b) => a.id - b.id)) {
    const k = `${c.topic}\u0000${c.type}`
    let e = byKey.get(k)
    if (!e) {
      const reg = buildRegistry(c.type, c.def, false, false)
      const topic: Topic = {
        id: topics.length,
        name: c.topic,
        type: c.type,
        key: typeKey(c.type),
        encoding: 'ros1',
        defSource: reg.complete ? 'file' : 'none',
        schemaEncoding: 'ros1msg',
        registry: reg,
        times: new Float64Array(0),
        locA: new Float64Array(0),
        locB: new Float64Array(0),
        count: 0,
        extra: [['md5sum', c.md5]]
      }
      if (c.latching === '1') topic.extra.push([tr('래치', 'Latched'), tr('예', 'yes')])
      topics.push(topic)
      e = { topic, parts: [], conns: [] }
      byKey.set(k, e)
    }
    e.conns.push(c)
    const b = builders.get(c.id)
    if (b) e.parts.push(b)
  }
  for (const { topic, parts, conns: cs } of byKey.values()) {
    const callers = [...new Set(cs.map((c) => c.callerid).filter(Boolean))]
    if (callers.length) topic.extra.push([tr('발행자', 'Caller ID'), callers.join(', ')])
    let all = parts[0] ?? new TopicBuilder()
    if (parts.length > 1) {
      all = new TopicBuilder()
      for (const p of parts) for (let i = 0; i < p.n; i++) all.push(p.times[i], p.a[i], p.b[i])
    }
    const f = all.finish()
    Object.assign(topic, f, { count: f.times.length })
  }
  const messageCount = topics.reduce((a, t) => a + t.count, 0)
  if (!topics.length || !messageCount) {
    throw notReadable(
      notes.length
        ? tr('bag에서 읽을 수 있는 메시지가 없습니다. 파일이 잘렸거나 손상되었습니다.', 'No readable messages in this bag: the file is cut short or damaged.')
        : tr('bag에 메시지가 없습니다.', 'The bag holds no messages.')
    )
  }
  let start = Infinity
  let end = -Infinity
  for (const t of topics)
    if (t.count) {
      start = Math.min(start, t.times[0])
      end = Math.max(end, t.times[t.count - 1])
    }
  const comps = [...new Set(chunks.map((c) => c.compression))]

  async function read(topic: Topic, i: number): Promise<Uint8Array> {
    const c = topic.locA[i]
    const off = topic.locB[i]
    if (c < 0) {
      const r = await record(new ReadAhead(src, 4096), off, size)
      return readExact(src, r.dataPos, r.dataLen)
    }
    const ch = chunks[c]
    if (ch.compression === 'none' && !cache.get(c)) {
      const r = await record(new ReadAhead(src, 4096), ch.dataPos + off, size)
      if (r.end > ch.dataPos + ch.dataLen) throw new RangeError('message past its chunk')
      return readExact(src, r.dataPos, r.dataLen)
    }
    const data = await chunkData(c)
    const it = records(data.subarray(off)).next()
    if (it.done) throw new RangeError('no message at this offset')
    return it.value.data
  }

  return {
    format: 'ROS1 bag 2.0',
    size,
    topics,
    start,
    end,
    messageCount,
    compression: comps.join(', ') || 'none',
    info: [
      ['청크', 'Chunks', chunks.length.toLocaleString()],
      ['연결', 'Connections', `${conns.size.toLocaleString()}${connCount && connCount !== conns.size ? ` (${tr('머리글', 'header')}: ${connCount})` : ''}`],
      ['인덱스', 'Index', indexed ? tr('있음 (인덱스로 읽음)', 'present (read through it)') : tr('없음 (훑어 읽음)', 'none (scanned)')]
    ],
    notes,
    read
  }
}
