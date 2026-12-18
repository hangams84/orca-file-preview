/** rosbag2 SQLite storage (.db3) for the worker: tables topics and messages, plus schema, metadata
 *  and (Iron and later) message_definitions. The messages table b-tree is walked leaf page by leaf
 *  page; the topic id and timestamp sit in each cell's first bytes, so a message's data (often in
 *  overflow pages) is read only when it is wanted. Messages compressed one by one with zstd
 *  ("message" compression mode) are decompressed. Bags written before Iron store type names only:
 *  their schemas are written from the built-in ROS 2 definitions (builtin-defs.ts).
 *
 *  Adapted from File Preview's reader (plugin/editor/renderers/ros/db3.ts, same author, MIT). */
import { builtinRos2Text } from './msgdef.ts'
import { checkAbort, isZstd, ReaderError, StatsBuilder, zstdDecompress, type ByteSource, type ReadProgress, type RosMessage, type RosReader, type RosTopic, type Want } from './model.ts'
import { columnsOf, Sqlite, SqliteError, type Value } from './sqlite.ts'

/** Record header and the other columns of a messages row, roughly. */
const ROW_OVERHEAD = 24

const big = (v: Value): bigint => (typeof v === 'bigint' ? v : BigInt(Math.trunc(Number(v ?? 0))))

export async function openDb3(src: ByteSource, progress: ReadProgress = () => {}, signal?: AbortSignal): Promise<RosReader> {
  const head = await src.read(0, 16)
  if (isZstd(head)) throw new ReaderError('This rosbag2 file is zstd-compressed as a whole: it has to be decompressed first.')
  let db: Sqlite
  try {
    db = await Sqlite.open(src)
  } catch (e) {
    throw new ReaderError(`This is not a SQLite database (rosbag2 .db3 files are SQLite): ${(e as Error).message}`)
  }
  const damaged = (e: unknown): ReaderError => new ReaderError(`The rosbag2 database could not be read: the file is cut short or damaged (${(e as Error)?.message ?? e}).`)
  let tables: Awaited<ReturnType<Sqlite['schema']>>
  try {
    tables = (await db.schema()).filter((t) => t.type === 'table')
  } catch (e) {
    throw damaged(e)
  }
  const table = (name: string): (typeof tables)[number] | undefined => tables.find((t) => t.name === name)
  const topicsT = table('topics')
  const messagesT = table('messages')
  if (!topicsT || !messagesT) throw new ReaderError(`A SQLite database, but not a rosbag2 bag (no topics and messages tables). Tables: ${tables.map((t) => t.name).slice(0, 12).join(', ') || 'none'}`)
  const notes: string[] = []
  if (db.wal) notes.push('A WAL-mode database: changes still in the -wal file beside it are not read.')

  const objects = async (t: { root: number; sql: string }): Promise<Record<string, Value>[]> => {
    const { names, rowidAlias } = columnsOf(t.sql)
    return (await db.rows(t.root)).map((r) => {
      const o: Record<string, Value> = {}
      names.forEach((n, i) => (o[n] = i === rowidAlias ? r.rowid : (r.values[i] ?? null)))
      return o
    })
  }
  let topicRows: Record<string, Value>[]
  const defs = new Map<string, { encoding: string; text: string }>()
  let distro = ''
  try {
    topicRows = await objects(topicsT)
    const md = table('message_definitions')
    if (md) for (const r of await objects(md)) defs.set(String(r.topic_type), { encoding: String(r.encoding ?? ''), text: String(r.encoded_message_definition ?? '') })
    const sc = table('schema')
    if (sc) distro = String((await objects(sc))[0]?.ros_distro ?? '')
  } catch (e) {
    throw damaged(e)
  }

  const topics: RosTopic[] = []
  const byId = new Map<number, number>()
  const enc = new TextEncoder()
  const builtin: string[] = []
  const unknown: string[] = []
  for (const r of topicRows) {
    const type = String(r.type ?? '')
    const def = defs.get(type)
    const metadata: Record<string, string> = {}
    if (r.offered_qos_profiles) metadata.offered_qos_profiles = String(r.offered_qos_profiles)
    if (r.type_description_hash) metadata.type_description_hash = String(r.type_description_hash)
    let schemaEncoding = ''
    let schemaData = new Uint8Array(0)
    if (def && def.text && (def.encoding === 'ros2msg' || def.encoding === 'ros2idl')) {
      schemaEncoding = def.encoding
      schemaData = enc.encode(def.text)
    } else {
      const text = builtinRos2Text(type)
      if (text != null) {
        schemaEncoding = 'ros2msg'
        schemaData = enc.encode(text)
        builtin.push(type)
      } else {
        // no definition anywhere: an empty IDL schema keeps the type name, and readers show bytes
        schemaEncoding = 'ros2idl'
        unknown.push(type)
      }
    }
    const fmt = String(r.serialization_format ?? 'cdr')
    byId.set(Number(r.id), topics.length)
    topics.push({ name: String(r.name ?? ''), type, encoding: fmt || 'cdr', schemaEncoding, schemaData, metadata })
  }
  if (builtin.length) notes.push(`No message definitions in the file (written before Iron): the built-in ROS 2 definitions were written for ${builtin.length} type(s).`)
  if (unknown.length) notes.push(`No definition known for ${unknown.join(', ')}: those topics keep their bytes without a schema.`)

  const { names, rowidAlias } = columnsOf(messagesT.sql)
  const cTopic = names.indexOf('topic_id')
  const cTime = names.indexOf('timestamp')
  const cData = names.indexOf('data')
  if (cTopic < 0 || cTime < 0 || cData < 0) throw damaged(new Error('messages table without topic_id, timestamp or data'))
  const upTo = Math.max(cTopic, cTime) + 1
  let leaves: number[]
  try {
    leaves = await db.leaves(messagesT.root, () => checkAbort(signal))
  } catch (e) {
    if ((e as { code?: string }).code === 'cancelled') throw e
    throw damaged(e)
  }

  // statistics: topic and time of every row from the leaf pages; the data size from the payload size
  const stats = new StatsBuilder()
  const ratio = new Map<number, number>()
  const BATCH = 256
  let usable = leaves.length
  try {
    let last = 0
    for (let k = 0; k < leaves.length; k += BATCH) {
      checkAbort(signal)
      const batch = leaves.slice(k, k + BATCH)
      await db.prefetch(batch)
      for (let bi = 0; bi < batch.length; bi++) {
        const p = batch[bi]
        const b = await db.page(p)
        for (const off of db.cellOffsets(p, b)) {
          const c = db.leafCell(b, off)
          const v = Sqlite.record(c.local, upTo)
          const t = byId.get(Number(cTopic === rowidAlias ? c.rowid : v[cTopic]))
          if (t === undefined) continue
          if (!ratio.has(t)) {
            // the first message of a topic tells whether messages are zstd-compressed, and by how much
            const data = Sqlite.record(await db.payload(c), cData + 1)[cData]
            ratio.set(t, data instanceof Uint8Array && isZstd(data) ? zstdDecompress(data).length / Math.max(1, data.length) : 1)
          }
          stats.add(t, Number(v[cTime]), Math.max(0, c.size - ROW_OVERHEAD))
        }
      }
      if (Date.now() - last > 200) {
        last = Date.now()
        progress(k / leaves.length, 'reading the message table')
      }
    }
  } catch (e) {
    if ((e as { code?: string }).code === 'cancelled') throw e
    if (!(e instanceof SqliteError || e instanceof RangeError)) throw e
    const got = stats.s.reduce((a, s) => a + (s?.count ?? 0), 0)
    if (!got) throw damaged(e)
    notes.push(`Part of the messages table is damaged: ${got} messages were read.`)
    usable = 0
  }
  const st = stats.finish(topics.length)
  let compressed = false
  for (const [t, r] of ratio)
    if (r !== 1) {
      compressed = true
      st[t].bytes = Math.round(st[t].bytes * r)
    }
  if (!st.some((s) => s.count)) throw new ReaderError('The rosbag2 database holds no messages.')

  async function* messages(want: Want, prog: ReadProgress = () => {}, sig?: AbortSignal): AsyncGenerator<RosMessage> {
    let last = 0
    const n = usable || leaves.length
    for (let k = 0; k < n; k += BATCH) {
      checkAbort(sig)
      const batch = leaves.slice(k, Math.min(n, k + BATCH))
      await db.prefetch(batch)
      for (const p of batch) {
        let b: Uint8Array
        let offs: number[]
        try {
          b = await db.page(p)
          offs = db.cellOffsets(p, b)
        } catch (e) {
          if (usable) throw e
          continue
        }
        for (const off of offs) {
          const c = db.leafCell(b, off)
          const v = Sqlite.record(c.local, upTo)
          const t = byId.get(Number(cTopic === rowidAlias ? c.rowid : v[cTopic]))
          if (t === undefined) continue
          const time = big(v[cTime])
          if (!want(t, Number(time))) continue
          let data = Sqlite.record(await db.payload(c), cData + 1)[cData]
          if (!(data instanceof Uint8Array)) continue
          if (isZstd(data)) data = zstdDecompress(data)
          yield { topic: t, logTime: time, publishTime: time, data }
        }
      }
      if (Date.now() - last > 200) {
        last = Date.now()
        prog(k / n)
      }
    }
    prog(1)
  }

  return {
    format: `rosbag2 SQLite (.db3)${distro ? ` · ${distro}` : ''}`,
    profile: 'ros2',
    size: src.size,
    compression: compressed ? 'zstd (per message)' : 'none',
    indexed: true,
    notes,
    topics,
    stats: st,
    messages,
    close: async () => {}
  }
}
