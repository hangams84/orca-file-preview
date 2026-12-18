import { assert, mockHost, mount, test } from 'orca/testing'
import * as panel from './panel.tsx'

const file = {
  path: 'models/part.stl',
  name: 'part.stl',
  size: 120 * 2 ** 20,
  ext: 'stl',
  engine: 'mesh',
  engines: [
    { id: 'mesh', available: true, en: 'Built-in mesh decimation → GLB', ko: '내장 메시 단순화 → GLB' },
    { id: 'blender', available: false, reason: 'needs blender', en: 'Blender (headless) → GLB', ko: 'Blender(헤드리스) → GLB' },
    { id: 'hex', available: true, en: 'Hex viewer', ko: '16진수 뷰어' }
  ]
}
const state = (over: Record<string, unknown> = {}) => ({
  workspace: { id: 'w1', name: 'demo', local: true, hostId: 'local' },
  tools: [{ id: 'ffmpeg', path: '/usr/bin/ffmpeg', version: 'ffmpeg version 9', source: 'path' as const }],
  cache: { entries: 2, bytes: 3 * 2 ** 20, maxBytes: 4096 * 2 ** 20 },
  thresholdMB: 50,
  targetMB: 45,
  jobs: [],
  scan: { files: [file], visited: 1234, partial: false, ms: 50, at: 1 },
  ...over
})

test('lists large files, picks an engine and opens a preview', async () => {
  const opened: unknown[] = []
  const host = mockHost({
    requests: {
      'lf.state': () => state(),
      'lf.open': (input) => {
        opened.push(input)
        return { jobId: 'j1' }
      },
      'lf.wait': () => ({ id: 'j1', kind: 'derive', name: 'part.stl', engine: 'mesh', state: 'done', progress: 1, open: '.orca-preview-cache/k/part.preview.glb', outputBytes: 1000, ms: 1200, started: 2 })
    }
  })
  const view = await mount(panel, { host, locale: 'en' })
  assert.match(view.summary().join(" | "), /Large Files/)
  await view.selectRows({ type: 'Table' }, ['models/part.stl'])
  assert.ok(view.find({ type: 'Card' }))
  assert.equal(view.valueOf({ label: 'Engine' }), 'mesh')
  await view.press({ text: 'Open preview' })
  // the request names the workspace the panel shows, so the job stays there if focus moves
  assert.deepEqual(opened, [{ workspaceId: 'w1', path: 'models/part.stl', engine: 'mesh' }])
  assert.ok(view.find({ text: /part\.preview\.glb/ }))
  assert.deepEqual(view.errors, [])
  assert.deepEqual(view.refusals, [])
  await view.unmount()
})

test('Korean UI, remote workspace callout, empty states', async () => {
  const host = mockHost({ requests: { 'lf.state': () => state({ workspace: { id: 'w', name: 'srv', local: false, hostId: 'ssh:x' }, scan: null, cache: null }) } })
  const view = await mount(panel, { host, locale: 'ko-KR' })
  assert.match(view.summary().join(" | "), /대용량 파일/)
  assert.match(view.summary().join(" | "), /원격 워크스페이스/)
  await view.unmount()
  const h2 = mockHost({ requests: { 'lf.state': () => state({ scan: { files: [], visited: 5, partial: false, ms: 1, at: 1 }, tools: [] }) } })
  const v2 = await mount(panel, { host: h2, locale: 'en' })
  assert.match(v2.summary().join(" | "), /Nothing over 50 MB here/)
  await v2.unmount()
  const h3 = mockHost({ requests: { 'lf.state': () => state({ workspace: null }) } })
  const v3 = await mount(panel, { host: h3, locale: 'en' })
  assert.match(v3.summary().join(" | "), /No workspace is focused/)
  await v3.unmount()
})

test('a ROS bag: facts and topics, topic checkboxes, overview or a time window in seconds or percent', async () => {
  const bag = {
    path: 'logs/demo_robot.bag',
    name: 'demo_robot.bag',
    size: 3 * 2 ** 30,
    ext: 'bag',
    engine: 'rosbag',
    engines: [
      { id: 'rosbag', available: true, en: 'Built-in ROS bag → MCAP (overview or time window)', ko: '내장 ROS bag → MCAP(전체 개요 또는 시간 구간)' },
      { id: 'hex', available: true, en: 'Hex viewer', ko: '16진수 뷰어' }
    ]
  }
  const facts = {
    format: 'ROS 1 bag 2.0',
    files: 1,
    size: bag.size,
    compression: 'none',
    indexed: true,
    start: 1704067200,
    end: 1704067500,
    duration: 300,
    messages: 42000,
    bytes: 3 * 2 ** 30,
    notes: [],
    topics: [
      { name: '/imu', type: 'sensor_msgs/Imu', kind: 'other', encoding: 'ros1', count: 30000, bytes: 9e6, hz: 100, start: 0, end: 300 },
      { name: '/camera/image_raw', type: 'sensor_msgs/Image', kind: 'image', encoding: 'ros1', count: 9000, bytes: 8.3e9, hz: 30, start: 0, end: 300 },
      { name: '/points', type: 'sensor_msgs/PointCloud2', kind: 'cloud', encoding: 'ros1', count: 3000, bytes: 9.6e8, hz: 10, start: 0, end: 300 }
    ]
  }
  const opened: unknown[] = []
  const host = mockHost({
    requests: {
      'lf.state': () => state({ scan: { files: [bag], visited: 3, partial: false, ms: 5, at: 1 } }),
      'lf.ros.inspect': () => ({ jobId: 'i1' }),
      'lf.open': (input) => {
        opened.push(input)
        return { jobId: 'j2' }
      },
      'lf.wait': (input) =>
        (input as { jobId: string }).jobId === 'i1'
          ? { id: 'i1', kind: 'inspect', name: bag.name, engine: 'rosbag', state: 'done', progress: 1, info: { ros: facts }, started: 3 }
          : {
              id: 'j2',
              kind: 'derive',
              name: bag.name,
              engine: 'rosbag',
              state: 'done',
              progress: 1,
              open: '.orca-preview-cache/k/demo_robot.overview.mcap',
              outputBytes: 40 * 2 ** 20,
              ms: 9000,
              info: { ros: { mode: 'overview', compression: 'lz4', topics: [{ name: '/camera/image_raw', outType: 'sensor_msgs/CompressedImage', kept: 300, of: 9000, srcHz: 30, outHz: 1, all: false, from: '640×480 rgb8', to: '320×240 PNG' }] } },
              started: 4
            }
    }
  })
  const view = await mount(panel, { host, locale: 'en' })
  await view.selectRows({ type: 'Table' }, ['logs/demo_robot.bag'])
  // the facts are read as soon as the bag is chosen
  assert.ok(view.find({ text: /ROS 1 bag 2\.0/ }))
  assert.ok(JSON.stringify(view.tree()).includes('300.0 s'))
  const topics = view.find({ type: 'Table', label: /Topics/ })!
  assert.deepEqual(view.rowsOf(topics), ['/imu', '/camera/image_raw', '/points'])
  assert.deepEqual(view.valueOf(topics), ['/imu', '/camera/image_raw', '/points'])
  assert.ok(view.find({ text: /Over the 45 MB budget/ }))
  await view.press({ text: 'Open preview' })
  assert.deepEqual(opened.pop(), { workspaceId: 'w1', path: 'logs/demo_robot.bag', engine: 'rosbag', ros: { mode: 'overview' } })
  assert.ok(view.find({ text: /What the preview kept/ }))

  // a window of 10 % to 12 % of the two small topics
  await view.selectRows(topics, ['/imu', '/points'])
  await view.select({ type: 'RadioGroup' }, 'window')
  await view.select({ label: 'Unit' }, '%')
  await view.type({ label: 'Start' }, '10', { replace: true })
  await view.type({ label: 'End' }, '12', { replace: true })
  assert.ok(view.find({ text: /30–36 s · about/ }))
  await view.press({ text: 'Open preview' })
  assert.deepEqual(opened.pop(), { workspaceId: 'w1', path: 'logs/demo_robot.bag', engine: 'rosbag', ros: { mode: 'window', topics: ['/imu', '/points'], start: 30, end: 36 } })
  // the camera in a long window does not fit: the panel says so before anything runs
  await view.selectRows(topics, ['/camera/image_raw'])
  await view.select({ label: 'Unit' }, 's')
  await view.type({ label: 'Start' }, '0', { replace: true })
  await view.type({ label: 'End' }, '120', { replace: true })
  assert.match(view.summary().join(' | '), /fit the 45 MB budget/)
  assert.deepEqual(view.errors, [])
  assert.deepEqual(view.refusals, [])
  await view.unmount()
})
