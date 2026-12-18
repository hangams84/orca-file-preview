import { assert, test } from 'orca/testing'
import { bytesSource } from '../aimodel/bytes.ts'
import { PreviewError } from '../../core/types.ts'
import { openBag1 } from './bag1.ts'
import { decoderFor } from './decode.ts'
import { openDb3 } from './db3.ts'
import { makeDecoder, type Msg } from './deserialize.ts'
import { lz4Block, lz4Frame, Lz4Error } from './lz4.ts'
import { openMcap } from './mcap.ts'
import { decompress, lastAtOrBefore, type Bag } from './model.ts'
import { buildRegistry, parseBody, splitSections } from './msgdef.ts'
import { decodeProto, parseDescriptorSet } from './protobuf.ts'
import { columnsOf } from './sqlite.ts'
import { EXPECT, FILES, MSGS } from './testdata.ts'
import { numericPaths, getter, defaultFields } from './view/extract.ts'

const b64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))
const tr = (_ko: string, en: string) => en
const noop = () => {}
const signal = new AbortController().signal

/** Typed arrays → plain arrays, recursively (for comparisons with the Python values). */
function plain(v: unknown): unknown {
  if (ArrayBuffer.isView(v)) return Array.from(v as unknown as ArrayLike<number>)
  if (Array.isArray(v)) return v.map(plain)
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, plain(x)]))
  return v
}
const close = (a: unknown, b: unknown): boolean => {
  if (typeof a === 'number' && typeof b === 'number') return a === b || Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(b))
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => close(x, b[i]))
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    const ka = Object.keys(a)
    const kb = Object.keys(b)
    return ka.length === kb.length && kb.every((k) => close((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]))
  }
  return a === b
}
/** Expected values from rosbags: drop the constants (decoders return fields only). */
const fields = (v: unknown): unknown => {
  const { ANSWER: _a, GREETING: _g, ...rest } = v as Record<string, unknown>
  return rest
}
/** rosbags names the ROS1 time fields sec/nanosec; ROS1 decoding gives sec/nsec. */
const ros1Time = (v: unknown): unknown => fields(JSON.parse(JSON.stringify(v).replace(/"nanosec"/g, '"nsec"')))

// ---- LZ4 ---------------------------------------------------------------------------------------------

test('lz4: frames (independent and linked blocks, checksums) and raw blocks decode', () => {
  const text = b64(FILES.lz4Text)
  assert.deepEqual(Array.from(lz4Frame(b64(FILES.lz4Frame))), Array.from(text))
  const three = new Uint8Array(text.length * 3)
  for (let k = 0; k < 3; k++) three.set(text, k * text.length)
  assert.deepEqual(Array.from(lz4Frame(b64(FILES.lz4FrameLinked))), Array.from(three))
  assert.deepEqual(Array.from(lz4Block(b64(FILES.lz4Block), text.length)), Array.from(text))
  assert.deepEqual(Array.from(lz4Frame(b64(FILES.lz4FrameStored)).subarray(0, 8)), EXPECT.lz4Stored)
})

test('lz4: damaged input and the size cap give errors, never a hang', () => {
  const f = b64(FILES.lz4Frame)
  assert.throws(() => lz4Frame(f.subarray(0, f.length - 20)), (e) => e instanceof Lz4Error)
  assert.throws(() => lz4Frame(new TextEncoder().encode('not lz4 at all')), (e) => e instanceof Lz4Error)
  assert.throws(() => lz4Frame(f, 16, 100), (e) => e instanceof Lz4Error)
  // a match reaching back past the start of the output, and one with offset 0
  assert.throws(() => lz4Block(new Uint8Array([0x10, 0x41, 0xff, 0xff, 0x00]), 64), (e) => e instanceof Lz4Error)
  assert.throws(() => lz4Block(new Uint8Array([0x10, 0x41, 0x00, 0x00, 0x00]), 64), (e) => e instanceof Lz4Error)
})

test('decompress: bz2 (the GIMP decoder) and zstd through the shared entry point', () => {
  const text = b64(FILES.lz4Text)
  assert.deepEqual(Array.from(decompress('bz2', b64(FILES.bz2Text), text.length)), Array.from(text))
  assert.equal(decompress('none', text, 0), text)
  assert.throws(() => decompress('brotli', text, 0), /unsupported compression/)
})

// ---- message definitions -------------------------------------------------------------------------

test('msgdef: sections, constants (string constants keep #), arrays, bounds and defaults', () => {
  const secs = splitSections(MSGS.mixed.def2)
  assert.equal(secs[0].kind, 'main')
  assert.ok(secs.some((s) => s.name === 'test_msgs/Inner' || s.name === 'test_msgs/msg/Inner'))
  const d = parseBody('x/Y', "int32 A=1\nstring S=a # b\nfloat64[3] f\nint32[] v\nint16[<=4] b\nstring<=10 s\nuint8 x 5  # a default\nHeader header\n")
  assert.deepEqual(
    d.constants.map((c) => [c.name, c.value]),
    [
      ['A', '1'],
      ['S', 'a # b']
    ]
  )
  assert.deepEqual(
    d.fields.map((f) => [f.name, f.type, f.array, f.length]),
    [
      ['f', 'float64', 'fixed', 3],
      ['v', 'int32', 'var', 0],
      ['b', 'int16', 'var', 0],
      ['s', 'string', 'none', 0],
      ['x', 'uint8', 'none', 0],
      ['header', 'Header', 'none', 0]
    ]
  )
})

test('msgdef: types resolve within their package; Header is std_msgs/Header; missing types are listed', () => {
  const reg = buildRegistry('sensor_msgs/msg/Imu', MSGS.imu.def1, false, false)
  assert.ok(reg.complete)
  assert.equal(reg.rootDef!.fields[0].type, 'std_msgs/Header')
  assert.equal(reg.get('std_msgs/Header')!.fields[1].type, 'time')
  const partial = buildRegistry('a/B', 'a/C c\nOther o\n', false, false)
  assert.deepEqual([...partial.missing].sort(), ['a/C', 'a/Other'])
})

test('msgdef: ROS 2 types without a definition fall back to the built-in set', () => {
  const reg = buildRegistry('sensor_msgs/msg/Imu', null, true)
  assert.ok(reg.complete)
  assert.deepEqual(
    reg.get('std_msgs/Header')!.fields.map((f) => f.name),
    ['stamp', 'frame_id']
  )
  assert.equal(reg.get('builtin_interfaces/Time')!.fields[1].name, 'nanosec')
  assert.ok(!buildRegistry('custom_pkg/msg/Thing', null, true).complete)
})

// ---- ROS1 serialization and CDR --------------------------------------------------------------------

test('ROS1 deserialization matches rosbags for every field shape', () => {
  for (const k of ['mixed', 'imu', 'string'] as const) {
    const m = MSGS[k]
    const reg = buildRegistry(m.type, m.def1, false, false)
    const got = plain(makeDecoder(reg, 'ros1')(b64(m.ros1)))
    assert.ok(close(got, ros1Time(m.value1)), `${k}: ${JSON.stringify(got).slice(0, 300)}`)
  }
})

test('CDR deserialization (little and big endian, alignment) matches rosbags', () => {
  for (const k of ['mixed', 'imu', 'string'] as const) {
    const m = MSGS[k]
    const reg = buildRegistry(m.type, m.def2, true)
    const dec = makeDecoder(reg, 'cdr')
    assert.ok(close(plain(dec(b64(m.cdrLE))), fields(m.value2)), `${k} LE`)
    assert.ok(close(plain(dec(b64(m.cdrBE))), fields(m.value2)), `${k} BE`)
  }
  const mixed = makeDecoder(buildRegistry(MSGS.mixed.type, MSGS.mixed.def2, true), 'cdr')(b64(MSGS.mixed.cdrLE)) as Msg
  assert.equal(mixed.i64, -1234567890123)
  assert.equal(mixed.u64, 9007199254740991)
  assert.ok(mixed.blob instanceof Uint8Array)
  assert.ok(mixed.fixed instanceof Float64Array)
})

test('CDR: truncated or unknown representations fail with a clear error', () => {
  const m = MSGS.imu
  const dec = makeDecoder(buildRegistry(m.type, m.def2, true), 'cdr')
  const bytes = b64(m.cdrLE)
  assert.throws(() => dec(bytes.subarray(0, 40)), /truncated/)
  const pl = bytes.slice()
  pl[1] = 0x03 // PL_CDR
  assert.throws(() => dec(pl), /unsupported CDR/)
})

// ---- protobuf --------------------------------------------------------------------------------------

test('protobuf: FileDescriptorSet names the fields; packed repeated and nested messages decode', () => {
  // FileDescriptorSet { file { package "demo" message_type { name "P" field{name "x" number 1 type DOUBLE}
  //   field{name "v" number 2 label REPEATED type INT32} field{name "s" number 3 type STRING} } } }
  const str = (f: number, s: string) => [(f << 3) | 2, s.length, ...new TextEncoder().encode(s)]
  const msg = (f: number, body: number[]) => [(f << 3) | 2, body.length, ...body]
  const field = (name: string, num: number, type: number, label = 1) => msg(2, [...str(1, name), 3 << 3, num, 4 << 3, label, 5 << 3, type])
  const desc = [...str(1, 'P'), ...field('x', 1, 1), ...field('v', 2, 5, 3), ...field('s', 3, 9)]
  const set = new Uint8Array(msg(1, [...str(2, 'demo'), ...msg(4, desc)]))
  const types = parseDescriptorSet(set)
  assert.ok(types.has('demo.P'))
  const dv = new DataView(new ArrayBuffer(8))
  dv.setFloat64(0, 2.5, true)
  const data = new Uint8Array([(1 << 3) | 1, ...new Uint8Array(dv.buffer), ...msg(2, [1, 2, 0x96, 0x01]), ...str(3, 'hi'), (9 << 3) | 0, 7])
  assert.deepEqual(decodeProto(types, 'demo.P', data), { x: 2.5, v: [1, 2, 150], s: 'hi', 9: 7 })
})

// ---- containers --------------------------------------------------------------------------------------

async function checkBag(bag: Bag, label: string, ros1: boolean): Promise<void> {
  const counts = Object.fromEntries(bag.topics.filter((t) => t.count).map((t) => [t.name, t.count]))
  for (const [k, v] of Object.entries(EXPECT.counts)) assert.equal(counts[k], v, `${label}: ${k}`)
  assert.ok(Math.abs(bag.start - EXPECT.t0) < 1e-6, `${label}: start ${bag.start}`)
  const imu = bag.topics.find((t) => t.name === '/imu')!
  for (let i = 0; i < imu.count; i++) {
    const m = decoderFor(imu)(await bag.read(imu, i)) as Msg
    assert.equal((m.linear_acceleration as Msg).x, i, `${label}: imu #${i}`)
    if (ros1) assert.equal((m.header as Msg).seq, i)
  }
  assert.equal(lastAtOrBefore(imu.times, imu.times[3]), 3)
  const blob = bag.topics.find((t) => t.name === '/blob')!
  const b = decoderFor(blob)(await bag.read(blob, 1)) as Msg
  const data = b.data as Uint8Array
  assert.equal(data.length, 3000, `${label}: blob size`)
  assert.equal(data[2999], (2999 * 7 + 1) & 255)
  const chatter = bag.topics.find((t) => t.name === '/chatter')!
  assert.equal((decoderFor(chatter)(await bag.read(chatter, 2)) as Msg).data, 'msg 2')
}

test('ROS1 bag: indexed (none, bz2, lz4) and without an index (scanned) give the same messages', async () => {
  for (const [k, comp] of [
    ['bag', 'none'],
    ['bagBz2', 'bz2'],
    ['bagLz4', 'lz4'],
    ['bagUnindexed', 'lz4']
  ]) {
    const bag = await openBag1(bytesSource(b64(FILES[k])), tr, noop, signal)
    assert.equal(bag.compression, comp, k)
    assert.equal(bag.notes.length > 0, k === 'bagUnindexed', `${k}: notes ${JSON.stringify(bag.notes)}`)
    await checkBag(bag, k, true)
    assert.equal(bag.topics.find((t) => t.name === '/imu')!.defSource, 'file')
  }
})

test('ROS1 bag: damaged and foreign input is refused with PreviewError', async () => {
  const good = b64(FILES.bag)
  await assert.rejects(openBag1(bytesSource(good.subarray(0, 5000)), tr, noop, signal), (e) => e instanceof PreviewError)
  await assert.rejects(openBag1(bytesSource(new TextEncoder().encode('#ROSBAG V1.2\nxxxxxxxx')), tr, noop, signal), (e) => e instanceof PreviewError && e.message === 'rosbag-v1')
  await assert.rejects(openBag1(bytesSource(new Uint8Array(64)), tr, noop, signal), (e) => e instanceof PreviewError)
  // the index points past the end: falls back to the scan
  const cut = good.subarray(0, good.length - 40)
  const bag = await openBag1(bytesSource(cut), tr, noop, signal)
  assert.ok(bag.messageCount >= 10 && bag.notes.length > 0)
})

test('MCAP: zstd + summary, ROS1-encoded lz4, and without a summary (scanned)', async () => {
  for (const [k, comp, ros1] of [
    ['mcapZstd', 'zstd', false],
    ['mcapLz4Ros1', 'lz4', true],
    ['mcapNoSummary', 'zstd', false]
  ] as const) {
    const bag = await openMcap(bytesSource(b64(FILES[k])), tr, noop, signal)
    assert.equal(bag.compression, comp, k)
    assert.equal(bag.notes.length > 0, k === 'mcapNoSummary', `${k} notes`)
    await checkBag(bag, k, ros1)
  }
  const bag = await openMcap(bytesSource(b64(FILES.mcapZstd)), tr, noop, signal)
  const json = bag.topics.find((t) => t.name === '/json')!
  assert.deepEqual(decoderFor(json)(await bag.read(json, 0)), { speed: 1.5, ok: true })
})

test('MCAP: a damaged file is refused or read up to the damage', async () => {
  const good = b64(FILES.mcapZstd)
  await assert.rejects(openMcap(bytesSource(good.subarray(0, 60)), tr, noop, signal), (e) => e instanceof PreviewError)
  await assert.rejects(openMcap(bytesSource(new Uint8Array(100)), tr, noop, signal), (e) => e instanceof PreviewError && e.message === 'mcap-not-mcap')
  const part = await openMcap(bytesSource(good.subarray(0, Math.floor(good.length * 0.3))), tr, noop, signal)
  assert.ok(part.messageCount > 0 && part.messageCount < 12, `${part.messageCount}`)
  assert.ok(part.notes.some((n) => /cut short or damaged/.test(n.en)))
})

test('rosbag2 .db3: with definitions, and Humble-style without (built-in definitions); overflow pages', async () => {
  const bag = await openDb3(bytesSource(b64(FILES.db3)), tr, noop, signal)
  await checkBag(bag, 'db3', false)
  assert.ok(bag.topics.every((t) => t.defSource === 'file'))
  const humble = await openDb3(bytesSource(b64(FILES.db3Humble)), tr, noop, signal)
  await checkBag(humble, 'db3Humble', false)
  assert.ok(humble.topics.every((t) => t.defSource === 'builtin'))
  assert.ok(humble.notes.some((n) => /built-in/.test(n.en)))
})

test('rosbag2 .db3: other SQLite files and damaged pages are refused clearly', async () => {
  const good = b64(FILES.db3)
  await assert.rejects(openDb3(bytesSource(new TextEncoder().encode('SQLite format 3\u0000' + 'x'.repeat(200))), tr, noop, signal), (e) => e instanceof PreviewError)
  const zeroed = good.slice()
  zeroed.fill(0, 1024)
  await assert.rejects(openDb3(bytesSource(zeroed), tr, noop, signal), (e) => e instanceof PreviewError)
  await assert.rejects(openDb3(bytesSource(new Uint8Array([0x28, 0xb5, 0x2f, 0xfd, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])), tr, noop, signal), (e) => e instanceof PreviewError && e.message === 'db3-not-sqlite')
})

test('sqlite: CREATE TABLE columns and the INTEGER PRIMARY KEY alias', () => {
  assert.deepEqual(columnsOf('CREATE TABLE messages(id INTEGER PRIMARY KEY,topic_id INTEGER NOT NULL,timestamp INTEGER NOT NULL, data BLOB NOT NULL)'), { names: ['id', 'topic_id', 'timestamp', 'data'], rowidAlias: 0 })
  assert.deepEqual(columnsOf('CREATE TABLE "t" ("a b" TEXT, c, PRIMARY KEY (c))').names, ['a b', 'c'])
})

// ---- chart fields --------------------------------------------------------------------------------------

test('chart fields: numeric leaves, getters and per-type defaults', () => {
  const m = makeDecoder(buildRegistry(MSGS.imu.type, MSGS.imu.def2, true), 'cdr')(b64(MSGS.imu.cdrLE))
  const paths = numericPaths(m)
  assert.ok(paths.includes('linear_acceleration.x') && paths.includes('orientation.w'))
  assert.ok(!paths.some((p) => p.startsWith('header')))
  assert.ok(!paths.some((p) => p.startsWith('orientation_covariance')) || paths.includes('orientation_covariance[8]'))
  assert.equal(getter('linear_acceleration.x')(m), 3)
  assert.ok(Number.isNaN(getter('nope.x')(m)))
  assert.deepEqual(defaultFields('sensor_msgs/Imu', paths), ['linear_acceleration.x', 'linear_acceleration.y', 'linear_acceleration.z'])
  const mixed = makeDecoder(buildRegistry(MSGS.mixed.type, MSGS.mixed.def2, true), 'cdr')(b64(MSGS.mixed.cdrLE))
  const mp = numericPaths(mixed)
  assert.ok(mp.includes('fixed[2]') && mp.includes('inners[1].d') && mp.includes('b'))
  assert.equal(getter('inners[1].d')(mixed), -0.25)
})
