import { assert, test } from 'orca/testing'
import { BrepError, decodeBody, readModelCache, readValue } from './brep.ts'
import { parseDocument, readContainer, ScError } from './container.ts'
import { BOSS_BODY } from './fixtures.ts'
import { decodePreview } from './preview.ts'
import { sketchSvg } from './sketch.ts'
import { brepSize, deBoor, tessellate } from './tess.ts'

const enc = new TextEncoder()

/** A stored (uncompressed) ZIP of the given parts. */
function zipStored(files: Record<string, Uint8Array>): Uint8Array {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    return c >>> 0
  })
  const crc = (b: Uint8Array) => {
    let c = 0xffffffff
    for (const x of b) c = crcTable[(c ^ x) & 0xff] ^ (c >>> 8)
    return (c ^ 0xffffffff) >>> 0
  }
  const local: number[] = []
  const central: number[] = []
  const u16 = (a: number[], v: number) => a.push(v & 0xff, (v >>> 8) & 0xff)
  const u32 = (a: number[], v: number) => a.push(v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff)
  let count = 0
  for (const [name, data] of Object.entries(files)) {
    const nb = enc.encode(name)
    const off = local.length
    const c = crc(data)
    u32(local, 0x04034b50), u16(local, 20), u16(local, 0), u16(local, 0), u16(local, 0), u16(local, 0)
    u32(local, c), u32(local, data.length), u32(local, data.length), u16(local, nb.length), u16(local, 0)
    local.push(...nb, ...data)
    u32(central, 0x02014b50), u16(central, 20), u16(central, 20), u16(central, 0), u16(central, 0), u16(central, 0), u16(central, 0)
    u32(central, c), u32(central, data.length), u32(central, data.length), u16(central, nb.length), u16(central, 0), u16(central, 0)
    u16(central, 0), u16(central, 0), u32(central, 0), u32(central, off)
    central.push(...nb)
    count++
  }
  const end: number[] = []
  u32(end, 0x06054b50), u16(end, 0), u16(end, 0), u16(end, count), u16(end, count), u32(end, central.length), u32(end, local.length), u16(end, 0)
  return Uint8Array.from([...local, ...central, ...end])
}

function volume(r: { positions: Float32Array; index: Uint32Array }): number {
  const p = r.positions
  let v = 0
  for (let i = 0; i < r.index.length; i += 3) {
    const [a, b, c] = [r.index[i] * 3, r.index[i + 1] * 3, r.index[i + 2] * 3]
    v += (p[a] * (p[b + 1] * p[c + 2] - p[b + 2] * p[c + 1]) - p[a + 1] * (p[b] * p[c + 2] - p[b + 2] * p[c]) + p[a + 2] * (p[b] * p[c + 1] - p[b + 1] * p[c])) / 6
  }
  return v
}

test('SolidCraft values: the tagged binary encoding, bounded', () => {
  // {"a": [1(i64), true, 2.5, "x"]}
  const b = [8, 1, 0, 0, 0, 1, 0, 0, 0, 97, 7, 4, 0, 0, 0, 3, 1, 0, 0, 0, 0, 0, 0, 0, 2, 5]
  const f = new Uint8Array(8)
  new DataView(f.buffer).setFloat64(0, 2.5, true)
  const bytes = Uint8Array.from([...b, ...f, 6, 1, 0, 0, 0, 120])
  const { value, end } = readValue(bytes)
  assert.deepEqual(value, { a: [1, true, 2.5, 'x'] })
  assert.equal(end, bytes.length)
  assert.throws(() => readValue(bytes.subarray(0, 20)), (e: unknown) => e instanceof BrepError)
  assert.throws(() => readValue(Uint8Array.from([9])), (e: unknown) => e instanceof BrepError)
  // a collection that claims more items than the bytes could hold
  assert.throws(() => readValue(Uint8Array.from([7, 0xff, 0xff, 0xff, 0x7f])), (e: unknown) => e instanceof BrepError)
})

test('SolidCraft B-rep: a cylinder body meshes to its volume', () => {
  const body = decodeBody(BOSS_BODY)
  assert.ok(body.solid)
  assert.equal(body.solid!.faces.length, 3)
  const r = tessellate(body.solid!, { tolerance: brepSize(body.solid!) * 8e-4 })
  assert.equal(r.skipped, 0)
  const exact = Math.PI * 9 * 9 * 14
  assert.ok(Math.abs(volume(r) - exact) / exact < 0.005, `volume ${volume(r)} vs ${exact}`)
  // every vertex on the cylinder or its caps
  for (let i = 0; i < r.positions.length; i += 3) {
    const [x, y, z] = [r.positions[i], r.positions[i + 1], r.positions[i + 2]]
    assert.ok(z > 5.99 && z < 20.01)
    assert.ok(Math.hypot(x, y) < 9.001)
  }
  assert.ok(r.index.length / 3 < 20_000, `${r.index.length / 3} triangles`)
  assert.throws(() => decodeBody(Uint8Array.from([...enc.encode('SCBREP04'), 0])), (e: unknown) => e instanceof BrepError)
  assert.throws(() => decodeBody(BOSS_BODY.subarray(0, 4000)), (e: unknown) => e instanceof BrepError)
})

test('SolidCraft model cache: the final state picks its bodies from the slices', () => {
  const model = {
    format: 'solidcraft-model-cache/10',
    app: '0.66.0',
    bodies: [[0], [1]],
    slices: [
      [0, 10],
      [10, BOSS_BODY.length]
    ],
    model: {
      features: [{ state: 0 }, { state: 1 }],
      states: [{ bodies: [[0, 1]] }, { bodies: [[1, 1]] }],
      model_bodies: [
        { body: 0, name: 'Old', component: 0 },
        { body: 1, name: 'Boss', component: 0 }
      ]
    }
  }
  const bin = new Uint8Array(10 + BOSS_BODY.length)
  bin.set(BOSS_BODY, 10)
  const r = readModelCache(enc.encode(JSON.stringify(model)), bin)
  assert.equal(r.bodies.length, 1)
  assert.equal(r.bodies[0].name, 'Boss')
  assert.ok(r.bodies[0].body?.solid)
  assert.throws(() => readModelCache(enc.encode('{"format":"other"}'), bin), (e: unknown) => e instanceof BrepError)
})

test('SolidCraft display meshes: SCMESH01, placed copies and refusals', () => {
  const mesh = (pos: number[], idx: number[]) => {
    const b = new Uint8Array(24 + pos.length * 8 + idx.length * 4)
    const dv = new DataView(b.buffer)
    b.set(enc.encode('SCMESH01'))
    dv.setBigUint64(8, BigInt(pos.length), true)
    dv.setBigUint64(16, BigInt(idx.length), true)
    pos.forEach((v, i) => dv.setFloat64(24 + i * 8, v, true))
    idx.forEach((v, i) => dv.setUint32(24 + pos.length * 8 + i * 4, v, true))
    return b
  }
  const tri = mesh([0, 0, 0, 1, 0, 0, 0, 1, 0], [0, 1, 2])
  const copy = new Uint8Array(144)
  const dv = new DataView(copy.buffer)
  copy.set(enc.encode('SCCOPY01'))
  dv.setBigUint64(8, 0n, true)
  // identity with a translation of (10, 0, 0) in the last row
  const m = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 10, 0, 0, 1]
  m.forEach((v, i) => dv.setFloat64(16 + i * 8, v, true))
  const data = Uint8Array.from([...tri, ...copy])
  const manifest = (fmt: string) =>
    enc.encode(JSON.stringify({ format: fmt, meshes: [{ name: 'A', offset: 0, length: tri.length, color: [1, 0, 0] }, { name: 'A copy', offset: tri.length, length: 144 }] }))
  const got = decodePreview(manifest('solidcraft-preview/2'), data)
  assert.ok(got)
  assert.equal(got!.length, 2)
  assert.deepEqual(Array.from(got![1].positions), [10, 0, 0, 11, 0, 0, 10, 1, 0])
  assert.deepEqual(got![1].color, [1, 0, 0])
  // the format before placed copies cannot hold one; an unknown format, a gap or a bad index fails
  assert.equal(decodePreview(manifest('solidcraft-preview/1'), data), null)
  assert.equal(decodePreview(manifest('solidcraft-preview/9'), data), null)
  assert.equal(decodePreview(enc.encode(JSON.stringify({ format: 'solidcraft-preview/2', meshes: [{ offset: 4, length: tri.length }] })), data), null)
  assert.equal(decodePreview(enc.encode(JSON.stringify({ format: 'solidcraft-preview/1', meshes: [{ offset: 0, length: 0 }] })), data), null)
  const bad = mesh([0, 0, 0], [0, 1, 2])
  assert.equal(decodePreview(enc.encode(JSON.stringify({ format: 'solidcraft-preview/1', meshes: [{ offset: 0, length: bad.length }] })), bad), null)
})

test('SolidCraft documents: plain JSON and packages', () => {
  const doc = {
    format: 'solidcraft/15',
    name: 'part',
    units: 'mm',
    params: [{ name: 'w', expr: '20 mm', unit: 'mm', model: false }],
    features: [{ id: 1, name: 'Sketch1', type: 'sketch', suppressed: false }],
    appearances: { bodies: { Body1: { name: 'ABS', color: [196, 40, 40], opacity: 1 }, Old: [1, 2, 3] } }
  }
  const d = parseDocument(JSON.stringify(doc))
  assert.equal(d.version, 15)
  assert.equal(d.features[0].type, 'sketch')
  assert.deepEqual(d.colors.get('Body1')?.rgb, [196, 40, 40])
  assert.deepEqual(d.colors.get('Old')?.rgb, [1, 2, 3])
  assert.throws(() => parseDocument('{"format":"other/1","features":[]}'), (e: unknown) => e instanceof ScError)
  assert.throws(() => parseDocument('not json'), (e: unknown) => e instanceof ScError)
  const pkg = zipStored({ 'container.json': enc.encode('{"format":"solidcraft-container/1"}'), 'document.json': enc.encode(JSON.stringify(doc)), 'cache/thumbnail.png': Uint8Array.from([137, 80, 78, 71]), 'drawings/x.json': enc.encode('{}') })
  const c = readContainer(pkg)
  assert.equal(c.kind, 'container')
  assert.equal(c.doc.name, 'part')
  assert.ok(c.parts.has('cache/thumbnail.png'))
  assert.ok(!c.parts.has('drawings/x.json'))
  assert.equal(c.entries.length, 4)
  assert.throws(() => readContainer(zipStored({ 'container.json': enc.encode('{"format":"other-container/1"}'), 'document.json': enc.encode(JSON.stringify(doc)) })), (e: unknown) => e instanceof ScError)
  assert.throws(() => readContainer(zipStored({ 'container.json': enc.encode('{}') })), (e: unknown) => e instanceof ScError)
  assert.throws(() => readContainer(pkg.subarray(0, 60)), (e: unknown) => e instanceof ScError)
  assert.equal(readContainer(enc.encode(JSON.stringify(doc))).kind, 'json')
})

test('SolidCraft sketches draw lines, circles and arcs; unknown curves are counted', () => {
  const r = sketchSvg(
    {
      points: [
        { id: 'origin', pos: [0, 0] },
        { pos: [0, 0] },
        { pos: [10, 0] },
        { pos: [10, 5] },
        { pos: [5, 5] }
      ],
      curves: [
        { type: 'line', a: 1, b: 2 },
        { type: 'line', a: 2, b: 3, construction: true },
        { type: 'circle', c: 4, r: 2 },
        { type: 'arc', c: 1, a: 2, b: 3 },
        { type: 'mystery' }
      ]
    },
    { stroke: '#000', construction: '#888', point: '#00f' }
  )
  assert.ok(r)
  assert.equal(r!.curves, 5)
  assert.equal(r!.unknown, 1)
  assert.ok(r!.svg.includes('<circle'))
  assert.ok(r!.svg.includes('stroke-dasharray'))
  assert.equal(sketchSvg(null, { stroke: '', construction: '', point: '' }), null)
})

test('de Boor: a quarter circle as a rational quadratic', () => {
  const w = Math.SQRT1_2
  const q = deBoor([0, 0, 0, 1, 1, 1], [
    [1, 0, 1],
    [w, w, w],
    [0, 1, 1]
  ], 0.5)
  assert.ok(Math.abs(Math.hypot(q[0] / q[2], q[1] / q[2]) - 1) < 1e-12)
})
