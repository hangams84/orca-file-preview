import { assert, test } from 'orca/testing'
import { after } from 'node:test'
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as zlib from 'node:zlib'
import { PreviewCache } from '../cache.ts'
import { derive } from '../derive.ts'
import { plan } from '../planner.ts'
import { CancelledError, MB } from '../util.ts'
import { cleanup, tmp } from '../../test/tmp.ts'
import { demoTopics, sqliteAvailable, T0, timeline, writeBag1, writeDb3, writeMcap2, type GenTopic } from '../../test/rosgen.ts'
import { bagFolderFiles, hasBagFolder, parseMetadata, resolveRosInput } from './inputs.ts'
import { FileSource } from './model.ts'
import { openMcap } from './mcap.ts'
import { readCompressedImage, readImage, readPointCloud2 } from './msgs.ts'
import { derivativeName, deriveRosBag, factsOf, openBag, planOverview, type PlanTopic } from './rosbag.ts'

after(cleanup)

/** Every message of an MCAP file: topic, schema, time, data. */
async function readAll(path: string): Promise<{ topics: { name: string; type: string; encoding: string; schemaEncoding: string; schema: string }[]; msgs: { topic: string; t: bigint; data: Uint8Array }[]; indexed: boolean }> {
  const src = await FileSource.open(path)
  try {
    const r = await openMcap(src)
    const msgs: { topic: string; t: bigint; data: Uint8Array }[] = []
    for await (const m of r.messages(() => true)) msgs.push({ topic: r.topics[m.topic].name, t: m.logTime, data: m.data.slice() })
    return { topics: r.topics.map((t) => ({ name: t.name, type: t.type, encoding: t.encoding, schemaEncoding: t.schemaEncoding, schema: new TextDecoder().decode(t.schemaData) })), msgs, indexed: r.indexed }
  } finally {
    await src.close()
  }
}

const sec = (s: number): bigint => T0 + BigInt(Math.round(s * 1e9))

/** The window [a, b] s of the generated topics, byte for byte, in the order a reader yields per topic. */
function expectWindow(topics: GenTopic[], a: number, b: number): Map<string, string[]> {
  const out = new Map<string, string[]>()
  for (const [c, m] of timeline(topics)) if (m.t >= sec(a) && m.t <= sec(b)) out.set(topics[c].name, [...(out.get(topics[c].name) ?? []), Buffer.from(m.data).toString('base64')])
  return out
}
function byTopic(msgs: { topic: string; data: Uint8Array }[]): Map<string, string[]> {
  const out = new Map<string, string[]>()
  for (const m of msgs) out.set(m.topic, [...(out.get(m.topic) ?? []), Buffer.from(m.data).toString('base64')])
  return out
}

test('ROS 1 bag (indexed, uncompressed and lz4, and without an index): facts, overview, window', async () => {
  const d = tmp()
  const topics = demoTopics({ seconds: 20, cdr: false })
  const total = topics.reduce((a, t) => a + t.msgs.reduce((x, m) => x + m.data.length, 0), 0)
  for (const [name, o] of [
    ['plain.bag', { compression: 'none' as const }],
    ['lz4.bag', { compression: 'lz4' as const }],
    ['crashed.bag', { compression: 'lz4' as const, index: false }]
  ] as const) {
    const p = join(d, name)
    writeBag1(p, topics, o)
    const bag = await openBag([p])
    const f = factsOf(bag)
    await bag.close()
    assert.equal(f.indexed, name !== 'crashed.bag', name)
    assert.deepEqual(f.topics.map((t) => [t.name, t.count]), [['/imu', 2000], ['/camera/image_raw', 200], ['/points', 100]])
    assert.ok(Math.abs(f.duration - 19.99) < 0.02, String(f.duration))
    assert.ok(Math.abs(f.topics[1].hz - 10) < 0.01)
    // byte estimates from the index are close to the real data size
    assert.ok(Math.abs(f.bytes - total) / total < 0.02, `${f.bytes} vs ${total}`)

    // overview at a quarter of the data: every topic covers the whole duration
    const budget = Math.round(total / 4)
    const out = join(d, `out-${name}`)
    mkdirSync(out)
    const r = await deriveRosBag([p], 'demo', { mode: 'overview' }, out, budget, () => {})
    assert.equal(r.name, 'demo.overview.mcap')
    assert.ok(r.bytes <= budget, `${r.bytes} > ${budget}`)
    const back = await readAll(join(out, r.name))
    assert.equal(back.indexed, true)
    for (const t of ['/imu', '/camera/image_raw', '/points']) {
      const ts = back.msgs.filter((m) => m.topic === t).map((m) => m.t)
      assert.ok(ts.length >= 5, `${t}: ${ts.length}`)
      assert.ok(Number(ts.at(-1)! - ts[0]) / 1e9 > 17, `${t} covers ${Number(ts.at(-1)! - ts[0]) / 1e9} s`)
    }
    // the small topic stays whole; ROS 1 encoding and ros1msg schemas are kept
    assert.equal(back.msgs.filter((m) => m.topic === '/imu').length, 2000)
    const imu = back.topics.find((t) => t.name === '/imu')!
    assert.deepEqual([imu.encoding, imu.schemaEncoding, imu.schema], ['ros1', 'ros1msg', 'float64 data'])
    const cam = r.report.topics.find((t) => t.name === '/camera/image_raw')!
    const camOut = back.topics.find((t) => t.name === '/camera/image_raw')!
    const frame = back.msgs.find((m) => m.topic === '/camera/image_raw')!.data
    if (camOut.type === 'sensor_msgs/CompressedImage') {
      assert.match(camOut.schema, /MSG: std_msgs\/Header/)
      const ci = readCompressedImage(frame, false)
      assert.equal(ci.format, 'png')
      assert.deepEqual(Array.from(ci.data.subarray(1, 4)), [0x50, 0x4e, 0x47])
      assert.equal(ci.header.frameId, 'camera')
    } else assert.equal(readImage(frame, false).encoding, 'rgb8')
    assert.ok(cam.kept < 200 || cam.to, JSON.stringify(cam))

    // window 5–7 s: byte for byte
    const w = await deriveRosBag([p], 'demo', { mode: 'window', start: 5, end: 7 }, out, 45 * MB, () => {})
    assert.equal(w.name, 'demo.t5-7.mcap')
    const wb = await readAll(join(out, w.name))
    assert.deepEqual(byTopic(wb.msgs), expectWindow(topics, 5, 7))
    assert.ok(wb.msgs.every((m) => m.t >= sec(5) && m.t <= sec(7)))
  }
})

test('MCAP (ROS 2 CDR): point clouds lose points, images stay CDR, topics can be left out', async () => {
  const d = tmp()
  const topics = demoTopics({ seconds: 30, cdr: true, points: 6000, cloudHz: 10 })
  const p = join(d, 'demo.mcap')
  await writeMcap2(p, topics, 'zstd')
  const bag = await openBag([p])
  const f = factsOf(bag)
  await bag.close()
  assert.equal(f.format, 'MCAP')
  const budget = Math.round(f.bytes / 10)
  const r = await deriveRosBag([p], 'demo', { mode: 'overview', topics: ['/imu', '/points'] }, d, budget, () => {})
  assert.equal(r.name, 'demo.overview.2of3.mcap')
  const back = await readAll(join(d, r.name))
  assert.deepEqual(back.topics.map((t) => t.name).sort(), ['/imu', '/points'])
  const pts = back.topics.find((t) => t.name === '/points')!
  assert.deepEqual([pts.type, pts.encoding, pts.schemaEncoding], ['sensor_msgs/msg/PointCloud2', 'cdr', 'ros2msg'])
  const cloud = readPointCloud2(back.msgs.find((m) => m.topic === '/points')!.data, true)
  const rep = r.report.topics.find((t) => t.name === '/points')!
  assert.ok(cloud.width < 6000 || rep.kept < 300, `${cloud.width} points, ${rep.kept} clouds`)
  assert.equal(cloud.width * cloud.pointStep, cloud.data.length)
  assert.equal(cloud.fields.map((x) => x.name).join(), 'x,y,z')
  assert.ok(r.bytes <= budget)
})

test('a window that does not fit stops with a suggestion', async () => {
  const d = tmp()
  const topics = demoTopics({ seconds: 10, cdr: true, w: 160, h: 120 })
  const p = join(d, 'w.mcap')
  await writeMcap2(p, topics, 'none')
  await assert.rejects(
    deriveRosBag([p], 'w', { mode: 'window', start: 0, end: 10 }, d, 1 * MB, () => {}),
    (e) => /shorter window \(for example 0–\d/.test((e as Error).message) && /\/camera\/image_raw/.test((e as Error).message)
  )
  assert.deepEqual(readdirSync(d).filter((n) => n.endsWith('.mcap') && n !== 'w.mcap'), [])
})

test('cancelling stops the job', async () => {
  const d = tmp()
  const p = join(d, 'c.bag')
  writeBag1(p, demoTopics({ seconds: 20, cdr: false }))
  const ac = new AbortController()
  let n = 0
  await assert.rejects(
    deriveRosBag([p], 'c', { mode: 'window', start: 0, end: 20 }, d, 45 * MB, () => {
      if (++n === 3) ac.abort()
    }, ac.signal),
    (e) => e instanceof CancelledError
  )
})

test('rosbag2 .db3: Humble without definitions gets built-in ros2msg schemas; splits merge; .db3.zstd', async () => {
  if (!sqliteAvailable()) return // node:sqlite (Node 22.13+) writes the test bags
  const d = tmp()
  const topics = demoTopics({ seconds: 12, cdr: true })
  // a bag folder with two splits and metadata.yaml
  const bagDir = join(d, 'demo_robot_bag')
  mkdirSync(bagDir)
  const first = topics.map((t) => ({ ...t, msgs: t.msgs.filter((m) => m.t < sec(6)) }))
  const second = topics.map((t) => ({ ...t, msgs: t.msgs.filter((m) => m.t >= sec(6)) }))
  writeDb3(join(bagDir, 'demo_robot_bag_0.db3'), first, { humble: true })
  writeDb3(join(bagDir, 'demo_robot_bag_1.db3'), second, { humble: true })
  writeFileSync(
    join(bagDir, 'metadata.yaml'),
    'rosbag2_bagfile_information:\n  version: 5\n  storage_identifier: sqlite3\n  relative_file_paths:\n    - demo_robot_bag_0.db3\n    - demo_robot_bag_1.db3\n  compression_format: ""\n  compression_mode: ""\n'
  )
  assert.deepEqual(parseMetadata(readFileSync(join(bagDir, 'metadata.yaml'), 'utf8')).files, ['demo_robot_bag_0.db3', 'demo_robot_bag_1.db3'])
  assert.equal(hasBagFolder(join(bagDir, 'demo_robot_bag_1.db3')), true)
  assert.equal(hasBagFolder(join(bagDir, 'metadata.yaml')), true)
  // the planner offers the folder first, and the single file too
  const pl = plan({ name: join(bagDir, 'demo_robot_bag_0.db3'), size: 1, tools: {}, bagFolder: true })
  assert.deepEqual(pl.choices.slice(0, 2).map((c) => c.id), ['rosbag-folder', 'rosbag'])
  assert.deepEqual(plan({ name: join(bagDir, 'metadata.yaml'), size: 1, tools: {}, bagFolder: true }).engine, 'rosbag-folder')
  assert.deepEqual(plan({ name: 'x.db3', size: 1, tools: {} }).engine, 'rosbag')
  const inp = resolveRosInput(join(bagDir, 'metadata.yaml'), true)
  assert.deepEqual([inp.label, inp.files.length], ['demo_robot_bag', 2])

  const bag = await openBag(inp.files)
  const f = factsOf(bag)
  await bag.close()
  assert.equal(f.files, 2)
  assert.deepEqual(f.topics.map((t) => t.count), [1200, 120, 60])
  const r = await deriveRosBag(inp.files, inp.label, { mode: 'window', start: 5, end: 7 }, d, 45 * MB, () => {})
  const back = await readAll(join(d, r.name))
  assert.deepEqual(byTopic(back.msgs), expectWindow(topics, 5, 7))
  const cam = back.topics.find((t) => t.name === '/camera/image_raw')!
  // File Preview treats an empty ros2msg schema as a type without fields: the built-ins are written instead
  assert.equal(cam.schemaEncoding, 'ros2msg')
  assert.match(cam.schema, /^std_msgs\/Header header\n/)
  assert.match(cam.schema, /MSG: builtin_interfaces\/msg\/Time\n/)

  // whole-file zstd (rosbag2 "file" compression), through derive() and the preview cache
  const z = (zlib as unknown as { zstdCompressSync?: (b: Uint8Array) => Buffer }).zstdCompressSync
  if (z) {
    const zp = join(d, 'single.db3.zstd')
    writeFileSync(zp, z(readFileSync(join(bagDir, 'demo_robot_bag_0.db3'))))
    const ws = tmp()
    const cache = new PreviewCache(ws, 1024 * MB)
    const res = await derive(zp, 'rosbag', { ros: { mode: 'overview' } }, { cache, tools: {}, settings: { budget: 45 * MB, maxTriangles: 1e6, timeoutMs: 60000 }, progress: () => {}, pointer: async () => '' })
    assert.match(res.open, /^\.orca-preview-cache\/[0-9a-f]{16}\/single\.overview\.mcap$/)
    assert.ok(cache.entries().some((e) => e.engine === 'ros-unzstd'))
    const again = await derive(zp, 'rosbag', { ros: { mode: 'overview' } }, { cache, tools: {}, settings: { budget: 45 * MB, maxTriangles: 1e6, timeoutMs: 60000 }, progress: () => {}, pointer: async () => '' })
    assert.equal(again.cached, true)
    const win = await derive(zp, 'rosbag', { ros: { mode: 'window', start: 1, end: 2 } }, { cache, tools: {}, settings: { budget: 45 * MB, maxTriangles: 1e6, timeoutMs: 60000 }, progress: () => {}, pointer: async () => '' })
    assert.equal(win.cached, false)
    assert.match(win.open, /single\.t1-2\.mcap$/)
  }
})

test('the overview plan: small topics whole, a floor for every topic, images and clouds reduced', () => {
  const ts: PlanTopic[] = [
    { kind: 'other', count: 100000, bytes: 100000 * 300, span: 1000e9, rewritable: true, cdr: false },
    { kind: 'other', count: 10, bytes: 10 * 200, span: 1000e9, rewritable: true, cdr: false },
    { kind: 'image', count: 30000, bytes: 30000 * 921600, span: 1000e9, rewritable: true, cdr: false },
    { kind: 'compressed', count: 30000, bytes: 30000 * 60000, span: 1000e9, rewritable: true, cdr: false },
    { kind: 'cloud', count: 10000, bytes: 10000 * 480000, span: 1000e9, rewritable: true, cdr: false }
  ]
  const usable = 40 * MB
  const p = planOverview(ts, [true, true, true, true, true], usable)
  assert.ok(p.every((x) => x.include && x.alloc > 0))
  assert.equal(p[1].all, true)
  assert.ok(p[0].alloc <= 0.4 * usable + 1)
  assert.ok(p.reduce((a, x) => a + x.alloc, 0) <= usable * 1.0001)
  // every large topic gets at least its share of the floor
  for (const i of [2, 3, 4]) assert.ok(p[i].alloc >= (0.25 * (usable - p[0].alloc - p[1].alloc)) / 3 - 1, `${i}: ${p[i].alloc}`)
  // without probes images and clouds are thinned only
  assert.deepEqual([p[2].scale, p[2].png, p[4].stride], [1, false, 1])
  const off = planOverview(ts, [true, false, true, false, false], usable)
  assert.deepEqual(off.map((x) => x.include), [true, false, true, false, false])
  // everything fits: everything whole
  const small = planOverview(ts.slice(0, 2), [true, true], usable)
  assert.deepEqual(small.map((x) => x.all), [true, true])
})

test('the repository samples (rosbags and mcap writers) derive and read back', async () => {
  const dir = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..', 'samples', 'ros')
  if (!existsSync(dir)) return // the plugin published on its own has no samples folder
  const out = tmp()
  for (const name of readdirSync(dir).filter((n) => /\.(bag|mcap|db3)$/.test(n))) {
    const p = join(dir, name)
    const r = await deriveRosBag([p], name.replace(/\.\w+$/, ''), { mode: 'overview' }, out, Math.round(statSync(p).size / 3), () => {})
    const back = await readAll(join(out, r.name))
    const bag = await openBag([p])
    const n = bag.topics.length
    await bag.close()
    assert.equal(back.topics.length, n, name)
    assert.ok(back.msgs.length > 100, `${name}: ${back.msgs.length}`)
    // Humble bags have no definitions in the file: the output carries built-in ones
    if (/humble/.test(name)) assert.ok(back.topics.filter((t) => t.encoding === 'cdr').every((t) => t.schema.length > 0 || t.schemaEncoding === 'ros2idl'), name)
  }
  assert.deepEqual(bagFolderFiles(dir).length > 0, true)
})

test('derived names: mode, window rounded to 0.1 s, topics kept of all', () => {
  assert.equal(derivativeName('demo', { mode: 'overview' }, 4, 4), 'demo.overview.mcap')
  assert.equal(derivativeName('demo', { mode: 'overview' }, 2, 4), 'demo.overview.2of4.mcap')
  assert.equal(derivativeName('demo', { mode: 'window' }, 4, 4, [120, 300]), 'demo.t120-300.mcap')
  // a window clamped to a duration of 74.99 s reads 75, not 75.0
  assert.equal(derivativeName('demo', { mode: 'window' }, 3, 4, [0, 74.99]), 'demo.t0-75.3of4.mcap')
  assert.equal(derivativeName('demo', { mode: 'window' }, 4, 4, [2.04, 4.5]), 'demo.t2-4.5.mcap')
})
