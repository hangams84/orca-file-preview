// The worker as Orca runs it, over a mock host whose focused workspace is a temporary folder.
import { assert, mockHost, mountWorker, test } from 'orca/testing'
import { after } from 'node:test'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import * as main from './main.ts'
import { cleanup, tmp } from './test/tmp.ts'
import { demoTopics, writeBag1 } from './test/rosgen.ts'

after(cleanup)

const settings = { thresholdMB: 1, freecadPath: '', blenderPath: '', libreofficePath: '', ffmpegPath: '', kicadCliPath: '' }

function host(path: string, hostId = 'local', other?: string) {
  const extra = other ? [{ id: 'w2', kind: 'folder', name: 'other', path: other, branch: null, hostId: 'local' }] : []
  return mockHost({
    settings,
    results: {
      'workspace.readContext': { workspaceId: 'w1', branch: 'main', displayName: 'demo', terminals: [] },
      'workspace.list': { workspaces: [{ id: 'w1', kind: 'folder', name: 'demo', path, branch: null, hostId }, ...extra], truncated: false },
      'editor.open': { opened: true }
    }
  })
}

test('scans, opens a large log in the Large Text viewer and pages through it', async () => {
  const ws = tmp()
  mkdirSync(join(ws, 'node_modules'))
  writeFileSync(join(ws, 'node_modules', 'skip.log'), Buffer.alloc(2 << 20, 65))
  writeFileSync(join(ws, 'small.txt'), 'hi')
  const lines = Array.from({ length: 60000 }, (_, i) => `2026-01-01 line ${i} ${i % 7 === 0 ? 'WARN' : 'INFO'} lorem ipsum`).join('\n')
  writeFileSync(join(ws, 'big.log'), lines)
  const h = host(ws)
  const w = await mountWorker(main, { host: h })
  const { jobId } = (await w.request('lf.scan', {})) as { jobId: string }
  const job = (await w.request('lf.wait', { jobId })) as { state: string }
  assert.equal(job.state, 'done')
  const state = (await w.request('lf.state', {})) as { scan: { files: { path: string; engine: string }[] }; workspace: { local: boolean } }
  assert.deepEqual(state.scan.files.map((f) => [f.path, f.engine]), [['big.log', 'text']])
  assert.equal(state.workspace.local, true)

  const open = (await w.request('lf.open', { path: 'big.log' })) as { jobId: string }
  const done = (await w.request('lf.wait', { jobId: open.jobId })) as { state: string; open: string; error?: string }
  assert.equal(done.state, 'done', done.error)
  // Orca refuses answers with undefined fields ("non-JSON value"); mountWorker does not
  assert.deepEqual(done, JSON.parse(JSON.stringify(done)))
  assert.match(done.open, /^\.orca-preview-cache\/[0-9a-f]{16}\/big\.log\.lfview$/)
  assert.ok(JSON.stringify(h.callsOf('editor.open')).includes(done.open), JSON.stringify(h.callsOf('editor.open')))
  assert.equal(readFileSync(join(ws, '.orca-preview-cache', '.gitignore'), 'utf8').trim().endsWith('*'), true)
  const ptr = JSON.parse(readFileSync(join(ws, done.open), 'utf8'))
  assert.equal(ptr.mode, 'text')
  assert.ok(!JSON.stringify(ptr).includes(ws.replace(/\\/g, '\\\\')), 'the pointer holds no path')

  const info = (await w.request('lf.text.open', { token: ptr.token })) as { encoding: string; mode: string }
  assert.equal(info.encoding, 'utf-8')
  await w.request('lf.text.index', { token: ptr.token, waitMs: 20000 })
  const page = (await w.request('lf.text.lines', { token: ptr.token, start: 59998, count: 10 })) as { lines: { n: number; text: string }[]; total: number; done: boolean }
  assert.equal(page.total, 60000)
  assert.deepEqual(page.lines.map((l) => l.n), [59998, 59999])
  const s = (await w.request('lf.text.search', { token: ptr.token, searchId: 's1', text: 'warn', max: 50 })) as { hits: number; complete: boolean }
  assert.equal(s.hits, 50)
  assert.ok(w.posts.some((p) => p.event === 'lf.text.hits'))
  const hx = (await w.request('lf.hex', { token: ptr.token, offset: 0, length: 4 })) as { base64: string }
  assert.equal(Buffer.from(hx.base64, 'base64').toString(), '2026')
  await assert.rejects(w.request('lf.text.open', { token: 'f'.repeat(32) }), /not registered/)
  await assert.rejects(w.request('lf.open', { path: '../outside.log' }), /inside the workspace/)
  // a cache clear removes the pointer but keeps .gitignore
  const c = (await w.request('lf.cache.clear', {})) as { removed: number }
  assert.equal(c.removed, 1)
  assert.ok(!existsSync(join(ws, done.open)))
  assert.deepEqual(w.refusals, [])
  await w.deactivate()
})

test('an absolute path outside the workspace derives into the workspace cache (STL → GLB)', async () => {
  const ws = tmp()
  const out = tmp()
  const n = 2000
  const stl = Buffer.alloc(84 + n * 50)
  stl.writeUInt32LE(n, 80)
  for (let i = 0; i < n; i++) for (let k = 0; k < 9; k++) stl.writeFloatLE(Math.sin(i * 9 + k), 84 + i * 50 + 12 + k * 4)
  const src = join(out, 'part.stl')
  writeFileSync(src, stl)
  const h = host(ws)
  const w = await mountWorker(main, { host: h })
  const row = (await w.request('lf.plan', { path: src })) as { engine: string; engines: { id: string }[] }
  assert.equal(row.engine, 'mesh')
  const { jobId } = (await w.request('lf.open', { path: src })) as { jobId: string }
  const r = (await w.request('lf.wait', { jobId })) as unknown as { state: string; open: string; info: { outputTriangles: number }; error?: string }
  assert.equal(r.state, 'done', r.error)
  assert.match(r.open, /^\.orca-preview-cache\/.+\/part\.preview\.glb$/)
  assert.ok(r.info.outputTriangles > 0)
  // the second open comes from the cache
  const again = (await w.request('lf.wait', { jobId: ((await w.request('lf.open', { path: src })) as { jobId: string }).jobId })) as { cached: boolean }
  assert.equal(again.cached, true)
  await w.deactivate()
})

test('remote workspaces are refused with a clear message; runnable files are not opened externally', async () => {
  const w = await mountWorker(main, { host: host('/remote/path', 'ssh:box') })
  const st = (await w.request('lf.state', {})) as { workspace: { local: boolean }; cache: unknown }
  assert.equal(st.workspace.local, false)
  assert.equal(st.cache, null)
  await assert.rejects(w.request('lf.scan', {}), /Remote \(SSH\) workspaces are not supported yet/)
  await w.deactivate()
  const ws = tmp()
  writeFileSync(join(ws, 'x.bat'), 'echo hi')
  const w2 = await mountWorker(main, { host: host(ws) })
  await assert.rejects(w2.request('lf.external', { path: 'x.bat' }), /can run code/)
  await w2.deactivate()
})

test('a request naming a workspace stays there even when another one is focused', async () => {
  const focused = tmp()
  const named = tmp()
  writeFileSync(join(named, 'a.log'), 'line\n'.repeat(1000))
  const h = host(focused, 'local', named)
  const w = await mountWorker(main, { host: h })
  const { jobId } = (await w.request('lf.open', { workspaceId: 'w2', path: 'a.log' })) as { jobId: string }
  const r = (await w.request('lf.wait', { jobId })) as { state: string; open: string; error?: string }
  assert.equal(r.state, 'done', r.error)
  assert.ok(existsSync(join(named, r.open)))
  assert.equal(existsSync(join(focused, '.orca-preview-cache')), false)
  assert.ok(JSON.stringify(h.callsOf('editor.open')).includes('"w2"'))
  await assert.rejects(w.request('lf.open', { workspaceId: 'nope', path: 'a.log' }), /No such workspace/)
  await w.deactivate()
})

test('a ROS bag: facts first (lf.ros.inspect), then an overview and a time window as MCAP', async () => {
  const ws = tmp()
  mkdirSync(join(ws, 'logs'))
  writeBag1(join(ws, 'logs', 'demo_robot.bag'), demoTopics({ seconds: 20, cdr: false, w: 96, h: 72 }))
  const h = host(ws)
  const w = await mountWorker(main, { host: h })
  const row = (await w.request('lf.plan', { path: 'logs/demo_robot.bag' })) as { engine: string; engines: { id: string }[] }
  assert.equal(row.engine, 'rosbag')
  assert.ok(!row.engines.some((e) => e.id === 'rosbag-folder'), 'a lone bag is not a bag folder')
  const { jobId } = (await w.request('lf.ros.inspect', { path: 'logs/demo_robot.bag' })) as { jobId: string }
  const ins = (await w.request('lf.wait', { jobId })) as unknown as { state: string; kind: string; info: { ros: { duration: number; messages: number; topics: { name: string; type: string; count: number; hz: number; bytes: number }[] } }; error?: string }
  assert.equal(ins.state, 'done', ins.error)
  assert.equal(ins.kind, 'inspect')
  assert.deepEqual(ins, JSON.parse(JSON.stringify(ins)))
  assert.equal(ins.info.ros.messages, 2000 + 200 + 100)
  assert.deepEqual(ins.info.ros.topics.map((t) => [t.name, t.type, t.count, Math.round(t.hz)]), [['/imu', 'std_msgs/Float64', 2000, 100], ['/camera/image_raw', 'sensor_msgs/Image', 200, 10], ['/points', 'sensor_msgs/PointCloud2', 100, 5]])

  const open = async (ros: { mode: 'overview' | 'window'; start?: number; end?: number; topics?: string[] }): Promise<{ state: string; open: string; info: { ros: { mode: string; topics: { name: string }[] } }; error?: string; cached?: boolean }> => {
    const { jobId: id } = (await w.request('lf.open', { path: 'logs/demo_robot.bag', ros })) as { jobId: string }
    return (await w.request('lf.wait', { jobId: id })) as never
  }
  const ov = await open({ mode: 'overview' })
  assert.equal(ov.state, 'done', ov.error)
  assert.match(ov.open, /^\.orca-preview-cache\/[0-9a-f]{16}\/demo_robot\.overview\.mcap$/)
  assert.equal(ov.info.ros.mode, 'overview')
  const win = await open({ mode: 'window', start: 2, end: 4.5, topics: ['/imu', '/camera/image_raw'] })
  assert.equal(win.state, 'done', win.error)
  assert.match(win.open, /demo_robot\.t2-4\.5\.2of3\.mcap$/)
  assert.deepEqual(win.info.ros.topics.map((t) => t.name), ['/imu', '/camera/image_raw'])
  assert.equal((await open({ mode: 'overview' })).cached, true)
  assert.ok(JSON.stringify(h.callsOf('editor.open')).includes('demo_robot.t2-4.5.2of3.mcap'))
  await assert.rejects(w.request('lf.open', { path: 'logs/demo_robot.bag', ros: { mode: 'everything' as 'overview' } }), /overview or window/)
  await assert.rejects(w.request('lf.ros.inspect', { path: 'logs/demo_robot.bag', engine: 'hex' }), /Not a ROS bag engine/)
  assert.deepEqual(w.refusals, [])
  await w.deactivate()
})
