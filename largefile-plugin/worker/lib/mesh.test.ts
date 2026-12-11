import { assert, test } from 'orca/testing'
import { after } from 'node:test'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { decimate, glbBytes, indexedSource, meshSource, trianglesFor, writeGlb } from './mesh.ts'
import { ZipWriter } from './zip.ts'
import { cleanup, tmp } from '../test/tmp.ts'

after(cleanup)

/** A UV sphere: (rings-1)*segments*2 triangles, vertices welded. */
function sphere(rings: number, segs: number): { pos: Float32Array; idx: Uint32Array } {
  const pos: number[] = []
  const idx: number[] = []
  for (let r = 0; r <= rings; r++)
    for (let s = 0; s < segs; s++) {
      const t = (r / rings) * Math.PI
      const p = (s / segs) * 2 * Math.PI
      pos.push(Math.sin(t) * Math.cos(p), Math.sin(t) * Math.sin(p), Math.cos(t))
    }
  for (let r = 0; r < rings; r++)
    for (let s = 0; s < segs; s++) {
      const a = r * segs + s
      const b = r * segs + ((s + 1) % segs)
      const c = a + segs
      const d = b + segs
      if (r > 0) idx.push(a, b, c)
      if (r < rings - 1) idx.push(b, d, c)
    }
  return { pos: new Float32Array(pos), idx: new Uint32Array(idx) }
}

function binaryStl(pos: Float32Array, idx: Uint32Array): Buffer {
  const n = idx.length / 3
  const b = Buffer.alloc(84 + n * 50)
  b.writeUInt32LE(n, 80)
  for (let i = 0; i < n; i++)
    for (let k = 0; k < 3; k++) for (let c = 0; c < 3; c++) b.writeFloatLE(pos[idx[i * 3 + k] * 3 + c], 84 + i * 50 + 12 + (k * 3 + c) * 4)
  return b
}

test('decimates a binary STL under a triangle budget and keeps its shape', async () => {
  const s = sphere(200, 200) // 79,600 triangles
  const p = join(tmp(), 's.stl')
  writeFileSync(p, binaryStl(s.pos, s.idx))
  const src = await meshSource(p, 'stl')
  assert.equal(src.count, s.idx.length / 3)
  const d = await decimate(src, { maxTriangles: 5000 })
  assert.ok(d.outputTriangles <= 5000 && d.outputTriangles > 1000, `kept ${d.outputTriangles}`)
  assert.equal(d.inputTriangles, 79600)
  // every vertex still lies near the unit sphere
  let worst = 0
  for (let i = 0; i < d.positions.length; i += 3) worst = Math.max(worst, Math.abs(Math.hypot(d.positions[i], d.positions[i + 1], d.positions[i + 2]) - 1))
  assert.ok(worst < 0.05, `radius error ${worst}`)
})

test('a mesh under the budget is only welded: STL triangle soup becomes indexed', async () => {
  const s = sphere(20, 20)
  const p = join(tmp(), 'w.stl')
  writeFileSync(p, binaryStl(s.pos, s.idx))
  const d = await decimate(await meshSource(p, 'stl'), { maxTriangles: 1e6 })
  assert.equal(d.outputTriangles, s.idx.length / 3)
  assert.equal(d.grid, 0)
  assert.equal(d.positions.length / 3, s.pos.length / 3 - 2 * 19) // pole rings collapse to one vertex each
})

test('ASCII STL, OBJ (quads, negative indices), PLY ASCII and binary, 3MF with a build transform', async () => {
  const dir = tmp()
  writeFileSync(join(dir, 'a.stl'), 'solid t\nfacet normal 0 0 1\nouter loop\nvertex 0 0 0\nvertex 1 0 0\nvertex 0 1 0\nendloop\nendfacet\nendsolid t\n')
  writeFileSync(join(dir, 'q.obj'), 'v 0 0 0\nv 1 0 0\nv 1 1 0\nv 0 1 0\nf 1/1/1 2/2/2 3/3/3 4/4/4\nv 0 0 1\nf -1 1 2\n')
  writeFileSync(join(dir, 'a.ply'), 'ply\nformat ascii 1.0\nelement vertex 4\nproperty float x\nproperty float y\nproperty float z\nelement face 1\nproperty list uchar int vertex_indices\nend_header\n0 0 0\n1 0 0\n1 1 0\n0 1 0\n4 0 1 2 3\n')
  const head = Buffer.from('ply\nformat binary_little_endian 1.0\nelement vertex 3\nproperty float x\nproperty float y\nproperty float z\nproperty uchar red\nelement face 1\nproperty list uchar uint vertex_indices\nend_header\n', 'latin1')
  const body = Buffer.alloc(3 * 13 + 1 + 12)
  ;[[0, 0, 0], [2, 0, 0], [0, 2, 0]].forEach((v, i) => v.forEach((x, k) => body.writeFloatLE(x, i * 13 + k * 4)))
  body[39] = 3
  body.writeUInt32LE(0, 40)
  body.writeUInt32LE(1, 44)
  body.writeUInt32LE(2, 48)
  writeFileSync(join(dir, 'b.ply'), Buffer.concat([head, body]))
  const z = new ZipWriter(join(dir, 'a.3mf'))
  await z.add('[Content_Types].xml', Buffer.from('<Types/>'))
  await z.add('3D/3dmodel.model', Buffer.from('<?xml version="1.0"?><model unit="millimeter" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><resources><object id="1" type="model"><mesh><vertices><vertex x="0" y="0" z="0"/><vertex x="1" y="0" z="0"/><vertex x="0" y="1" z="0"/></vertices><triangles><triangle v1="0" v2="1" v3="2"/></triangles></mesh></object></resources><build><item objectid="1" transform="1 0 0 0 1 0 0 0 1 10 20 30"/><item objectid="1"/></build></model>'))
  await z.close()
  const collect = async (name: string, ext: string): Promise<number[][]> => {
    const out: number[][] = []
    await (await meshSource(join(dir, name), ext)).forEach((t) => out.push([...t]))
    return out
  }
  assert.deepEqual(await collect('a.stl', 'stl'), [[0, 0, 0, 1, 0, 0, 0, 1, 0]])
  const obj = await collect('q.obj', 'obj')
  assert.equal(obj.length, 3)
  assert.deepEqual(obj[2], [0, 0, 1, 0, 0, 0, 1, 0, 0])
  assert.equal((await collect('a.ply', 'ply')).length, 2)
  assert.deepEqual(await collect('b.ply', 'ply'), [[0, 0, 0, 2, 0, 0, 0, 2, 0]])
  const tmf = await collect('a.3mf', '3mf')
  assert.equal(tmf.length, 2)
  assert.deepEqual(tmf[0], [10, 20, 30, 11, 20, 30, 10, 21, 30])
})

test('writes a valid GLB and sizes it from the budget', async () => {
  const s = sphere(10, 10)
  const p = join(tmp(), 'o.glb')
  const bytes = await writeGlb(p, s.pos, s.idx, { test: true })
  const b = readFileSync(p)
  assert.equal(b.length, bytes)
  assert.equal(b.readUInt32LE(0), 0x46546c67)
  assert.equal(b.readUInt32LE(8), b.length)
  const jlen = b.readUInt32LE(12)
  const json = JSON.parse(b.toString('utf8', 20, 20 + jlen))
  assert.equal(json.accessors[0].count, s.pos.length / 3)
  assert.equal(json.accessors[1].count, s.idx.length)
  assert.equal(b.readUInt32LE(20 + jlen), s.pos.byteLength + s.idx.byteLength)
  assert.ok(glbBytes(1e6, 2e6) < 45 * 2 ** 20)
  assert.ok(glbBytes(trianglesFor(45 * 2 ** 20) / 2, trianglesFor(45 * 2 ** 20)) <= 45 * 2 ** 20)
  // indexedSource skips out-of-range indices
  let n = 0
  await indexedSource(new Float32Array(9), new Uint32Array([0, 1, 2, 0, 1, 9])).forEach(() => n++)
  assert.equal(n, 1)
})
