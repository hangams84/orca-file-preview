// Synthetic ROS logs for the tests: a ROS 1 bag writer (chunks, index, optional lz4), MCAP through the
// worker's own writer, and rosbag2 SQLite files through Node's node:sqlite when this Node has it.
// A demo robot with an IMU-like float topic, a small camera and a point cloud; nothing recorded.
import { writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { lz4CompressFrame } from '../lib/ros/lz4.ts'
import { McapWriter } from '../lib/ros/mcapwrite.ts'
import { builtinRos2Text } from '../lib/ros/msgdef.ts'
import { writeImage, writePointCloud2, type Header } from '../lib/ros/msgs.ts'

export const T0 = 1_704_067_200_000_000_000n // 2024-01-01 00:00:00 UTC

export interface GenMsg {
  t: bigint
  data: Uint8Array
}

export interface GenTopic {
  name: string
  type: string
  /** ROS 1 definition text. */
  def: string
  md5: string
  msgs: GenMsg[]
}

const ROS1_HEADER = '\n================================================================================\nMSG: std_msgs/Header\nuint32 seq\ntime stamp\nstring frame_id\n'
const DEFS: Record<string, string> = {
  'std_msgs/Float64': 'float64 data',
  'sensor_msgs/Image': 'Header header\nuint32 height\nuint32 width\nstring encoding\nuint8 is_bigendian\nuint32 step\nuint8[] data' + ROS1_HEADER,
  'sensor_msgs/PointCloud2':
    'Header header\nuint32 height\nuint32 width\nPointField[] fields\nbool is_bigendian\nuint32 point_step\nuint32 row_step\nuint8[] data\nbool is_dense' +
    ROS1_HEADER +
    '================================================================================\nMSG: sensor_msgs/PointField\nuint8 INT8=1\nuint8 UINT8=2\nuint8 INT16=3\nuint8 UINT16=4\nuint8 INT32=5\nuint8 UINT32=6\nuint8 FLOAT32=7\nuint8 FLOAT64=8\nstring name\nuint32 offset\nuint8 datatype\nuint32 count\n'
}

function f64(v: number, cdr: boolean): Uint8Array {
  const b = new Uint8Array(cdr ? 12 : 8)
  const dv = new DataView(b.buffer)
  if (cdr) b.set([0, 1, 0, 0])
  dv.setFloat64(cdr ? 4 : 0, v, true)
  return b
}

function header(t: bigint, seq: number, frameId: string): Header {
  return { seq, sec: Number(t / 1_000_000_000n), nsec: Number(t % 1_000_000_000n), frameId }
}

/** A moving colour pattern, `w`×`h` rgb8. */
function pattern(w: number, h: number, k: number): Uint8Array {
  const d = new Uint8Array(w * h * 3)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 3
      d[o] = (x * 4 + k * 3) & 255
      d[o + 1] = (y * 4 + k) & 255
      d[o + 2] = ((x ^ y) + k * 7) & 255
    }
  return d
}

/** The demo robot: `seconds` long, /imu (float) at `imuHz`, /camera/image_raw `w`×`h` at `camHz`,
 *  /points (n points xyz float32) at `cloudHz`. */
export function demoTopics(o: { seconds: number; imuHz?: number; camHz?: number; cloudHz?: number; w?: number; h?: number; points?: number; cdr: boolean }): GenTopic[] {
  const { seconds, cdr } = o
  const imuHz = o.imuHz ?? 100
  const camHz = o.camHz ?? 10
  const cloudHz = o.cloudHz ?? 5
  const w = o.w ?? 64
  const h = o.h ?? 48
  const n = o.points ?? 2000
  const ns = (hz: number, i: number): bigint => T0 + BigInt(Math.round((i / hz) * 1e9))
  const imu: GenMsg[] = []
  for (let i = 0; i < seconds * imuHz; i++) imu.push({ t: ns(imuHz, i), data: f64(Math.sin(i / 50), cdr) })
  const cam: GenMsg[] = []
  for (let i = 0; i < seconds * camHz; i++) {
    const t = ns(camHz, i)
    cam.push({ t, data: writeImage({ header: header(t, i, 'camera'), height: h, width: w, encoding: 'rgb8', isBigendian: 0, step: w * 3, data: pattern(w, h, i) }, cdr) })
  }
  const cloud: GenMsg[] = []
  for (let i = 0; i < seconds * cloudHz; i++) {
    const t = ns(cloudHz, i)
    const data = new Uint8Array(n * 16)
    const dv = new DataView(data.buffer)
    for (let p = 0; p < n; p++) {
      const a = (p / n) * Math.PI * 2
      dv.setFloat32(p * 16, Math.cos(a) * 5, true)
      dv.setFloat32(p * 16 + 4, Math.sin(a) * 5, true)
      dv.setFloat32(p * 16 + 8, Math.sin(a * 7 + i / 10), true)
    }
    const fields = ['x', 'y', 'z'].map((name, k) => ({ name, offset: k * 4, datatype: 7, count: 1 }))
    cloud.push({ t, data: writePointCloud2({ header: header(t, i, 'lidar'), height: 1, width: n, fields, isBigendian: false, pointStep: 16, rowStep: n * 16, data, isDense: true }, cdr) })
  }
  const type = (t: string): string => (cdr ? t.replace('/', '/msg/') : t)
  return [
    { name: '/imu', type: type('std_msgs/Float64'), def: DEFS['std_msgs/Float64'], md5: 'fdb28210bfa9d7c91146260178d9a584', msgs: imu },
    { name: '/camera/image_raw', type: type('sensor_msgs/Image'), def: DEFS['sensor_msgs/Image'], md5: '060021388200f6f0f447d0fcd9c64743', msgs: cam },
    { name: '/points', type: type('sensor_msgs/PointCloud2'), def: DEFS['sensor_msgs/PointCloud2'], md5: '1158d486dd51d683ce2f1be655c3c181', msgs: cloud }
  ]
}

/** All messages of the topics in time order: [topic index, message]. */
export function timeline(topics: GenTopic[]): [number, GenMsg][] {
  return topics.flatMap((t, i) => t.msgs.map((m) => [i, m] as [number, GenMsg])).sort((a, b) => (a[1].t < b[1].t ? -1 : a[1].t > b[1].t ? 1 : a[0] - b[0]))
}

// ---- ROS 1 bag -------------------------------------------------------------------------------

const te = new TextEncoder()
function field(name: string, value: Uint8Array): Uint8Array {
  const n = te.encode(name + '=')
  const b = new Uint8Array(4 + n.length + value.length)
  new DataView(b.buffer).setUint32(0, n.length + value.length, true)
  b.set(n, 4)
  b.set(value, 4 + n.length)
  return b
}
const u8 = (v: number): Uint8Array => Uint8Array.of(v)
function u32(v: number): Uint8Array {
  const b = new Uint8Array(4)
  new DataView(b.buffer).setUint32(0, v, true)
  return b
}
function u64(v: number): Uint8Array {
  const b = new Uint8Array(8)
  new DataView(b.buffer).setBigUint64(0, BigInt(v), true)
  return b
}
function time(t: bigint): Uint8Array {
  const b = new Uint8Array(8)
  const dv = new DataView(b.buffer)
  dv.setUint32(0, Number(t / 1_000_000_000n), true)
  dv.setUint32(4, Number(t % 1_000_000_000n), true)
  return b
}
const concat = (parts: Uint8Array[]): Uint8Array => {
  const out = new Uint8Array(parts.reduce((a, p) => a + p.length, 0))
  let o = 0
  for (const p of parts) {
    out.set(p, o)
    o += p.length
  }
  return out
}
function rec(fields: Uint8Array[], data: Uint8Array): Uint8Array {
  const h = concat(fields)
  return concat([u32(h.length), h, u32(data.length), data])
}
const connRec = (id: number, t: GenTopic): Uint8Array =>
  rec([field('op', u8(7)), field('conn', u32(id)), field('topic', te.encode(t.name))], concat([field('topic', te.encode(t.name)), field('type', te.encode(t.type)), field('md5sum', te.encode(t.md5)), field('message_definition', te.encode(t.def)), field('callerid', te.encode('/demo_robot'))]))

/** Writes a ROS 1 bag v2.0. `index: false` leaves out the index (as a recorder that crashed). */
export function writeBag1(path: string, topics: GenTopic[], o: { chunkSize?: number; compression?: 'none' | 'lz4'; index?: boolean } = {}): void {
  const chunkSize = o.chunkSize ?? 64 * 1024
  const parts: Uint8Array[] = [te.encode('#ROSBAG V2.0\n')]
  let pos = 13
  const headerAt = parts.length
  parts.push(new Uint8Array(0)) // the bag header, filled in at the end
  pos += 4096
  const infos: { pos: number; start: bigint; end: bigint; counts: Map<number, number> }[] = []
  const seen = new Set<number>()
  let buf: Uint8Array[] = []
  let bufLen = 0
  let idx = new Map<number, { t: bigint; off: number }[]>()
  let start = -1n
  let end = 0n
  const flush = (): void => {
    if (!bufLen) return
    const raw = concat(buf)
    const comp = o.compression === 'lz4' ? 'lz4' : 'none'
    const body = comp === 'lz4' ? lz4CompressFrame(raw) : raw
    const chunk = rec([field('op', u8(5)), field('compression', te.encode(comp)), field('size', u32(raw.length))], body)
    infos.push({ pos, start, end, counts: new Map([...idx].map(([c, e]) => [c, e.length])) })
    parts.push(chunk)
    pos += chunk.length
    for (const [c, entries] of idx) {
      const r = rec([field('op', u8(4)), field('ver', u32(1)), field('conn', u32(c)), field('count', u32(entries.length))], concat(entries.map((e) => concat([time(e.t), u32(e.off)]))))
      parts.push(r)
      pos += r.length
    }
    buf = []
    bufLen = 0
    idx = new Map()
    start = -1n
    end = 0n
  }
  for (const [c, m] of timeline(topics)) {
    if (!seen.has(c)) {
      seen.add(c)
      const cr = connRec(c, topics[c])
      buf.push(cr)
      bufLen += cr.length
    }
    const r = rec([field('op', u8(2)), field('conn', u32(c)), field('time', time(m.t))], m.data)
    const list = idx.get(c) ?? []
    list.push({ t: m.t, off: bufLen })
    idx.set(c, list)
    buf.push(r)
    bufLen += r.length
    if (start < 0n) start = m.t
    end = m.t
    if (bufLen >= chunkSize) flush()
  }
  flush()
  const indexPos = pos
  if (o.index !== false) {
    topics.forEach((t, c) => parts.push(connRec(c, t)))
    for (const ci of infos)
      parts.push(rec([field('op', u8(6)), field('ver', u32(1)), field('chunk_pos', u64(ci.pos)), field('start_time', time(ci.start)), field('end_time', time(ci.end)), field('count', u32(ci.counts.size))], concat([...ci.counts].map(([c, n]) => concat([u32(c), u32(n)])))))
  }
  const hdr = rec([field('op', u8(3)), field('index_pos', u64(o.index === false ? 0 : indexPos)), field('conn_count', u32(topics.length)), field('chunk_count', u32(infos.length))], new Uint8Array(0))
  const padded = new Uint8Array(4096)
  padded.set(hdr)
  // the padding is the header record's data: fix its data length
  const hl = new DataView(hdr.buffer, hdr.byteOffset).getUint32(0, true)
  new DataView(padded.buffer).setUint32(4 + hl, 4096 - 8 - hl, true)
  padded.fill(0x20, 8 + hl)
  parts[headerAt] = padded
  writeFileSync(path, concat(parts))
}

// ---- MCAP (ROS 2, CDR) -------------------------------------------------------------------------

export async function writeMcap2(path: string, topics: GenTopic[], compression: 'lz4' | 'zstd' | 'none' = 'lz4'): Promise<void> {
  const w = await McapWriter.create(path, { profile: 'ros2', library: 'test', compression, chunkSize: 128 * 1024 })
  const ch = topics.map((t) => w.addChannel({ topic: t.name, messageEncoding: 'cdr', schemaId: w.addSchema({ name: t.type, encoding: 'ros2msg', data: te.encode(builtinRos2Text(t.type) ?? '') }), metadata: {} }))
  for (const [c, m] of timeline(topics)) await w.add(ch[c], m.t, m.t, m.data)
  await w.finish()
}

// ---- rosbag2 SQLite ------------------------------------------------------------------------------

type Db = { exec: (sql: string) => void; prepare: (sql: string) => { run: (...a: unknown[]) => unknown }; close: () => void }
let sqliteCtor: (new (path: string) => Db) | null | undefined

/** node:sqlite's DatabaseSync, or null when this Node has none (the db3 tests are skipped then). */
export function sqliteAvailable(): boolean {
  if (sqliteCtor === undefined) {
    try {
      sqliteCtor = (createRequire(import.meta.url)('node:sqlite') as { DatabaseSync: new (p: string) => Db }).DatabaseSync
    } catch {
      sqliteCtor = null
    }
  }
  return !!sqliteCtor
}

/** Writes a rosbag2 .db3: `humble` leaves out message_definitions (type names only). */
export function writeDb3(path: string, topics: GenTopic[], o: { humble?: boolean; distro?: string } = {}): void {
  if (!sqliteAvailable()) throw new Error('node:sqlite is not available')
  const db = new sqliteCtor!(path)
  db.exec('PRAGMA page_size=4096; PRAGMA journal_mode=DELETE;')
  if (o.humble) {
    db.exec('CREATE TABLE topics(id INTEGER PRIMARY KEY, name TEXT NOT NULL, type TEXT NOT NULL, serialization_format TEXT NOT NULL, offered_qos_profiles TEXT NOT NULL)')
  } else {
    db.exec('CREATE TABLE schema(schema_version INTEGER PRIMARY KEY, ros_distro TEXT NOT NULL)')
    db.prepare('INSERT INTO schema VALUES (?, ?)').run(4, o.distro ?? 'jazzy')
    db.exec('CREATE TABLE topics(id INTEGER PRIMARY KEY, name TEXT NOT NULL, type TEXT NOT NULL, serialization_format TEXT NOT NULL, offered_qos_profiles TEXT NOT NULL, type_description_hash TEXT NOT NULL)')
    db.exec('CREATE TABLE message_definitions(id INTEGER PRIMARY KEY, topic_type TEXT NOT NULL, encoding TEXT NOT NULL, encoded_message_definition TEXT NOT NULL, type_description_hash TEXT NOT NULL)')
  }
  db.exec('CREATE TABLE messages(id INTEGER PRIMARY KEY, topic_id INTEGER NOT NULL, timestamp INTEGER NOT NULL, data BLOB NOT NULL)')
  const it = o.humble ? db.prepare('INSERT INTO topics VALUES (?, ?, ?, ?, ?)') : db.prepare('INSERT INTO topics VALUES (?, ?, ?, ?, ?, ?)')
  topics.forEach((t, i) => (o.humble ? it.run(i + 1, t.name, t.type, 'cdr', '') : it.run(i + 1, t.name, t.type, 'cdr', '', '')))
  if (!o.humble) {
    const md = db.prepare('INSERT INTO message_definitions VALUES (?, ?, ?, ?, ?)')
    topics.forEach((t, i) => md.run(i + 1, t.type, 'ros2msg', builtinRos2Text(t.type) ?? '', ''))
  }
  const ins = db.prepare('INSERT INTO messages (topic_id, timestamp, data) VALUES (?, ?, ?)')
  db.exec('BEGIN')
  for (const [c, m] of timeline(topics)) ins.run(c + 1, m.t, m.data)
  db.exec('COMMIT')
  db.close()
}
