/** rosbag2 SQLite storage (.db3): tables topics and messages, plus schema, metadata and (Iron and later)
 *  message_definitions. Bags written before Iron store type names only: common ROS 2 types decode with
 *  the built-in definitions (builtin-defs.ts), others are shown as bytes; definitions stored as ROS 2 IDL
 *  are parsed by idl.ts. Messages compressed with zstd (compression mode "message") are decompressed one
 *  by one. The file is read by pages (sqlite.ts), never whole; a .db3 written with "file" compression
 *  (.db3.zstd) is decompressed whole by ros/zstdfile.ts first and arrives here as bytes. */
import { PreviewError } from '../../core/types.ts'
import { breathe, decompress, isZstd, TopicBuilder, typeKey, type Bag, type ByteSource, type Progress, type Topic, type Tr } from './model.ts'
import { idlNote, idlRegistry } from './idl.ts'
import { buildRegistry } from './msgdef.ts'
import { columnsOf, Sqlite, SqliteError, type Value } from './sqlite.ts'

export async function openDb3(src: ByteSource, tr: Tr, progress: Progress, signal: AbortSignal): Promise<Bag> {
  let db: Sqlite
  try {
    db = await Sqlite.open(src)
  } catch (e) {
    throw new PreviewError('db3-not-sqlite', tr('SQLite 데이터베이스가 아닙니다 (rosbag2 .db3 파일은 SQLite입니다).', 'This is not a SQLite database (rosbag2 .db3 files are SQLite).') + ` (${(e as Error).message})`)
  }
  const damaged = (e: unknown) =>
    new PreviewError('db3-damaged', tr('rosbag2 데이터베이스를 읽지 못했습니다. 파일이 잘렸거나 손상되었습니다.', 'The rosbag2 database could not be read: the file is cut short or damaged.') + (e ? ` (${(e as Error).message ?? e})` : ''))
  let tables: Awaited<ReturnType<Sqlite['schema']>>
  try {
    tables = (await db.schema()).filter((t) => t.type === 'table')
  } catch (e) {
    throw damaged(e)
  }
  const table = (name: string) => tables.find((t) => t.name === name)
  const topicsT = table('topics')
  const messagesT = table('messages')
  if (!topicsT || !messagesT)
    throw new PreviewError('db3-not-rosbag2', tr(`SQLite 데이터베이스이지만 rosbag2 형식이 아닙니다 (topics·messages 테이블 없음). 테이블: ${tables.map((t) => t.name).slice(0, 12).join(', ') || '없음'}`, `A SQLite database, but not a rosbag2 bag (no topics and messages tables). Tables: ${tables.map((t) => t.name).slice(0, 12).join(', ') || 'none'}`))
  const notes: Bag['notes'] = []
  if (db.wal) notes.push({ ko: 'WAL 모드 데이터베이스입니다. 옆의 -wal 파일에만 있는 변경 사항은 보이지 않습니다.', en: 'A WAL-mode database: changes still in the -wal file beside it are not shown.' })

  /** Rows of a small table as objects by column name. */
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
  let schemaVersion = 0
  let metadataYaml = ''
  try {
    topicRows = await objects(topicsT)
    const md = table('message_definitions')
    if (md) for (const r of await objects(md)) defs.set(String(r.topic_type), { encoding: String(r.encoding ?? ''), text: String(r.encoded_message_definition ?? '') })
    const sc = table('schema')
    if (sc) {
      const r = (await objects(sc))[0]
      if (r) {
        schemaVersion = Number(r.schema_version ?? 0)
        distro = String(r.ros_distro ?? '')
      }
    }
    const meta = table('metadata')
    if (meta) metadataYaml = String((await objects(meta)).at(-1)?.metadata ?? '')
  } catch (e) {
    throw damaged(e)
  }
  const compressionMode = /compression_mode:\s*(\w+)/i.exec(metadataYaml)?.[1]?.toLowerCase() ?? ''
  const compressionFormat = /compression_format:\s*(\w+)/i.exec(metadataYaml)?.[1]?.toLowerCase() ?? ''

  const topics: Topic[] = []
  const byId = new Map<number, Topic>()
  const builders = new Map<number, TopicBuilder>()
  let missing = 0
  const idlProblems: Parameters<typeof idlNote>[0] = []
  for (const r of topicRows) {
    const type = String(r.type ?? '')
    const def = defs.get(type)
    const fileText = def && def.encoding === 'ros2msg' && def.text ? def.text : null
    const fmt = String(r.serialization_format ?? 'cdr')
    let reg = buildRegistry(type, fileText, true, true)
    let defSource: Topic['defSource'] = reg.complete ? (fileText != null ? 'file' : 'builtin') : 'none'
    if (def && def.encoding === 'ros2idl' && def.text) {
      // ROS 2 IDL definitions (idl.ts); built-in definitions when they use something the decoder cannot read
      const x = idlRegistry(type, def.text, true)
      reg = x.reg
      defSource = x.source
      if (x.problem) idlProblems.push({ topic: String(r.name ?? ''), problem: x.problem, source: x.source })
    }
    const topic: Topic = {
      id: topics.length,
      name: String(r.name ?? ''),
      type,
      key: typeKey(type),
      encoding: fmt === 'cdr' ? 'cdr' : fmt,
      defSource,
      schemaEncoding: def?.encoding || tr('(정의 없음)', '(no definition)'),
      registry: reg,
      times: new Float64Array(0),
      locA: new Float64Array(0),
      locB: new Float64Array(0),
      count: 0,
      extra: []
    }
    if (r.type_description_hash) topic.extra.push(['type_description_hash', String(r.type_description_hash)])
    if (r.offered_qos_profiles) topic.extra.push(['QoS', String(r.offered_qos_profiles).replace(/\s+/g, ' ').slice(0, 300)])
    if (!reg.complete) missing++
    topics.push(topic)
    byId.set(Number(r.id), topic)
    builders.set(Number(r.id), new TopicBuilder())
  }
  const idl = idlNote(idlProblems)
  if (idl) notes.push(idl)
  if (!defs.size)
    notes.push(
      missing
        ? { ko: `이 bag에는 메시지 정의가 없습니다(Humble 이전 형식). 내장 정의로 읽고, 모르는 형식 ${missing}개는 바이트로 보여 줍니다.`, en: `This bag stores no message definitions (written before Iron): common types are read with built-in definitions; ${missing} unknown type(s) are shown as bytes.` }
        : { ko: '이 bag에는 메시지 정의가 없어(Humble 이전 형식) 내장 ROS 2 정의로 읽었습니다.', en: 'This bag stores no message definitions (written before Iron): built-in ROS 2 definitions were used.' }
    )

  // messages: topic_id and timestamp of every row, by leaf page
  const { names, rowidAlias } = columnsOf(messagesT.sql)
  const col = (n: string) => names.indexOf(n)
  const cTopic = col('topic_id')
  const cTime = col('timestamp')
  const cData = col('data')
  if (cTopic < 0 || cTime < 0 || cData < 0) throw damaged(new Error('messages table without topic_id, timestamp or data'))
  const upTo = Math.max(cTopic, cTime) + 1
  let zstdSeen = false
  try {
    const leaves = await db.leaves(messagesT.root, async () => {
      signal.throwIfAborted?.()
      await breathe()
    })
    let last = 0
    const BATCH = 256
    for (let k = 0; k < leaves.length; k += BATCH) {
      signal.throwIfAborted?.()
      const batch = leaves.slice(k, k + BATCH)
      await db.prefetch(batch)
      for (const p of batch) {
        const b = await db.page(p)
        const offs = db.cellOffsets(p, b)
        for (let ci = 0; ci < offs.length; ci++) {
          const c = db.leafCell(b, offs[ci])
          const v = Sqlite.record(c.local, upTo)
          const tid = Number(cTopic === rowidAlias ? c.rowid : v[cTopic])
          const ts = Number(v[cTime])
          builders.get(tid)?.push(ts / 1e9, p, ci)
        }
      }
      if (Date.now() - last > 100) {
        progress(k / leaves.length, tr('메시지 목록 읽는 중', 'Reading the message list'))
        last = Date.now()
        await breathe()
      }
    }
  } catch (e) {
    if ((e as Error)?.name === 'AbortError') throw e
    if (e instanceof SqliteError || e instanceof RangeError) {
      const got = [...builders.values()].reduce((a, b) => a + b.n, 0)
      if (!got) throw damaged(e)
      notes.push({ ko: `메시지 테이블 일부가 손상되어 ${got.toLocaleString()}개까지만 읽었습니다.`, en: `Part of the messages table is damaged: read ${got.toLocaleString()} messages.` })
    } else throw e
  }
  for (const [id, b] of builders) {
    const t = byId.get(id)!
    const f = b.finish()
    Object.assign(t, f, { count: f.times.length })
  }
  const messageCount = topics.reduce((a, t) => a + t.count, 0)
  if (!messageCount) throw new PreviewError('db3-empty', tr('rosbag2 데이터베이스에 메시지가 없습니다.', 'The rosbag2 database holds no messages.'))
  let start = Infinity
  let end = -Infinity
  for (const t of topics)
    if (t.count) {
      start = Math.min(start, t.times[0])
      end = Math.max(end, t.times[t.count - 1])
    }

  async function read(topic: Topic, i: number): Promise<Uint8Array> {
    const p = topic.locA[i]
    const b = await db.page(p)
    const offs = db.cellOffsets(p, b)
    const cell = db.leafCell(b, offs[topic.locB[i]])
    const v = Sqlite.record(await db.payload(cell), cData + 1)
    const data = v[cData]
    if (!(data instanceof Uint8Array)) throw new SqliteError('message data is not a blob')
    if (isZstd(data)) {
      zstdSeen = true
      return decompress('zstd', data, 0)
    }
    return data
  }
  // first message of the first topic: tells whether messages are zstd-compressed
  try {
    const t = topics.find((x) => x.count)
    if (t) await read(t, 0)
  } catch {
    // reported when the message is shown
  }
  return {
    format: 'rosbag2 SQLite (.db3)',
    size: src.size,
    topics,
    start,
    end,
    messageCount,
    compression: compressionMode === 'message' || zstdSeen ? `${compressionFormat || 'zstd'} (${tr('메시지별', 'per message')})` : 'none',
    info: [
      ['ROS 배포판', 'ROS distribution', distro || tr('(기록 안 됨)', '(not recorded)')],
      ['저장 스키마 버전', 'Storage schema version', schemaVersion ? String(schemaVersion) : tr('(없음 — 오래된 형식)', '(none — an old layout)')],
      ['메시지 정의', 'Message definitions', defs.size ? tr(`파일에 있음 (${defs.size}개)`, `in the file (${defs.size})`) : tr('없음 (내장 정의 사용)', 'none (built-in definitions used)')],
      ['SQLite 페이지', 'SQLite pages', `${db.pageCount.toLocaleString()} × ${db.pageSize.toLocaleString()} B`]
    ],
    notes,
    read
  }
}
