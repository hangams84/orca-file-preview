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
