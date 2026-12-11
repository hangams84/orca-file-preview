import { assert, test } from 'orca/testing'
import { plan } from './planner.ts'
import type { ToolSet } from './engines.ts'

const all: ToolSet = {
  freecad: { id: 'freecad', path: 'fc', source: 'path' },
  blender: { id: 'blender', path: 'b', source: 'path' },
  libreoffice: { id: 'libreoffice', path: 'lo', source: 'path' },
  ffmpeg: { id: 'ffmpeg', path: 'ff', source: 'path' },
  kicad: { id: 'kicad', path: 'k', source: 'path' }
}
const MB = 1 << 20

test('STEP prefers FreeCAD, falls back to the built-in OpenCascade engine', () => {
  assert.equal(plan({ name: 'a.STEP', size: 60 * MB, tools: all }).engine, 'freecad')
  const p = plan({ name: 'a.stp', size: 60 * MB, tools: {}, freeMem: 8000 * MB })
  assert.equal(p.engine, 'occt')
  assert.deepEqual(p.choices.find((c) => c.id === 'freecad'), { id: 'freecad', available: false, reason: 'needs freecad' })
})

test('the OpenCascade fallback needs memory', () => {
  const p = plan({ name: 'a.step', size: 900 * MB, tools: {}, freeMem: 2000 * MB })
  assert.equal(p.choices.find((c) => c.id === 'occt')?.available, false)
  assert.equal(p.engine, 'text') // STEP is text: the Large Text viewer still opens it
})

test('built-in engines come before external ones', () => {
  assert.deepEqual(plan({ name: 'm.stl', size: 1, tools: all }).choices.map((c) => c.id).slice(0, 2), ['mesh', 'blender'])
  assert.deepEqual(plan({ name: 'd.pptx', size: 1, tools: all }).choices.map((c) => c.id).slice(0, 2), ['office', 'libreoffice'])
  assert.equal(plan({ name: 'x.png', size: 1, tools: {} }).engine, 'image')
  assert.equal(plan({ name: 'x.tif', size: 1, tools: {} }).engine, 'hex')
  assert.equal(plan({ name: 'x.tif', size: 1, tools: all }).engine, 'ffmpeg-image')
})

test('text, logs and unknown files go to the Large Text or hex viewer', () => {
  assert.equal(plan({ name: 'app.log', size: 1, tools: all }).engine, 'text')
  assert.equal(plan({ name: 'data.csv', size: 1, tools: all }).engine, 'text')
  assert.equal(plan({ name: 'blob.bin', size: 1, tools: all, binary: true }).engine, 'hex')
  assert.equal(plan({ name: 'notes.weird', size: 1, tools: all, binary: false }).engine, 'text')
  assert.equal(plan({ name: 'noext', size: 1, tools: all }).engine, 'text')
})

test('a preferred engine wins when available, else the default runs', () => {
  assert.equal(plan({ name: 'v.mp4', size: 1, tools: all, prefer: 'hex' }).engine, 'hex')
  assert.equal(plan({ name: 'v.mp4', size: 1, tools: {}, prefer: 'ffmpeg-video' }).engine, 'hex')
  assert.equal(plan({ name: 'm.gguf', size: 1, tools: {} }).engine, 'ai-skeleton')
  assert.equal(plan({ name: 'b.kicad_pcb', size: 1, tools: all }).engine, 'kicad')
  assert.equal(plan({ name: 'b.kicad_pcb', size: 1, tools: {} }).engine, 'text')
})
